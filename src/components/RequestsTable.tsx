import { ExternalLink, FileCheck2, FileUp, Mail, PanelRightOpen, UserCheck } from 'lucide-react';
import { useRef } from 'react';
import { URGENCY_META } from '../constants/organization';
import type { OrgRole, ProcurementRequest } from '../types/procurement';
import { formatCurrency, formatDate, formatInvoiceDelta } from '../utils/formatters';
import { getNextActionForRequest, canQuickAttachInvoiceInList } from '../utils/roleGuides';
import { sanitizeExternalUrl } from '../utils/urlSecurity';
import { SlaBadge, StatusBadge, StatusProgressBar } from './StatusBadge';

interface RequestsTableProps {
  items: { request: ProcurementRequest; matchedItemsCount: number }[];
  selectedId: string | null;
  sitesMap?: Record<string, string>;
  workshopsMap?: Record<string, string>;
  currentUserRole?: OrgRole | null;
  currentUserId?: string | null;
  isInOrganization?: boolean;
  hasActiveDirector?: boolean;
  onSelect: (id: string) => void;
  onAttachInvoice: (request: ProcurementRequest, file: File) => void;
  onOpenInvoiceFile: (
    requestId: string,
    invoiceId?: string,
    storagePath?: string,
    ownerId?: string
  ) => void;
  onQuickTakeInWork?: (request: ProcurementRequest) => void;
}

export function RequestsTable({
  items,
  selectedId,
  sitesMap = {},
  workshopsMap = {},
  currentUserRole = null,
  currentUserId = null,
  isInOrganization = false,
  hasActiveDirector = false,
  onSelect,
  onAttachInvoice,
  onOpenInvoiceFile,
  onQuickTakeInWork,
}: RequestsTableProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const targetRequestRef = useRef<ProcurementRequest | null>(null);

  const triggerUploadFor = (request: ProcurementRequest) => {
    targetRequestRef.current = request;
    fileInputRef.current?.click();
  };

  return (
    <div className="ios-card hidden md:block overflow-x-auto rounded-2xl">
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          const req = targetRequestRef.current;
          if (file && req) {
            onAttachInvoice(req, file);
          }
          e.target.value = '';
          targetRequestRef.current = null;
        }}
      />

      <table className="w-full border-collapse text-left text-xs">
        <thead>
          <tr className="border-b border-slate-900/[0.12] bg-[#F1F5F9] text-xs font-semibold text-[#334155] dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-[#CBD5E1]">
            <th className="px-3 py-2.5">Заявка</th>
            <th className="px-3 py-2.5">Статус</th>
            <th className="px-3 py-2.5 text-right">Расчёт</th>
            <th className="px-3 py-2.5">Счёт (№ и сумма)</th>
            <th className="px-3 py-2.5">Дней</th>
            <th className="px-3 py-2.5">Приход</th>
            <th className="px-3 py-2.5 text-right">Действия</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-900/[0.1] dark:divide-white/[0.06]">
          {items.map(({ request, matchedItemsCount }) => {
            const receivedCount = request.items.filter((i) => i.received).length;
            const totalCount = request.items.length;
            const pct = totalCount > 0 ? Math.round((receivedCount / totalCount) * 100) : 0;
            const delta = formatInvoiceDelta(request.totalAmount, request.invoiceAmount);
            const isSelected = selectedId === request.id;
            const hasInvoiceData = Boolean(
              request.invoiceNumber ||
                request.invoiceAmount !== undefined ||
                request.invoiceFileName ||
                (request.invoices && request.invoices.length > 0)
            );
            const firstPdfInvoice = request.invoices?.find((inv) => Boolean(inv.fileName));
            const invoicesCount = request.invoices?.length ?? 0;
            const nextAction = getNextActionForRequest(request, {
              role: currentUserRole,
              currentUserId,
              isInOrganization,
              hasActiveDirector,
            });
            const canQuickAttach = canQuickAttachInvoiceInList({
              isInOrganization,
              role: currentUserRole,
              currentUserId,
              assignedBuyerId: request.assignedBuyerId,
            });
            const actionBadgeClass =
              nextAction.tone === 'green'
                ? 'bg-[#34C759]/14 text-[#1B7A34] dark:bg-[#30D158]/20 dark:text-[#30D158]'
                : nextAction.tone === 'amber'
                  ? 'bg-[#FFCC00]/20 text-[#8C6500] dark:bg-[#FFD60A]/18 dark:text-[#FFD60A]'
                  : 'bg-[#0062CC]/12 text-[#0062CC] dark:bg-[#0A84FF]/20 dark:text-[#64D2FF]';

            return (
              <tr
                key={request.id}
                onClick={() => onSelect(request.id)}
                className={`cursor-pointer transition-colors duration-150 ${
                  isSelected
                    ? 'bg-[#0062CC]/[0.10] dark:bg-[#0A84FF]/[0.18]'
                    : 'hover:bg-[#0062CC]/[0.055] active:bg-[#0062CC]/[0.12] dark:hover:bg-[#0A84FF]/[0.09] dark:active:bg-[#0A84FF]/[0.20]'
                }`}
              >
                <td className="max-w-[300px] px-3 py-2.5 align-top">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-mono text-xs font-medium whitespace-nowrap text-[#475569] tabular-nums dark:text-[#CBD5E1]">
                      {request.id}
                    </span>
                    <span className="text-xs whitespace-nowrap text-[#475569] dark:text-[#CBD5E1]">
                      от {formatDate(request.createdAt)}
                    </span>
                    {matchedItemsCount > 0 && (
                      <span className="ios-btn-blue rounded-full px-2 py-0.5 text-xs whitespace-nowrap">
                        Совпадений: {matchedItemsCount}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 font-semibold leading-snug text-[#1C1C1E] dark:text-[#F5F5F7]">
                    {request.title}
                  </div>
                  {(request.urgency === 'emergency' ||
                    request.urgency === 'urgent' ||
                    (request.siteId && sitesMap[request.siteId]) ||
                    (request.workshopId && workshopsMap[request.workshopId]) ||
                    request.assignedBuyerName ||
                    (isInOrganization && nextAction.isMyTurn)) && (
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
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
                      {!request.siteId && request.workshopId && workshopsMap[request.workshopId] && (
                        <span className="rounded-full bg-slate-900/[0.06] px-2 py-0.5 text-xs font-medium text-[#3A3A3C] dark:bg-white/[0.08] dark:text-[#D1D1D6]">
                          {workshopsMap[request.workshopId]}
                        </span>
                      )}
                      {request.assignedBuyerName && (
                        <span className="rounded-full bg-[#34C759]/12 px-2 py-0.5 text-xs font-medium text-[#1B7A34] dark:bg-[#30D158]/16 dark:text-[#30D158]">
                          Поставщик: {request.assignedBuyerName}
                        </span>
                      )}
                    </div>
                  )}
                </td>

                <td className="px-3 py-2.5 align-top">
                  <div className="space-y-1.5">
                    <StatusBadge status={request.status} isInOrganization={isInOrganization} />
                    <div>
                      <StatusProgressBar status={request.status} />
                    </div>
                  </div>
                </td>

                <td className="px-3 py-2.5 text-right align-top tabular-nums whitespace-nowrap">
                  <span className="font-mono font-medium text-[#475569] dark:text-[#CBD5E1]">
                    {formatCurrency(request.totalAmount)}
                  </span>
                </td>

                <td
                  className="px-3 py-2.5 align-top"
                  onClick={(e) => e.stopPropagation()}
                >
                  {hasInvoiceData ? (
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {request.invoiceNumber ? (
                          <span className="rounded-full border border-black/[0.08] bg-black/[0.04] px-2 py-0.5 font-mono text-xs font-medium whitespace-nowrap text-[#1C1C1E] dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#F5F5F7]">
                            № {request.invoiceNumber}
                          </span>
                        ) : (
                          <span className="text-xs text-[#475569] dark:text-[#CBD5E1]">№ —</span>
                        )}

                        {invoicesCount > 1 && (
                          <span className="rounded-full bg-[#0062CC]/12 px-1.5 py-0.5 text-xs font-semibold text-[#0062CC] dark:bg-[#0A84FF]/20 dark:text-[#64D2FF]">
                            {invoicesCount} сч.
                          </span>
                        )}

                        {request.invoiceAmount !== undefined && (
                          <span className="font-mono text-xs font-semibold whitespace-nowrap tabular-nums text-[#1C1C1E] dark:text-[#F5F5F7]">
                            {formatCurrency(request.invoiceAmount)}
                          </span>
                        )}

                        {delta && delta.tone !== 'equal' && (
                          <span
                            className={`font-mono text-xs font-medium whitespace-nowrap tabular-nums ${
                              delta.tone === 'over'
                                ? 'text-[#D70015] dark:text-[#FF6961]'
                                : 'text-[#248A3D] dark:text-[#30D158]'
                            }`}
                          >
                            ({delta.formatted})
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {request.invoiceFileName && (
                          <button
                            type="button"
                            onClick={() =>
                              onOpenInvoiceFile(
                                request.id,
                                firstPdfInvoice?.id,
                                firstPdfInvoice?.storagePath,
                                request.ownerId
                              )
                            }
                            title={`Открыть PDF: ${request.invoiceFileName}`}
                            className="inline-flex max-w-[130px] items-center gap-1 rounded-full border border-black/[0.08] bg-black/[0.04] px-2 py-0.5 text-xs font-medium text-[#1C1C1E] transition hover:-translate-y-0.5 hover:border-[#007AFF]/40 hover:text-[#007AFF] active:scale-95 dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:border-[#0A84FF]/50 dark:hover:text-[#0A84FF]"
                          >
                            <FileCheck2 className="h-3 w-3 shrink-0 text-[#34C759] dark:text-[#30D158]" />
                            <span className="truncate">{request.invoiceFileName}</span>
                          </button>
                        )}
                        {canQuickAttach && (
                          <button
                            type="button"
                            onClick={() => triggerUploadFor(request)}
                            title="Загрузить новый файл счёта (PDF)"
                            className="inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-transparent px-2 py-0.5 text-xs font-medium text-[#475569] transition hover:bg-black/[0.05] hover:text-[#1C1C1E] dark:border-white/[0.1] dark:text-[#CBD5E1] dark:hover:bg-white/[0.08] dark:hover:text-[#F5F5F7]"
                          >
                            <FileUp className="h-3 w-3" />
                            <span>{request.invoiceFileName ? 'Заменить' : 'PDF'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ) : canQuickAttach ? (
                    <button
                      type="button"
                      onClick={() => triggerUploadFor(request)}
                      className="inline-flex items-center gap-1 rounded-full border border-dashed border-slate-400/80 bg-slate-50 px-2.5 py-1 text-xs font-medium whitespace-nowrap text-[#334155] transition hover:border-[#0062CC] hover:bg-[#EFF6FF] hover:text-[#0062CC] dark:border-white/20 dark:bg-transparent dark:text-[#CBD5E1] dark:hover:border-[#0A84FF] dark:hover:bg-[#0A84FF]/10 dark:hover:text-[#0A84FF]"
                    >
                      <FileUp className="h-3.5 w-3.5" />
                      <span>Прикрепить счёт</span>
                    </button>
                  ) : (
                    <span className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                      {request.status === 'draft' ||
                      request.status === 'completed' ||
                      request.status === 'rejected'
                        ? '—'
                        : 'Ожидается счёт'}
                    </span>
                  )}
                </td>

                <td className="px-3 py-2.5 align-top">
                  <SlaBadge
                    status={request.status}
                    statusUpdatedAt={request.statusUpdatedAt}
                    expectedDeliveryDate={request.expectedDeliveryDate}
                  />
                </td>

                <td className="px-3 py-2.5 align-top">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-[#0F172A] tabular-nums dark:text-[#F5F5F7]">
                      {receivedCount}/{totalCount}
                    </span>
                    <div className="h-1.5 w-14 overflow-hidden rounded-full bg-slate-200 dark:bg-white/[0.12]">
                      <div
                        className={`h-full rounded-full transition-all ${
                          pct === 100
                            ? 'bg-[#34C759] dark:bg-[#30D158]'
                            : 'bg-[#007AFF] dark:bg-[#0A84FF]'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                </td>

                <td className="px-3 py-2.5 text-right align-top">
                  <div
                    className="inline-flex items-center justify-end gap-1.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {isInOrganization &&
                      nextAction.kind === 'take_in_work' &&
                      onQuickTakeInWork && (
                        <button
                          type="button"
                          onClick={() => onQuickTakeInWork(request)}
                          className="ios-btn-blue inline-flex items-center justify-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-semibold leading-none whitespace-nowrap"
                        >
                          <UserCheck className="h-3 w-3" />
                          <span className="leading-none">Взять себе</span>
                        </button>
                      )}
                    {sanitizeExternalUrl(request.emailUrl) && (
                      <a
                        href={sanitizeExternalUrl(request.emailUrl)}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Открыть цепочку в Яндекс.Почте"
                        className="inline-flex items-center justify-center gap-1 rounded-full border border-slate-900/[0.12] bg-white px-2.5 py-1.5 text-xs font-medium leading-none text-[#1C1C1E] transition hover:bg-slate-100 dark:border-white/[0.1] dark:bg-white/[0.07] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
                      >
                        <Mail className="h-3 w-3 text-[#475569] dark:text-[#CBD5E1]" />
                        <span className="leading-none">Почта</span>
                        <ExternalLink className="h-2.5 w-2.5 opacity-60" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => onSelect(request.id)}
                      className="inline-flex items-center justify-center gap-1 rounded-full border border-slate-900/[0.12] bg-white px-2.5 py-1.5 text-xs font-semibold leading-none text-[#1C1C1E] transition hover:bg-slate-100 dark:border-white/[0.1] dark:bg-white/[0.1] dark:text-[#F5F5F7] dark:hover:bg-white/[0.16]"
                    >
                      <PanelRightOpen className="h-3 w-3 text-[#475569] dark:text-[#CBD5E1]" />
                      <span className="leading-none">Открыть</span>
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
