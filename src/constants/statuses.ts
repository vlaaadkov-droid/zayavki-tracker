import type { RequestStatus, WorkspacePreferences } from '../types/procurement';
import { DEFAULT_WORKSPACE_PREFERENCES } from '../utils/workspacePrefs';

export const STATUS_ORDER: readonly RequestStatus[] = [
  'draft',
  'waiting_invoice',
  'waiting_approval',
  'in_delivery',
  'partial',
  'completed',
  'rejected',
] as const;

export const ACTIVE_STATUSES: readonly RequestStatus[] = [
  'draft',
  'waiting_invoice',
  'waiting_approval',
  'in_delivery',
  'partial',
] as const;

export const ARCHIVE_STATUSES: readonly RequestStatus[] = [
  'completed',
  'rejected',
] as const;

export interface StatusMeta {
  label: string;
  shortLabel: string;
  responsible?: string;
  badgeClass: string;
  dotClass: string;
}

const NEUTRAL_PILL =
  'bg-slate-900/[0.06] text-[#1C1C1E] border-slate-900/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:border-white/[0.12]';

export function buildStatusMetaMap(
  prefs: WorkspacePreferences = DEFAULT_WORKSPACE_PREFERENCES,
  isInOrganization = false
): Record<RequestStatus, StatusMeta> {
  const supplyName = prefs.supplyName.trim() || DEFAULT_WORKSPACE_PREFERENCES.supplyName;
  const directorName = prefs.directorName.trim() || DEFAULT_WORKSPACE_PREFERENCES.directorName;

  return {
    draft: {
      label: 'Черновик',
      shortLabel: 'Черновик',
      badgeClass: NEUTRAL_PILL,
      dotClass: 'bg-zinc-400 dark:bg-zinc-500',
    },
    waiting_invoice: {
      label: isInOrganization ? 'У снабженца (ждём счёт)' : `Жду счёт (${supplyName})`,
      shortLabel: isInOrganization ? 'У снабженца' : 'Жду счёт',
      responsible: isInOrganization ? undefined : supplyName,
      badgeClass: NEUTRAL_PILL,
      dotClass: 'bg-[#FF9500] dark:bg-[#FF9F0A]',
    },
    waiting_approval: {
      label: isInOrganization
        ? 'На согласовании у руководителя'
        : `На согласовании (${directorName})`,
      shortLabel: 'Согласование',
      responsible: isInOrganization ? undefined : directorName,
      badgeClass: NEUTRAL_PILL,
      dotClass: 'bg-[#007AFF] dark:bg-[#0A84FF]',
    },
    in_delivery: {
      label: 'Согласовано / В пути',
      shortLabel: 'В пути',
      badgeClass:
        'bg-[#FFCC00]/18 text-[#8C6500] border-[#FFCC00]/45 dark:bg-[#FFD60A]/18 dark:text-[#FFD60A] dark:border-[#FFD60A]/35',
      dotClass: 'bg-[#E5A400] dark:bg-[#FFD60A]',
    },
    partial: {
      label: 'Частично получено',
      shortLabel: 'Частично',
      badgeClass: NEUTRAL_PILL,
      dotClass: 'bg-[#007AFF] dark:bg-[#0A84FF]',
    },
    completed: {
      label: 'Закрыто',
      shortLabel: 'Закрыто',
      badgeClass: NEUTRAL_PILL,
      dotClass: 'bg-[#34C759] dark:bg-[#30D158]',
    },
    rejected: {
      label: 'Отклонено',
      shortLabel: 'Отклонено',
      badgeClass: NEUTRAL_PILL,
      dotClass: 'bg-[#FF3B30] dark:bg-[#FF453A]',
    },
  };
}

export function getStatusMeta(
  status: RequestStatus,
  prefs: WorkspacePreferences = DEFAULT_WORKSPACE_PREFERENCES,
  isInOrganization = false
): StatusMeta {
  return buildStatusMetaMap(prefs, isInOrganization)[status];
}

export const STATUS_META: Record<RequestStatus, StatusMeta> = buildStatusMetaMap(
  DEFAULT_WORKSPACE_PREFERENCES
);

export interface SlaRule {
  warningAfterDays: number;
  dangerAfterDays: number;
  warningHint: string;
  dangerHint: string;
}

export function getSlaRules(
  prefs: WorkspacePreferences = DEFAULT_WORKSPACE_PREFERENCES
): Partial<Record<RequestStatus, SlaRule>> {
  const supplyName = prefs.supplyName.trim() || DEFAULT_WORKSPACE_PREFERENCES.supplyName;
  const directorName = (
    prefs.directorName.trim() || DEFAULT_WORKSPACE_PREFERENCES.directorName
  ).toLowerCase();

  return {
    waiting_invoice: {
      warningAfterDays: prefs.slaWaitingInvoiceWarn,
      dangerAfterDays: prefs.slaWaitingInvoiceDanger,
      warningHint: `Счёт задерживается (> ${prefs.slaWaitingInvoiceWarn} дн.)`,
      dangerHint: `Напомнить: ${supplyName} (счёт)`,
    },
    waiting_approval: {
      warningAfterDays: prefs.slaWaitingApprovalWarn,
      dangerAfterDays: prefs.slaWaitingApprovalDanger,
      warningHint: `Согласование затягивается (> ${prefs.slaWaitingApprovalWarn} дн.)`,
      dangerHint: `Напомнить (${directorName})`,
    },
    in_delivery: {
      warningAfterDays: prefs.slaInDeliveryWarn,
      dangerAfterDays: prefs.slaInDeliveryDanger,
      warningHint: `Доставка затягивается (> ${prefs.slaInDeliveryWarn} дн.)`,
      dangerHint: 'Уточнить доставку',
    },
  };
}

export const SLA_RULES: Partial<Record<RequestStatus, SlaRule>> = getSlaRules(
  DEFAULT_WORKSPACE_PREFERENCES
);
