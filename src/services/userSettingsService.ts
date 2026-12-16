import type { SupabaseClient } from '@supabase/supabase-js';
import type { Theme } from '../hooks/useTheme';
import type {
  EmailContact,
  MailProvider,
  SmtpPort,
  WorkspacePreferences,
} from '../types/procurement';
import {
  DEFAULT_WORKSPACE_PREFERENCES,
  clearWorkspacePreferences,
  getWorkspacePreferences,
  normalizeWorkspacePreferences,
  readSavedLocalTheme,
  saveWorkspacePreferences,
} from '../utils/workspacePrefs';
import {
  clearLocalAiSettings,
  getAliceConfig,
  saveAliceConfig,
  type AiProvider,
} from './aiEmailService';
import { clearLocalInvoiceFiles } from './invoiceFileStore';
import {
  clearAllEmailDrafts,
  clearLocalEmailSignature,
  clearLocalKnownEmails,
  clearLocalYandexMailConfig,
  getYandexMailConfig,
  MAIL_PROVIDER_PRESETS,
  normalizeMailProvider,
  normalizeSmtpPort,
  saveYandexMailConfig,
} from './mailService';
import { clearAllOfflineCaches } from './offlineCache';
import { clearSavedWorkspaceId } from './organizationService';
import { supabaseClient } from './supabaseClient';

export const SETTINGS_OWNER_STORAGE_KEY = 'procurement_settings_owner_uid_v1';
const LEGACY_REQUESTS_KEY = 'procurement_requests_v1';
const LEGACY_CATALOG_KEY = 'procurement_catalog_v1';

function getStorage(): Storage | null {
  try {
    return typeof globalThis !== 'undefined' && 'localStorage' in globalThis
      ? (globalThis.localStorage ?? null)
      : null;
  } catch {
    return null;
  }
}

export function getSettingsOwnerUserId(): string | null {
  try {
    return getStorage()?.getItem(SETTINGS_OWNER_STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

export function setSettingsOwnerUserId(userId: string): void {
  if (!userId) return;
  try {
    getStorage()?.setItem(SETTINGS_OWNER_STORAGE_KEY, userId);
  } catch {
    // ignore
  }
}

export function clearSettingsOwnerUserId(): void {
  try {
    getStorage()?.removeItem(SETTINGS_OWNER_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export async function clearCrossUserBrowserState(): Promise<void> {
  clearLocalAiSettings();
  clearLocalYandexMailConfig();
  clearLocalEmailSignature();
  clearLocalKnownEmails();
  clearAllEmailDrafts();
  clearWorkspacePreferences();
  clearAllOfflineCaches();
  clearSettingsOwnerUserId();
  clearSavedWorkspaceId();
  try {
    const storage = getStorage();
    storage?.removeItem(LEGACY_REQUESTS_KEY);
    storage?.removeItem(LEGACY_CATALOG_KEY);
  } catch {
    // ignore
  }
  await clearLocalInvoiceFiles();
}

export interface UserCloudSettings extends WorkspacePreferences {
  theme: Theme;
  aiProvider: AiProvider;
  aliceFolderId: string;
  aliceApiKey: string;
  yandexMailAddress: string;
  yandexMailAppPassword: string;
  yandexMailFunctionUrl: string;
  mailProvider?: MailProvider;
  mailEmail?: string;
  mailSmtpHost?: string;
  mailSmtpPort?: SmtpPort;
  mailSmtpSecure?: boolean;
  mailSmtpLogin?: string;
  mailAppPassword?: string;
  mailSenderName?: string;
  mailBccSelf?: boolean;
}

interface DbUserSettingsRow {
  user_id: string;
  theme: 'dark' | 'light';
  ai_provider: string;
  gemini_api_key?: string;
  alice_folder_id: string;
  alice_api_key: string;
  openrouter_api_key?: string;
  yandex_mail_address?: string;
  yandex_mail_app_password?: string;
  yandex_mail_function_url?: string;
  mail_provider?: string;
  mail_email?: string;
  mail_smtp_host?: string;
  mail_smtp_port?: number;
  mail_smtp_secure?: boolean;
  mail_smtp_login?: string;
  mail_app_password?: string;
  mail_sender_name?: string;
  mail_bcc_self?: boolean;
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

  const mailProvider = normalizeMailProvider(row.mail_provider);
  const preset = MAIL_PROVIDER_PRESETS[mailProvider];
  const mailEmail = (row.mail_email || row.yandex_mail_address || '').trim().toLowerCase();
  const mailAppPassword = row.mail_app_password || row.yandex_mail_app_password || '';
  const mailSmtpPort = normalizeSmtpPort(row.mail_smtp_port ?? preset.port);
  const mailSmtpHost = (row.mail_smtp_host || preset.host).trim().toLowerCase();
  const mailSmtpSecure =
    typeof row.mail_smtp_secure === 'boolean' ? row.mail_smtp_secure : mailSmtpPort === 465;

  return {
    theme: row.theme === 'light' ? 'light' : 'dark',
    aiProvider: 'alice',
    aliceFolderId: row.alice_folder_id ?? '',
    aliceApiKey: row.alice_api_key ?? '',
    yandexMailAddress: mailEmail,
    yandexMailAppPassword: mailAppPassword,
    yandexMailFunctionUrl: row.yandex_mail_function_url ?? '',
    mailProvider,
    mailEmail,
    mailSmtpHost,
    mailSmtpPort,
    mailSmtpSecure,
    mailSmtpLogin: (row.mail_smtp_login ?? '').trim(),
    mailAppPassword,
    mailSenderName: (row.mail_sender_name ?? '').trim(),
    mailBccSelf:
      typeof row.mail_bcc_self === 'boolean' ? row.mail_bcc_self : preset.defaultBccSelf,
    ...prefs,
  };
}

export function extractWorkspacePreferences(settings: WorkspacePreferences): WorkspacePreferences {
  return normalizeWorkspacePreferences(settings);
}

export function applyCloudSettingsLocally(
  settings: UserCloudSettings,
  userId?: string
): void {
  saveAliceConfig({
    folderId: settings.aliceFolderId,
    apiKey: settings.aliceApiKey,
  });
  saveYandexMailConfig({
    address: settings.mailEmail ?? settings.yandexMailAddress,
    appPassword: settings.mailAppPassword ?? settings.yandexMailAppPassword,
    functionUrl: settings.yandexMailFunctionUrl,
    provider: settings.mailProvider ?? 'yandex',
    smtpHost: settings.mailSmtpHost,
    smtpPort: settings.mailSmtpPort,
    smtpSecure: settings.mailSmtpSecure,
    smtpLogin: settings.mailSmtpLogin,
    senderName: settings.mailSenderName,
    bccSelf: settings.mailBccSelf,
  });
  saveWorkspacePreferences(settings);
  if (userId) {
    setSettingsOwnerUserId(userId);
  }
}

export function collectLocalSettings(localTheme: Theme): UserCloudSettings {
  const alice = getAliceConfig();
  const mail = getYandexMailConfig();
  const prefs = getWorkspacePreferences();
  return {
    theme: localTheme,
    aiProvider: 'alice',
    aliceFolderId: alice.folderId,
    aliceApiKey: alice.apiKey,
    yandexMailAddress: mail.address,
    yandexMailAppPassword: mail.appPassword,
    yandexMailFunctionUrl: mail.functionUrl,
    mailProvider: mail.provider ?? 'yandex',
    mailEmail: mail.address,
    mailSmtpHost: mail.smtpHost ?? 'smtp.yandex.ru',
    mailSmtpPort: mail.smtpPort ?? 465,
    mailSmtpSecure: mail.smtpSecure ?? true,
    mailSmtpLogin: mail.smtpLogin ?? '',
    mailAppPassword: mail.appPassword,
    mailSenderName: mail.senderName ?? '',
    mailBccSelf: mail.bccSelf ?? false,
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
  const mergedAddress = (
    partial.mailEmail ??
    partial.yandexMailAddress ??
    currentLocal.mailEmail ??
    currentLocal.yandexMailAddress ??
    ''
  )
    .trim()
    .toLowerCase();
  const mergedPassword =
    partial.mailAppPassword ??
    partial.yandexMailAppPassword ??
    currentLocal.mailAppPassword ??
    currentLocal.yandexMailAppPassword ??
    '';
  const mergedProvider = normalizeMailProvider(
    partial.mailProvider ?? currentLocal.mailProvider
  );
  const preset = MAIL_PROVIDER_PRESETS[mergedProvider];
  const mergedPort = normalizeSmtpPort(
    partial.mailSmtpPort ?? currentLocal.mailSmtpPort ?? preset.port
  );
  const mergedHost = (
    partial.mailSmtpHost ??
    currentLocal.mailSmtpHost ??
    preset.host
  )
    .trim()
    .toLowerCase();
  const mergedSecure =
    typeof partial.mailSmtpSecure === 'boolean'
      ? partial.mailSmtpSecure
      : mergedPort === 465;

  const merged: UserCloudSettings = {
    ...currentLocal,
    ...partial,
    yandexMailAddress: mergedAddress,
    yandexMailAppPassword: mergedPassword,
    mailProvider: mergedProvider,
    mailEmail: mergedAddress,
    mailSmtpHost: mergedHost,
    mailSmtpPort: mergedPort,
    mailSmtpSecure: mergedSecure,
    mailSmtpLogin: (partial.mailSmtpLogin ?? currentLocal.mailSmtpLogin ?? '').trim(),
    mailAppPassword: mergedPassword,
    mailSenderName: (partial.mailSenderName ?? currentLocal.mailSenderName ?? '').trim(),
    mailBccSelf:
      typeof partial.mailBccSelf === 'boolean'
        ? partial.mailBccSelf
        : (currentLocal.mailBccSelf ?? preset.defaultBccSelf),
    ...normalizeWorkspacePreferences({ ...currentLocal, ...partial }),
  };

  applyCloudSettingsLocally(merged, userId || undefined);

  if (!client) return merged;

  const { error } = await client.from('user_settings').upsert(
    {
      user_id: userId,
      theme: merged.theme === 'light' ? 'light' : 'dark',
      ai_provider: 'alice',
      gemini_api_key: '',
      alice_folder_id: merged.aliceFolderId,
      alice_api_key: merged.aliceApiKey,
      openrouter_api_key: '',
      yandex_mail_address: merged.yandexMailAddress,
      yandex_mail_app_password: merged.yandexMailAppPassword,
      yandex_mail_function_url: merged.yandexMailFunctionUrl,
      mail_provider: merged.mailProvider,
      mail_email: merged.mailEmail,
      mail_smtp_host: merged.mailSmtpHost,
      mail_smtp_port: merged.mailSmtpPort,
      mail_smtp_secure: merged.mailSmtpSecure,
      mail_smtp_login: merged.mailSmtpLogin,
      mail_app_password: merged.mailAppPassword,
      mail_sender_name: merged.mailSenderName,
      mail_bcc_self: merged.mailBccSelf,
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
  const previousOwner = getSettingsOwnerUserId();
  const switchedUserWithoutSignOut = Boolean(previousOwner && previousOwner !== userId);
  if (switchedUserWithoutSignOut) {
    await clearCrossUserBrowserState();
  }

  const existing = await fetchUserSettings(userId, client);
  if (existing) {
    applyCloudSettingsLocally(existing, userId);
    return existing;
  }

  if (switchedUserWithoutSignOut) {
    // Новый пользователь на общем компьютере не должен наследовать локальные ключи предыдущего
    const cleanInitial: UserCloudSettings = {
      theme: localTheme,
      aiProvider: 'alice',
      aliceFolderId: '',
      aliceApiKey: '',
      yandexMailAddress: '',
      yandexMailAppPassword: '',
      yandexMailFunctionUrl: '',
      mailProvider: 'yandex',
      mailEmail: '',
      mailSmtpHost: 'smtp.yandex.ru',
      mailSmtpPort: 465,
      mailSmtpSecure: true,
      mailSmtpLogin: '',
      mailAppPassword: '',
      mailSenderName: '',
      mailBccSelf: false,
      ...DEFAULT_WORKSPACE_PREFERENCES,
    };
    await saveUserSettings(userId, cleanInitial, client);
    return cleanInitial;
  }

  // Первый вход на устройстве: переносим текущие локальные настройки и ключи в облако
  const initialLocal = collectLocalSettings(localTheme);
  await saveUserSettings(userId, initialLocal, client);
  return initialLocal;
}
