import { getCurrentUserId, isUsingYandexProxy, supabaseClient } from './supabaseClient';

export const MAX_YANDEX_PROXY_FILE_BYTES = 2_400_000;

const DB_NAME = 'procurement_files_v1';
const DB_VERSION = 1;
const STORE_NAME = 'invoices';
const SUPABASE_BUCKET = 'invoices';

export interface StoredInvoiceRecord {
  requestId: string;
  fileName: string;
  mimeType: string;
  size: number;
  updatedAt: string;
  blob: Blob;
}

function sanitizeSegment(segment: string): string {
  return segment.replace(/[^A-Za-z0-9._-]/g, '_');
}

function getIndexedDbKey(
  requestId: string,
  invoiceId?: string,
  userId?: string | null
): string {
  const scope = userId?.trim() ? sanitizeSegment(userId.trim()) : 'local';
  const reqKey = sanitizeSegment(requestId);
  const baseKey = invoiceId ? `${reqKey}:${sanitizeSegment(invoiceId)}` : reqKey;
  return `${scope}:${baseKey}`;
}

const ALLOWED_INVOICE_EXTENSIONS = new Set([
  'pdf',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'xlsx',
  'xls',
]);

const MIME_TO_INVOICE_EXT: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.ms-excel': 'xls',
};

const INVOICE_EXT_TO_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
};

export function extractAllowedInvoiceExtension(
  fileName?: string,
  mimeType?: string
): string {
  const extFromName = fileName?.trim().match(/\.([A-Za-z0-9]{2,5})$/)?.[1]?.toLowerCase();
  if (extFromName && ALLOWED_INVOICE_EXTENSIONS.has(extFromName)) {
    return extFromName;
  }
  const normalizedMime = mimeType?.trim().toLowerCase().split(';')[0]?.trim() ?? '';
  if (normalizedMime && MIME_TO_INVOICE_EXT[normalizedMime]) {
    return MIME_TO_INVOICE_EXT[normalizedMime];
  }
  return 'pdf';
}

export function buildUserInvoiceStoragePath(
  userId: string,
  requestId: string,
  invoiceId?: string,
  fileName?: string,
  mimeType?: string
): string {
  const filePart = invoiceId ? sanitizeSegment(invoiceId) : 'invoice';
  const ext =
    fileName !== undefined || mimeType !== undefined
      ? extractAllowedInvoiceExtension(fileName, mimeType)
      : 'pdf';
  return `${userId}/${sanitizeSegment(requestId)}/${filePart}.${ext}`;
}

export function buildUserExcelStoragePath(
  userId: string,
  requestId: string,
  fileName: string
): string {
  const extMatch = fileName.match(/\.(xlsx|xls)$/i);
  const ext = extMatch ? extMatch[1].toLowerCase() : 'xlsx';
  return `${userId}/${sanitizeSegment(requestId)}/source.${ext}`;
}

export async function saveExcelSourceFile(
  requestId: string,
  file: File,
  ownerId?: string
): Promise<string | undefined> {
  if (!supabaseClient) return undefined;

  if (
    typeof isUsingYandexProxy === 'function' &&
    isUsingYandexProxy() &&
    file.size > MAX_YANDEX_PROXY_FILE_BYTES
  ) {
    throw new Error(
      'Исходный Excel больше 2,3 МБ — позиции импортированы, но оригинал файла не загружен через прокси без VPN.'
    );
  }

  const userId = await getCurrentUserId();
  if (!userId) return undefined;
  const targetOwnerId = ownerId || userId;

  const objectPath = buildUserExcelStoragePath(targetOwnerId, requestId, file.name);
  const { error } = await supabaseClient.storage
    .from(SUPABASE_BUCKET)
    .upload(objectPath, file, {
      upsert: true,
      contentType:
        file.type ||
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });

  if (error) {
    throw new Error(`Ошибка сохранения исходного Excel в облако: ${error.message}`);
  }
  return objectPath;
}

export async function deleteExcelSourceFile(
  requestId: string,
  explicitStoragePath?: string,
  ownerId?: string
): Promise<void> {
  if (!supabaseClient) return;
  const userId = await getCurrentUserId();
  if (!userId) return;
  const targetOwnerId = ownerId || userId;
  const paths = new Set<string>();
  if (explicitStoragePath?.trim()) {
    paths.add(explicitStoragePath.trim());
  }
  paths.add(buildUserExcelStoragePath(targetOwnerId, requestId, 'source.xlsx'));
  paths.add(buildUserExcelStoragePath(targetOwnerId, requestId, 'source.xls'));
  await supabaseClient.storage.from(SUPABASE_BUCKET).remove(Array.from(paths));
}

export async function openSharedStorageFile(storagePath: string): Promise<boolean> {
  if (!supabaseClient || !storagePath.trim()) return false;

  const previewTab =
    typeof window !== 'undefined' ? window.open('about:blank', '_blank') : null;
  if (previewTab) {
    previewTab.opener = null;
  }

  try {
    const { data, error } = await supabaseClient.storage
      .from(SUPABASE_BUCKET)
      .createSignedUrl(storagePath, 300);

    if (!error && data?.signedUrl) {
      navigateOpenedTab(previewTab, data.signedUrl);
      return true;
    }

    if (previewTab && !previewTab.closed) {
      previewTab.close();
    }
    return false;
  } catch (err) {
    if (previewTab && !previewTab.closed) {
      previewTab.close();
    }
    throw err;
  }
}

export async function clearLocalInvoiceFiles(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Ошибка очистки локальных файлов счетов'));
    });
    db.close();
  } catch {
    // Безопасно игнорируем ошибки закрытого/приватного хранилища
  }
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB недоступен в текущей среде'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'requestId' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Не удалось открыть IndexedDB'));
  });
}

async function saveLocalInvoiceFile(
  storageKey: string,
  file: File
): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openDatabase();
  const record: StoredInvoiceRecord = {
    requestId: storageKey,
    fileName: file.name,
    mimeType: file.type || 'application/pdf',
    size: file.size,
    updatedAt: new Date().toISOString(),
    blob: file,
  };

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Ошибка сохранения файла счёта'));
  });
  db.close();
}

export async function saveInvoiceFile(
  requestId: string,
  file: File,
  invoiceId?: string,
  ownerId?: string
): Promise<string | undefined> {
  if (supabaseClient) {
    if (
      typeof isUsingYandexProxy === 'function' &&
      isUsingYandexProxy() &&
      file.size > MAX_YANDEX_PROXY_FILE_BYTES
    ) {
      throw new Error(
        'Через прокси без VPN можно загружать файлы до 2,3 МБ. Сожмите PDF или откройте сайт через VPN для загрузки крупного файла.'
      );
    }

    const userId = await getCurrentUserId();
    if (!userId) {
      throw new Error('Требуется вход в аккаунт для сохранения PDF в облако');
    }
    const targetOwnerId = ownerId || userId;

    await saveLocalInvoiceFile(getIndexedDbKey(requestId, invoiceId, userId), file);

    const objectPath = buildUserInvoiceStoragePath(
      targetOwnerId,
      requestId,
      invoiceId,
      file.name,
      file.type
    );
    const ext = extractAllowedInvoiceExtension(file.name, file.type);
    const { error } = await supabaseClient.storage
      .from(SUPABASE_BUCKET)
      .upload(objectPath, file, {
        upsert: true,
        contentType: file.type || INVOICE_EXT_TO_MIME[ext] || 'application/octet-stream',
      });

    if (error) {
      throw new Error(
        `Файл сохранён локально, но облако Supabase Storage вернуло ошибку: ${error.message}`
      );
    }
    return objectPath;
  }

  await saveLocalInvoiceFile(getIndexedDbKey(requestId, invoiceId, 'local'), file);
  return undefined;
}

export async function getInvoiceFile(
  requestId: string,
  invoiceId?: string
): Promise<StoredInvoiceRecord | null> {
  if (typeof indexedDB === 'undefined') return null;
  const userId = supabaseClient ? await getCurrentUserId() : null;
  const scope = userId ?? (supabaseClient ? null : 'local');
  if (!scope) return null;

  const db = await openDatabase();

  const keys = invoiceId
    ? [getIndexedDbKey(requestId, invoiceId, scope), getIndexedDbKey(requestId, undefined, scope)]
    : [getIndexedDbKey(requestId, undefined, scope)];

  let found: StoredInvoiceRecord | null = null;
  for (const key of keys) {
    const record = await new Promise<StoredInvoiceRecord | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve((req.result as StoredInvoiceRecord | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error('Ошибка чтения файла счёта'));
    });
    if (record) {
      found = record;
      break;
    }
  }
  db.close();
  return found;
}

export async function deleteInvoiceFile(
  requestId: string,
  invoiceId?: string,
  explicitStoragePath?: string,
  ownerId?: string
): Promise<void> {
  const userId = supabaseClient ? await getCurrentUserId() : null;
  const scope = userId ?? (supabaseClient ? null : 'local');

  if (typeof indexedDB !== 'undefined' && scope) {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(getIndexedDbKey(requestId, invoiceId, scope));
      if (!invoiceId) {
        tx.objectStore(STORE_NAME).delete(getIndexedDbKey(requestId, undefined, scope));
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Ошибка удаления файла счёта'));
    });
    db.close();
  }

  if (supabaseClient) {
    if (!userId) return;
    const targetOwnerId = ownerId || userId;

    const paths = new Set<string>();
    if (explicitStoragePath?.trim()) {
      paths.add(explicitStoragePath.trim());
    }
    paths.add(buildUserInvoiceStoragePath(targetOwnerId, requestId, invoiceId));
    await supabaseClient.storage.from(SUPABASE_BUCKET).remove(Array.from(paths));
  }
}

function navigateOpenedTab(previewTab: Window | null, targetUrl: string): void {
  if (previewTab && !previewTab.closed) {
    previewTab.location.href = targetUrl;
    return;
  }
  const opened = window.open(targetUrl, '_blank', 'noopener,noreferrer');
  if (!opened) {
    window.location.href = targetUrl;
  }
}

export async function openInvoiceFileInNewTab(
  requestId: string,
  invoiceId?: string,
  explicitStoragePath?: string,
  ownerId?: string
): Promise<boolean> {
  // Синхронное открытие пустой вкладки до await: защита от блокировки popup в Safari на iPhone и Chrome на Android
  const previewTab =
    typeof window !== 'undefined' ? window.open('about:blank', '_blank') : null;
  if (previewTab) {
    previewTab.opener = null;
  }

  try {
    if (supabaseClient) {
      const userId = await getCurrentUserId();
      if (userId) {
        const targetOwnerId = ownerId || userId;
        const candidates = new Set<string>();
        if (explicitStoragePath?.trim()) {
          candidates.add(explicitStoragePath.trim());
        }
        if (invoiceId) {
          candidates.add(buildUserInvoiceStoragePath(targetOwnerId, requestId, invoiceId));
        }
        candidates.add(buildUserInvoiceStoragePath(targetOwnerId, requestId));

        for (const objectPath of candidates) {
          const { data, error } = await supabaseClient.storage
            .from(SUPABASE_BUCKET)
            .createSignedUrl(objectPath, 300);

          if (!error && data?.signedUrl) {
            navigateOpenedTab(previewTab, data.signedUrl);
            return true;
          }
        }
      }
    }

    const record = await getInvoiceFile(requestId, invoiceId);
    if (record) {
      const url = URL.createObjectURL(record.blob);
      navigateOpenedTab(previewTab, url);
      setTimeout(() => {
        URL.revokeObjectURL(url);
      }, 60_000);
      return true;
    }

    if (previewTab && !previewTab.closed) {
      previewTab.close();
    }
    return false;
  } catch (err) {
    if (previewTab && !previewTab.closed) {
      previewTab.close();
    }
    throw err;
  }
}

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export async function downloadStorageFileAsBase64(
  storagePath: string
): Promise<{ contentBase64: string; contentType: string } | null> {
  if (!supabaseClient || !storagePath.trim()) return null;
  const { data, error } = await supabaseClient.storage
    .from(SUPABASE_BUCKET)
    .download(storagePath.trim());
  if (error || !data) {
    return null;
  }
  const contentBase64 = await blobToBase64(data);
  return {
    contentBase64,
    contentType: data.type || 'application/octet-stream',
  };
}
