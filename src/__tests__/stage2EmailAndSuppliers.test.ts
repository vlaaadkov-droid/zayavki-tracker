import * as XLSX from 'xlsx';
import type { SupabaseClient } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockTriggerPush } = vi.hoisted(() => ({
  mockTriggerPush: vi.fn(async () => {}),
}));

vi.mock('../services/supabaseClient', () => ({
  supabaseClient: null,
  isSupabaseConfigured: false,
  getCurrentUserId: vi.fn(async () => 'user-1'),
  getCurrentAccessToken: vi.fn(async () => 'jwt-token'),
  getEffectiveSupabaseUrl: vi.fn(() => 'https://example.supabase.co'),
  isUsingYandexProxy: () => false,
}));

vi.mock('../services/pushService', () => ({
  triggerPushForNotification: mockTriggerPush,
}));

import { buildRequestExcelBase64 } from '../services/excelExporter';
import {
  appendEmailSignature,
  buildEmailDraftKey,
  buildYandexComposeUrl,
  clearAllEmailDrafts,
  clearEmailDraft,
  clearLocalEmailSignature,
  clearLocalYandexMailConfig,
  DEFAULT_YANDEX_MAIL_FUNCTION_URL,
  ensureRequestTagInSubject,
  getEmailDraft,
  getEmailSignature,
  getYandexMailConfig,
  hasYandexMailAutoConfig,
  logRequestEmail,
  normalizeYandexAppPassword,
  saveEmailDraft,
  saveEmailSignature,
  saveYandexMailConfig,
  sendYandexSmtpEmail,
} from '../services/mailService';
import {
  createOrgSupplier,
  fetchOrgSuppliers,
  updateOrgSupplier,
} from '../services/supplierService';
import { clearCrossUserBrowserState, saveUserSettings } from '../services/userSettingsService';

function installMemoryLocalStorage() {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      get length() {
        return store.size;
      },
      key: (index: number) => Array.from(store.keys())[index] ?? null,
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, val: string) => store.set(key, val),
      removeItem: (key: string) => store.delete(key),
      clear: () => store.clear(),
    },
    configurable: true,
  });
}

describe('Stage 2 Yandex Mail, suppliers & Excel base64 export', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    installMemoryLocalStorage();
  });

  it('adds [REQ-...] tag cleanly and builds Yandex compose URL with CC', () => {
    expect(ensureRequestTagInSubject('Заявка в работу: Щит', 'REQ-2026-005')).toBe(
      'Заявка в работу: Щит [REQ-2026-005]'
    );
    expect(
      ensureRequestTagInSubject('Заявка в работу [REQ-2026-005]', 'REQ-2026-005')
    ).toBe('Заявка в работу [REQ-2026-005]');

    const url = buildYandexComposeUrl({
      to: ['anton@yandex.ru', 'sales@agromax.ru'],
      cc: ['director@yandex.ru'],
      subject: 'Заявка [REQ-2026-005]',
      body: 'Добрый день!',
    });
    expect(url).toContain('https://mail.yandex.ru/compose?');
    expect(url).toContain('to=anton%40yandex.ru%2Csales%40agromax.ru');
    expect(url).toContain('cc=director%40yandex.ru');
    expect(url).toContain('REQ-2026-005');
  });

  it('builds base64 xlsx payload for direct email attachment', () => {
    const res = buildRequestExcelBase64({
      id: 'REQ-2026-005',
      title: 'Щит АЗС',
      status: 'waiting_invoice',
      statusUpdatedAt: '2026-12-05T10:00:00Z',
      createdAt: '2026-12-05T10:00:00Z',
      totalAmount: 15000,
      notes: '',
      statusHistory: [],
      items: [
        {
          id: 'item-1',
          section: 'Электрика',
          name: 'Автомат 16А',
          specs: 'C16',
          model: 'ABB',
          manufacturer: 'ABB',
          unit: 'шт',
          quantity: 3,
          article: 'ART-16',
          link: '',
          price: 5000,
          sum: 15000,
          priority: 'Обычный',
          received: false,
        },
      ],
    });

    expect(res.filename).toBe('Щит_АЗС.xlsx');
    expect(res.contentBase64.length).toBeGreaterThan(100);
    expect(res.contentBase64.startsWith('UEsDB')).toBe(true);
    expect(res.contentType).toContain('spreadsheetml.sheet');

    const parsedWb = XLSX.read(res.contentBase64, { type: 'base64' });
    expect(parsedWb.SheetNames).toContain('Заказ материалов');
  });

  it('stores and clears Yandex Mail credentials and syncs them with user_settings', async () => {
    expect(hasYandexMailAutoConfig()).toBe(false);
    expect(getYandexMailConfig().functionUrl).toBe(DEFAULT_YANDEX_MAIL_FUNCTION_URL);

    saveYandexMailConfig({
      address: 'vlad@yandex.ru',
      appPassword: 'app-pass-16chars',
      functionUrl: 'https://functions.yandexcloud.net/fn123/',
    });
    expect(hasYandexMailAutoConfig()).toBe(true);
    expect(getYandexMailConfig()).toMatchObject({
      address: 'vlad@yandex.ru',
      appPassword: 'app-pass-16chars',
      functionUrl: 'https://functions.yandexcloud.net/fn123',
      provider: 'yandex',
      smtpHost: 'smtp.yandex.ru',
      smtpPort: 465,
      smtpSecure: true,
    });

    const upsertSpy = vi.fn().mockResolvedValue({ error: null });
    const mockClient = {
      from: vi.fn(() => ({ upsert: upsertSpy })),
    } as unknown as SupabaseClient;

    await saveUserSettings(
      'user-1',
      { yandexMailAddress: 'vlad@yandex.ru' },
      mockClient
    );
    expect(upsertSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        yandex_mail_address: 'vlad@yandex.ru',
        yandex_mail_app_password: 'app-pass-16chars',
        yandex_mail_function_url: 'https://functions.yandexcloud.net/fn123',
      }),
      { onConflict: 'user_id' }
    );

    await clearCrossUserBrowserState();
    clearLocalYandexMailConfig();
    expect(hasYandexMailAutoConfig()).toBe(false);
    expect(getYandexMailConfig().functionUrl).toBe(DEFAULT_YANDEX_MAIL_FUNCTION_URL);
  });

  it('calls supplierService, sendYandexSmtpEmail and logRequestEmail with push trigger', async () => {
    const orderSpy = vi.fn().mockResolvedValue({
      data: [
        {
          id: 'sup-1',
          org_id: 'org-1',
          name: 'Агромакс',
          contact_name: 'Иван',
          email: 'sales@agromax.ru',
          phone: '+7 900 000-00-00',
          notes: '',
          created_at: '2026-12-05T10:00:00Z',
        },
      ],
      error: null,
    });
    const eqSpy = vi.fn(() => ({ order: orderSpy }));
    const selectListSpy = vi.fn(() => ({ eq: eqSpy }));

    const singleSpy = vi.fn().mockResolvedValue({
      data: {
        id: 'sup-2',
        org_id: 'org-1',
        name: 'Топикс',
        contact_name: '',
        email: 'info@topiks.ru',
        phone: '',
        notes: '',
        created_at: '2026-12-05T11:00:00Z',
      },
      error: null,
    });
    const selectCreatedSpy = vi.fn(() => ({ single: singleSpy }));
    const insertSpy = vi.fn(() => ({ select: selectCreatedSpy }));

    const rpcSpy = vi.fn().mockResolvedValue({
      data: {
        emailLog: {
          id: 'log-1',
          requestOwnerId: 'owner-1',
          requestId: 'REQ-2026-005',
          orgId: 'org-1',
          senderId: 'user-1',
          senderName: 'Влад',
          senderEmail: 'vlad@yandex.ru',
          toEmails: ['sales@agromax.ru'],
          ccEmails: ['director@yandex.ru'],
          subject: 'Заявка [REQ-2026-005]',
          body: 'Тест',
          attachments: ['Щит_АЗС.xlsx'],
          deliveryMode: 'smtp_auto',
          createdAt: '2026-12-05T12:00:00Z',
        },
        notificationIds: ['notif-mail-1'],
      },
      error: null,
    });

    const client = {
      from: vi.fn(() => ({
        select: selectListSpy,
        insert: insertSpy,
      })),
      rpc: rpcSpy,
    } as unknown as SupabaseClient;

    const list = await fetchOrgSuppliers('org-1', client);
    expect(list[0].name).toBe('Агромакс');

    const created = await createOrgSupplier(
      { orgId: 'org-1', name: 'Топикс', email: 'info@topiks.ru' },
      client
    );
    expect(created.name).toBe('Топикс');

    const fetchSpy = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, messageId: '<msg-1@yandex.ru>' }),
    }));
    vi.stubGlobal('fetch', fetchSpy);

    try {
      const smtpRes = await sendYandexSmtpEmail({
        to: ['sales@agromax.ru'],
        cc: ['director@yandex.ru'],
        subject: 'Заявка [REQ-2026-005]',
        text: 'Прошу выставить счёт',
        config: {
          address: 'vlad@yandex.ru',
          appPassword: 'secret-app-password',
          functionUrl: 'https://functions.yandexcloud.net/fn123',
        },
      });
      expect(smtpRes.messageId).toBe('<msg-1@yandex.ru>');
      const fetchInit = (fetchSpy.mock.calls[0] as unknown[] | undefined)?.[1] as
        | { headers?: Record<string, string> }
        | undefined;
      expect(fetchInit?.headers?.['X-Supabase-Auth']).toBe('jwt-token');
      expect(fetchInit?.headers?.Authorization).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }

    const logRes = await logRequestEmail(
      {
        requestOwnerId: 'owner-1',
        requestId: 'REQ-2026-005',
        toEmails: ['sales@agromax.ru'],
        ccEmails: ['director@yandex.ru'],
        subject: 'Заявка [REQ-2026-005]',
        body: 'Прошу выставить счёт',
        attachments: ['Щит_АЗС.xlsx'],
        deliveryMode: 'smtp_auto',
      },
      client
    );
    expect(logRes?.id).toBe('log-1');
    expect(mockTriggerPush).toHaveBeenCalledWith('notif-mail-1');
  });

  it('stores, clears and idempotently appends per-user email signatures', async () => {
    const sampleSig = [
      '--',
      'С уважением,',
      'Инженер КИПиА',
      'ООО"АГРОФИРМА"ЛИПЕЦК"',
      'Ковешников Владислав Викторович',
      'Моб. телефон +79066859011',
    ].join('\n');

    expect(getEmailSignature()).toBe('');
    saveEmailSignature(sampleSig);
    expect(getEmailSignature()).toBe(sampleSig);

    const baseText = 'Добрый день! Прошу согласовать счёт № Т-101.';
    const signed = appendEmailSignature(baseText, sampleSig);
    expect(signed).toBe(`${baseText}\n\n${sampleSig}`);
    // Идемпотентность: повторное добавление не дублирует подпись
    expect(appendEmailSignature(signed, sampleSig)).toBe(signed);

    // Если подпись без '--', разделитель '--' добавляется автоматически
    const noDashSig = 'С уважением,\nСнабженец';
    expect(appendEmailSignature(baseText, noDashSig)).toBe(`${baseText}\n\n--\n${noDashSig}`);
    expect(appendEmailSignature(baseText, '')).toBe(baseText);

    clearLocalEmailSignature();
    expect(getEmailSignature()).toBe('');

    saveEmailSignature(sampleSig);
    await clearCrossUserBrowserState();
    expect(getEmailSignature()).toBe('');
  });

  it('persists, restores and clears per-request email drafts cleanly', async () => {
    const key = buildEmailDraftKey({
      id: 'REQ-2026-006',
      ownerId: 'user-1',
      orgId: 'org-1',
    });
    expect(getEmailDraft(key)).toBeNull();

    saveEmailDraft(key, {
      toEmails: ['director@agrolip.ru', 'extra@company.ru'],
      ccEmails: ['engineer_kipia@agrolip.ru'],
      toDraftInput: 'pending@',
      ccDraftInput: '',
      recipient: 'director',
      selectedId: 'director_approval',
      subject: 'Согласование Т-101',
      body: 'Сергей Александрович, добрый день! Прошу согласовать счёт.',
      isBodyManuallyEdited: true,
      includeRequestTag: true,
      attachExcel: false,
      selectedInvoiceIds: ['inv-1'],
      includeSignature: true,
      primaryContactId: '',
      additionalContactIds: [],
      updatedAt: '2026-12-06T12:20:00Z',
    });

    const loaded = getEmailDraft(key);
    expect(loaded).not.toBeNull();
    expect(loaded?.toEmails).toEqual(['director@agrolip.ru', 'extra@company.ru']);
    expect(loaded?.ccEmails).toEqual(['engineer_kipia@agrolip.ru']);
    expect(loaded?.toDraftInput).toBe('pending@');
    expect(loaded?.attachExcel).toBe(false);
    expect(loaded?.selectedInvoiceIds).toEqual(['inv-1']);
    expect(loaded?.body).toContain('Сергей Александрович');

    clearEmailDraft(key);
    expect(getEmailDraft(key)).toBeNull();

    saveEmailDraft(key, {
      toEmails: ['director@agrolip.ru'],
      ccEmails: [],
      toDraftInput: '',
      ccDraftInput: '',
      recipient: 'director',
      selectedId: 'director_approval',
      subject: 'Тест',
      body: 'Текст',
      isBodyManuallyEdited: false,
      includeRequestTag: true,
      attachExcel: true,
      selectedInvoiceIds: [],
      includeSignature: false,
      primaryContactId: '',
      additionalContactIds: [],
      updatedAt: '2026-12-06T12:21:00Z',
    });
    await clearCrossUserBrowserState();
    expect(getEmailDraft(key)).toBeNull();
    clearAllEmailDrafts();
  });

  it('strips spaces, tabs and line breaks from Yandex app password on save and read', () => {
    expect(normalizeYandexAppPassword(' abcd efgh\tijkl\nmnop ')).toBe('abcdefghijklmnop');

    saveYandexMailConfig({
      address: 'User@Yandex.Ru ',
      appPassword: ' abcd efgh ijkl mnop ',
    });

    const cfg = getYandexMailConfig();
    expect(cfg.address).toBe('user@yandex.ru');
    expect(cfg.appPassword).toBe('abcdefghijklmnop');
    expect(hasYandexMailAutoConfig(cfg)).toBe(true);
    clearLocalYandexMailConfig();
  });

  it('updates organization supplier contact info and validates email/name', async () => {
    const singleSpy = vi.fn().mockResolvedValue({
      data: {
        id: 'sup-1',
        org_id: 'org-1',
        name: 'Комплекс СП',
        contact_name: 'Дмитриев Антон Викторович',
        email: 'anton@kompleks-sp.ru',
        phone: '+79001112233',
        notes: '',
        created_at: '2026-12-08T10:00:00Z',
      },
      error: null,
    });
    const selectSpy = vi.fn(() => ({ single: singleSpy }));
    const eqSpy = vi.fn(() => ({ select: selectSpy }));
    const updateSpy = vi.fn(() => ({ eq: eqSpy }));
    const client = {
      from: vi.fn(() => ({ update: updateSpy })),
    } as unknown as SupabaseClient;

    await expect(
      updateOrgSupplier('sup-1', { name: 'А', email: 'bad' }, client)
    ).rejects.toThrow();
    await expect(
      updateOrgSupplier('sup-1', { name: 'Комплекс СП', email: 'invalid-email' }, client)
    ).rejects.toThrow();

    const updated = await updateOrgSupplier(
      'sup-1',
      {
        name: ' Комплекс СП ',
        contactName: 'Дмитриев Антон Викторович',
        email: 'Anton@Kompleks-SP.ru ',
        phone: '+79001112233',
      },
      client
    );
    expect(updated.email).toBe('anton@kompleks-sp.ru');
    expect(updated.contactName).toBe('Дмитриев Антон Викторович');
    expect(updateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Комплекс СП',
        email: 'anton@kompleks-sp.ru',
        contact_name: 'Дмитриев Антон Викторович',
      })
    );
  });
});
