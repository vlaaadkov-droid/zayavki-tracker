import type { SupabaseClient } from '@supabase/supabase-js';
import { getPublicMemberRoleShortLabel } from '../constants/organization';
import type {
  EmailContact,
  EmailDeliveryMode,
  MailProvider,
  OrganizationMember,
  OrganizationSupplier,
  RequestEmailLog,
  SmtpPort,
  YandexMailConfig,
} from '../types/procurement';
import { triggerPushForNotification } from './pushService';
import { getCurrentAccessToken, supabaseClient } from './supabaseClient';

export const YANDEX_MAIL_ADDRESS_KEY = 'procurement_ymail_addr_v1';
export const YANDEX_MAIL_PASSWORD_KEY = 'procurement_ymail_pass_v1';
export const YANDEX_MAIL_FN_URL_KEY = 'procurement_ymail_fn_v1';
export const YANDEX_MAIL_SMTP_META_KEY = 'procurement_mail_smtp_meta_v1';
export const EMAIL_SIGNATURE_KEY = 'procurement_email_signature_v1';
export const EMAIL_DRAFTS_KEY = 'procurement_email_drafts_v1';
export const KNOWN_EMAILS_KEY = 'procurement_known_emails_v1';
export const DEFAULT_YANDEX_MAIL_FUNCTION_URL =
  'https://functions.yandexcloud.net/d4en24eh5fshvhttlvdg';
export const MAX_EMAIL_ATTACHMENTS_BYTES = 2_500_000;

function estimateBase64Bytes(base64: string): number {
  const clean = base64.replace(/\s+/g, '');
  if (!clean) return 0;
  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((clean.length * 3) / 4) - padding);
}

function getStorage(): Storage | null {
  try {
    return typeof globalThis !== 'undefined' && 'localStorage' in globalThis
      ? (globalThis.localStorage ?? null)
      : null;
  } catch {
    return null;
  }
}

export interface MailProviderPreset {
  id: MailProvider;
  label: string;
  host: string;
  port: SmtpPort;
  secure: boolean;
  defaultBccSelf: boolean;
  appPasswordUrl?: string;
  guideSteps: string[];
}

export const MAIL_PROVIDER_ORDER: MailProvider[] = [
  'yandex',
  'mailru',
  'gmail',
  'rambler',
  'custom',
];

export const MAIL_PROVIDER_PRESETS: Record<MailProvider, MailProviderPreset> = {
  yandex: {
    id: 'yandex',
    label: 'Яндекс / Яндекс 360',
    host: 'smtp.yandex.ru',
    port: 465,
    secure: true,
    defaultBccSelf: false,
    appPasswordUrl: 'https://id.yandex.ru/security/app-passwords',
    guideSteps: [
      'Откройте Яндекс ID → Безопасность → Пароли приложений.',
      'Создайте пароль для приложения типа «Почта».',
      'В настройках Яндекс.Почты включите доступ «С сервера imap.yandex.ru по протоколу IMAP».',
    ],
  },
  mailru: {
    id: 'mailru',
    label: 'Mail.ru / VK WorkMail',
    host: 'smtp.mail.ru',
    port: 465,
    secure: true,
    defaultBccSelf: true,
    appPasswordUrl: 'https://account.mail.ru/user/2-step-auth/passwords/',
    guideSteps: [
      'Проверьте привязку телефона (id.mail.ru/contacts) и откройте «Пароли для внешних приложений».',
      'Нажмите «Создать», задайте название (например, «Трекер заявок»), нажмите «Продолжить», выберите «Полный доступ к Почте» и снова «Продолжить».',
      'Скопируйте пароль и вставьте его ниже (с обычным паролем от почты войти не получится).',
    ],
  },
  gmail: {
    id: 'gmail',
    label: 'Gmail / Google Workspace',
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    defaultBccSelf: false,
    appPasswordUrl: 'https://myaccount.google.com/apppasswords',
    guideSteps: [
      'Включите двухфакторную аутентификацию в аккаунте Google (если ещё не включена).',
      'Откройте страницу «Пароли приложений» (myaccount.google.com/apppasswords).',
      'Создайте пароль для «Почты» (16 букв) и вставьте его ниже.',
    ],
  },
  rambler: {
    id: 'rambler',
    label: 'Rambler',
    host: 'smtp.rambler.ru',
    port: 465,
    secure: true,
    defaultBccSelf: false,
    appPasswordUrl: 'https://id.rambler.ru/account/app-passwords',
    guideSteps: [
      'Откройте Настройки безопасности Rambler ID → Почтовые программы (IMAP/SMTP).',
      'Включите доступ почтовых программ по SMTP и создайте пароль приложения.',
      'Вставьте созданный пароль ниже.',
    ],
  },
  custom: {
    id: 'custom',
    label: 'Свой SMTP-сервер (корпоративная почта)',
    host: '',
    port: 465,
    secure: true,
    defaultBccSelf: true,
    guideSteps: [
      'Уточните у системного администратора адрес SMTP-сервера (например, mail.company.ru) и порт (465 SSL или 587 STARTTLS).',
      'Если логин для входа на почту отличается от e-mail — укажите его в поле «Логин SMTP».',
      'После сохранения нажмите «Проверить и отправить тест себе».',
    ],
  },
};

export function normalizeMailProvider(raw: unknown): MailProvider {
  if (
    raw === 'yandex' ||
    raw === 'mailru' ||
    raw === 'gmail' ||
    raw === 'rambler' ||
    raw === 'custom'
  ) {
    return raw;
  }
  return 'yandex';
}

export function normalizeSmtpPort(raw: unknown): SmtpPort {
  const num = Number(raw);
  if (num === 587) return 587;
  if (num === 2525) return 2525;
  return 465;
}

export function detectMailProviderByEmail(email: string): {
  provider: MailProvider | null;
  isCorporateDomain: boolean;
} {
  const clean = email.trim().toLowerCase();
  const atIdx = clean.lastIndexOf('@');
  if (atIdx < 1) return { provider: null, isCorporateDomain: false };
  const domain = clean.slice(atIdx + 1).trim();
  if (!domain || !domain.includes('.')) {
    return { provider: null, isCorporateDomain: false };
  }
  if (
    domain === 'yandex.ru' ||
    domain === 'ya.ru' ||
    domain === 'yandex.com' ||
    domain === 'yandex.by' ||
    domain === 'yandex.kz'
  ) {
    return { provider: 'yandex', isCorporateDomain: false };
  }
  if (
    domain === 'mail.ru' ||
    domain === 'bk.ru' ||
    domain === 'list.ru' ||
    domain === 'inbox.ru' ||
    domain === 'internet.ru'
  ) {
    return { provider: 'mailru', isCorporateDomain: false };
  }
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    return { provider: 'gmail', isCorporateDomain: false };
  }
  if (
    domain === 'rambler.ru' ||
    domain === 'lenta.ru' ||
    domain === 'myrambler.ru' ||
    domain === 'ro.ru' ||
    domain === 'autorambler.ru'
  ) {
    return { provider: 'rambler', isCorporateDomain: false };
  }
  return { provider: null, isCorporateDomain: true };
}

export function resolveEffectiveSmtpSettings(config: YandexMailConfig): {
  provider: MailProvider;
  host: string;
  port: SmtpPort;
  secure: boolean;
  login: string;
  fromEmail: string;
  fromName: string;
  bccSelf: boolean;
} {
  const provider = normalizeMailProvider(config.provider);
  const preset = MAIL_PROVIDER_PRESETS[provider];
  const fromEmail = config.address.trim().toLowerCase();
  const port: SmtpPort =
    provider === 'custom' ? normalizeSmtpPort(config.smtpPort) : preset.port;
  const host =
    provider === 'custom'
      ? (config.smtpHost ?? '').trim().toLowerCase()
      : preset.host;
  const secure = provider === 'custom' ? port === 465 : preset.secure;
  const login =
    provider === 'custom' && config.smtpLogin?.trim()
      ? config.smtpLogin.trim()
      : fromEmail;
  const fromName = (config.senderName ?? '').trim();
  const bccSelf =
    typeof config.bccSelf === 'boolean' ? config.bccSelf : preset.defaultBccSelf;

  return {
    provider,
    host,
    port,
    secure,
    login,
    fromEmail,
    fromName,
    bccSelf,
  };
}

export function normalizeYandexAppPassword(raw: string): string {
  return raw.replace(/\s+/g, '');
}

interface StoredSmtpMeta {
  provider?: MailProvider;
  smtpHost?: string;
  smtpPort?: SmtpPort;
  smtpSecure?: boolean;
  smtpLogin?: string;
  senderName?: string;
  bccSelf?: boolean;
}

export function getYandexMailConfig(): YandexMailConfig {
  const storage = getStorage();
  try {
    const storedUrl = (storage?.getItem(YANDEX_MAIL_FN_URL_KEY) ?? '')
      .trim()
      .replace(/\/$/, '');
    let meta: StoredSmtpMeta = {};
    const rawMeta = storage?.getItem(YANDEX_MAIL_SMTP_META_KEY);
    if (rawMeta) {
      const parsed = JSON.parse(rawMeta) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        meta = parsed as StoredSmtpMeta;
      }
    }
    const provider = normalizeMailProvider(meta.provider);
    const preset = MAIL_PROVIDER_PRESETS[provider];
    const smtpPort = normalizeSmtpPort(meta.smtpPort ?? preset.port);
    return {
      address: (storage?.getItem(YANDEX_MAIL_ADDRESS_KEY) ?? '').trim().toLowerCase(),
      appPassword: normalizeYandexAppPassword(storage?.getItem(YANDEX_MAIL_PASSWORD_KEY) ?? ''),
      functionUrl: storedUrl || DEFAULT_YANDEX_MAIL_FUNCTION_URL,
      provider,
      smtpHost: (meta.smtpHost ?? preset.host).trim().toLowerCase(),
      smtpPort,
      smtpSecure: typeof meta.smtpSecure === 'boolean' ? meta.smtpSecure : smtpPort === 465,
      smtpLogin: (meta.smtpLogin ?? '').trim(),
      senderName: (meta.senderName ?? '').trim(),
      bccSelf:
        typeof meta.bccSelf === 'boolean' ? meta.bccSelf : preset.defaultBccSelf,
    };
  } catch {
    return {
      address: '',
      appPassword: '',
      functionUrl: DEFAULT_YANDEX_MAIL_FUNCTION_URL,
      provider: 'yandex',
      smtpHost: 'smtp.yandex.ru',
      smtpPort: 465,
      smtpSecure: true,
      smtpLogin: '',
      senderName: '',
      bccSelf: false,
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
      const clean = normalizeYandexAppPassword(config.appPassword);
      if (clean) storage.setItem(YANDEX_MAIL_PASSWORD_KEY, clean);
      else storage.removeItem(YANDEX_MAIL_PASSWORD_KEY);
    }
    if (config.functionUrl !== undefined) {
      const clean = config.functionUrl.trim().replace(/\/$/, '');
      if (clean) storage.setItem(YANDEX_MAIL_FN_URL_KEY, clean);
      else storage.removeItem(YANDEX_MAIL_FN_URL_KEY);
    }
    if (
      config.provider !== undefined ||
      config.smtpHost !== undefined ||
      config.smtpPort !== undefined ||
      config.smtpSecure !== undefined ||
      config.smtpLogin !== undefined ||
      config.senderName !== undefined ||
      config.bccSelf !== undefined
    ) {
      const current = getYandexMailConfig();
      const nextProvider = normalizeMailProvider(config.provider ?? current.provider);
      const preset = MAIL_PROVIDER_PRESETS[nextProvider];
      const nextPort = normalizeSmtpPort(config.smtpPort ?? current.smtpPort ?? preset.port);
      const nextMeta: StoredSmtpMeta = {
        provider: nextProvider,
        smtpHost:
          (config.smtpHost ?? current.smtpHost ?? preset.host).trim().toLowerCase() ||
          preset.host,
        smtpPort: nextPort,
        smtpSecure:
          typeof config.smtpSecure === 'boolean'
            ? config.smtpSecure
            : nextPort === 465,
        smtpLogin: (config.smtpLogin ?? current.smtpLogin ?? '').trim(),
        senderName: (config.senderName ?? current.senderName ?? '').trim(),
        bccSelf:
          typeof config.bccSelf === 'boolean'
            ? config.bccSelf
            : typeof current.bccSelf === 'boolean'
              ? current.bccSelf
              : preset.defaultBccSelf,
      };
      storage.setItem(YANDEX_MAIL_SMTP_META_KEY, JSON.stringify(nextMeta));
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
    storage.removeItem(YANDEX_MAIL_SMTP_META_KEY);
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
  const effective = resolveEffectiveSmtpSettings(config);
  return Boolean(
    effective.fromEmail &&
      effective.fromEmail.includes('@') &&
      effective.host &&
      normalizeYandexAppPassword(config.appPassword) &&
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
  config: YandexMailConfig = getYandexMailConfig(),
  options: { sendTestEmail?: boolean } = {}
): Promise<string> {
  const normalizedPassword = normalizeYandexAppPassword(config.appPassword);
  const effective = resolveEffectiveSmtpSettings(config);
  if (!config.functionUrl.trim()) {
    throw new Error('Укажите URL функции Yandex Cloud');
  }
  if (!effective.fromEmail || !effective.fromEmail.includes('@')) {
    throw new Error('Укажите корректный адрес электронной почты');
  }
  if (!effective.host) {
    throw new Error('Укажите адрес SMTP-сервера (например, mail.company.ru)');
  }
  if (!normalizedPassword) {
    throw new Error('Укажите пароль приложения или SMTP-пароль');
  }

  const token = await getCurrentAccessToken();
  const response = await fetch(config.functionUrl.trim(), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { 'X-Supabase-Auth': token } : {}),
    },
    body: JSON.stringify({
      action: options.sendTestEmail ? 'test_send' : 'test',
      host: effective.host,
      port: effective.port,
      secure: effective.secure,
      login: effective.login,
      password: normalizedPassword,
      fromEmail: effective.fromEmail,
      fromName: effective.fromName,
      appPassword: normalizedPassword,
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
  return data.message || 'Подключение к почтовому серверу успешно!';
}

export async function sendYandexSmtpEmail(params: {
  to: string[];
  cc?: string[];
  subject: string;
  text: string;
  senderName?: string;
  attachments?: EmailAttachmentPayload[];
  config?: YandexMailConfig;
}): Promise<{
  messageId: string | null;
  savedToSent?: boolean;
  sentFolder?: string | null;
  sentFolderError?: string | null;
}> {
  const cfg = params.config ?? getYandexMailConfig();
  if (!hasYandexMailAutoConfig(cfg)) {
    throw new Error(
      'Сначала настройте почту для отправки в Настройках → Почта'
    );
  }

  const effective = resolveEffectiveSmtpSettings(cfg);
  const normalizedPassword = normalizeYandexAppPassword(cfg.appPassword);

  const attachments = params.attachments ?? [];
  const totalAttachmentBytes = attachments.reduce(
    (sum, att) => sum + estimateBase64Bytes(att.contentBase64 || ''),
    0
  );
  if (totalAttachmentBytes > MAX_EMAIL_ATTACHMENTS_BYTES) {
    throw new Error(
      'Суммарный размер вложений превышает 2,4 МБ (лимит функции отправки) — снимите часть файлов'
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
      host: effective.host,
      port: effective.port,
      secure: effective.secure,
      login: effective.login,
      password: normalizedPassword,
      fromEmail: effective.fromEmail,
      fromName: params.senderName?.trim() || effective.fromName || '',
      senderName: params.senderName?.trim() || effective.fromName || '',
      appPassword: normalizedPassword,
      to: params.to,
      cc: params.cc ?? [],
      bcc: effective.bccSelf ? [effective.fromEmail] : [],
      subject: params.subject,
      text: params.text,
      attachments: params.attachments ?? [],
    }),
  });

  const data = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    messageId?: string | null;
    savedToSent?: boolean;
    sentFolder?: string | null;
    sentFolderError?: string | null;
    error?: string;
    errorMessage?: string;
  };
  if (!response.ok || !data.ok) {
    throw new Error(
      data.error || data.errorMessage || `Не удалось отправить письмо (HTTP ${response.status})`
    );
  }
  return {
    messageId: data.messageId ?? null,
    savedToSent: data.savedToSent,
    sentFolder: data.sentFolder ?? null,
    sentFolderError: data.sentFolderError ?? null,
  };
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

const MAX_KNOWN_EMAILS = 200;
const EMAIL_ADDRESS_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface KnownEmailEntry {
  email: string;
  label?: string;
  count: number;
  lastUsedAt: string;
}

export interface EmailSuggestionItem {
  email: string;
  label: string;
  subtitle?: string;
  source: 'member' | 'supplier' | 'contact' | 'recent';
  usageCount: number;
}

export function normalizeKnownEmailEntries(raw: unknown): KnownEmailEntry[] {
  if (!Array.isArray(raw)) return [];
  const byEmail = new Map<string, KnownEmailEntry>();

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rawEmail =
      typeof (item as { email?: unknown }).email === 'string'
        ? (item as { email: string }).email.trim().toLowerCase()
        : '';
    if (!EMAIL_ADDRESS_RE.test(rawEmail)) continue;

    const rawLabel =
      typeof (item as { label?: unknown }).label === 'string'
        ? (item as { label: string }).label.trim()
        : '';
    const rawCount = Number((item as { count?: unknown }).count);
    const count = Number.isFinite(rawCount) && rawCount > 0 ? Math.floor(rawCount) : 1;
    const rawLastUsedAt =
      typeof (item as { lastUsedAt?: unknown }).lastUsedAt === 'string'
        ? (item as { lastUsedAt: string }).lastUsedAt.trim()
        : '';
    const lastUsedAt = rawLastUsedAt || new Date(0).toISOString();

    const existing = byEmail.get(rawEmail);
    if (!existing) {
      byEmail.set(rawEmail, {
        email: rawEmail,
        ...(rawLabel ? { label: rawLabel } : {}),
        count,
        lastUsedAt,
      });
    } else {
      const nextTime =
        Date.parse(lastUsedAt) > Date.parse(existing.lastUsedAt)
          ? lastUsedAt
          : existing.lastUsedAt;
      byEmail.set(rawEmail, {
        email: rawEmail,
        ...(rawLabel || existing.label ? { label: rawLabel || existing.label } : {}),
        count: Math.max(existing.count, count),
        lastUsedAt: nextTime,
      });
    }
  }

  return Array.from(byEmail.values())
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return (Date.parse(b.lastUsedAt) || 0) - (Date.parse(a.lastUsedAt) || 0);
    })
    .slice(0, MAX_KNOWN_EMAILS);
}

export function getKnownEmails(): KnownEmailEntry[] {
  const storage = getStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(KNOWN_EMAILS_KEY);
    if (!raw) return [];
    return normalizeKnownEmailEntries(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function saveKnownEmails(entries: KnownEmailEntry[]): KnownEmailEntry[] {
  const normalized = normalizeKnownEmailEntries(entries);
  const storage = getStorage();
  if (!storage) return normalized;
  try {
    if (normalized.length === 0) {
      storage.removeItem(KNOWN_EMAILS_KEY);
    } else {
      storage.setItem(KNOWN_EMAILS_KEY, JSON.stringify(normalized));
    }
  } catch {
    // ignore
  }
  return normalized;
}

export function clearLocalKnownEmails(): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(KNOWN_EMAILS_KEY);
  } catch {
    // ignore
  }
}

export function mergeKnownEmailLists(
  primary: KnownEmailEntry[],
  secondary: KnownEmailEntry[]
): KnownEmailEntry[] {
  return normalizeKnownEmailEntries([...primary, ...secondary]);
}

export function rememberKnownEmails(
  items: Array<string | { email: string; label?: string }>
): KnownEmailEntry[] {
  const current = getKnownEmails();
  const map = new Map<string, KnownEmailEntry>();
  for (const entry of current) {
    map.set(entry.email, entry);
  }

  const nowIso = new Date().toISOString();
  let changed = false;

  for (const item of items) {
    const rawEmail = typeof item === 'string' ? item : item.email;
    const rawLabel = typeof item === 'string' ? '' : (item.label ?? '').trim();
    const cleanEmail = rawEmail.trim().toLowerCase();
    if (!EMAIL_ADDRESS_RE.test(cleanEmail)) continue;

    changed = true;
    const existing = map.get(cleanEmail);
    if (existing) {
      map.set(cleanEmail, {
        email: cleanEmail,
        ...(rawLabel || existing.label ? { label: rawLabel || existing.label } : {}),
        count: existing.count + 1,
        lastUsedAt: nowIso,
      });
    } else {
      map.set(cleanEmail, {
        email: cleanEmail,
        ...(rawLabel ? { label: rawLabel } : {}),
        count: 1,
        lastUsedAt: nowIso,
      });
    }
  }

  if (!changed) return current;
  return saveKnownEmails(Array.from(map.values()));
}

export async function syncKnownEmailsToCloud(
  entries: KnownEmailEntry[],
  client: SupabaseClient | null = supabaseClient
): Promise<void> {
  if (!client) return;
  const { data: sessionData } = await client.auth.getSession();
  if (!sessionData.session) return;
  const trimmed = normalizeKnownEmailEntries(entries).slice(0, 100);
  await client.auth.updateUser({
    data: { known_emails: trimmed },
  });
}

export async function fetchRecentLoggedEmails(
  client: SupabaseClient | null = supabaseClient
): Promise<KnownEmailEntry[]> {
  if (!client) return [];
  try {
    const { data, error } = await client
      .from('request_emails')
      .select('to_emails, cc_emails, created_at')
      .order('created_at', { ascending: false })
      .limit(50);

    if (error || !Array.isArray(data)) return [];
    const collected: KnownEmailEntry[] = [];
    for (const row of data as Array<{
      to_emails?: unknown;
      cc_emails?: unknown;
      created_at?: unknown;
    }>) {
      const createdAt =
        typeof row.created_at === 'string' && row.created_at
          ? row.created_at
          : new Date(0).toISOString();
      const lists = [row.to_emails, row.cc_emails];
      for (const list of lists) {
        if (!Array.isArray(list)) continue;
        for (const raw of list) {
          if (typeof raw !== 'string') continue;
          const clean = raw.trim().toLowerCase();
          if (!EMAIL_ADDRESS_RE.test(clean)) continue;
          collected.push({ email: clean, count: 1, lastUsedAt: createdAt });
        }
      }
    }
    return normalizeKnownEmailEntries(collected);
  } catch {
    return [];
  }
}

const SOURCE_PRIORITY: Record<EmailSuggestionItem['source'], number> = {
  member: 0,
  supplier: 1,
  contact: 2,
  recent: 3,
};

export function searchEmailSuggestions(params: {
  query: string;
  excludeEmails?: string[];
  orgMembers?: OrganizationMember[];
  orgSuppliers?: OrganizationSupplier[];
  personalContacts?: EmailContact[];
  knownEmails?: KnownEmailEntry[];
  limit?: number;
}): EmailSuggestionItem[] {
  const {
    query,
    excludeEmails = [],
    orgMembers = [],
    orgSuppliers = [],
    personalContacts = [],
    knownEmails = [],
    limit = 8,
  } = params;

  const excluded = new Set(excludeEmails.map((e) => e.trim().toLowerCase()).filter(Boolean));
  const pool = new Map<string, EmailSuggestionItem>();

  const usageByEmail = new Map<string, number>();
  for (const k of knownEmails) {
    const clean = k.email.trim().toLowerCase();
    if (!EMAIL_ADDRESS_RE.test(clean)) continue;
    usageByEmail.set(clean, Math.max(usageByEmail.get(clean) ?? 0, k.count));
  }

  for (const m of orgMembers) {
    if (!m.isActive || !m.email) continue;
    const email = m.email.trim().toLowerCase();
    if (!EMAIL_ADDRESS_RE.test(email) || excluded.has(email) || pool.has(email)) continue;

    const label = m.fullName.trim() || (m.loginId ? `@${m.loginId}` : email);
    const roleLabel = getPublicMemberRoleShortLabel(m.role, m.position);
    const subParts = [m.position.trim() || roleLabel, m.loginId ? `@${m.loginId}` : ''].filter(
      Boolean
    );
    pool.set(email, {
      email,
      label,
      subtitle: subParts.join(' · ') || 'Сотрудник',
      source: 'member',
      usageCount: usageByEmail.get(email) ?? 0,
    });
  }

  for (const s of orgSuppliers) {
    if (!s.email) continue;
    const email = s.email.trim().toLowerCase();
    if (!EMAIL_ADDRESS_RE.test(email) || excluded.has(email) || pool.has(email)) continue;

    const subParts = ['Поставщик', s.contactName.trim()].filter(Boolean);
    pool.set(email, {
      email,
      label: s.name.trim() || email,
      subtitle: subParts.join(' · '),
      source: 'supplier',
      usageCount: usageByEmail.get(email) ?? 0,
    });
  }

  for (const c of personalContacts) {
    if (!c.email) continue;
    const email = c.email.trim().toLowerCase();
    if (!EMAIL_ADDRESS_RE.test(email) || excluded.has(email) || pool.has(email)) continue;

    const fio = [c.lastName, c.firstName, c.middleName]
      .map((part) => part.trim())
      .filter(Boolean)
      .join(' ');
    const label = fio || c.position.trim() || email;
    pool.set(email, {
      email,
      label,
      subtitle: c.position.trim() || 'Контакт',
      source: 'contact',
      usageCount: usageByEmail.get(email) ?? 0,
    });
  }

  for (const k of knownEmails) {
    const email = k.email.trim().toLowerCase();
    if (!EMAIL_ADDRESS_RE.test(email) || excluded.has(email) || pool.has(email)) continue;

    pool.set(email, {
      email,
      label: k.label?.trim() || email,
      subtitle: 'Ранее использовался',
      source: 'recent',
      usageCount: k.count,
    });
  }

  const normalizedQuery = query.trim().toLowerCase();
  const tokens = normalizedQuery.split(/\s+/).filter(Boolean);

  const scored: Array<{ item: EmailSuggestionItem; score: number }> = [];

  for (const item of pool.values()) {
    const emailLower = item.email.toLowerCase();
    const labelLower = item.label.toLowerCase();
    const subtitleLower = (item.subtitle ?? '').toLowerCase();
    const searchable = `${emailLower} ${labelLower} ${subtitleLower}`;

    if (tokens.length > 0 && !tokens.every((t) => searchable.includes(t))) {
      continue;
    }

    let score = 0;
    if (normalizedQuery) {
      const q = tokens[0] ?? normalizedQuery;
      const labelWords = labelLower.split(/[\s,._@-]+/).filter(Boolean);
      if (emailLower.startsWith(normalizedQuery) || emailLower.startsWith(q)) {
        score = 3;
      } else if (labelWords.some((w) => w.startsWith(q)) || labelLower.startsWith(normalizedQuery)) {
        score = 2;
      } else if (subtitleLower.includes(`@${q}`) || subtitleLower.startsWith(q)) {
        score = 1;
      }
    }

    scored.push({ item, score });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.item.usageCount !== a.item.usageCount) {
      return b.item.usageCount - a.item.usageCount;
    }
    const sourceDiff = SOURCE_PRIORITY[a.item.source] - SOURCE_PRIORITY[b.item.source];
    if (sourceDiff !== 0) return sourceDiff;
    return a.item.email.localeCompare(b.item.email, 'ru');
  });

  return scored.slice(0, limit).map((entry) => entry.item);
}
