import { beforeEach, describe, expect, it } from 'vitest';
import { CATALOG_STORAGE_KEY, LocalCatalogAdapter } from '../services/catalogService';
import type { OrganizationMember, ProcurementRequest } from '../types/procurement';
import { buildApprovalNotificationEmail } from '../utils/templates';

describe('Этап 2: письмо при согласовании руководителем и редактирование каталога', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    (globalThis as unknown as { localStorage: Storage }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => {
        store.clear();
      },
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      get length() {
        return store.size;
      },
    };
  });

  it('buildApprovalNotificationEmail собирает email снабженца и автора + счёт + площадку', () => {
    const request: ProcurementRequest = {
      id: 'ЗН-701',
      ownerId: 'user-init',
      orgId: 'org-1',
      siteId: 'site-1',
      assignedBuyerId: 'user-buyer',
      title: 'Насосы и датчики давления',
      createdAt: '2026-12-01T10:00:00Z',
      status: 'waiting_approval',
      statusUpdatedAt: '2026-12-02T10:00:00Z',
      statusHistory: [],
      items: [],
      notes: '',
      totalAmount: 55000,
      invoiceNumber: '142',
      invoiceAmount: 52400,
      invoices: [
        {
          id: 'inv-1',
          number: '142',
          supplier: 'ООО ПромСнаб',
          amount: 52400,
          paymentStatus: 'unpaid',
          createdAt: '2026-12-02T10:00:00Z',
        },
      ],
    };

    const orgMembers: OrganizationMember[] = [
      {
        userId: 'user-dir',
        orgId: 'org-1',
        role: 'director',
        fullName: 'Петров И.С.',
        position: 'Директор',
        email: 'director@company.ru',
        isActive: true,
        joinedAt: '2026-11-01T00:00:00Z',
      },
      {
        userId: 'user-buyer',
        orgId: 'org-1',
        role: 'buyer',
        fullName: 'Сидоров Антон',
        position: 'Снабженец',
        email: 'Buyer@Company.RU',
        isActive: true,
        joinedAt: '2026-11-01T00:00:00Z',
      },
      {
        userId: 'user-init',
        orgId: 'org-1',
        role: 'initiator',
        fullName: 'Иванова Мария',
        position: 'Инженер',
        email: 'ivanova@company.ru',
        isActive: true,
        joinedAt: '2026-11-01T00:00:00Z',
      },
    ];

    const payload = buildApprovalNotificationEmail({
      request,
      siteName: 'Гнилуша',
      orgMembers,
      currentUserId: 'user-dir',
      decisionComment: 'Оплатить в приоритете',
      signature: 'С уважением, Петров И.С.',
    });

    expect(payload.toEmails).toEqual(['buyer@company.ru', 'ivanova@company.ru']);
    expect(payload.subject).toContain('Согласовано в работу: Насосы и датчики давления');
    expect(payload.subject).toContain('[ЗН-701]');
    expect(payload.body).toContain('ЗН-701');
    expect(payload.body).toContain('Гнилуша');
    expect(payload.body).toContain('Оплатить в приоритете');
    expect(payload.body).toContain('С уважением, Петров И.С.');
  });

  it('LocalCatalogAdapter.update пересчитывает dedupeKey и объединяет дубли при совпадении артикула', async () => {
    const adapter = new LocalCatalogAdapter();
    globalThis.localStorage.setItem(
      CATALOG_STORAGE_KEY,
      JSON.stringify([
        {
          id: 'cat-1',
          dedupeKey: 'art:abc-100',
          category: 'Насосы и приводы',
          name: 'Насос Grundfos',
          specs: '',
          model: '',
          manufacturer: '',
          unit: 'шт',
          article: 'ABC-100',
          link: '',
          lastPrice: 12000,
          priority: 'Обычный',
          usageCount: 3,
          totalQuantityOrdered: 3,
          lastOrderedAt: '2026-12-01T00:00:00Z',
          favorite: true,
        },
        {
          id: 'cat-2',
          dedupeKey: 'name:насос новый',
          category: 'Прочее',
          name: 'Насос новый',
          specs: '',
          model: '',
          manufacturer: '',
          unit: 'шт',
          article: '',
          link: 'https://shop.example/pump',
          lastPrice: 12500,
          priority: 'Высокий',
          usageCount: 1,
          totalQuantityOrdered: 2,
          lastOrderedAt: '2026-12-05T00:00:00Z',
          favorite: false,
        },
      ])
    );

    const updated = await adapter.update({
      id: 'cat-2',
      dedupeKey: 'name:насос новый',
      category: 'Насосы и приводы',
      name: 'Насос Grundfos обновлённый',
      specs: '220В',
      model: 'UPS',
      manufacturer: 'Grundfos',
      unit: 'шт',
      article: 'ABC-100',
      link: 'https://shop.example/pump',
      lastPrice: 12500,
      priority: 'Высокий',
      usageCount: 1,
      totalQuantityOrdered: 2,
      lastOrderedAt: '2026-12-05T00:00:00Z',
      favorite: false,
    });

    expect(updated.dedupeKey).toBe('art:abc-100');
    expect(updated.usageCount).toBe(4);
    expect(updated.totalQuantityOrdered).toBe(5);
    expect(updated.favorite).toBe(true);

    const all = await adapter.getAll();
    expect(all).toHaveLength(1);
    expect(all[0].id).toBe('cat-2');
    expect(all[0].link).toBe('https://shop.example/pump');
  });
});
