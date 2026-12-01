import type { RequestStatus } from '../types/procurement';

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

export const STATUS_META: Record<RequestStatus, StatusMeta> = {
  draft: {
    label: 'Черновик',
    shortLabel: 'Черновик',
    badgeClass: NEUTRAL_PILL,
    dotClass: 'bg-zinc-400 dark:bg-zinc-500',
  },
  waiting_invoice: {
    label: 'Ждёт счёт (Антон)',
    shortLabel: 'Ждёт счёт',
    responsible: 'Антон',
    badgeClass: NEUTRAL_PILL,
    dotClass: 'bg-[#FF9500] dark:bg-[#FF9F0A]',
  },
  waiting_approval: {
    label: 'На согласовании (Руководитель)',
    shortLabel: 'Согласование',
    responsible: 'Руководитель',
    badgeClass: NEUTRAL_PILL,
    dotClass: 'bg-[#007AFF] dark:bg-[#0A84FF]',
  },
  in_delivery: {
    label: 'Согласовано / В пути',
    shortLabel: 'В пути',
    badgeClass: NEUTRAL_PILL,
    dotClass: 'bg-[#007AFF] dark:bg-[#0A84FF]',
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

export interface SlaRule {
  warningAfterDays: number;
  dangerAfterDays: number;
  warningHint: string;
  dangerHint: string;
}

export const SLA_RULES: Partial<Record<RequestStatus, SlaRule>> = {
  waiting_invoice: {
    warningAfterDays: 2,
    dangerAfterDays: 4,
    warningHint: 'Счёт задерживается (> 2 дн.)',
    dangerHint: 'Пнуть Антона по счёту',
  },
  waiting_approval: {
    warningAfterDays: 1,
    dangerAfterDays: 3,
    warningHint: 'Согласование затягивается (> 1 дн.)',
    dangerHint: 'Пнуть руководителя',
  },
  in_delivery: {
    warningAfterDays: 7,
    dangerAfterDays: 14,
    warningHint: 'Доставка затягивается (> 7 дн.)',
    dangerHint: 'Уточнить доставку',
  },
};
