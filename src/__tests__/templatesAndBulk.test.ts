import { describe, expect, it } from 'vitest';
import { applyToggleAllItemsReceived } from '../services/storageService';
import type {
  OrganizationMember,
  OrganizationSupplier,
  ProcurementRequest,
} from '../types/procurement';
import {
  buildEmailBodyWithContacts,
  buildSmartNudgeText,
  EMAIL_TEMPLATES,
  formatRussianGreetingFromFullName,
  getDefaultRecipientForStatus,
  getDefaultTemplateIdForRequest,
  replaceLeadingSalutation,
  resolveGreetingForOrgRecipients,
} from '../utils/templates';
import { buildTelegramDigestMessage } from '../utils/telegramDigest';
import { DEFAULT_WORKSPACE_PREFERENCES } from '../utils/workspacePrefs';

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
      expect(subject).not.toContain(BASE_REQUEST.id);
      expect(bodyFull).not.toContain(BASE_REQUEST.id);
      expect(bodyFull).not.toContain('undefined');
      expect(bodyMissing).not.toContain('undefined');
      expect(bodyMissing).not.toMatch(/(?:^|\s)0\s*₽/);
    }

    expect(buildSmartNudgeText(BASE_REQUEST)).not.toContain(BASE_REQUEST.id);
    expect(buildSmartNudgeText({ ...BASE_REQUEST, status: 'waiting_invoice' })).not.toContain(
      BASE_REQUEST.id
    );
    expect(buildSmartNudgeText({ ...BASE_REQUEST, status: 'in_delivery' })).not.toContain(
      BASE_REQUEST.id
    );

    const directorTpl = EMAIL_TEMPLATES.find((t) => t.id === 'director_approval')!;
    const text = directorTpl.buildBody(BASE_REQUEST);
    expect(text).toContain('Сергей Александрович, добрый день!');
    expect(text).toContain('УТ-004812');
    expect(text.replace(/\u00a0/g, ' ')).toContain('45 900 ₽');

    const nudgeTpl = EMAIL_TEMPLATES.find((t) => t.id === 'director_nudge')!;
    const nudgeText = nudgeTpl.buildBody(BASE_REQUEST);
    expect(nudgeText).toContain('удалось ли согласовать счёт?');
    expect(nudgeText).not.toContain('запускать в оплату');
  });

  it('включает детальный список недопоставленных позиций с остатками в anton_partial и использует кастомные имена', () => {
    const partialWithQty: ProcurementRequest = {
      ...BASE_REQUEST,
      status: 'partial',
      items: [
        ...BASE_REQUEST.items,
        {
          id: 'i3',
          section: 'Кабели',
          name: 'Кабель ВВГнг 3x2.5',
          specs: '',
          model: 'ККЗ-LS',
          manufacturer: 'ККЗ',
          unit: 'м',
          quantity: 200,
          receivedQuantity: 100,
          article: 'A-325',
          link: '',
          price: 90,
          sum: 18000,
          priority: 'Обычный',
          received: false,
        },
      ],
      invoices: [
        {
          id: 'inv-a',
          number: 'СЧ-10',
          supplier: 'ЭТМ',
          amount: 12000,
          paymentStatus: 'paid',
          createdAt: '2026-12-01T00:00:00Z',
        },
        {
          id: 'inv-b',
          number: 'СЧ-11',
          supplier: 'РС',
          amount: 18000,
          paymentStatus: 'unpaid',
          createdAt: '2026-12-01T00:00:00Z',
        },
      ],
    };

    const customPrefs = {
      ...DEFAULT_WORKSPACE_PREFERENCES,
      supplyName: 'Максим',
      supplyGreeting: 'Максим',
      directorName: 'Елена Викторовна',
      directorGreeting: 'Елена Викторовна',
    };

    const partialTpl = EMAIL_TEMPLATES.find((t) => t.id === 'anton_partial')!;
    const body = partialTpl.buildBody(partialWithQty, Date.now(), customPrefs);
    expect(body).toContain('Максим, добрый день!');
    expect(body).toContain('счета № СЧ-10, № СЧ-11');
    expect(body).toContain('• Клемма PT 4 — 20 шт');
    expect(body).toContain('• Кабель ВВГнг 3x2.5 (ККЗ-LS, арт. A-325) — осталось 100 из 200 м');
    expect(body).not.toContain('Автомат 3P 25A');
  });

  it('формирует HTML-дайджест просроченных заявок для Telegram или null без просрочек', () => {
    expect(buildTelegramDigestMessage([{ ...BASE_REQUEST, status: 'completed' }])).toBeNull();

    const digest = buildTelegramDigestMessage([BASE_REQUEST]);
    expect(digest).not.toBeNull();
    expect(digest).toContain('Утренний дайджест закупок');
    expect(digest).toContain('REQ-2026-007');
  });

  it('корректно выделяет русское обращение из ФИО и определяет приветствие по адресатам компании', () => {
    expect(formatRussianGreetingFromFullName('Ковешников Владислав Викторович')).toBe(
      'Владислав Викторович'
    );
    expect(formatRussianGreetingFromFullName('Аничкин Сергей Александрович')).toBe(
      'Сергей Александрович'
    );
    expect(formatRussianGreetingFromFullName('Сергей Александрович')).toBe(
      'Сергей Александрович'
    );
    expect(formatRussianGreetingFromFullName('Иванов Антон')).toBe('Антон');
    expect(formatRussianGreetingFromFullName('Антон')).toBe('Антон');
    expect(formatRussianGreetingFromFullName('vladkv')).toBe('');
    expect(formatRussianGreetingFromFullName('@vladkv')).toBe('');

    const members: OrganizationMember[] = [
      {
        orgId: 'org-1',
        userId: 'u-admin',
        role: 'admin',
        fullName: 'Владислав Викторович',
        position: 'Инженер КИПиА',
        email: 'engineer_kipia@agrolip.ru',
        isActive: true,
        joinedAt: '2026-12-01T00:00:00Z',
      },
      {
        orgId: 'org-1',
        userId: 'u-dir',
        role: 'director',
        fullName: 'Аничкин Сергей Александрович',
        position: 'Руководитель',
        email: 'director@agrolip.ru',
        isActive: true,
        joinedAt: '2026-12-01T00:00:00Z',
      },
      {
        orgId: 'org-1',
        userId: 'u-buyer',
        role: 'buyer',
        fullName: 'vladkv',
        position: 'Снабженец',
        email: 'redveks@yandex.ru',
        isActive: true,
        joinedAt: '2026-12-01T00:00:00Z',
      },
    ];
    const suppliers: OrganizationSupplier[] = [
      {
        id: 'sup-1',
        orgId: 'org-1',
        name: 'Агромакс',
        contactName: 'Иванов Иван Петрович',
        email: 'sales@agromax.ru',
        phone: '',
        notes: '',
        createdAt: '2026-12-01T00:00:00Z',
      },
    ];

    expect(
      resolveGreetingForOrgRecipients({
        toEmails: ['engineer_kipia@agrolip.ru'],
        orgMembers: members,
        orgSuppliers: suppliers,
        recipientGroup: 'director',
      })
    ).toBe('Владислав Викторович');

    expect(
      resolveGreetingForOrgRecipients({
        toEmails: ['director@agrolip.ru'],
        orgMembers: members,
        orgSuppliers: suppliers,
        recipientGroup: 'director',
      })
    ).toBe('Сергей Александрович');

    expect(
      resolveGreetingForOrgRecipients({
        toEmails: ['redveks@yandex.ru'],
        orgMembers: members,
        orgSuppliers: suppliers,
        recipientGroup: 'anton',
      })
    ).toBe('');

    expect(
      resolveGreetingForOrgRecipients({
        toEmails: ['engineer_kipia@agrolip.ru', 'director@agrolip.ru'],
        orgMembers: members,
        orgSuppliers: suppliers,
        recipientGroup: 'director',
      })
    ).toBe('Коллеги');

    expect(
      resolveGreetingForOrgRecipients({
        toEmails: ['sales@agromax.ru'],
        orgMembers: members,
        orgSuppliers: suppliers,
        recipientGroup: 'anton',
      })
    ).toBe('Иван Петрович');

    const approvalTpl = EMAIL_TEMPLATES.find((t) => t.id === 'director_approval')!;
    const bodyForAdmin = buildEmailBodyWithContacts(approvalTpl, BASE_REQUEST, {
      greetingOverride: 'Владислав Викторович',
    });
    expect(bodyForAdmin).toMatch(/^Владислав Викторович, добрый день!/);
    expect(bodyForAdmin).not.toContain('Антон');

    const neutralBody = buildEmailBodyWithContacts(approvalTpl, BASE_REQUEST, {
      greetingOverride: '',
    });
    expect(neutralBody).toMatch(/^Добрый день!/);
    expect(neutralBody).not.toContain('Антон');

    expect(replaceLeadingSalutation(bodyForAdmin, 'Сергей Александрович')).toMatch(
      /^Сергей Александрович, добрый день!/
    );
    expect(replaceLeadingSalutation(bodyForAdmin, '')).toMatch(/^Добрый день!/);
  });

  it('формирует шаблоны запроса КП поставщикам с перечнем позиций', () => {
    const kpTemplates = EMAIL_TEMPLATES.filter((t) => t.id.startsWith('supplier_kp_'));
    expect(kpTemplates.map((t) => t.id)).toEqual([
      'supplier_kp_request',
      'supplier_kp_urgent',
      'supplier_kp_invoice',
    ]);

    const reqTpl = kpTemplates[0];
    expect(reqTpl.recipient).toBe('other');
    expect(reqTpl.buildSubject(BASE_REQUEST)).toContain('Запрос КП и проверка позиций');

    const body = reqTpl.buildBody(BASE_REQUEST, Date.now(), DEFAULT_WORKSPACE_PREFERENCES, 'Коллеги');
    expect(body).toContain('Коллеги, добрый день!');
    expect(body).toContain('Клемма PT 4 — 20 шт');
    expect(body).toContain('коммерческое предложение (КП)');

    const urgentBody = kpTemplates[1].buildBody(
      BASE_REQUEST,
      Date.now(),
      DEFAULT_WORKSPACE_PREFERENCES,
      'Иван Петрович'
    );
    expect(urgentBody).toContain('Иван Петрович, добрый день!');
    expect(urgentBody).toContain('наличие позиций на складе');

    const invoiceBody = kpTemplates[2].buildBody(BASE_REQUEST);
    expect(invoiceBody).toContain('выставить счёт на оплату');
  });
});
