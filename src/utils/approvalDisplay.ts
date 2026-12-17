import type {
  OrganizationMember,
  ProcurementRequest,
  RequestApproval,
  RequestStatus,
} from '../types/procurement';

const APPROVED_FLOW_STATUSES = new Set<RequestStatus>([
  'in_delivery',
  'partial',
  'completed',
]);

function normalizeLogin(value?: string | null): string {
  return (value ?? '').trim().replace(/^@+/, '').toLowerCase();
}

/**
 * Проверяет, можно ли отображать решение о согласовании в карточке заявки.
 * Скрывает ошибочные/устаревшие записи (например, если заявка не согласована
 * по текущему статусу или автор решения не является руководителем/админом).
 */
export function canDisplayApprovalDecision(
  request: Pick<ProcurementRequest, 'status'>,
  approval: RequestApproval | null | undefined,
  members: OrganizationMember[] = []
): boolean {
  if (!approval) return false;

  if (approval.status === 'approved') {
    if (!APPROVED_FLOW_STATUSES.has(request.status)) {
      return false;
    }

    if (members.length > 0) {
      const targetLogin = normalizeLogin(approval.approverLogin);
      const matched = members.find((m) => {
        if (approval.approverId && m.userId === approval.approverId) return true;
        const memberLogin = normalizeLogin(m.loginId);
        return Boolean(targetLogin && memberLogin && memberLogin === targetLogin);
      });

      if (matched && matched.role !== 'director' && matched.role !== 'admin') {
        return false;
      }
    }

    return true;
  }

  if (approval.status === 'pending') {
    return request.status === 'waiting_approval';
  }

  if (approval.status === 'changes_requested') {
    return !APPROVED_FLOW_STATUSES.has(request.status);
  }

  return false;
}
