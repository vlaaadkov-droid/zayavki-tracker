import { createClient, type SupabaseClient } from '@supabase/supabase-js';

function getEnv(
  key: 'VITE_SUPABASE_URL' | 'VITE_SUPABASE_PROXY_URL' | 'VITE_SUPABASE_ANON_KEY'
): string {
  try {
    const metaEnv = import.meta.env as Record<string, string | undefined>;
    if (key === 'VITE_SUPABASE_URL') {
      return (import.meta.env?.VITE_SUPABASE_URL ?? metaEnv?.VITE_SUPABASE_URL ?? '').trim();
    }
    if (key === 'VITE_SUPABASE_PROXY_URL') {
      return (
        import.meta.env?.VITE_SUPABASE_PROXY_URL ??
        metaEnv?.VITE_SUPABASE_PROXY_URL ??
        ''
      ).trim();
    }
    return (import.meta.env?.VITE_SUPABASE_ANON_KEY ?? metaEnv?.VITE_SUPABASE_ANON_KEY ?? '').trim();
  } catch {
    return '';
  }
}

export function isYandexGatewayHost(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  return normalized === 'apigw.yandexcloud.net' || normalized.endsWith('.apigw.yandexcloud.net');
}

export function resolveSupabaseUrl(options: {
  origin?: string;
  hostname?: string;
  proxyEnvUrl?: string;
  directEnvUrl?: string;
}): string {
  if (options.hostname && isYandexGatewayHost(options.hostname) && options.origin) {
    return options.origin.trim().replace(/\/$/, '');
  }
  const proxyEnv = options.proxyEnvUrl?.trim();
  if (proxyEnv) {
    return proxyEnv.replace(/\/$/, '');
  }
  return (options.directEnvUrl ?? '').trim().replace(/\/$/, '');
}

export function getEffectiveSupabaseUrl(): string {
  const hasWindow = typeof window !== 'undefined' && typeof window.location !== 'undefined';
  return resolveSupabaseUrl({
    origin: hasWindow ? window.location.origin : undefined,
    hostname: hasWindow ? window.location.hostname : undefined,
    proxyEnvUrl: getEnv('VITE_SUPABASE_PROXY_URL'),
    directEnvUrl: getEnv('VITE_SUPABASE_URL'),
  });
}

export function isUsingYandexProxy(): boolean {
  const effectiveUrl = getEffectiveSupabaseUrl();
  if (!effectiveUrl) return false;
  try {
    return isYandexGatewayHost(new URL(effectiveUrl).hostname);
  } catch {
    return false;
  }
}

export function createTimeoutFetch(
  timeoutMs = 20_000,
  baseFetch: typeof fetch = fetch
): typeof fetch {
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const controller = new AbortController();
    const extSignal = init?.signal;

    const onExternalAbort = () => {
      controller.abort(extSignal?.reason);
    };

    if (extSignal) {
      if (extSignal.aborted) {
        controller.abort(extSignal.reason);
      } else {
        extSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }

    const timerId = setTimeout(() => {
      controller.abort(new Error('Превышено время ожидания ответа сервера'));
    }, timeoutMs);

    try {
      return await baseFetch(input, {
        ...init,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timerId);
      if (extSignal) {
        extSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  };
}

const supabaseUrl = getEffectiveSupabaseUrl();
const supabaseAnonKey = getEnv('VITE_SUPABASE_ANON_KEY');

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabaseClient: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
      global: {
        fetch: createTimeoutFetch(20_000),
      },
    })
  : null;

export async function getCurrentUserId(): Promise<string | null> {
  if (!supabaseClient) return null;
  const {
    data: { session },
  } = await supabaseClient.auth.getSession();
  return session?.user?.id ?? null;
}

export async function getCurrentAccessToken(): Promise<string | null> {
  if (!supabaseClient) return null;
  const {
    data: { session },
  } = await supabaseClient.auth.getSession();
  return session?.access_token ?? null;
}
