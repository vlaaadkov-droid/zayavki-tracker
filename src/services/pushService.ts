import type { SupabaseClient } from '@supabase/supabase-js';
import {
  getCurrentAccessToken,
  getCurrentUserId,
  getEffectiveSupabaseUrl,
  getSupabaseAnonKey,
  supabaseClient,
} from './supabaseClient';

function buildPushFunctionHeaders(token?: string | null, withJsonBody = false): Record<string, string> {
  const headers: Record<string, string> = {};
  const anonKey = typeof getSupabaseAnonKey === 'function' ? getSupabaseAnonKey() : '';
  if (anonKey) {
    headers.apikey = anonKey;
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (withJsonBody) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

export function getPushFunctionUrl(): string {
  const supabaseUrl = getEffectiveSupabaseUrl().replace(/\/$/, '');
  return supabaseUrl ? `${supabaseUrl}/functions/v1/send-push-notification` : '';
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function arrayBufferToBase64Url(buffer: ArrayBuffer | null): string {
  if (!buffer) return '';
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export interface PushSupportStatus {
  supported: boolean;
  needsIosPwaInstall: boolean;
  permission: NotificationPermission | 'unsupported';
}

export function getPushSupportStatus(): PushSupportStatus {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { supported: false, needsIosPwaInstall: false, permission: 'unsupported' };
  }

  const ua = navigator.userAgent || '';
  const isIos = /iPad|iPhone|iPod/.test(ua) || (ua.includes('Mac') && 'ontouchend' in document);
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true;

  if (isIos && !isStandalone) {
    return {
      supported: false,
      needsIosPwaInstall: true,
      permission: 'unsupported',
    };
  }

  const hasApis =
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window;

  if (!hasApis) {
    return { supported: false, needsIosPwaInstall: false, permission: 'unsupported' };
  }

  return {
    supported: true,
    needsIosPwaInstall: false,
    permission: Notification.permission,
  };
}

export async function getPushSubscriptionState(): Promise<{
  subscribed: boolean;
  endpoint?: string;
}> {
  const status = getPushSupportStatus();
  if (!status.supported) return { subscribed: false };

  try {
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration) return { subscribed: false };
    const sub = await registration.pushManager.getSubscription();
    if (!sub) return { subscribed: false };
    return { subscribed: true, endpoint: sub.endpoint };
  } catch {
    return { subscribed: false };
  }
}

export async function subscribeToWebPush(): Promise<void> {
  if (!supabaseClient) {
    throw new Error('Для Push-уведомлений требуется подключение к облаку');
  }

  const support = getPushSupportStatus();
  if (support.needsIosPwaInstall) {
    throw new Error(
      'На iPhone сначала добавьте сайт на экран «Домой» (Поделиться → На экран «Домой») и откройте с иконки.'
    );
  }
  if (!support.supported) {
    throw new Error('Этот браузер не поддерживает Web Push уведомления');
  }

  const permission =
    Notification.permission === 'granted'
      ? 'granted'
      : await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('Разрешение на уведомления не выдано в настройках браузера');
  }

  const fnUrl = getPushFunctionUrl();
  const token = await getCurrentAccessToken();
  const userId = await getCurrentUserId();
  if (!fnUrl || !token || !userId) {
    throw new Error('Требуется вход в аккаунт для подключения Push-уведомлений');
  }

  const vapidRes = await fetch(fnUrl, {
    method: 'GET',
    headers: buildPushFunctionHeaders(token, false),
  });
  const vapidData = (await vapidRes.json().catch(() => ({}))) as {
    configured?: boolean;
    publicKey?: string | null;
  };
  if (!vapidRes.ok || !vapidData.configured || !vapidData.publicKey) {
    throw new Error('Сервер Web Push ещё не настроен (отсутствуют VAPID-ключи)');
  }

  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (subscription) {
    const existingKey = arrayBufferToBase64Url(subscription.options?.applicationServerKey ?? null);
    if (existingKey && existingKey !== vapidData.publicKey) {
      await subscription.unsubscribe().catch(() => {});
      subscription = null;
    }
  }
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidData.publicKey),
    });
  }

  const p256dh = arrayBufferToBase64Url(subscription.getKey('p256dh'));
  const auth = arrayBufferToBase64Url(subscription.getKey('auth'));
  if (!subscription.endpoint || !p256dh || !auth) {
    throw new Error('Браузер не выдал ключи подписки Web Push');
  }

  const { error } = await supabaseClient.from('push_subscriptions').upsert(
    {
      user_id: userId,
      endpoint: subscription.endpoint,
      p256dh,
      auth,
      user_agent: (navigator.userAgent || '').slice(0, 180),
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id,endpoint' }
  );

  if (error) {
    throw new Error(`Не удалось сохранить подписку Push: ${error.message}`);
  }
}

export async function unsubscribeFromWebPush(): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    const sub = await registration?.pushManager.getSubscription();
    const endpoint = sub?.endpoint;
    if (sub) {
      await sub.unsubscribe().catch(() => {});
    }
    if (endpoint && supabaseClient) {
      const userId = await getCurrentUserId();
      if (userId) {
        await supabaseClient
          .from('push_subscriptions')
          .delete()
          .eq('user_id', userId)
          .eq('endpoint', endpoint);
      }
    }
  } catch {
    // Игнорируем ошибку отписки
  }
}

export async function triggerPushForNotification(notificationId?: string | null): Promise<void> {
  if (!notificationId || !supabaseClient) return;
  const fnUrl = getPushFunctionUrl();
  const token = await getCurrentAccessToken();
  if (!fnUrl || !token) return;

  try {
    await fetch(fnUrl, {
      method: 'POST',
      headers: buildPushFunctionHeaders(token, true),
      body: JSON.stringify({ notificationId }),
    });
  } catch {
    // Push-доставка работает поверх уже созданного внутреннего уведомления, UI не блокируем
  }
}

export interface PushDeliveryItemResult {
  host: string;
  status: number;
  ok: boolean;
  removed?: boolean;
  error?: string;
}

export interface PushDiagnosticsReport {
  supported: boolean;
  needsIosPwaInstall: boolean;
  permission: NotificationPermission | 'unsupported';
  localSubscribed: boolean;
  localHost?: string;
  cloudDevicesCount: number;
  lastTestSent?: number;
  lastTestRemoved?: number;
  lastTestResults?: PushDeliveryItemResult[];
  lastError?: string;
  checkedAt: string;
}

export async function getPushDiagnostics(
  client: SupabaseClient | null = supabaseClient
): Promise<PushDiagnosticsReport> {
  const support = getPushSupportStatus();
  const localState = await getPushSubscriptionState();
  let localHost: string | undefined;
  if (localState.endpoint) {
    try {
      localHost = new URL(localState.endpoint).hostname;
    } catch {
      localHost = undefined;
    }
  }

  let cloudDevicesCount = 0;
  if (client) {
    const userId = await getCurrentUserId();
    if (userId) {
      const { count } = await client
        .from('push_subscriptions')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId);
      if (typeof count === 'number') {
        cloudDevicesCount = count;
      }
    }
  }

  return {
    supported: support.supported,
    needsIosPwaInstall: support.needsIosPwaInstall,
    permission: support.permission,
    localSubscribed: localState.subscribed,
    localHost,
    cloudDevicesCount,
    checkedAt: new Date().toISOString(),
  };
}

export async function sendTestPushNotification(
  client: SupabaseClient | null = supabaseClient
): Promise<{
  sent: number;
  removed: number;
  totalSubscriptions: number;
  results: PushDeliveryItemResult[];
}> {
  if (!client) {
    throw new Error('Для проверки Push требуется вход в облачный аккаунт');
  }
  const fnUrl = getPushFunctionUrl();
  const token = await getCurrentAccessToken();
  if (!fnUrl || !token) {
    throw new Error('Требуется вход в аккаунт для отправки тестового Push');
  }

  const { data: notificationId, error: rpcError } = await client.rpc('create_my_test_push_notification');
  if (rpcError) {
    throw new Error(
      rpcError.message || 'Не удалось создать тестовое уведомление — проверьте SQL-миграцию'
    );
  }
  const cleanId = typeof notificationId === 'string' ? notificationId.trim() : '';
  if (!cleanId) {
    throw new Error('Сервер не вернул ID тестового уведомления');
  }

  const res = await fetch(fnUrl, {
    method: 'POST',
    headers: buildPushFunctionHeaders(token, true),
    body: JSON.stringify({ notificationId: cleanId }),
  });

  const payload = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    sent?: number;
    removed?: number;
    totalSubscriptions?: number;
    results?: PushDeliveryItemResult[];
    reason?: string;
    error?: string;
  };

  if (!res.ok) {
    throw new Error(payload.error || `Ошибка сервера Push (${res.status})`);
  }
  if (payload.ok === false && payload.reason) {
    throw new Error(`Push пропущен: ${payload.reason}`);
  }
  return {
    sent: typeof payload.sent === 'number' ? payload.sent : 0,
    removed: typeof payload.removed === 'number' ? payload.removed : 0,
    totalSubscriptions:
      typeof payload.totalSubscriptions === 'number' ? payload.totalSubscriptions : 0,
    results: Array.isArray(payload.results) ? payload.results : [],
  };
}
