import { describe, expect, it } from 'vitest';
import { getDaysInStatus, getSlaInfo, isRequestOverdue } from '../utils/sla';
import type { ProcurementRequest } from '../types/procurement';

const DAY_MS = 86_400_000;
const BASE_NOW = Date.parse('2026-11-30T12:00:00Z');

function isoDaysAgo(days: number, extraHours = 1): string {
  return new Date(BASE_NOW - days * DAY_MS - extraHours * 3_600_000).toISOString();
}

describe('SLA calculation', () => {
  it('считает полные дни от statusUpdatedAt', () => {
    expect(getDaysInStatus(isoDaysAgo(0, 23), BASE_NOW)).toBe(0);
    expect(getDaysInStatus(isoDaysAgo(3, 2), BASE_NOW)).toBe(3);
  });

  it('применяет пороги для waiting_invoice (Антон): >2 жёлтый, >4 красный', () => {
    expect(getSlaInfo('waiting_invoice', isoDaysAgo(2, 0), BASE_NOW).level).toBe('none');
    expect(getSlaInfo('waiting_invoice', isoDaysAgo(3, 0), BASE_NOW).level).toBe('warning');
    const danger = getSlaInfo('waiting_invoice', isoDaysAgo(5, 0), BASE_NOW);
    expect(danger.level).toBe('danger');
    expect(danger.hint).toBe('Пнуть Антона по счёту');
  });

  it('применяет пороги для waiting_approval (Руководитель): >1 жёлтый, >3 красный', () => {
    expect(getSlaInfo('waiting_approval', isoDaysAgo(1, 0), BASE_NOW).level).toBe('none');
    expect(getSlaInfo('waiting_approval', isoDaysAgo(2, 0), BASE_NOW).level).toBe('warning');
    const danger = getSlaInfo('waiting_approval', isoDaysAgo(4, 0), BASE_NOW);
    expect(danger.level).toBe('danger');
    expect(danger.hint).toBe('Пнуть руководителя');
  });

  it('применяет пороги для in_delivery (В пути): >7 жёлтый, >14 красный', () => {
    expect(getSlaInfo('in_delivery', isoDaysAgo(7, 0), BASE_NOW).level).toBe('none');
    expect(getSlaInfo('in_delivery', isoDaysAgo(8, 0), BASE_NOW).level).toBe('warning');
    const danger = getSlaInfo('in_delivery', isoDaysAgo(15, 0), BASE_NOW);
    expect(danger.level).toBe('danger');
    expect(danger.hint).toBe('Уточнить доставку');
  });

  it('не считает просрочкой завершённые или черновики', () => {
    const completed: ProcurementRequest = {
      id: 'REQ-2026-001',
      title: 'Тест',
      status: 'completed',
      statusUpdatedAt: isoDaysAgo(30),
      createdAt: isoDaysAgo(35),
      totalAmount: 1000,
      notes: '',
      statusHistory: [],
      items: [],
    };
    expect(isRequestOverdue(completed, BASE_NOW)).toBe(false);
  });
});
