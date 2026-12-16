import dns from 'node:dns';
import net from 'node:net';
import tls from 'node:tls';
import nodemailer from 'nodemailer';

const PRODUCTION_ALLOWED_ORIGINS = new Set([
  'https://d5dn9geub09r5jiumj4o.xxg4zr82.apigw.yandexcloud.net',
  'https://vlaaadkov-droid.github.io',
]);

const LOCAL_DEV_ORIGINS = new Set([
  'http://localhost:5173',
  'http://localhost:4173',
  'http://localhost:4175',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:4175',
]);

// Ограничение JSON-тела Yandex Cloud Functions — 3.5 MB; с учётом Base64 (+33%) потолок вложений ~2,5 МБ
const MAX_TOTAL_ATTACHMENT_BYTES = 2_500_000;
const MAX_ATTACHMENTS_COUNT = 15;
const MAX_RECIPIENTS_COUNT = 30;
const MAX_SUBJECT_LENGTH = 300;
const MAX_TEXT_LENGTH = 50_000;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 15;
const ALLOWED_EMAIL_ATTACHMENT_EXTS = new Set([
  'pdf',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'xlsx',
  'xls',
  'csv',
  'txt',
  'doc',
  'docx',
]);
const EMAIL_RE = /^[^\s@<>()[\]\\,;:"\r\n]+@[^\s@<>()[\]\\,;:"\r\n]+\.[^\s@<>()[\]\\,;:"\r\n]{2,}$/;
const CRLF_RE = /[\r\n\0]/;
const mailRateBuckets = new Map();

export const ALLOWED_SMTP_PORTS = new Set([465, 587, 2525]);

function logSecurityEvent(event, details = {}) {
  console.warn(
    JSON.stringify({
      ts: new Date().toISOString(),
      service: 'send-yandex-mail',
      category: 'security',
      event,
      ...details,
    })
  );
}

function checkMailRateLimit(key) {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  const prev = mailRateBuckets.get(key) ?? [];
  const active = prev.filter((ts) => ts > cutoff);
  if (active.length >= RATE_LIMIT_MAX_REQUESTS) {
    const oldest = active[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000));
    mailRateBuckets.set(key, active);
    return { allowed: false, retryAfterSec };
  }
  active.push(now);
  mailRateBuckets.set(key, active);
  return { allowed: true, retryAfterSec: 0 };
}

function isAllowedOrigin(origin) {
  if (!origin) {
    return process.env.ALLOW_EMPTY_ORIGIN === 'true';
  }
  const normalized = origin.trim().replace(/\/$/, '');
  if (PRODUCTION_ALLOWED_ORIGINS.has(normalized)) return true;
  if (process.env.DISABLE_LOCAL_ORIGINS !== 'true' && LOCAL_DEV_ORIGINS.has(normalized)) {
    return true;
  }

  const extra = (process.env.ALLOWED_ORIGIN || '').trim();
  if (extra) {
    for (const part of extra.split(',')) {
      const cleaned = part.trim().replace(/\/$/, '');
      if (cleaned && cleaned !== '*' && cleaned === normalized) {
        return true;
      }
    }
  }
  return false;
}

function getHeader(headers, name) {
  if (!headers || typeof headers !== 'object') return '';
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target && v != null) {
      return Array.isArray(v) ? String(v[0] ?? '') : String(v);
    }
  }
  return '';
}

function buildCorsHeaders(origin, allowed) {
  const headers = {
    'Access-Control-Allow-Headers':
      'authorization, apikey, content-type, x-client-info, x-supabase-auth',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
  if (origin && allowed) {
    headers['Access-Control-Allow-Origin'] = origin.trim().replace(/\/$/, '');
  }
  return headers;
}

function isBlockedIpv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a >= 224) return true; // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved/broadcast
  return false;
}

export function isBlockedIp(rawIp) {
  const ip = String(rawIp || '').trim().toLowerCase();
  const zoneIdx = ip.indexOf('%');
  const cleanIp = zoneIdx >= 0 ? ip.slice(0, zoneIdx) : ip;

  const ipType = net.isIP(cleanIp);
  if (ipType === 4) {
    return isBlockedIpv4(cleanIp);
  }
  if (ipType !== 6) {
    return true;
  }

  // IPv4-mapped IPv6 (::ffff:127.0.0.1 или ::ffff:7f00:0001)
  if (cleanIp.startsWith('::ffff:')) {
    const tail = cleanIp.slice('::ffff:'.length);
    if (net.isIPv4(tail)) {
      return isBlockedIpv4(tail);
    }
    const hexMatch = tail.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      const v4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      return isBlockedIpv4(v4);
    }
  }

  if (cleanIp === '::' || cleanIp === '::1') return true;
  if (/^0{0,4}(:0{0,4})*:0{0,3}[01]$/.test(cleanIp)) return true;

  const firstHextet = cleanIp.split(':')[0] || '';
  if (firstHextet) {
    const val = parseInt(firstHextet, 16);
    if (!Number.isNaN(val)) {
      if ((val & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
      if ((val & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
      if ((val & 0xff00) === 0xff00) return true; // ff00::/8 multicast
    }
  }

  return false;
}

export function validateSmtpHost(rawHost) {
  const host = String(rawHost || '')
    .trim()
    .toLowerCase()
    .replace(/\.$/, '');
  if (!host) {
    return { ok: false, error: 'Укажите адрес SMTP-сервера' };
  }
  if (host.length > 253 || /[\s/\\@:?#[\]]/.test(host)) {
    return { ok: false, error: 'Некорректный формат адреса SMTP-сервера' };
  }
  if (net.isIP(host) !== 0) {
    return {
      ok: false,
      error: 'Укажите доменное имя SMTP-сервера (например, smtp.mail.ru), а не IP-адрес',
    };
  }
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return { ok: false, error: 'Внутренние и локальные адреса SMTP-сервера запрещены' };
  }
  if (!host.includes('.')) {
    return { ok: false, error: 'Укажите полное доменное имя SMTP-сервера (например, mail.company.ru)' };
  }
  return { ok: true, host };
}

export async function validateAndResolveSmtpHost(rawHost, lookupFn = dns.promises.lookup) {
  const syntax = validateSmtpHost(rawHost);
  if (!syntax.ok) return syntax;

  let records;
  try {
    records = await lookupFn(syntax.host, { all: true, verbatim: true });
  } catch {
    return {
      ok: false,
      error: `Не удалось найти почтовый сервер «${syntax.host}» — проверьте адрес SMTP-сервера`,
    };
  }

  if (!Array.isArray(records) || records.length === 0) {
    return {
      ok: false,
      error: `Не удалось найти почтовый сервер «${syntax.host}» — проверьте адрес SMTP-сервера`,
    };
  }

  for (const rec of records) {
    if (isBlockedIp(rec?.address)) {
      return {
        ok: false,
        error: 'Подключение к внутренним или служебным сетевым адресам запрещено',
      };
    }
  }

  return { ok: true, host: syntax.host };
}

export function formatSmtpError(err, prefix = 'Ошибка почтового сервера') {
  const raw =
    err instanceof Error
      ? err.message
      : err && typeof err === 'object' && 'message' in err
        ? String(err.message || '')
        : String(err || '');
  const code = err && typeof err === 'object' && 'code' in err ? String(err.code || '') : '';
  const combined = `${code} ${raw}`;

  if (/\b535\b|5\.7\.8|EAUTH|invalid user or password|authentication failed/i.test(combined)) {
    return `${prefix}: сервер отклонил логин или пароль. Проверьте, что указан пароль приложения (а не обычный пароль от почты) и в настройках ящика включён доступ по SMTP/IMAP.`;
  }
  if (/ENOTFOUND|EAI_AGAIN/i.test(combined)) {
    return `${prefix}: не удалось найти указанный SMTP-сервер. Проверьте адрес сервера.`;
  }
  if (/ETIMEDOUT|ECONNREFUSED|ESOCKET|EHOSTUNREACH|timeout/i.test(combined)) {
    return `${prefix}: сервер не отвечает или отклонил подключение. Попробуйте сменить порт (465 SSL или 587 STARTTLS).`;
  }
  if (/\b553\b|\b550\b|5\.7\.1|sender|recipient/i.test(combined)) {
    return `${prefix}: почтовый сервер отклонил адрес отправителя или получателя. Проверьте совпадение логина и адреса «От кого».`;
  }
  return raw ? `${prefix}: ${raw}` : prefix;
}

function respond(statusCode, data, corsHeaders, extraHeaders = {}) {
  return {
    statusCode,
    headers: {
      ...corsHeaders,
      ...extraHeaders,
      'Content-Type': 'application/json; charset=utf-8',
    },
    body: JSON.stringify(data),
  };
}

async function verifyRequiredSupabaseJwt(headers) {
  const supabaseUrl = (process.env.SUPABASE_URL || '').trim().replace(/\/$/, '');
  const supabaseAnonKey = (process.env.SUPABASE_ANON_KEY || '').trim();
  if (!supabaseUrl || !supabaseAnonKey) {
    return {
      ok: false,
      status: 503,
      error: 'Сервер отправки не настроен: задайте SUPABASE_URL и SUPABASE_ANON_KEY',
    };
  }

  const rawToken =
    getHeader(headers, 'x-supabase-auth') || getHeader(headers, 'authorization');
  const token = rawToken.replace(/^Bearer\s+/i, '').trim();
  if (!token) {
    return { ok: false, status: 401, error: 'Требуется действующая авторизация в приложении' };
  }

  try {
    const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: supabaseAnonKey,
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      return { ok: false, status: 401, error: 'Требуется действующая авторизация в приложении' };
    }
    const user = await res.json().catch(() => ({}));
    return { ok: true, userId: typeof user?.id === 'string' && user.id ? user.id : 'authenticated' };
  } catch {
    return { ok: false, status: 401, error: 'Не удалось проверить авторизацию пользователя' };
  }
}

export async function handler(event) {
  const rawHeaders = event?.headers || {};
  const origin = getHeader(rawHeaders, 'origin') || null;
  const allowed = isAllowedOrigin(origin);
  const corsHeaders = buildCorsHeaders(origin, allowed);

  if (!allowed) {
    logSecurityEvent('cors_blocked', { origin: origin || 'empty' });
    return respond(403, { error: 'Origin not allowed' }, corsHeaders);
  }

  const method = String(event?.httpMethod || event?.requestContext?.http?.method || 'POST').toUpperCase();
  if (method === 'OPTIONS') {
    return { statusCode: 204, headers: corsHeaders, body: '' };
  }

  if (method !== 'POST') {
    return respond(405, { error: 'Method not allowed' }, corsHeaders);
  }

  const jwtCheck = await verifyRequiredSupabaseJwt(rawHeaders);
  if (!jwtCheck.ok) {
    logSecurityEvent('auth_failed', { status: jwtCheck.status, origin: origin || 'empty' });
    return respond(jwtCheck.status, { error: jwtCheck.error }, corsHeaders);
  }

  const rate = checkMailRateLimit(jwtCheck.userId || getHeader(rawHeaders, 'x-forwarded-for') || 'unknown');
  if (!rate.allowed) {
    logSecurityEvent('rate_limited', { userId: jwtCheck.userId, retryAfterSec: rate.retryAfterSec });
    return respond(
      429,
      { error: 'Слишком много писем за минуту — повторите попытку чуть позже' },
      corsHeaders,
      { 'Retry-After': String(rate.retryAfterSec) }
    );
  }

  let payload;
  try {
    const rawBody = event?.isBase64Encoded
      ? Buffer.from(event.body || '', 'base64').toString('utf8')
      : event?.body || '{}';
    payload = typeof rawBody === 'string' ? JSON.parse(rawBody) : rawBody;
  } catch {
    return respond(400, { error: 'Некорректный JSON в запросе' }, corsHeaders);
  }

  const action = String(payload?.action || 'send').trim();
  const fromEmail = String(payload?.fromEmail || '').trim().toLowerCase();
  const smtpLogin = String(payload?.login || fromEmail).trim();
  const smtpPassword = String(payload?.password || payload?.appPassword || '').trim();
  const rawHost = String(payload?.host || 'smtp.yandex.ru').trim().toLowerCase();
  const port = Number(payload?.port ?? 465);

  if (!fromEmail || !EMAIL_RE.test(fromEmail) || CRLF_RE.test(fromEmail)) {
    logSecurityEvent('validation_failed', { userId: jwtCheck.userId, field: 'fromEmail' });
    return respond(400, { error: 'Укажите корректный адрес электронной почты' }, corsHeaders);
  }
  if (!smtpPassword || CRLF_RE.test(smtpPassword)) {
    logSecurityEvent('validation_failed', { userId: jwtCheck.userId, field: 'smtpPassword' });
    return respond(400, { error: 'Укажите пароль приложения или SMTP-пароль' }, corsHeaders);
  }
  if (!ALLOWED_SMTP_PORTS.has(port)) {
    logSecurityEvent('validation_failed', { userId: jwtCheck.userId, field: 'port', port });
    return respond(400, { error: 'Разрешены только порты 465, 587 и 2525' }, corsHeaders);
  }

  const hostCheck = await validateAndResolveSmtpHost(rawHost);
  if (!hostCheck.ok) {
    logSecurityEvent('validation_failed', { userId: jwtCheck.userId, field: 'smtpHost' });
    return respond(400, { error: hostCheck.error }, corsHeaders);
  }

  const isSsl = port === 465;
  const transporter = nodemailer.createTransport({
    host: hostCheck.host,
    port,
    secure: isSsl,
    ...(isSsl ? {} : { requireTLS: true }),
    tls: {
      rejectUnauthorized: true,
    },
    auth: {
      user: smtpLogin,
      pass: smtpPassword,
    },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });

  const senderName = String(payload?.fromName || payload?.senderName || '')
    .replace(CRLF_RE, ' ')
    .trim()
    .slice(0, 120);
  const fromHeader = senderName ? `"${senderName.replace(/"/g, '')}" <${fromEmail}>` : fromEmail;

  if (action === 'test' || action === 'test_send') {
    try {
      await transporter.verify();
      if (action === 'test_send') {
        await transporter.sendMail({
          from: fromHeader,
          to: fromEmail,
          subject: 'Тестовое письмо — Трекер заявок на закупку',
          text: `Подключение к почтовому серверу ${hostCheck.host}:${port} (${isSsl ? 'SSL' : 'STARTTLS'}) работает корректно.\nОтправка заявок и вложений готова к работе.`,
        });
        return respond(
          200,
          {
            ok: true,
            message: `Подключение успешно, тестовое письмо отправлено на ${fromEmail}!`,
          },
          corsHeaders
        );
      }
      return respond(
        200,
        { ok: true, message: `Подключение к ${hostCheck.host}:${port} успешно!` },
        corsHeaders
      );
    } catch (err) {
      return respond(
        400,
        {
          error: formatSmtpError(err, 'Не удалось подключиться к почтовому серверу'),
        },
        corsHeaders
      );
    }
  }

  const toList = Array.isArray(payload?.to)
    ? payload.to.map((v) => String(v).trim()).filter(Boolean)
    : [];
  const ccList = Array.isArray(payload?.cc)
    ? payload.cc.map((v) => String(v).trim()).filter(Boolean)
    : [];
  const bccList = Array.isArray(payload?.bcc)
    ? payload.bcc.map((v) => String(v).trim()).filter(Boolean)
    : [];
  const subject = String(payload?.subject || '').trim();
  const text = String(payload?.text || '');
  const rawAttachments = Array.isArray(payload?.attachments) ? payload.attachments : [];

  if (toList.length === 0) {
    return respond(400, { error: 'Укажите хотя бы одного получателя в поле «Кому»' }, corsHeaders);
  }
  const allRecipients = [...toList, ...ccList, ...bccList];
  if (allRecipients.length > MAX_RECIPIENTS_COUNT) {
    return respond(400, { error: `Превышен лимит получателей (максимум ${MAX_RECIPIENTS_COUNT})` }, corsHeaders);
  }
  if (allRecipients.some((addr) => CRLF_RE.test(addr) || !EMAIL_RE.test(addr))) {
    logSecurityEvent('validation_failed', { userId: jwtCheck.userId, field: 'recipients' });
    return respond(400, { error: 'Обнаружен некорректный адрес получателя' }, corsHeaders);
  }
  if (!subject || CRLF_RE.test(subject) || subject.length > MAX_SUBJECT_LENGTH) {
    logSecurityEvent('validation_failed', { userId: jwtCheck.userId, field: 'subject' });
    return respond(400, { error: 'Укажите корректную тему письма (до 300 символов)' }, corsHeaders);
  }
  if (text.length > MAX_TEXT_LENGTH) {
    logSecurityEvent('validation_failed', { userId: jwtCheck.userId, field: 'text', length: text.length });
    return respond(400, { error: 'Текст письма превышает допустимый лимит (50 000 символов)' }, corsHeaders);
  }
  if (rawAttachments.length > MAX_ATTACHMENTS_COUNT) {
    logSecurityEvent('validation_failed', { userId: jwtCheck.userId, field: 'attachmentsCount' });
    return respond(400, { error: `Максимум ${MAX_ATTACHMENTS_COUNT} вложений в одном письме` }, corsHeaders);
  }

  let totalBytes = 0;
  const attachments = [];
  for (const rawAtt of rawAttachments) {
    const rawFilename = String(rawAtt?.filename || '').replace(CRLF_RE, '').trim();
    const filename = rawFilename.split(/[\\/]/).pop()?.trim() || '';
    const contentBase64 = String(rawAtt?.contentBase64 || '').trim();
    if (!filename || !contentBase64) continue;
    const ext = filename.match(/\.([A-Za-z0-9]{2,5})$/)?.[1]?.toLowerCase() ?? '';
    if (!ext || !ALLOWED_EMAIL_ATTACHMENT_EXTS.has(ext)) {
      logSecurityEvent('validation_failed', { userId: jwtCheck.userId, field: 'attachmentExt', ext });
      return respond(400, { error: `Недопустимый тип вложения: ${filename}` }, corsHeaders);
    }
    const buf = Buffer.from(contentBase64, 'base64');
    totalBytes += buf.length;
    if (totalBytes > MAX_TOTAL_ATTACHMENT_BYTES) {
      return respond(
        400,
        { error: 'Суммарный размер вложений превышает 2,4 МБ — снимите лишние файлы' },
        corsHeaders
      );
    }
    attachments.push({
      filename,
      content: buf,
      contentType: rawAtt?.contentType ? String(rawAtt.contentType) : undefined,
    });
  }

  const mailOptions = {
    from: fromHeader,
    to: toList.join(', '),
    ...(ccList.length > 0 ? { cc: ccList.join(', ') } : {}),
    ...(bccList.length > 0 ? { bcc: bccList.join(', ') } : {}),
    subject,
    text,
    attachments,
  };

  try {
    const info = await transporter.sendMail(mailOptions);
    if (Array.isArray(info?.accepted) && info.accepted.length === 0) {
      return respond(
        502,
        {
          error: 'Почтовый сервер не принял ни одного получателя — проверьте адреса и настройки ящика',
        },
        corsHeaders
      );
    }

    let savedToSent = false;
    let sentFolder = null;
    let sentFolderError = null;
    const imapHost = resolveImapHost(hostCheck.host);
    if (imapHost) {
      try {
        const imapHostCheck = await validateAndResolveSmtpHost(imapHost);
        if (imapHostCheck.ok) {
          const streamTransporter = nodemailer.createTransport({
            streamTransport: true,
            buffer: true,
            newline: 'crlf',
          });
          const compiled = await streamTransporter.sendMail({
            ...mailOptions,
            ...(info?.messageId ? { messageId: info.messageId } : {}),
          });
          if (compiled?.message && Buffer.isBuffer(compiled.message)) {
            const imapRes = await appendToSentViaImap({
              host: imapHostCheck.host,
              port: 993,
              user: smtpLogin,
              pass: smtpPassword,
              rawMessage: compiled.message,
            });
            savedToSent = true;
            sentFolder = imapRes.folder;
          }
        }
      } catch (imapErr) {
        sentFolderError =
          imapErr instanceof Error ? imapErr.message : 'Не удалось сохранить копию в «Отправленные»';
      }
    }

    return respond(
      200,
      {
        ok: true,
        messageId: info.messageId || null,
        savedToSent,
        sentFolder,
        sentFolderError,
      },
      corsHeaders
    );
  } catch (err) {
    return respond(
      500,
      {
        error: formatSmtpError(err, 'Не удалось отправить письмо'),
      },
      corsHeaders
    );
  }
}

export function resolveImapHost(smtpHost) {
  const host = String(smtpHost || '').trim().toLowerCase();
  if (host === 'smtp.yandex.ru' || host === 'smtp.yandex.com') return 'imap.yandex.ru';
  if (
    host === 'smtp.mail.ru' ||
    host === 'smtp.bk.ru' ||
    host === 'smtp.list.ru' ||
    host === 'smtp.inbox.ru'
  ) {
    return 'imap.mail.ru';
  }
  if (host === 'smtp.rambler.ru') return 'imap.rambler.ru';
  return null;
}

export function parseImapSentFolder(listOutput) {
  const lines = String(listOutput || '').split(/\r?\n/);
  let fallbackByName = null;
  for (const line of lines) {
    if (!line.startsWith('* LIST ')) continue;
    const match = line.match(/^\* LIST \(([^)]*)\)\s+(?:"[^"]*"|NIL)\s+(.+)$/i);
    if (!match) continue;
    const flags = match[1] || '';
    let folder = (match[2] || '').trim();
    if (folder.startsWith('"') && folder.endsWith('"')) {
      folder = folder.slice(1, -1).replace(/\\(["\\])/g, '$1');
    }
    if (!folder) continue;
    if (/\\Sent\b/i.test(flags)) {
      return folder;
    }
    if (!fallbackByName && /^(Sent|Sent Items|Sent Messages|Отправленные)$/i.test(folder)) {
      fallbackByName = folder;
    }
  }
  return fallbackByName || 'Sent';
}

function escapeImapString(value) {
  return `"${String(value || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

export function appendToSentViaImap({ host, port = 993, user, pass, rawMessage, timeoutMs = 10_000 }) {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({
      host,
      port,
      servername: host,
      rejectUnauthorized: true,
    });
    let buffer = '';
    let settled = false;
    let stage = 'greeting';
    let sentFolder = 'Sent';

    const finishErr = (err) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      reject(err instanceof Error ? err : new Error(String(err)));
    };

    const finishOk = () => {
      if (settled) return;
      settled = true;
      socket.end();
      resolve({ folder: sentFolder });
    };

    socket.setTimeout(timeoutMs, () => {
      finishErr(new Error('Таймаут подключения к IMAP-серверу'));
    });

    socket.on('error', (err) => finishErr(err));

    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');

      if (stage === 'greeting' && /\r\n/.test(buffer)) {
        if (/^\*\s+NO|^\*\s+BAD/i.test(buffer)) {
          finishErr(new Error('IMAP-сервер отклонил подключение'));
          return;
        }
        buffer = '';
        stage = 'login';
        socket.write(`A1 LOGIN ${escapeImapString(user)} ${escapeImapString(pass)}\r\n`);
        return;
      }

      if (stage === 'login' && /^A1\s+(OK|NO|BAD)\b/im.test(buffer)) {
        if (!/^A1\s+OK\b/im.test(buffer)) {
          finishErr(new Error('IMAP не принял логин или пароль (проверьте, включён ли доступ IMAP в настройках почты)'));
          return;
        }
        buffer = '';
        stage = 'list';
        socket.write('A2 LIST "" "*"\r\n');
        return;
      }

      if (stage === 'list' && /^A2\s+(OK|NO|BAD)\b/im.test(buffer)) {
        sentFolder = parseImapSentFolder(buffer);
        buffer = '';
        stage = 'append_wait';
        socket.write(
          `A3 APPEND ${escapeImapString(sentFolder)} (\\Seen) {${rawMessage.length}}\r\n`
        );
        return;
      }

      if (stage === 'append_wait') {
        if (/^\+/m.test(buffer)) {
          buffer = '';
          stage = 'append_done';
          socket.write(rawMessage);
          socket.write('\r\n');
          return;
        }
        if (/^A3\s+(NO|BAD)\b/im.test(buffer)) {
          finishErr(new Error(`Не удалось открыть папку «${sentFolder}» по IMAP`));
          return;
        }
      }

      if (stage === 'append_done' && /^A3\s+(OK|NO|BAD)\b/im.test(buffer)) {
        if (!/^A3\s+OK\b/im.test(buffer)) {
          finishErr(new Error(`Не удалось сохранить письмо в папку «${sentFolder}»`));
          return;
        }
        buffer = '';
        stage = 'logout';
        socket.write('A4 LOGOUT\r\n');
        finishOk();
      }
    });
  });
}
