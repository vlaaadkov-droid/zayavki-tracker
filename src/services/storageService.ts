import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  InvoicePaymentStatus,
  ProcurementRequest,
  RequestInvoice,
  RequestItem,
  RequestStatus,
  RequestUrgency,
  StatusHistoryEntry,
  StorageMode,
} from '../types/procurement';
import { computeItemsTotal, createUuid, generateNextRequestId, roundMoney } from '../utils/formatters';
import { readOfflineRequestsCache, saveOfflineRequestsCache } from './offlineCache';
import { getCurrentUserId, supabaseClient } from './supabaseClient';

export interface ActiveOrgContext {
  orgId: string | null;
  excludeOrgRequests?: boolean;
  defaultSiteId: string | null;
  actorName: string;
}

let activeOrgContextState: ActiveOrgContext = {
  orgId: null,
  excludeOrgRequests: false,
  defaultSiteId: null,
  actorName: '',
};

export function setActiveOrgContext(ctx: ActiveOrgContext): void {
  activeOrgContextState = {
    orgId: ctx.orgId || null,
    excludeOrgRequests: Boolean(ctx.excludeOrgRequests),
    defaultSiteId: ctx.defaultSiteId || null,
    actorName: ctx.actorName || '',
  };
}

export function getActiveOrgContext(): ActiveOrgContext {
  return activeOrgContextState;
}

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

export interface LoadRequestsResult {
  requests: ProcurementRequest[];
  fromOfflineCache: boolean;
  cachedAt?: string;
}

export interface StorageAdapter {
  mode: StorageMode;
  getAll(): Promise<ProcurementRequest[]>;
  getAllWithMeta(): Promise<LoadRequestsResult>;
  create(input: CreateRequestInput): Promise<ProcurementRequest>;
  update(request: ProcurementRequest): Promise<ProcurementRequest>;
  updateMeta(request: ProcurementRequest): Promise<ProcurementRequest>;
  syncInvoices(request: ProcurementRequest): Promise<ProcurementRequest>;
  delete(id: string, ownerId?: string): Promise<void>;
  generateNextId(): Promise<string>;
}

function roundQty(val: number): number {
  return Math.round(val * 1000) / 1000;
}

export function getItemReceivedQuantity(item: RequestItem): number {
  if (typeof item.receivedQuantity === 'number' && Number.isFinite(item.receivedQuantity)) {
    return Math.max(0, Math.min(item.quantity, roundQty(item.receivedQuantity)));
  }
  return item.received ? item.quantity : 0;
}

export function getItemRemainingQuantity(item: RequestItem): number {
  return Math.max(0, roundQty(item.quantity - getItemReceivedQuantity(item)));
}

function normalizeInvoice(raw: Partial<RequestInvoice>): RequestInvoice {
  const rawStatus = raw.paymentStatus;
  const paymentStatus: InvoicePaymentStatus =
    rawStatus === 'approved' || rawStatus === 'paid' ? rawStatus : 'unpaid';
  const amount =
    raw.amount !== undefined && raw.amount !== null && Number.isFinite(Number(raw.amount))
      ? Math.max(0, roundMoney(Number(raw.amount)))
      : undefined;

  return {
    id: raw.id || createUuid(),
    number: (raw.number ?? '').trim(),
    supplier: (raw.supplier ?? '').trim(),
    amount,
    fileName: raw.fileName || undefined,
    storagePath: raw.storagePath || undefined,
    paymentStatus,
    createdAt: raw.createdAt || new Date().toISOString(),
  };
}

export function summarizeRequestInvoices(invoices?: RequestInvoice[]): {
  invoiceNumber?: string;
  invoiceAmount?: number;
  invoiceFileName?: string;
} {
  if (!invoices || invoices.length === 0) {
    return {
      invoiceNumber: undefined,
      invoiceAmount: undefined,
      invoiceFileName: undefined,
    };
  }

  const uniqueNumbers = Array.from(
    new Set(invoices.map((inv) => inv.number.trim()).filter(Boolean))
  );
  const withAmounts = invoices.filter(
    (inv) => typeof inv.amount === 'number' && Number.isFinite(inv.amount)
  );
  const totalAmount =
    withAmounts.length > 0
      ? roundMoney(withAmounts.reduce((sum, inv) => sum + (inv.amount ?? 0), 0))
      : undefined;
  const firstFile = invoices.find((inv) => Boolean(inv.fileName))?.fileName;

  return {
    invoiceNumber: uniqueNumbers.length > 0 ? uniqueNumbers.join(', ') : undefined,
    invoiceAmount: totalAmount,
    invoiceFileName: firstFile || undefined,
  };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizeItem(raw: Partial<RequestItem>): RequestItem {
  const quantity = Number.isFinite(Number(raw.quantity)) ? Math.max(0, Number(raw.quantity)) : 1;
  const price = Number.isFinite(Number(raw.price)) ? Math.max(0, roundMoney(Number(raw.price))) : 0;
  const sum = roundMoney(quantity * price);
  const hasExplicitRecQty =
    raw.receivedQuantity !== undefined &&
    raw.receivedQuantity !== null &&
    Number.isFinite(Number(raw.receivedQuantity));
  const receivedQuantity = hasExplicitRecQty
    ? Math.max(0, Math.min(quantity, roundQty(Number(raw.receivedQuantity))))
    : raw.received
      ? quantity
      : 0;
  const received = quantity > 0 ? receivedQuantity >= quantity : Boolean(raw.received);

  const rawInvoicePrice =
    raw.invoicePrice !== undefined &&
    raw.invoicePrice !== null &&
    Number.isFinite(Number(raw.invoicePrice))
      ? roundMoney(Number(raw.invoicePrice))
      : undefined;
  const invoicePrice =
    rawInvoicePrice !== undefined && rawInvoicePrice > 0 ? rawInvoicePrice : undefined;

  return {
    id: raw.id || createUuid(),
    section: raw.section ?? '',
    name: raw.name ?? 'Позиция без названия',
    specs: raw.specs ?? '',
    model: raw.model ?? '',
    manufacturer: raw.manufacturer ?? '',
    unit: raw.unit || 'шт',
    quantity,
    receivedQuantity,
    article: raw.article !== undefined && raw.article !== null ? String(raw.article) : '',
    link: raw.link ?? '',
    price,
    ...(invoicePrice !== undefined ? { invoicePrice } : {}),
    sum,
    priority: raw.priority || 'Обычный',
    received,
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
    items.length > 0
      ? computed
      : typeof raw.totalAmount === 'number' && Number.isFinite(raw.totalAmount) && raw.totalAmount > 0
        ? roundMoney(raw.totalAmount)
        : 0;

  const statusHistory: StatusHistoryEntry[] =
    Array.isArray(raw.statusHistory) && raw.statusHistory.length > 0
      ? raw.statusHistory
      : [{ status, changedAt: statusUpdatedAt }];

  const rawInvoiceNumber = raw.invoiceNumber || undefined;
  const rawInvoiceAmount =
    raw.invoiceAmount !== undefined &&
    raw.invoiceAmount !== null &&
    Number.isFinite(Number(raw.invoiceAmount))
      ? Number(raw.invoiceAmount)
      : undefined;
  const rawInvoiceFileName = raw.invoiceFileName || undefined;

  let invoices: RequestInvoice[];
  if (Array.isArray(raw.invoices)) {
    invoices = raw.invoices.map(normalizeInvoice);
  } else if (rawInvoiceNumber || rawInvoiceAmount !== undefined || rawInvoiceFileName) {
    invoices = [
      normalizeInvoice({
        id: raw.id ? `legacy-${raw.id}` : createUuid(),
        number: rawInvoiceNumber ?? '',
        supplier: '',
        amount: rawInvoiceAmount,
        fileName: rawInvoiceFileName,
        paymentStatus:
          status === 'in_delivery' || status === 'partial' || status === 'completed'
            ? 'approved'
            : 'unpaid',
        createdAt,
      }),
    ];
  } else {
    invoices = [];
  }

  const summary = summarizeRequestInvoices(invoices);
  const urgency: RequestUrgency =
    raw.urgency === 'emergency' || raw.urgency === 'urgent' ? raw.urgency : 'normal';

  return {
    id: raw.id || generateNextRequestId([]),
    ownerId: raw.ownerId || undefined,
    orgId: raw.orgId ?? null,
    siteId: raw.siteId ?? null,
    workshopId: raw.workshopId ?? null,
    urgency,
    assignedBuyerId: raw.assignedBuyerId ?? null,
    assignedBuyerName: raw.assignedBuyerName?.trim() || undefined,
    createdByName: raw.createdByName?.trim() || undefined,
    title: raw.title?.trim() || 'Без названия',
    status,
    statusUpdatedAt,
    createdAt,
    expectedDeliveryDate: raw.expectedDeliveryDate?.trim() || undefined,
    totalAmount,
    invoiceNumber: summary.invoiceNumber,
    invoiceAmount: summary.invoiceAmount,
    invoiceFileName: summary.invoiceFileName,
    excelFileName: raw.excelFileName?.trim() || undefined,
    excelStoragePath: raw.excelStoragePath?.trim() || undefined,
    invoices,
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

  async getAllWithMeta(): Promise<LoadRequestsResult> {
    const requests = await this.getAll();
    return { requests, fromOfflineCache: false };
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

  async updateMeta(request: ProcurementRequest): Promise<ProcurementRequest> {
    return this.update(request);
  }

  async syncInvoices(request: ProcurementRequest): Promise<ProcurementRequest> {
    return this.update(request);
  }

  async delete(id: string): Promise<void> {
    const existing = readLocalRequests().filter((r) => r.id !== id);
    writeLocalRequests(existing);
  }
}

interface DbRequestRow {
  user_id?: string;
  org_id?: string | null;
  site_id?: string | null;
  workshop_id?: string | null;
  urgency?: RequestUrgency | null;
  assigned_buyer_id?: string | null;
  assigned_buyer_name?: string | null;
  created_by_name?: string | null;
  id: string;
  title: string;
  status: RequestStatus;
  status_updated_at: string;
  created_at: string;
  expected_delivery_date?: string | null;
  budget_month?: string | null;
  total_amount: number | string;
  invoice_number: string | null;
  invoice_amount: number | string | null;
  invoice_file_name: string | null;
  excel_file_name?: string | null;
  excel_storage_path?: string | null;
  email_url: string | null;
  notes: string;
  status_history: StatusHistoryEntry[] | null;
  request_items?: DbItemRow[];
  request_invoices?: DbInvoiceRow[];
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
  received_quantity?: number | string | null;
  article: string;
  link: string;
  price: number | string;
  invoice_price?: number | string | null;
  sum: number | string;
  priority: string;
  received: boolean;
}

interface DbInvoiceRow {
  id: string;
  user_id?: string;
  request_id: string;
  number: string;
  supplier: string;
  amount: number | string | null;
  file_name: string | null;
  storage_path: string | null;
  payment_status: InvoicePaymentStatus;
  created_at: string;
}

function isLikelyNetworkError(message: string): boolean {
  const lower = message.toLowerCase();
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  return (
    lower.includes('failed to fetch') ||
    lower.includes('network') ||
    lower.includes('fetch') ||
    lower.includes('offline') ||
    lower.includes('load failed')
  );
}

export function mapDbRequestRow(row: DbRequestRow): ProcurementRequest {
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
        receivedQuantity:
          item.received_quantity !== undefined && item.received_quantity !== null
            ? Number(item.received_quantity)
            : undefined,
        article: item.article,
        link: item.link,
        price: Number(item.price),
        invoicePrice:
          item.invoice_price !== undefined && item.invoice_price !== null
            ? Number(item.invoice_price)
            : undefined,
        sum: Number(item.sum),
        priority: item.priority,
        received: item.received,
      })
    );

  const dbInvoices = Array.isArray(row.request_invoices)
    ? row.request_invoices
        .slice()
        .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
        .map((inv) =>
          normalizeInvoice({
            id: inv.id,
            number: inv.number ?? '',
            supplier: inv.supplier ?? '',
            amount:
              inv.amount !== null && inv.amount !== undefined
                ? Number(inv.amount)
                : undefined,
            fileName: inv.file_name ?? undefined,
            storagePath: inv.storage_path ?? undefined,
            paymentStatus: inv.payment_status ?? 'unpaid',
            createdAt: inv.created_at,
          })
        )
    : undefined;

  return normalizeRequest({
    id: row.id,
    ownerId: row.user_id ?? undefined,
    orgId: row.org_id ?? null,
    siteId: row.site_id ?? null,
    workshopId: row.workshop_id ?? null,
    urgency: row.urgency ?? 'normal',
    assignedBuyerId: row.assigned_buyer_id ?? null,
    assignedBuyerName: row.assigned_buyer_name ?? undefined,
    createdByName: row.created_by_name ?? undefined,
    title: row.title,
    status: row.status,
    statusUpdatedAt: row.status_updated_at,
    createdAt: row.created_at,
    expectedDeliveryDate: row.expected_delivery_date ?? undefined,
    budgetMonth: row.budget_month ?? null,
    totalAmount: Number(row.total_amount),
    invoiceNumber: row.invoice_number ?? undefined,
    invoiceAmount:
      row.invoice_amount !== null && row.invoice_amount !== undefined
        ? Number(row.invoice_amount)
        : undefined,
    invoiceFileName: row.invoice_file_name ?? undefined,
    excelFileName: row.excel_file_name ?? undefined,
    excelStoragePath: row.excel_storage_path ?? undefined,
    invoices: dbInvoices && dbInvoices.length > 0 ? dbInvoices : undefined,
    emailUrl: row.email_url ?? undefined,
    notes: row.notes ?? '',
    statusHistory: row.status_history ?? [],
    items,
  });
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
    return mapDbRequestRow(row);
  }

  async getAllWithMeta(): Promise<LoadRequestsResult> {
    const userId = await getCurrentUserId();
    const orgId = activeOrgContextState.orgId;
    const cacheScope = userId ? (orgId ? `${userId}__org_${orgId}` : userId) : null;
    try {
      let query = this.client
        .from('requests')
        .select('*, request_items(*), request_invoices(*)')
        .order('created_at', { ascending: false });

      if (userId) {
        if (orgId) {
          query = query.eq('org_id', orgId);
        } else if (activeOrgContextState.excludeOrgRequests) {
          query = query.eq('user_id', userId).is('org_id', null);
        } else {
          query = query.eq('user_id', userId);
        }
      }

      const { data, error } = await query;

      if (error) throw new Error(error.message);
      const mapped = ((data ?? []) as DbRequestRow[]).map((row) => this.mapFromDb(row));
      if (cacheScope) {
        saveOfflineRequestsCache(cacheScope, mapped);
      }
      return { requests: mapped, fromOfflineCache: false };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (cacheScope && isLikelyNetworkError(msg)) {
        const cached = readOfflineRequestsCache(cacheScope);
        if (cached) {
          return {
            requests: cached.data.map((r) => normalizeRequest(r)),
            fromOfflineCache: true,
            cachedAt: cached.cachedAt,
          };
        }
      }
      throw new Error(`Supabase: ${msg}`);
    }
  }

  async getAll(): Promise<ProcurementRequest[]> {
    const res = await this.getAllWithMeta();
    return res.requests;
  }

  async generateNextId(): Promise<string> {
    const year = new Date().getFullYear();
    const userId = await getCurrentUserId();
    let query = this.client
      .from('requests')
      .select('id')
      .like('id', `REQ-${year}-%`);

    if (userId) {
      const orgId = activeOrgContextState.orgId;
      if (orgId) {
        query = query.eq('org_id', orgId);
      } else if (activeOrgContextState.excludeOrgRequests) {
        query = query.eq('user_id', userId).is('org_id', null);
      } else {
        query = query.eq('user_id', userId);
      }
    }

    const { data, error } = await query;

    if (error) throw new Error(`Supabase: ${error.message}`);
    const ids = ((data ?? []) as { id: string }[]).map((r) => r.id);
    return generateNextRequestId(ids, year);
  }

  private async fetchServerTotals(
    requestId: string,
    ownerId: string
  ): Promise<{ totalAmount: number; invoiceAmount?: number } | null> {
    try {
      const { data, error } = await this.client
        .from('requests')
        .select('total_amount, invoice_amount')
        .eq('id', requestId)
        .eq('user_id', ownerId)
        .limit(1);
      if (error || !Array.isArray(data) || data.length === 0) return null;
      const row = data[0] as { total_amount?: unknown; invoice_amount?: unknown };
      const totalAmount = Number(row.total_amount);
      const hasInvoiceAmount = row.invoice_amount !== null && row.invoice_amount !== undefined;
      const invoiceAmount = hasInvoiceAmount ? Number(row.invoice_amount) : undefined;
      return {
        totalAmount: Number.isFinite(totalAmount) ? Math.max(0, roundMoney(totalAmount)) : 0,
        invoiceAmount:
          invoiceAmount !== undefined && Number.isFinite(invoiceAmount)
            ? Math.max(0, roundMoney(invoiceAmount))
            : undefined,
      };
    } catch {
      return null;
    }
  }

  private buildMetaUpdatePayload(normalized: ProcurementRequest) {
    return {
      title: normalized.title,
      status: normalized.status,
      status_updated_at: normalized.statusUpdatedAt,
      expected_delivery_date: normalized.expectedDeliveryDate || null,
      total_amount: normalized.totalAmount,
      invoice_number: normalized.invoiceNumber || null,
      invoice_amount: normalized.invoiceAmount ?? null,
      invoice_file_name: normalized.invoiceFileName || null,
      excel_file_name: normalized.excelFileName || null,
      excel_storage_path: normalized.excelStoragePath || null,
      email_url: normalized.emailUrl || null,
      notes: normalized.notes,
      status_history: normalized.statusHistory,
      site_id: normalized.siteId || null,
      workshop_id: normalized.workshopId || null,
      urgency: normalized.urgency || 'normal',
      budget_month: normalized.budgetMonth || null,
    };
  }

  async create(input: CreateRequestInput): Promise<ProcurementRequest> {
    const userId = await this.requireUserId();
    let id = input.id || (await this.generateNextId());
    const nowIso = new Date().toISOString();
    const createdAt = input.createdAt || nowIso;
    const statusUpdatedAt = input.statusUpdatedAt || createdAt;
    const items = input.items.map((raw) => {
      const normalizedItem = normalizeItem(raw);
      return {
        ...normalizedItem,
        id: UUID_RE.test(normalizedItem.id.trim()) ? normalizedItem.id.trim() : createUuid(),
      };
    });
    const totalAmount =
      input.totalAmount !== undefined && input.totalAmount > 0
        ? input.totalAmount
        : computeItemsTotal(items);
    const statusHistory =
      input.statusHistory && input.statusHistory.length > 0
        ? input.statusHistory
        : [{ status: input.status, changedAt: statusUpdatedAt }];

    const orgCtx = getActiveOrgContext();
    const orgId = input.orgId !== undefined ? input.orgId : orgCtx.orgId;
    const siteId =
      input.siteId !== undefined
        ? input.siteId
        : orgId
          ? orgCtx.defaultSiteId
          : null;
    const createdByName = input.createdByName || orgCtx.actorName || undefined;

    const normalized = normalizeRequest({
      ...input,
      id,
      ownerId: userId,
      orgId,
      siteId,
      workshopId: input.workshopId ?? null,
      urgency: input.urgency ?? 'normal',
      createdByName,
      createdAt,
      statusUpdatedAt,
      totalAmount,
      statusHistory,
      items,
    });

    const buildRow = (targetId: string) => ({
      user_id: userId,
      id: targetId,
      created_at: createdAt,
      org_id: normalized.orgId ?? null,
      created_by_name: normalized.createdByName ?? '',
      assigned_buyer_id: normalized.assignedBuyerId ?? null,
      assigned_buyer_name: normalized.assignedBuyerName ?? '',
      ...this.buildMetaUpdatePayload(normalized),
    });

    const { error: reqErr } = await this.client.from('requests').insert(buildRow(id));
    if (reqErr) {
      if (reqErr.code === '23505') {
        const { data: updatedRows, error: updErr } = await this.client
          .from('requests')
          .update(buildRow(id))
          .eq('id', id)
          .eq('user_id', userId)
          .select('id');
        if (updErr) throw new Error(`Supabase: ${updErr.message}`);
        if (!updatedRows || updatedRows.length === 0) {
          id = `${id}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
          const { error: retryErr } = await this.client.from('requests').insert(buildRow(id));
          if (retryErr) throw new Error(`Supabase: ${retryErr.message}`);
        }
      } else {
        throw new Error(`Supabase: ${reqErr.message}`);
      }
    }

    const finalCreated: ProcurementRequest = { ...normalized, id };
    await this.syncItems(id, finalCreated.items, userId);
    await this.syncInvoicesRows(id, finalCreated.invoices ?? [], userId);

    const serverTotals = await this.fetchServerTotals(id, userId);
    return serverTotals ? { ...finalCreated, ...serverTotals } : finalCreated;
  }

  /** Обновляет только метаданные заявки без перезаписи request_items и request_invoices */
  async updateMeta(request: ProcurementRequest): Promise<ProcurementRequest> {
    const userId = await this.requireUserId();
    const normalized = normalizeRequest(request);
    const targetOwnerId = normalized.ownerId || userId;

    const { error: reqErr } = await this.client
      .from('requests')
      .update(this.buildMetaUpdatePayload(normalized))
      .eq('id', normalized.id)
      .eq('user_id', targetOwnerId);

    if (reqErr) throw new Error(`Supabase: ${reqErr.message}`);
    const serverTotals = await this.fetchServerTotals(normalized.id, targetOwnerId);
    return serverTotals ? { ...normalized, ...serverTotals } : normalized;
  }

  /** Синхронизирует только счета заявки и агрегаты счёта в requests без перезаписи request_items */
  async syncInvoices(request: ProcurementRequest): Promise<ProcurementRequest> {
    const userId = await this.requireUserId();
    const normalized = normalizeRequest(request);
    const targetOwnerId = normalized.ownerId || userId;

    const { data: updatedRow, error: reqErr } = await this.client
      .from('requests')
      .update({
        invoice_number: normalized.invoiceNumber || null,
        invoice_amount: normalized.invoiceAmount ?? null,
        invoice_file_name: normalized.invoiceFileName || null,
      })
      .eq('id', normalized.id)
      .eq('user_id', targetOwnerId)
      .select('id')
      .maybeSingle();

    if (reqErr) throw new Error(`Supabase: ${reqErr.message}`);
    if (!updatedRow) {
      throw new Error('Не удалось обновить заявку в базе: недостаточно прав или заявка не найдена');
    }
    await this.syncInvoicesRows(normalized.id, normalized.invoices ?? [], targetOwnerId);
    const serverTotals = await this.fetchServerTotals(normalized.id, targetOwnerId);
    return serverTotals ? { ...normalized, ...serverTotals } : normalized;
  }

  async update(request: ProcurementRequest): Promise<ProcurementRequest> {
    const userId = await this.requireUserId();
    const normalized = normalizeRequest(request);
    const targetOwnerId = normalized.ownerId || userId;

    const { error: reqErr } = await this.client
      .from('requests')
      .update(this.buildMetaUpdatePayload(normalized))
      .eq('id', normalized.id)
      .eq('user_id', targetOwnerId);

    if (reqErr) throw new Error(`Supabase: ${reqErr.message}`);
    await this.syncItems(normalized.id, normalized.items, targetOwnerId);
    await this.syncInvoicesRows(normalized.id, normalized.invoices ?? [], targetOwnerId);
    const serverTotals = await this.fetchServerTotals(normalized.id, targetOwnerId);
    return serverTotals ? { ...normalized, ...serverTotals } : normalized;
  }

  private async syncInvoicesRows(
    requestId: string,
    invoices: RequestInvoice[],
    userId: string
  ): Promise<void> {
    const { data: existingRows, error: fetchErr } = await this.client
      .from('request_invoices')
      .select('id')
      .eq('request_id', requestId)
      .eq('user_id', userId);

    if (fetchErr) throw new Error(`Supabase: ${fetchErr.message}`);

    const keepIds = new Set(invoices.map((inv) => inv.id));
    const toDelete = ((existingRows ?? []) as { id: string }[])
      .map((r) => r.id)
      .filter((id) => !keepIds.has(id));

    if (toDelete.length > 0) {
      const { error: delErr } = await this.client
        .from('request_invoices')
        .delete()
        .in('id', toDelete)
        .eq('user_id', userId);
      if (delErr) throw new Error(`Supabase: ${delErr.message}`);
    }

    if (invoices.length > 0) {
      const payload = invoices.map((inv) => ({
        id: inv.id,
        user_id: userId,
        request_id: requestId,
        number: inv.number,
        supplier: inv.supplier,
        amount: inv.amount ?? null,
        file_name: inv.fileName || null,
        storage_path: inv.storagePath || null,
        payment_status: inv.paymentStatus,
        created_at: inv.createdAt,
      }));
      const { error: upsertErr } = await this.client.from('request_invoices').upsert(payload);
      if (upsertErr) throw new Error(`Supabase: ${upsertErr.message}`);
    }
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
      const payloadWithInvoicePrice = items.map((item, index) => ({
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
        received_quantity: getItemReceivedQuantity(item),
        article: item.article,
        link: item.link,
        price: item.price,
        invoice_price: item.invoicePrice ?? null,
        sum: item.sum,
        priority: item.priority,
        received: item.received,
      }));
      const { error: upsertErr } = await this.client
        .from('request_items')
        .upsert(payloadWithInvoicePrice);
      if (upsertErr) {
        const msg = upsertErr.message.toLowerCase();
        const missingInvoicePriceColumn =
          upsertErr.code === '42703' ||
          upsertErr.code === 'PGRST204' ||
          msg.includes('invoice_price');
        if (!missingInvoicePriceColumn) {
          throw new Error(`Supabase: ${upsertErr.message}`);
        }
        // Мягкий фолбэк до применения migration_v15_item_invoice_price.sql
        const fallbackPayload = payloadWithInvoicePrice.map(
          ({ invoice_price: _ignored, ...rest }) => rest
        );
        const { error: fallbackErr } = await this.client
          .from('request_items')
          .upsert(fallbackPayload);
        if (fallbackErr) throw new Error(`Supabase: ${fallbackErr.message}`);
      }
    }
  }

  async delete(id: string, ownerId?: string): Promise<void> {
    const userId = await this.requireUserId();
    const targetOwnerId = ownerId || userId;
    const { error } = await this.client
      .from('requests')
      .delete()
      .eq('id', id)
      .eq('user_id', targetOwnerId);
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

export function applyItemReceivedQuantity(
  request: ProcurementRequest,
  itemId: string,
  receivedQuantity: number,
  nowIso: string = new Date().toISOString()
): { updatedRequest: ProcurementRequest; allItemsReceived: boolean } {
  const nextItems = request.items.map((item) => {
    if (item.id !== itemId) return item;
    const clamped = Number.isFinite(receivedQuantity)
      ? Math.max(0, Math.min(item.quantity, roundQty(receivedQuantity)))
      : 0;
    const received = item.quantity > 0 ? clamped >= item.quantity : clamped > 0;
    return {
      ...item,
      receivedQuantity: clamped,
      received,
    };
  });

  const fullyReceivedCount = nextItems.filter(
    (item) => getItemReceivedQuantity(item) >= item.quantity && item.quantity > 0
  ).length;
  const anyPartialProgress = nextItems.some((item) => getItemReceivedQuantity(item) > 0);
  const totalCount = nextItems.length;
  const allItemsReceived = totalCount > 0 && fullyReceivedCount === totalCount;

  let nextRequest: ProcurementRequest = {
    ...request,
    items: nextItems,
  };

  if (anyPartialProgress && !allItemsReceived && request.status !== 'partial') {
    nextRequest = changeRequestStatus(nextRequest, 'partial', nowIso);
  }

  return { updatedRequest: nextRequest, allItemsReceived };
}

export function applyItemReceiptToggle(
  request: ProcurementRequest,
  itemId: string,
  received: boolean,
  nowIso: string = new Date().toISOString()
): { updatedRequest: ProcurementRequest; allItemsReceived: boolean } {
  const target = request.items.find((i) => i.id === itemId);
  const nextQty = target && received ? target.quantity : 0;
  return applyItemReceivedQuantity(request, itemId, nextQty, nowIso);
}

export function applyToggleAllItemsReceived(
  request: ProcurementRequest,
  received: boolean
): ProcurementRequest {
  return {
    ...request,
    items: request.items.map((item) => ({
      ...item,
      receivedQuantity: received ? item.quantity : 0,
      received,
    })),
  };
}

export function exportRequestsJson(requests: ProcurementRequest[]): string {
  return JSON.stringify(
    {
      version: 2,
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

  return list.map((raw) => {
    const req = normalizeRequest(raw as Partial<ProcurementRequest>);
    return {
      ...req,
      items: req.items.map((item) => ({
        ...item,
        id: UUID_RE.test(item.id.trim()) ? item.id.trim() : createUuid(),
      })),
      invoices: (req.invoices ?? []).map((inv) => ({
        ...inv,
        id: UUID_RE.test(inv.id.trim()) ? inv.id.trim() : createUuid(),
      })),
    };
  });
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
