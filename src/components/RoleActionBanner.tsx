import { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  FileSpreadsheet,
  HelpCircle,
  Mail,
  PackageCheck,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { DashboardFilter, OrgRole, ProcurementRequest } from '../types/procurement';
import { formatCurrency } from '../utils/formatters';
import type { BuyerQueueFilter } from './FilterBar';

const QUICKSTART_MAIL_DISMISSED_KEY = 'procurement_quickstart_mail_dismissed_v1';

function readMailBannerDismissed(): boolean {
  try {
    return (
      typeof window !== 'undefined' &&
      window.localStorage.getItem(QUICKSTART_MAIL_DISMISSED_KEY) === '1'
    );
  } catch {
    return false;
  }
}

interface RoleActionBannerProps {
  role: OrgRole | null;
  requests: ProcurementRequest[];
  currentUserId: string | null;
  pendingApprovalsCount: number;
  pendingApprovalsAmount: number;
  hasYandexMailConfigured: boolean;
  onOpenApprovals: () => void;
  onSelectBuyerFilter: (filter: BuyerQueueFilter) => void;
  onSelectDashboardFilter: (filter: DashboardFilter) => void;
  onTriggerExcelUpload: () => void;
  onOpenMailSettings: () => void;
  onOpenHelp: () => void;
}

export function RoleActionBanner({
  role,
  requests,
  currentUserId,
  pendingApprovalsCount,
  pendingApprovalsAmount,
  hasYandexMailConfigured,
  onOpenApprovals,
  onSelectBuyerFilter,
  onSelectDashboardFilter,
  onTriggerExcelUpload,
  onOpenMailSettings,
  onOpenHelp,
}: RoleActionBannerProps) {
  const [mailDismissed, setMailDismissed] = useState<boolean>(readMailBannerDismissed);

  const unassignedCount = requests.filter(
    (r) => r.status === 'waiting_invoice' && !r.assignedBuyerId
  ).length;

  const myWaitingInvoiceCount = requests.filter(
    (r) =>
      r.status === 'waiting_invoice' &&
      Boolean(currentUserId && r.assignedBuyerId === currentUserId) &&
      (r.invoices?.length ?? 0) === 0
  ).length;

  const myReadyToSendCount = requests.filter(
    (r) =>
      r.status === 'waiting_invoice' &&
      Boolean(currentUserId && r.assignedBuyerId === currentUserId) &&
      (r.invoices?.length ?? 0) > 0
  ).length;

  const inDeliveryCount = requests.filter(
    (r) => r.status === 'in_delivery' || r.status === 'partial'
  ).length;

  const dismissMailBanner = () => {
    setMailDismissed(true);
    try {
      window.localStorage.setItem(QUICKSTART_MAIL_DISMISSED_KEY, '1');
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-2.5">
      {role === 'director' && (
        <section
          aria-label="Задачи руководителя"
          className={`ios-card flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3 ${
            pendingApprovalsCount > 0
              ? 'border-[#0062CC]/30 bg-[#0062CC]/[0.05] dark:border-[#0A84FF]/35 dark:bg-[#0A84FF]/[0.1]'
              : ''
          }`}
        >
          <div className="flex min-w-0 items-center gap-3">
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                pendingApprovalsCount > 0
                  ? 'bg-[#0062CC]/14 text-[#0062CC] dark:bg-[#0A84FF]/22 dark:text-[#64D2FF]'
                  : 'bg-[#34C759]/14 text-[#1B7A34] dark:bg-[#30D158]/20 dark:text-[#30D158]'
              }`}
            >
              {pendingApprovalsCount > 0 ? (
                <ShieldCheck className="h-4.5 w-4.5" />
              ) : (
                <CheckCircle2 className="h-4.5 w-4.5" />
              )}
            </div>
            <div className="min-w-0 text-xs">
              {pendingApprovalsCount > 0 ? (
                <>
                  <div className="font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                    Ждут вашего согласования: {pendingApprovalsCount}{' '}
                    {pendingApprovalsCount === 1 ? 'заявка' : 'заявок'} на{' '}
                    <span className="tabular-nums">
                      {formatCurrency(pendingApprovalsAmount)}
                    </span>
                  </div>
                  <p className="text-[13px] text-[#475569] dark:text-[#CBD5E1]">
                    Откройте вкладку «Согласование», чтобы проверить счета и нажать «Согласовать оплату».
                  </p>
                </>
              ) : (
                <>
                  <div className="font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                    Новых счетов на согласование нет
                  </div>
                  <p className="text-[13px] text-[#475569] dark:text-[#CBD5E1]">
                    Сейчас в пути на площадки: {inDeliveryCount}. Новые заявки на подпись появятся здесь автоматически.
                  </p>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {pendingApprovalsCount > 0 ? (
              <button
                type="button"
                onClick={onOpenApprovals}
                className="ios-btn-blue inline-flex h-9 items-center justify-center gap-1.5 rounded-full px-4 text-xs font-semibold transition active:scale-[0.98]"
              >
                <span>Открыть согласование</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenHelp}
                className="ios-pill-btn inline-flex h-8 items-center gap-1.5 rounded-full border border-slate-900/[0.12] bg-white px-3 text-xs font-medium text-[#1C1C1E] hover:bg-slate-100 dark:hover:bg-white/[0.14] dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7]"
              >
                <HelpCircle className="h-3.5 w-3.5" />
                <span>Как работать</span>
              </button>
            )}
          </div>
        </section>
      )}

      {role === 'buyer' && (
        <section
          aria-label="Очередь снабженца"
          className="ios-card flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3"
        >
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#34C759]/14 text-[#1B7A34] dark:bg-[#30D158]/20 dark:text-[#30D158]">
              <ClipboardCheck className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0 text-xs">
              <div className="font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                Ваши задачи снабженца сейчас
              </div>
              <p className="text-[13px] text-[#475569] dark:text-[#CBD5E1]">
                Возьмите свободную заявку, прикрепите PDF-счёт и отправьте на согласование.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onSelectDashboardFilter('waiting_invoice');
                onSelectBuyerFilter('unassigned');
              }}
              className="ios-pill-btn inline-flex h-8 items-center gap-1.5 rounded-full border border-[#0062CC]/25 bg-[#0062CC]/10 px-3 text-xs font-semibold text-[#0062CC] transition hover:bg-[#0062CC]/18 dark:border-[#64D2FF]/25 dark:bg-[#0A84FF]/18 dark:text-[#64D2FF] dark:hover:bg-[#0A84FF]/28"
            >
              <span>Свободные без снабженца</span>
              <span className="rounded-full bg-[#0062CC] px-1.5 py-0.2 text-xs text-white tabular-nums dark:bg-[#0A84FF]">
                {unassignedCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                onSelectDashboardFilter('waiting_invoice');
                onSelectBuyerFilter('mine');
              }}
              className="ios-pill-btn inline-flex h-8 items-center gap-1.5 rounded-full border border-slate-900/[0.12] bg-white px-3 text-xs font-medium text-[#1C1C1E] hover:bg-slate-100 dark:hover:bg-white/[0.14] dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7]"
            >
              <span>Мои без счёта: {myWaitingInvoiceCount}</span>
              {myReadyToSendCount > 0 && (
                <span className="rounded-full bg-[#34C759]/18 px-1.5 py-0.2 text-xs font-semibold text-[#1B7A34] tabular-nums dark:text-[#30D158]">
                  Готово к отправке: {myReadyToSendCount}
                </span>
              )}
            </button>
          </div>
        </section>
      )}

      {role === 'initiator' && (
        <section
          aria-label="Задачи площадки"
          className="ios-card flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3"
        >
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#0062CC]/12 text-[#0062CC] dark:bg-[#0A84FF]/20 dark:text-[#64D2FF]">
              <PackageCheck className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0 text-xs">
              <div className="font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                Работа с заявками площадки
              </div>
              <p className="text-[13px] text-[#475569] dark:text-[#CBD5E1]">
                Загружайте заявки из Excel, отправляйте снабженцу и отмечайте приход после доставки.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onTriggerExcelUpload}
              className="ios-btn-blue inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Загрузить Excel</span>
            </button>

            {inDeliveryCount > 0 && (
              <button
                type="button"
                onClick={() => onSelectDashboardFilter('in_delivery_or_partial')}
                className="ios-pill-btn inline-flex h-8 items-center gap-1.5 rounded-full border border-[#E5A400]/40 bg-[#FFCC00]/16 px-3 text-xs font-semibold text-[#8C6500] dark:border-[#FFD60A]/35 dark:bg-[#FFD60A]/16 dark:text-[#FFD60A]"
              >
                <span>Ждут приёмки: {inDeliveryCount}</span>
              </button>
            )}
          </div>
        </section>
      )}

      {role === 'admin' && (pendingApprovalsCount > 0 || unassignedCount > 0) && (
        <section
          aria-label="Сводка администратора"
          className="ios-card flex flex-wrap items-center justify-between gap-2.5 rounded-2xl px-4 py-2.5 text-xs"
        >
          <div className="flex flex-wrap items-center gap-2 text-[#475569] dark:text-[#CBD5E1]">
            <span className="font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
              Требуют внимания:
            </span>
            {unassignedCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  onSelectDashboardFilter('waiting_invoice');
                  onSelectBuyerFilter('unassigned');
                }}
                className="rounded-full bg-[#FF9500]/14 px-2.5 py-0.5 text-xs font-semibold text-[#B25000] transition hover:bg-[#FF9500]/22 dark:bg-[#FF9F0A]/18 dark:text-[#FFD60A]"
              >
                Без снабженца: {unassignedCount}
              </button>
            )}
            {pendingApprovalsCount > 0 && (
              <button
                type="button"
                onClick={onOpenApprovals}
                className="rounded-full bg-[#0062CC]/12 px-2.5 py-0.5 text-xs font-semibold text-[#0062CC] transition hover:bg-[#0062CC]/20 dark:bg-[#0A84FF]/20 dark:text-[#64D2FF]"
              >
                На согласовании: {pendingApprovalsCount}
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onOpenHelp}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#475569] hover:text-[#0F172A] dark:text-[#CBD5E1] dark:hover:text-[#F5F5F7]"
          >
            <HelpCircle className="h-3.5 w-3.5" />
            <span>Памятка по шагам</span>
          </button>
        </section>
      )}

      {!hasYandexMailConfigured && !mailDismissed && (
        <div className="ios-card flex flex-wrap items-center justify-between gap-2 rounded-2xl !border-[#0062CC]/25 px-3.5 py-2 text-xs dark:!border-[#0A84FF]/30">
          <div className="flex min-w-0 items-center gap-2 text-[#1C1C1E] dark:text-[#F5F5F7]">
            <Mail className="h-3.5 w-3.5 shrink-0 text-[#0062CC] dark:text-[#64D2FF]" />
            <span className="text-xs">
              Подключите Яндекс.Почту (занимает 1 минуту), чтобы отправлять Excel и PDF-счета коллегам одной кнопкой.
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onOpenMailSettings}
              className="ios-pill-btn inline-flex h-7 items-center rounded-full border border-[#0062CC]/25 bg-white px-2.5 text-xs font-semibold text-[#0062CC] hover:bg-slate-50 dark:hover:bg-white/[0.14] dark:border-[#64D2FF]/25 dark:bg-white/[0.1] dark:text-[#64D2FF]"
            >
              Подключить
            </button>
            <button
              type="button"
              onClick={dismissMailBanner}
              aria-label="Скрыть подсказку"
              title="Скрыть подсказку"
              className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[#475569] hover:bg-slate-900/[0.06] hover:text-[#1C1C1E] dark:text-[#CBD5E1] dark:hover:bg-white/[0.1]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
