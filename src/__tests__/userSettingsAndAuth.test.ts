import type { SupabaseClient } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { checkLoginIdAvailable, signOut } from '../services/authService';
import {
  createAdaptiveAuthStorage,
  createTimeoutFetch,
  getRememberMePreference,
  getRememberedEmail,
  setRememberMePreference,
  setRememberedEmail,
} from '../services/supabaseClient';
import {
  clearLocalAiSettings,
  getAliceConfig,
  getSelectedAiProvider,
  saveAliceConfig,
} from '../services/aiEmailService';
import {
  getSettingsOwnerUserId,
  saveUserSettings,
  syncSettingsOnLogin,
} from '../services/userSettingsService';
import {
  DEFAULT_WORKSPACE_PREFERENCES,
  THEME_STORAGE_KEY,
  getWorkspacePreferences,
} from '../utils/workspacePrefs';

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

function buildMockSupabaseClient(existingRow: Record<string, unknown> | null) {
  const upsertSpy = vi.fn().mockResolvedValue({ error: null });
  const maybeSingleSpy = vi.fn().mockResolvedValue({
    data: existingRow,
    error: null,
  });
  const eqSpy = vi.fn(() => ({ maybeSingle: maybeSingleSpy }));
  const selectSpy = vi.fn(() => ({ eq: eqSpy }));
  const fromSpy = vi.fn(() => ({
    select: selectSpy,
    upsert: upsertSpy,
  }));

  return {
    client: { from: fromSpy } as unknown as SupabaseClient,
    upsertSpy,
    fromSpy,
  };
}

describe('userSettingsService & local AI cleanup', () => {
  beforeEach(() => {
    installMemoryLocalStorage();
  });

  it('подтягивает настройки и ключи Алисы AI из облака при входе на новом устройстве', async () => {
    const { client, upsertSpy } = buildMockSupabaseClient({
      user_id: 'user-1',
      theme: 'light',
      ai_provider: 'alice',
      alice_folder_id: 'b1gCloudFolder',
      alice_api_key: 'AQVNCloudSecret',
    });

    const synced = await syncSettingsOnLogin('user-1', 'dark', client);

    expect(synced).toMatchObject({
      theme: 'light',
      aiProvider: 'alice',
      aliceFolderId: 'b1gCloudFolder',
      aliceApiKey: 'AQVNCloudSecret',
      ...DEFAULT_WORKSPACE_PREFERENCES,
    });
    expect(getAliceConfig()).toEqual({
      folderId: 'b1gCloudFolder',
      apiKey: 'AQVNCloudSecret',
    });
    expect(getSelectedAiProvider()).toBe('alice');
    expect(upsertSpy).not.toHaveBeenCalled();
  });

  it('переносит локальные ключи и тему в облако при самом первом входе', async () => {
    saveAliceConfig({ folderId: 'b1gLocal', apiKey: 'AQVNLocal' });

    const { client, upsertSpy } = buildMockSupabaseClient(null);
    const synced = await syncSettingsOnLogin('user-1', 'dark', client);

    expect(synced.aliceFolderId).toBe('b1gLocal');
    expect(synced.aliceApiKey).toBe('AQVNLocal');
    expect(synced.aiProvider).toBe('alice');
    expect(upsertSpy).toHaveBeenCalledTimes(1);
    const [payload] = upsertSpy.mock.calls[0] as [Record<string, unknown>];
    expect(payload.user_id).toBe('user-1');
    expect(payload.theme).toBe('dark');
    expect(payload.ai_provider).toBe('alice');
    expect(payload.alice_api_key).toBe('AQVNLocal');
    expect(payload.openrouter_api_key).toBe('');
  });

  it('очищает все локальные ключи ИИ при выходе из аккаунта', () => {
    saveAliceConfig({ folderId: 'b1gTemp', apiKey: 'AQVNTemp' });

    clearLocalAiSettings();

    expect(getAliceConfig()).toEqual({ folderId: '', apiKey: '' });
    expect(getSelectedAiProvider()).toBe('alice');
  });

  it('не сбрасывает светлую тему на тёмную при частичном сохранении ключа Алисы AI', async () => {
    globalThis.localStorage.setItem(THEME_STORAGE_KEY, 'light');
    const { client, upsertSpy } = buildMockSupabaseClient(null);

    await saveUserSettings('user-1', { aliceApiKey: 'AQVNKeepLight' }, client);

    expect(upsertSpy).toHaveBeenCalledTimes(1);
    const [payload] = upsertSpy.mock.calls[0] as [Record<string, unknown>];
    expect(payload.theme).toBe('light');
    expect(payload.alice_api_key).toBe('AQVNKeepLight');
  });

  it('синхронизирует WorkspacePreferences (имена, пороги SLA и Telegram) в обе стороны', async () => {
    const { client: pullClient } = buildMockSupabaseClient({
      user_id: 'user-2',
      theme: 'dark',
      ai_provider: 'alice',
      alice_folder_id: '',
      alice_api_key: '',
      supply_name: 'Иван',
      supply_greeting: 'Иван Петрович',
      director_name: 'Директор',
      director_greeting: 'Пётр Иванович',
      sla_waiting_invoice_warn: 3,
      sla_waiting_invoice_danger: 6,
      sla_waiting_approval_warn: 2,
      sla_waiting_approval_danger: 5,
      sla_in_delivery_warn: 10,
      sla_in_delivery_danger: 20,
      telegram_chat_id: '-100555777',
      telegram_digest_enabled: true,
    });

    const synced = await syncSettingsOnLogin('user-2', 'dark', pullClient);
    expect(synced.supplyGreeting).toBe('Иван Петрович');
    expect(synced.directorGreeting).toBe('Пётр Иванович');
    expect(synced.slaInDeliveryDanger).toBe(20);
    expect(synced.telegramChatId).toBe('-100555777');
    expect(synced.telegramDigestEnabled).toBe(true);
    expect(getWorkspacePreferences().supplyName).toBe('Иван');

    const { client: pushClient, upsertSpy } = buildMockSupabaseClient(null);
    await saveUserSettings(
      'user-2',
      {
        supplyName: 'Мария',
        slaWaitingInvoiceWarn: 4,
        telegramDigestEnabled: false,
      },
      pushClient
    );
    const [savedPayload] = upsertSpy.mock.calls[0] as [Record<string, unknown>];
    expect(savedPayload.supply_name).toBe('Мария');
    expect(savedPayload.sla_waiting_invoice_warn).toBe(4);
    expect(savedPayload.telegram_digest_enabled).toBe(false);
  });

  it('не передаёт локальные ключи Алисы от user-1 новому user-2 на общем компьютере без выхода', async () => {
    const { client: saveClient } = buildMockSupabaseClient(null);
    await saveUserSettings(
      'user-1',
      {
        aliceFolderId: 'b1gUser1SecretFolder',
        aliceApiKey: 'AQVNUser1SecretKey',
        supplyName: 'Личный Контакт User1',
      },
      saveClient
    );
    expect(getSettingsOwnerUserId()).toBe('user-1');

    const { client: newUserClient, upsertSpy } = buildMockSupabaseClient(null);
    const syncedUser2 = await syncSettingsOnLogin('user-2', 'dark', newUserClient);

    expect(syncedUser2.aliceFolderId).toBe('');
    expect(syncedUser2.aliceApiKey).toBe('');
    expect(syncedUser2.supplyName).toBe(DEFAULT_WORKSPACE_PREFERENCES.supplyName);
    expect(getAliceConfig()).toEqual({ folderId: '', apiKey: '' });
    expect(getSettingsOwnerUserId()).toBe('user-2');
    const [payload] = upsertSpy.mock.calls[0] as [Record<string, unknown>];
    expect(payload.alice_api_key).toBe('');
    expect(payload.alice_folder_id).toBe('');
  });

  it('signOut полностью очищает ключи, владельца, офлайн-кэш и старые локальные бэкапы', async () => {
    const { client: saveClient } = buildMockSupabaseClient(null);
    await saveUserSettings(
      'user-1',
      {
        aliceFolderId: 'b1gTemp',
        aliceApiKey: 'AQVNTempSecret',
      },
      saveClient
    );
    globalThis.localStorage.setItem('procurement_requests_v1', '[{"id":"REQ-1"}]');
    globalThis.localStorage.setItem('procurement_catalog_v1', '[{"id":"cat-1"}]');
    globalThis.localStorage.setItem('procurement_offline_requests_user-1', '{"data":[]}');

    await signOut();

    expect(getAliceConfig()).toEqual({ folderId: '', apiKey: '' });
    expect(getSettingsOwnerUserId()).toBeNull();
    expect(globalThis.localStorage.getItem('procurement_requests_v1')).toBeNull();
    expect(globalThis.localStorage.getItem('procurement_catalog_v1')).toBeNull();
    expect(globalThis.localStorage.getItem('procurement_offline_requests_user-1')).toBeNull();
  });

  it('createTimeoutFetch прерывает зависший сетевой запрос по таймауту', async () => {
    const mockFetch = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(init.signal?.reason ?? new Error('aborted'));
          });
        })
    );
    const timedFetch = createTimeoutFetch(25, mockFetch as unknown as typeof fetch);

    await expect(timedFetch('https://example.com/rest/v1/requests')).rejects.toThrow(
      /Превышено время ожидания/
    );
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('signOut переключается на локальный выход, если серверный logout завис или вернул ошибку', async () => {
    const hangingClient = {
      auth: {
        signOut: vi.fn((opts?: { scope?: string }) => {
          if (opts?.scope === 'local') {
            return Promise.resolve({ error: null });
          }
          return new Promise(() => {});
        }),
      },
    } as unknown as SupabaseClient;

    await expect(signOut(hangingClient, 20)).resolves.toBeUndefined();
    expect(hangingClient.auth.signOut).toHaveBeenCalledWith({ scope: 'global' });
    expect(hangingClient.auth.signOut).toHaveBeenCalledWith({ scope: 'local' });

    const errorClient = {
      auth: {
        signOut: vi.fn((opts?: { scope?: string }) => {
          if (opts?.scope === 'local') {
            return Promise.resolve({ error: null });
          }
          return Promise.resolve({ error: new Error('network failed') });
        }),
      },
    } as unknown as SupabaseClient;

    await expect(signOut(errorClient, 20)).resolves.toBeUndefined();
    expect(errorClient.auth.signOut).toHaveBeenCalledWith({ scope: 'global' });
    expect(errorClient.auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it('checkLoginIdAvailable не разрешает дубль при ошибке RPC и выбрасывает понятную ошибку', async () => {
    const failingClient = {
      rpc: vi.fn().mockResolvedValue({
        data: null,
        error: { message: 'Could not find the function public.check_login_id_available' },
      }),
    } as unknown as SupabaseClient;

    await expect(checkLoginIdAvailable('ivanov_s', failingClient)).rejects.toThrow(
      /Не удалось проверить уникальность логина/
    );

    const takenClient = {
      rpc: vi.fn().mockResolvedValue({ data: false, error: null }),
    } as unknown as SupabaseClient;
    await expect(checkLoginIdAvailable('ivanov_s', takenClient)).resolves.toBe(false);
  });

  it('rememberMe управляет сохранением email и выбором localStorage vs sessionStorage', () => {
    const localMap = new Map<string, string>();
    const sessionMap = new Map<string, string>();
    const makeStore = (map: Map<string, string>) => ({
      get length() {
        return map.size;
      },
      key: (i: number) => Array.from(map.keys())[i] ?? null,
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => map.set(k, v),
      removeItem: (k: string) => map.delete(k),
      clear: () => map.clear(),
    });
    const fakeWindow = {
      localStorage: makeStore(localMap),
      sessionStorage: makeStore(sessionMap),
    };
    vi.stubGlobal('window', fakeWindow);

    expect(getRememberMePreference()).toBe(true);
    setRememberedEmail('  User@Agrolip.RU ');
    expect(getRememberedEmail()).toBe('user@agrolip.ru');

    const storage = createAdaptiveAuthStorage();
    storage.setItem('sb-token', 'abc');
    expect(localMap.get('sb-token')).toBe('abc');
    expect(sessionMap.get('sb-token')).toBeUndefined();

    setRememberMePreference(false);
    expect(getRememberMePreference()).toBe(false);
    expect(getRememberedEmail()).toBe('');

    storage.setItem('sb-token', 'xyz');
    expect(sessionMap.get('sb-token')).toBe('xyz');
    expect(localMap.get('sb-token')).toBeUndefined();

    vi.unstubAllGlobals();
  });
});
