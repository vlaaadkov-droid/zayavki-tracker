import type { SupabaseClient } from '@supabase/supabase-js';
import type { Theme } from '../hooks/useTheme';
import type { WorkspacePreferences } from '../types/procurement';
import {
  DEFAULT_WORKSPACE_PREFERENCES,
  getWorkspacePreferences,
  normalizeWorkspacePreferences,
  readSavedLocalTheme,
  saveWorkspacePreferences,
} from '../utils/workspacePrefs';
import {
  getAliceConfig,
  getOpenRouterApiKey,
  getSelectedAiProvider,
  saveAliceConfig,
  saveOpenRouterApiKey,
  saveSelectedAiProvider,
  type AiProvider,
} from './aiEmailService';
import { supabaseClient } from './supabaseClient';

export interface UserCloudSettings extends WorkspacePreferences {
  theme: Theme;
  aiProvider: AiProvider;
  aliceFolderId: string;
  aliceApiKey: string;
  openRouterApiKey: string;
}

interface DbUserSettingsRow {
  user_id: string;
  theme: 'dark' | 'light';
  ai_provider: string;
  gemini_api_key?: string;
  alice_folder_id: string;
  alice_api_key: string;
  openrouter_api_key?: string;
  supply_name?: string;
  supply_greeting?: string;
  director_name?: string;
  director_greeting?: string;
  sla_waiting_invoice_warn?: number;
  sla_waiting_invoice_danger?: number;
  sla_waiting_approval_warn?: number;
  sla_waiting_approval_danger?: number;
  sla_in_delivery_warn?: number;
  sla_in_delivery_danger?: number;
  telegram_chat_id?: string;
  telegram_digest_enabled?: boolean;
  updated_at?: string;
}

function fromDbRow(row: DbUserSettingsRow): UserCloudSettings {
  const prefs = normalizeWorkspacePreferences({
    supplyName: row.supply_name ?? DEFAULT_WORKSPACE_PREFERENCES.supplyName,
    supplyGreeting: row.supply_greeting ?? DEFAULT_WORKSPACE_PREFERENCES.supplyGreeting,
    directorName: row.director_name ?? DEFAULT_WORKSPACE_PREFERENCES.directorName,
    directorGreeting: row.director_greeting ?? DEFAULT_WORKSPACE_PREFERENCES.directorGreeting,
    slaWaitingInvoiceWarn:
      row.sla_waiting_invoice_warn ?? DEFAULT_WORKSPACE_PREFERENCES.slaWaitingInvoiceWarn,
    slaWaitingInvoiceDanger:
      row.sla_waiting_invoice_danger ?? DEFAULT_WORKSPACE_PREFERENCES.slaWaitingInvoiceDanger,
    slaWaitingApprovalWarn:
      row.sla_waiting_approval_warn ?? DEFAULT_WORKSPACE_PREFERENCES.slaWaitingApprovalWarn,
    slaWaitingApprovalDanger:
      row.sla_waiting_approval_danger ?? DEFAULT_WORKSPACE_PREFERENCES.slaWaitingApprovalDanger,
    slaInDeliveryWarn:
      row.sla_in_delivery_warn ?? DEFAULT_WORKSPACE_PREFERENCES.slaInDeliveryWarn,
    slaInDeliveryDanger:
      row.sla_in_delivery_danger ?? DEFAULT_WORKSPACE_PREFERENCES.slaInDeliveryDanger,
    telegramChatId: row.telegram_chat_id ?? '',
    telegramDigestEnabled: Boolean(row.telegram_digest_enabled),
  });

  return {
    theme: row.theme === 'light' ? 'light' : 'dark',
    aiProvider: row.ai_provider === 'openrouter' ? 'openrouter' : 'alice',
    aliceFolderId: row.alice_folder_id ?? '',
    aliceApiKey: row.alice_api_key ?? '',
    openRouterApiKey: row.openrouter_api_key ?? '',
    ...prefs,
  };
}

export function extractWorkspacePreferences(settings: WorkspacePreferences): WorkspacePreferences {
  return normalizeWorkspacePreferences(settings);
}

export function applyCloudSettingsLocally(settings: UserCloudSettings): void {
  saveOpenRouterApiKey(settings.openRouterApiKey);
  saveAliceConfig({
    folderId: settings.aliceFolderId,
    apiKey: settings.aliceApiKey,
  });
  saveSelectedAiProvider(settings.aiProvider);
  saveWorkspacePreferences(settings);
}

export function collectLocalSettings(localTheme: Theme): UserCloudSettings {
  const alice = getAliceConfig();
  const prefs = getWorkspacePreferences();
  return {
    theme: localTheme,
    aiProvider: getSelectedAiProvider(),
    aliceFolderId: alice.folderId,
    aliceApiKey: alice.apiKey,
    openRouterApiKey: getOpenRouterApiKey(),
    ...prefs,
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
  // Берём текущую тему пользователя из localStorage, а не жёсткий 'dark'
  const fallbackTheme: Theme = partial.theme ?? readSavedLocalTheme('dark');
  const currentLocal = collectLocalSettings(fallbackTheme);
  const merged = {
    ...currentLocal,
    ...partial,
    ...normalizeWorkspacePreferences({ ...currentLocal, ...partial }),
  };

  applyCloudSettingsLocally(merged);

  if (!client) return merged;

  const { error } = await client.from('user_settings').upsert(
    {
      user_id: userId,
      theme: merged.theme,
      ai_provider: merged.aiProvider,
      gemini_api_key: '',
      alice_folder_id: merged.aliceFolderId,
      alice_api_key: merged.aliceApiKey,
      openrouter_api_key: merged.openRouterApiKey,
      supply_name: merged.supplyName,
      supply_greeting: merged.supplyGreeting,
      director_name: merged.directorName,
      director_greeting: merged.directorGreeting,
      sla_waiting_invoice_warn: merged.slaWaitingInvoiceWarn,
      sla_waiting_invoice_danger: merged.slaWaitingInvoiceDanger,
      sla_waiting_approval_warn: merged.slaWaitingApprovalWarn,
      sla_waiting_approval_danger: merged.slaWaitingApprovalDanger,
      sla_in_delivery_warn: merged.slaInDeliveryWarn,
      sla_in_delivery_danger: merged.slaInDeliveryDanger,
      telegram_chat_id: merged.telegramChatId,
      telegram_digest_enabled: merged.telegramDigestEnabled,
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
