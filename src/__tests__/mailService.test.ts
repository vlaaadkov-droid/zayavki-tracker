import type { SupabaseClient } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockTriggerPush } = vi.hoisted(() => ({
  mockTriggerPush: vi.fn(async () => {}),
}));

vi.mock('../services/supabaseClient', () => ({
  supabaseClient: null,
  isSupabaseConfigured: false,
  getCurrentUserId: vi.fn(async () => 'user-1'),
  getCurrentAccessToken: vi.fn(async () => 'jwt-token'),
  getEffectiveSupabaseUrl: vi.fn(() => 'https://example.supabase.co'),
  isUsingYandexProxy: () => false,
}));

vi.mock('../services/pushService', () => ({
  triggerPushForNotification: mockTriggerPush,
}));

import {
  clearLocalKnownEmails,
  detectMailProviderByEmail,
  getKnownEmails,
  getYandexMailConfig,
  MAIL_PROVIDER_PRESETS,
  rememberKnownEmails,
  resolveEffectiveSmtpSettings,
  saveYandexMailConfig,
  searchEmailSuggestions,
} from '../services/mailService';
import { exportRequestsJson } from '../services/storageService';
import { updateMyOrgProfile } from '../services/organizationService';
import { clearCrossUserBrowserState } from '../services/userSettingsService';
import type {
  EmailContact,
  OrganizationMember,
  OrganizationSupplier,
} from '../types/procurement';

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

describe('Email directory, autocomplete & self profile update', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    installMemoryLocalStorage();
  });

  it('accumulates known emails with counts/labels, deduplicates case, ignores invalid & clears', async () => {
    rememberKnownEmails([
      { email: 'Sales@Agromax.RU', label: 'Агромакс' },
      'not-an-email',
      'ivanov@lipetsk.ru',
    ]);
    rememberKnownEmails(['sales@agromax.ru']);

    const list = getKnownEmails();
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({
      email: 'sales@agromax.ru',
      label: 'Агромакс',
      count: 2,
    });
    expect(list[1]).toMatchObject({
      email: 'ivanov@lipetsk.ru',
      count: 1,
    });

    clearLocalKnownEmails();
    expect(getKnownEmails()).toEqual([]);

    rememberKnownEmails(['director@agrolip.ru']);
    await clearCrossUserBrowserState();
    expect(getKnownEmails()).toEqual([]);
  });

  it('merges sources, filters & narrows from 1-3 letters, ranks prefix & usage, excludes chips', () => {
    const orgMembers: OrganizationMember[] = [
      {
        orgId: 'org-1',
        userId: 'u-buyer',
        role: 'buyer',
        fullName: 'Петров Владимир',
        position: 'Снабженец',
        isActive: true,
        joinedAt: '2026-01-01T00:00:00Z',
        loginId: 'vladkv',
        email: 'redveks@yandex.ru',
      },
      {
        orgId: 'org-1',
        userId: 'u-dir',
        role: 'director',
        fullName: 'Андреев Сергей',
        position: 'Руководитель',
        isActive: true,
        joinedAt: '2026-01-01T00:00:00Z',
        loginId: 'director_s',
        email: 'director@agrolip.ru',
      },
    ];
    const orgSuppliers: OrganizationSupplier[] = [
      {
        id: 'sup-1',
        orgId: 'org-1',
        name: 'Агромакс',
        contactName: 'Дмитрий',
        email: 'info@agromax.ru',
        phone: '',
        notes: '',
        createdAt: '2026-01-01T00:00:00Z',
      },
    ];
    const personalContacts: EmailContact[] = [
      {
        id: 'c-1',
        position: 'Логист',
        lastName: 'Ковалёв',
        firstName: 'Антон',
        middleName: '',
        email: 'kovalev@dostavka.ru',
        rolePreset: 'other',
      },
    ];
    const knownEmails = [
      {
        email: 'director@agrolip.ru',
        count: 5,
        lastUsedAt: '2026-12-06T10:00:00Z',
      },
      {
        email: 'rezerv@mail.ru',
        label: 'Резервный склад',
        count: 4,
        lastUsedAt: '2026-12-06T09:00:00Z',
      },
      {
        email: 'redveks@yandex.ru',
        count: 1,
        lastUsedAt: '2026-12-05T09:00:00Z',
      },
    ];

    // 1 буква 'r' -> prefix startsWith('r') сверху, затем подстроки в email/суффиксе '.ru'
    const step1 = searchEmailSuggestions({
      query: 'r',
      orgMembers,
      orgSuppliers,
      personalContacts,
      knownEmails,
    });
    expect(step1.map((s) => s.email)).toEqual([
      'rezerv@mail.ru', // startsWith('r'), count 4
      'redveks@yandex.ru', // startsWith('r'), count 1
      'director@agrolip.ru', // contains('r'), count 5
      'info@agromax.ru', // contains('r'), supplier
      'kovalev@dostavka.ru', // contains('r') in '.ru', contact
    ]);

    // 2 буквы 're' -> сужается с 5 до 3: rezerv@mail.ru, redveks@yandex.ru и di[re]ctor@agrolip.ru
    const step2 = searchEmailSuggestions({
      query: 're',
      orgMembers,
      orgSuppliers,
      personalContacts,
      knownEmails,
    });
    expect(step2.map((s) => s.email)).toEqual([
      'rezerv@mail.ru',
      'redveks@yandex.ru',
      'director@agrolip.ru',
    ]);

    // 3 буквы 'red' -> остаётся только redveks@yandex.ru с именем коллеги без дубликата из recent
    const step3 = searchEmailSuggestions({
      query: 'red',
      orgMembers,
      orgSuppliers,
      personalContacts,
      knownEmails,
    });
    expect(step3).toHaveLength(1);
    expect(step3[0]).toMatchObject({
      email: 'redveks@yandex.ru',
      label: 'Петров Владимир',
      source: 'member',
    });

    // Кириллица: 3 буквы 'Агр' -> находит поставщика Агромакс, 'Пет' -> находит коллегу Петров Владимир
    const cyrillicSupplier = searchEmailSuggestions({
      query: 'Агр',
      orgMembers,
      orgSuppliers,
      personalContacts,
      knownEmails,
    });
    expect(cyrillicSupplier.map((s) => s.email)).toEqual(['info@agromax.ru']);

    const cyrillicMember = searchEmailSuggestions({
      query: 'Пет',
      orgMembers,
      orgSuppliers,
      personalContacts,
      knownEmails,
    });
    expect(cyrillicMember.map((s) => s.email)).toEqual(['redveks@yandex.ru']);

    // Исключаем уже выбранные адреса
    const excluded = searchEmailSuggestions({
      query: 're',
      excludeEmails: ['rezerv@mail.ru'],
      orgMembers,
      orgSuppliers,
      personalContacts,
      knownEmails,
    });
    expect(excluded.map((s) => s.email)).toEqual([
      'redveks@yandex.ru',
      'director@agrolip.ru',
    ]);
  });

  it('validates & saves self profile via RPC and gracefully falls back when RPC is missing', async () => {
    await expect(
      updateMyOrgProfile({ fullName: 'А', position: 'Снабженец' }, null)
    ).rejects.toThrow('Укажите имя и фамилию');

    // 1. Успешный вызов update_my_org_profile для любого сотрудника (например buyer)
    const updateUserOk = vi.fn(async () => ({ error: null }));
    const rpcOk = vi.fn(async () => ({ data: { updated_memberships: 1 }, error: null }));
    const clientOk = {
      auth: { updateUser: updateUserOk },
      rpc: rpcOk,
    } as unknown as SupabaseClient;

    const resOk = await updateMyOrgProfile(
      {
        fullName: '  Ковешников Владимир  ',
        position: ' Снабженец ',
        currentRole: 'buyer',
      },
      clientOk
    );
    expect(resOk).toEqual({
      fullName: 'Ковешников Владимир',
      position: 'Снабженец',
      syncedToCompany: true,
    });
    expect(updateUserOk).toHaveBeenCalledWith({
      data: { full_name: 'Ковешников Владимир', position: 'Снабженец' },
    });
    expect(rpcOk).toHaveBeenCalledWith('update_my_org_profile', {
      p_full_name: 'Ковешников Владимир',
      p_position: 'Снабженец',
    });

    // 2. Нет RPC (PGRST202) для обычного сотрудника -> syncedToCompany: false без исключения
    const rpcMissingBuyer = vi.fn(async () => ({
      data: null,
      error: { code: 'PGRST202', message: 'Could not find the function public.update_my_org_profile' },
    }));
    const clientBuyerNoRpc = {
      auth: { updateUser: vi.fn(async () => ({ error: null })) },
      rpc: rpcMissingBuyer,
    } as unknown as SupabaseClient;

    const resBuyerNoRpc = await updateMyOrgProfile(
      { fullName: 'Смирнов Иван', position: 'Снабженец', currentRole: 'buyer' },
      clientBuyerNoRpc
    );
    expect(resBuyerNoRpc).toEqual({
      fullName: 'Смирнов Иван',
      position: 'Снабженец',
      syncedToCompany: false,
    });

    // 3. Нет RPC (PGRST202) для admin -> фолбэк на update_org_member
    const rpcAdminFallback = vi.fn(async (fnName: string) => {
      if (fnName === 'update_my_org_profile') {
        return { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } };
      }
      return { data: null, error: null };
    });
    const clientAdminNoRpc = {
      auth: { updateUser: vi.fn(async () => ({ error: null })) },
      rpc: rpcAdminFallback,
    } as unknown as SupabaseClient;

    const resAdminFallback = await updateMyOrgProfile(
      {
        fullName: 'Ковешников Владислав',
        position: 'Инженер КИПиА',
        orgId: 'org-1',
        currentUserId: 'admin-1',
        currentRole: 'admin',
        currentSiteId: 'site-1',
        currentIsActive: true,
      },
      clientAdminNoRpc
    );
    expect(resAdminFallback).toEqual({
      fullName: 'Ковешников Владислав',
      position: 'Инженер КИПиА',
      syncedToCompany: true,
    });
    expect(rpcAdminFallback).toHaveBeenCalledWith('update_org_member', {
      p_org_id: 'org-1',
      p_user_id: 'admin-1',
      p_role: 'admin',
      p_site_id: 'site-1',
      p_full_name: 'Ковешников Владислав',
      p_position: 'Инженер КИПиА',
      p_is_active: true,
    });
  });

  it('detects email provider by domain, resolves presets & keeps passwords out of JSON backup', () => {
    expect(detectMailProviderByEmail('user@yandex.ru')).toEqual({
      provider: 'yandex',
      isCorporateDomain: false,
    });
    expect(detectMailProviderByEmail('user@bk.ru')).toEqual({
      provider: 'mailru',
      isCorporateDomain: false,
    });
    expect(detectMailProviderByEmail('user@gmail.com')).toEqual({
      provider: 'gmail',
      isCorporateDomain: false,
    });
    expect(detectMailProviderByEmail('user@rambler.ru')).toEqual({
      provider: 'rambler',
      isCorporateDomain: false,
    });
    expect(detectMailProviderByEmail('supply@agrolip.ru')).toEqual({
      provider: null,
      isCorporateDomain: true,
    });

    expect(MAIL_PROVIDER_PRESETS.mailru.defaultBccSelf).toBe(true);
    expect(MAIL_PROVIDER_PRESETS.custom.defaultBccSelf).toBe(true);
    expect(MAIL_PROVIDER_PRESETS.yandex.defaultBccSelf).toBe(false);

    saveYandexMailConfig({
      address: 'supply@agrolip.ru',
      appPassword: 'super-secret-smtp-password',
      provider: 'custom',
      smtpHost: 'mail.agrolip.ru',
      smtpPort: 587,
      smtpLogin: 'smtp-user',
      senderName: 'Отдел закупок',
      bccSelf: true,
    });

    const loaded = getYandexMailConfig();
    const effective = resolveEffectiveSmtpSettings(loaded);
    expect(effective).toEqual({
      provider: 'custom',
      host: 'mail.agrolip.ru',
      port: 587,
      secure: false,
      login: 'smtp-user',
      fromEmail: 'supply@agrolip.ru',
      fromName: 'Отдел закупок',
      bccSelf: true,
    });

    const backupJson = exportRequestsJson([]);
    expect(backupJson).not.toContain('super-secret-smtp-password');
    expect(backupJson).not.toContain('mailAppPassword');
  });
});
