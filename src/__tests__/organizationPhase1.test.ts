import type { SupabaseClient } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockGetCurrentUserId } = vi.hoisted(() => ({
  mockGetCurrentUserId: vi.fn<() => Promise<string | null>>(async () => 'user-123'),
}));

vi.mock('../services/supabaseClient', () => ({
  supabaseClient: null,
  isSupabaseConfigured: true,
  getCurrentUserId: mockGetCurrentUserId,
  getEffectiveSupabaseUrl: vi.fn(() => 'https://example.supabase.co'),
  getCurrentAccessToken: vi.fn(async () => 'jwt-token'),
}));

import { ORG_ROLE_META, URGENCY_META, URGENCY_WEIGHT } from '../constants/organization';
import {
  buildInviteUrl,
  clearPendingInviteCode,
  getPendingInviteCode,
  setPendingInviteCode,
} from '../services/organizationService';
import {
  SupabaseAdapter,
  mapDbRequestRow,
  setActiveOrgContext,
} from '../services/storageService';

function installMemoryLocalStorage() {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      get length() {
        return store.size;
      },
      key: (index: number) => Array.from(store.keys())[index] ?? null,
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, val: string) => store.set(key, val),
      removeItem: (key: string) => store.delete(key),
      clear: () => store.clear(),
    },
    configurable: true,
  });
}

describe('Phase 1 organization workspace, roles, sites & urgency', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    installMemoryLocalStorage();
    setActiveOrgContext({ orgId: null, defaultSiteId: null, actorName: '' });
  });

  it('defines all 4 poultry roles and urgency sorting weights', () => {
    expect(ORG_ROLE_META.admin.label).toBe('Администратор');
    expect(ORG_ROLE_META.director.label).toBe('Руководитель');
    expect(ORG_ROLE_META.buyer.label).toBe('Снабженец');
    expect(ORG_ROLE_META.initiator.label).toBe('Инициатор / Цех');

    expect(URGENCY_WEIGHT.emergency).toBeLessThan(URGENCY_WEIGHT.urgent);
    expect(URGENCY_WEIGHT.urgent).toBeLessThan(URGENCY_WEIGHT.normal);
    expect(URGENCY_META.emergency.shortLabel).toBe('Авария');
  });

  it('stores, normalizes, clears pending invite codes and builds invite URLs', () => {
    setPendingInviteCode('  ptf-ab12cd  ');
    expect(getPendingInviteCode()).toBe('PTF-AB12CD');
    clearPendingInviteCode();
    expect(getPendingInviteCode()).toBeNull();
    expect(buildInviteUrl('ptf-xy99')).toBe('?invite=PTF-XY99');
  });

  it('maps corporate fields in mapDbRequestRow', () => {
    const req = mapDbRequestRow({
      user_id: 'owner-55',
      org_id: 'org-11',
      site_id: 'site-4',
      urgency: 'emergency',
      assigned_buyer_id: 'buyer-9',
      assigned_buyer_name: 'Антон',
      created_by_name: 'Инженер Цеха 4',
      id: 'REQ-2026-015',
      title: 'Вентилятор осевой для птичника',
      status: 'waiting_invoice',
      status_updated_at: '2026-12-05T12:00:00Z',
      created_at: '2026-12-05T11:00:00Z',
      total_amount: 48000,
      invoice_number: null,
      invoice_amount: null,
      invoice_file_name: null,
      email_url: null,
      notes: '',
      status_history: [],
    });

    expect(req.ownerId).toBe('owner-55');
    expect(req.orgId).toBe('org-11');
    expect(req.siteId).toBe('site-4');
    expect(req.urgency).toBe('emergency');
    expect(req.assignedBuyerId).toBe('buyer-9');
    expect(req.assignedBuyerName).toBe('Антон');
    expect(req.createdByName).toBe('Инженер Цеха 4');
  });

  it('SupabaseAdapter.getAllWithMeta includes org_id filter when org context is active', async () => {
    setActiveOrgContext({
      orgId: 'org-777',
      defaultSiteId: 'site-1',
      actorName: 'Сергей',
    });

    const orSpy = vi.fn().mockResolvedValue({ data: [], error: null });
    const orderSpy = vi.fn(() => ({ or: orSpy }));
    const selectSpy = vi.fn(() => ({ order: orderSpy }));
    const fromSpy = vi.fn(() => ({ select: selectSpy }));

    const client = { from: fromSpy } as unknown as SupabaseClient;
    const adapter = new SupabaseAdapter(client);
    await adapter.getAllWithMeta();

    expect(orSpy).toHaveBeenCalledWith('user_id.eq.user-123,org_id.eq.org-777');
  });

  it('SupabaseAdapter.updateMeta targets colleague ownerId for shared org edits', async () => {
    const eqUserSpy = vi.fn().mockResolvedValue({ error: null });
    const eqIdSpy = vi.fn(() => ({ eq: eqUserSpy }));
    const updateSpy = vi.fn(() => ({ eq: eqIdSpy }));
    const fromSpy = vi.fn(() => ({ update: updateSpy }));

    const client = { from: fromSpy } as unknown as SupabaseClient;
    const adapter = new SupabaseAdapter(client);

    await adapter.updateMeta({
      id: 'REQ-2026-021',
      ownerId: 'initiator-999',
      orgId: 'org-777',
      siteId: 'site-2',
      urgency: 'urgent',
      title: 'Датчик CO2',
      status: 'waiting_invoice',
      statusUpdatedAt: '2026-12-05T12:00:00Z',
      createdAt: '2026-12-05T10:00:00Z',
      totalAmount: 15000,
      notes: '',
      statusHistory: [{ status: 'waiting_invoice', changedAt: '2026-12-05T12:00:00Z' }],
      items: [],
    });

    expect(eqIdSpy).toHaveBeenCalledWith('id', 'REQ-2026-021');
    expect(eqUserSpy).toHaveBeenCalledWith('user_id', 'initiator-999');
  });
});
