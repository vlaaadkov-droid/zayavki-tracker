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

  return (
    <section aria-label="Сводка по этапам" className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
      {cards.map((card) => {
        const Icon = card.icon;
        const isActive = activeFilter === card.id;
        return (
          <button
            key={card.id}
            type="button"
            onClick={() => onSelectFilter(isActive ? 'all' : card.id)}
            className={`ios-card group flex flex-col justify-between rounded-2xl p-3.5 text-left ${
              isActive
                ? '!border-[#0062CC] ring-2 ring-[#0062CC]/25 dark:!border-[#0A84FF]/70 dark:bg-[#0A84FF]/[0.14] dark:ring-[#0A84FF]/30'
                : ''
            }`}
          >
            <div className="flex items-start justify-between gap-2">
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

            <div className="mt-2.5 flex items-baseline justify-between gap-2">
              <span className="text-2xl font-bold tracking-tight tabular-nums text-[#0F172A] dark:text-[#F5F5F7]">
                {card.count}
              </span>
              <span className="truncate text-xs font-semibold tabular-nums text-[#334155] dark:text-[#CBD5E1]">
                {formatCurrency(card.amount)}
              </span>
            </div>

            <div className="mt-1 flex items-center justify-between text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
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
    </section>
  );
}
