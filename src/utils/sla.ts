import { SLA_RULES } from '../constants/statuses';
import type { ProcurementRequest, RequestStatus, SlaInfo } from '../types/procurement';

const MS_PER_DAY = 86_400_000;

export function getDaysInStatus(statusUpdatedAt: string, now: number = Date.now()): number {
  const updatedMs = Date.parse(statusUpdatedAt);
  if (Number.isNaN(updatedMs)) return 0;
  return Math.max(0, Math.floor((now - updatedMs) / MS_PER_DAY));
}

export function getSlaInfo(
  status: RequestStatus,
  statusUpdatedAt: string,
  now: number = Date.now()
): SlaInfo {
  const days = getDaysInStatus(statusUpdatedAt, now);
  const rule = SLA_RULES[status];
  if (!rule) {
    return { days, level: 'none' };
  }

  if (days > rule.dangerAfterDays) {
    return { days, level: 'danger', hint: rule.dangerHint };
  }
  if (days > rule.warningAfterDays) {
    return { days, level: 'warning', hint: rule.warningHint };
  }
  return { days, level: 'none' };
}

export function isRequestOverdue(request: ProcurementRequest, now: number = Date.now()): boolean {
  const sla = getSlaInfo(request.status, request.statusUpdatedAt, now);
  return sla.level === 'warning' || sla.level === 'danger';
}
