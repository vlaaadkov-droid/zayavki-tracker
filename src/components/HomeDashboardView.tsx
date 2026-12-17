import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Building2,
  CheckCircle2,
  Clock,
  Database,
  Download,
  FileSpreadsheet,
  FileText,
  KeyRound,
  Layers,
  Mail,
  MessageSquare,
  PackageCheck,
  Paperclip,
  Plus,
  ShieldCheck,
  Sparkles,
  Truck,
  Upload,
  Users,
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
  members?: OrganizationMember[];
  organization: Organization | null;
  membership: OrganizationMember | null;
  userDisplayName: string;
  canViewBudgets: boolean;
  isMailConfigured?: boolean;
  isPushSubscribed?: boolean;
  onOpenRequest: (requestId: string) => void;
  onOpenSiteRequests: (siteId: string) => void;
  onOpenStageRequests: (status: RequestStatus) => void;
  onOpenBudgets: () => void;
  onOpenApprovals: () => void;
  onOpenCompany: () => void;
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
  { id: 'admin', label: 'Администратор' },
  { id: 'director', label: 'Руководитель' },
  { id: 'buyer', label: 'Поставщик' },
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
  members = [],
  organization,
  membership,
  userDisplayName,
  canViewBudgets,
  isMailConfigured = false,
  isPushSubscribed = false,
  onOpenRequest,
  onOpenSiteRequests,
  onOpenStageRequests,
  onOpenBudgets,
  onOpenApprovals,
  onOpenCompany,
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

  const kpiCards = (() => {
    if (effectiveFocus === 'director') {
      return [
        {
          id: 'dir-budget',
          title: 'Общий бюджет периода',
          value: stats.totalLimit > 0 ? formatCurrency(stats.totalLimit) : 'Не задан',
          subtitle: `Лимит по ${stats.siteMetrics.length} площ.`,
          tone: 'amber' as const,
          icon: Wallet,
          onClick: () => (canViewBudgets ? onOpenBudgets() : onOpenStageRequests('completed')),
        },
        {
          id: 'dir-fact',
          title: 'Согласовано (Факт)',
          value: formatCurrency(stats.totalFact),
          subtitle:
            stats.totalLimit > 0
              ? `Оплачено и в пути, ${stats.totalPercentUsed}% лимита`
              : 'Оплачено и в пути',
          tone: 'emerald' as const,
          icon: CheckCircle2,
          onClick: () => onOpenStageRequests('in_delivery'),
        },
        {
          id: 'dir-reserve',
          title: 'На согласовании (Резерв)',
          value: formatCurrency(stats.waitingApprovalAmount),
          subtitle: `${stats.waitingApprovalCount} счетов ждут решения`,
          tone: 'amber' as const,
          icon: ShieldCheck,
          onClick: () => (organization ? onOpenApprovals() : onOpenStageRequests('waiting_approval')),
        },
        {
          id: 'dir-remaining',
          title: 'Свободный остаток',
          value: stats.totalLimit > 0 ? formatCurrency(stats.totalRemaining) : '—',
          subtitle:
            stats.totalOverrunCount > 0
              ? `Перерасход на ${stats.totalOverrunCount} площ.`
              : 'Доступно по лимитам',
          tone: stats.totalOverrunCount > 0 ? ('coral' as const) : ('blue' as const),
          icon: Layers,
          onClick: () => (canViewBudgets ? onOpenBudgets() : onOpenStageRequests('waiting_approval')),
        },
      ];
    }

    if (effectiveFocus === 'buyer') {
      return [
        {
          id: 'buy-no-inv',
          title: 'Без счёта (в работе)',
          value: `${stats.waitingInvoiceCount}`,
          subtitle: 'Ждут счёт от поставщика',
          tone: 'amber' as const,
          icon: FileText,
          onClick: () => onOpenStageRequests('waiting_invoice'),
        },
        {
          id: 'buy-app',
          title: 'На согласовании',
          value: `${stats.waitingApprovalCount}`,
          subtitle: `Счетов на ${formatCurrency(stats.waitingApprovalAmount)}`,
          tone: 'blue' as const,
          icon: ShieldCheck,
          onClick: () => onOpenStageRequests('waiting_approval'),
        },
        {
          id: 'buy-del',
          title: 'Согласовано / В пути',
          value: `${stats.inDeliveryCount + stats.partialCount}`,
          subtitle: `Ожидаем поставку (${formatCurrency(stats.inDeliveryAmount + stats.partialAmount)})`,
          tone: 'emerald' as const,
          icon: Truck,
          onClick: () => onOpenStageRequests('in_delivery'),
        },
        {
          id: 'buy-over',
          title: 'Просрочена поставка',
          value: `${stats.overdueCount}`,
          subtitle: stats.overdueCount > 0 ? 'Задержка по сроку этапа' : 'Задержек нет',
          tone: stats.overdueCount > 0 ? ('coral' as const) : ('blue' as const),
          icon: AlertTriangle,
          onClick: () => onOpenStageRequests('in_delivery'),
        },
      ];
    }

    if (effectiveFocus === 'initiator') {
      return [
        {
          id: 'init-work',
          title: 'Мои заявки в работе',
          value: `${stats.inWorkCount}`,
          subtitle: `На сумму ${formatCurrency(stats.inWorkAmount)}`,
          tone: 'blue' as const,
          icon: Layers,
          onClick: () => onOpenStageRequests('waiting_invoice'),
        },
        {
          id: 'init-inv',
          title: 'Ждут счёт (у поставщика)',
          value: `${stats.waitingInvoiceCount}`,
          subtitle: 'Переданы в отдел закупок',
          tone: 'amber' as const,
          icon: FileText,
          onClick: () => onOpenStageRequests('waiting_invoice'),
        },
        {
          id: 'init-app',
          title: 'На согласовании',
          value: `${stats.waitingApprovalCount}`,
          subtitle: 'Ожидают решения руководителя',
          tone: 'blue' as const,
          icon: ShieldCheck,
          onClick: () => onOpenStageRequests('waiting_approval'),
        },
        {
          id: 'init-part',
          title: 'Частичный приход',
          value: `${stats.partialCount}`,
          subtitle: 'Требуется приёмка остатка',
          tone: 'emerald' as const,
          icon: PackageCheck,
          onClick: () => onOpenStageRequests('partial'),
        },
      ];
    }

    // admin
    return [
      {
        id: 'adm-total',
        title: 'Всего заявок',
        value: `${stats.totalRequestsCount}`,
        subtitle: `В работе: ${stats.inWorkCount}, закрыто: ${stats.completedCount}`,
        tone: 'blue' as const,
        icon: Layers,
        onClick: () => onOpenStageRequests('waiting_invoice'),
      },
      {
        id: 'adm-budget',
        title: 'Освоено бюджетов',
        value: formatCurrency(stats.totalFact),
        subtitle:
          stats.totalLimit > 0
            ? `Из ${formatCurrency(stats.totalLimit)} · Резерв: ${formatCurrency(stats.totalReserve)}`
            : `Резерв: ${formatCurrency(stats.totalReserve)}`,
        tone: 'emerald' as const,
        icon: Wallet,
        onClick: () => (canViewBudgets ? onOpenBudgets() : onOpenStageRequests('completed')),
      },
      {
        id: 'adm-users',
        title: 'Активных пользователей',
        value: `${members.filter((m) => m.isActive).length || 1}`,
        subtitle: `Участников компании: ${members.length || 1}`,
        tone: 'blue' as const,
        icon: Users,
        onClick: onOpenCompany,
      },
      {
        id: 'adm-sla',
        title: 'Задержки по срокам',
        value: `${stats.overdueCount}`,
        subtitle:
          stats.overdueCount > 0 ? 'Превышен нормативный срок этапа' : 'Нарушений сроков нет',
        tone: stats.overdueCount > 0 ? ('coral' as const) : ('blue' as const),
        icon: Clock,
        onClick: () => onOpenStageRequests('waiting_invoice'),
      },
    ];
  })();

  const isDatabaseEmpty = requests.length === 0;

  const renderSiteBudgetRingsCard = (colSpanClass = 'lg:col-span-6', readOnly = false) => (
    <div className={`ios-card flex flex-col justify-between rounded-3xl p-4 sm:p-5 ${colSpanClass}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Wallet className="h-4 w-4 text-[#0062CC] dark:text-[#64D2FF]" />
          <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
            Контроль бюджетов площадок
          </h3>
        </div>
        {canViewBudgets && (
          <button
            type="button"
            onClick={onOpenBudgets}
            className="inline-flex items-center gap-1 rounded-full border border-slate-900/[0.12] bg-white/70 px-3 py-1 text-xs font-medium text-[#0062CC] transition hover:bg-white dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#64D2FF] dark:hover:bg-white/[0.14]"
          >
            <span>{readOnly ? 'Смотреть бюджеты' : 'Настроить лимиты'}</span>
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
            const radius = 21;
            const circumference = 2 * Math.PI * radius;
            const factPct = hasLimit ? Math.min(100, Math.max(0, (site.fact / site.limit) * 100)) : 0;
            const reservePct = hasLimit
              ? Math.min(Math.max(0, 100 - factPct), Math.max(0, (site.reserve / site.limit) * 100))
              : 0;
            const factLen = (factPct / 100) * circumference;
            const reserveLen = (reservePct / 100) * circumference;
            const isOverrun = site.overrun > 0 || site.percentUsed > 100;
            const isWarning = !isOverrun && site.percentUsed >= 75;
            const fillWidth = hasLimit ? Math.min(100, Math.max(0, site.percentUsed)) : 0;
            const rowToneClass = isOverrun
              ? 'border-[#FF3B30]/35 hover:border-[#FF3B30]/60 dark:border-[#FF453A]/35 dark:hover:border-[#FF453A]/60'
              : isWarning
                ? 'border-amber-500/35 hover:border-amber-500/60 dark:border-amber-400/35 dark:hover:border-amber-400/60'
                : hasLimit && fillWidth > 0
                  ? 'border-emerald-500/30 hover:border-emerald-500/55 dark:border-emerald-400/30 dark:hover:border-emerald-400/55'
                  : 'border-slate-900/[0.08] hover:border-[#0062CC]/35 dark:border-white/[0.08] dark:hover:border-[#0A84FF]/45';
            const fillGradientClass = isOverrun
              ? 'from-[#FF3B30]/18 via-[#FF3B30]/10 to-transparent dark:from-[#FF453A]/22 dark:via-[#FF453A]/10'
              : isWarning
                ? 'from-amber-500/18 via-amber-500/8 to-transparent dark:from-amber-400/20 dark:via-amber-400/10'
                : 'from-emerald-500/16 via-emerald-500/8 to-transparent dark:from-emerald-400/18 dark:via-emerald-400/8';

            return (
              <button
                key={site.siteId}
                type="button"
                onClick={() => onOpenSiteRequests(site.siteId)}
                className={`relative flex w-full flex-col gap-3 overflow-hidden rounded-2xl border bg-slate-900/[0.025] px-3.5 py-3 text-left transition hover:bg-slate-900/[0.04] sm:flex-row sm:items-center sm:justify-between dark:bg-white/[0.03] dark:hover:bg-white/[0.06] ${rowToneClass}`}
              >
                {fillWidth > 0 && (
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-y-0 left-0 bg-gradient-to-r transition-all duration-500 ${fillGradientClass}`}
                    style={{ width: `${fillWidth}%` }}
                  />
                )}
                <div className="relative z-10 min-w-0 sm:w-[34%]">
                  <div className="truncate text-xs font-semibold text-[#0F172A] sm:text-[13px] dark:text-[#F5F5F7]">
                    {site.siteName}
                  </div>
                  <div className="mt-0.5 text-[11px] font-medium text-[#64748B] tabular-nums dark:text-[#94A3B8]">
                    {hasLimit ? `Лимит ${formatCurrency(site.limit)}` : 'Лимит не задан'}
                  </div>
                </div>

                <div className="grid flex-1 grid-cols-3 gap-2 sm:border-l sm:border-slate-900/[0.08] sm:pl-3 dark:sm:border-white/[0.08]">
                  <div>
                    <div className="text-[10px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                      Освоено:
                    </div>
                    <div className="mt-0.5 text-xs font-bold tabular-nums text-[#0F172A] dark:text-[#F5F5F7]">
                      {formatCurrency(site.fact)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                      Резерв:
                    </div>
                    <div className="mt-0.5 text-xs font-bold tabular-nums text-[#0F172A] dark:text-[#F5F5F7]">
                      {formatCurrency(site.reserve)}
                    </div>
                  </div>
                  <div>
                    {isOverrun ? (
                      <div className="inline-flex flex-col rounded-xl bg-[#FF3B30]/15 px-2 py-1 text-[10px] font-semibold text-[#FF3B30] dark:bg-[#FF453A]/20 dark:text-[#FF6961]">
                        <span>Перерасход</span>
                        <span className="font-bold tabular-nums">
                          +{formatCurrency(site.overrun)}
                        </span>
                      </div>
                    ) : (
                      <>
                        <div className="text-[10px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                          Остаток:
                        </div>
                        <div className="mt-0.5 text-xs font-bold tabular-nums text-[#0F172A] dark:text-[#F5F5F7]">
                          {hasLimit ? formatCurrency(site.remaining) : '—'}
                        </div>
                      </>
                    )}
                  </div>
                </div>

                <div className="relative flex h-12 w-12 shrink-0 items-center justify-center self-end sm:self-center">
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
                    {hasLimit && isOverrun ? (
                      <circle
                        cx="24"
                        cy="24"
                        r={radius}
                        fill="none"
                        stroke="#FF3B30"
                        strokeWidth="4.5"
                        strokeLinecap="round"
                        strokeDasharray={`${circumference} ${circumference}`}
                      />
                    ) : (
                      hasLimit && (
                        <>
                          {factLen > 0 && (
                            <circle
                              cx="24"
                              cy="24"
                              r={radius}
                              fill="none"
                              stroke="#0A84FF"
                              strokeWidth="4.5"
                              strokeLinecap="round"
                              strokeDasharray={`${factLen} ${circumference}`}
                              style={{ transition: 'stroke-dasharray 500ms ease' }}
                            />
                          )}
                          {reserveLen > 0 && (
                            <circle
                              cx="24"
                              cy="24"
                              r={radius}
                              fill="none"
                              stroke="#F59E0B"
                              strokeWidth="4.5"
                              strokeLinecap="round"
                              strokeDasharray={`${reserveLen} ${circumference}`}
                              strokeDashoffset={-factLen}
                              style={{ transition: 'stroke-dasharray 500ms ease' }}
                            />
                          )}
                        </>
                      )
                    )}
                  </svg>
                  <span
                    className={`absolute text-[10px] font-bold tabular-nums ${
                      isOverrun
                        ? 'text-[#FF3B30] dark:text-[#FF6961]'
                        : 'text-[#0F172A] dark:text-[#F5F5F7]'
                    }`}
                  >
                    {hasLimit ? `${site.percentUsed}%` : '—'}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );

  const renderRecentChatsCard = (titleText: string, colSpan = 'lg:col-span-6') => (
    <div className={`ios-card rounded-3xl p-4 sm:p-5 ${colSpan}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-[#0062CC] dark:text-[#64D2FF]" />
          <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
            {titleText}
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
              <div
                key={act.id}
                className="flex items-start justify-between gap-2 rounded-2xl border border-slate-900/[0.08] bg-slate-900/[0.025] px-3.5 py-2.5 dark:border-white/[0.08] dark:bg-white/[0.03]"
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
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <span className="text-[10px] text-[#64748B] dark:text-[#94A3B8]">
                    {formatDateTime(act.createdAt)}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (matchingNotif) {
                        onOpenNotificationTarget(matchingNotif);
                      } else if (act.requestId) {
                        onOpenRequest(act.requestId);
                      }
                    }}
                    className="rounded-full border border-slate-900/[0.12] bg-white px-2.5 py-1 text-[11px] font-medium text-[#0062CC] hover:bg-slate-50 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#64D2FF] dark:hover:bg-white/[0.14]"
                  >
                    Открыть чат
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  const renderExcelDropzoneCard = (colSpan = 'lg:col-span-6') => (
    <div className={`ios-card flex flex-col justify-between rounded-3xl p-4 sm:p-5 ${colSpan}`}>
      <div className="flex items-center gap-2">
        <FileSpreadsheet className="h-4 w-4 text-[#0062CC] dark:text-[#64D2FF]" />
        <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
          Быстрый импорт и создание заявок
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
        className={`mt-3 flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed px-4 py-5 text-center transition ${
          isDraggingExcel
            ? 'border-[#0062CC] bg-[#0062CC]/10 dark:border-[#0A84FF] dark:bg-[#0A84FF]/15'
            : 'border-slate-900/[0.16] bg-slate-900/[0.02] hover:border-[#0062CC]/45 hover:bg-slate-900/[0.04] dark:border-white/[0.14] dark:bg-white/[0.02] dark:hover:border-[#0A84FF]/50 dark:hover:bg-white/[0.06]'
        }`}
      >
        <Upload className="h-6 w-6 text-[#0062CC] dark:text-[#64D2FF]" />
        <p className="mt-2 text-xs font-semibold text-[#0F172A] sm:text-[13px] dark:text-[#F5F5F7]">
          Перетащите .xlsx заявку сюда или нажмите «Загрузить Excel»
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
          <span>Выбрать файл .xlsx</span>
        </button>
        <button
          type="button"
          onClick={onDownloadTemplate}
          className="ios-pill-btn inline-flex items-center gap-1.5 rounded-full border border-slate-900/[0.12] bg-white px-3.5 py-1.5 text-xs font-medium text-[#475569] hover:bg-slate-50 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#CBD5E1] dark:hover:bg-white/[0.14]"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Скачать шаблон .xlsx</span>
        </button>
        <button
          type="button"
          onClick={onOpenQuickDraft}
          className="ios-pill-btn inline-flex items-center gap-1.5 rounded-full border border-slate-900/[0.12] bg-white px-3.5 py-1.5 text-xs font-medium text-[#0F172A] hover:bg-slate-50 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Создать вручную</span>
        </button>
      </div>
    </div>
  );

  return (
    <section aria-label="Главная — командный центр" className="space-y-4">
      {/* Шапка приветствия и управление видом */}
      <div className="ios-card flex flex-col gap-3 rounded-3xl p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 space-y-1.5">
          <h2 className="text-base font-bold tracking-tight text-[#0F172A] sm:text-lg dark:text-[#F5F5F7]">
            Добро пожаловать, {userDisplayName}
          </h2>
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
            <div className="no-scrollbar inline-flex max-w-full overflow-x-auto rounded-full border border-slate-900/[0.12] bg-slate-900/[0.04] p-1 dark:border-white/[0.12] dark:bg-white/[0.06]">
              {ROLE_PREVIEW_OPTIONS.map((opt) => {
                const active = effectiveFocus === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setAdminFocusOverride(opt.id)}
                    className={`ios-pill-btn shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-xs transition ${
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

      {/* Пустое состояние */}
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
          {/* Верхний ряд: 4 KPI-карточки для активной роли */}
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

          {/* 1. МАКЕТ РУКОВОДИТЕЛЯ */}
          {effectiveFocus === 'director' && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              {renderSiteBudgetRingsCard()}

              <div className="ios-card flex flex-col justify-between rounded-3xl p-4 sm:p-5 lg:col-span-6">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-[#B25000] dark:text-[#FFD60A]" />
                    <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                      Требует согласования (Счета на подпись): {stats.waitingApprovalCount}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenApprovals}
                    className="inline-flex items-center gap-1 rounded-full border border-slate-900/[0.12] bg-white/70 px-3 py-1 text-xs font-medium text-[#0062CC] transition hover:bg-white dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#64D2FF] dark:hover:bg-white/[0.14]"
                  >
                    <span>Открыть все</span>
                    <ArrowRight className="h-3 w-3" />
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
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenRequest(item.requestId)}
                            className="rounded-full bg-[#34C759]/15 px-3 py-1.5 text-xs font-semibold text-[#1B7A34] transition hover:bg-[#34C759]/25 dark:bg-[#30D158]/20 dark:text-[#30D158]"
                          >
                            Согласовать
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenRequest(item.requestId)}
                            className="rounded-full border border-slate-900/[0.12] bg-white px-2.5 py-1.5 text-xs font-medium text-[#475569] hover:bg-slate-50 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#CBD5E1] dark:hover:bg-white/[0.14]"
                          >
                            Подробнее
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Сравнение План vs Факт */}
              <div className="ios-card flex flex-col rounded-3xl p-4 sm:p-5 lg:col-span-6">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                    Сравнение: План (расчёт Excel) vs Факт (счета поставщиков)
                  </h3>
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
                </div>
                {stats.planVsFact.length === 0 ? (
                  <div className="mt-4 rounded-2xl border border-dashed border-slate-900/[0.12] p-4 text-center text-xs text-[#475569] dark:border-white/[0.12] dark:text-[#CBD5E1]">
                    График появится, когда по заявкам будут прикреплены счета с суммой.
                  </div>
                ) : (
                  <div className="mt-3 flex-1 min-h-[210px]">
                    {(() => {
                      const maxVal = Math.max(
                        1,
                        ...stats.planVsFact.flatMap((d) => [d.planAmount, d.factAmount])
                      );
                      const width = 600;
                      const height = 240;
                      const leftPad = 44;
                      const plotWidth = width - leftPad - 8;
                      const baseY = 210;
                      const topY = 14;
                      const plotH = baseY - topY;
                      const groupWidth = plotWidth / Math.max(1, stats.planVsFact.length);
                      const gridTicks = [0, 0.5, 1];
                      const formatShortAxis = (v: number) =>
                        v >= 1000 ? `${Math.round(v / 1000)}К` : `${Math.round(v)}`;

                      return (
                        <svg viewBox={`0 0 ${width} ${height}`} className="h-full w-full min-h-[210px]">
                          {gridTicks.map((ratio) => {
                            const y = baseY - ratio * plotH;
                            return (
                              <g key={ratio}>
                                <line
                                  x1={leftPad}
                                  y1={y}
                                  x2={width - 8}
                                  y2={y}
                                  stroke="currentColor"
                                  strokeDasharray={ratio === 0 ? undefined : '3 3'}
                                  className={
                                    ratio === 0
                                      ? 'text-slate-900/[0.18] dark:text-white/[0.18]'
                                      : 'text-slate-900/[0.08] dark:text-white/[0.08]'
                                  }
                                />
                                <text
                                  x={leftPad - 8}
                                  y={y + 3}
                                  textAnchor="end"
                                  className="fill-[#64748B] text-[10px] font-mono dark:fill-[#94A3B8]"
                                >
                                  {formatShortAxis(maxVal * ratio)}
                                </text>
                              </g>
                            );
                          })}

                          <defs>
                            <linearGradient id="planGlassGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.45" />
                              <stop offset="100%" stopColor="#0A84FF" stopOpacity="0.16" />
                            </linearGradient>
                            <linearGradient id="factGlassGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.48" />
                              <stop offset="100%" stopColor="#D97706" stopOpacity="0.16" />
                            </linearGradient>
                          </defs>
                          {stats.planVsFact.map((item, idx) => {
                            const xCenter = leftPad + idx * groupWidth + groupWidth / 2;
                            const planH = Math.max(6, Math.round((item.planAmount / maxVal) * plotH));
                            const factH = Math.max(6, Math.round((item.factAmount / maxVal) * plotH));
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
                                  x={xCenter - 17}
                                  y={baseY - planH}
                                  width="14"
                                  height={planH}
                                  rx="4"
                                  fill="url(#planGlassGrad)"
                                  stroke="#3B82F6"
                                  strokeOpacity="0.65"
                                  strokeWidth="1.2"
                                  style={{ filter: 'drop-shadow(0 0 8px rgba(59,130,246,0.28))' }}
                                />
                                <rect
                                  x={xCenter + 3}
                                  y={baseY - factH}
                                  width="14"
                                  height={factH}
                                  rx="4"
                                  fill="url(#factGlassGrad)"
                                  stroke="#F59E0B"
                                  strokeOpacity="0.65"
                                  strokeWidth="1.2"
                                  style={{ filter: 'drop-shadow(0 0 8px rgba(245,158,11,0.28))' }}
                                />
                                <text
                                  x={xCenter}
                                  y={baseY + 16}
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
                )}
              </div>

              {renderRecentChatsCard('Срочные обсуждения в чатах', 'lg:col-span-6')}
            </div>
          )}

          {/* 2. МАКЕТ ИНЖЕНЕРА / ИНИЦИАТОРА */}
          {effectiveFocus === 'initiator' && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              {renderExcelDropzoneCard('lg:col-span-6')}

              {/* Требует внимания сегодня (до 3 задач) */}
              <div className="ios-card rounded-3xl p-4 sm:p-5 lg:col-span-6">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 text-[#FF9500] dark:text-[#FFD60A]" />
                    <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                      Требует внимания сегодня
                    </h3>
                  </div>
                  <span className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                    {Math.min(3, stats.attentionTasks.length)} задачи
                  </span>
                </div>
                {stats.attentionTasks.length === 0 ? (
                  <div className="mt-4 flex items-center gap-2 rounded-2xl border border-dashed border-slate-900/[0.12] p-4 text-xs text-[#475569] dark:border-white/[0.12] dark:text-[#CBD5E1]">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[#34C759] dark:text-[#30D158]" />
                    <span>Срочных задач на сегодня нет.</span>
                  </div>
                ) : (
                  <div className="mt-3 space-y-2">
                    {stats.attentionTasks.slice(0, 3).map((task) => (
                      <div
                        key={task.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-900/[0.08] bg-slate-900/[0.025] px-3.5 py-2.5 dark:border-white/[0.08] dark:bg-white/[0.03]"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 text-xs">
                            <span className="font-mono text-[#64748B] dark:text-[#94A3B8]">
                              {task.requestCode}
                            </span>
                            <span className="truncate font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                              {task.title}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-[#475569] dark:text-[#CBD5E1]">
                            {task.reasonLabel}
                            {task.workshopName ? ` · ${task.workshopName}` : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpenRequest(task.requestId)}
                          className="ios-btn-blue rounded-full px-3 py-1.5 text-xs"
                        >
                          {task.actionLabel}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Мои последние заявки (В работе) */}
              <div className="ios-card rounded-3xl p-4 sm:p-5 lg:col-span-6">
                <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                  Мои последние заявки (В работе)
                </h3>
                {stats.recentInWorkRequests.length === 0 ? (
                  <div className="mt-4 rounded-2xl border border-dashed border-slate-900/[0.12] p-4 text-center text-xs text-[#475569] dark:border-white/[0.12] dark:text-[#CBD5E1]">
                    Нет активных заявок в работе.
                  </div>
                ) : (
                  <div className="mt-3 space-y-2">
                    {stats.recentInWorkRequests.map((req) => (
                      <div
                        key={req.id}
                        className="flex items-center justify-between gap-2 rounded-2xl border border-slate-900/[0.08] bg-slate-900/[0.025] px-3.5 py-2.5 dark:border-white/[0.08] dark:bg-white/[0.03]"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 text-xs">
                            <span className="font-mono text-[#64748B] dark:text-[#94A3B8]">
                              {req.code}
                            </span>
                            <span className="truncate font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                              {req.title}
                            </span>
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[#475569] dark:text-[#CBD5E1]">
                            <span className="font-mono font-semibold">{formatCurrency(req.amount)}</span>
                            <span>· {req.statusLabel}</span>
                            <span>· {req.days} дн.</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpenRequest(req.id)}
                          className="rounded-full border border-slate-900/[0.12] bg-white px-3 py-1 text-xs font-medium text-[#0F172A] hover:bg-slate-50 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
                        >
                          Открыть
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Расходы по цехам */}
              <div className="ios-card rounded-3xl p-4 sm:p-5 lg:col-span-6">
                <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                  Расходы по цехам
                </h3>
                {stats.workshopSpends.length === 0 ? (
                  <div className="mt-4 rounded-2xl border border-dashed border-slate-900/[0.12] p-4 text-center text-xs text-[#475569] dark:border-white/[0.12] dark:text-[#CBD5E1]">
                    Привяжите заявки к цехам, чтобы видеть статистику расходов по участкам.
                  </div>
                ) : (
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
                )}
              </div>

              {canViewBudgets && renderSiteBudgetRingsCard('lg:col-span-6', true)}
              {renderRecentChatsCard(
                'Активные обсуждения (Чат по заявкам)',
                canViewBudgets ? 'lg:col-span-6' : 'lg:col-span-12'
              )}
            </div>
          )}

          {/* 3. МАКЕТ ПОСТАВЩИКА (СТРОГО БЕЗ БЮДЖЕТОВ И ЛИМИТОВ ПЛОЩАДОК) */}
          {effectiveFocus === 'buyer' && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              {/* Очередь запросов счетов */}
              <div className="ios-card rounded-3xl p-4 sm:p-5 lg:col-span-6">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FileText className="h-4 w-4 text-[#B25000] dark:text-[#FFD60A]" />
                    <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                      Очередь запросов счетов ({stats.waitingInvoiceCount})
                    </h3>
                  </div>
                </div>
                {stats.buyerInvoiceQueue.length === 0 ? (
                  <div className="mt-4 flex items-center gap-2 rounded-2xl border border-dashed border-slate-900/[0.12] p-4 text-xs text-[#475569] dark:border-white/[0.12] dark:text-[#CBD5E1]">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[#34C759] dark:text-[#30D158]" />
                    <span>Все заявки уже со счетами!</span>
                  </div>
                ) : (
                  <div className="mt-3 space-y-2">
                    {stats.buyerInvoiceQueue.map((item) => (
                      <div
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-900/[0.08] bg-slate-900/[0.025] px-3.5 py-2.5 dark:border-white/[0.08] dark:bg-white/[0.03]"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 text-xs">
                            <span className="font-mono text-[#64748B] dark:text-[#94A3B8]">
                              {item.code}
                            </span>
                            <span className="truncate font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                              {item.title}
                            </span>
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[#475569] dark:text-[#CBD5E1]">
                            <span>{item.itemsCount} поз.</span>
                            {item.siteName && <span>· {item.siteName}</span>}
                            <span
                              className={
                                item.isOverdue
                                  ? 'font-semibold text-[#FF3B30] dark:text-[#FF6961]'
                                  : ''
                              }
                            >
                              · Срок: {item.days} дн.{item.isOverdue ? ' (превышен)' : ''}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpenRequest(item.id)}
                          className="inline-flex items-center gap-1 rounded-full bg-[#34C759]/15 px-3 py-1.5 text-xs font-semibold text-[#1B7A34] transition hover:bg-[#34C759]/25 dark:bg-[#30D158]/20 dark:text-[#30D158]"
                        >
                          <Paperclip className="h-3 w-3" />
                          <span>Прикрепить счёт PDF</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Контроль поставок и логистики */}
              <div className="ios-card rounded-3xl p-4 sm:p-5 lg:col-span-6">
                <div className="flex items-center gap-2">
                  <Truck className="h-4 w-4 text-[#0062CC] dark:text-[#64D2FF]" />
                  <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                    Контроль поставок и логистики
                  </h3>
                </div>
                {stats.deliveryControlRequests.length === 0 ? (
                  <div className="mt-4 rounded-2xl border border-dashed border-slate-900/[0.12] p-4 text-center text-xs text-[#475569] dark:border-white/[0.12] dark:text-[#CBD5E1]">
                    Активных поставок в пути сейчас нет.
                  </div>
                ) : (
                  <div className="mt-3 space-y-2">
                    {stats.deliveryControlRequests.map((item) => (
                      <div
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-900/[0.08] bg-slate-900/[0.025] px-3.5 py-2.5 dark:border-white/[0.08] dark:bg-white/[0.03]"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 text-xs">
                            <span className="font-mono text-[#64748B] dark:text-[#94A3B8]">
                              {item.code}
                            </span>
                            <span className="truncate font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                              {item.title}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-[#475569] dark:text-[#CBD5E1]">
                            {item.status === 'partial' ? 'Частично на складе' : 'В пути'}
                            {item.expectedDeliveryDate
                              ? ` · Ожидается ${item.expectedDeliveryDate}`
                              : ` · В этапе ${item.days} дн.`}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpenRequest(item.id)}
                          className="rounded-full border border-slate-900/[0.12] bg-white px-3 py-1 text-xs font-medium text-[#0F172A] hover:bg-slate-50 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
                        >
                          Открыть
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Воронка этапов закупки */}
              <div className="ios-card rounded-3xl p-4 sm:p-5 lg:col-span-6">
                <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                  Воронка этапов закупки (Заявки в обработке)
                </h3>
                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
                  {stats.stagePulse.map((stage) => {
                    const isActive = stage.count > 0;
                    const stagePalette: Record<string, { card: string; dot: string; count: string }> = {
                      waiting_invoice: {
                        card: 'border-blue-500/35 bg-blue-500/[0.08] shadow-[0_0_18px_rgba(59,130,246,0.15)] dark:border-blue-400/35 dark:bg-blue-500/[0.13]',
                        dot: 'bg-blue-500 dark:bg-blue-400',
                        count: 'text-blue-700 dark:text-blue-300',
                      },
                      waiting_approval: {
                        card: 'border-amber-500/35 bg-amber-500/[0.08] shadow-[0_0_18px_rgba(245,158,11,0.15)] dark:border-amber-400/35 dark:bg-amber-500/[0.13]',
                        dot: 'bg-amber-500 dark:bg-amber-400',
                        count: 'text-amber-700 dark:text-amber-300',
                      },
                      in_delivery: {
                        card: 'border-violet-500/35 bg-violet-500/[0.08] shadow-[0_0_18px_rgba(139,92,246,0.15)] dark:border-violet-400/35 dark:bg-violet-500/[0.13]',
                        dot: 'bg-violet-500 dark:bg-violet-400',
                        count: 'text-violet-700 dark:text-violet-300',
                      },
                      partial: {
                        card: 'border-cyan-500/35 bg-cyan-500/[0.08] shadow-[0_0_18px_rgba(6,182,212,0.15)] dark:border-cyan-400/35 dark:bg-cyan-500/[0.13]',
                        dot: 'bg-cyan-500 dark:bg-cyan-400',
                        count: 'text-cyan-700 dark:text-cyan-300',
                      },
                      completed: {
                        card: 'border-emerald-500/35 bg-emerald-500/[0.08] shadow-[0_0_18px_rgba(16,185,129,0.15)] dark:border-emerald-400/35 dark:bg-emerald-500/[0.13]',
                        dot: 'bg-emerald-500 dark:bg-emerald-400',
                        count: 'text-emerald-700 dark:text-emerald-300',
                      },
                    };
                    const palette = stagePalette[stage.status];
                    return (
                      <button
                        key={stage.status}
                        type="button"
                        onClick={() => onOpenStageRequests(stage.status)}
                        className={`flex flex-col justify-between rounded-2xl border p-3 text-left transition hover:-translate-y-0.5 ${
                          isActive && palette
                            ? palette.card
                            : 'border-slate-900/[0.08] bg-slate-900/[0.025] hover:border-[#0062CC]/40 dark:border-white/[0.08] dark:bg-white/[0.03]'
                        }`}
                      >
                        <span className="flex items-center gap-1.5 text-[11px] font-medium leading-tight text-[#475569] dark:text-[#CBD5E1]">
                          {isActive && palette && (
                            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${palette.dot}`} />
                          )}
                          <span>{stage.shortLabel}</span>
                        </span>
                        <div
                          className={`mt-2 text-lg font-bold tabular-nums ${
                            isActive && palette ? palette.count : 'text-[#0F172A] dark:text-[#F5F5F7]'
                          }`}
                        >
                          {stage.count}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {renderRecentChatsCard('Срочные чаты по заявкам', 'lg:col-span-6')}
            </div>
          )}

          {/* 4. МАКЕТ АДМИНИСТРАТОРА (КОМАНДНЫЙ ЦЕНТР) */}
          {effectiveFocus === 'admin' && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              {renderSiteBudgetRingsCard()}

              {/* Доступ и приглашения + Команда */}
              <div className="ios-card flex flex-col rounded-3xl p-4 sm:p-5 lg:col-span-6">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <KeyRound className="h-4 w-4 text-[#0062CC] dark:text-[#64D2FF]" />
                    <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                      Команда и доступы ({members.length || 1})
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenCompany}
                    className="inline-flex items-center gap-1 rounded-full border border-slate-900/[0.12] bg-white/70 px-3 py-1 text-xs font-medium text-[#0062CC] transition hover:bg-white dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#64D2FF] dark:hover:bg-white/[0.14]"
                  >
                    <span>Управление компанией</span>
                    <ArrowRight className="h-3 w-3" />
                  </button>
                </div>

                <div className="mt-3 space-y-2">
                  {members.slice(0, 4).map((m) => (
                    <div
                      key={m.userId}
                      className="flex items-center justify-between gap-2 rounded-2xl border border-slate-900/[0.08] bg-slate-900/[0.025] px-3.5 py-2 dark:border-white/[0.08] dark:bg-white/[0.03]"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                          {m.fullName || m.email || m.loginId}
                        </div>
                        <div className="text-[11px] text-[#475569] dark:text-[#CBD5E1]">
                          {m.position || ORG_ROLE_META[m.role]?.label}
                        </div>
                      </div>
                      <span className="shrink-0 rounded-full border border-slate-900/[0.1] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#334155] dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#CBD5E1]">
                        {ORG_ROLE_META[m.role]?.shortLabel}
                      </span>
                    </div>
                  ))}
                  {members.length === 0 && (
                    <p className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                      Пригласите коллег и настройте площадки во вкладке «Компания».
                    </p>
                  )}
                </div>
              </div>

              {renderExcelDropzoneCard('lg:col-span-6')}

              {/* Статус подключения и сервисов */}
              <div className="ios-card rounded-3xl p-4 sm:p-5 lg:col-span-6">
                <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                  Статус подключения и сервисов
                </h3>
                <div className="mt-3 space-y-2">
                  <div className="flex items-center justify-between rounded-2xl border border-slate-900/[0.08] bg-slate-900/[0.025] px-3.5 py-2.5 dark:border-white/[0.08] dark:bg-white/[0.03]">
                    <div className="flex items-center gap-2 text-xs font-medium text-[#0F172A] dark:text-[#F5F5F7]">
                      <Database className="h-4 w-4 text-[#34C759] dark:text-[#30D158]" />
                      <span>База Supabase</span>
                    </div>
                    <span className="text-xs font-semibold text-[#1B7A34] dark:text-[#30D158]">
                      Активна · {requests.length} заявок · {catalogItems.length} в каталоге
                    </span>
                  </div>

                  <div className="flex items-center justify-between rounded-2xl border border-slate-900/[0.08] bg-slate-900/[0.025] px-3.5 py-2.5 dark:border-white/[0.08] dark:bg-white/[0.03]">
                    <div className="flex items-center gap-2 text-xs font-medium text-[#0F172A] dark:text-[#F5F5F7]">
                      <Mail className="h-4 w-4 text-[#0062CC] dark:text-[#64D2FF]" />
                      <span>Почта (SMTP)</span>
                    </div>
                    <span
                      className={`text-xs font-semibold ${
                        isMailConfigured
                          ? 'text-[#1B7A34] dark:text-[#30D158]'
                          : 'text-[#B25000] dark:text-[#FFD60A]'
                      }`}
                    >
                      {isMailConfigured ? 'Настроена' : 'Не настроена'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between rounded-2xl border border-slate-900/[0.08] bg-slate-900/[0.025] px-3.5 py-2.5 dark:border-white/[0.08] dark:bg-white/[0.03]">
                    <div className="flex items-center gap-2 text-xs font-medium text-[#0F172A] dark:text-[#F5F5F7]">
                      <Bell className="h-4 w-4 text-[#0062CC] dark:text-[#64D2FF]" />
                      <span>Push-уведомления</span>
                    </div>
                    <span
                      className={`text-xs font-semibold ${
                        isPushSubscribed
                          ? 'text-[#1B7A34] dark:text-[#30D158]'
                          : 'text-[#64748B] dark:text-[#94A3B8]'
                      }`}
                    >
                      {isPushSubscribed ? 'Подключены на устройстве' : 'Выключены'}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
