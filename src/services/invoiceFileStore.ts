import { createClient, type SupabaseClient } from '@supabase/supabase-js';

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

function getEnv(key: string): string {
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    return metaEnv?.[key]?.trim() ?? '';
  } catch {
    return '';
  }
}

let cachedClient: SupabaseClient | null | undefined;

function getSupabaseStorageClient(): SupabaseClient | null {
  if (cachedClient !== undefined) return cachedClient;
  const url = getEnv('VITE_SUPABASE_URL');
  const key = getEnv('VITE_SUPABASE_ANON_KEY');
  cachedClient = url && key ? createClient(url, key) : null;
  return cachedClient;
}

function getObjectPath(requestId: string): string {
  const safeId = requestId.replace(/[^A-Za-z0-9._-]/g, '_');
  return `${safeId}/invoice.pdf`;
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

  const client = getSupabaseStorageClient();
  if (client) {
    const { error } = await client.storage
      .from(SUPABASE_BUCKET)
      .upload(getObjectPath(requestId), file, {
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

  const client = getSupabaseStorageClient();
  if (client) {
    await client.storage.from(SUPABASE_BUCKET).remove([getObjectPath(requestId)]);
  }
}

export async function openInvoiceFileInNewTab(requestId: string): Promise<boolean> {
  const client = getSupabaseStorageClient();
  if (client) {
    const { data } = client.storage
      .from(SUPABASE_BUCKET)
      .getPublicUrl(getObjectPath(requestId));

    if (data?.publicUrl) {
      // Синхронное открытие без лишнего await перед window.open, чтобы Safari на iPhone не блокировал вкладку
      const cacheBustedUrl = `${data.publicUrl}?t=${Date.now()}`;
      window.open(cacheBustedUrl, '_blank', 'noopener,noreferrer');
      return true;
    }
  }

  const record = await getInvoiceFile(requestId);
  if (!record) return false;

  const url = URL.createObjectURL(record.blob);
  window.open(url, '_blank', 'noopener,noreferrer');
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 60_000);
  return true;
}
