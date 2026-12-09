import { AlertTriangle, FileText, ShieldCheck, Truck } from 'lucide-react';
import { getStatusMeta } from '../constants/statuses';
import { useWorkspacePrefs } from '../contexts/WorkspacePrefsContext';
import type { DashboardFilter, ProcurementRequest } from '../types/procurement';
import { formatCurrency } from '../utils/formatters';
import { isRequestOverdue } from '../utils/sla';

interface DashboardCardsProps {
  requests: ProcurementRequest[];
  activeFilter: DashboardFilter;
  isInOrganization?: boolean;
  onSelectFilter: (filter: DashboardFilter) => void;
}

export function DashboardCards({
  requests,
  activeFilter,
  isInOrganization = false,
  onSelectFilter,
}: DashboardCardsProps) {
  const prefs = useWorkspacePrefs();
  const waitingInvoice = requests.filter((r) => r.status === 'waiting_invoice');
  const waitingApproval = requests.filter((r) => r.status === 'waiting_approval');
  const inDeliveryOrPartial = requests.filter(
    (r) => r.status === 'in_delivery' || r.status === 'partial'
  );
  const overdue = requests.filter((r) => isRequestOverdue(r, Date.now(), prefs));

  const sumAmount = (list: ProcurementRequest[]) =>
    list.reduce((acc, r) => acc + (r.invoiceAmount ?? r.totalAmount ?? 0), 0);

  const cards: {
    id: DashboardFilter;
    title: string;
    subtitle: string;
    count: number;
    amount: number;
    icon: typeof FileText;
    iconClass: string;
  }[] = [
    {
      id: 'waiting_invoice',
      title: getStatusMeta('waiting_invoice', prefs, isInOrganization).label,
      subtitle: `Норма до ${prefs.slaWaitingInvoiceWarn} дн.`,
      count: waitingInvoice.length,
      amount: sumAmount(waitingInvoice),
      icon: FileText,
      iconClass: 'text-[#475569] dark:text-[#CBD5E1]',
    },
    {
      id: 'waiting_approval',
      title: getStatusMeta('waiting_approval', prefs, isInOrganization).label,
      subtitle: `Норма до ${prefs.slaWaitingApprovalWarn} дн.`,
      count: waitingApproval.length,
      amount: sumAmount(waitingApproval),
      icon: ShieldCheck,
      iconClass: 'text-[#475569] dark:text-[#CBD5E1]',
    },
    {
      id: 'in_delivery_or_partial',
      title: 'Согласовано · В пути',
      subtitle: 'Ожидаем поставку',
      count: inDeliveryOrPartial.length,
      amount: sumAmount(inDeliveryOrPartial),
      icon: Truck,
      iconClass: 'text-[#475569] dark:text-[#CBD5E1]',
    },
    {
      id: 'overdue',
      title: 'Задержка по сроку',
      subtitle: 'Превышен срок этапа',
      count: overdue.length,
      amount: sumAmount(overdue),
      icon: AlertTriangle,
      iconClass:
        overdue.length > 0
          ? 'text-[#FF3B30] dark:text-[#FF453A]'
          : 'text-[#475569] dark:text-[#CBD5E1]',
    },
  ];

  const activeInWork = requests.filter(
    (r) => r.status !== 'completed' && r.status !== 'rejected'
  );
  const paidOrDelivery = requests.filter(
    (r) => r.status === 'in_delivery' || r.status === 'partial' || r.status === 'completed'
  );
  const nonRejectedCount = requests.filter((r) => r.status !== 'rejected').length;
  const onTimePct =
    nonRejectedCount > 0
      ? Math.max(
          0,
          Math.round(((nonRejectedCount - overdue.length) / nonRejectedCount) * 100)
        )
      : 100;

  return (
    <section aria-label="Сводка по этапам" className="space-y-2.5">
      {/* Компактный финансовый барометр в стиле «Тихий хрусталь» */}
      <div className="ios-card rounded-2xl px-4 py-3">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3 md:gap-4 md:divide-x md:divide-slate-900/10 dark:md:divide-white/10">
          <div className="flex items-center justify-between gap-2 md:pr-2">
            <div>
              <div className="text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                Сумма в работе
              </div>
              <div className="mt-0.5 text-lg font-bold tracking-tight tabular-nums text-[#0F172A] dark:text-[#F5F5F7]">
                {formatCurrency(sumAmount(activeInWork))}
              </div>
            </div>
            <span className="rounded-full border border-[#2563EB]/[0.16] bg-blue-50/90 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-[#0062CC] dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#E2E8F0]">
              {activeInWork.length} заявок
            </span>
          </div>

          <button
            type="button"
            onClick={() =>
              onSelectFilter(activeFilter === 'waiting_approval' ? 'all' : 'waiting_approval')
            }
            className="flex items-center justify-between gap-2 rounded-xl text-left transition hover:opacity-85 md:px-4"
          >
            <div>
              <div className="text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                На согласовании
              </div>
              <div className="mt-0.5 text-lg font-bold tracking-tight tabular-nums text-[#0062CC] dark:text-[#60A5FA]">
                {formatCurrency(sumAmount(waitingApproval))}
              </div>
            </div>
            <span className="rounded-full border border-[#0062CC]/25 bg-[#0062CC]/10 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-[#0062CC] dark:border-[#0A84FF]/35 dark:bg-[#0A84FF]/20 dark:text-[#60A5FA]">
              {waitingApproval.length} ждёт
            </span>
          </button>

          <button
            type="button"
            onClick={() =>
              onSelectFilter(
                overdue.length > 0
                  ? activeFilter === 'overdue'
                    ? 'all'
                    : 'overdue'
                  : activeFilter === 'in_delivery_or_partial'
                    ? 'all'
                    : 'in_delivery_or_partial'
              )
            }
            className="flex items-center justify-between gap-2 rounded-xl text-left transition hover:opacity-85 md:pl-4"
          >
            <div>
              <div className="text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                Оплачено / Поставка
              </div>
              <div className="mt-0.5 text-lg font-bold tracking-tight tabular-nums text-[#15803D] dark:text-[#34D399]">
                {formatCurrency(sumAmount(paidOrDelivery))}
              </div>
            </div>
            <span
              className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold tabular-nums ${
                overdue.length > 0
                  ? 'border-[#FF3B30]/30 bg-[#FF3B30]/10 text-[#D70015] dark:border-[#FF453A]/35 dark:bg-[#FF453A]/18 dark:text-[#FF6961]'
                  : 'border-[#34C759]/30 bg-[#34C759]/12 text-[#1B7A34] dark:border-[#30D158]/35 dark:bg-[#30D158]/18 dark:text-[#34D399]'
              }`}
            >
              {overdue.length > 0 ? `Просрочек: ${overdue.length}` : `В срок ${onTimePct}%`}
            </span>
          </button>
        </div>
      </div>

      {/* Быстрые фильтры по этапам */}
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        {cards.map((card) => {
          const Icon = card.icon;
          const isActive = activeFilter === card.id;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => onSelectFilter(isActive ? 'all' : card.id)}
              className={`ios-card group relative flex flex-col justify-between overflow-hidden rounded-2xl px-3.5 py-2.5 text-left ${
                isActive
                  ? '!border-[#0062CC] ring-2 ring-[#0062CC]/25 dark:!border-[#0A84FF]/70 dark:bg-[#0A84FF]/[0.14] dark:ring-[#0A84FF]/30'
                  : ''
              }`}
            >
              {/* Макет 2: мягкий световой акцент + едва заметный тематический микро-паттерн */}
              <span
                aria-hidden="true"
                className={`pointer-events-none absolute -right-5 -bottom-5 h-24 w-24 rounded-full blur-2xl ${
                  card.id === 'waiting_invoice'
                    ? 'bg-[#0062CC]/[0.09] dark:bg-[#0A84FF]/[0.14]'
                    : card.id === 'waiting_approval'
                      ? 'bg-[#F59E0B]/[0.09] dark:bg-[#FBBF24]/[0.13]'
                      : card.id === 'in_delivery_or_partial'
                        ? 'bg-[#34C759]/[0.09] dark:bg-[#30D158]/[0.13]'
                        : 'bg-[#FF3B30]/[0.09] dark:bg-[#FF453A]/[0.14]'
                }`}
              />
              <svg
                aria-hidden="true"
                viewBox="0 0 120 64"
                fill="none"
                className="pointer-events-none absolute right-1 bottom-0.5 h-14 w-24 opacity-[0.06] dark:opacity-[0.08]"
              >
                {card.id === 'waiting_invoice' && (
                  <g stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                    <rect x="64" y="10" width="44" height="48" rx="6" />
                    <line x1="72" y1="22" x2="100" y2="22" />
                    <line x1="72" y1="30" x2="96" y2="30" />
                    <line x1="72" y1="38" x2="88" y2="38" />
                    <circle cx="96" cy="46" r="4" />
                  </g>
                )}
                {card.id === 'waiting_approval' && (
                  <g stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M86 10l20 7v14c0 12-8.5 21.5-20 25-11.5-3.5-20-13-20-25V17l20-7z" />
                    <path d="M77 32l6 6 12-13" />
                  </g>
                )}
                {card.id === 'in_delivery_or_partial' && (
                  <g stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                    <path d="M18 46C38 46 42 20 64 20s24 24 44 24" strokeDasharray="4 4" />
                    <circle cx="18" cy="46" r="3.5" />
                    <circle cx="64" cy="20" r="3.5" />
                    <circle cx="108" cy="44" r="3.5" />
                  </g>
                )}
                {card.id === 'overdue' && (
                  <g stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                    <line x1="58" y1="58" x2="108" y2="8" />
                    <line x1="74" y1="58" x2="116" y2="16" />
                    <line x1="90" y1="58" x2="118" y2="30" />
                  </g>
                )}
              </svg>

              <div className="relative z-10 flex items-start justify-between gap-2">
                <span className="text-xs font-semibold leading-snug text-[#1E293B] dark:text-[#D1D1D6]">
                  {card.title}
                </span>
                <Icon
                  className={`h-4 w-4 shrink-0 transition-transform duration-200 group-hover:scale-110 ${
                    card.id === 'overdue' && overdue.length > 0
                      ? card.iconClass
                      : `${card.iconClass} group-hover:text-[#0062CC] dark:group-hover:text-[#60A5FA]`
                  }`}
                />
              </div>

              <div className="relative z-10 mt-1.5 flex items-baseline justify-between gap-2">
                <span className="text-xl font-bold tracking-tight tabular-nums text-[#0F172A] dark:text-[#F5F5F7]">
                  {card.count}
                </span>
                <span className="truncate text-xs font-semibold tabular-nums text-[#334155] dark:text-[#CBD5E1]">
                  {formatCurrency(card.amount)}
                </span>
              </div>

              <div className="relative z-10 mt-0.5 flex items-center justify-between text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                <span className="truncate">{card.subtitle}</span>
                {isActive && (
                  <span className="ml-1 font-semibold text-[#007AFF] dark:text-[#0A84FF]">
                    Сбросить
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
