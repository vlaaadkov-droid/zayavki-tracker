import { beforeEach, describe, expect, it } from 'vitest';
import {
  applyItemReceivedQuantity,
  applyItemReceiptToggle,
  exportRequestsJson,
  LocalStorageAdapter,
  normalizeRequest,
  parseRequestsJson,
  summarizeRequestInvoices,
} from '../services/storageService';
import {
  clearAllOfflineCaches,
  readOfflineCatalogCache,
  readOfflineRequestsCache,
  saveOfflineCatalogCache,
  saveOfflineRequestsCache,
} from '../services/offlineCache';
import type { CatalogItem, ProcurementRequest } from '../types/procurement';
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
      get length() {
        return store.size;
      },
      key: (idx: number) => Array.from(store.keys())[idx] ?? null,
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

  it('поддерживает частичный приход по количеству, мульти-счета и updateMeta без затирания позиций', async () => {
    const adapter = new LocalStorageAdapter();
    const created = await adapter.create({
      title: 'Кабель в цех',
      status: 'in_delivery',
      notes: 'Исходная заметка',
      items: [
        {
          id: 'k1',
          section: 'Кабели',
          name: 'ВВГнг 3x2.5',
          specs: '',
          model: '',
          manufacturer: '',
          unit: 'м',
          quantity: 200,
          article: 'K-200',
          link: '',
          price: 100,
          sum: 20000,
          priority: 'Обычный',
          received: false,
        },
      ],
    });

    // Пришло 100 из 200 м -> статус partial, received = false
    const half = applyItemReceivedQuantity(created, 'k1', 100);
    expect(half.updatedRequest.items[0].receivedQuantity).toBe(100);
    expect(half.updatedRequest.items[0].received).toBe(false);
    expect(half.updatedRequest.status).toBe('partial');

    // Добрали до 200 из 200 м -> received = true
    const full = applyItemReceivedQuantity(half.updatedRequest, 'k1', 200);
    expect(full.updatedRequest.items[0].receivedQuantity).toBe(200);
    expect(full.updatedRequest.items[0].received).toBe(true);
    expect(full.allItemsReceived).toBe(true);

    // Обновление только метаданных сохраняет позиции
    await adapter.update(full.updatedRequest);
    const metaSaved = await adapter.updateMeta({
      ...full.updatedRequest,
      notes: 'Новая заметка',
      expectedDeliveryDate: '2026-12-10',
    });
    expect(metaSaved.notes).toBe('Новая заметка');
    expect(metaSaved.expectedDeliveryDate).toBe('2026-12-10');
    expect(metaSaved.items[0].receivedQuantity).toBe(200);

    // Агрегация нескольких счетов и поиск по поставщику/номеру счёта
    const withInvoices = normalizeRequest({
      ...metaSaved,
      invoices: [
        {
          id: 'inv-1',
          number: 'ЭТМ-101',
          supplier: 'ЭТМ',
          amount: 12000,
          paymentStatus: 'paid',
          createdAt: '2026-12-01T10:00:00Z',
        },
        {
          id: 'inv-2',
          number: 'РС-202',
          supplier: 'Русский Свет',
          amount: 8500,
          paymentStatus: 'unpaid',
          createdAt: '2026-12-01T11:00:00Z',
        },
      ],
    });
    const summary = summarizeRequestInvoices(withInvoices.invoices ?? []);
    expect(summary.invoiceNumber).toBe('ЭТМ-101, РС-202');
    expect(summary.invoiceAmount).toBe(20500);
    expect(searchRequests([withInvoices], 'РС-202')).toHaveLength(1);
    expect(searchRequests([withInvoices], 'Русский Свет')).toHaveLength(1);

    // Офлайн-кэш
    saveOfflineRequestsCache('u-1', [withInvoices]);
    const catItem: CatalogItem = {
      id: 'cat-1',
      dedupeKey: 'k-200',
      category: 'Кабели',
      name: 'ВВГнг 3x2.5',
      specs: '',
      model: '',
      manufacturer: '',
      unit: 'м',
      article: 'K-200',
      link: '',
      lastPrice: 100,
      priority: 'Обычный',
      usageCount: 1,
      totalQuantityOrdered: 200,
      lastOrderedAt: '2026-12-01T00:00:00Z',
      favorite: false,
    };
    saveOfflineCatalogCache('u-1', [catItem]);
    expect(readOfflineRequestsCache('u-1')?.data).toHaveLength(1);
    expect(readOfflineCatalogCache('u-1')?.data).toHaveLength(1);
    clearAllOfflineCaches();
    expect(readOfflineRequestsCache('u-1')).toBeNull();
    expect(readOfflineCatalogCache('u-1')).toBeNull();
  });
});
