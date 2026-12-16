import { ChevronRight, FileCheck2, Mail, UserCheck } from 'lucide-react';
import { URGENCY_META } from '../constants/organization';
import type { OrgRole, ProcurementRequest } from '../types/procurement';
import { formatCurrency, formatInvoiceDelta } from '../utils/formatters';
import { getNextActionForRequest } from '../utils/roleGuides';
import { sanitizeExternalUrl } from '../utils/urlSecurity';
import { SlaBadge, StatusBadge, StatusProgressBar } from './StatusBadge';

interface RequestsCardListProps {
  items: { request: ProcurementRequest; matchedItemsCount: number }[];
  sitesMap?: Record<string, string>;
  workshopsMap?: Record<string, string>;
  currentUserRole?: OrgRole | null;
  currentUserId?: string | null;
  isInOrganization?: boolean;
  hasActiveDirector?: boolean;
  onSelect: (id: string) => void;
  onOpenInvoiceFile: (requestId: string, invoiceId?: string, storagePath?: string) => void;
  onQuickTakeInWork?: (request: ProcurementRequest) => void;
}

export function RequestsCardList({
  items,
  sitesMap = {},
  workshopsMap = {},
  currentUserRole = null,
  currentUserId = null,
  isInOrganization = false,
  hasActiveDirector = false,
  onSelect,
  onOpenInvoiceFile,
  onQuickTakeInWork,
}: RequestsCardListProps) {
  return (
    <div className="space-y-2.5 md:hidden">
      {items.map(({ request, matchedItemsCount }) => {
        const receivedCount = request.items.filter((i) => i.received).length;
        const totalCount = request.items.length;
        const pct = totalCount > 0 ? Math.round((receivedCount / totalCount) * 100) : 0;
        const delta = formatInvoiceDelta(request.totalAmount, request.invoiceAmount);
        const firstPdfInvoice = request.invoices?.find((inv) => Boolean(inv.fileName));
        const invoicesCount = request.invoices?.length ?? 0;
        const nextAction = getNextActionForRequest(request, {
          role: currentUserRole,
          currentUserId,
          isInOrganization,
          hasActiveDirector,
        });
        const actionBadgeClass =
          nextAction.tone === 'green'
            ? 'bg-[#34C759]/14 text-[#1B7A34] dark:bg-[#30D158]/20 dark:text-[#30D158]'
            : nextAction.tone === 'amber'
              ? 'bg-[#FFCC00]/20 text-[#8C6500] dark:bg-[#FFD60A]/18 dark:text-[#FFD60A]'
              : 'bg-[#0062CC]/12 text-[#0062CC] dark:bg-[#0A84FF]/20 dark:text-[#64D2FF]';

        return (
          <div
            key={request.id}
            onClick={() => onSelect(request.id)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelect(request.id);
              }
            }}
            className="ios-card cursor-pointer rounded-2xl p-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-mono text-xs font-medium text-[#475569] tabular-nums dark:text-[#CBD5E1]">
                  {request.id}
                </span>
                {request.invoiceNumber && (
                  <span className="truncate rounded-full border border-slate-300 bg-slate-100 px-2 py-0.5 font-mono text-xs font-medium text-[#0F172A] dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#F5F5F7]">
                    {invoicesCount > 1 ? `Счета (${invoicesCount}): ` : 'Счёт № '}
                    {request.invoiceNumber}
                  </span>
                )}
              </div>
              <SlaBadge
                status={request.status}
                statusUpdatedAt={request.statusUpdatedAt}
                expectedDeliveryDate={request.expectedDeliveryDate}
              />
            </div>

            <h3 className="mt-1.5 text-sm font-semibold leading-snug text-[#1C1C1E] dark:text-[#F5F5F7]">
              {request.title}
            </h3>

            {(request.urgency === 'emergency' ||
              request.urgency === 'urgent' ||
              (request.siteId && sitesMap[request.siteId]) ||
              (request.workshopId && workshopsMap[request.workshopId]) ||
              request.assignedBuyerName ||
              (isInOrganization && nextAction.isMyTurn)) && (
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                {isInOrganization && nextAction.isMyTurn && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-semibold ${actionBadgeClass}`}
                  >
                    {nextAction.shortTag}
                  </span>
                )}
                {(request.urgency === 'emergency' || request.urgency === 'urgent') && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${
                      URGENCY_META[request.urgency].badgeClass
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        URGENCY_META[request.urgency].dotClass
                      }`}
                    />
                    {URGENCY_META[request.urgency].shortLabel}
                  </span>
                )}
                {request.siteId && sitesMap[request.siteId] && (
                  <span className="rounded-full bg-slate-900/[0.06] px-2 py-0.5 text-xs font-medium text-[#3A3A3C] dark:bg-white/[0.08] dark:text-[#D1D1D6]">
                    {sitesMap[request.siteId]}
                    {request.workshopId && workshopsMap[request.workshopId]
                      ? ` · ${workshopsMap[request.workshopId]}`
                      : ''}
                  </span>
                )}
                {request.assignedBuyerName && (
                  <span className="rounded-full bg-[#34C759]/12 px-2 py-0.5 text-xs font-medium text-[#1B7A34] dark:bg-[#30D158]/16 dark:text-[#30D158]">
                    Поставщик: {request.assignedBuyerName}
                  </span>
                )}
              </div>
            )}

            {matchedItemsCount > 0 && (
              <div className="ios-btn-blue mt-1 inline-block rounded-full px-2 py-0.5 text-xs">
                Совпадений в позициях: {matchedItemsCount}
              </div>
            )}

            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-col items-start gap-1.5">
                <StatusBadge status={request.status} compact isInOrganization={isInOrganization} />
                <StatusProgressBar status={request.status} />
              </div>
              <div className="text-right tabular-nums">
                <span className="font-mono text-xs font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                  {request.invoiceAmount !== undefined
                    ? `Счёт: ${formatCurrency(request.invoiceAmount)}`
                    : formatCurrency(request.totalAmount)}
                </span>
                {delta && delta.tone !== 'equal' && (
                  <span
                    className={`ml-1.5 font-mono text-xs font-medium ${
                      delta.tone === 'over'
                        ? 'text-[#D70015] dark:text-[#FF6961]'
                        : 'text-[#248A3D] dark:text-[#30D158]'
                    }`}
                  >
                    ({delta.formatted})
                  </span>
                )}
              </div>
            </div>

            {request.invoiceFileName && (
              <div className="mt-2" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  onClick={() =>
                    onOpenInvoiceFile(
                      request.id,
                      firstPdfInvoice?.id,
                      firstPdfInvoice?.storagePath
                    )
                  }
                  className="inline-flex max-w-full items-center gap-1 rounded-full border border-black/[0.08] bg-black/[0.04] px-2.5 py-0.5 text-xs font-medium text-[#1C1C1E] dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#F5F5F7]"
                >
                  <FileCheck2 className="h-3.5 w-3.5 shrink-0 text-[#34C759] dark:text-[#30D158]" />
                  <span className="truncate">{request.invoiceFileName}</span>
                </button>
              </div>
            )}

            <div className="mt-2.5 flex items-center justify-between gap-3 border-t border-slate-900/[0.1] pt-2.5 dark:border-white/[0.08]">
              <div className="flex flex-1 items-center gap-2">
                <span className="font-mono text-xs font-medium text-[#475569] tabular-nums dark:text-[#CBD5E1]">
                  Приход: {receivedCount}/{totalCount}
                </span>
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-white/[0.12]">
                  <div
                    className={`h-full rounded-full ${
                      pct === 100
                        ? 'bg-[#34C759] dark:bg-[#30D158]'
                        : 'bg-[#007AFF] dark:bg-[#0A84FF]'
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>

              <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                {isInOrganization &&
                  nextAction.kind === 'take_in_work' &&
                  onQuickTakeInWork && (
                    <button
                      type="button"
                      onClick={() => onQuickTakeInWork(request)}
                      className="ios-btn-blue inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-semibold"
                    >
                      <UserCheck className="h-3.5 w-3.5" />
                      <span>Взять себе</span>
                    </button>
                  )}
                {sanitizeExternalUrl(request.emailUrl) && (
                  <a
                    href={sanitizeExternalUrl(request.emailUrl)}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Открыть Яндекс.Почту"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-black/[0.08] bg-black/[0.04] text-[#1C1C1E] dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#F5F5F7]"
                  >
                    <Mail className="h-4 w-4" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => onSelect(request.id)}
                  aria-label={`Открыть заявку ${request.id}`}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-black/[0.08] bg-black/[0.04] text-[#1C1C1E] dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#F5F5F7]"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
