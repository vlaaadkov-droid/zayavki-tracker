import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  EmailDeliveryMode,
  RequestEmailLog,
  YandexMailConfig,
} from '../types/procurement';
import { triggerPushForNotification } from './pushService';
import { getCurrentAccessToken, supabaseClient } from './supabaseClient';

export const YANDEX_MAIL_ADDRESS_KEY = 'procurement_ymail_addr_v1';
export const YANDEX_MAIL_PASSWORD_KEY = 'procurement_ymail_pass_v1';
export const YANDEX_MAIL_FN_URL_KEY = 'procurement_ymail_fn_v1';
export const EMAIL_SIGNATURE_KEY = 'procurement_email_signature_v1';
export const EMAIL_DRAFTS_KEY = 'procurement_email_drafts_v1';
export const DEFAULT_YANDEX_MAIL_FUNCTION_URL =
  'https://functions.yandexcloud.net/d4en24eh5fshvhttlvdg';

function getStorage(): Storage | null {
  try {
    return typeof globalThis !== 'undefined' && 'localStorage' in globalThis
      ? (globalThis.localStorage ?? null)
      : null;
  } catch {
    return null;
  }
}

export function getYandexMailConfig(): YandexMailConfig {
  const storage = getStorage();
  try {
    const storedUrl = (storage?.getItem(YANDEX_MAIL_FN_URL_KEY) ?? '')
      .trim()
      .replace(/\/$/, '');
    return {
      address: (storage?.getItem(YANDEX_MAIL_ADDRESS_KEY) ?? '').trim().toLowerCase(),
      appPassword: (storage?.getItem(YANDEX_MAIL_PASSWORD_KEY) ?? '').trim(),
      functionUrl: storedUrl || DEFAULT_YANDEX_MAIL_FUNCTION_URL,
    };
  } catch {
    return {
      address: '',
      appPassword: '',
      functionUrl: DEFAULT_YANDEX_MAIL_FUNCTION_URL,
    };
  }
}

export function saveYandexMailConfig(config: Partial<YandexMailConfig>): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    if (config.address !== undefined) {
      const clean = config.address.trim().toLowerCase();
      if (clean) storage.setItem(YANDEX_MAIL_ADDRESS_KEY, clean);
      else storage.removeItem(YANDEX_MAIL_ADDRESS_KEY);
    }
    if (config.appPassword !== undefined) {
      const clean = config.appPassword.trim();
      if (clean) storage.setItem(YANDEX_MAIL_PASSWORD_KEY, clean);
      else storage.removeItem(YANDEX_MAIL_PASSWORD_KEY);
    }
    if (config.functionUrl !== undefined) {
      const clean = config.functionUrl.trim().replace(/\/$/, '');
      if (clean) storage.setItem(YANDEX_MAIL_FN_URL_KEY, clean);
      else storage.removeItem(YANDEX_MAIL_FN_URL_KEY);
    }
  } catch {
    // ignore
  }
}

export function clearLocalYandexMailConfig(): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(YANDEX_MAIL_ADDRESS_KEY);
    storage.removeItem(YANDEX_MAIL_PASSWORD_KEY);
    storage.removeItem(YANDEX_MAIL_FN_URL_KEY);
  } catch {
    // ignore
  }
}

export function getEmailSignature(): string {
  const storage = getStorage();
  if (!storage) return '';
  try {
    return (storage.getItem(EMAIL_SIGNATURE_KEY) ?? '').replace(/\r\n/g, '\n').trim();
  } catch {
    return '';
  }
}

export function saveEmailSignature(signature: string): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    const clean = signature.replace(/\r\n/g, '\n').trim();
    if (clean) {
      storage.setItem(EMAIL_SIGNATURE_KEY, clean);
    } else {
      storage.removeItem(EMAIL_SIGNATURE_KEY);
    }
  } catch {
    // ignore
  }
}

export function clearLocalEmailSignature(): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(EMAIL_SIGNATURE_KEY);
  } catch {
    // ignore
  }
}

export async function syncEmailSignatureToCloud(
  signature: string,
  client: SupabaseClient | null = supabaseClient
): Promise<void> {
  if (!client) return;
  const clean = signature.replace(/\r\n/g, '\n').trim();
  const { data: sessionData } = await client.auth.getSession();
  if (!sessionData.session) return;
  const { error } = await client.auth.updateUser({
    data: { email_signature: clean },
  });
  if (error) {
    throw new Error(`Сохранение подписи: ${error.message}`);
  }
}

export function appendEmailSignature(body: string, signature: string): string {
  const normalizedBody = body.replace(/\r\n/g, '\n');
  const cleanBody = normalizedBody.trimEnd();
  const cleanSig = signature.replace(/\r\n/g, '\n').trim();

  if (!cleanSig) return normalizedBody;
  if (!cleanBody) return cleanSig;
  if (cleanBody.endsWith(cleanSig)) return normalizedBody;

  const trimmedSigNoDash = cleanSig.replace(/^--\s*\n?/, '').trim();
  if (trimmedSigNoDash && cleanBody.endsWith(trimmedSigNoDash)) {
    return normalizedBody;
  }

  if (cleanSig.startsWith('--')) {
    return `${cleanBody}\n\n${cleanSig}`;
  }
  return `${cleanBody}\n\n--\n${cleanSig}`;
}

export interface SavedEmailDraft {
  toEmails: string[];
  ccEmails: string[];
  toDraftInput: string;
  ccDraftInput: string;
  recipient: 'anton' | 'director' | 'other';
  selectedId: string;
  subject: string;
  body: string;
  isBodyManuallyEdited: boolean;
  includeRequestTag: boolean;
  attachExcel: boolean;
  selectedInvoiceIds: string[];
  includeSignature: boolean;
  primaryContactId: string;
  additionalContactIds: string[];
  updatedAt: string;
}

const MAX_SAVED_EMAIL_DRAFTS = 30;

export function buildEmailDraftKey(request: {
  id: string;
  ownerId?: string | null;
  orgId?: string | null;
}): string {
  return `${request.orgId || 'personal'}:${request.ownerId || 'local'}:${request.id}`;
}

function readAllEmailDrafts(): Record<string, SavedEmailDraft> {
  const storage = getStorage();
  if (!storage) return {};
  try {
    const raw = storage.getItem(EMAIL_DRAFTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, SavedEmailDraft>;
  } catch {
    return {};
  }
}

function writeAllEmailDrafts(drafts: Record<string, SavedEmailDraft>): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    const entries = Object.entries(drafts);
    if (entries.length === 0) {
      storage.removeItem(EMAIL_DRAFTS_KEY);
      return;
    }
    const trimmed =
      entries.length > MAX_SAVED_EMAIL_DRAFTS
        ? Object.fromEntries(
            entries
              .sort(([, a], [, b]) => Date.parse(b.updatedAt || '') - Date.parse(a.updatedAt || ''))
              .slice(0, MAX_SAVED_EMAIL_DRAFTS)
          )
        : drafts;
    storage.setItem(EMAIL_DRAFTS_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore
  }
}

export function getEmailDraft(draftKey: string): SavedEmailDraft | null {
  if (!draftKey) return null;
  const drafts = readAllEmailDrafts();
  const entry = drafts[draftKey];
  if (!entry || typeof entry !== 'object') return null;
  return {
    toEmails: Array.isArray(entry.toEmails)
      ? entry.toEmails.filter((v): v is string => typeof v === 'string')
      : [],
    ccEmails: Array.isArray(entry.ccEmails)
      ? entry.ccEmails.filter((v): v is string => typeof v === 'string')
      : [],
    toDraftInput: typeof entry.toDraftInput === 'string' ? entry.toDraftInput : '',
    ccDraftInput: typeof entry.ccDraftInput === 'string' ? entry.ccDraftInput : '',
    recipient:
      entry.recipient === 'director' || entry.recipient === 'other' ? entry.recipient : 'anton',
    selectedId: typeof entry.selectedId === 'string' ? entry.selectedId : 'anton_new',
    subject: typeof entry.subject === 'string' ? entry.subject : '',
    body: typeof entry.body === 'string' ? entry.body : '',
    isBodyManuallyEdited: Boolean(entry.isBodyManuallyEdited),
    includeRequestTag: entry.includeRequestTag !== false,
    attachExcel: entry.attachExcel !== false,
    selectedInvoiceIds: Array.isArray(entry.selectedInvoiceIds)
      ? entry.selectedInvoiceIds.filter((v): v is string => typeof v === 'string')
      : [],
    includeSignature: Boolean(entry.includeSignature),
    primaryContactId: typeof entry.primaryContactId === 'string' ? entry.primaryContactId : '',
    additionalContactIds: Array.isArray(entry.additionalContactIds)
      ? entry.additionalContactIds.filter((v): v is string => typeof v === 'string')
      : [],
    updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : '',
  };
}

export function saveEmailDraft(draftKey: string, draft: SavedEmailDraft): void {
  if (!draftKey) return;
  const drafts = readAllEmailDrafts();
  drafts[draftKey] = draft;
  writeAllEmailDrafts(drafts);
}

export function clearEmailDraft(draftKey: string): void {
  if (!draftKey) return;
  const drafts = readAllEmailDrafts();
  if (!(draftKey in drafts)) return;
  delete drafts[draftKey];
  writeAllEmailDrafts(drafts);
}

export function clearAllEmailDrafts(): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(EMAIL_DRAFTS_KEY);
  } catch {
    // ignore
  }
}

export function hasYandexMailAutoConfig(config: YandexMailConfig = getYandexMailConfig()): boolean {
  return Boolean(
    config.address.trim() &&
      config.address.includes('@') &&
      config.appPassword.trim() &&
      config.functionUrl.trim()
  );
}

export function ensureRequestTagInSubject(subject: string, requestId: string): string {
  const cleanId = requestId.trim();
  const cleanSubject = subject.trim();
  if (!cleanId) return cleanSubject;
  const tag = `[${cleanId}]`;
  if (cleanSubject.toUpperCase().includes(tag.toUpperCase())) {
    return cleanSubject;
  }
  return cleanSubject ? `${cleanSubject} ${tag}` : `Заявка ${tag}`;
}

export function buildYandexComposeUrl(params: {
  to: string[];
  cc?: string[];
  subject: string;
  body: string;
}): string {
  const query = new URLSearchParams();
  const toClean = params.to.map((e) => e.trim()).filter(Boolean).join(',');
  const ccClean = (params.cc ?? []).map((e) => e.trim()).filter(Boolean).join(',');
  if (toClean) query.set('to', toClean);
  if (ccClean) query.set('cc', ccClean);
  if (params.subject.trim()) query.set('subject', params.subject.trim());
  if (params.body.trim()) query.set('body', params.body.trim());
  return `https://mail.yandex.ru/compose?${query.toString()}`;
}

export interface EmailAttachmentPayload {
  filename: string;
  contentBase64: string;
  contentType?: string;
}

export async function testYandexMailConnection(
  config: YandexMailConfig = getYandexMailConfig()
): Promise<string> {
  if (!config.functionUrl.trim()) {
    throw new Error('Укажите URL функции Yandex Cloud (инструкция доступна по кнопке выше)');
  }
  if (!config.address.trim() || !config.address.includes('@')) {
    throw new Error('Укажите корректный адрес Яндекс.Почты');
  }
  if (!config.appPassword.trim()) {
    throw new Error('Укажите пароль приложения Яндекс.Почты');
  }

  const token = await getCurrentAccessToken();
  const response = await fetch(config.functionUrl.trim(), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { 'X-Supabase-Auth': token } : {}),
    },
    body: JSON.stringify({
      action: 'test',
      fromEmail: config.address.trim().toLowerCase(),
      appPassword: config.appPassword.trim(),
    }),
  });

  const data = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    message?: string;
    error?: string;
    errorMessage?: string;
  };
  if (!response.ok || !data.ok) {
    throw new Error(
      data.error || data.errorMessage || `Ошибка проверки почты (HTTP ${response.status})`
    );
  }
  return data.message || 'Яндекс.Почта успешно подключена!';
}

export async function sendYandexSmtpEmail(params: {
  to: string[];
  cc?: string[];
  subject: string;
  text: string;
  senderName?: string;
  attachments?: EmailAttachmentPayload[];
  config?: YandexMailConfig;
}): Promise<{ messageId: string | null }> {
  const cfg = params.config ?? getYandexMailConfig();
  if (!hasYandexMailAutoConfig(cfg)) {
    throw new Error(
      'Сначала настройте адрес @yandex.ru, пароль приложения и URL Yandex Cloud Function в Настройках → Почта'
    );
  }

  const token = await getCurrentAccessToken();
  const response = await fetch(cfg.functionUrl.trim(), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { 'X-Supabase-Auth': token } : {}),
    },
    body: JSON.stringify({
      action: 'send',
      fromEmail: cfg.address.trim().toLowerCase(),
      appPassword: cfg.appPassword.trim(),
      senderName: params.senderName?.trim() || '',
      to: params.to,
      cc: params.cc ?? [],
      subject: params.subject,
      text: params.text,
      attachments: params.attachments ?? [],
    }),
  });

  const data = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    messageId?: string | null;
    error?: string;
    errorMessage?: string;
  };
  if (!response.ok || !data.ok) {
    throw new Error(
      data.error || data.errorMessage || `Не удалось отправить письмо (HTTP ${response.status})`
    );
  }
  return { messageId: data.messageId ?? null };
}

interface DbEmailRow {
  id: string;
  request_owner_id: string;
  request_id: string;
  org_id: string | null;
  sender_id: string;
  sender_name: string;
  sender_email: string;
  to_emails: string[];
  cc_emails: string[];
  subject: string;
  body: string;
  attachments: string[];
  delivery_mode: EmailDeliveryMode;
  created_at: string;
}

function mapEmailRow(row: DbEmailRow): RequestEmailLog {
  return {
    id: row.id,
    requestOwnerId: row.request_owner_id,
    requestId: row.request_id,
    orgId: row.org_id,
    senderId: row.sender_id,
    senderName: row.sender_name || 'Участник',
    senderEmail: row.sender_email || '',
    toEmails: Array.isArray(row.to_emails) ? row.to_emails : [],
    ccEmails: Array.isArray(row.cc_emails) ? row.cc_emails : [],
    subject: row.subject,
    body: row.body ?? '',
    attachments: Array.isArray(row.attachments) ? row.attachments : [],
    deliveryMode: row.delivery_mode ?? 'yandex_compose',
    createdAt: row.created_at,
  };
}

export async function fetchRequestEmails(
  requestOwnerId: string,
  requestId: string,
  client: SupabaseClient | null = supabaseClient
): Promise<RequestEmailLog[]> {
  if (!client || !requestOwnerId || !requestId) return [];
  const { data, error } = await client
    .from('request_emails')
    .select('*')
    .eq('request_owner_id', requestOwnerId)
    .eq('request_id', requestId)
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(`Журнал писем: ${error.message}`);
  }
  return ((data ?? []) as DbEmailRow[]).map(mapEmailRow);
}

export async function logRequestEmail(
  params: {
    requestOwnerId: string;
    requestId: string;
    toEmails: string[];
    ccEmails: string[];
    subject: string;
    body: string;
    attachments: string[];
    deliveryMode: EmailDeliveryMode;
    senderEmail?: string;
  },
  client: SupabaseClient | null = supabaseClient
): Promise<RequestEmailLog | null> {
  if (!client || !params.requestOwnerId || !params.requestId) return null;

  const { data, error } = await client.rpc('log_request_email', {
    p_request_owner_id: params.requestOwnerId,
    p_request_id: params.requestId,
    p_to_emails: params.toEmails,
    p_cc_emails: params.ccEmails,
    p_subject: params.subject,
    p_body: params.body,
    p_attachments: params.attachments,
    p_delivery_mode: params.deliveryMode,
    p_sender_email: params.senderEmail ?? '',
  });

  if (error) {
    throw new Error(error.message || 'Не удалось сохранить письмо в журнал');
  }

  const payload = (data ?? {}) as {
    emailLog?: RequestEmailLog;
    notificationIds?: string[];
  };

  if (Array.isArray(payload.notificationIds)) {
    for (const id of payload.notificationIds) {
      if (id) void triggerPushForNotification(id);
    }
  }

  return payload.emailLog ?? null;
}
