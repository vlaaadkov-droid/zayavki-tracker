import type { SupabaseClient } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockGetCurrentUserId,
  mockCreateSignedUrl,
  mockStorageRemove,
  mockTriggerPush,
} = vi.hoisted(() => ({
  mockGetCurrentUserId: vi.fn<() => Promise<string | null>>(async () => 'colleague-user-2'),
  mockCreateSignedUrl: vi.fn(async () => ({
    data: { signedUrl: 'https://example.supabase.co/signed.pdf' },
    error: null,
  })),
  mockStorageRemove: vi.fn(async () => ({ data: [], error: null })),
  mockTriggerPush: vi.fn(async () => {}),
}));

vi.mock('../services/supabaseClient', () => ({
  supabaseClient: {
    storage: {
      from: () => ({
        createSignedUrl: mockCreateSignedUrl,
        remove: mockStorageRemove,
      }),
    },
  },
  isSupabaseConfigured: true,
  getCurrentUserId: mockGetCurrentUserId,
  isUsingYandexProxy: () => false,
  getEffectiveSupabaseUrl: vi.fn(() => 'https://example.supabase.co'),
  getCurrentAccessToken: vi.fn(async () => 'jwt-token'),
}));

vi.mock('../services/pushService', () => ({
  triggerPushForNotification: mockTriggerPush,
}));

import { decideOrgRequestDirectly } from '../services/approvalService';
import { SupabaseCatalogAdapter } from '../services/catalogService';
import { addRequestComment, fetchRequestComments, notifyOrgRequestEvent } from '../services/commentService';
import { deleteInvoiceFile, openInvoiceFileInNewTab } from '../services/invoiceFileStore';
import { setActiveOrgContext } from '../services/storageService';

describe('Stage 1 team collaboration fixes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setActiveOrgContext({
      orgId: 'org-lipetsk',
      defaultSiteId: 'site-1',
      actorName: 'Антон',
    });
  });

  it('allows a colleague to open and delete a shared invoice stored under ownerId path', async () => {
    const previewTab = { opener: null as unknown, closed: false, location: { href: '' }, close: vi.fn() };
    vi.stubGlobal('window', {
      open: vi.fn(() => previewTab),
      location: { href: '' },
    });

    try {
      const ownerStoragePath = 'owner-user-1/REQ-2026-001/inv-1.pdf';
      const opened = await openInvoiceFileInNewTab(
        'REQ-2026-001',
        'inv-1',
        ownerStoragePath,
        'owner-user-1'
      );

      expect(opened).toBe(true);
      expect(mockCreateSignedUrl).toHaveBeenCalledWith(ownerStoragePath, 300);
      expect(previewTab.location.href).toBe('https://example.supabase.co/signed.pdf');

      await deleteInvoiceFile('REQ-2026-001', 'inv-1', ownerStoragePath, 'owner-user-1');
      expect(mockStorageRemove).toHaveBeenCalledWith([ownerStoragePath]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('isolates SupabaseCatalogAdapter queries by active orgId and updates existing rows by id', async () => {
    const eqSpy = vi.fn().mockResolvedValue({
      data: [
        {
          id: 'cat-1',
          user_id: 'owner-user-1',
          org_id: 'org-lipetsk',
          dedupe_key: 'art:1234',
          category: 'Оборудование',
          name: 'Вентилятор',
          specs: '',
          model: 'V-100',
          manufacturer: '',
          unit: 'шт',
          article: '1234',
          link: '',
          last_price: 10000,
          previous_price: null,
          priority: 'Обычный',
          usage_count: 1,
          total_quantity_ordered: 2,
          last_ordered_at: '2026-12-01T10:00:00Z',
          favorite: false,
        },
      ],
      error: null,
    });
    const orderSpy = vi.fn(() => ({ eq: eqSpy }));
    const selectSpy = vi.fn(() => ({ order: orderSpy }));

    const updateEqOrgSpy = vi.fn().mockResolvedValue({ error: null });
    const updateEqIdSpy = vi.fn(() => ({ eq: updateEqOrgSpy }));
    const updateSpy = vi.fn(() => ({ eq: updateEqIdSpy }));
    const insertSpy = vi.fn().mockResolvedValue({ error: null });

    const client = {
      from: vi.fn(() => ({
        select: selectSpy,
        update: updateSpy,
        insert: insertSpy,
      })),
    } as unknown as SupabaseClient;

    const adapter = new SupabaseCatalogAdapter(client);
    const items = await adapter.upsertFromItems([
      {
        id: 'item-1',
        section: '',
        name: 'Вентилятор',
        specs: '',
        model: 'V-100',
        manufacturer: '',
        unit: 'шт',
        quantity: 3,
        article: '1234',
        link: '',
        price: 12000,
        sum: 36000,
        priority: 'Обычный',
        received: false,
      },
      {
        id: 'item-2',
        section: '',
        name: 'Датчик температуры',
        specs: '',
        model: 'T-5',
        manufacturer: '',
        unit: 'шт',
        quantity: 5,
        article: '5678',
        link: '',
        price: 1500,
        sum: 7500,
        priority: 'Обычный',
        received: false,
      },
    ]);

    expect(eqSpy).toHaveBeenCalledWith('org_id', 'org-lipetsk');
    expect(updateEqIdSpy).toHaveBeenCalledWith('id', 'cat-1');
    expect(updateEqOrgSpy).toHaveBeenCalledWith('org_id', 'org-lipetsk');
    expect(insertSpy).toHaveBeenCalledWith([
      expect.objectContaining({
        org_id: 'org-lipetsk',
        dedupe_key: 'art:5678',
      }),
    ]);
    expect(items.every((item) => item.orgId === 'org-lipetsk')).toBe(true);
  });

  it('calls commentService and direct approval RPCs and dispatches push notifications', async () => {
    const orderSpy = vi.fn().mockResolvedValue({
      data: [
        {
          id: 'c-1',
          request_owner_id: 'owner-1',
          request_id: 'REQ-2026-001',
          org_id: 'org-lipetsk',
          author_id: 'owner-1',
          author_name: 'Влад',
          author_role: 'admin',
          kind: 'comment',
          body: 'Срочно в работу',
          created_at: '2026-12-05T10:00:00Z',
        },
      ],
      error: null,
    });
    const eqReqSpy = vi.fn(() => ({ order: orderSpy }));
    const eqOwnerSpy = vi.fn(() => ({ eq: eqReqSpy }));
    const selectSpy = vi.fn(() => ({ eq: eqOwnerSpy }));

    const rpcSpy = vi.fn(async (fnName: string) => {
      if (fnName === 'add_request_comment') {
        return {
          data: {
            comment: {
              id: 'c-2',
              requestOwnerId: 'owner-1',
              requestId: 'REQ-2026-001',
              orgId: 'org-lipetsk',
              authorId: 'colleague-user-2',
              authorName: 'Антон',
              authorRole: 'buyer',
              kind: 'comment',
              body: 'Счёт запрошен у Агромакса',
              createdAt: '2026-12-05T10:05:00Z',
            },
            notificationIds: ['notif-1'],
          },
          error: null,
        };
      }
      if (fnName === 'notify_org_request_event') {
        return { data: { notificationIds: ['notif-2'] }, error: null };
      }
      if (fnName === 'decide_org_request_directly') {
        return {
          data: {
            approvalId: 'app-1',
            notificationIds: ['notif-3', 'notif-4'],
            requestTitle: 'Вентилятор',
            decision: 'approved',
          },
          error: null,
        };
      }
      return { data: null, error: null };
    });

    const client = {
      from: vi.fn(() => ({ select: selectSpy })),
      rpc: rpcSpy,
    } as unknown as SupabaseClient;

    const list = await fetchRequestComments('owner-1', 'REQ-2026-001', client);
    expect(list).toHaveLength(1);
    expect(list[0].authorName).toBe('Влад');

    const added = await addRequestComment(
      'owner-1',
      'REQ-2026-001',
      'Счёт запрошен у Агромакса',
      'comment',
      client
    );
    expect(added.id).toBe('c-2');

    const eventIds = await notifyOrgRequestEvent(
      'owner-1',
      'REQ-2026-001',
      'invoice_uploaded',
      '№ 101 на 25 000 ₽',
      client
    );
    expect(eventIds).toEqual(['notif-2']);

    const decisionRes = await decideOrgRequestDirectly(
      'owner-1',
      'REQ-2026-001',
      'approved',
      'Оплачиваем',
      client
    );
    expect(decisionRes.decision).toBe('approved');
    expect(mockTriggerPush).toHaveBeenCalledTimes(4);
  });
});
