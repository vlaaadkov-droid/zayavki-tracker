import nodemailer from 'nodemailer';

const DEFAULT_ALLOWED_ORIGINS = new Set([
  'https://d5dn9geub09r5jiumj4o.xxg4zr82.apigw.yandexcloud.net',
  'https://vlaaadkov-droid.github.io',
  'http://localhost:5173',
  'http://localhost:4173',
  'http://localhost:4175',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:4175',
]);

// Ограничение JSON-тела Yandex Cloud Functions — 3.5 MB; с учётом Base64 (+33%) потолок вложений ~2,5 МБ
const MAX_TOTAL_ATTACHMENT_BYTES = 2_500_000;

function isAllowedOrigin(origin) {
  if (!origin) {
    return process.env.ALLOW_EMPTY_ORIGIN === 'true';
  }
  const normalized = origin.trim().replace(/\/$/, '');
  if (DEFAULT_ALLOWED_ORIGINS.has(normalized)) return true;

  const extra = (process.env.ALLOWED_ORIGIN || '').trim();
  if (extra) {
    for (const part of extra.split(',')) {
      if (part.trim().replace(/\/$/, '') === normalized) {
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

function formatSmtpError(err, prefix) {
  const raw = err instanceof Error ? err.message : '';
  const isAuthError =
    /\b535\b|5\.7\.8|invalid user or password|authentication failed|auth/i.test(raw);
  if (isAuthError) {
    return `${prefix}: Яндекс отклонил логин или пароль (${raw}). Проверьте: 1) указан именно 16-значный пароль приложения (тип «Почта»), а не основной пароль; 2) в настройках Яндекс.Почты включён доступ «С сервера imap.yandex.ru по протоколу IMAP».`;
  }
  return raw ? `${prefix}: ${raw}` : prefix;
}

function respond(statusCode, data, corsHeaders) {
  return {
    statusCode,
    headers: {
      ...corsHeaders,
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
    return { ok: true };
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
    return respond(jwtCheck.status, { error: jwtCheck.error }, corsHeaders);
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
  const appPassword = String(payload?.appPassword || '').trim();

  if (!fromEmail || !fromEmail.includes('@')) {
    return respond(400, { error: 'Укажите корректный адрес Яндекс.Почты' }, corsHeaders);
  }
  if (!appPassword) {
    return respond(400, { error: 'Укажите пароль приложения Яндекс.Почты' }, corsHeaders);
  }

  const transporter = nodemailer.createTransport({
    host: 'smtp.yandex.ru',
    port: 465,
    secure: true,
    auth: {
      user: fromEmail,
      pass: appPassword,
    },
    connectionTimeout: 12_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });

  if (action === 'test') {
    try {
      await transporter.verify();
      return respond(
        200,
        { ok: true, message: 'Подключение к Яндекс.Почте (smtp.yandex.ru:465) успешно!' },
        corsHeaders
      );
    } catch (err) {
      return respond(
        400,
        {
          error: formatSmtpError(err, 'Не удалось подключиться к Яндекс.Почте'),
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
  const subject = String(payload?.subject || '').trim();
  const text = String(payload?.text || '');
  const senderName = String(payload?.senderName || '').trim();
  const rawAttachments = Array.isArray(payload?.attachments) ? payload.attachments : [];

  if (toList.length === 0) {
    return respond(400, { error: 'Укажите хотя бы одного получателя в поле «Кому»' }, corsHeaders);
  }
  if (!subject) {
    return respond(400, { error: 'Укажите тему письма' }, corsHeaders);
  }

  let totalBytes = 0;
  const attachments = [];
  for (const rawAtt of rawAttachments) {
    const filename = String(rawAtt?.filename || '').trim();
    const contentBase64 = String(rawAtt?.contentBase64 || '').trim();
    if (!filename || !contentBase64) continue;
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

  try {
    const fromHeader = senderName ? `"${senderName.replace(/"/g, '')}" <${fromEmail}>` : fromEmail;
    const info = await transporter.sendMail({
      from: fromHeader,
      to: toList.join(', '),
      ...(ccList.length > 0 ? { cc: ccList.join(', ') } : {}),
      subject,
      text,
      attachments,
    });

    return respond(
      200,
      {
        ok: true,
        messageId: info.messageId || null,
      },
      corsHeaders
    );
  } catch (err) {
    return respond(
      500,
      {
        error: formatSmtpError(err, 'Не удалось отправить письмо через Яндекс.Почту'),
      },
      corsHeaders
    );
  }
}
