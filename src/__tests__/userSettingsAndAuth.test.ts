import type { SupabaseClient } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearLocalAiSettings,
  getAliceConfig,
  getOpenRouterApiKey,
  getSelectedAiProvider,
  saveAliceConfig,
  saveOpenRouterApiKey,
  saveSelectedAiProvider,
} from '../services/aiEmailService';
import { saveUserSettings, syncSettingsOnLogin } from '../services/userSettingsService';
import {
  DEFAULT_WORKSPACE_PREFERENCES,
  THEME_STORAGE_KEY,
  getWorkspacePreferences,
} from '../utils/workspacePrefs';

function installMemoryLocalStorage() {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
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

  it('подтягивает настройки и ключи ИИ из облака при входе на новом устройстве', async () => {
    const { client, upsertSpy } = buildMockSupabaseClient({
      user_id: 'user-1',
      theme: 'light',
      ai_provider: 'openrouter',
      alice_folder_id: 'b1gCloudFolder',
      alice_api_key: 'AQVNCloudSecret',
      openrouter_api_key: 'sk-or-v1-cloud123',
    });

    const synced = await syncSettingsOnLogin('user-1', 'dark', client);

    expect(synced).toMatchObject({
      theme: 'light',
      aiProvider: 'openrouter',
      aliceFolderId: 'b1gCloudFolder',
      aliceApiKey: 'AQVNCloudSecret',
      openRouterApiKey: 'sk-or-v1-cloud123',
      ...DEFAULT_WORKSPACE_PREFERENCES,
    });
    expect(getOpenRouterApiKey()).toBe('sk-or-v1-cloud123');
    expect(getAliceConfig()).toEqual({
      folderId: 'b1gCloudFolder',
      apiKey: 'AQVNCloudSecret',
    });
    expect(getSelectedAiProvider()).toBe('openrouter');
    expect(upsertSpy).not.toHaveBeenCalled();
  });

  it('переносит локальные ключи и тему в облако при самом первом входе', async () => {
    saveOpenRouterApiKey('sk-or-v1-localFirst');
    saveAliceConfig({ folderId: 'b1gLocal', apiKey: 'AQVNLocal' });
    saveSelectedAiProvider('alice');

    const { client, upsertSpy } = buildMockSupabaseClient(null);
    const synced = await syncSettingsOnLogin('user-1', 'dark', client);

    expect(synced.openRouterApiKey).toBe('sk-or-v1-localFirst');
    expect(synced.aliceFolderId).toBe('b1gLocal');
    expect(synced.aliceApiKey).toBe('AQVNLocal');
    expect(synced.aiProvider).toBe('alice');
    expect(upsertSpy).toHaveBeenCalledTimes(1);
    const [payload] = upsertSpy.mock.calls[0] as [Record<string, unknown>];
    expect(payload.user_id).toBe('user-1');
    expect(payload.theme).toBe('dark');
    expect(payload.openrouter_api_key).toBe('sk-or-v1-localFirst');
  });

  it('очищает все локальные ключи и выбранного ассистента при выходе из аккаунта', () => {
    saveOpenRouterApiKey('sk-or-v1-temp');
    saveAliceConfig({ folderId: 'b1gTemp', apiKey: 'AQVNTemp' });
    saveSelectedAiProvider('openrouter');

    clearLocalAiSettings();

    expect(getOpenRouterApiKey()).toBe('');
    expect(getAliceConfig()).toEqual({ folderId: '', apiKey: '' });
    expect(getSelectedAiProvider()).toBe('alice');
  });

  it('не сбрасывает светлую тему на тёмную при частичном сохранении ключа ИИ', async () => {
    globalThis.localStorage.setItem(THEME_STORAGE_KEY, 'light');
    const { client, upsertSpy } = buildMockSupabaseClient(null);

    await saveUserSettings('user-1', { openRouterApiKey: 'sk-or-v1-keepLight' }, client);

    expect(upsertSpy).toHaveBeenCalledTimes(1);
    const [payload] = upsertSpy.mock.calls[0] as [Record<string, unknown>];
    expect(payload.theme).toBe('light');
    expect(payload.openrouter_api_key).toBe('sk-or-v1-keepLight');
  });

  it('синхронизирует WorkspacePreferences (имена, пороги SLA и Telegram) в обе стороны', async () => {
    const { client: pullClient } = buildMockSupabaseClient({
      user_id: 'user-2',
      theme: 'dark',
      ai_provider: 'alice',
      alice_folder_id: '',
      alice_api_key: '',
      openrouter_api_key: '',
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
});
