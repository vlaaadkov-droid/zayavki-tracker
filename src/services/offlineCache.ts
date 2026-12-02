import type { CatalogItem, ProcurementRequest } from '../types/procurement';

const REQUESTS_CACHE_PREFIX = 'procurement_offline_requests_';
const CATALOG_CACHE_PREFIX = 'procurement_offline_catalog_';

export interface OfflineCacheEnvelope<T> {
  cachedAt: string;
  data: T;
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

function writeEnvelope<T>(key: string, data: T): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    const payload: OfflineCacheEnvelope<T> = {
      cachedAt: new Date().toISOString(),
      data,
    };
    storage.setItem(key, JSON.stringify(payload));
  } catch {
    // Безопасно игнорируем QuotaExceededError или ограничения приватного режима
  }
}

function readEnvelope<T>(key: string): OfflineCacheEnvelope<T> | null {
  const storage = getStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OfflineCacheEnvelope<T>>;
    if (!parsed || typeof parsed.cachedAt !== 'string' || parsed.data === undefined) {
      return null;
    }
    return {
      cachedAt: parsed.cachedAt,
      data: parsed.data,
    };
  } catch {
    return null;
  }
}

export function saveOfflineRequestsCache(userId: string, requests: ProcurementRequest[]): void {
  if (!userId) return;
  writeEnvelope(`${REQUESTS_CACHE_PREFIX}${userId}`, requests);
}

export function readOfflineRequestsCache(
  userId: string
): OfflineCacheEnvelope<ProcurementRequest[]> | null {
  if (!userId) return null;
  const envelope = readEnvelope<ProcurementRequest[]>(`${REQUESTS_CACHE_PREFIX}${userId}`);
  if (!envelope || !Array.isArray(envelope.data)) return null;
  return envelope;
}

export function saveOfflineCatalogCache(userId: string, items: CatalogItem[]): void {
  if (!userId) return;
  writeEnvelope(`${CATALOG_CACHE_PREFIX}${userId}`, items);
}

export function readOfflineCatalogCache(
  userId: string
): OfflineCacheEnvelope<CatalogItem[]> | null {
  if (!userId) return null;
  const envelope = readEnvelope<CatalogItem[]>(`${CATALOG_CACHE_PREFIX}${userId}`);
  if (!envelope || !Array.isArray(envelope.data)) return null;
  return envelope;
}

export function clearAllOfflineCaches(): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    const keysToDelete: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i);
      if (
        k &&
        (k.startsWith(REQUESTS_CACHE_PREFIX) || k.startsWith(CATALOG_CACHE_PREFIX))
      ) {
        keysToDelete.push(k);
      }
    }
    for (const key of keysToDelete) {
      storage.removeItem(key);
    }
  } catch {
    // ignore
  }
}
