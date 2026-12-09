import { describe, expect, it } from 'vitest';
import type {
  OrganizationSite,
  OrganizationWorkshop,
  ProcurementRequest,
  SiteBudget,
} from '../types/procurement';
import { buildHomeDashboardStats } from '../utils/homeDashboardStats';

const NOW = new Date('2026-12-10T12:00:00Z').getTime();

const SITES: OrganizationSite[] = [
  { id: 'site-1', orgId: 'org-1', name: 'Гнилуша', code: 'ГН', isArchived: false, sortOrder: 0, createdAt: '' },
  { id: 'site-2', orgId: 'org-1', name: 'Новое-Дубовое', code: 'НДБ', isArchived: false, sortOrder: 1, createdAt: '' },
];

const WORKSHOPS: OrganizationWorkshop[] = [
  { id: 'ws-1', orgId: 'org-1', siteId: 'site-1', name: 'Цех №1', sortOrder: 0, createdAt: '' },
  { id: 'ws-2', orgId: 'org-1', siteId: 'site-2', name: 'Цех №2', sortOrder: 1, createdAt: '' },
];

const BUDGETS: SiteBudget[] = [
  { id: 'b-1', orgId: 'org-1', siteId: 'site-1', periodMonth: '2026-12', limitAmount: 100_000 },
  { id: 'b-2', orgId: 'org-1', siteId: 'site-2', periodMonth: '2026-12', limitAmount: 50_000 },
];

function makeReq(overrides: Partial<ProcurementRequest>): ProcurementRequest {
  return {
    id: 'req-default',
    title: 'Тестовая заявка',
    status: 'waiting_approval',
    statusUpdatedAt: '2026-12-09T10:00:00Z',
    createdAt: '2026-12-08T10:00:00Z',
    totalAmount: 10_000,
    notes: '',
    statusHistory: [],
    items: [],
    budgetMonth: '2026-12',
    ...overrides,
  };
}

describe('homeDashboardStats', () => {
  it('calculates Fact/Reserve/Remaining/Overrun per site and prefers invoiceAmount over totalAmount', () => {
    const requests: ProcurementRequest[] = [
      // Fact (in_delivery): uses invoiceAmount (70_000) instead of totalAmount (60_000)
      makeReq({
        id: 'r1',
        siteId: 'site-1',
        workshopId: 'ws-1',
        status: 'in_delivery',
        totalAmount: 60_000,
        invoiceAmount: 70_000,
      }),
      // Reserve (waiting_approval)
      makeReq({
        id: 'r2',
        siteId: 'site-1',
        status: 'waiting_approval',
        totalAmount: 20_000,
        invoiceAmount: 25_000,
      }),
      // Ignored statuses
      makeReq({ id: 'r3', siteId: 'site-1', status: 'draft', totalAmount: 999_000 }),
      makeReq({ id: 'r4', siteId: 'site-1', status: 'waiting_invoice', totalAmount: 500_000 }),
      makeReq({ id: 'r5', siteId: 'site-1', status: 'rejected', totalAmount: 300_000 }),
      // Site 2 overrun: limit 50_000, committed 80_000 -> overrun 30_000
      makeReq({
        id: 'r6',
        siteId: 'site-2',
        workshopId: 'ws-2',
        status: 'completed',
        totalAmount: 75_000,
        invoiceAmount: 80_000,
      }),
    ];

    const stats = buildHomeDashboardStats({
      requests,
      sites: SITES,
      workshops: WORKSHOPS,
      siteBudgets: BUDGETS,
      period: 'current_month',
      now: NOW,
    });

    const site1 = stats.siteMetrics.find((s) => s.siteId === 'site-1')!;
    expect(site1.fact).toBe(70_000);
    expect(site1.reserve).toBe(25_000);
    expect(site1.totalCommitted).toBe(95_000);
    expect(site1.remaining).toBe(5_000);
    expect(site1.overrun).toBe(0);
    expect(site1.percentUsed).toBe(95);

    const site2 = stats.siteMetrics.find((s) => s.siteId === 'site-2')!;
    expect(site2.fact).toBe(80_000);
    expect(site2.overrun).toBe(30_000);
    expect(site2.percentUsed).toBe(160);

    expect(stats.totalOverrunCount).toBe(1);
    expect(stats.planVsFact).toHaveLength(3);
    expect(stats.workshopSpends[0].workshopId).toBe('ws-2');
    expect(stats.workshopSpends[0].amount).toBe(80_000);
  });

  it('filters requests by current_month, quarter, and all_time', () => {
    const requests: ProcurementRequest[] = [
      makeReq({ id: 'dec', budgetMonth: '2026-12', status: 'completed', totalAmount: 10_000 }),
      makeReq({ id: 'oct', budgetMonth: '2026-10', status: 'completed', totalAmount: 20_000 }),
      makeReq({ id: 'jan', budgetMonth: '2026-01', status: 'completed', totalAmount: 30_000 }),
    ];

    const cur = buildHomeDashboardStats({ requests, period: 'current_month', now: NOW });
    expect(cur.totalRequestsCount).toBe(1);
    expect(cur.completedAmount).toBe(10_000);

    const quarter = buildHomeDashboardStats({ requests, period: 'quarter', now: NOW });
    expect(quarter.totalRequestsCount).toBe(2);
    expect(quarter.completedAmount).toBe(30_000);

    const all = buildHomeDashboardStats({ requests, period: 'all_time', now: NOW });
    expect(all.totalRequestsCount).toBe(3);
    expect(all.completedAmount).toBe(60_000);
  });

  it('builds role-specific attention queues for director, initiator, and buyer', () => {
    const requests: ProcurementRequest[] = [
      makeReq({
        id: 'app-overrun',
        siteId: 'site-2',
        status: 'waiting_approval',
        invoiceAmount: 60_000,
      }),
      makeReq({
        id: 'app-normal',
        siteId: 'site-1',
        status: 'waiting_approval',
        invoiceAmount: 10_000,
      }),
      makeReq({
        id: 'partial-1',
        siteId: 'site-1',
        status: 'partial',
        totalAmount: 15_000,
      }),
      makeReq({
        id: 'inv-1',
        siteId: 'site-1',
        status: 'waiting_invoice',
        statusUpdatedAt: '2026-12-01T10:00:00Z',
        totalAmount: 12_000,
      }),
    ];

    const directorStats = buildHomeDashboardStats({
      requests,
      sites: SITES,
      siteBudgets: BUDGETS,
      roleFocus: 'director',
      now: NOW,
    });
    expect(directorStats.attentionTasks[0].requestId).toBe('app-overrun');
    expect(directorStats.attentionTasks[0].isOverrun).toBe(true);

    const initiatorStats = buildHomeDashboardStats({
      requests,
      sites: SITES,
      siteBudgets: BUDGETS,
      roleFocus: 'initiator',
      now: NOW,
    });
    expect(initiatorStats.attentionTasks.some((t) => t.requestId === 'partial-1')).toBe(true);

    const buyerStats = buildHomeDashboardStats({
      requests,
      sites: SITES,
      siteBudgets: BUDGETS,
      roleFocus: 'buyer',
      now: NOW,
    });
    expect(buyerStats.attentionTasks[0].requestId).toBe('inv-1');
    expect(buyerStats.buyerInvoiceQueue[0].id).toBe('inv-1');
    expect(buyerStats.deliveryControlRequests[0].id).toBe('partial-1');
    expect(buyerStats.recentInWorkRequests.length).toBeGreaterThan(0);
  });

  it('handles empty requests, empty sites, and missing budgets gracefully', () => {
    const stats = buildHomeDashboardStats({
      requests: [],
      sites: [],
      siteBudgets: [],
      now: NOW,
    });

    expect(stats.totalRequestsCount).toBe(0);
    expect(stats.totalFact).toBe(0);
    expect(stats.totalLimit).toBe(0);
    expect(stats.onTimePercent).toBe(100);
    expect(stats.siteMetrics).toEqual([]);
    expect(stats.attentionTasks).toEqual([]);
  });
});
