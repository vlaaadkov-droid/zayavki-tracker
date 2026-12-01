import type { RequestItem } from '../types/procurement';

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatCurrency(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const hasFraction = Math.abs(safe % 1) > 0.001;
  return (
    new Intl.NumberFormat('ru-RU', {
      minimumFractionDigits: hasFraction ? 2 : 0,
      maximumFractionDigits: hasFraction ? 2 : 0,
    }).format(safe) + ' ₽'
  );
}

export interface InvoiceDelta {
  diff: number;
  formatted: string;
  tone: 'over' | 'under' | 'equal';
}

export function formatInvoiceDelta(estimated: number, invoice?: number): InvoiceDelta | null {
  if (invoice === undefined || invoice === null || !Number.isFinite(invoice)) {
    return null;
  }
  const diff = roundMoney(invoice - estimated);
  if (Math.abs(diff) < 0.01) {
    return { diff: 0, formatted: '0 ₽', tone: 'equal' };
  }
  const sign = diff > 0 ? '+' : '-';
  return {
    diff,
    formatted: `${sign}${formatCurrency(Math.abs(diff))}`,
    tone: diff > 0 ? 'over' : 'under',
  };
}

export function formatDate(iso: string): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '—';
  return new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(ts);
}

export function formatDateTime(iso: string): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '—';
  return new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(ts);
}

export function formatDays(days: number): string {
  const n = Math.max(0, Math.floor(days));
  return `${n} дн.`;
}

export function generateNextRequestId(
  existingIds: string[],
  year: number = new Date().getFullYear()
): string {
  const prefix = `REQ-${year}-`;
  let maxSeq = 0;
  for (const id of existingIds) {
    if (!id.startsWith(prefix)) continue;
    const tail = Number.parseInt(id.slice(prefix.length), 10);
    if (Number.isFinite(tail) && tail > maxSeq) {
      maxSeq = tail;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

export function computeItemsTotal(items: RequestItem[]): number {
  const total = items.reduce((acc, item) => {
    const lineSum = item.sum > 0 ? item.sum : item.price * item.quantity;
    return acc + (Number.isFinite(lineSum) ? lineSum : 0);
  }, 0);
  return roundMoney(total);
}

export function createUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
