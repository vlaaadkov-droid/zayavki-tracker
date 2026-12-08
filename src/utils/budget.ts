import type {
  Organization,
  OrganizationMember,
  OrgRole,
  ProcurementRequest,
  RequestStatus,
} from '../types/procurement';

export type BudgetPeriodMonths = 1 | 2 | 3 | 6 | 12;

export const BUDGET_PERIOD_OPTIONS: ReadonlyArray<{
  value: BudgetPeriodMonths;
  label: string;
}> = [
  { value: 1, label: '1 месяц' },
  { value: 2, label: '2 месяца' },
  { value: 3, label: '3 месяца (квартал)' },
  { value: 6, label: '6 месяцев (полгода)' },
  { value: 12, label: '12 месяцев (год)' },
];

export const FACT_BUDGET_STATUSES: ReadonlySet<RequestStatus> = new Set([
  'in_delivery',
  'partial',
  'completed',
]);

export const RESERVE_BUDGET_STATUSES: ReadonlySet<RequestStatus> = new Set([
  'waiting_approval',
]);

const BUDGET_MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

const MONTH_NAMES_RU = [
  'Январь',
  'Февраль',
  'Март',
  'Апрель',
  'Май',
  'Июнь',
  'Июль',
  'Август',
  'Сентябрь',
  'Октябрь',
  'Ноябрь',
  'Декабрь',
];

const REMINDER_SNOOZE_PREFIX = 'procurement_budget_reminder_snooze_v1';

export function isValidBudgetMonth(value: unknown): value is string {
  return typeof value === 'string' && BUDGET_MONTH_RE.test(value.trim());
}

export function getCurrentBudgetMonth(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function shiftBudgetMonth(periodMonth: string, deltaMonths: number): string {
  const match = periodMonth.trim().match(BUDGET_MONTH_RE);
  const baseYear = match ? Number(match[1]) : new Date().getFullYear();
  const baseMonthIdx = match ? Number(match[2]) - 1 : new Date().getMonth();
  const shifted = new Date(baseYear, baseMonthIdx + deltaMonths, 1);
  return getCurrentBudgetMonth(shifted);
}

export function buildBudgetMonthRange(startMonth: string, monthsCount: number): string[] {
  const safeCount = Math.max(1, Math.min(24, Math.floor(monthsCount || 1)));
  const result: string[] = [];
  for (let i = 0; i < safeCount; i += 1) {
    result.push(shiftBudgetMonth(startMonth, i));
  }
  return result;
}

export function formatBudgetMonthLabel(periodMonth: string): string {
  const match = periodMonth.trim().match(BUDGET_MONTH_RE);
  if (!match) return periodMonth;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  return `${MONTH_NAMES_RU[monthIdx] ?? match[2]} ${year}`;
}

export function getRequestBudgetAmount(req: ProcurementRequest): number {
  if (
    typeof req.invoiceAmount === 'number' &&
    Number.isFinite(req.invoiceAmount) &&
    req.invoiceAmount > 0
  ) {
    return Number(req.invoiceAmount);
  }
  const total = Number(req.totalAmount);
  return Number.isFinite(total) && total > 0 ? total : 0;
}

export function resolveRequestBudgetMonth(req: ProcurementRequest): string {
  if (isValidBudgetMonth(req.budgetMonth)) {
    return req.budgetMonth.trim();
  }
  const sourceDate = req.statusUpdatedAt || req.createdAt;
  const parsed = sourceDate ? new Date(sourceDate) : new Date();
  if (Number.isNaN(parsed.getTime())) {
    return getCurrentBudgetMonth();
  }
  return getCurrentBudgetMonth(parsed);
}

export type BudgetHealthStatus = 'unset' | 'ok' | 'warn' | 'over';

export interface SiteBudgetSummary {
  siteId: string;
  periodMonth: string;
  limitAmount: number;
  hasLimit: boolean;
  factAmount: number;
  reserveAmount: number;
  totalCommitted: number;
  remainingAmount: number;
  overrunAmount: number;
  factPercent: number;
  reservePercent: number;
  totalPercent: number;
  status: BudgetHealthStatus;
}

export function calculateSiteBudgetSummary(params: {
  siteId: string;
  periodMonth: string;
  limitAmount: number;
  requests: readonly ProcurementRequest[];
}): SiteBudgetSummary {
  const { siteId, periodMonth, requests } = params;
  const safeLimit =
    typeof params.limitAmount === 'number' && Number.isFinite(params.limitAmount) && params.limitAmount > 0
      ? Number(params.limitAmount)
      : 0;

  let factAmount = 0;
  let reserveAmount = 0;

  for (const req of requests) {
    if ((req.siteId ?? '') !== siteId) continue;
    if (resolveRequestBudgetMonth(req) !== periodMonth) continue;

    const amount = getRequestBudgetAmount(req);
    if (amount <= 0) continue;

    if (FACT_BUDGET_STATUSES.has(req.status)) {
      factAmount += amount;
    } else if (RESERVE_BUDGET_STATUSES.has(req.status)) {
      reserveAmount += amount;
    }
  }

  factAmount = Number(factAmount.toFixed(2));
  reserveAmount = Number(reserveAmount.toFixed(2));
  const totalCommitted = Number((factAmount + reserveAmount).toFixed(2));

  if (safeLimit <= 0) {
    return {
      siteId,
      periodMonth,
      limitAmount: 0,
      hasLimit: false,
      factAmount,
      reserveAmount,
      totalCommitted,
      remainingAmount: 0,
      overrunAmount: 0,
      factPercent: 0,
      reservePercent: 0,
      totalPercent: 0,
      status: 'unset',
    };
  }

  const remainingAmount = Number((safeLimit - totalCommitted).toFixed(2));
  const overrunAmount = remainingAmount < 0 ? Number(Math.abs(remainingAmount).toFixed(2)) : 0;
  const factPercent = Number(((factAmount / safeLimit) * 100).toFixed(1));
  const reservePercent = Number(((reserveAmount / safeLimit) * 100).toFixed(1));
  const totalPercent = Number(((totalCommitted / safeLimit) * 100).toFixed(1));

  let status: BudgetHealthStatus = 'ok';
  if (totalPercent > 100) {
    status = 'over';
  } else if (totalPercent >= 80) {
    status = 'warn';
  }

  return {
    siteId,
    periodMonth,
    limitAmount: safeLimit,
    hasLimit: true,
    factAmount,
    reserveAmount,
    totalCommitted,
    remainingAmount,
    overrunAmount,
    factPercent,
    reservePercent,
    totalPercent,
    status,
  };
}

export function getBudgetViewerRoles(org: Organization | null): OrgRole[] {
  const raw = org?.settings?.budgetViewerRoles;
  if (!Array.isArray(raw)) {
    return ['initiator'];
  }
  return raw.filter(
    (role): role is OrgRole => role === 'initiator' || role === 'buyer'
  );
}

export function canUserManageBudgets(
  org: Organization | null,
  membership: OrganizationMember | null,
  userId?: string | null
): boolean {
  if (!org) return false;
  if (membership?.isActive && (membership.role === 'director' || membership.role === 'admin')) {
    return true;
  }
  return Boolean(userId && org.createdBy && org.createdBy === userId);
}

export function canUserViewBudgets(
  org: Organization | null,
  membership: OrganizationMember | null,
  userId?: string | null
): boolean {
  if (!org) return false;
  if (canUserManageBudgets(org, membership, userId)) return true;
  if (!membership?.isActive) return false;
  return getBudgetViewerRoles(org).includes(membership.role);
}

function getSnoozeKey(orgId: string, userId?: string | null): string {
  return `${REMINDER_SNOOZE_PREFIX}:${orgId}:${userId || 'anon'}`;
}

export function isBudgetReminderSnoozed(
  orgId: string,
  userId?: string | null,
  nowMs: number = Date.now()
): boolean {
  if (!orgId) return false;
  try {
    if (typeof globalThis === 'undefined' || !('localStorage' in globalThis)) return false;
    const raw = globalThis.localStorage.getItem(getSnoozeKey(orgId, userId));
    if (!raw) return false;
    const until = Number(raw);
    return Number.isFinite(until) && until > nowMs;
  } catch {
    return false;
  }
}

export function snoozeBudgetReminder(
  orgId: string,
  userId?: string | null,
  days = 3
): void {
  if (!orgId) return;
  try {
    if (typeof globalThis === 'undefined' || !('localStorage' in globalThis)) return;
    const until = Date.now() + Math.max(1, days) * 24 * 60 * 60 * 1000;
    globalThis.localStorage.setItem(getSnoozeKey(orgId, userId), String(until));
  } catch {
    // ignore
  }
}
