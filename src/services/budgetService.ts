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
