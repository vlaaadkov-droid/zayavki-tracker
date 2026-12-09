import { getStatusMeta } from '../constants/statuses';
import type {
  AppNotification,
  CatalogItem,
  OrganizationSite,
  OrganizationWorkshop,
  ProcurementRequest,
  RequestComment,
  RequestStatus,
  SiteBudget,
  WorkspacePreferences,
} from '../types/procurement';
import {
  FACT_BUDGET_STATUSES,
  getCurrentBudgetMonth,
  getRequestBudgetAmount,
  isValidBudgetMonth,
  RESERVE_BUDGET_STATUSES,
  shiftBudgetMonth,
} from './budget';
import { getSlaInfo } from './sla';
import { DEFAULT_WORKSPACE_PREFERENCES } from './workspacePrefs';

export type HomePeriodFilter = 'current_month' | 'quarter' | 'all_time';
export type HomeRoleFocus = 'admin' | 'director' | 'buyer' | 'initiator';

export const HOME_PERIOD_OPTIONS: ReadonlyArray<{
  value: HomePeriodFilter;
  label: string;
}> = [
  { value: 'current_month', label: 'Текущий месяц' },
  { value: 'quarter', label: 'Квартал (3 мес.)' },
  { value: 'all_time', label: 'Всё время' },
];

export interface SiteBudgetCardMetric {
  siteId: string;
  siteName: string;
  siteCode: string;
  fact: number;
  reserve: number;
  totalCommitted: number;
  limit: number;
  remaining: number;
  percentUsed: number;
  overrun: number;
  requestsCount: number;
}

export interface StagePulseItem {
  status: RequestStatus;
  label: string;
  shortLabel: string;
  count: number;
  amount: number;
}

export interface PlanVsFactItem {
  requestId: string;
  requestCode: string;
  title: string;
  planAmount: number;
  factAmount: number;
  diffAmount: number;
  diffPercent: number;
}

export interface WorkshopSpendItem {
  workshopId: string;
  workshopName: string;
  siteName: string;
  amount: number;
  count: number;
}

export interface CategorySpendItem {
  category: string;
  count: number;
}

export interface AttentionTask {
  id: string;
  requestId: string;
  requestCode: string;
  title: string;
  siteName: string;
  workshopName: string;
  amount: number;
  reasonLabel: string;
  reasonTone: 'danger' | 'warning' | 'info';
  actionLabel: string;
  daysInStatus: number;
  isOverrun: boolean;
}

export interface RecentActivityItem {
  id: string;
  requestId: string;
  requestCode: string;
  title: string;
  actor: string;
  text: string;
  createdAt: string;
  isUnread: boolean;
}

export interface RecentInWorkItem {
  id: string;
  code: string;
  title: string;
  amount: number;
  status: RequestStatus;
  statusLabel: string;
  days: number;
}

export interface BuyerInvoiceQueueItem {
  id: string;
  code: string;
  title: string;
  itemsCount: number;
  days: number;
  isOverdue: boolean;
  siteName: string;
}

export interface DeliveryControlItem {
  id: string;
  code: string;
  title: string;
  status: RequestStatus;
  expectedDeliveryDate?: string;
  days: number;
  isOverdue: boolean;
  siteName: string;
}

export interface HomeDashboardStats {
  period: HomePeriodFilter;
  periodMonths: string[];
  totalRequestsCount: number;
  inWorkCount: number;
  inWorkAmount: number;
  draftCount: number;
  waitingInvoiceCount: number;
  waitingInvoiceAmount: number;
  waitingApprovalCount: number;
  waitingApprovalAmount: number;
  inDeliveryCount: number;
  inDeliveryAmount: number;
  partialCount: number;
  partialAmount: number;
  completedCount: number;
  completedAmount: number;
  overdueCount: number;
  onTimePercent: number;
  totalLimit: number;
  totalFact: number;
  totalReserve: number;
  totalCommitted: number;
  totalRemaining: number;
  totalPercentUsed: number;
  totalOverrunCount: number;
  siteMetrics: SiteBudgetCardMetric[];
  stagePulse: StagePulseItem[];
  planVsFact: PlanVsFactItem[];
  workshopSpends: WorkshopSpendItem[];
  categoryBreakdown: CategorySpendItem[];
  approvalQueue: AttentionTask[];
  attentionTasks: AttentionTask[];
  recentActivity: RecentActivityItem[];
  recentInWorkRequests: RecentInWorkItem[];
  buyerInvoiceQueue: BuyerInvoiceQueueItem[];
  deliveryControlRequests: DeliveryControlItem[];
}

export interface BuildHomeDashboardStatsInput {
  requests: ProcurementRequest[];
  sites?: OrganizationSite[];
  workshops?: OrganizationWorkshop[];
  catalogItems?: CatalogItem[];
  siteBudgets?: SiteBudget[];
  siteBudgetsByMonth?: Record<string, SiteBudget[]>;
  notifications?: AppNotification[];
  messages?: RequestComment[];
  period?: HomePeriodFilter;
  roleFocus?: HomeRoleFocus;
  isInOrganization?: boolean;
  prefs?: WorkspacePreferences;
  now?: number;
}

function roundMoney(value: number): number {
  return Math.round((Number.isFinite(value) ? value : 0) * 100) / 100;
}

export function formatShortRequestCode(id: string): string {
  const clean = (id || '').trim();
  if (!clean) return 'REQ';
  if (/^REQ-/i.test(clean)) return clean.toUpperCase();
  return `REQ-${clean.slice(0, 6).toUpperCase()}`;
}

export function getPeriodMonths(
  period: HomePeriodFilter,
  now: number = Date.now()
): string[] {
  const currentMonth = getCurrentBudgetMonth(new Date(now));
  if (period === 'current_month') {
    return [currentMonth];
  }
  if (period === 'quarter') {
    return [
      shiftBudgetMonth(currentMonth, -2),
      shiftBudgetMonth(currentMonth, -1),
      currentMonth,
    ];
  }
  return [];
}

function resolveRequestMonth(req: ProcurementRequest): string {
  if (isValidBudgetMonth(req.budgetMonth)) {
    return req.budgetMonth.trim();
  }
  const created = (req.createdAt || '').trim().slice(0, 7);
  if (isValidBudgetMonth(created)) {
    return created;
  }
  return getCurrentBudgetMonth();
}

function isRequestInPeriod(
  req: ProcurementRequest,
  period: HomePeriodFilter,
  periodMonthsSet: Set<string>
): boolean {
  if (period === 'all_time') return true;
  const reqMonth = resolveRequestMonth(req);
  return periodMonthsSet.has(reqMonth);
}

const PULSE_STAGE_ORDER: readonly RequestStatus[] = [
  'waiting_invoice',
  'waiting_approval',
  'in_delivery',
  'partial',
  'completed',
] as const;

export function buildHomeDashboardStats({
  requests,
  sites = [],
  workshops = [],
  catalogItems = [],
  siteBudgets = [],
  siteBudgetsByMonth = {},
  notifications = [],
  messages = [],
  period = 'current_month',
  roleFocus = 'admin',
  isInOrganization = false,
  prefs = DEFAULT_WORKSPACE_PREFERENCES,
  now = Date.now(),
}: BuildHomeDashboardStatsInput): HomeDashboardStats {
  const safeRequests = Array.isArray(requests) ? requests : [];
  const activeSites = (Array.isArray(sites) ? sites : [])
    .filter((s) => !s.isArchived)
    .sort((a, b) => a.name.localeCompare(b.name, 'ru', { numeric: true, sensitivity: 'base' }));

  const siteMap = new Map<string, OrganizationSite>();
  for (const s of Array.isArray(sites) ? sites : []) {
    siteMap.set(s.id, s);
  }
  const workshopMap = new Map<string, OrganizationWorkshop>();
  for (const w of Array.isArray(workshops) ? workshops : []) {
    workshopMap.set(w.id, w);
  }

  const periodMonths = getPeriodMonths(period, now);
  const periodMonthsSet = new Set(periodMonths);
  const periodRequests = safeRequests.filter((r) =>
    isRequestInPeriod(r, period, periodMonthsSet)
  );

  // Агрегация бюджетов по периоду
  const limitBySite = new Map<string, number>();
  if (period === 'current_month') {
    const curMonth = periodMonths[0];
    const sourceBudgets =
      siteBudgetsByMonth[curMonth] ??
      siteBudgets.filter((b) => b.periodMonth === curMonth);
    for (const b of sourceBudgets) {
      if (b.limitAmount > 0) {
        limitBySite.set(b.siteId, roundMoney((limitBySite.get(b.siteId) ?? 0) + b.limitAmount));
      }
    }
  } else if (period === 'quarter') {
    for (const month of periodMonths) {
      const monthRows =
        siteBudgetsByMonth[month] ?? siteBudgets.filter((b) => b.periodMonth === month);
      for (const b of monthRows) {
        if (b.limitAmount > 0) {
          limitBySite.set(b.siteId, roundMoney((limitBySite.get(b.siteId) ?? 0) + b.limitAmount));
        }
      }
    }
  } else {
    const seenKeys = new Set<string>();
    const allRows = [
      ...siteBudgets,
      ...Object.values(siteBudgetsByMonth).flat(),
    ];
    for (const b of allRows) {
      const key = `${b.siteId}:${b.periodMonth}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      if (b.limitAmount > 0) {
        limitBySite.set(b.siteId, roundMoney((limitBySite.get(b.siteId) ?? 0) + b.limitAmount));
      }
    }
  }

  // Расчёт Факта / Резерва по площадкам (игнорируются draft, waiting_invoice, rejected)
  const factBySite = new Map<string, number>();
  const reserveBySite = new Map<string, number>();
  const reqCountBySite = new Map<string, number>();

  let draftCount = 0;
  let waitingInvoiceCount = 0;
  let waitingInvoiceAmount = 0;
  let waitingApprovalCount = 0;
  let waitingApprovalAmount = 0;
  let inDeliveryCount = 0;
  let inDeliveryAmount = 0;
  let partialCount = 0;
  let partialAmount = 0;
  let completedCount = 0;
  let completedAmount = 0;
  let inWorkCount = 0;
  let inWorkAmount = 0;
  let overdueCount = 0;
  let nonRejectedCount = 0;

  const slaCache = new Map<string, ReturnType<typeof getSlaInfo>>();
  const stageMap = new Map<RequestStatus, { count: number; amount: number }>();
  for (const st of PULSE_STAGE_ORDER) {
    stageMap.set(st, { count: 0, amount: 0 });
  }

  const workshopAgg = new Map<string, { amount: number; count: number }>();
  const planVsFact: PlanVsFactItem[] = [];

  for (const req of periodRequests) {
    const amount = getRequestBudgetAmount(req);
    const sla = getSlaInfo(
      req.status,
      req.statusUpdatedAt,
      now,
      req.expectedDeliveryDate,
      prefs
    );
    slaCache.set(req.id, sla);

    if (req.status !== 'rejected') {
      nonRejectedCount += 1;
      if (sla.level === 'danger') {
        overdueCount += 1;
      }
    }

    if (req.status !== 'completed' && req.status !== 'rejected') {
      inWorkCount += 1;
      inWorkAmount = roundMoney(inWorkAmount + amount);
    }

    if (req.status === 'draft') draftCount += 1;
    if (req.status === 'waiting_invoice') {
      waitingInvoiceCount += 1;
      waitingInvoiceAmount = roundMoney(waitingInvoiceAmount + amount);
    }
    if (req.status === 'waiting_approval') {
      waitingApprovalCount += 1;
      waitingApprovalAmount = roundMoney(waitingApprovalAmount + amount);
    }
    if (req.status === 'in_delivery') {
      inDeliveryCount += 1;
      inDeliveryAmount = roundMoney(inDeliveryAmount + amount);
    }
    if (req.status === 'partial') {
      partialCount += 1;
      partialAmount = roundMoney(partialAmount + amount);
    }
    if (req.status === 'completed') {
      completedCount += 1;
      completedAmount = roundMoney(completedAmount + amount);
    }

    const stageBucket = stageMap.get(req.status);
    if (stageBucket) {
      stageBucket.count += 1;
      stageBucket.amount = roundMoney(stageBucket.amount + amount);
    }

    // Бюджет по площадкам: fact / reserve (игнорируем draft, waiting_invoice, rejected)
    if (req.siteId) {
      if (FACT_BUDGET_STATUSES.has(req.status)) {
        factBySite.set(req.siteId, roundMoney((factBySite.get(req.siteId) ?? 0) + amount));
        reqCountBySite.set(req.siteId, (reqCountBySite.get(req.siteId) ?? 0) + 1);
      } else if (RESERVE_BUDGET_STATUSES.has(req.status)) {
        reserveBySite.set(req.siteId, roundMoney((reserveBySite.get(req.siteId) ?? 0) + amount));
        reqCountBySite.set(req.siteId, (reqCountBySite.get(req.siteId) ?? 0) + 1);
      }
    }

    // Затраты по цехам (все не отклонённые и не черновики)
    if (req.workshopId && req.status !== 'draft' && req.status !== 'rejected') {
      const prev = workshopAgg.get(req.workshopId) ?? { amount: 0, count: 0 };
      prev.amount = roundMoney(prev.amount + amount);
      prev.count += 1;
      workshopAgg.set(req.workshopId, prev);
    }

    // Отклонение План (Excel totalAmount) vs Факт (invoiceAmount)
    if (
      typeof req.totalAmount === 'number' &&
      req.totalAmount > 0 &&
      typeof req.invoiceAmount === 'number' &&
      req.invoiceAmount > 0 &&
      req.status !== 'rejected'
    ) {
      const diffAmount = roundMoney(req.invoiceAmount - req.totalAmount);
      const diffPercent = Math.round((diffAmount / req.totalAmount) * 100);
      planVsFact.push({
        requestId: req.id,
        requestCode: formatShortRequestCode(req.id),
        title: req.title,
        planAmount: roundMoney(req.totalAmount),
        factAmount: roundMoney(req.invoiceAmount),
        diffAmount,
        diffPercent,
      });
    }
  }

  const overrunSiteIds = new Set<string>();
  const siteMetrics: SiteBudgetCardMetric[] = activeSites.map((site) => {
    const fact = factBySite.get(site.id) ?? 0;
    const reserve = reserveBySite.get(site.id) ?? 0;
    const totalCommitted = roundMoney(fact + reserve);
    const limit = limitBySite.get(site.id) ?? 0;
    const remaining = limit > 0 ? roundMoney(Math.max(0, limit - totalCommitted)) : 0;
    const overrun = limit > 0 && totalCommitted > limit ? roundMoney(totalCommitted - limit) : 0;
    const percentUsed = limit > 0 ? Math.round((totalCommitted / limit) * 100) : 0;
    if (overrun > 0) {
      overrunSiteIds.add(site.id);
    }
    return {
      siteId: site.id,
      siteName: site.name,
      siteCode: site.code,
      fact,
      reserve,
      totalCommitted,
      limit,
      remaining,
      percentUsed,
      overrun,
      requestsCount: reqCountBySite.get(site.id) ?? 0,
    };
  });

  const totalLimit = roundMoney(siteMetrics.reduce((acc, s) => acc + s.limit, 0));
  const totalFact = roundMoney(
    siteMetrics.length > 0
      ? siteMetrics.reduce((acc, s) => acc + s.fact, 0)
      : roundMoney(inDeliveryAmount + partialAmount + completedAmount)
  );
  const totalReserve = roundMoney(
    siteMetrics.length > 0
      ? siteMetrics.reduce((acc, s) => acc + s.reserve, 0)
      : waitingApprovalAmount
  );
  const totalCommitted = roundMoney(totalFact + totalReserve);
  const totalRemaining = totalLimit > 0 ? roundMoney(Math.max(0, totalLimit - totalCommitted)) : 0;
  const totalPercentUsed = totalLimit > 0 ? Math.round((totalCommitted / totalLimit) * 100) : 0;
  const totalOverrunCount = siteMetrics.filter((s) => s.overrun > 0).length;

  const onTimePercent =
    nonRejectedCount > 0
      ? Math.max(0, Math.round(((nonRejectedCount - overdueCount) / nonRejectedCount) * 100))
      : 100;

  const stagePulse: StagePulseItem[] = PULSE_STAGE_ORDER.map((st) => {
    const meta = getStatusMeta(st, prefs, isInOrganization);
    const bucket = stageMap.get(st) ?? { count: 0, amount: 0 };
    return {
      status: st,
      label: meta.label,
      shortLabel: meta.shortLabel,
      count: bucket.count,
      amount: bucket.amount,
    };
  });

  const sortedPlanVsFact = [...planVsFact]
    .sort((a, b) => Math.max(b.planAmount, b.factAmount) - Math.max(a.planAmount, a.factAmount))
    .slice(0, 6);

  const workshopSpends: WorkshopSpendItem[] = Array.from(workshopAgg.entries())
    .map(([workshopId, agg]) => {
      const ws = workshopMap.get(workshopId);
      const site = ws ? siteMap.get(ws.siteId) : undefined;
      return {
        workshopId,
        workshopName: ws?.name || 'Цех',
        siteName: site?.name || '',
        amount: agg.amount,
        count: agg.count,
      };
    })
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 6);

  const catCounts = new Map<string, number>();
  for (const item of Array.isArray(catalogItems) ? catalogItems : []) {
    const cat = (item.category || 'Без категории').trim() || 'Без категории';
    catCounts.set(cat, (catCounts.get(cat) ?? 0) + 1);
  }
  const categoryBreakdown: CategorySpendItem[] = Array.from(catCounts.entries())
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);

  // Очередь согласования для руководителя
  const toAttentionTask = (
    req: ProcurementRequest,
    reasonLabel: string,
    reasonTone: 'danger' | 'warning' | 'info',
    actionLabel: string
  ): AttentionTask => {
    const site = req.siteId ? siteMap.get(req.siteId) : undefined;
    const ws = req.workshopId ? workshopMap.get(req.workshopId) : undefined;
    const sla = slaCache.get(req.id);
    return {
      id: `${req.id}-${actionLabel}`,
      requestId: req.id,
      requestCode: formatShortRequestCode(req.id),
      title: req.title,
      siteName: site?.name || '',
      workshopName: ws?.name || '',
      amount: getRequestBudgetAmount(req),
      reasonLabel,
      reasonTone,
      actionLabel,
      daysInStatus: sla?.days ?? 0,
      isOverrun: Boolean(req.siteId && overrunSiteIds.has(req.siteId)),
    };
  };

  const urgencyRank = (u?: ProcurementRequest['urgency']) =>
    u === 'emergency' ? 3 : u === 'urgent' ? 2 : 1;

  const approvalCandidates = periodRequests
    .filter((r) => r.status === 'waiting_approval')
    .sort((a, b) => {
      const aOver = a.siteId && overrunSiteIds.has(a.siteId) ? 1 : 0;
      const bOver = b.siteId && overrunSiteIds.has(b.siteId) ? 1 : 0;
      if (aOver !== bOver) return bOver - aOver;
      const uDiff = urgencyRank(b.urgency) - urgencyRank(a.urgency);
      if (uDiff !== 0) return uDiff;
      return getRequestBudgetAmount(b) - getRequestBudgetAmount(a);
    });

  const approvalQueue: AttentionTask[] = approvalCandidates.slice(0, 5).map((req) => {
    const isOver = Boolean(req.siteId && overrunSiteIds.has(req.siteId));
    const isUrgent = req.urgency === 'emergency' || req.urgency === 'urgent';
    const sla = slaCache.get(req.id);
    const reasonLabel = isOver
      ? 'Превышение бюджета'
      : sla?.level === 'danger'
        ? `Срок: ${sla.days} дн.`
        : isUrgent
          ? 'Срочная заявка'
          : 'Ждёт согласования';
    return toAttentionTask(
      req,
      reasonLabel,
      isOver || sla?.level === 'danger' ? 'danger' : isUrgent ? 'warning' : 'info',
      'Согласовать'
    );
  });

  // Очередь «Требует внимания прямо сейчас» по выбранному фокусу роли
  let attentionTasks: AttentionTask[] = [];
  if (roleFocus === 'director') {
    attentionTasks = approvalQueue;
  } else if (roleFocus === 'initiator') {
    const partialTasks = periodRequests
      .filter((r) => r.status === 'partial')
      .map((r) => toAttentionTask(r, 'Частичный приход', 'info', 'Принять остаток'));
    const overdueTasks = periodRequests
      .filter(
        (r) =>
          r.status !== 'partial' &&
          r.status !== 'completed' &&
          r.status !== 'rejected' &&
          slaCache.get(r.id)?.level === 'danger'
      )
      .map((r) =>
        toAttentionTask(
          r,
          `Превышен срок этапа (${slaCache.get(r.id)?.days ?? 0} дн.)`,
          'danger',
          'Открыть'
        )
      );
    attentionTasks = [...partialTasks, ...overdueTasks].slice(0, 5);
  } else if (roleFocus === 'buyer') {
    const invoiceTasks = periodRequests
      .filter((r) => r.status === 'waiting_invoice')
      .sort((a, b) => (slaCache.get(b.id)?.days ?? 0) - (slaCache.get(a.id)?.days ?? 0))
      .map((r) => {
        const sla = slaCache.get(r.id);
        const isDanger = sla?.level === 'danger';
        return toAttentionTask(
          r,
          isDanger ? `Задержка счёта (${sla.days} дн.)` : 'Ждёт счёт',
          isDanger ? 'danger' : 'warning',
          'Прикрепить счёт'
        );
      });
    const deliveryOverdue = periodRequests
      .filter(
        (r) =>
          (r.status === 'in_delivery' || r.status === 'partial') &&
          slaCache.get(r.id)?.level === 'danger'
      )
      .map((r) =>
        toAttentionTask(
          r,
          `Просрочена доставка (${slaCache.get(r.id)?.days ?? 0} дн.)`,
          'danger',
          'Проверить'
        )
      );
    attentionTasks = [...deliveryOverdue, ...invoiceTasks].slice(0, 5);
  } else {
    // admin: объединённый приоритетный список (перерасход / просрочка / согласование / счёт / приёмка)
    const combined: { score: number; task: AttentionTask }[] = [];
    for (const r of periodRequests) {
      if (r.status === 'completed' || r.status === 'rejected' || r.status === 'draft') continue;
      const sla = slaCache.get(r.id);
      const isOver = Boolean(r.siteId && overrunSiteIds.has(r.siteId));
      const isDanger = sla?.level === 'danger';
      if (r.status === 'waiting_approval') {
        combined.push({
          score: (isOver ? 100 : 60) + (isDanger ? 20 : 0) + urgencyRank(r.urgency) * 5,
          task: toAttentionTask(
            r,
            isOver ? 'Перерасход бюджета' : 'На согласовании',
            isOver || isDanger ? 'danger' : 'warning',
            'Согласовать'
          ),
        });
      } else if (isDanger) {
        combined.push({
          score: 80 + (sla?.days ?? 0),
          task: toAttentionTask(
            r,
            `Превышен срок (${sla?.days ?? 0} дн.)`,
            'danger',
            r.status === 'waiting_invoice' ? 'Прикрепить счёт' : 'Открыть'
          ),
        });
      } else if (r.status === 'partial') {
        combined.push({
          score: 50,
          task: toAttentionTask(r, 'Частичный приход', 'info', 'Принять остаток'),
        });
      } else if (r.status === 'waiting_invoice') {
        combined.push({
          score: 40 + (sla?.days ?? 0),
          task: toAttentionTask(r, 'Ждёт счёт', 'warning', 'Открыть'),
        });
      }
    }
    attentionTasks = combined
      .sort((a, b) => b.score - a.score)
      .slice(0, 5)
      .map((entry) => entry.task);
  }

  // Последние обсуждения и события (сообщения чата / уведомления / история статусов)
  const reqMap = new Map<string, ProcurementRequest>();
  for (const r of safeRequests) reqMap.set(r.id, r);

  const recentActivity: RecentActivityItem[] = [];
  const usedKeys = new Set<string>();

  for (const msg of (Array.isArray(messages) ? messages : []).slice(-8).reverse()) {
    const req = reqMap.get(msg.requestId);
    const key = `msg:${msg.id}`;
    if (usedKeys.has(key)) continue;
    usedKeys.add(key);
    recentActivity.push({
      id: msg.id,
      requestId: msg.requestId,
      requestCode: formatShortRequestCode(msg.requestId),
      title: req?.title || 'Заявка',
      actor: msg.authorName || 'Коллега',
      text: msg.body,
      createdAt: msg.createdAt,
      isUnread: true,
    });
    if (recentActivity.length >= 4) break;
  }

  if (recentActivity.length < 4) {
    for (const notif of (Array.isArray(notifications) ? notifications : []).filter((n) => !n.archivedAt)) {
      const req = notif.requestId ? reqMap.get(notif.requestId) : undefined;
      const key = `notif:${notif.id}`;
      if (usedKeys.has(key)) continue;
      usedKeys.add(key);
      recentActivity.push({
        id: notif.id,
        requestId: notif.requestId,
        requestCode: formatShortRequestCode(notif.requestId),
        title: req?.title || notif.title,
        actor: notif.actorEmail || 'Система',
        text: notif.body || notif.title,
        createdAt: notif.createdAt,
        isUnread: !notif.readAt,
      });
      if (recentActivity.length >= 4) break;
    }
  }

  if (recentActivity.length < 4) {
    const historyEvents: RecentActivityItem[] = [];
    for (const req of periodRequests) {
      const lastEntry = req.statusHistory?.[req.statusHistory.length - 1];
      if (!lastEntry) continue;
      const meta = getStatusMeta(lastEntry.status, prefs, isInOrganization);
      historyEvents.push({
        id: `hist-${req.id}-${lastEntry.changedAt}`,
        requestId: req.id,
        requestCode: formatShortRequestCode(req.id),
        title: req.title,
        actor: req.createdByName || 'Команда',
        text: `Статус: ${meta.label}`,
        createdAt: lastEntry.changedAt,
        isUnread: false,
      });
    }
    historyEvents.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    for (const ev of historyEvents) {
      if (recentActivity.length >= 4) break;
      recentActivity.push(ev);
    }
  }

  const recentInWorkRequests: RecentInWorkItem[] = periodRequests
    .filter((r) => r.status !== 'completed' && r.status !== 'rejected')
    .sort((a, b) => Date.parse(b.statusUpdatedAt || b.createdAt) - Date.parse(a.statusUpdatedAt || a.createdAt))
    .slice(0, 4)
    .map((r) => ({
      id: r.id,
      code: formatShortRequestCode(r.id),
      title: r.title,
      amount: getRequestBudgetAmount(r),
      status: r.status,
      statusLabel: getStatusMeta(r.status, prefs, isInOrganization).shortLabel,
      days: slaCache.get(r.id)?.days ?? 0,
    }));

  const buyerInvoiceQueue: BuyerInvoiceQueueItem[] = periodRequests
    .filter((r) => r.status === 'waiting_invoice')
    .sort((a, b) => (slaCache.get(b.id)?.days ?? 0) - (slaCache.get(a.id)?.days ?? 0))
    .slice(0, 5)
    .map((r) => {
      const sla = slaCache.get(r.id);
      const site = r.siteId ? siteMap.get(r.siteId) : undefined;
      return {
        id: r.id,
        code: formatShortRequestCode(r.id),
        title: r.title,
        itemsCount: r.items?.length ?? 0,
        days: sla?.days ?? 0,
        isOverdue: sla?.level === 'danger',
        siteName: site?.name || '',
      };
    });

  const deliveryControlRequests: DeliveryControlItem[] = periodRequests
    .filter((r) => r.status === 'in_delivery' || r.status === 'partial')
    .sort((a, b) => {
      const aOver = slaCache.get(a.id)?.level === 'danger' ? 1 : 0;
      const bOver = slaCache.get(b.id)?.level === 'danger' ? 1 : 0;
      if (aOver !== bOver) return bOver - aOver;
      return (slaCache.get(b.id)?.days ?? 0) - (slaCache.get(a.id)?.days ?? 0);
    })
    .slice(0, 5)
    .map((r) => {
      const sla = slaCache.get(r.id);
      const site = r.siteId ? siteMap.get(r.siteId) : undefined;
      return {
        id: r.id,
        code: formatShortRequestCode(r.id),
        title: r.title,
        status: r.status,
        expectedDeliveryDate: r.expectedDeliveryDate,
        days: sla?.days ?? 0,
        isOverdue: sla?.level === 'danger',
        siteName: site?.name || '',
      };
    });

  return {
    period,
    periodMonths,
    totalRequestsCount: periodRequests.length,
    inWorkCount,
    inWorkAmount,
    draftCount,
    waitingInvoiceCount,
    waitingInvoiceAmount,
    waitingApprovalCount,
    waitingApprovalAmount,
    inDeliveryCount,
    inDeliveryAmount,
    partialCount,
    partialAmount,
    completedCount,
    completedAmount,
    overdueCount,
    onTimePercent,
    totalLimit,
    totalFact,
    totalReserve,
    totalCommitted,
    totalRemaining,
    totalPercentUsed,
    totalOverrunCount,
    siteMetrics,
    stagePulse,
    planVsFact: sortedPlanVsFact,
    workshopSpends,
    categoryBreakdown,
    approvalQueue,
    attentionTasks,
    recentActivity,
    recentInWorkRequests,
    buyerInvoiceQueue,
    deliveryControlRequests,
  };
}
