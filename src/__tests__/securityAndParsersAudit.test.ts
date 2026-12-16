import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../services/supabaseClient', () => ({
  supabaseClient: null,
  isSupabaseConfigured: false,
  getCurrentUserId: vi.fn(async () => 'user-1'),
  getCurrentAccessToken: vi.fn(async () => 'jwt-token'),
  getEffectiveSupabaseUrl: vi.fn(() => 'https://example.supabase.co'),
  isUsingYandexProxy: () => false,
}));

import { fetchOrgSiteBudgetSummaryServer } from '../services/budgetService';
import { buildRequestExcelBase64 } from '../services/excelExporter';
import {
  buildUserInvoiceStoragePath,
  extractAllowedInvoiceExtension,
} from '../services/invoiceFileStore';
import {
  MAX_EMAIL_ATTACHMENTS_BYTES,
  sendYandexSmtpEmail,
} from '../services/mailService';
import { SupabaseAdapter, normalizeRequest, parseRequestsJson } from '../services/storageService';

function decodeBase64Utf8(b64: string): string {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

describe('Security & parser hardening audit fixes (client services)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('preserves real image/excel/pdf extensions in Storage paths while keeping backwards compatibility', () => {
    expect(buildUserInvoiceStoragePath('u1', 'REQ-1', 'inv-1')).toBe('u1/REQ-1/inv-1.pdf');
    expect(buildUserInvoiceStoragePath('u1', 'REQ-1', 'inv-2', 'scan.PNG', 'image/png')).toBe(
      'u1/REQ-1/inv-2.png'
    );
    expect(buildUserInvoiceStoragePath('u1', 'REQ-1', 'inv-3', 'photo', 'image/jpeg')).toBe(
      'u1/REQ-1/inv-3.jpg'
    );
    expect(extractAllowedInvoiceExtension('bill.xlsx')).toBe('xlsx');
    expect(extractAllowedInvoiceExtension('unknown.exe')).toBe('pdf');
  });

  it('strips XML 1.0 invalid control chars when exporting request Excel', () => {
    const res = buildRequestExcelBase64({
      id: 'REQ-99',
      title: 'Тест\u0000XML\u000Bочистки\u001F',
      status: 'draft',
      statusUpdatedAt: '2026-12-06T10:00:00Z',
      createdAt: '2026-12-06T10:00:00Z',
      totalAmount: 100,
      notes: 'Заметка\u0007',
      statusHistory: [],
      items: [
        {
          id: '1',
          section: '',
          name: 'Датчик\u0000A\u000CB',
          specs: 'Хар\u0007-ки\u001Fтест\u000B',
          model: '',
          manufacturer: '',
          unit: 'шт',
          quantity: 1,
          article: '',
          link: '',
          price: 100,
          sum: 100,
          priority: 'Обычный',
          received: false,
        },
      ],
    });

    const rawZipText = decodeBase64Utf8(res.contentBase64);
    const sstStart = rawZipText.indexOf('<sst');
    const sstEnd = rawZipText.indexOf('</sst>');
    expect(sstStart).toBeGreaterThan(-1);
    expect(sstEnd).toBeGreaterThan(sstStart);
    const sharedStringsXml = rawZipText.slice(sstStart, sstEnd + '</sst>'.length);

    expect(sharedStringsXml).toContain('ДатчикAB');
    expect(sharedStringsXml).toContain('Хар-китест');
    expect(sharedStringsXml).not.toContain('\u0000');
    expect(sharedStringsXml).not.toContain('\u0007');
    expect(sharedStringsXml).not.toContain('\u000B');
    expect(sharedStringsXml).not.toContain('\u001F');
  });

  it('blocks oversized email attachments on client before calling Yandex Cloud Function', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const oversizedBase64 = 'A'.repeat(Math.ceil(((MAX_EMAIL_ATTACHMENTS_BYTES + 4096) * 4) / 3));

    await expect(
      sendYandexSmtpEmail({
        to: ['supplier@example.com'],
        subject: 'Счёт',
        text: 'Во вложении',
        config: {
          address: 'me@yandex.ru',
          appPassword: 'abcdefghijklmnop',
          functionUrl: 'https://functions.yandexcloud.net/demo',
        },
        attachments: [
          {
            filename: 'big.pdf',
            contentBase64: oversizedBase64,
            contentType: 'application/pdf',
          },
        ],
      })
    ).rejects.toThrow(/2,4 МБ/);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('replaces non-UUID item ids with valid UUIDs during JSON backup import', () => {
    const parsed = parseRequestsJson(
      JSON.stringify({
        version: 2,
        requests: [
          {
            id: 'DEMO-1',
            title: 'Импорт с не-UUID id',
            status: 'draft',
            items: [
              { id: 'demo-item-101', name: 'Датчик', quantity: 2, price: 500 },
              {
                id: '11111111-1111-4111-8111-000000000101',
                name: 'Кабель',
                quantity: 1,
                price: 1000,
              },
            ],
          },
        ],
      })
    );

    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    expect(parsed[0].items[0].id).not.toBe('demo-item-101');
    expect(parsed[0].items[0].id).toMatch(uuidRe);
    expect(parsed[0].items[1].id).toBe('11111111-1111-4111-8111-000000000101');
  });

  it('SupabaseAdapter.create updates own row on 23505 conflict without calling maybeSingle', async () => {
    const maybeSingleSpy = vi.fn();
    const insertSpy = vi.fn().mockResolvedValue({
      error: { code: '23505', message: 'duplicate key value violates unique constraint' },
    });
    const updateSelectSpy = vi.fn().mockResolvedValue({ data: [{ id: 'DEMO-1' }], error: null });
    const updateEqUserSpy = vi.fn(() => ({ select: updateSelectSpy }));
    const updateEqIdSpy = vi.fn(() => ({ eq: updateEqUserSpy }));
    const updateSpy = vi.fn(() => ({ eq: updateEqIdSpy }));

    const childEqUserSpy = vi.fn().mockResolvedValue({ data: [], error: null });
    const childEqReqSpy = vi.fn(() => ({ eq: childEqUserSpy }));
    const childSelectSpy = vi.fn(() => ({ eq: childEqReqSpy }));
    const childUpsertSpy = vi.fn().mockResolvedValue({ error: null });

    const fromSpy = vi.fn((table: string) => {
      if (table === 'requests') {
        return {
          insert: insertSpy,
          update: updateSpy,
          select: vi.fn(() => ({ eq: vi.fn(() => ({ maybeSingle: maybeSingleSpy })) })),
        };
      }
      return {
        select: childSelectSpy,
        upsert: childUpsertSpy,
      };
    });

    const adapter = new SupabaseAdapter({ from: fromSpy } as unknown as SupabaseClient);
    const created = await adapter.create({
      id: 'DEMO-1',
      title: 'Повторный импорт',
      status: 'draft',
      notes: '',
      items: [],
    });

    expect(created.id).toBe('DEMO-1');
    expect(insertSpy).toHaveBeenCalledTimes(1);
    expect(updateSpy).toHaveBeenCalledTimes(1);
    expect(updateEqIdSpy).toHaveBeenCalledWith('id', 'DEMO-1');
    expect(updateEqUserSpy).toHaveBeenCalledWith('user_id', 'user-1');
    expect(updateSelectSpy).toHaveBeenCalledWith('id');
    expect(maybeSingleSpy).not.toHaveBeenCalled();
  });

  it('clamps negative prices/amounts and recalculates item sum and totalAmount ignoring spoofed sums', () => {
    const req = normalizeRequest({
      id: 'REQ-2026-999',
      title: 'Проверка сумм',
      status: 'waiting_approval',
      totalAmount: 1,
      items: [
        {
          id: '11111111-1111-4111-8111-000000000201',
          section: '',
          name: 'Насос',
          specs: '',
          model: '',
          manufacturer: '',
          unit: 'шт',
          quantity: 3,
          article: '',
          link: '',
          price: 1500,
          sum: 1,
          priority: 'Обычный',
          received: false,
        },
        {
          id: '11111111-1111-4111-8111-000000000202',
          section: '',
          name: 'Клапан',
          specs: '',
          model: '',
          manufacturer: '',
          unit: 'шт',
          quantity: 2,
          article: '',
          link: '',
          price: -500,
          sum: -1000,
          priority: 'Обычный',
          received: false,
        },
      ],
      invoices: [
        {
          id: 'inv-1',
          number: 'СЧ-1',
          supplier: 'ООО Поставщик',
          amount: -2000,
          paymentStatus: 'unpaid',
          createdAt: '2026-12-16T00:00:00.000Z',
        },
        {
          id: 'inv-2',
          number: 'СЧ-2',
          supplier: 'ООО Поставщик',
          amount: 4500.55,
          paymentStatus: 'unpaid',
          createdAt: '2026-12-16T00:00:00.000Z',
        },
      ],
    });

    expect(req.items[0].sum).toBe(4500);
    expect(req.items[1].price).toBe(0);
    expect(req.items[1].sum).toBe(0);
    expect(req.totalAmount).toBe(4500);
    expect(req.invoices?.[0].amount).toBe(0);
    expect(req.invoiceAmount).toBe(4500.55);
  });

  it('fetchOrgSiteBudgetSummaryServer calls parameterized RPC and handles missing RPC gracefully', async () => {
    const rpcOk = vi.fn().mockResolvedValue({
      data: [
        {
          siteId: 'site-1',
          periodMonth: '2026-12',
          limitAmount: 100000,
          factAmount: 45000,
          reserveAmount: 15000,
          totalCommitted: 60000,
          remainingAmount: 40000,
          overrunAmount: 0,
        },
      ],
      error: null,
    });

    const summary = await fetchOrgSiteBudgetSummaryServer('org-1', '2026-12', {
      rpc: rpcOk,
    } as unknown as SupabaseClient);

    expect(rpcOk).toHaveBeenCalledWith('get_org_site_budget_summary', {
      p_org_id: 'org-1',
      p_period_month: '2026-12',
    });
    expect(summary).toHaveLength(1);
    expect(summary?.[0].totalCommitted).toBe(60000);

    const rpcMissing = vi.fn().mockResolvedValue({
      data: null,
      error: { code: 'PGRST202', message: 'Could not find the function public.get_org_site_budget_summary' },
    });
    const fallback = await fetchOrgSiteBudgetSummaryServer('org-1', '2026-12', {
      rpc: rpcMissing,
    } as unknown as SupabaseClient);
    expect(fallback).toBeNull();
  });
});
