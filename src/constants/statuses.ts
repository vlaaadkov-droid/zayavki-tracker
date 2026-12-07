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
  'bg-slate-50/90 text-[#0F172A] border-[#2563EB]/[0.16] dark:bg-white/[0.06] dark:text-[#E2E8F0] dark:border-white/[0.12]';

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
      dotClass: 'bg-slate-500 dark:bg-zinc-500',
    },
    waiting_invoice: {
      label: isInOrganization ? 'В отделе закупок' : `Жду счёт (${supplyName})`,
      shortLabel: isInOrganization ? 'Отдел закупок' : 'Жду счёт',
      responsible: isInOrganization ? undefined : supplyName,
      badgeClass: NEUTRAL_PILL,
      dotClass: 'bg-[#EA580C] dark:bg-[#FF9F0A]',
    },
    waiting_approval: {
      label: isInOrganization
        ? 'На согласовании'
        : `На согласовании (${directorName})`,
      shortLabel: 'На согласовании',
      responsible: isInOrganization ? undefined : directorName,
      badgeClass: NEUTRAL_PILL,
      dotClass: 'bg-[#0062CC] dark:bg-[#0A84FF]',
    },
    in_delivery: {
      label: 'Согласовано / В пути',
      shortLabel: 'В пути',
      badgeClass: NEUTRAL_PILL,
      dotClass: 'bg-[#8B5CF6] dark:bg-[#A78BFA]',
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

/**
 * Номер шага (0..5) в 5-шаговой цепочке закупки для мини-прогрессбара «Тихого хрусталя».
 */
export function getStatusProgressStep(status: RequestStatus): number {
  switch (status) {
    case 'draft':
      return 1;
    case 'waiting_invoice':
      return 2;
    case 'waiting_approval':
      return 3;
    case 'in_delivery':
    case 'partial':
      return 4;
    case 'completed':
      return 5;
    case 'rejected':
    default:
      return 0;
  }
}

export type PipelineStageKey = 'initiator' | 'supply' | 'director' | 'receiving';

export interface PipelineStageMeta {
  key: PipelineStageKey;
  title: string;
  subtitle: string;
  dotClass: string;
}

export const PIPELINE_STAGES: readonly PipelineStageMeta[] = [
  {
    key: 'initiator',
    title: 'От инициатора',
    subtitle: 'черновики и подготовка',
    dotClass: 'bg-slate-400 dark:bg-slate-400',
  },
  {
    key: 'supply',
    title: 'Отдел закупок',
    subtitle: 'счета и сверка',
    dotClass: 'bg-[#F59E0B] dark:bg-[#FF9F0A]',
  },
  {
    key: 'director',
    title: 'У руководителя',
    subtitle: 'согласование и оплата',
    dotClass: 'bg-[#0062CC] dark:bg-[#0A84FF]',
  },
  {
    key: 'receiving',
    title: 'Приёмка и архив',
    subtitle: 'в пути, приход, закрыто',
    dotClass: 'bg-[#34C759] dark:bg-[#30D158]',
  },
] as const;

export function getPipelineStageKey(status: RequestStatus): PipelineStageKey {
  if (status === 'draft') return 'initiator';
  if (status === 'waiting_invoice') return 'supply';
  if (status === 'waiting_approval') return 'director';
  return 'receiving';
}
