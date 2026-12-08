import { beforeEach, describe, expect, it } from 'vitest';
import type { Organization, OrganizationMember, ProcurementRequest } from '../types/procurement';
import {
  buildBudgetMonthRange,
  calculateSiteBudgetSummary,
  canUserManageBudgets,
  canUserViewBudgets,
  formatBudgetMonthLabel,
  getRequestBudgetAmount,
  isBudgetReminderSnoozed,
  resolveRequestBudgetMonth,
  shiftBudgetMonth,
  snoozeBudgetReminder,
} from '../utils/budget';

function makeReq(overrides: Partial<ProcurementRequest> = {}): ProcurementRequest {
  return {
    id: 'REQ-1',
    title: 'Закупка',
    status: 'waiting_approval',
    statusUpdatedAt: '2026-12-08T10:00:00Z',
    createdAt: '2026-12-01T10:00:00Z',
    totalAmount: 10000,
    notes: '',
    statusHistory: [],
    items: [],
    siteId: 'site-1',
    ...overrides,
  };
}

function installMemoryLocalStorage() {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, val: string) => store.set(key, val),
      removeItem: (key: string) => store.delete(key),
    },
    configurable: true,
  });
}

describe('Site budget controller calculations and permissions', () => {
  beforeEach(() => {
    installMemoryLocalStorage();
  });

  it('prefers invoiceAmount over totalAmount and resolves budgetMonth with fallback', () => {
    expect(getRequestBudgetAmount(makeReq({ totalAmount: 15000, invoiceAmount: 18500 }))).toBe(
      18500
    );
    expect(getRequestBudgetAmount(makeReq({ totalAmount: 15000, invoiceAmount: undefined }))).toBe(
      15000
    );
    expect(
      resolveRequestBudgetMonth(makeReq({ budgetMonth: '2027-01', statusUpdatedAt: '2026-12-08T00:00:00Z' }))
    ).toBe('2027-01');
    expect(
      resolveRequestBudgetMonth(makeReq({ budgetMonth: null, statusUpdatedAt: '2026-12-08T00:00:00Z' }))
    ).toBe('2026-12');
  });

  it('splits fact vs reserve, ignores draft/waiting_invoice/rejected and computes overrun', () => {
    const requests: ProcurementRequest[] = [
      makeReq({ id: '1', status: 'completed', totalAmount: 200000, invoiceAmount: 220000 }),
      makeReq({ id: '2', status: 'in_delivery', totalAmount: 150000 }),
      makeReq({ id: '3', status: 'partial', totalAmount: 50000 }),
      makeReq({ id: '4', status: 'waiting_approval', totalAmount: 120000 }),
      makeReq({ id: '5', status: 'draft', totalAmount: 999999 }),
      makeReq({ id: '6', status: 'waiting_invoice', totalAmount: 999999 }),
      makeReq({ id: '7', status: 'rejected', totalAmount: 999999 }),
      makeReq({ id: '8', status: 'completed', siteId: 'other-site', totalAmount: 999999 }),
      makeReq({ id: '9', status: 'waiting_approval', budgetMonth: '2027-01', totalAmount: 300000 }),
    ];

    const dec = calculateSiteBudgetSummary({
      siteId: 'site-1',
      periodMonth: '2026-12',
      limitAmount: 500000,
      requests,
    });

    expect(dec.factAmount).toBe(420000); // 220k + 150k + 50k
    expect(dec.reserveAmount).toBe(120000);
    expect(dec.totalCommitted).toBe(540000);
    expect(dec.remainingAmount).toBe(-40000);
    expect(dec.overrunAmount).toBe(40000);
    expect(dec.status).toBe('over');

    // После переноса заявки #4 на январь
    const jan = calculateSiteBudgetSummary({
      siteId: 'site-1',
      periodMonth: '2027-01',
      limitAmount: 500000,
      requests,
    });
    expect(jan.factAmount).toBe(0);
    expect(jan.reserveAmount).toBe(300000);
    expect(jan.remainingAmount).toBe(200000);
    expect(jan.status).toBe('ok');

    const warn = calculateSiteBudgetSummary({
      siteId: 'site-1',
      periodMonth: '2027-01',
      limitAmount: 350000,
      requests,
    });
    expect(warn.status).toBe('warn');

    const unset = calculateSiteBudgetSummary({
      siteId: 'site-1',
      periodMonth: '2027-01',
      limitAmount: 0,
      requests,
    });
    expect(unset.hasLimit).toBe(false);
    expect(unset.status).toBe('unset');
    expect(unset.overrunAmount).toBe(0);
  });

  it('shifts months across year boundaries and builds multi-month ranges', () => {
    expect(shiftBudgetMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftBudgetMonth('2026-01', -1)).toBe('2025-12');
    expect(buildBudgetMonthRange('2026-11', 3)).toEqual(['2026-11', '2026-12', '2027-01']);
    expect(formatBudgetMonthLabel('2026-12')).toBe('Декабрь 2026');
  });

  it('enforces budget view/manage permissions and reminder snooze', () => {
    const org: Organization = {
      id: 'org-1',
      name: 'Агрофирма Липецк',
      createdAt: '2026-01-01T00:00:00Z',
      createdBy: 'owner-1',
      settings: { budgetViewerRoles: ['initiator'] },
    };

    const director: OrganizationMember = {
      orgId: 'org-1',
      userId: 'u-dir',
      role: 'director',
      fullName: 'Сергей Александрович',
      position: 'Руководитель',
      isActive: true,
      joinedAt: '2026-01-01T00:00:00Z',
    };
    const initiator: OrganizationMember = { ...director, userId: 'u-init', role: 'initiator' };
    const buyer: OrganizationMember = { ...director, userId: 'u-buy', role: 'buyer' };

    expect(canUserManageBudgets(org, director, 'u-dir')).toBe(true);
    expect(canUserManageBudgets(org, initiator, 'u-init')).toBe(false);
    expect(canUserViewBudgets(org, initiator, 'u-init')).toBe(true);
    expect(canUserViewBudgets(org, buyer, 'u-buy')).toBe(false);

    expect(isBudgetReminderSnoozed('org-1', 'u-dir')).toBe(false);
    snoozeBudgetReminder('org-1', 'u-dir', 3);
    expect(isBudgetReminderSnoozed('org-1', 'u-dir')).toBe(true);
  });
});
