import type { SupabaseClient } from '@supabase/supabase-js';
import type { SiteBudget } from '../types/procurement';
import { buildBudgetMonthRange, shiftBudgetMonth } from '../utils/budget';
import { supabaseClient } from './supabaseClient';

interface DbSiteBudgetRow {
  id: string;
  org_id: string;
  site_id: string;
  period_month: string;
  limit_amount: number | string;
  updated_by?: string | null;
  updated_at?: string;
}

function mapDbSiteBudgetRow(row: DbSiteBudgetRow): SiteBudget {
  return {
    id: row.id,
    orgId: row.org_id,
    siteId: row.site_id,
    periodMonth: row.period_month,
    limitAmount: Number(row.limit_amount) || 0,
    updatedBy: row.updated_by ?? null,
    updatedAt: row.updated_at,
  };
}

export async function fetchOrgSiteBudgets(
  orgId: string,
  periodMonth: string,
  client: SupabaseClient | null = supabaseClient
): Promise<SiteBudget[]> {
  if (!orgId || !periodMonth || !client) return [];
  const { data, error } = await client
    .from('site_budgets')
    .select('id, org_id, site_id, period_month, limit_amount, updated_by, updated_at')
    .eq('org_id', orgId)
    .eq('period_month', periodMonth);

  if (error) {
    throw new Error(error.message || 'Не удалось загрузить бюджеты площадок');
  }
  return Array.isArray(data)
    ? (data as DbSiteBudgetRow[]).map(mapDbSiteBudgetRow)
    : [];
}

export async function upsertSiteBudgetForMonths(
  params: {
    orgId: string;
    siteId: string;
    startMonth: string;
    monthsCount: number;
    limitAmount: number;
    updatedBy?: string | null;
  },
  client: SupabaseClient | null = supabaseClient
): Promise<void> {
  if (!client) {
    throw new Error('Требуется подключение к облаку');
  }
  const months = buildBudgetMonthRange(params.startMonth, params.monthsCount);
  const safeLimit = Math.max(0, Number(params.limitAmount) || 0);
  const nowIso = new Date().toISOString();

  const rows = months.map((periodMonth) => ({
    org_id: params.orgId,
    site_id: params.siteId,
    period_month: periodMonth,
    limit_amount: safeLimit,
    updated_by: params.updatedBy ?? null,
    updated_at: nowIso,
  }));

  const { error } = await client
    .from('site_budgets')
    .upsert(rows, { onConflict: 'org_id,site_id,period_month' });

  if (error) {
    throw new Error(error.message || 'Не удалось сохранить бюджет площадки');
  }
}

export async function copyBudgetsFromPreviousMonth(
  orgId: string,
  targetMonth: string,
  updatedBy?: string | null,
  client: SupabaseClient | null = supabaseClient
): Promise<number> {
  if (!client) {
    throw new Error('Требуется подключение к облаку');
  }
  const prevMonth = shiftBudgetMonth(targetMonth, -1);
  const prevBudgets = await fetchOrgSiteBudgets(orgId, prevMonth, client);
  const nonZero = prevBudgets.filter((b) => b.limitAmount > 0);
  if (nonZero.length === 0) return 0;

  const nowIso = new Date().toISOString();
  const rows = nonZero.map((b) => ({
    org_id: orgId,
    site_id: b.siteId,
    period_month: targetMonth,
    limit_amount: b.limitAmount,
    updated_by: updatedBy ?? null,
    updated_at: nowIso,
  }));

  const { error } = await client
    .from('site_budgets')
    .upsert(rows, { onConflict: 'org_id,site_id,period_month' });

  if (error) {
    throw new Error(error.message || 'Не удалось скопировать лимиты с прошлого месяца');
  }
  return rows.length;
}

export interface ServerSiteBudgetSummary {
  siteId: string;
  periodMonth: string;
  limitAmount: number;
  factAmount: number;
  reserveAmount: number;
  totalCommitted: number;
  remainingAmount: number;
  overrunAmount: number;
}

export async function fetchOrgSiteBudgetSummaryServer(
  orgId: string,
  periodMonth: string,
  client: SupabaseClient | null = supabaseClient
): Promise<ServerSiteBudgetSummary[] | null> {
  if (!orgId || !periodMonth || !client) return null;

  const { data, error } = await client.rpc('get_org_site_budget_summary', {
    p_org_id: orgId,
    p_period_month: periodMonth,
  });

  if (error) {
    const code = (error as { code?: string }).code ?? '';
    const msg = error.message ?? '';
    if (
      code === '42883' ||
      code === 'PGRST202' ||
      /get_org_site_budget_summary/i.test(msg)
    ) {
      return null;
    }
    throw new Error(msg || 'Не удалось выполнить серверную сверку бюджетов');
  }

  if (!Array.isArray(data)) return [];

  return data.map((row) => {
    const item = (row ?? {}) as Record<string, unknown>;
    return {
      siteId: String(item.siteId ?? ''),
      periodMonth: String(item.periodMonth ?? periodMonth),
      limitAmount: Math.max(0, Number(item.limitAmount) || 0),
      factAmount: Math.max(0, Number(item.factAmount) || 0),
      reserveAmount: Math.max(0, Number(item.reserveAmount) || 0),
      totalCommitted: Math.max(0, Number(item.totalCommitted) || 0),
      remainingAmount: Math.max(0, Number(item.remainingAmount) || 0),
      overrunAmount: Math.max(0, Number(item.overrunAmount) || 0),
    };
  });
}
