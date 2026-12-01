import { beforeEach, describe, expect, it } from 'vitest';
import {
  applyItemReceiptToggle,
  exportRequestsJson,
  LocalStorageAdapter,
  parseRequestsJson,
} from '../services/storageService';
import type { ProcurementRequest } from '../types/procurement';
import { formatInvoiceDelta, generateNextRequestId } from '../utils/formatters';
import { searchRequests } from '../utils/search';
import { buildAntonEmailText } from '../utils/templates';

function installMemoryLocalStorage() {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, val: string) => store.set(key, val),
      removeItem: (key: string) => store.delete(key),
      clear: () => store.clear(),
    },
    configurable: true,
  });
}

describe('storageService, formatters & search', () => {
  beforeEach(() => {
    installMemoryLocalStorage();
  });

  it('генерирует последовательные ID формата REQ-YYYY-001', () => {
    expect(generateNextRequestId([], 2026)).toBe('REQ-2026-001');
    expect(generateNextRequestId(['REQ-2026-001', 'REQ-2026-009', 'REQ-2025-099'], 2026)).toBe(
      'REQ-2026-010'
    );
  });

  it('сохраняет и обновляет заявки через LocalStorageAdapter и поддерживает JSON-бэкап', async () => {
    const adapter = new LocalStorageAdapter();
    const created = await adapter.create({
      title: 'Цех 1 — Кабель',
      status: 'waiting_invoice',
      notes: '',
      items: [
        {
          id: 'item-1',
          section: 'Электрика',
          name: 'Кабель ВВГнг',
          specs: '3x2.5',
          model: 'ВВГнг-LS',
          manufacturer: 'Конкорд',
          unit: 'м',
          quantity: 100,
          article: '4600001234567',
          link: 'https://www.vseinstrumenti.ru/',
          price: 120,
          sum: 12000,
          priority: 'Обычный',
          received: false,
        },
        {
          id: 'item-2',
          section: 'Электрика',
          name: 'Гофра ПНД',
          specs: '20 мм',
          model: 'ПНД-20',
          manufacturer: 'DKC',
          unit: 'м',
          quantity: 100,
          article: 'DKC-20',
          link: '',
          price: 30,
          sum: 3000,
          priority: 'Обычный',
          received: false,
        },
      ],
    });

    expect(created.id).toMatch(/^REQ-\d{4}-001$/);
    expect(created.totalAmount).toBe(15000);

    const { updatedRequest, allItemsReceived } = applyItemReceiptToggle(
      created,
      'item-1',
      true
    );
    expect(updatedRequest.status).toBe('partial');
    expect(allItemsReceived).toBe(false);

    const finalToggle = applyItemReceiptToggle(updatedRequest, 'item-2', true);
    expect(finalToggle.allItemsReceived).toBe(true);

    await adapter.update(finalToggle.updatedRequest);
    const loaded = await adapter.getAll();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].items.every((i) => i.received)).toBe(true);

    const backup = exportRequestsJson(loaded);
    const restored = parseRequestsJson(backup);
    expect(restored).toHaveLength(1);
    expect(restored[0].items[0].article).toBe('4600001234567');
  });

  it('считает дельту счёта, шаблон письма Антону и выполняет сквозной поиск по артикулам и архиву', () => {
    const overDelta = formatInvoiceDelta(10000, 14200);
    expect(overDelta?.tone).toBe('over');
    expect(overDelta?.formatted.replace(/\u00a0/g, ' ')).toBe('+4 200 ₽');

    const underDelta = formatInvoiceDelta(10000, 8500);
    expect(underDelta?.tone).toBe('under');
    expect(underDelta?.formatted.replace(/\u00a0/g, ' ')).toBe('-1 500 ₽');

    expect(buildAntonEmailText('Цех 3')).toBe(
      'Здравствуй, Антон, сформировал заявку Цех 3, возьми в работу. Файл во вложении.'
    );

    const reqs: ProcurementRequest[] = [
      {
        id: 'REQ-2026-005',
        title: 'Закрытый заказ',
        status: 'completed',
        statusUpdatedAt: '2026-11-20T10:00:00Z',
        createdAt: '2026-11-15T10:00:00Z',
        totalAmount: 5000,
        invoiceNumber: 'СЧ-991',
        notes: '',
        statusHistory: [],
        items: [
          {
            id: 'i1',
            section: '',
            name: 'Датчик давления',
            specs: '',
            model: 'ПД100',
            manufacturer: 'ОВЕН',
            unit: 'шт',
            quantity: 1,
            article: '777000888999',
            link: '',
            price: 5000,
            sum: 5000,
            priority: 'Обычный',
            received: true,
          },
        ],
      },
    ];

    expect(searchRequests(reqs, '777000888999')).toHaveLength(1);
    expect(searchRequests(reqs, 'пд100')).toHaveLength(1);
    expect(searchRequests(reqs, 'сч-991')).toHaveLength(1);
    expect(searchRequests(reqs, 'несуществующий')).toHaveLength(0);
  });
});
