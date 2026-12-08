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

import {
  getPublicAdminRoleLabel,
  getPublicMemberRoleLabel,
  getPublicMemberRoleShortLabel,
  ORG_ROLE_META,
  URGENCY_META,
  URGENCY_WEIGHT,
} from '../constants/organization';
import {
  buildInviteShareText,
  buildInviteUrl,
  clearPendingInviteCode,
  clearSavedWorkspaceId,
  deleteOrganization,
  extractInviteCodeFromInput,
  fetchMyOrganizationContext,
  getPendingInviteCode,
  getSavedWorkspaceId,
  normalizeInviteCodeForCompare,
  PENDING_INVITE_STORAGE_KEY,
  setPendingInviteCode,
  setSavedWorkspaceId,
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
    expect(ORG_ROLE_META.initiator.label).toBe('Сотрудник площадки');

    expect(URGENCY_WEIGHT.emergency).toBeLessThan(URGENCY_WEIGHT.urgent);
    expect(URGENCY_WEIGHT.urgent).toBeLessThan(URGENCY_WEIGHT.normal);
    expect(URGENCY_META.emergency.shortLabel).toBe('Авария');
  });

  it('stores, normalizes, clears pending invite codes, saved workspace and builds invite URLs', () => {
    setPendingInviteCode('  zvk-ab12cd  ');
    expect(getPendingInviteCode()).toBe('ZVK-AB12CD');
    clearPendingInviteCode();
    expect(getPendingInviteCode()).toBeNull();
    expect(buildInviteUrl('zvk-xy99')).toBe('?invite=ZVK-XY99');

    // Обратная совместимость со старыми кодами формата PTF- и legacy-ключом localStorage
    setPendingInviteCode('  ptf-ab12cd  ');
    expect(getPendingInviteCode()).toBe('PTF-AB12CD');
    expect(globalThis.localStorage.getItem(PENDING_INVITE_STORAGE_KEY)).toBe('PTF-AB12CD');
    clearPendingInviteCode();
    expect(buildInviteUrl('ptf-xy99')).toBe('?invite=PTF-XY99');

    globalThis.localStorage.setItem('procurement_pending_org_invite_v1', 'al-7k9m2p');
    expect(getPendingInviteCode()).toBe('AL-7K9M2P');
    clearPendingInviteCode();
    expect(getPendingInviteCode()).toBeNull();

    // Умный парсинг вставленных ссылок и кодов
    expect(
      extractInviteCodeFromInput(
        'https://vlaaadkov-droid.github.io/zayavki-tracker/?invite=al-7k9m2p#top'
      )
    ).toBe('AL-7K9M2P');
    expect(extractInviteCodeFromInput('  al - 7k 9m 2p  ')).toBe('AL-7K9M2P');
    expect(normalizeInviteCodeForCompare('al-7k9m2p')).toBe('AL7K9M2P');

    const shareText = buildInviteShareText({
      code: 'al-7k9m2p',
      orgName: 'Агрофирма Липецк',
      roleLabel: 'Отдел закупок',
      siteName: 'Площадка №1',
    });
    expect(shareText).toContain('AL-7K9M2P');
    expect(shareText).toContain('?invite=AL-7K9M2P');
    expect(shareText).toContain('Агрофирма Липецк');
    expect(shareText).toContain('iPhone');

    setSavedWorkspaceId('  org-123  ');
    expect(getSavedWorkspaceId()).toBe('org-123');
    clearSavedWorkspaceId();
    expect(getSavedWorkspaceId()).toBeNull();

    setSavedWorkspaceId('personal', 'user-a');
    setSavedWorkspaceId('org-lipetsk', 'user-b');
    expect(getSavedWorkspaceId('user-a')).toBe('personal');
    expect(getSavedWorkspaceId('user-b')).toBe('org-lipetsk');
    clearSavedWorkspaceId('user-a');
    expect(getSavedWorkspaceId('user-a')).toBeNull();
    expect(getSavedWorkspaceId('user-b')).toBe('org-lipetsk');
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

  it('SupabaseAdapter.getAllWithMeta strictly isolates active company requests and explicit personal mode', async () => {
    setActiveOrgContext({
      orgId: 'org-777',
      defaultSiteId: 'site-1',
      actorName: 'Сергей',
    });

    const eqSpy = vi.fn().mockResolvedValue({ data: [], error: null });
    const orderSpy = vi.fn(() => ({ eq: eqSpy }));
    const selectSpy = vi.fn(() => ({ order: orderSpy }));
    const fromSpy = vi.fn(() => ({ select: selectSpy }));

    const client = { from: fromSpy } as unknown as SupabaseClient;
    const adapter = new SupabaseAdapter(client);
    await adapter.getAllWithMeta();

    expect(eqSpy).toHaveBeenCalledWith('org_id', 'org-777');

    setActiveOrgContext({
      orgId: null,
      excludeOrgRequests: true,
      defaultSiteId: null,
      actorName: 'Сергей',
    });
    const isSpy = vi.fn().mockResolvedValue({ data: [], error: null });
    const eqUserSpy = vi.fn(() => ({ is: isSpy }));
    const orderPersonalSpy = vi.fn(() => ({ eq: eqUserSpy }));
    const selectPersonalSpy = vi.fn(() => ({ order: orderPersonalSpy }));
    const fromPersonalSpy = vi.fn(() => ({ select: selectPersonalSpy }));

    const personalAdapter = new SupabaseAdapter({ from: fromPersonalSpy } as unknown as SupabaseClient);
    await personalAdapter.getAllWithMeta();

    expect(eqUserSpy).toHaveBeenCalledWith('user_id', 'user-123');
    expect(isSpy).toHaveBeenCalledWith('org_id', null);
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

  it('fetchMyOrganizationContext maps personalRequestsCount, canCreateOrganization and deleteOrganization RPC', async () => {
    const rpcSpy = vi.fn().mockResolvedValue({
      data: {
        isPlatformAdmin: false,
        canCreateOrganization: true,
        ownedOrganizationsCount: 0,
        organizations: [],
        organization: {
          id: 'org-1',
          name: 'ООО Тест',
          createdBy: 'user-123',
          canDelete: true,
          createdAt: '2026-12-01T00:00:00Z',
        },
        membership: null,
        members: [],
        sites: [],
        invites: [],
        personalRequestsCount: 7,
      },
      error: null,
    });
    const client = { rpc: rpcSpy } as unknown as SupabaseClient;
    const ctx = await fetchMyOrganizationContext('org-1', client);
    expect(ctx.isPlatformAdmin).toBe(false);
    expect(ctx.canCreateOrganization).toBe(true);
    expect(ctx.ownedOrganizationsCount).toBe(0);
    expect(ctx.organization?.canDelete).toBe(true);
    expect(ctx.personalRequestsCount).toBe(7);

    const fallbackCtx = await fetchMyOrganizationContext(null, null);
    expect(fallbackCtx.personalRequestsCount).toBe(0);
    expect(fallbackCtx.canCreateOrganization).toBe(false);

    const delRpc = vi.fn().mockResolvedValue({
      data: { deletedOrgId: 'org-1', name: 'ООО Тест' },
      error: null,
    });
    const deleted = await deleteOrganization(
      'org-1',
      '  ООО Тест ',
      { rpc: delRpc } as unknown as SupabaseClient
    );
    expect(delRpc).toHaveBeenCalledWith('delete_organization', {
      p_org_id: 'org-1',
      p_confirm_name: 'ООО Тест',
    });
    expect(deleted.deletedOrgId).toBe('org-1');
  });

  it('masks admin role label publicly as Инженер КИПиА (or custom position) while preserving role metadata', () => {
    expect(getPublicAdminRoleLabel('')).toBe('Инженер КИПиА');
    expect(getPublicAdminRoleLabel('Администратор')).toBe('Инженер КИПиА');
    expect(getPublicAdminRoleLabel('Руководитель / Администратор')).toBe('Инженер КИПиА');
    expect(getPublicAdminRoleLabel('Инженер АСУ ТП')).toBe('Инженер АСУ ТП');

    expect(getPublicMemberRoleLabel('admin', '')).toBe('Инженер КИПиА');
    expect(getPublicMemberRoleShortLabel('admin', 'Администратор')).toBe('Инженер КИПиА');
    expect(getPublicMemberRoleLabel('buyer', 'Старший снабженец')).toBe('Снабженец');
    expect(getPublicMemberRoleShortLabel('director', '')).toBe('Руководитель');
  });
});
