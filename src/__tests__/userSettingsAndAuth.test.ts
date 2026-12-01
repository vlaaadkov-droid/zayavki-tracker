import type { SupabaseClient } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearLocalAiSettings,
  getAliceConfig,
  getGeminiApiKey,
  getSelectedAiProvider,
  saveAliceConfig,
  saveGeminiApiKey,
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
      ai_provider: 'alice',
      gemini_api_key: 'AIzaCloud123',
      alice_folder_id: 'b1gCloudFolder',
      alice_api_key: 'AQVNCloudSecret',
    });

    const synced = await syncSettingsOnLogin('user-1', 'dark', client);

    expect(synced).toEqual({
      theme: 'light',
      aiProvider: 'alice',
      geminiApiKey: 'AIzaCloud123',
      aliceFolderId: 'b1gCloudFolder',
      aliceApiKey: 'AQVNCloudSecret',
    });
    expect(getGeminiApiKey()).toBe('AIzaCloud123');
    expect(getAliceConfig()).toEqual({
      folderId: 'b1gCloudFolder',
      apiKey: 'AQVNCloudSecret',
    });
    expect(getSelectedAiProvider()).toBe('alice');
    expect(upsertSpy).not.toHaveBeenCalled();
  });

  it('переносит локальные ключи и тему в облако при самом первом входе', async () => {
    saveGeminiApiKey('AIzaLocalFirst');
    saveAliceConfig({ folderId: 'b1gLocal', apiKey: 'AQVNLocal' });
    saveSelectedAiProvider('alice');

    const { client, upsertSpy } = buildMockSupabaseClient(null);
    const synced = await syncSettingsOnLogin('user-1', 'dark', client);

    expect(synced.geminiApiKey).toBe('AIzaLocalFirst');
    expect(synced.aliceFolderId).toBe('b1gLocal');
    expect(synced.aliceApiKey).toBe('AQVNLocal');
    expect(synced.aiProvider).toBe('alice');
    expect(upsertSpy).toHaveBeenCalledTimes(1);
    const [payload] = upsertSpy.mock.calls[0] as [Record<string, unknown>];
    expect(payload.user_id).toBe('user-1');
    expect(payload.theme).toBe('dark');
    expect(payload.gemini_api_key).toBe('AIzaLocalFirst');
  });

  it('очищает все локальные ключи и выбранного ассистента при выходе из аккаунта', () => {
    saveGeminiApiKey('AIzaTemp');
    saveAliceConfig({ folderId: 'b1gTemp', apiKey: 'AQVNTemp' });
    saveSelectedAiProvider('alice');

    clearLocalAiSettings();

    expect(getGeminiApiKey()).toBe('');
    expect(getAliceConfig()).toEqual({ folderId: '', apiKey: '' });
    expect(getSelectedAiProvider()).toBe('gemini');
  });
});
