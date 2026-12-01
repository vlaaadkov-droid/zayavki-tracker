import { getCurrentUserId, supabaseClient } from './supabaseClient';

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

function sanitizeRequestId(requestId: string): string {
  return requestId.replace(/[^A-Za-z0-9._-]/g, '_');
}

function getUserObjectPath(userId: string, requestId: string): string {
  return `${userId}/${sanitizeRequestId(requestId)}/invoice.pdf`;
}

function getLegacyObjectPath(requestId: string): string {
  return `${sanitizeRequestId(requestId)}/invoice.pdf`;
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

async function saveLocalInvoiceFile(requestId: string, file: File): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openDatabase();
  const record: StoredInvoiceRecord = {
    requestId,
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

export async function saveInvoiceFile(requestId: string, file: File): Promise<void> {
  await saveLocalInvoiceFile(requestId, file);

  if (supabaseClient) {
    const userId = await getCurrentUserId();
    if (!userId) {
      throw new Error('Требуется вход в аккаунт для сохранения PDF в облако');
    }

    const { error } = await supabaseClient.storage
      .from(SUPABASE_BUCKET)
      .upload(getUserObjectPath(userId, requestId), file, {
        upsert: true,
        contentType: file.type || 'application/pdf',
      });

    if (error) {
      throw new Error(
        `Файл сохранён локально, но облако Supabase Storage вернуло ошибку: ${error.message}`
      );
    }
  }
}

export async function getInvoiceFile(requestId: string): Promise<StoredInvoiceRecord | null> {
  if (typeof indexedDB === 'undefined') return null;
  const db = await openDatabase();

  const record = await new Promise<StoredInvoiceRecord | null>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(requestId);
    req.onsuccess = () => resolve((req.result as StoredInvoiceRecord | undefined) ?? null);
    req.onerror = () => reject(req.error ?? new Error('Ошибка чтения файла счёта'));
  });
  db.close();
  return record;
}

export async function deleteInvoiceFile(requestId: string): Promise<void> {
  if (typeof indexedDB !== 'undefined') {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(requestId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Ошибка удаления файла счёта'));
    });
    db.close();
  }

  if (supabaseClient) {
    const userId = await getCurrentUserId();
    const paths = [getLegacyObjectPath(requestId)];
    if (userId) {
      paths.unshift(getUserObjectPath(userId, requestId));
    }
    await supabaseClient.storage.from(SUPABASE_BUCKET).remove(paths);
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

export async function openInvoiceFileInNewTab(requestId: string): Promise<boolean> {
  // Синхронное открытие пустой вкладки до await: защита от блокировки popup в Safari на iPhone и Chrome на Android
  const previewTab =
    typeof window !== 'undefined' ? window.open('about:blank', '_blank') : null;
  if (previewTab) {
    previewTab.opener = null;
  }

  try {
    if (supabaseClient) {
      const userId = await getCurrentUserId();
      const candidates = userId
        ? [getUserObjectPath(userId, requestId), getLegacyObjectPath(requestId)]
        : [getLegacyObjectPath(requestId)];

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

    const record = await getInvoiceFile(requestId);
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
