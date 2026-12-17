import { describe, expect, it } from 'vitest';
import type { ProcurementRequest, RequestItem } from '../types/procurement';
import { getRequestBudgetAmount } from '../utils/budget';
import {
  applyInvoicePriceToItem,
  getItemPriceComparison,
  getRequestPriceComparison,
} from '../utils/priceComparison';

function makeItem(overrides: Partial<RequestItem> = {}): RequestItem {
  return {
    id: 'item-1',
    section: '',
    name: 'Кабель ВВГнг',
    specs: '',
    model: '',
    manufacturer: '',
    unit: 'м',
    quantity: 10,
    article: '',
    link: '',
    price: 0,
    sum: 0,
    priority: 'Средний',
    received: false,
    ...overrides,
  };
}

describe('priceComparison', () => {
  it('подставляет цену из счёта в price и пересчитывает sum, если цена заявки равна 0', () => {
    const item = makeItem({ quantity: 5, price: 0, sum: 0 });
    const updated = applyInvoicePriceToItem(item, 250);

    expect(updated.price).toBe(250);
    expect(updated.invoicePrice).toBe(250);
    expect(updated.sum).toBe(1250);
  });

  it('не затирает исходную цену заявки (> 0), хранит invoicePrice отдельно', () => {
    const item = makeItem({ quantity: 4, price: 1000, sum: 4000 });
    const updated = applyInvoicePriceToItem(item, 1300);

    expect(updated.price).toBe(1000);
    expect(updated.sum).toBe(4000);
    expect(updated.invoicePrice).toBe(1300);

    const cmp = getItemPriceComparison(updated);
    expect(cmp.hasBothPrices).toBe(true);
    expect(cmp.requestSum).toBe(4000);
    expect(cmp.invoiceSum).toBe(5200);
    expect(cmp.diffAmount).toBe(1200);
    expect(cmp.diffPercent).toBe(30);
    expect(cmp.tone).toBe('more_expensive');
  });

  it('определяет экономию (cheaper), если счёт дешевле заявки', () => {
    const item = makeItem({ quantity: 2, price: 1000, invoicePrice: 800, sum: 2000 });
    const cmp = getItemPriceComparison(item);

    expect(cmp.diffAmount).toBe(-400);
    expect(cmp.diffPercent).toBe(-20);
    expect(cmp.tone).toBe('cheaper');
  });

  it('считает итоговое сравнение заявки и использует цену счёта в бюджете', () => {
    const req: ProcurementRequest = {
      id: 'REQ-2026-010',
      title: 'Тестовая заявка',
      status: 'waiting_approval',
      statusUpdatedAt: '2026-12-17T10:00:00.000Z',
      createdAt: '2026-12-17T10:00:00.000Z',
      totalAmount: 10000,
      notes: '',
      statusHistory: [{ status: 'waiting_approval', changedAt: '2026-12-17T10:00:00.000Z' }],
      items: [
        makeItem({ id: '1', quantity: 2, price: 5000, invoicePrice: 5600, sum: 10000 }),
      ],
    };

    const reqCmp = getRequestPriceComparison(req);
    expect(reqCmp.requestTotal).toBe(10000);
    expect(reqCmp.invoiceTotal).toBe(11200);
    expect(reqCmp.diffAmount).toBe(1200);
    expect(reqCmp.diffPercent).toBe(12);
    expect(reqCmp.tone).toBe('more_expensive');
    expect(getRequestBudgetAmount(req)).toBe(11200);
  });
});
