import type { RequestApproval } from '../types/procurement';

export const LOGIN_ID_REGEX = /^[a-z0-9][a-z0-9._-]{2,31}$/;

/**
 * Приводит пользовательский Login ID к каноничному виду (нижний регистр, без ведущего @).
 */
export function normalizeLoginId(raw?: string | null): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

export function isValidLoginId(raw?: string | null): boolean {
  const normalized = normalizeLoginId(raw);
  return LOGIN_ID_REGEX.test(normalized);
}

export function formatLoginIdDisplay(loginId?: string | null): string {
  const normalized = normalizeLoginId(loginId);
  return normalized ? `@${normalized}` : '';
}

export function formatApprovalTargetLabel(
  approval: Pick<RequestApproval, 'approverLogin' | 'approverEmail'>
): string {
  const login = formatLoginIdDisplay(approval.approverLogin);
  if (login) return login;
  return approval.approverEmail?.trim() || 'Руководитель';
}

export function formatApprovalOwnerLabel(
  approval: Pick<RequestApproval, 'ownerLogin' | 'ownerEmail'>
): string {
  const login = formatLoginIdDisplay(approval.ownerLogin);
  if (login) return login;
  return approval.ownerEmail?.trim() || 'Коллега';
}
