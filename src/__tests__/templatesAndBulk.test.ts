import { describe, expect, it } from 'vitest';
import { applyToggleAllItemsReceived } from '../services/storageService';
import type { ProcurementRequest } from '../types/procurement';
import {
  EMAIL_TEMPLATES,
  getDefaultRecipientForStatus,
  getDefaultTemplateIdForRequest,
} from '../utils/templates';

const BASE_REQUEST: ProcurementRequest = {
  id: 'REQ-2026-007',
  title: 'Цех №3 — Щит освещения',
  status: 'waiting_approval',
  statusUpdatedAt: new Date(Date.now() - 3 * 86_400_000 - 3_600_000).toISOString(),
  createdAt: new Date(Date.now() - 6 * 86_400_000).toISOString(),
  totalAmount: 42350,
  invoiceNumber: 'УТ-004812',
  invoiceAmount: 45900,
  notes: '',
  statusHistory: [],
  items: [
    {
      id: 'i1',
      section: '',
      name: 'Автомат 3P 25A',
      specs: '',
      model: '',
      manufacturer: '',
      unit: 'шт',
      quantity: 10,
      article: '',
      link: '',
      price: 1000,
      sum: 10000,
      priority: 'Обычный',
      received: true,
    },
    {
      id: 'i2',
      section: '',
      name: 'Клемма PT 4',
      specs: '',
      model: '',
      manufacturer: '',
      unit: 'шт',
      quantity: 20,
      article: '',
      link: '',
      price: 100,
      sum: 2000,
      priority: 'Обычный',
      received: false,
    },
  ],
};

describe('applyToggleAllItemsReceived & email templates', () => {
  it('отмечает и снимает все позиции заявки, сохраняя статус и statusUpdatedAt', () => {
    const partialReq: ProcurementRequest = { ...BASE_REQUEST, status: 'partial' };
    const checkedAll = applyToggleAllItemsReceived(partialReq, true);
    expect(checkedAll.items.every((i) => i.received)).toBe(true);
    expect(checkedAll.status).toBe('partial');
    expect(checkedAll.statusUpdatedAt).toBe(partialReq.statusUpdatedAt);

    const uncheckedAll = applyToggleAllItemsReceived(checkedAll, false);
    expect(uncheckedAll.items.every((i) => !i.received)).toBe(true);
    expect(uncheckedAll.status).toBe('partial');
    expect(uncheckedAll.statusUpdatedAt).toBe(partialReq.statusUpdatedAt);
  });

  it('подбирает адресата и шаблон по статусу заявки', () => {
    expect(getDefaultRecipientForStatus('waiting_approval')).toBe('director');
    expect(getDefaultRecipientForStatus('waiting_invoice')).toBe('anton');
    expect(getDefaultTemplateIdForRequest(BASE_REQUEST)).toBe('director_nudge');
  });

  it('формирует живые письма для Антона и Сергея Александровича Аничкина без undefined и 0 ₽', () => {
    const emptyInvoiceReq: ProcurementRequest = {
      ...BASE_REQUEST,
      status: 'waiting_invoice',
      invoiceNumber: undefined,
      invoiceAmount: undefined,
    };

    for (const tpl of EMAIL_TEMPLATES) {
      const subject = tpl.buildSubject(BASE_REQUEST);
      const bodyFull = tpl.buildBody(BASE_REQUEST);
      const bodyMissing = tpl.buildBody(emptyInvoiceReq);

      expect(subject.length).toBeGreaterThan(5);
      expect(bodyFull).not.toContain('undefined');
      expect(bodyMissing).not.toContain('undefined');
      expect(bodyMissing).not.toMatch(/(?:^|\s)0\s*₽/);
    }

    const directorTpl = EMAIL_TEMPLATES.find((t) => t.id === 'director_approval')!;
    const text = directorTpl.buildBody(BASE_REQUEST);
    expect(text).toContain('Сергей Александрович, добрый день!');
    expect(text).toContain('УТ-004812');
    expect(text.replace(/\u00a0/g, ' ')).toContain('45 900 ₽');
  });
});
