import type { SupabaseClient } from '@supabase/supabase-js';
import type { Theme } from '../hooks/useTheme';
import type { EmailContact, WorkspacePreferences } from '../types/procurement';
import {
  DEFAULT_WORKSPACE_PREFERENCES,
  getWorkspacePreferences,
  normalizeWorkspacePreferences,
  readSavedLocalTheme,
  saveWorkspacePreferences,
} from '../utils/workspacePrefs';
import {
  getAliceConfig,
  saveAliceConfig,
  type AiProvider,
} from './aiEmailService';
import { supabaseClient } from './supabaseClient';

export interface UserCloudSettings extends WorkspacePreferences {
  theme: Theme;
  aiProvider: AiProvider;
  aliceFolderId: string;
  aliceApiKey: string;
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
  email_contacts?: EmailContact[];
  supply_contact_id?: string;
  director_contact_id?: string;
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
    supplyName: row.supply_name,
    supplyGreeting: row.supply_greeting,
    directorName: row.director_name,
    directorGreeting: row.director_greeting,
    ...(Array.isArray(row.email_contacts) && row.email_contacts.length > 0
      ? { emailContacts: row.email_contacts }
      : {}),
    ...(row.supply_contact_id ? { supplyContactId: row.supply_contact_id } : {}),
    ...(row.director_contact_id ? { directorContactId: row.director_contact_id } : {}),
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
    aiProvider: 'alice',
    aliceFolderId: row.alice_folder_id ?? '',
    aliceApiKey: row.alice_api_key ?? '',
    ...prefs,
  };
}

export function extractWorkspacePreferences(settings: WorkspacePreferences): WorkspacePreferences {
  return normalizeWorkspacePreferences(settings);
}

export function applyCloudSettingsLocally(settings: UserCloudSettings): void {
  saveAliceConfig({
    folderId: settings.aliceFolderId,
    apiKey: settings.aliceApiKey,
  });
  saveWorkspacePreferences(settings);
}

export function collectLocalSettings(localTheme: Theme): UserCloudSettings {
  const alice = getAliceConfig();
  const prefs = getWorkspacePreferences();
  return {
    theme: localTheme,
    aiProvider: 'alice',
    aliceFolderId: alice.folderId,
    aliceApiKey: alice.apiKey,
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
      ai_provider: 'alice',
      gemini_api_key: '',
      alice_folder_id: merged.aliceFolderId,
      alice_api_key: merged.aliceApiKey,
      openrouter_api_key: '',
      supply_name: merged.supplyName,
      supply_greeting: merged.supplyGreeting,
      director_name: merged.directorName,
      director_greeting: merged.directorGreeting,
      email_contacts: merged.emailContacts ?? [],
      supply_contact_id: merged.supplyContactId ?? '',
      director_contact_id: merged.directorContactId ?? '',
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
