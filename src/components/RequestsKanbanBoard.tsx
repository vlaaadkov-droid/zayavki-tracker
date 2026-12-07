import { FileCheck2, UserCheck } from 'lucide-react';
import { useState } from 'react';
import { URGENCY_META } from '../constants/organization';
import {
  getPipelineStageKey,
  PIPELINE_STAGES,
  type PipelineStageKey,
} from '../constants/statuses';
import type { OrgRole, ProcurementRequest } from '../types/procurement';
import { formatCurrency, formatDate } from '../utils/formatters';
import { getNextActionForRequest } from '../utils/roleGuides';
import { SlaBadge, StatusProgressBar } from './StatusBadge';

interface RequestsKanbanBoardProps {
  items: { request: ProcurementRequest; matchedItemsCount: number }[];
  selectedId: string | null;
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

export function RequestsKanbanBoard({
  items,
  selectedId,
  sitesMap = {},
  workshopsMap = {},
  currentUserRole = null,
  currentUserId = null,
  isInOrganization = false,
  hasActiveDirector = false,
  onSelect,
  onOpenInvoiceFile,
  onQuickTakeInWork,
}: RequestsKanbanBoardProps) {
  const grouped = PIPELINE_STAGES.map((stage) => {
    const stageItems = items.filter(
      ({ request }) => getPipelineStageKey(request.status) === stage.key
    );
    const totalSum = stageItems.reduce(
      (acc, { request }) => acc + (request.invoiceAmount ?? request.totalAmount ?? 0),
      0
    );
    return {
      ...stage,
      items: stageItems,
      totalSum,
    };
  });

  const initialMobileStage =
    grouped.find((g) => g.items.length > 0)?.key ?? 'supply';
  const [mobileStage, setMobileStage] = useState<PipelineStageKey>(initialMobileStage);

  const activeMobileGroup =
    grouped.find((g) => g.key === mobileStage) ?? grouped[0];

  const renderCard = ({
    request,
    matchedItemsCount,
  }: {
    request: ProcurementRequest;
    matchedItemsCount: number;
  }) => {
    const isSelected = selectedId === request.id;
    const receivedCount = request.items.filter((i) => i.received).length;
    const totalCount = request.items.length;
    const firstPdfInvoice = request.invoices?.find((inv) => Boolean(inv.fileName));
    const displayAmount = request.invoiceAmount ?? request.totalAmount ?? 0;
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
        role="button"
        tabIndex={0}
        onClick={() => onSelect(request.id)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelect(request.id);
          }
        }}
        className={`cursor-pointer rounded-xl border p-3 space-y-2 transition duration-200 hover:-translate-y-0.5 active:translate-y-px ${
          isSelected
            ? 'border-[#0062CC] bg-[#EFF6FF] ring-2 ring-[#0062CC]/20 dark:border-[#0A84FF] dark:bg-[#0A84FF]/[0.16] dark:ring-[#0A84FF]/25'
            : 'border-[#2563EB]/[0.16] bg-white shadow-xs hover:border-[#0062CC]/45 hover:shadow-md dark:border-white/[0.1] dark:bg-[#0b1322] dark:hover:border-[#60A5FA]/40'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span className="font-mono text-xs font-semibold text-[#475569] tabular-nums dark:text-[#CBD5E1]">
              {request.id}
            </span>
            <span className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              {formatDate(request.createdAt)}
            </span>
          </div>
          <SlaBadge
            status={request.status}
            statusUpdatedAt={request.statusUpdatedAt}
            expectedDeliveryDate={request.expectedDeliveryDate}
            showHint={false}
          />
        </div>

        <div className="text-[13px] font-semibold leading-snug text-[#0F172A] dark:text-[#F5F5F7]">
          {request.title}
        </div>

        {(matchedItemsCount > 0 ||
          (isInOrganization && nextAction.isMyTurn) ||
          request.urgency === 'emergency' ||
          request.urgency === 'urgent' ||
          (request.siteId && sitesMap[request.siteId]) ||
          (request.workshopId && workshopsMap[request.workshopId])) && (
          <div className="flex flex-wrap items-center gap-1">
            {matchedItemsCount > 0 && (
              <span className="ios-btn-blue rounded-full px-2 py-0.5 text-xs">
                Совп.: {matchedItemsCount}
              </span>
            )}
            {isInOrganization && nextAction.isMyTurn && (
              <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${actionBadgeClass}`}>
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
                  className={`h-1.5 w-1.5 rounded-full ${URGENCY_META[request.urgency].dotClass}`}
                />
                {URGENCY_META[request.urgency].shortLabel}
              </span>
            )}
            {request.siteId && sitesMap[request.siteId] && (
              <span className="rounded-full bg-slate-900/[0.06] px-2 py-0.5 text-xs font-medium text-[#334155] dark:bg-white/[0.08] dark:text-[#CBD5E1]">
                {sitesMap[request.siteId]}
                {request.workshopId && workshopsMap[request.workshopId]
                  ? ` · ${workshopsMap[request.workshopId]}`
                  : ''}
              </span>
            )}
          </div>
        )}

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <StatusProgressBar status={request.status} />
          <span className="font-mono text-xs text-[#475569] tabular-nums dark:text-[#CBD5E1]">
            {receivedCount}/{totalCount} поз.
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-slate-900/[0.08] pt-2 dark:border-white/[0.08]">
          <div className="min-w-0" onClick={(e) => e.stopPropagation()}>
            {request.invoiceFileName ? (
              <button
                type="button"
                onClick={() =>
                  onOpenInvoiceFile(
                    request.id,
                    firstPdfInvoice?.id,
                    firstPdfInvoice?.storagePath
                  )
                }
                title={`Открыть PDF: ${request.invoiceFileName}`}
                className="inline-flex max-w-[140px] items-center gap-1 rounded-full border border-black/[0.08] bg-black/[0.04] px-2 py-0.5 text-xs font-medium text-[#0F172A] transition hover:border-[#0062CC]/40 hover:text-[#0062CC] dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:border-[#0A84FF]/50 dark:hover:text-[#60A5FA]"
              >
                <FileCheck2 className="h-3 w-3 shrink-0 text-[#34C759] dark:text-[#30D158]" />
                <span className="truncate">{request.invoiceFileName}</span>
              </button>
            ) : request.invoiceNumber ? (
              <span className="font-mono text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                Счёт № {request.invoiceNumber}
              </span>
            ) : (
              <span className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                {request.assignedBuyerName ? request.assignedBuyerName : 'Без счёта'}
              </span>
            )}
          </div>

          <span className="font-mono text-xs font-bold tabular-nums text-[#0F172A] dark:text-[#F5F5F7]">
            {formatCurrency(displayAmount)}
          </span>
        </div>

        {isInOrganization &&
          nextAction.kind === 'take_in_work' &&
          onQuickTakeInWork && (
            <div className="pt-0.5" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                onClick={() => onQuickTakeInWork(request)}
                className="ios-btn-blue inline-flex w-full items-center justify-center gap-1.5 rounded-full py-1.5 text-xs font-semibold"
              >
                <UserCheck className="h-3.5 w-3.5" />
                <span>Взять в работу</span>
              </button>
            </div>
          )}
      </div>
    );
  };

  return (
    <div className="space-y-3">
      {/* ПК: 4 стеклянные колонки конвейера */}
      <div className="hidden lg:grid lg:grid-cols-4 gap-3 items-start">
        {grouped.map((col) => (
          <section
            key={col.key}
            aria-label={col.title}
            className="ios-card rounded-2xl p-3 space-y-2.5"
          >
            <div className="space-y-1 border-b border-slate-900/[0.09] pb-2 dark:border-white/[0.09]">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${col.dotClass}`} />
                  <h3 className="truncate text-xs font-bold text-[#0F172A] dark:text-[#F5F5F7]">
                    {col.title}
                  </h3>
                </div>
                <span className="rounded-full border border-[#2563EB]/[0.16] bg-blue-50/90 px-2 py-0.5 text-xs font-bold tabular-nums text-[#0062CC] dark:border-white/[0.12] dark:bg-white/[0.1] dark:text-[#F5F5F7]">
                  {col.items.length}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate text-[#64748B] dark:text-[#94A3B8]">
                  {col.subtitle}
                </span>
                <span className="font-mono font-semibold tabular-nums text-[#334155] dark:text-[#CBD5E1]">
                  {formatCurrency(col.totalSum)}
                </span>
              </div>
            </div>

            <div className="space-y-2">
              {col.items.length > 0 ? (
                col.items.map(renderCard)
              ) : (
                <div className="rounded-xl border border-dashed border-slate-300/90 p-5 text-center text-xs text-[#64748B] dark:border-white/[0.12] dark:text-[#94A3B8]">
                  Нет заявок на этом этапе
                </div>
              )}
            </div>
          </section>
        ))}
      </div>

      {/* Телефон и планшет: горизонтальные свайп-вкладки этапов */}
      <div className="space-y-3 lg:hidden">
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {grouped.map((col) => {
            const isActive = col.key === activeMobileGroup.key;
            return (
              <button
                key={col.key}
                type="button"
                onClick={() => setMobileStage(col.key)}
                className={`ios-pill-btn inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                  isActive
                    ? 'border-[#0062CC] bg-[#0062CC] text-white shadow-sm dark:border-[#0A84FF] dark:bg-[#0A84FF]'
                    : 'border-[#2563EB]/[0.18] bg-white text-[#0F172A] dark:border-white/[0.14] dark:bg-[#10192b] dark:text-[#CBD5E1]'
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${isActive ? 'bg-white' : col.dotClass}`} />
                <span>{col.title}</span>
                <span className="font-mono tabular-nums opacity-85">{col.items.length}</span>
              </button>
            );
          })}
        </div>

        <div className="ios-card rounded-2xl p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2 border-b border-slate-900/[0.08] pb-2 text-xs dark:border-white/[0.08]">
            <span className="font-medium text-[#475569] dark:text-[#CBD5E1]">
              {activeMobileGroup.subtitle}
            </span>
            <span className="font-mono font-bold tabular-nums text-[#0F172A] dark:text-[#F5F5F7]">
              {formatCurrency(activeMobileGroup.totalSum)}
            </span>
          </div>

          <div className="space-y-2.5">
            {activeMobileGroup.items.length > 0 ? (
              activeMobileGroup.items.map(renderCard)
            ) : (
              <div className="rounded-xl border border-dashed border-slate-300/90 p-6 text-center text-xs text-[#64748B] dark:border-white/[0.12] dark:text-[#94A3B8]">
                Нет заявок на этом этапе
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
