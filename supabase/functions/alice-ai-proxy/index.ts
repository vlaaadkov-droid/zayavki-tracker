const PRODUCTION_ALLOWED_ORIGINS = [
  'https://d5dn9geub09r5jiumj4o.xxg4zr82.apigw.yandexcloud.net',
  'https://vlaaadkov-droid.github.io',
];

const LOCAL_DEV_ORIGINS = [
  'http://localhost:5173',
  'http://localhost:4173',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:4173',
];

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 20;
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
      service: 'alice-ai-proxy',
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
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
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

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('origin');
  const normalizedOrigin = origin ? origin.replace(/\/$/, '') : null;
  const allowedOrigins = getAllowedOrigins();
  const allowEmptyOrigin = Deno.env.get('ALLOW_EMPTY_ORIGIN') === 'true';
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

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405, corsHeaders);
  }

  const userId = await verifyUserJwt(req);
  if (!userId) {
    logSecurityEvent('auth_failed', { origin: normalizedOrigin || 'empty' });
    return jsonResponse(
      { error: 'Требуется авторизация (недействительный JWT)' },
      401,
      corsHeaders
    );
  }

  const rate = checkRateLimit(userId);
  if (!rate.allowed) {
    logSecurityEvent('rate_limited', { userId, retryAfterSec: rate.retryAfterSec });
    return jsonResponse(
      { error: 'Слишком много запросов к ИИ — подождите минуту' },
      429,
      corsHeaders,
      { 'Retry-After': String(rate.retryAfterSec) }
    );
  }

  let body: {
    apiKey?: string;
    folderId?: string;
    prompt?: string;
    temperature?: number;
  };
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400, corsHeaders);
  }

  const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
  const folderId = typeof body.folderId === 'string' ? body.folderId.trim() : '';
  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
  const temperature =
    typeof body.temperature === 'number' && Number.isFinite(body.temperature)
      ? Math.min(1, Math.max(0, body.temperature))
      : 0.35;

  if (!apiKey || apiKey.length < 10 || apiKey.length > 256) {
    logSecurityEvent('validation_failed', { userId, field: 'apiKey' });
    return jsonResponse({ error: 'Valid API key is required' }, 400, corsHeaders);
  }
  if (!folderId || !/^[a-z0-9_-]{5,64}$/i.test(folderId)) {
    logSecurityEvent('validation_failed', { userId, field: 'folderId' });
    return jsonResponse({ error: 'Valid Folder ID is required' }, 400, corsHeaders);
  }
  if (!prompt || prompt.length > 30000) {
    logSecurityEvent('validation_failed', { userId, field: 'prompt', length: prompt.length });
    return jsonResponse({ error: 'Valid prompt is required' }, 400, corsHeaders);
  }

  try {
    const upstream = await fetch('https://ai.api.cloud.yandex.net/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Api-Key ${apiKey}`,
        'OpenAI-Project': folderId,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: `gpt://${folderId}/aliceai-llm/latest`,
        messages: [{ role: 'user', content: prompt }],
        temperature,
      }),
    });

    const upstreamPayload = (await upstream.json().catch(() => ({}))) as {
      choices?: { message?: { content?: string } }[];
      error?: { message?: string };
      message?: string;
    };

    if (!upstream.ok) {
      return jsonResponse(
        {
          error:
            upstreamPayload?.error?.message ||
            upstreamPayload?.message ||
            `Yandex API error (${upstream.status})`,
        },
        upstream.status,
        corsHeaders
      );
    }

    const rawText = upstreamPayload.choices?.[0]?.message?.content ?? '';
    const text = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    if (!text) {
      return jsonResponse({ error: 'Yandex Alice AI returned empty text' }, 502, corsHeaders);
    }

    return jsonResponse({ text }, 200, corsHeaders);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Upstream request failed';
    return jsonResponse({ error: message }, 502, corsHeaders);
  }
});
