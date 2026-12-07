import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  AppNotification,
  ApprovalStatus,
  ApprovalTargetType,
  IncomingApprovalItem,
  ProcurementRequest,
  RequestApproval,
} from '../types/procurement';
import { normalizeLoginId } from '../utils/loginId';
import { triggerPushForNotification } from './pushService';
import { mapDbRequestRow } from './storageService';
import { getCurrentUserId, supabaseClient } from './supabaseClient';

interface DbApprovalRow {
  id: string;
  owner_id: string;
  request_id: string;
  owner_email: string;
  owner_login?: string;
  approver_id: string | null;
  approver_email: string;
  approver_login?: string;
  status: ApprovalStatus;
  request_comment: string;
  decision_comment: string;
  created_at: string;
  decided_at: string | null;
}

interface DbNotificationRow {
  id: string;
  user_id: string;
  actor_email: string;
  type: string;
  request_id: string;
  request_owner_id: string | null;
  title: string;
  body: string;
  read_at: string | null;
  archived_at?: string | null;
  created_at: string;
}

function mapApprovalRow(row: DbApprovalRow): RequestApproval {
  return {
    id: row.id,
    ownerId: row.owner_id,
    requestId: row.request_id,
    ownerEmail: row.owner_email ?? '',
    ownerLogin: normalizeLoginId(row.owner_login) || undefined,
    approverId: row.approver_id ?? null,
    approverEmail: row.approver_email ?? '',
    approverLogin: normalizeLoginId(row.approver_login) || undefined,
    status: row.status,
    requestComment: row.request_comment ?? '',
    decisionComment: row.decision_comment ?? '',
    createdAt: row.created_at,
    decidedAt: row.decided_at ?? null,
  };
}

function mapNotificationRow(row: DbNotificationRow): AppNotification {
  return {
    id: row.id,
    userId: row.user_id,
    actorEmail: row.actor_email ?? '',
    type: row.type,
    requestId: row.request_id ?? '',
    requestOwnerId: row.request_owner_id ?? null,
    title: row.title,
    body: row.body ?? '',
    readAt: row.read_at ?? null,
    archivedAt: row.archived_at ?? null,
    createdAt: row.created_at,
  };
}

export async function claimPendingApprovals(
  client: SupabaseClient | null = supabaseClient
): Promise<number> {
  if (!client) return 0;
  try {
    const { data, error } = await client.rpc('claim_pending_approvals');
    if (error) return 0;
    return typeof data === 'number' ? data : 0;
  } catch {
    return 0;
  }
}

export async function fetchOutgoingApprovals(
  client: SupabaseClient | null = supabaseClient
): Promise<RequestApproval[]> {
  if (!client) return [];
  const userId = await getCurrentUserId();
  if (!userId) return [];

  const { data, error } = await client
    .from('request_approvals')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(`Согласования: ${error.message}`);
  }
  return ((data ?? []) as DbApprovalRow[]).map(mapApprovalRow);
}

export async function fetchIncomingApprovals(
  client: SupabaseClient | null = supabaseClient
): Promise<IncomingApprovalItem[]> {
  if (!client) return [];
  const userId = await getCurrentUserId();
  if (!userId) return [];

  const { data: approvalRows, error: appErr } = await client
    .from('request_approvals')
    .select('*')
    .eq('approver_id', userId)
    .order('created_at', { ascending: false });

  if (appErr) {
    throw new Error(`Входящие на согласование: ${appErr.message}`);
  }

  const approvals = ((approvalRows ?? []) as DbApprovalRow[]).map(mapApprovalRow);
  if (approvals.length === 0) return [];

  const uniqueRequestIds = Array.from(new Set(approvals.map((a) => a.requestId)));
  const uniqueOwnerIds = Array.from(new Set(approvals.map((a) => a.ownerId)));

  const { data: reqRows, error: reqErr } = await client
    .from('requests')
    .select('*, request_items(*), request_invoices(*)')
    .in('id', uniqueRequestIds)
    .in('user_id', uniqueOwnerIds);

  if (reqErr) {
    throw new Error(`Заявки на согласование: ${reqErr.message}`);
  }

  const reqMap = new Map<string, ProcurementRequest>();
  for (const rawRow of (reqRows ?? []) as Array<
    Parameters<typeof mapDbRequestRow>[0] & { user_id?: string }
  >) {
    const key = `${rawRow.user_id ?? ''}:${rawRow.id}`;
    reqMap.set(key, mapDbRequestRow(rawRow));
  }

  return approvals.map((approval) => ({
    approval,
    request: reqMap.get(`${approval.ownerId}:${approval.requestId}`) ?? null,
  }));
}

export async function sendRequestForApproval(
  requestId: string,
  target: string,
  comment = '',
  targetType: ApprovalTargetType | 'auto' = 'auto',
  client: SupabaseClient | null = supabaseClient,
  requestOwnerId?: string | null
): Promise<{
  approvalId: string;
  approverId?: string | null;
  approverRegistered: boolean;
  approverLogin?: string | null;
  approverEmail?: string | null;
  notificationId?: string | null;
}> {
  if (!client) {
    throw new Error('Отправка на согласование доступна после входа в облачный аккаунт');
  }

  const trimmedTarget = target.trim();
  const isAutoLogin =
    targetType === 'login' ||
    (targetType === 'auto' && (!trimmedTarget.includes('@') || trimmedTarget.startsWith('@')));
  const normalizedTarget = isAutoLogin
    ? normalizeLoginId(trimmedTarget)
    : trimmedTarget.toLowerCase();

  const rpcParams: Record<string, unknown> = {
    p_request_id: requestId,
    p_approver_email: normalizedTarget,
    p_comment: comment.trim(),
    p_target_type: targetType,
  };
  if (requestOwnerId) {
    rpcParams.p_request_owner_id = requestOwnerId;
  }

  const { data, error } = await client.rpc('send_request_for_approval', rpcParams);

  if (error) {
    throw new Error(error.message || 'Не удалось отправить заявку на согласование');
  }

  const payload = (data ?? {}) as {
    approvalId?: string;
    approverId?: string | null;
    approverRegistered?: boolean;
    approverLogin?: string | null;
    approverEmail?: string | null;
    notificationId?: string | null;
  };

  if (payload.notificationId) {
    void triggerPushForNotification(payload.notificationId);
  }

  return {
    approvalId: payload.approvalId ?? '',
    approverId: payload.approverId ?? null,
    approverRegistered: Boolean(payload.approverRegistered),
    approverLogin: payload.approverLogin ?? null,
    approverEmail: payload.approverEmail ?? null,
    notificationId: payload.notificationId ?? null,
  };
}

export async function decideRequestApproval(
  approvalId: string,
  decision: 'approved' | 'changes_requested',
  comment = '',
  client: SupabaseClient | null = supabaseClient
): Promise<{
  approvalId: string;
  notificationId?: string | null;
  requestTitle?: string;
  decision: 'approved' | 'changes_requested';
}> {
  if (!client) {
    throw new Error('Требуется вход в облачный аккаунт');
  }

  const { data, error } = await client.rpc('decide_request_approval', {
    p_approval_id: approvalId,
    p_decision: decision,
    p_comment: comment.trim(),
  });

  if (error) {
    throw new Error(error.message || 'Не удалось сохранить решение по заявке');
  }

  const payload = (data ?? {}) as {
    approvalId?: string;
    notificationId?: string | null;
    requestTitle?: string;
    decision?: 'approved' | 'changes_requested';
  };

  if (payload.notificationId) {
    void triggerPushForNotification(payload.notificationId);
  }

  return {
    approvalId: payload.approvalId ?? approvalId,
    notificationId: payload.notificationId ?? null,
    requestTitle: payload.requestTitle,
    decision: payload.decision ?? decision,
  };
}

export async function decideOrgRequestDirectly(
  requestOwnerId: string,
  requestId: string,
  decision: 'approved' | 'changes_requested',
  comment = '',
  client: SupabaseClient | null = supabaseClient
): Promise<{
  approvalId: string;
  notificationIds: string[];
  requestTitle?: string;
  decision: 'approved' | 'changes_requested';
}> {
  if (!client) {
    throw new Error('Требуется вход в облачный аккаунт');
  }

  const { data, error } = await client.rpc('decide_org_request_directly', {
    p_request_owner_id: requestOwnerId,
    p_request_id: requestId,
    p_decision: decision,
    p_comment: comment.trim(),
  });

  if (error) {
    throw new Error(error.message || 'Не удалось сохранить решение руководителя');
  }

  const payload = (data ?? {}) as {
    approvalId?: string;
    notificationIds?: string[];
    requestTitle?: string;
    decision?: 'approved' | 'changes_requested';
  };

  const notifIds = Array.isArray(payload.notificationIds)
    ? payload.notificationIds.filter(Boolean)
    : [];
  for (const id of notifIds) {
    void triggerPushForNotification(id);
  }

  return {
    approvalId: payload.approvalId ?? '',
    notificationIds: notifIds,
    requestTitle: payload.requestTitle,
    decision: payload.decision ?? decision,
  };
}

export async function fetchNotifications(
  client: SupabaseClient | null = supabaseClient
): Promise<AppNotification[]> {
  if (!client) return [];
  const userId = await getCurrentUserId();
  if (!userId) return [];

  const thirtyDaysAgoIso = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

  const { data, error } = await client
    .from('app_notifications')
    .select('*')
    .eq('user_id', userId)
    .gte('created_at', thirtyDaysAgoIso)
    .order('created_at', { ascending: false })
    .limit(100);

  if (error) {
    throw new Error(`Уведомления: ${error.message}`);
  }
  return ((data ?? []) as DbNotificationRow[]).map(mapNotificationRow);
}

export async function archiveAllMyNotifications(
  client: SupabaseClient | null = supabaseClient
): Promise<void> {
  if (!client) return;
  const { error: rpcError } = await client.rpc('archive_my_notifications');
  if (!rpcError) return;

  // Fallback если миграция v4 ещё не применена
  const userId = await getCurrentUserId();
  if (!userId) return;
  const nowIso = new Date().toISOString();
  await client
    .from('app_notifications')
    .update({ read_at: nowIso })
    .eq('user_id', userId)
    .is('read_at', null);
  await client
    .from('app_notifications')
    .update({ archived_at: nowIso })
    .eq('user_id', userId)
    .is('archived_at', null);
}

export async function markNotificationRead(
  notificationId: string,
  client: SupabaseClient | null = supabaseClient
): Promise<void> {
  if (!client) return;
  const nowIso = new Date().toISOString();
  await client
    .from('app_notifications')
    .update({ read_at: nowIso })
    .eq('id', notificationId)
    .is('read_at', null);
}

export async function markAllNotificationsRead(
  client: SupabaseClient | null = supabaseClient
): Promise<void> {
  if (!client) return;
  const userId = await getCurrentUserId();
  if (!userId) return;
  const nowIso = new Date().toISOString();
  await client
    .from('app_notifications')
    .update({ read_at: nowIso })
    .eq('user_id', userId)
    .is('read_at', null);
}
