type UpdateListener = (available: boolean) => void;

const listeners = new Set<UpdateListener>();
let updateAvailable = false;
let isUpdaterInitialized = false;
let refreshIntervalId: number | null = null;
let updateCheckInFlight = false;

const UPDATE_CHECK_INTERVAL_MS = 5 * 60 * 1000;

function emitUpdateAvailable(next: boolean): void {
  updateAvailable = next;
  for (const listener of listeners) {
    listener(next);
  }
}

export function isAppUpdateAvailable(): boolean {
  return updateAvailable;
}

export function subscribeAppUpdate(listener: UpdateListener): () => void {
  listeners.add(listener);
  listener(updateAvailable);
  return () => {
    listeners.delete(listener);
  };
}

export function getAppBuildLabel(): string {
  try {
    const raw = typeof __APP_BUILD_TIME__ === 'string' ? __APP_BUILD_TIME__ : '';
    if (!raw) return 'Локальная сборка';
    const dt = new Date(raw);
    if (Number.isNaN(dt.getTime())) return 'Локальная сборка';
    return new Intl.DateTimeFormat('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(dt);
  } catch {
    return 'Локальная сборка';
  }
}

export function stripRefreshQueryParam(): void {
  if (typeof window === 'undefined' || !window.location?.search) return;
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('_refresh')) return;
    url.searchParams.delete('_refresh');
    const clean = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState(null, '', clean);
  } catch {
    // безопасно игнорируем ошибки History API
  }
}

export function initAppUpdater(): void {
  if (typeof window === 'undefined') return;
  stripRefreshQueryParam();
  if (isUpdaterInitialized) return;
  isUpdaterInitialized = true;

  if (!import.meta.env.PROD) return;

  void import('virtual:pwa-register')
    .then(({ registerSW }) => {
      registerSW({
        immediate: true,
        onNeedRefresh() {
          emitUpdateAvailable(true);
        },
        onRegisteredSW(_swUrl, registration) {
          if (!registration) return;

          const checkUpdate = () => {
            if (updateCheckInFlight) return;
            updateCheckInFlight = true;
            void registration
              .update()
              .catch(() => {})
              .finally(() => {
                updateCheckInFlight = false;
              });
          };

          document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') {
              checkUpdate();
            }
          });

          if (refreshIntervalId !== null) {
            window.clearInterval(refreshIntervalId);
          }
          refreshIntervalId = window.setInterval(checkUpdate, UPDATE_CHECK_INTERVAL_MS);
        },
      });
    })
    .catch(() => {
      // игнорируем в окружениях без SW
    });
}

export interface HardRefreshOptions {
  reload?: (url: string) => void;
}

/**
 * Сбрасывает Cache Storage (старые JS/CSS/HTML бандлы), активирует ожидающий Service Worker
 * и перезагружает приложение с разовым cache-busting параметром `_refresh`.
 * Не трогает localStorage (сессия Supabase остаётся активной) и не снимает Push-подписку.
 */
export async function hardRefreshApp(options: HardRefreshOptions = {}): Promise<void> {
  if (typeof window !== 'undefined' && 'caches' in window && window.caches) {
    try {
      const cacheKeys = await window.caches.keys();
      await Promise.allSettled(cacheKeys.map((key) => window.caches.delete(key)));
    } catch {
      // продолжаем даже если Cache API недоступен
    }
  }

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && navigator.serviceWorker) {
    try {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.allSettled(
        registrations.map(async (reg) => {
          try {
            await reg.update();
          } catch {
            // ignore
          }
          if (reg.waiting) {
            try {
              reg.waiting.postMessage({ type: 'SKIP_WAITING' });
            } catch {
              // ignore
            }
          }
        })
      );
    } catch {
      // продолжаем перезагрузку даже если SW не ответил
    }
  }

  const baseHref =
    typeof window !== 'undefined' && window.location?.href
      ? window.location.href
      : 'http://localhost/';
  let nextUrl = baseHref;
  try {
    const parsed = new URL(baseHref);
    parsed.searchParams.set('_refresh', String(Date.now()));
    nextUrl = parsed.toString();
  } catch {
    nextUrl = baseHref;
  }

  if (options.reload) {
    options.reload(nextUrl);
    return;
  }

  if (typeof window !== 'undefined' && window.location) {
    window.location.replace(nextUrl);
  }
}
