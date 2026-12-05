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

const MAX_TOTAL_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 МБ

function isAllowedOrigin(origin) {
  if (!origin) return true;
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

function buildCorsHeaders(origin, allowed) {
  const headers = {
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
  if (origin && allowed) {
    headers['Access-Control-Allow-Origin'] = origin.trim().replace(/\/$/, '');
  }
  return headers;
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

async function verifyOptionalSupabaseJwt(headers) {
  const supabaseUrl = (process.env.SUPABASE_URL || '').trim().replace(/\/$/, '');
  const supabaseAnonKey = (process.env.SUPABASE_ANON_KEY || '').trim();
  if (!supabaseUrl || !supabaseAnonKey) {
    return true;
  }

  const authHeader = headers.authorization || headers.Authorization || '';
  const match = String(authHeader).match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();
  if (!token) return false;

  try {
    const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: supabaseAnonKey,
      },
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function handler(event) {
  const rawHeaders = event?.headers || {};
  const origin = rawHeaders.origin || rawHeaders.Origin || null;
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

  const jwtOk = await verifyOptionalSupabaseJwt(rawHeaders);
  if (!jwtOk) {
    return respond(401, { error: 'Требуется действующая авторизация в приложении' }, corsHeaders);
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
          error:
            err instanceof Error
              ? `Не удалось подключиться к Яндекс.Почте: ${err.message}`
              : 'Ошибка проверки SMTP Яндекс.Почты',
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
        { error: 'Суммарный размер вложений превышает 10 МБ — снимите лишние файлы' },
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
        error:
          err instanceof Error
            ? `Ошибка отправки через Яндекс.Почту: ${err.message}`
            : 'Не удалось отправить письмо через Яндекс.Почту',
      },
      corsHeaders
    );
  }
}
