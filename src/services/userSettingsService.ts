import type { SupabaseClient } from '@supabase/supabase-js';
import type { Theme } from '../hooks/useTheme';
import {
  getAliceConfig,
  getGeminiApiKey,
  getSelectedAiProvider,
  saveAliceConfig,
  saveGeminiApiKey,
  saveSelectedAiProvider,
  type AiProvider,
} from './aiEmailService';
import { supabaseClient } from './supabaseClient';

export interface UserCloudSettings {
  theme: Theme;
  aiProvider: AiProvider;
  geminiApiKey: string;
  aliceFolderId: string;
  aliceApiKey: string;
}

interface DbUserSettingsRow {
  user_id: string;
  theme: 'dark' | 'light';
  ai_provider: 'gemini' | 'alice';
  gemini_api_key: string;
  alice_folder_id: string;
  alice_api_key: string;
  updated_at?: string;
}

function fromDbRow(row: DbUserSettingsRow): UserCloudSettings {
  return {
    theme: row.theme === 'light' ? 'light' : 'dark',
    aiProvider: row.ai_provider === 'alice' ? 'alice' : 'gemini',
    geminiApiKey: row.gemini_api_key ?? '',
    aliceFolderId: row.alice_folder_id ?? '',
    aliceApiKey: row.alice_api_key ?? '',
  };
}

export function applyCloudSettingsLocally(settings: UserCloudSettings): void {
  saveGeminiApiKey(settings.geminiApiKey);
  saveAliceConfig({
    folderId: settings.aliceFolderId,
    apiKey: settings.aliceApiKey,
  });
  saveSelectedAiProvider(settings.aiProvider);
}

export function collectLocalSettings(localTheme: Theme): UserCloudSettings {
  const alice = getAliceConfig();
  return {
    theme: localTheme,
    aiProvider: getSelectedAiProvider(),
    geminiApiKey: getGeminiApiKey(),
    aliceFolderId: alice.folderId,
    aliceApiKey: alice.apiKey,
  };
}

export async function fetchUserSettings(
  userId: string,
  client: SupabaseClient | null = supabaseClient
): Promise<UserCloudSettings | null> {
  if (!client) return null;
  const { data, error } = await client
    .from('user_settings')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();

  if (error) {
    throw new Error(`Настройки аккаунта: ${error.message}`);
  }
  if (!data) return null;
  return fromDbRow(data as DbUserSettingsRow);
}

export async function saveUserSettings(
  userId: string,
  partial: Partial<UserCloudSettings>,
  client: SupabaseClient | null = supabaseClient
): Promise<UserCloudSettings> {
  const fallbackTheme: Theme = partial.theme ?? 'dark';
  const currentLocal = collectLocalSettings(fallbackTheme);
  const merged: UserCloudSettings = {
    ...currentLocal,
    ...partial,
  };

  applyCloudSettingsLocally(merged);

  if (!client) return merged;

  const { error } = await client.from('user_settings').upsert(
    {
      user_id: userId,
      theme: merged.theme,
      ai_provider: merged.aiProvider,
      gemini_api_key: merged.geminiApiKey,
      alice_folder_id: merged.aliceFolderId,
      alice_api_key: merged.aliceApiKey,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' }
  );

  if (error) {
    throw new Error(`Сохранение настроек: ${error.message}`);
  }

  return merged;
}

export async function syncSettingsOnLogin(
  userId: string,
  localTheme: Theme,
  client: SupabaseClient | null = supabaseClient
): Promise<UserCloudSettings> {
  const existing = await fetchUserSettings(userId, client);
  if (existing) {
    applyCloudSettingsLocally(existing);
    return existing;
  }

  // Первый вход на устройстве: переносим текущие локальные настройки и ключи в облако
  const initialLocal = collectLocalSettings(localTheme);
  await saveUserSettings(userId, initialLocal, client);
  return initialLocal;
}
