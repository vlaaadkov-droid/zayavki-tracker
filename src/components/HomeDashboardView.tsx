import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  Layers,
  MessageSquare,
  PackageCheck,
  Plus,
  ShieldCheck,
  Sparkles,
  Truck,
  Upload,
  Wallet,
} from 'lucide-react';
import { useMemo, useState, type DragEvent } from 'react';
import { ORG_ROLE_META } from '../constants/organization';
import { useWorkspacePrefs } from '../contexts/WorkspacePrefsContext';
import type {
  AppNotification,
  CatalogItem,
  Organization,
  OrganizationMember,
  OrganizationSite,
  OrganizationWorkshop,
  ProcurementRequest,
  RequestComment,
  RequestStatus,
  SiteBudget,
} from '../types/procurement';
import { formatCurrency, formatDateTime } from '../utils/formatters';
import {
  buildHomeDashboardStats,
  HOME_PERIOD_OPTIONS,
  type HomePeriodFilter,
  type HomeRoleFocus,
} from '../utils/homeDashboardStats';
import { CustomSelect } from './CustomSelect';

interface HomeDashboardViewProps {
  requests: ProcurementRequest[];
  sites: OrganizationSite[];
  workshops: OrganizationWorkshop[];
  catalogItems: CatalogItem[];
  siteBudgets: SiteBudget[];
  siteBudgetsByMonth: Record<string, SiteBudget[]>;
  notifications: AppNotification[];
  messages?: RequestComment[];
  organization: Organization | null;
  membership: OrganizationMember | null;
  userDisplayName: string;
  canViewBudgets: boolean;
  onOpenRequest: (requestId: string) => void;
  onOpenSiteRequests: (siteId: string) => void;
  onOpenStageRequests: (status: RequestStatus) => void;
  onOpenBudgets: () => void;
  onOpenApprovals: () => void;
  onExcelFile: (file: File) => void;
  onTriggerExcelUpload: () => void;
  onOpenQuickDraft: () => void;
  onDownloadTemplate: () => void;
  onLoadDemoData: () => void;
  onOpenNotificationTarget: (notification: AppNotification) => void;
}

const ROLE_PREVIEW_OPTIONS: ReadonlyArray<{
  id: HomeRoleFocus;
  label: string;
}> = [
  { id: 'admin', label: 'Командный центр' },
  { id: 'director', label: 'Руководитель' },
  { id: 'buyer', label: 'Снабжение' },
  { id: 'initiator', label: 'Инженер' },
];

function getDefaultFocusForRole(role?: OrganizationMember['role'] | null): HomeRoleFocus {
  if (role === 'director' || role === 'buyer' || role === 'initiator' || role === 'admin') {
    return role;
  }
  return 'admin';
}

export function HomeDashboardView({
  requests,
  sites,
  workshops,
  catalogItems,
  siteBudgets,
  siteBudgetsByMonth,
  notifications,
  messages = [],
  organization,
  membership,
  userDisplayName,
  canViewBudgets,
  onOpenRequest,
  onOpenSiteRequests,
  onOpenStageRequests,
  onOpenBudgets,
  onOpenApprovals,
  onExcelFile,
  onTriggerExcelUpload,
  onOpenQuickDraft,
  onDownloadTemplate,
  onLoadDemoData,
  onOpenNotificationTarget,
}: HomeDashboardViewProps) {
  const prefs = useWorkspacePrefs();
  const [period, setPeriod] = useState<HomePeriodFilter>('current_month');
  const [adminFocusOverride, setAdminFocusOverride] = useState<HomeRoleFocus | null>(null);
  const [isDraggingExcel, setIsDraggingExcel] = useState(false);

  const isAdminUser = !organization || membership?.role === 'admin';
  const effectiveFocus: HomeRoleFocus = isAdminUser
    ? (adminFocusOverride ?? 'admin')
    : getDefaultFocusForRole(membership?.role);

  const stats = useMemo(
    () =>
      buildHomeDashboardStats({
        requests,
        sites,
        workshops,
        catalogItems,
        siteBudgets,
        siteBudgetsByMonth,
        notifications,
        messages,
        period,
        roleFocus: effectiveFocus,
        isInOrganization: Boolean(organization),
        prefs,
      }),
    [
      catalogItems,
      effectiveFocus,
      messages,
      notifications,
      organization,
      period,
      prefs,
      requests,
      siteBudgets,
      siteBudgetsByMonth,
      sites,
      workshops,
    ]
  );

  const handleDropExcel = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingExcel(false);
    const file = e.dataTransfer.files?.[0];
    if (file && /\.(xlsx|xls)$/i.test(file.name)) {
      onExcelFile(file);
    }
  };

  const roleBadgeLabel = membership?.role
    ? ORG_ROLE_META[membership.role]?.label
    : 'Личное пространство';
  const positionLabel = membership?.position?.trim();

  const kpiCards =
    effectiveFocus === 'director' || effectiveFocus === 'admin'
      ? [
          {
            id: 'fact',
            title: stats.totalLimit > 0 ? 'Освоено (Факт)' : 'В пути и закрыто',
            value: formatCurrency(stats.totalFact),
            subtitle:
              stats.totalLimit > 0
                ? `${stats.totalPercentUsed}% от лимита ${formatCurrency(stats.totalLimit)}`
                : `Лимит площадок не задан`,
            tone: 'emerald' as const,
            icon: Wallet,
            onClick: () => (canViewBudgets ? onOpenBudgets() : onOpenStageRequests('completed')),
          },
          {
            id: 'reserve',
            title: 'На согласовании (Резерв)',
            value: formatCurrency(stats.waitingApprovalAmount),
            subtitle: `${stats.waitingApprovalCount} заявок ждут решения`,
            tone: 'amber' as const,
            icon: ShieldCheck,
            onClick: () =>
              organization ? onOpenApprovals() : onOpenStageRequests('waiting_approval'),
          },
          {
            id: 'delivery',
            title: 'В пути / Оплачено',
            value: formatCurrency(stats.inDeliveryAmount + stats.partialAmount),
            subtitle: `Закрыто в срок: ${stats.onTimePercent}%`,
            tone: 'blue' as const,
            icon: Truck,
            onClick: () => onOpenStageRequests('in_delivery'),
          },
          {
            id: 'risk',
            title: 'Задержки и перерасход',
            value: `${stats.overdueCount + stats.totalOverrunCount}`,
            subtitle:
              stats.totalOverrunCount > 0
                ? `Просрочек: ${stats.overdueCount} · Перерасход: ${stats.totalOverrunCount}`
                : stats.overdueCount > 0
                  ? `Превышен срок этапа: ${stats.overdueCount}`
                  : 'Отклонений нет',
            tone: stats.overdueCount + stats.totalOverrunCount > 0 ? ('coral' as const) : ('blue' as const),
            icon: AlertTriangle,
            onClick: () => onOpenStageRequests('waiting_invoice'),
          },
        ]
      : [
          {
            id: 'in_work',
            title: 'Заявки в работе',
            value: `${stats.inWorkCount}`,
            subtitle: `На сумму ${formatCurrency(stats.inWorkAmount)}`,
            tone: 'blue' as const,
            icon: Layers,
            onClick: () => onOpenStageRequests('waiting_invoice'),
          },
          {
            id: 'waiting',
            title: effectiveFocus === 'buyer' ? 'Ждут счёт от поставщика' : 'Ждут счёт / На согласовании',
            value: `${
              effectiveFocus === 'buyer'
                ? stats.waitingInvoiceCount
                : stats.waitingInvoiceCount + stats.waitingApprovalCount
            }`,
            subtitle:
              effectiveFocus === 'buyer'
                ? `На сумму ${formatCurrency(stats.waitingInvoiceAmount)}`
                : `Счёт: ${stats.waitingInvoiceCount} · Виза: ${stats.waitingApprovalCount}`,
            tone: 'amber' as const,
            icon: FileText,
            onClick: () => onOpenStageRequests('waiting_invoice'),
          },
          {
            id: 'partial',
            title: effectiveFocus === 'buyer' ? 'Согласовано · В пути' : 'Частичный приход',
            value: `${
              effectiveFocus === 'buyer' ? stats.inDeliveryCount : stats.partialCount
            }`,
            subtitle:
              effectiveFocus === 'buyer'
                ? `Ожидаем поставку (${formatCurrency(stats.inDeliveryAmount)})`
                : 'Требуется приёмка остатка',
            tone: 'emerald' as const,
            icon: effectiveFocus === 'buyer' ? Truck : PackageCheck,
            onClick: () =>
              onOpenStageRequests(effectiveFocus === 'buyer' ? 'in_delivery' : 'partial'),
          },
          {
            id: 'overdue',
            title: 'Превышен срок этапа',
            value: `${stats.overdueCount}`,
            subtitle:
              stats.overdueCount > 0 ? 'Требуется ускорение по срокам' : 'Все заявки в нормативе',
            tone: stats.overdueCount > 0 ? ('coral' as const) : ('blue' as const),
            icon: Clock,
            onClick: () => onOpenStageRequests('waiting_invoice'),
          },
        ];

  const toneGlowMap = {
    blue: 'bg-[#0062CC]/[0.10] dark:bg-[#0A84FF]/[0.16]',
    amber: 'bg-[#F59E0B]/[0.10] dark:bg-[#FBBF24]/[0.15]',
    emerald: 'bg-[#34C759]/[0.10] dark:bg-[#30D158]/[0.15]',
    coral: 'bg-[#FF3B30]/[0.10] dark:bg-[#FF453A]/[0.16]',
  } as const;

  const toneIconMap = {
    blue: 'text-[#0062CC] dark:text-[#64D2FF]',
    amber: 'text-[#B25000] dark:text-[#FFD60A]',
    emerald: 'text-[#1B7A34] dark:text-[#30D158]',
    coral: 'text-[#FF3B30] dark:text-[#FF453A]',
  } as const;

  const isDatabaseEmpty = requests.length === 0;

  return (
    <section aria-label="Главная — командный центр" className="space-y-4">
      {/* 2.1. Шапка приветствия и управление видом */}
      <div className="ios-card flex flex-col gap-3 rounded-3xl p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-bold tracking-tight text-[#0F172A] sm:text-lg dark:text-[#F5F5F7]">
              Добро пожаловать, {userDisplayName}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {organization && (
              <span className="inline-flex items-center gap-1 rounded-full border border-slate-900/[0.12] bg-slate-900/[0.04] px-2.5 py-0.5 font-medium text-[#1E293B] dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7]">
                <Building2 className="h-3 w-3 text-[#0062CC] dark:text-[#64D2FF]" />
                {organization.name}
              </span>
            )}
            <span className="inline-flex items-center rounded-full border border-[#0062CC]/25 bg-[#0062CC]/10 px-2.5 py-0.5 font-semibold text-[#0062CC] dark:border-[#0A84FF]/35 dark:bg-[#0A84FF]/20 dark:text-[#64D2FF]">
              {roleBadgeLabel}
            </span>
            {positionLabel && (
              <span className="inline-flex items-center rounded-full border border-slate-900/[0.1] bg-white/70 px-2.5 py-0.5 font-medium text-[#475569] dark:border-white/[0.1] dark:bg-white/[0.06] dark:text-[#CBD5E1]">
                {positionLabel}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdminUser && (
            <div className="inline-flex max-w-full overflow-x-auto rounded-full border border-slate-900/[0.12] bg-slate-900/[0.04] p-1 dark:border-white/[0.12] dark:bg-white/[0.06]">
              {ROLE_PREVIEW_OPTIONS.map((opt) => {
                const active = effectiveFocus === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setAdminFocusOverride(opt.id)}
                    className={`ios-pill-btn whitespace-nowrap rounded-full px-2.5 py-1 text-xs transition ${
                      active
                        ? 'bg-white font-semibold text-[#0F172A] shadow-xs dark:bg-white/[0.16] dark:text-[#F5F5F7]'
                        : 'font-medium text-[#475569] hover:text-[#0F172A] dark:text-[#CBD5E1] dark:hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          )}

          <div className="min-w-[165px]">
            <CustomSelect<HomePeriodFilter>
              value={period}
              onChange={setPeriod}
              ariaLabel="Период аналитики"
              variant="pill"
              align="right"
              options={HOME_PERIOD_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
            />
          </div>
        </div>
      </div>

      {/* 2.4. Состояние пустой базы (когда в компании 0 заявок) */}
      {isDatabaseEmpty ? (
        <div className="ios-card rounded-3xl p-5 sm:p-7">
          <div className="mx-auto max-w-2xl text-center">
            <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0062CC]/12 text-[#0062CC] dark:bg-[#0A84FF]/20 dark:text-[#64D2FF]">
              <Sparkles className="h-6 w-6" />
            </div>
            <h3 className="mt-3 text-lg font-bold text-[#0F172A] dark:text-[#F5F5F7]">
              Рабочее пространство готово к запуску
            </h3>
            <p className="mt-1 text-xs sm:text-sm text-[#475569] dark:text-[#CBD5E1]">
              Загрузите первую заявку из Excel, настройте лимиты площадок или добавьте демонстрационные заявки — аналитика и графики построятся автоматически.
            </p>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <button
              type="button"
              onClick={onTriggerExcelUpload}
              className="ios-card flex flex-col items-start gap-2 rounded-2xl p-4 text-left transition hover:border-[#0062CC]/40"
            >
              <FileSpreadsheet className="h-5 w-5 text-[#0062CC] dark:text-[#64D2FF]" />
              <div className="text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                1. Загрузить заявку из Excel
              </div>
              <p className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                Импорт позиций, артикулов и ссылок из файла .xlsx
              </p>
            </button>

            <button
              type="button"
              onClick={canViewBudgets ? onOpenBudgets : onOpenQuickDraft}
              className="ios-card flex flex-col items-start gap-2 rounded-2xl p-4 text-left transition hover:border-[#0062CC]/40"
            >
              <Wallet className="h-5 w-5 text-[#1B7A34] dark:text-[#30D158]" />
              <div className="text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                {canViewBudgets ? '2. Настроить лимиты площадок' : '2. Создать заявку вручную'}
              </div>
              <p className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                {canViewBudgets
                  ? 'Задайте бюджеты по площадкам на текущий месяц'
                  : 'Внесите позиции прямо в форме приложения'}
              </p>
            </button>

            <button
              type="button"
              onClick={onLoadDemoData}
              className="ios-card flex flex-col items-start gap-2 rounded-2xl p-4 text-left transition hover:border-[#0062CC]/40"
            >
              <Sparkles className="h-5 w-5 text-[#B25000] dark:text-[#FFD60A]" />
              <div className="text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                3. Загрузить 4 демо-заявки
              </div>
              <p className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                Посмотрите работу дашборда и графиков на готовом примере
              </p>
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* 2.2. Верхний ряд: 4 ключевые карточки метрик (KPI) */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {kpiCards.map((card) => {
              const Icon = card.icon;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={card.onClick}
                  className="ios-card group relative flex flex-col justify-between overflow-hidden rounded-2xl p-4 text-left transition hover:border-[#0062CC]/35"
                >
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none absolute -top-6 -right-6 h-24 w-24 rounded-full blur-2xl ${toneGlowMap[card.tone]}`}
                  />
                  <div className="relative z-10 flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                      {card.title}
                    </span>
                    <Icon className={`h-4 w-4 shrink-0 ${toneIconMap[card.tone]}`} />
                  </div>
                  <div className="relative z-10 mt-2 text-2xl font-bold tracking-tight tabular-nums text-[#0F172A] dark:text-[#F5F5F7]">
                    {card.value}
                  </div>
                  <div className="relative z-10 mt-1 text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                    {card.subtitle}
                  </div>
                </button>
              );
            })}
          </div>

          {/* 2.3. Центральная сетка виджетов (12 колонок на ПК, 1 колонка на смартфоне) */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Виджет 1: Контроль лимитов площадок (SVG-кольца) */}
            <div className="ios-card flex flex-col justify-between rounded-3xl p-4 sm:p-5 lg:col-span-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Wallet className="h-4 w-4 text-[#0062CC] dark:text-[#64D2FF]" />
                  <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                    Контроль лимитов площадок
                  </h3>
                </div>
                {canViewBudgets && (
                  <button
                    type="button"
                    onClick={onOpenBudgets}
                    className="inline-flex items-center gap-1 rounded-full border border-slate-900/[0.12] bg-white/70 px-3 py-1 text-xs font-medium text-[#0062CC] transition hover:bg-white dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#64D2FF] dark:hover:bg-white/[0.14]"
                  >
                    <span>Настроить лимиты</span>
                    <ArrowRight className="h-3 w-3" />
                  </button>
                )}
              </div>

              {stats.siteMetrics.length === 0 ? (
                <div className="mt-4 rounded-2xl border border-dashed border-slate-900/[0.12] p-4 text-center text-xs text-[#475569] dark:border-white/[0.12] dark:text-[#CBD5E1]">
                  Площадки ещё не добавлены. Добавьте их во вкладке «Компания», чтобы видеть аналитику по объектам.
                </div>
              ) : (
                <div className="mt-3 space-y-2.5">
                  {stats.siteMetrics.map((site) => {
                    const hasLimit = site.limit > 0;
                    const clampedPct = hasLimit ? Math.min(100, Math.max(0, site.percentUsed)) : 0;
                    const radius = 20;
                    const circumference = 2 * Math.PI * radius;
                    const dashOffset = circumference - (clampedPct / 100) * circumference;
                    const ringStroke = !hasLimit
                      ? '#64748B'
                      : site.overrun > 0 || site.percentUsed > 100
                        ? '#FF3B30'
                        : site.percentUsed >= 80
                          ? '#F59E0B'
                          : '#34C759';

                    return (
                      <button
                        key={site.siteId}
                        type="button"
                        onClick={() => onOpenSiteRequests(site.siteId)}
                        className="flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-900/[0.08] bg-slate-900/[0.025] px-3.5 py-2.5 text-left transition hover:border-[#0062CC]/35 hover:bg-slate-900/[0.04] dark:border-white/[0.08] dark:bg-white/[0.03] dark:hover:border-[#0A84FF]/45 dark:hover:bg-white/[0.06]"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-xs font-semibold text-[#0F172A] sm:text-[13px] dark:text-[#F5F5F7]">
                              {site.siteName}
                            </span>
                            {site.overrun > 0 && (
                              <span className="inline-flex items-center rounded-full bg-[#FF3B30]/15 px-2 py-0.5 text-[11px] font-semibold text-[#FF3B30] dark:bg-[#FF453A]/20 dark:text-[#FF6961]">
                                Перерасход +{formatCurrency(site.overrun)}
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[#475569] tabular-nums dark:text-[#CBD5E1]">
                            <span>Факт: {formatCurrency(site.fact)}</span>
                            <span>Резерв: {formatCurrency(site.reserve)}</span>
                            {hasLimit ? (
                              <span>
                                Остаток: {formatCurrency(site.remaining)} из {formatCurrency(site.limit)}
                              </span>
                            ) : (
                              <span className="text-[#64748B] dark:text-[#94A3B8]">
                                Лимит не задан
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="relative flex h-12 w-12 shrink-0 items-center justify-center">
                          <svg viewBox="0 0 48 48" className="h-12 w-12 -rotate-90">
                            <circle
                              cx="24"
                              cy="24"
                              r={radius}
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="4.5"
                              className="text-slate-900/[0.1] dark:text-white/[0.1]"
                            />
                            {hasLimit && (
                              <circle
                                cx="24"
                                cy="24"
                                r={radius}
                                fill="none"
                                stroke={ringStroke}
                                strokeWidth="4.5"
                                strokeLinecap="round"
                                strokeDasharray={circumference}
                                strokeDashoffset={dashOffset}
                                style={{ transition: 'stroke-dashoffset 500ms ease' }}
                              />
                            )}
                          </svg>
                          <span className="absolute text-[10px] font-bold tabular-nums text-[#0F172A] dark:text-[#F5F5F7]">
                            {hasLimit ? `${site.percentUsed}%` : '—'}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Виджет 2: Очередь согласования (для director) ИЛИ Быстрый запуск Excel (для остальных) */}
            {effectiveFocus === 'director' ? (
              <div className="ios-card flex flex-col justify-between rounded-3xl p-4 sm:p-5 lg:col-span-6">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-[#B25000] dark:text-[#FFD60A]" />
                    <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                      Очередь согласования счетов ({stats.waitingApprovalCount})
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenApprovals}
                    className="text-xs font-medium text-[#0062CC] hover:underline dark:text-[#64D2FF]"
                  >
                    Открыть все →
                  </button>
                </div>

                {stats.approvalQueue.length === 0 ? (
                  <div className="mt-4 flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-900/[0.12] p-6 text-center dark:border-white/[0.12]">
                    <CheckCircle2 className="h-7 w-7 text-[#34C759] dark:text-[#30D158]" />
                    <p className="mt-2 text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                      Нет счетов, ожидающих согласования.
                    </p>
                  </div>
                ) : (
                  <div className="mt-3 space-y-2">
                    {stats.approvalQueue.map((item) => (
                      <div
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-900/[0.08] bg-slate-900/[0.025] px-3.5 py-2.5 dark:border-white/[0.08] dark:bg-white/[0.03]"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5 text-xs">
                            <span className="font-mono text-[#64748B] dark:text-[#94A3B8]">
                              {item.requestCode}
                            </span>
                            <span className="truncate font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                              {item.title}
                            </span>
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[#475569] dark:text-[#CBD5E1]">
                            <span className="font-semibold tabular-nums text-[#0F172A] dark:text-[#F5F5F7]">
                              {formatCurrency(item.amount)}
                            </span>
                            {item.siteName && <span>· {item.siteName}</span>}
                            <span
                              className={
                                item.reasonTone === 'danger'
                                  ? 'font-semibold text-[#FF3B30] dark:text-[#FF6961]'
                                  : 'text-[#B25000] dark:text-[#FFD60A]'
                              }
                            >
                              {item.reasonLabel}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpenRequest(item.requestId)}
                          className="ios-btn-blue rounded-full px-3 py-1.5 text-xs"
                        >
                          Согласовать
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="ios-card flex flex-col justify-between rounded-3xl p-4 sm:p-5 lg:col-span-6">
                <div className="flex items-center gap-2">
                  <FileSpreadsheet className="h-4 w-4 text-[#0062CC] dark:text-[#64D2FF]" />
                  <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                    Быстрый запуск и импорт Excel
                  </h3>
                </div>

                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDraggingExcel(true);
                  }}
                  onDragLeave={() => setIsDraggingExcel(false)}
                  onDrop={handleDropExcel}
                  onClick={onTriggerExcelUpload}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onTriggerExcelUpload();
                    }
                  }}
                  className={`mt-3 flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed px-4 py-6 text-center transition ${
                    isDraggingExcel
                      ? 'border-[#0062CC] bg-[#0062CC]/10 dark:border-[#0A84FF] dark:bg-[#0A84FF]/15'
                      : 'border-slate-900/[0.16] bg-slate-900/[0.02] hover:border-[#0062CC]/45 hover:bg-slate-900/[0.04] dark:border-white/[0.14] dark:bg-white/[0.02] dark:hover:border-[#0A84FF]/50'
                  }`}
                >
                  <Upload className="h-6 w-6 text-[#0062CC] dark:text-[#64D2FF]" />
                  <p className="mt-2 text-xs font-semibold text-[#0F172A] sm:text-[13px] dark:text-[#F5F5F7]">
                    Перетащите .xlsx заявку сюда или нажмите для выбора
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#475569] dark:text-[#CBD5E1]">
                    Автоматически извлекаются позиции, артикулы, ссылки и суммы
                  </p>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={onTriggerExcelUpload}
                    className="ios-btn-blue inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    <span>Выбрать .xlsx</span>
                  </button>
                  <button
                    type="button"
                    onClick={onOpenQuickDraft}
                    className="ios-pill-btn inline-flex items-center gap-1.5 rounded-full border border-slate-900/[0.12] bg-white px-3.5 py-1.5 text-xs font-medium text-[#0F172A] hover:bg-slate-50 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Создать заявку вручную</span>
                  </button>
                  <button
                    type="button"
                    onClick={onDownloadTemplate}
                    className="ios-pill-btn inline-flex items-center gap-1.5 rounded-full border border-slate-900/[0.12] bg-white px-3.5 py-1.5 text-xs font-medium text-[#475569] hover:bg-slate-50 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#CBD5E1] dark:hover:bg-white/[0.14]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Скачать шаблон .xlsx</span>
                  </button>
                </div>
              </div>
            )}

            {/* Виджет 3: Требует решения прямо сейчас (Оперативный радар) */}
            <div className="ios-card rounded-3xl p-4 sm:p-5 lg:col-span-7">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-[#FF9500] dark:text-[#FFD60A]" />
                  <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                    Требует решения прямо сейчас
                  </h3>
                </div>
                <span className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                  {stats.attentionTasks.length} задач
                </span>
              </div>

              {stats.attentionTasks.length === 0 ? (
                <div className="mt-4 flex items-center gap-2 rounded-2xl border border-dashed border-slate-900/[0.12] p-4 text-xs text-[#475569] dark:border-white/[0.12] dark:text-[#CBD5E1]">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[#34C759] dark:text-[#30D158]" />
                  <span>Срочных задач и просрочек по выбранному фокусу нет.</span>
                </div>
              ) : (
                <div className="mt-3 space-y-2">
                  {stats.attentionTasks.map((task) => {
                    const badgeClass =
                      task.reasonTone === 'danger'
                        ? 'bg-[#FF3B30]/12 text-[#FF3B30] dark:bg-[#FF453A]/20 dark:text-[#FF6961]'
                        : task.reasonTone === 'warning'
                          ? 'bg-[#F59E0B]/15 text-[#B25000] dark:bg-[#FBBF24]/20 dark:text-[#FFD60A]'
                          : 'bg-[#0062CC]/12 text-[#0062CC] dark:bg-[#0A84FF]/20 dark:text-[#64D2FF]';

                    return (
                      <div
                        key={task.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-900/[0.08] bg-slate-900/[0.025] px-3.5 py-2.5 dark:border-white/[0.08] dark:bg-white/[0.03]"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5 text-xs">
                            <span className="font-mono text-[#64748B] dark:text-[#94A3B8]">
                              {task.requestCode}
                            </span>
                            <span className="truncate font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                              {task.title}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#475569] dark:text-[#CBD5E1]">
                            <span className={`rounded-full px-2 py-0.5 font-semibold ${badgeClass}`}>
                              {task.reasonLabel}
                            </span>
                            {task.siteName && <span>· {task.siteName}</span>}
                            {task.workshopName && <span>· {task.workshopName}</span>}
                            {task.amount > 0 && (
                              <span className="font-mono font-medium">
                                · {formatCurrency(task.amount)}
                              </span>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => onOpenRequest(task.requestId)}
                          className="ios-pill-btn rounded-full border border-[#0062CC]/30 bg-[#0062CC]/10 px-3 py-1.5 text-xs font-semibold text-[#0062CC] transition hover:bg-[#0062CC]/15 dark:border-[#0A84FF]/40 dark:bg-[#0A84FF]/20 dark:text-[#64D2FF]"
                        >
                          {task.actionLabel}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Виджет 4: Чат и последние обсуждения */}
            <div className="ios-card rounded-3xl p-4 sm:p-5 lg:col-span-5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <MessageSquare className="h-4 w-4 text-[#0062CC] dark:text-[#64D2FF]" />
                  <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                    Последние обсуждения и события
                  </h3>
                </div>
              </div>

              {stats.recentActivity.length === 0 ? (
                <div className="mt-4 rounded-2xl border border-dashed border-slate-900/[0.12] p-4 text-center text-xs text-[#475569] dark:border-white/[0.12] dark:text-[#CBD5E1]">
                  Пока нет новых сообщений и событий по заявкам.
                </div>
              ) : (
                <div className="mt-3 space-y-2">
                  {stats.recentActivity.map((act) => {
                    const matchingNotif = notifications.find((n) => n.id === act.id);
                    return (
                      <button
                        key={act.id}
                        type="button"
                        onClick={() => {
                          if (matchingNotif) {
                            onOpenNotificationTarget(matchingNotif);
                          } else if (act.requestId) {
                            onOpenRequest(act.requestId);
                          }
                        }}
                        className="flex w-full items-start justify-between gap-2 rounded-2xl border border-slate-900/[0.08] bg-slate-900/[0.025] px-3.5 py-2.5 text-left transition hover:border-[#0062CC]/35 dark:border-white/[0.08] dark:bg-white/[0.03] dark:hover:border-[#0A84FF]/45"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center gap-1.5 text-xs">
                            {act.isUnread && (
                              <span className="h-2 w-2 shrink-0 rounded-full bg-[#007AFF] dark:bg-[#0A84FF]" />
                            )}
                            <span className="truncate font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                              {act.actor}
                            </span>
                            <span className="shrink-0 font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                              {act.requestCode}
                            </span>
                          </div>
                          <p className="line-clamp-2 text-[11px] leading-relaxed text-[#475569] dark:text-[#CBD5E1]">
                            {act.text}
                          </p>
                        </div>
                        <span className="shrink-0 text-[10px] text-[#64748B] dark:text-[#94A3B8]">
                          {formatDateTime(act.createdAt)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Нижний блок аналитики (2 компактных SVG-графика) */}
            {/* Слева: План (Excel) vs Факт (Счёт) или Затраты по цехам */}
            <div className="ios-card rounded-3xl p-4 sm:p-5 lg:col-span-6">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                  {stats.planVsFact.length > 0
                    ? 'Сравнение: План (расчёт Excel) и Факт (счёт)'
                    : 'Затраты по цехам'}
                </h3>
                {stats.planVsFact.length > 0 && (
                  <div className="flex items-center gap-3 text-[11px] text-[#475569] dark:text-[#CBD5E1]">
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2 w-2 rounded-full bg-[#0A84FF]" />
                      План
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2 w-2 rounded-full bg-[#F59E0B]" />
                      Факт
                    </span>
                  </div>
                )}
              </div>

              {stats.planVsFact.length > 0 ? (
                <div className="mt-3">
                  {(() => {
                    const maxVal = Math.max(
                      1,
                      ...stats.planVsFact.flatMap((d) => [d.planAmount, d.factAmount])
                    );
                    const width = 480;
                    const height = 165;
                    const groupWidth = width / Math.max(1, stats.planVsFact.length);

                    return (
                      <svg viewBox={`0 0 ${width} ${height}`} className="h-44 w-full overflow-visible">
                        {stats.planVsFact.map((item, idx) => {
                          const xCenter = idx * groupWidth + groupWidth / 2;
                          const planH = Math.max(6, Math.round((item.planAmount / maxVal) * 115));
                          const factH = Math.max(6, Math.round((item.factAmount / maxVal) * 115));
                          return (
                            <g
                              key={item.requestId}
                              onClick={() => onOpenRequest(item.requestId)}
                              className="cursor-pointer"
                            >
                              <title>
                                {`${item.requestCode} — ${item.title}\nПлан: ${formatCurrency(item.planAmount)}\nФакт: ${formatCurrency(item.factAmount)}`}
                              </title>
                              <rect
                                x={xCenter - 16}
                                y={132 - planH}
                                width="13"
                                height={planH}
                                rx="4"
                                fill="#0A84FF"
                                fillOpacity="0.85"
                              />
                              <rect
                                x={xCenter + 3}
                                y={132 - factH}
                                width="13"
                                height={factH}
                                rx="4"
                                fill="#F59E0B"
                                fillOpacity="0.9"
                              />
                              <text
                                x={xCenter}
                                y="152"
                                textAnchor="middle"
                                className="fill-[#64748B] text-[10px] font-mono dark:fill-[#94A3B8]"
                              >
                                {item.requestCode.replace('REQ-', '')}
                              </text>
                            </g>
                          );
                        })}
                      </svg>
                    );
                  })()}
                </div>
              ) : stats.workshopSpends.length > 0 ? (
                <div className="mt-3 space-y-2.5">
                  {(() => {
                    const maxSpend = Math.max(1, ...stats.workshopSpends.map((w) => w.amount));
                    return stats.workshopSpends.map((ws) => {
                      const pct = Math.max(4, Math.round((ws.amount / maxSpend) * 100));
                      return (
                        <div key={ws.workshopId} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="truncate font-medium text-[#0F172A] dark:text-[#F5F5F7]">
                              {ws.workshopName}
                              {ws.siteName ? ` (${ws.siteName})` : ''}
                            </span>
                            <span className="font-mono font-semibold tabular-nums text-[#334155] dark:text-[#CBD5E1]">
                              {formatCurrency(ws.amount)}
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-900/[0.08] dark:bg-white/[0.1]">
                            <div
                              className="h-full rounded-full bg-[#0A84FF] transition-all duration-500"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    });
                  })()}
                </div>
              ) : (
                <div className="mt-4 rounded-2xl border border-dashed border-slate-900/[0.12] p-4 text-center text-xs text-[#475569] dark:border-white/[0.12] dark:text-[#CBD5E1]">
                  График появится после добавления счетов или привязки заявок к цехам.
                </div>
              )}
            </div>

            {/* Справа: Пульс этапов снабжения */}
            <div className="ios-card rounded-3xl p-4 sm:p-5 lg:col-span-6">
              <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                Пульс этапов снабжения
              </h3>
              <p className="mt-0.5 text-xs text-[#475569] dark:text-[#CBD5E1]">
                Нажмите на этап, чтобы открыть заявки в этом статусе
              </p>

              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
                {stats.stagePulse.map((stage) => (
                  <button
                    key={stage.status}
                    type="button"
                    onClick={() => onOpenStageRequests(stage.status)}
                    className="flex flex-col justify-between rounded-2xl border border-slate-900/[0.08] bg-slate-900/[0.025] p-3 text-left transition hover:border-[#0062CC]/40 hover:bg-slate-900/[0.05] dark:border-white/[0.08] dark:bg-white/[0.03] dark:hover:border-[#0A84FF]/45"
                  >
                    <span className="text-[11px] font-medium leading-tight text-[#475569] dark:text-[#CBD5E1]">
                      {stage.shortLabel}
                    </span>
                    <div className="mt-2 text-lg font-bold tabular-nums text-[#0F172A] dark:text-[#F5F5F7]">
                      {stage.count}
                    </div>
                    <div className="mt-0.5 truncate text-[10px] font-mono text-[#64748B] dark:text-[#94A3B8]">
                      {formatCurrency(stage.amount)}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
