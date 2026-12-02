import { getSlaRules } from '../constants/statuses';
import type {
  ProcurementRequest,
  RequestStatus,
  SlaInfo,
  WorkspacePreferences,
} from '../types/procurement';
import { formatDate } from './formatters';
import { DEFAULT_WORKSPACE_PREFERENCES } from './workspacePrefs';

const MS_PER_DAY = 86_400_000;

export function getDaysInStatus(statusUpdatedAt: string, now: number = Date.now()): number {
  const updatedMs = Date.parse(statusUpdatedAt);
  if (Number.isNaN(updatedMs)) return 0;
  return Math.max(0, Math.floor((now - updatedMs) / MS_PER_DAY));
}

function getLocalDateStartMs(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

function parseExpectedDateStartMs(dateStr?: string): number | null {
  if (!dateStr) return null;
  const match = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const dt = new Date(year, month, day);
  return Number.isNaN(dt.getTime()) ? null : dt.getTime();
}

export function getSlaInfo(
  status: RequestStatus,
  statusUpdatedAt: string,
  now: number = Date.now(),
  expectedDeliveryDate?: string,
  prefs: WorkspacePreferences = DEFAULT_WORKSPACE_PREFERENCES
): SlaInfo {
  const days = getDaysInStatus(statusUpdatedAt, now);

  if ((status === 'in_delivery' || status === 'partial') && expectedDeliveryDate) {
    const expectedMs = parseExpectedDateStartMs(expectedDeliveryDate);
    if (expectedMs !== null) {
      const todayMs = getLocalDateStartMs(now);
      const overdueDays = Math.floor((todayMs - expectedMs) / MS_PER_DAY);
      const formattedDate = formatDate(expectedDeliveryDate);
      if (overdueDays <= 0) {
        return {
          days,
          level: 'none',
          hint: `Ожидается до ${formattedDate}`,
        };
      }
      if (overdueDays <= 2) {
        return {
          days: overdueDays,
          level: 'warning',
          hint: `Ожидалась ${formattedDate} (просрочка ${overdueDays} дн.)`,
        };
      }
      return {
        days: overdueDays,
        level: 'danger',
        hint: `Просрочка доставки с ${formattedDate} (${overdueDays} дн.)`,
      };
    }
  }

  const rule = getSlaRules(prefs)[status];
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

export function isRequestOverdue(
  request: ProcurementRequest,
  now: number = Date.now(),
  prefs: WorkspacePreferences = DEFAULT_WORKSPACE_PREFERENCES
): boolean {
  const sla = getSlaInfo(
    request.status,
    request.statusUpdatedAt,
    now,
    request.expectedDeliveryDate,
    prefs
  );
  return sla.level === 'warning' || sla.level === 'danger';
}
