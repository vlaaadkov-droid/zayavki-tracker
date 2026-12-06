import type { OrgRole, RequestUrgency } from '../types/procurement';

export const ORG_ROLE_ORDER: readonly OrgRole[] = [
  'admin',
  'director',
  'buyer',
  'initiator',
] as const;

export const ORG_ROLE_META: Record<
  OrgRole,
  {
    label: string;
    shortLabel: string;
    description: string;
    badgeClass: string;
  }
> = {
  admin: {
    label: 'Администратор',
    shortLabel: 'Админ',
    description: 'Управление сотрудниками, приглашениями, площадками и всеми заявками компании.',
    badgeClass:
      'bg-[#AF52DE]/14 text-[#7D22A8] dark:bg-[#BF5AF2]/20 dark:text-[#DA8FFF]',
  },
  director: {
    label: 'Руководитель',
    shortLabel: 'Руководитель',
    description: 'Видит все заявки компании, проверяет счета, суммы и согласует закупки.',
    badgeClass:
      'bg-[#007AFF]/14 text-[#0058B8] dark:bg-[#0A84FF]/22 dark:text-[#64D2FF]',
  },
  buyer: {
    label: 'Снабженец',
    shortLabel: 'Снабженец',
    description: 'Видит очередь заявок всех площадок, берёт в работу, крепит счета и отправляет на согласование.',
    badgeClass:
      'bg-[#34C759]/15 text-[#1B7A34] dark:bg-[#30D158]/20 dark:text-[#30D158]',
  },
  initiator: {
    label: 'Сотрудник площадки',
    shortLabel: 'Площадка',
    description: 'Создаёт заявки по своей площадке и отмечает фактическую приёмку позиций.',
    badgeClass:
      'bg-slate-900/[0.08] text-[#3A3A3C] dark:bg-white/[0.12] dark:text-[#E5E5EA]',
  },
};

export const PUBLIC_ADMIN_ROLE_BADGE_CLASS =
  'bg-[#0062CC]/10 text-[#0058B8] dark:bg-[#0A84FF]/18 dark:text-[#64D2FF]';

export const DEFAULT_ADMIN_PUBLIC_ROLE_LABEL = 'Инженер КИПиА';

/**
 * Публичное название роли администратора, видимое остальным сотрудникам компании.
 * По умолчанию используется должность «Инженер КИПиА» (либо вручную указанная должность),
 * чтобы не раскрывать административные права другим участникам.
 */
export function getPublicAdminRoleLabel(position?: string | null): string {
  const clean = (position ?? '').trim();
  const lower = clean.toLowerCase();
  if (
    !clean ||
    lower === 'администратор' ||
    lower === 'админ' ||
    lower === 'руководитель / администратор'
  ) {
    return DEFAULT_ADMIN_PUBLIC_ROLE_LABEL;
  }
  return clean;
}

export function getPublicMemberRoleLabel(
  role: OrgRole,
  position?: string | null
): string {
  if (role === 'admin') {
    return getPublicAdminRoleLabel(position);
  }
  return ORG_ROLE_META[role]?.label ?? role;
}

export function getPublicMemberRoleShortLabel(
  role: OrgRole,
  position?: string | null
): string {
  if (role === 'admin') {
    return getPublicAdminRoleLabel(position);
  }
  return ORG_ROLE_META[role]?.shortLabel ?? role;
}

export const REQUEST_URGENCY_ORDER: readonly RequestUrgency[] = [
  'emergency',
  'urgent',
  'normal',
] as const;

export const URGENCY_WEIGHT: Record<RequestUrgency, number> = {
  emergency: 0,
  urgent: 1,
  normal: 2,
};

export const URGENCY_META: Record<
  RequestUrgency,
  {
    label: string;
    shortLabel: string;
    description: string;
    badgeClass: string;
    dotClass: string;
  }
> = {
  emergency: {
    label: 'Аварийная (остановка)',
    shortLabel: 'Авария',
    description: 'Стоит оборудование или птичник — закрепляется вверху списка',
    badgeClass:
      'border border-[#FF3B30]/30 bg-[#FF3B30]/12 text-[#C41E14] dark:border-[#FF453A]/35 dark:bg-[#FF453A]/20 dark:text-[#FF6961]',
    dotClass: 'bg-[#FF3B30] dark:bg-[#FF453A]',
  },
  urgent: {
    label: 'Срочная',
    shortLabel: 'Срочная',
    description: 'Подготовка к посадке или риск простоя',
    badgeClass:
      'border border-[#FF9500]/30 bg-[#FF9500]/12 text-[#B25000] dark:border-[#FF9F0A]/35 dark:bg-[#FF9F0A]/20 dark:text-[#FFD60A]',
    dotClass: 'bg-[#FF9500] dark:bg-[#FF9F0A]',
  },
  normal: {
    label: 'Плановая',
    shortLabel: 'Плановая',
    description: 'Регламентная закупка, ЗИП или пополнение склада',
    badgeClass:
      'border border-slate-300 bg-slate-100 text-[#334155] dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#CBD5E1]',
    dotClass: 'bg-slate-500 dark:bg-zinc-500',
  },
};
