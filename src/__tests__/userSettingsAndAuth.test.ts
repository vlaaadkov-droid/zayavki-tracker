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
import { syncSettingsOnLogin } from '../services/userSettingsService';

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

    expect(synced).toEqual({
      theme: 'light',
      aiProvider: 'openrouter',
      aliceFolderId: 'b1gCloudFolder',
      aliceApiKey: 'AQVNCloudSecret',
      openRouterApiKey: 'sk-or-v1-cloud123',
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
});
