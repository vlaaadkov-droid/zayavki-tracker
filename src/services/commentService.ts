import type { SupabaseClient } from '@supabase/supabase-js';
import type { RequestComment } from '../types/procurement';
import { triggerPushForNotification } from './pushService';
import { supabaseClient } from './supabaseClient';

interface DbCommentRow {
  id: string;
  request_owner_id: string;
  request_id: string;
  org_id: string | null;
  author_id: string;
  author_name: string;
  author_role: string;
  kind: 'comment' | 'system';
  body: string;
  created_at: string;
}

function mapCommentRow(row: DbCommentRow): RequestComment {
  return {
    id: row.id,
    requestOwnerId: row.request_owner_id,
    requestId: row.request_id,
    orgId: row.org_id,
    authorId: row.author_id,
    authorName: row.author_name || 'Участник',
    authorRole: row.author_role || undefined,
    kind: row.kind === 'system' ? 'system' : 'comment',
    body: row.body,
    createdAt: row.created_at,
  };
}

export async function fetchRequestComments(
  requestOwnerId: string,
  requestId: string,
  client: SupabaseClient | null = supabaseClient
): Promise<RequestComment[]> {
  if (!client || !requestOwnerId || !requestId) return [];
  const { data, error } = await client
    .from('request_comments')
    .select('*')
    .eq('request_owner_id', requestOwnerId)
    .eq('request_id', requestId)
    .order('created_at', { ascending: true });

  if (error) {
    throw new Error(`Комментарии: ${error.message}`);
  }
  return ((data ?? []) as DbCommentRow[]).map(mapCommentRow);
}

export async function addRequestComment(
  requestOwnerId: string,
  requestId: string,
  body: string,
  kind: 'comment' | 'system' = 'comment',
  client: SupabaseClient | null = supabaseClient
): Promise<RequestComment> {
  if (!client) {
    throw new Error('Комментарии доступны после входа в облачный аккаунт');
  }
  const cleanBody = body.trim();
  if (!cleanBody) {
    throw new Error('Введите текст комментария');
  }

  const { data, error } = await client.rpc('add_request_comment', {
    p_request_owner_id: requestOwnerId,
    p_request_id: requestId,
    p_body: cleanBody,
    p_kind: kind,
  });

  if (error) {
    throw new Error(error.message || 'Не удалось сохранить комментарий');
  }

  const payload = (data ?? {}) as {
    comment?: RequestComment;
    notificationIds?: string[];
  };

  if (Array.isArray(payload.notificationIds)) {
    for (const notifId of payload.notificationIds) {
      if (notifId) void triggerPushForNotification(notifId);
    }
  }

  if (!payload.comment) {
    throw new Error('Пустой ответ при сохранении комментария');
  }
  return payload.comment;
}

export type OrgRequestEventType =
  | 'request_created'
  | 'invoice_uploaded'
  | 'sent_to_supply'
  | 'sent_for_approval'
  | 'status_approved'
  | 'status_rejected'
  | 'status_partial'
  | 'delivery_eta_set'
  | 'request_completed';

export async function notifyOrgRequestEvent(
  requestOwnerId: string,
  requestId: string,
  eventType: OrgRequestEventType,
  details = '',
  client: SupabaseClient | null = supabaseClient
): Promise<string[]> {
  if (!client || !requestOwnerId || !requestId) return [];
  try {
    const { data, error } = await client.rpc('notify_org_request_event', {
      p_request_owner_id: requestOwnerId,
      p_request_id: requestId,
      p_event_type: eventType,
      p_details: details.trim(),
    });
    if (error || !data) return [];
    const payload = data as { notificationIds?: string[] };
    const ids = Array.isArray(payload.notificationIds)
      ? payload.notificationIds.filter(Boolean)
      : [];
    for (const id of ids) {
      void triggerPushForNotification(id);
    }
    return ids;
  } catch {
    return [];
  }
}
