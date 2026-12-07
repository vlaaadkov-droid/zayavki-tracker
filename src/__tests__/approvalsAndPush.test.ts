import type { SupabaseClient } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockGetCurrentUserId,
  mockGetEffectiveSupabaseUrl,
  mockGetCurrentAccessToken,
  mockFetch,
} = vi.hoisted(() => ({
  mockGetCurrentUserId: vi.fn<() => Promise<string | null>>(async () => 'user-123'),
  mockGetEffectiveSupabaseUrl: vi.fn(() => 'https://d5dn9geub09r5jiumj4o.xxg4zr82.apigw.yandexcloud.net'),
  mockGetCurrentAccessToken: vi.fn<() => Promise<string | null>>(async () => 'jwt-token-123'),
  mockFetch: vi.fn(),
}));

vi.mock('../services/supabaseClient', () => ({
  supabaseClient: null,
  isSupabaseConfigured: true,
  getCurrentUserId: mockGetCurrentUserId,
  getEffectiveSupabaseUrl: mockGetEffectiveSupabaseUrl,
  getCurrentAccessToken: mockGetCurrentAccessToken,
  getSupabaseAnonKey: () => 'anon-key-test',
}));

import {
  archiveAllMyNotifications,
  decideRequestApproval,
  fetchIncomingApprovals,
  fetchNotifications,
  sendRequestForApproval,
} from '../services/approvalService';
import { buildUserExcelStoragePath } from '../services/invoiceFileStore';
import {
  getPushFunctionUrl,
  sendTestPushNotification,
  urlBase64ToUint8Array,
} from '../services/pushService';
import { SupabaseAdapter } from '../services/storageService';
import { normalizeEmailContact } from '../utils/contacts';
import {
  formatApprovalOwnerLabel,
  formatApprovalTargetLabel,
  formatLoginIdDisplay,
  isValidLoginId,
  normalizeLoginId,
} from '../utils/loginId';

describe('approvals, Excel sharing and Web Push', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetCurrentUserId.mockResolvedValue('user-123');
    mockGetEffectiveSupabaseUrl.mockReturnValue(
      'https://d5dn9geub09r5jiumj4o.xxg4zr82.apigw.yandexcloud.net/'
    );
    mockGetCurrentAccessToken.mockResolvedValue('jwt-token-123');
    vi.stubGlobal('fetch', mockFetch);
    mockFetch.mockResolvedValue(new Response(JSON.stringify({ sent: 1 }), { status: 200 }));
  });

  it('decodes base64url VAPID key via urlBase64ToUint8Array and builds Yandex push URL', () => {
    // 65-byte uncompressed P-256 public key sample (0x04 + 64 bytes)
    const raw = new Uint8Array(65);
    raw[0] = 0x04;
    raw[1] = 0xab;
    raw[64] = 0xcd;
    let bin = '';
    for (const b of raw) bin += String.fromCharCode(b);
    const base64url = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

    const decoded = urlBase64ToUint8Array(base64url);
    expect(decoded).toBeInstanceOf(Uint8Array);
    expect(decoded.length).toBe(65);
    expect(decoded[0]).toBe(0x04);
    expect(decoded[1]).toBe(0xab);
    expect(decoded[64]).toBe(0xcd);

    expect(getPushFunctionUrl()).toBe(
      'https://d5dn9geub09r5jiumj4o.xxg4zr82.apigw.yandexcloud.net/functions/v1/send-push-notification'
    );
  });

  it('sendTestPushNotification creates notification via RPC and passes apikey + Authorization headers', async () => {
    const rpcSpy = vi.fn().mockResolvedValue({ data: 'notif-test-1', error: null });
    const client = { rpc: rpcSpy } as unknown as SupabaseClient;

    const result = await sendTestPushNotification(client);

    expect(rpcSpy).toHaveBeenCalledWith('create_my_test_push_notification');
    expect(result.sent).toBe(1);
    expect(mockFetch).toHaveBeenCalledWith(
      'https://d5dn9geub09r5jiumj4o.xxg4zr82.apigw.yandexcloud.net/functions/v1/send-push-notification',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          apikey: 'anon-key-test',
          Authorization: 'Bearer jwt-token-123',
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify({ notificationId: 'notif-test-1' }),
      })
    );
  });

  it('normalizes EmailContact.email and loginId and builds user-scoped Excel storage path', () => {
    const contact = normalizeEmailContact({
      id: 'dir-1',
      firstName: 'Сергей',
      middleName: 'Александрович',
      email: '  Director.Boss@Example.COM  ',
      loginId: '  @Sergei_Boss.01 ',
      rolePreset: 'director',
    });
    expect(contact.email).toBe('director.boss@example.com');
    expect(contact.loginId).toBe('sergei_boss.01');

    const emptyEmailContact = normalizeEmailContact({
      id: 'sup-1',
      firstName: 'Антон',
      email: '   ',
      loginId: '@@',
    });
    expect(emptyEmailContact.email).toBeUndefined();
    expect(emptyEmailContact.loginId).toBeUndefined();

    const path = buildUserExcelStoragePath('user-123', 'REQ-010', 'Заявка №10 (цех).xlsx');
    expect(path).toBe('user-123/REQ-010/source.xlsx');

    const xlsPath = buildUserExcelStoragePath('user-123', 'REQ-010', 'old-price.XLS');
    expect(xlsPath).toBe('user-123/REQ-010/source.xls');
  });

  it('SupabaseAdapter.getAllWithMeta filters strictly by owner user_id', async () => {
    const eqSpy = vi.fn().mockResolvedValue({ data: [], error: null });
    const orderSpy = vi.fn(() => ({ eq: eqSpy }));
    const selectSpy = vi.fn(() => ({ order: orderSpy }));
    const fromSpy = vi.fn(() => ({ select: selectSpy }));

    const client = {
      from: fromSpy,
    } as unknown as SupabaseClient;

    const adapter = new SupabaseAdapter(client);
    const result = await adapter.getAllWithMeta();

    expect(result.requests).toEqual([]);
    expect(fromSpy).toHaveBeenCalledWith('requests');
    expect(eqSpy).toHaveBeenCalledWith('user_id', 'user-123');
    expect(orderSpy).toHaveBeenCalledWith('created_at', { ascending: false });
  });

  it('sendRequestForApproval supports email and login targetType + calls RPC + push trigger', async () => {
    const rpcSpy = vi.fn().mockResolvedValue({
      data: {
        approvalId: 'app-1',
        approverId: 'dir-user-9',
        approverRegistered: true,
        approverLogin: 'chief_01',
        approverEmail: 'chief@company.ru',
        notificationId: 'notif-55',
      },
      error: null,
    });

    const client = { rpc: rpcSpy } as unknown as SupabaseClient;
    const res = await sendRequestForApproval(
      'REQ-007',
      '  Chief@Company.RU ',
      '  Срочно в работу  ',
      'email',
      client
    );

    expect(rpcSpy).toHaveBeenCalledWith('send_request_for_approval', {
      p_request_id: 'REQ-007',
      p_approver_email: 'chief@company.ru',
      p_comment: 'Срочно в работу',
      p_target_type: 'email',
    });
    expect(res.approvalId).toBe('app-1');
    expect(res.approverRegistered).toBe(true);
    expect(res.notificationId).toBe('notif-55');

    await sendRequestForApproval('REQ-008', '  @Director_Boss ', 'Проверка', 'login', client);
    expect(rpcSpy).toHaveBeenLastCalledWith('send_request_for_approval', {
      p_request_id: 'REQ-008',
      p_approver_email: 'director_boss',
      p_comment: 'Проверка',
      p_target_type: 'login',
    });
  });

  it('decideRequestApproval calls decide_request_approval RPC with decision & comment', async () => {
    const rpcSpy = vi.fn().mockResolvedValue({
      data: {
        approvalId: 'app-1',
        notificationId: 'notif-56',
        requestTitle: 'Клапаны',
        decision: 'approved',
      },
      error: null,
    });

    const client = { rpc: rpcSpy } as unknown as SupabaseClient;
    const res = await decideRequestApproval(
      'app-1',
      'approved',
      '  Согласовано в оплату  ',
      client
    );

    expect(rpcSpy).toHaveBeenCalledWith('decide_request_approval', {
      p_approval_id: 'app-1',
      p_decision: 'approved',
      p_comment: 'Согласовано в оплату',
    });
    expect(res.decision).toBe('approved');
    expect(res.notificationId).toBe('notif-56');
  });

  it('fetchIncomingApprovals loads assigned approvals with joined request items, invoices and Excel path', async () => {
    const approvalsOrderSpy = vi.fn().mockResolvedValue({
      data: [
        {
          id: 'app-1',
          owner_id: 'owner-1',
          request_id: 'REQ-001',
          owner_email: 'buyer@company.ru',
          approver_id: 'user-123',
          approver_email: 'director@company.ru',
          status: 'pending',
          request_comment: 'Проверьте сумму счёта',
          decision_comment: '',
          created_at: '2026-12-05T10:00:00Z',
          decided_at: null,
        },
      ],
      error: null,
    });
    const approvalsEqSpy = vi.fn(() => ({ order: approvalsOrderSpy }));
    const approvalsSelectSpy = vi.fn(() => ({ eq: approvalsEqSpy }));

    const reqInSecondSpy = vi.fn().mockResolvedValue({
      data: [
        {
          id: 'REQ-001',
          user_id: 'owner-1',
          title: 'Теплогенераторы',
          status: 'waiting_approval',
          status_updated_at: '2026-12-05T10:00:00Z',
          created_at: '2026-12-05T09:00:00Z',
          excel_file_name: 'zayavka.xlsx',
          excel_storage_path: 'owner-1/excel/REQ-001/zayavka.xlsx',
          request_items: [
            {
              id: 'item-1',
              request_id: 'REQ-001',
              name: 'Теплогенератор ТГ-50',
              unit: 'шт',
              quantity: 2,
              price: 50000,
              amount: 100000,
              received: false,
            },
          ],
          request_invoices: [
            {
              id: 'inv-1',
              request_id: 'REQ-001',
              number: 'УТ-1415',
              supplier: 'ООО ПромТех',
              amount: 100000,
              payment_status: 'unpaid',
              storage_path: 'owner-1/invoices/REQ-001/ut1415.pdf',
              uploaded_at: '2026-12-05T09:30:00Z',
            },
          ],
        },
      ],
      error: null,
    });
    const reqInFirstSpy = vi.fn(() => ({ in: reqInSecondSpy }));
    const reqSelectSpy = vi.fn(() => ({ in: reqInFirstSpy }));

    const client = {
      from: vi.fn((table: string) => {
        if (table === 'request_approvals') return { select: approvalsSelectSpy };
        if (table === 'requests') return { select: reqSelectSpy };
        throw new Error(`Unexpected table: ${table}`);
      }),
    } as unknown as SupabaseClient;

    const incoming = await fetchIncomingApprovals(client);
    expect(approvalsEqSpy).toHaveBeenCalledWith('approver_id', 'user-123');
    expect(incoming).toHaveLength(1);
    expect(incoming[0].approval.requestComment).toBe('Проверьте сумму счёта');
    expect(incoming[0].request?.title).toBe('Теплогенераторы');
    expect(incoming[0].request?.excelFileName).toBe('zayavka.xlsx');
    expect(incoming[0].request?.excelStoragePath).toBe('owner-1/excel/REQ-001/zayavka.xlsx');
    expect(incoming[0].request?.items).toHaveLength(1);
    expect(incoming[0].request?.invoices).toHaveLength(1);
  });

  it('fetchNotifications queries user_id notifications and maps fields', async () => {
    const limitSpy = vi.fn().mockResolvedValue({
      data: [
        {
          id: 'notif-1',
          user_id: 'user-123',
          actor_email: 'director@company.ru',
          type: 'approval_approved',
          request_id: 'REQ-001',
          request_owner_id: 'user-123',
          title: 'Заявка согласована: Теплогенераторы',
          body: 'Одобрено к оплате',
          read_at: null,
          created_at: '2026-12-05T11:00:00Z',
        },
      ],
      error: null,
    });
    const orderSpy = vi.fn(() => ({ limit: limitSpy }));
    const gteSpy = vi.fn(() => ({ order: orderSpy }));
    const eqSpy = vi.fn(() => ({ gte: gteSpy }));
    const selectSpy = vi.fn(() => ({ eq: eqSpy }));

    const client = {
      from: vi.fn(() => ({ select: selectSpy })),
    } as unknown as SupabaseClient;

    const notifications = await fetchNotifications(client);
    expect(eqSpy).toHaveBeenCalledWith('user_id', 'user-123');
    expect(gteSpy).toHaveBeenCalledWith('created_at', expect.any(String));
    expect(notifications).toHaveLength(1);
    expect(notifications[0].type).toBe('approval_approved');
    expect(notifications[0].readAt).toBeNull();
    expect(notifications[0].archivedAt).toBeNull();
  });

  it('archiveAllMyNotifications invokes archive_my_notifications RPC', async () => {
    const rpcSpy = vi.fn().mockResolvedValue({ data: 3, error: null });
    const client = { rpc: rpcSpy } as unknown as SupabaseClient;

    await archiveAllMyNotifications(client);
    expect(rpcSpy).toHaveBeenCalledWith('archive_my_notifications');
  });

  it('validates and formats Login ID and approval target/owner display labels', () => {
    expect(normalizeLoginId('  @Ivanov_S.01 ')).toBe('ivanov_s.01');
    expect(isValidLoginId('ivanov_s.01')).toBe(true);
    expect(isValidLoginId('ab')).toBe(false);
    expect(isValidLoginId('_ivanov')).toBe(false);
    expect(isValidLoginId('иван')).toBe(false);
    expect(formatLoginIdDisplay('ivanov_s')).toBe('@ivanov_s');
    expect(formatLoginIdDisplay('')).toBe('');

    expect(
      formatApprovalTargetLabel({ approverLogin: 'boss_1', approverEmail: 'boss@test.ru' })
    ).toBe('@boss_1');
    expect(
      formatApprovalTargetLabel({ approverLogin: '', approverEmail: 'boss@test.ru' })
    ).toBe('boss@test.ru');
    expect(
      formatApprovalOwnerLabel({ ownerLogin: 'buyer_1', ownerEmail: 'buyer@test.ru' })
    ).toBe('@buyer_1');
    expect(
      formatApprovalOwnerLabel({ ownerLogin: '', ownerEmail: 'buyer@test.ru' })
    ).toBe('buyer@test.ru');
  });
});
