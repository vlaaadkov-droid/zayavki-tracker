import {
  buildPushPayload,
  type PushSubscription as WebPushSubscription,
  type VapidKeys,
} from 'npm:@block65/webcrypto-web-push@1.0.2';

const PRODUCTION_ALLOWED_ORIGINS = [
  'https://d5dn9geub09r5jiumj4o.xxg4zr82.apigw.yandexcloud.net',
  'https://vlaaadkov-droid.github.io',
];

const LOCAL_DEV_ORIGINS = [
  'http://localhost:5173',
  'http://localhost:4173',
  'http://localhost:4175',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:4173',
];

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 30;
const userRateBuckets = new Map<string, number[]>();

function checkRateLimit(userId: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  const prev = userRateBuckets.get(userId) ?? [];
  const active = prev.filter((ts) => ts > cutoff);
  if (active.length >= RATE_LIMIT_MAX_REQUESTS) {
    const oldest = active[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000));
    userRateBuckets.set(userId, active);
    return { allowed: false, retryAfterSec };
  }
  active.push(now);
  userRateBuckets.set(userId, active);
  return { allowed: true, retryAfterSec: 0 };
}

function logSecurityEvent(event: string, details: Record<string, unknown> = {}): void {
  console.warn(
    JSON.stringify({
      ts: new Date().toISOString(),
      service: 'send-push-notification',
      category: 'security',
      event,
      ...details,
    })
  );
}

function getAllowedOrigins(): Set<string> {
  const allowed = new Set(PRODUCTION_ALLOWED_ORIGINS);
  if (Deno.env.get('DISABLE_LOCAL_ORIGINS') !== 'true') {
    for (const origin of LOCAL_DEV_ORIGINS) allowed.add(origin);
  }
  const extra = (Deno.env.get('ALLOWED_ORIGIN') || '').trim();
  if (extra) {
    for (const part of extra.split(',')) {
      const cleaned = part.trim().replace(/\/$/, '');
      if (cleaned && cleaned !== '*') allowed.add(cleaned);
    }
  }
  return allowed;
}

function buildCorsHeaders(origin: string | null, isAllowedOrigin: boolean): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    Vary: 'Origin',
  };
  if (origin && isAllowedOrigin) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function jsonResponse(
  data: unknown,
  status: number,
  corsHeaders: Record<string, string>,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
      ...extraHeaders,
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

async function verifyUserJwt(req: Request): Promise<string | null> {
  const authHeader = req.headers.get('authorization') || req.headers.get('Authorization') || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();
  if (!token) return null;

  const supabaseUrl = (Deno.env.get('SUPABASE_URL') || '').trim().replace(/\/$/, '');
  const supabaseAnonKey = (Deno.env.get('SUPABASE_ANON_KEY') || '').trim();
  const requestApiKey = (req.headers.get('apikey') || '').trim();
  const apiKeyHeader = supabaseAnonKey || requestApiKey;

  if (!supabaseUrl || !apiKeyHeader) {
    return null;
  }

  try {
    const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: apiKeyHeader,
      },
    });
    if (!res.ok) return null;
    const user = (await res.json()) as { id?: string };
    return typeof user?.id === 'string' && user.id ? user.id : null;
  } catch {
    return null;
  }
}

interface NotificationRow {
  id: string;
  user_id: string;
  type: string;
  request_id: string;
  request_owner_id: string | null;
  title: string;
  body: string;
}

interface PushSubRow {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

const DEFAULT_VAPID_SUBJECT = 'https://vlaaadkov-droid.github.io/zayavki-tracker/';

function resolveVapidSubject(): string {
  const raw = (Deno.env.get('VAPID_SUBJECT') || '').trim();
  if (!raw || raw.endsWith('.local')) {
    return DEFAULT_VAPID_SUBJECT;
  }
  if (raw.startsWith('mailto:') || raw.startsWith('https://')) {
    return raw;
  }
  return DEFAULT_VAPID_SUBJECT;
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('origin');
  const normalizedOrigin = origin ? origin.replace(/\/$/, '') : null;
  const allowedOrigins = getAllowedOrigins();
  const allowEmptyOrigin =
    req.method === 'GET' || Deno.env.get('ALLOW_EMPTY_ORIGIN') === 'true';
  const isAllowedOrigin = normalizedOrigin
    ? allowedOrigins.has(normalizedOrigin)
    : allowEmptyOrigin;
  const corsHeaders = buildCorsHeaders(normalizedOrigin, isAllowedOrigin);

  if (!isAllowedOrigin) {
    logSecurityEvent('cors_blocked', { origin: normalizedOrigin || 'empty', method: req.method });
    return jsonResponse({ error: 'Origin not allowed' }, 403, corsHeaders);
  }

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  const vapidPublicKey = (Deno.env.get('VAPID_PUBLIC_KEY') || '').trim();
  const vapidPrivateKey = (Deno.env.get('VAPID_PRIVATE_KEY') || '').trim();
  const vapidSubject = resolveVapidSubject();

  if (req.method === 'GET') {
    if (!vapidPublicKey || !vapidPrivateKey) {
      return jsonResponse({ configured: false, publicKey: null, subject: vapidSubject }, 200, corsHeaders);
    }
    return jsonResponse({ configured: true, publicKey: vapidPublicKey, subject: vapidSubject }, 200, corsHeaders);
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405, corsHeaders);
  }

  const callerUserId = await verifyUserJwt(req);
  if (!callerUserId) {
    logSecurityEvent('auth_failed', { origin: normalizedOrigin || 'empty' });
    return jsonResponse(
      { error: 'Требуется авторизация (недействительный JWT)' },
      401,
      corsHeaders
    );
  }

  const rate = checkRateLimit(callerUserId);
  if (!rate.allowed) {
    logSecurityEvent('rate_limited', { userId: callerUserId, retryAfterSec: rate.retryAfterSec });
    return jsonResponse(
      { error: 'Слишком много push-запросов — подождите минуту' },
      429,
      corsHeaders,
      { 'Retry-After': String(rate.retryAfterSec) }
    );
  }

  if (!vapidPublicKey || !vapidPrivateKey) {
    return jsonResponse(
      { ok: false, skipped: true, reason: 'VAPID keys not configured' },
      200,
      corsHeaders
    );
  }

  let body: { notificationId?: string };
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400, corsHeaders);
  }

  const notificationId = typeof body.notificationId === 'string' ? body.notificationId.trim() : '';
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!notificationId || !UUID_RE.test(notificationId)) {
    logSecurityEvent('validation_failed', { userId: callerUserId, field: 'notificationId' });
    return jsonResponse({ error: 'Valid notificationId UUID is required' }, 400, corsHeaders);
  }

  const supabaseUrl = (Deno.env.get('SUPABASE_URL') || '').trim().replace(/\/$/, '');
  const serviceKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '').trim();
  if (!supabaseUrl || !serviceKey) {
    return jsonResponse({ error: 'Server misconfigured' }, 500, corsHeaders);
  }

  const adminHeaders: Record<string, string> = {
    apikey: serviceKey,
    'Content-Type': 'application/json',
  };
  if (!serviceKey.startsWith('sb_secret_')) {
    adminHeaders.Authorization = `Bearer ${serviceKey}`;
  }

  const notifRes = await fetch(
    `${supabaseUrl}/rest/v1/app_notifications?id=eq.${encodeURIComponent(notificationId)}&select=id,user_id,type,request_id,request_owner_id,title,body`,
    { headers: adminHeaders }
  );
  if (!notifRes.ok) {
    const errSnippet = (await notifRes.text().catch(() => '')).trim().slice(0, 160);
    return jsonResponse(
      {
        error: `Failed to load notification (HTTP ${notifRes.status}${errSnippet ? `: ${errSnippet}` : ''})`,
      },
      500,
      corsHeaders
    );
  }
  const notifs = (await notifRes.json()) as NotificationRow[];
  const notif = notifs[0];
  if (!notif) {
    return jsonResponse({ error: 'Notification not found' }, 404, corsHeaders);
  }

  // Разрешаем отправку Push получателю, автору заявки, согласующему или любому активному коллеге той же компании
  let isAuthorizedParticipant =
    callerUserId === notif.user_id ||
    (Boolean(notif.request_owner_id) && callerUserId === notif.request_owner_id);

  if (!isAuthorizedParticipant && notif.request_owner_id && notif.request_id) {
    const checkUrl =
      `${supabaseUrl}/rest/v1/request_approvals` +
      `?owner_id=eq.${encodeURIComponent(notif.request_owner_id)}` +
      `&request_id=eq.${encodeURIComponent(notif.request_id)}` +
      `&approver_id=eq.${encodeURIComponent(callerUserId)}` +
      `&select=id`;
    const checkRes = await fetch(checkUrl, { headers: adminHeaders });
    if (checkRes.ok) {
      const rows = (await checkRes.json()) as { id: string }[];
      isAuthorizedParticipant = rows.length > 0;
    }

    if (!isAuthorizedParticipant) {
      const reqUrl =
        `${supabaseUrl}/rest/v1/requests` +
        `?user_id=eq.${encodeURIComponent(notif.request_owner_id)}` +
        `&id=eq.${encodeURIComponent(notif.request_id)}` +
        `&select=org_id`;
      const reqRes = await fetch(reqUrl, { headers: adminHeaders });
      if (reqRes.ok) {
        const reqRows = (await reqRes.json()) as { org_id?: string | null }[];
        const orgId = reqRows[0]?.org_id;
        if (orgId) {
          const memberUrl =
            `${supabaseUrl}/rest/v1/organization_members` +
            `?org_id=eq.${encodeURIComponent(orgId)}` +
            `&user_id=eq.${encodeURIComponent(callerUserId)}` +
            `&is_active=eq.true` +
            `&select=user_id`;
          const memberRes = await fetch(memberUrl, { headers: adminHeaders });
          if (memberRes.ok) {
            const memberRows = (await memberRes.json()) as { user_id: string }[];
            isAuthorizedParticipant = memberRows.length > 0;
          }
        }
      }
    }
  }

  if (!isAuthorizedParticipant) {
    logSecurityEvent('forbidden_access', { userId: callerUserId, notificationId });
    return jsonResponse({ error: 'Forbidden' }, 403, corsHeaders);
  }

  const subsRes = await fetch(
    `${supabaseUrl}/rest/v1/push_subscriptions?user_id=eq.${encodeURIComponent(notif.user_id)}&select=id,endpoint,p256dh,auth`,
    { headers: adminHeaders }
  );
  if (!subsRes.ok) {
    const errSnippet = (await subsRes.text().catch(() => '')).trim().slice(0, 160);
    return jsonResponse(
      {
        error: `Failed to load push subscriptions (HTTP ${subsRes.status}${errSnippet ? `: ${errSnippet}` : ''})`,
      },
      500,
      corsHeaders
    );
  }

  const subs = (await subsRes.json()) as PushSubRow[];
  if (subs.length === 0) {
    return jsonResponse(
      { ok: true, sent: 0, removed: 0, totalSubscriptions: 0, results: [] },
      200,
      corsHeaders
    );
  }

  const targetUrl =
    notif.type === 'approval_requested'
      ? './?view=approvals'
      : notif.request_id
        ? `./?request=${encodeURIComponent(notif.request_id)}`
        : './';

  const vapid: VapidKeys = {
    subject: vapidSubject,
    publicKey: vapidPublicKey,
    privateKey: vapidPrivateKey,
  };

  let sent = 0;
  let removed = 0;
  const results: {
    host: string;
    status: number;
    ok: boolean;
    removed?: boolean;
    error?: string;
  }[] = [];

  for (const row of subs) {
    let endpointHost = 'unknown';
    try {
      endpointHost = new URL(row.endpoint).hostname;
    } catch {
      endpointHost = 'invalid-url';
    }

    const subscription: WebPushSubscription = {
      endpoint: row.endpoint,
      keys: {
        p256dh: row.p256dh,
        auth: row.auth,
      },
    };

    try {
      const pushMessage = await buildPushPayload(
        {
          data: JSON.stringify({
            title: notif.title,
            body: notif.body,
            url: targetUrl,
            tag: `zayavki-${notif.type}-${notif.request_id || notif.id}`,
          }),
          options: {
            ttl: 86400,
            urgency: 'high',
          },
        },
        subscription,
        vapid
      );

      const pushRes = await fetch(subscription.endpoint, {
        method: pushMessage.method,
        headers: pushMessage.headers,
        body: pushMessage.body,
      });

      if (pushRes.ok) {
        sent += 1;
        results.push({ host: endpointHost, status: pushRes.status, ok: true });
      } else {
        const errText = (await pushRes.text().catch(() => '')).trim().slice(0, 180);
        const isDead = pushRes.status === 404 || pushRes.status === 410;
        if (isDead) {
          await fetch(
            `${supabaseUrl}/rest/v1/push_subscriptions?id=eq.${encodeURIComponent(row.id)}`,
            { method: 'DELETE', headers: adminHeaders }
          );
          removed += 1;
        }
        results.push({
          host: endpointHost,
          status: pushRes.status,
          ok: false,
          removed: isDead,
          error: errText || `HTTP ${pushRes.status}`,
        });
      }
    } catch (err) {
      results.push({
        host: endpointHost,
        status: 0,
        ok: false,
        error: err instanceof Error ? err.message : 'Network or payload error',
      });
    }
  }

  return jsonResponse(
    {
      ok: true,
      sent,
      removed,
      totalSubscriptions: subs.length,
      vapidSubject,
      results,
    },
    200,
    corsHeaders
  );
});
