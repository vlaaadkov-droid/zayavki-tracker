import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  ProcurementRequest,
  RequestItem,
  RequestStatus,
  StatusHistoryEntry,
  StorageMode,
} from '../types/procurement';
import { computeItemsTotal, createUuid, generateNextRequestId } from '../utils/formatters';
import { getCurrentUserId, supabaseClient } from './supabaseClient';

export const LOCAL_STORAGE_KEY = 'procurement_requests_v1';

export type CreateRequestInput = Omit<
  ProcurementRequest,
  'id' | 'createdAt' | 'statusUpdatedAt' | 'statusHistory' | 'totalAmount'
> & {
  id?: string;
  createdAt?: string;
  statusUpdatedAt?: string;
  statusHistory?: StatusHistoryEntry[];
  totalAmount?: number;
};

export interface StorageAdapter {
  mode: StorageMode;
  getAll(): Promise<ProcurementRequest[]>;
  create(input: CreateRequestInput): Promise<ProcurementRequest>;
  update(request: ProcurementRequest): Promise<ProcurementRequest>;
  delete(id: string): Promise<void>;
  generateNextId(): Promise<string>;
}

function normalizeItem(raw: Partial<RequestItem>): RequestItem {
  const quantity = Number.isFinite(Number(raw.quantity)) ? Number(raw.quantity) : 1;
  const price = Number.isFinite(Number(raw.price)) ? Number(raw.price) : 0;
  const sum = Number.isFinite(Number(raw.sum)) ? Number(raw.sum) : quantity * price;
  return {
    id: raw.id || createUuid(),
    section: raw.section ?? '',
    name: raw.name ?? 'Позиция без названия',
    specs: raw.specs ?? '',
    model: raw.model ?? '',
    manufacturer: raw.manufacturer ?? '',
    unit: raw.unit || 'шт',
    quantity,
    article: raw.article !== undefined && raw.article !== null ? String(raw.article) : '',
    link: raw.link ?? '',
    price,
    sum,
    priority: raw.priority || 'Обычный',
    received: Boolean(raw.received),
  };
}

export function normalizeRequest(raw: Partial<ProcurementRequest>): ProcurementRequest {
  const nowIso = new Date().toISOString();
  const status: RequestStatus = raw.status ?? 'draft';
  const createdAt = raw.createdAt || nowIso;
  const statusUpdatedAt = raw.statusUpdatedAt || createdAt;
  const items = Array.isArray(raw.items) ? raw.items.map(normalizeItem) : [];
  const computed = computeItemsTotal(items);
  const totalAmount =
    typeof raw.totalAmount === 'number' && Number.isFinite(raw.totalAmount) && raw.totalAmount > 0
      ? raw.totalAmount
      : computed;

  const statusHistory: StatusHistoryEntry[] =
    Array.isArray(raw.statusHistory) && raw.statusHistory.length > 0
      ? raw.statusHistory
      : [{ status, changedAt: statusUpdatedAt }];

  return {
    id: raw.id || generateNextRequestId([]),
    title: raw.title?.trim() || 'Без названия',
    status,
    statusUpdatedAt,
    createdAt,
    totalAmount,
    invoiceNumber: raw.invoiceNumber || undefined,
    invoiceAmount:
      raw.invoiceAmount !== undefined && raw.invoiceAmount !== null && Number.isFinite(Number(raw.invoiceAmount))
        ? Number(raw.invoiceAmount)
        : undefined,
    invoiceFileName: raw.invoiceFileName || undefined,
    emailUrl: raw.emailUrl || undefined,
    notes: raw.notes ?? '',
    statusHistory,
    items,
  };
}

function readLocalRequests(): ProcurementRequest[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((entry) => normalizeRequest(entry));
  } catch {
    return [];
  }
}

function writeLocalRequests(requests: ProcurementRequest[]): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(requests));
}

export class LocalStorageAdapter implements StorageAdapter {
  mode: StorageMode = 'local';

  async getAll(): Promise<ProcurementRequest[]> {
    return readLocalRequests().sort(
      (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
    );
  }

  async generateNextId(): Promise<string> {
    const existing = readLocalRequests().map((r) => r.id);
    return generateNextRequestId(existing);
  }

  async create(input: CreateRequestInput): Promise<ProcurementRequest> {
    const existing = readLocalRequests();
    const nowIso = new Date().toISOString();
    const id = input.id || generateNextRequestId(existing.map((r) => r.id));
    const createdAt = input.createdAt || nowIso;
    const statusUpdatedAt = input.statusUpdatedAt || createdAt;
    const statusHistory =
      input.statusHistory && input.statusHistory.length > 0
        ? input.statusHistory
        : [{ status: input.status, changedAt: statusUpdatedAt }];

    const items = input.items.map(normalizeItem);
    const totalAmount =
      input.totalAmount !== undefined && input.totalAmount > 0
        ? input.totalAmount
        : computeItemsTotal(items);

    const created = normalizeRequest({
      ...input,
      id,
      createdAt,
      statusUpdatedAt,
      statusHistory,
      totalAmount,
      items,
    });

    const filtered = existing.filter((r) => r.id !== created.id);
    writeLocalRequests([created, ...filtered]);
    return created;
  }

  async update(request: ProcurementRequest): Promise<ProcurementRequest> {
    const existing = readLocalRequests();
    const normalized = normalizeRequest(request);
    const idx = existing.findIndex((r) => r.id === normalized.id);
    if (idx >= 0) {
      existing[idx] = normalized;
    } else {
      existing.unshift(normalized);
    }
    writeLocalRequests(existing);
    return normalized;
  }

  async delete(id: string): Promise<void> {
    const existing = readLocalRequests().filter((r) => r.id !== id);
    writeLocalRequests(existing);
  }
}

interface DbRequestRow {
  user_id?: string;
  id: string;
  title: string;
  status: RequestStatus;
  status_updated_at: string;
  created_at: string;
  total_amount: number | string;
  invoice_number: string | null;
  invoice_amount: number | string | null;
  invoice_file_name: string | null;
  email_url: string | null;
  notes: string;
  status_history: StatusHistoryEntry[] | null;
  request_items?: DbItemRow[];
}

interface DbItemRow {
  id: string;
  user_id?: string;
  request_id: string;
  sort_order: number;
  section: string;
  name: string;
  specs: string;
  model: string;
  manufacturer: string;
  unit: string;
  quantity: number | string;
  article: string;
  link: string;
  price: number | string;
  sum: number | string;
  priority: string;
  received: boolean;
}

export class SupabaseAdapter implements StorageAdapter {
  mode: StorageMode = 'supabase';
  private client: SupabaseClient;

  constructor(client: SupabaseClient) {
    this.client = client;
  }

  private async requireUserId(): Promise<string> {
    const userId = await getCurrentUserId();
    if (!userId) {
      throw new Error('Требуется вход в аккаунт');
    }
    return userId;
  }

  private mapFromDb(row: DbRequestRow): ProcurementRequest {
    const items = (row.request_items ?? [])
      .slice()
      .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
      .map((item) =>
        normalizeItem({
          id: item.id,
          section: item.section,
          name: item.name,
          specs: item.specs,
          model: item.model,
          manufacturer: item.manufacturer,
          unit: item.unit,
          quantity: Number(item.quantity),
          article: item.article,
          link: item.link,
          price: Number(item.price),
          sum: Number(item.sum),
          priority: item.priority,
          received: item.received,
        })
      );

    return normalizeRequest({
      id: row.id,
      title: row.title,
      status: row.status,
      statusUpdatedAt: row.status_updated_at,
      createdAt: row.created_at,
      totalAmount: Number(row.total_amount),
      invoiceNumber: row.invoice_number ?? undefined,
      invoiceAmount:
        row.invoice_amount !== null && row.invoice_amount !== undefined
          ? Number(row.invoice_amount)
          : undefined,
      invoiceFileName: row.invoice_file_name ?? undefined,
      emailUrl: row.email_url ?? undefined,
      notes: row.notes ?? '',
      statusHistory: row.status_history ?? [],
      items,
    });
  }

  async getAll(): Promise<ProcurementRequest[]> {
    const { data, error } = await this.client
      .from('requests')
      .select('*, request_items(*)')
      .order('created_at', { ascending: false });

    if (error) throw new Error(`Supabase: ${error.message}`);
    return ((data ?? []) as DbRequestRow[]).map((row) => this.mapFromDb(row));
  }

  async generateNextId(): Promise<string> {
    const year = new Date().getFullYear();
    const { data, error } = await this.client
      .from('requests')
      .select('id')
      .like('id', `REQ-${year}-%`);

    if (error) throw new Error(`Supabase: ${error.message}`);
    const ids = ((data ?? []) as { id: string }[]).map((r) => r.id);
    return generateNextRequestId(ids, year);
  }

  async create(input: CreateRequestInput): Promise<ProcurementRequest> {
    const userId = await this.requireUserId();
    let id = input.id || (await this.generateNextId());
    const nowIso = new Date().toISOString();
    const createdAt = input.createdAt || nowIso;
    const statusUpdatedAt = input.statusUpdatedAt || createdAt;
    const items = input.items.map(normalizeItem);
    const totalAmount =
      input.totalAmount !== undefined && input.totalAmount > 0
        ? input.totalAmount
        : computeItemsTotal(items);
    const statusHistory =
      input.statusHistory && input.statusHistory.length > 0
        ? input.statusHistory
        : [{ status: input.status, changedAt: statusUpdatedAt }];

    const buildRow = (targetId: string) => ({
      user_id: userId,
      id: targetId,
      title: input.title,
      status: input.status,
      status_updated_at: statusUpdatedAt,
      created_at: createdAt,
      total_amount: totalAmount,
      invoice_number: input.invoiceNumber || null,
      invoice_amount: input.invoiceAmount ?? null,
      invoice_file_name: input.invoiceFileName || null,
      email_url: input.emailUrl || null,
      notes: input.notes ?? '',
      status_history: statusHistory,
    });

    const { error: reqErr } = await this.client.from('requests').insert(buildRow(id));
    if (reqErr) {
      if (reqErr.code === '23505') {
        const { data: ownRow } = await this.client
          .from('requests')
          .select('id')
          .eq('id', id)
          .eq('user_id', userId)
          .maybeSingle();

        if (ownRow) {
          const { error: updErr } = await this.client
            .from('requests')
            .update(buildRow(id))
            .eq('id', id)
            .eq('user_id', userId);
          if (updErr) throw new Error(`Supabase: ${updErr.message}`);
        } else {
          id = `${id}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
          const { error: retryErr } = await this.client.from('requests').insert(buildRow(id));
          if (retryErr) throw new Error(`Supabase: ${retryErr.message}`);
        }
      } else {
        throw new Error(`Supabase: ${reqErr.message}`);
      }
    }

    await this.syncItems(id, items, userId);

    return normalizeRequest({
      ...input,
      id,
      createdAt,
      statusUpdatedAt,
      totalAmount,
      statusHistory,
      items,
    });
  }

  async update(request: ProcurementRequest): Promise<ProcurementRequest> {
    const userId = await this.requireUserId();
    const normalized = normalizeRequest(request);

    const { error: reqErr } = await this.client
      .from('requests')
      .update({
        title: normalized.title,
        status: normalized.status,
        status_updated_at: normalized.statusUpdatedAt,
        total_amount: normalized.totalAmount,
        invoice_number: normalized.invoiceNumber || null,
        invoice_amount: normalized.invoiceAmount ?? null,
        invoice_file_name: normalized.invoiceFileName || null,
        email_url: normalized.emailUrl || null,
        notes: normalized.notes,
        status_history: normalized.statusHistory,
      })
      .eq('id', normalized.id)
      .eq('user_id', userId);

    if (reqErr) throw new Error(`Supabase: ${reqErr.message}`);
    await this.syncItems(normalized.id, normalized.items, userId);
    return normalized;
  }

  private async syncItems(
    requestId: string,
    items: RequestItem[],
    userId: string
  ): Promise<void> {
    const { data: existingRows, error: fetchErr } = await this.client
      .from('request_items')
      .select('id')
      .eq('request_id', requestId)
      .eq('user_id', userId);

    if (fetchErr) throw new Error(`Supabase: ${fetchErr.message}`);

    const keepIds = new Set(items.map((item) => item.id));
    const toDelete = ((existingRows ?? []) as { id: string }[])
      .map((r) => r.id)
      .filter((id) => !keepIds.has(id));

    if (toDelete.length > 0) {
      const { error: delErr } = await this.client
        .from('request_items')
        .delete()
        .in('id', toDelete)
        .eq('user_id', userId);
      if (delErr) throw new Error(`Supabase: ${delErr.message}`);
    }

    if (items.length > 0) {
      const payload = items.map((item, index) => ({
        id: item.id,
        user_id: userId,
        request_id: requestId,
        sort_order: index,
        section: item.section,
        name: item.name,
        specs: item.specs,
        model: item.model,
        manufacturer: item.manufacturer,
        unit: item.unit,
        quantity: item.quantity,
        article: item.article,
        link: item.link,
        price: item.price,
        sum: item.sum,
        priority: item.priority,
        received: item.received,
      }));
      const { error: upsertErr } = await this.client.from('request_items').upsert(payload);
      if (upsertErr) throw new Error(`Supabase: ${upsertErr.message}`);
    }
  }

  async delete(id: string): Promise<void> {
    const userId = await this.requireUserId();
    const { error } = await this.client
      .from('requests')
      .delete()
      .eq('id', id)
      .eq('user_id', userId);
    if (error) throw new Error(`Supabase: ${error.message}`);
  }
}

export function createStorageService(): StorageAdapter {
  if (supabaseClient) {
    return new SupabaseAdapter(supabaseClient);
  }
  return new LocalStorageAdapter();
}

export const storageService: StorageAdapter = createStorageService();

export function changeRequestStatus(
  request: ProcurementRequest,
  nextStatus: RequestStatus,
  changedAt: string = new Date().toISOString()
): ProcurementRequest {
  if (request.status === nextStatus) return request;
  return {
    ...request,
    status: nextStatus,
    statusUpdatedAt: changedAt,
    statusHistory: [...request.statusHistory, { status: nextStatus, changedAt }],
  };
}

export function applyItemReceiptToggle(
  request: ProcurementRequest,
  itemId: string,
  received: boolean,
  nowIso: string = new Date().toISOString()
): { updatedRequest: ProcurementRequest; allItemsReceived: boolean } {
  const nextItems = request.items.map((item) =>
    item.id === itemId ? { ...item, received } : item
  );

  const receivedCount = nextItems.filter((item) => item.received).length;
  const totalCount = nextItems.length;
  const allItemsReceived = totalCount > 0 && receivedCount === totalCount;

  let nextRequest: ProcurementRequest = {
    ...request,
    items: nextItems,
  };

  if (receivedCount > 0 && receivedCount < totalCount && request.status !== 'partial') {
    nextRequest = changeRequestStatus(nextRequest, 'partial', nowIso);
  }

  return { updatedRequest: nextRequest, allItemsReceived };
}

export function applyToggleAllItemsReceived(
  request: ProcurementRequest,
  received: boolean
): ProcurementRequest {
  return {
    ...request,
    items: request.items.map((item) => ({ ...item, received })),
  };
}

export function exportRequestsJson(requests: ProcurementRequest[]): string {
  return JSON.stringify(
    {
      version: 1,
      exportedAt: new Date().toISOString(),
      requests,
    },
    null,
    2
  );
}

export function parseRequestsJson(jsonText: string): ProcurementRequest[] {
  const parsed = JSON.parse(jsonText) as unknown;
  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { requests?: unknown }).requests)
      ? (parsed as { requests: unknown[] }).requests
      : null;

  if (!list) {
    throw new Error('Некорректный формат JSON-бэкапа');
  }

  return list.map((item) => normalizeRequest(item as Partial<ProcurementRequest>));
}

export function getLocalStorageRequestsCount(): number {
  return readLocalRequests().length;
}

export async function migrateLocalStorageToSupabase(
  targetAdapter: StorageAdapter = storageService
): Promise<number> {
  if (targetAdapter.mode !== 'supabase') {
    throw new Error('Supabase не подключён в .env');
  }
  const localRequests = readLocalRequests();
  for (const req of localRequests) {
    await targetAdapter.create(req);
  }
  return localRequests.length;
}
