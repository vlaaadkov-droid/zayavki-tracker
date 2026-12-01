import {
  AlertTriangle,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  FileCheck2,
  FileUp,
  History,
  Loader2,
  Mail,
  MessageSquare,
  Plus,
  ShieldCheck,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { STATUS_META, STATUS_ORDER } from '../constants/statuses';
import type { ProcurementRequest, RequestItem, RequestStatus } from '../types/procurement';
import {
  computeItemsTotal,
  formatCurrency,
  formatDateTime,
  formatInvoiceDelta,
} from '../utils/formatters';
import { getSlaInfo } from '../utils/sla';
import { buildAntonEmailText, buildSmartNudgeText } from '../utils/templates';
import { ItemsDesktopTable } from './ItemsDesktopTable';
import { ItemsMobileList } from './ItemsMobileList';
import { SlaBadge, StatusBadge } from './StatusBadge';

interface RequestDetailDrawerProps {
  request: ProcurementRequest | null;
  isParsingInvoice: boolean;
  showApprovalPrompt: boolean;
  invoiceParseWarning: string | null;
  onDismissApprovalPrompt: () => void;
  onClose: () => void;
  onUpdateRequest: (updated: ProcurementRequest) => Promise<void>;
  onChangeStatus: (request: ProcurementRequest, nextStatus: RequestStatus) => Promise<void>;
  onToggleItemReceived: (request: ProcurementRequest, itemId: string, received: boolean) => Promise<void>;
  onToggleAllItemsReceived: (request: ProcurementRequest, received: boolean) => Promise<void>;
  onDeleteRequest: (id: string) => Promise<void>;
  onAttachInvoiceFile: (request: ProcurementRequest, file: File) => Promise<void>;
  onOpenInvoiceFile: (requestId: string) => Promise<void>;
  onRemoveInvoiceFile: (request: ProcurementRequest) => Promise<void>;
  onExportExcel: (request: ProcurementRequest) => void;
  onOpenEmailTemplates: (request: ProcurementRequest) => void;
  onOpenAddItem: () => void;
  onOpenEditItem: (item: RequestItem) => void;
  onCopyText: (text: string, label: string) => void;
}

export function RequestDetailDrawer({
  request,
  isParsingInvoice,
  showApprovalPrompt,
  invoiceParseWarning,
  onDismissApprovalPrompt,
  onClose,
  onUpdateRequest,
  onChangeStatus,
  onToggleItemReceived,
  onToggleAllItemsReceived,
  onDeleteRequest,
  onAttachInvoiceFile,
  onOpenInvoiceFile,
  onRemoveInvoiceFile,
  onExportExcel,
  onOpenEmailTemplates,
  onOpenAddItem,
  onOpenEditItem,
  onCopyText,
}: RequestDetailDrawerProps) {
  const [onlyPendingItems, setOnlyPendingItems] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isInvoiceDragOver, setIsInvoiceDragOver] = useState(false);
  const invoiceInputRef = useRef<HTMLInputElement | null>(null);

  if (!request) return null;

  const receivedCount = request.items.filter((i) => i.received).length;
  const totalItems = request.items.length;
  const allReceived = totalItems > 0 && receivedCount === totalItems;
  const sla = getSlaInfo(request.status, request.statusUpdatedAt);
  const delta = formatInvoiceDelta(request.totalAmount, request.invoiceAmount);

  const visibleItems = onlyPendingItems
    ? request.items.filter((item) => !item.received)
    : request.items;

  const handleFieldPatch = (patch: Partial<ProcurementRequest>) => {
    void onUpdateRequest({
      ...request,
      ...patch,
    });
  };

  const handleDeleteItem = (itemId: string) => {
    const nextItems = request.items.filter((i) => i.id !== itemId);
    const nextTotal = computeItemsTotal(nextItems);
    void onUpdateRequest({
      ...request,
      items: nextItems,
      totalAmount: nextTotal,
    });
  };

  const canOfferApproval =
    showApprovalPrompt && (request.status === 'waiting_invoice' || request.status === 'draft');

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/45 backdrop-blur-md">
      <div className="ios-sheet flex h-full w-full max-w-[1340px] flex-col overflow-hidden sm:m-3 sm:h-[calc(100%-1.5rem)] sm:rounded-3xl">
        {/* Верхняя панель карточки */}
        <div className="mobile-safe-top flex items-start justify-between gap-3 border-b border-black/[0.07] px-4 pb-3.5 sm:px-5 dark:border-white/[0.09]">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-semibold text-[#6E6E73] tabular-nums dark:text-[#98989D]">
                {request.id}
              </span>
              <StatusBadge status={request.status} />
              <SlaBadge
                status={request.status}
                statusUpdatedAt={request.statusUpdatedAt}
                showHint={false}
              />
            </div>

            <input
              type="text"
              value={request.title}
              onChange={(e) => handleFieldPatch({ title: e.target.value })}
              aria-label="Название заявки"
              className="mt-1.5 w-full rounded-xl border border-transparent bg-transparent px-1.5 py-0.5 text-sm font-semibold text-[#1C1C1E] hover:border-black/10 focus:border-[#0062CC] focus:bg-white focus:outline-none sm:text-lg dark:text-[#F5F5F7] dark:hover:border-white/15 dark:focus:border-[#0066D6] dark:focus:bg-zinc-900"
            />
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {request.items.length > 0 && (
              <button
                type="button"
                onClick={() => onExportExcel(request)}
                title="Выгрузить заявку в Excel (.xlsx)"
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-black/[0.08] bg-black/[0.04] px-3 text-xs font-medium text-[#1C1C1E] transition hover:bg-black/[0.08] dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
              >
                <Download className="h-3.5 w-3.5 text-[#6E6E73] dark:text-[#98989D]" />
                <span className="hidden sm:inline">Скачать Excel</span>
              </button>
            )}

            {confirmDelete ? (
              <div className="flex items-center gap-1 rounded-full border border-[#FF3B30]/35 bg-[#FF3B30]/10 px-2.5 py-1">
                <span className="text-xs font-semibold text-[#D70015] dark:text-[#FF6961]">
                  Удалить?
                </span>
                <button
                  type="button"
                  onClick={() => void onDeleteRequest(request.id)}
                  className="rounded-full bg-[#FF3B30] px-2.5 py-0.5 text-xs font-semibold text-white hover:bg-[#D70015]"
                >
                  Да
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="rounded-full px-1.5 py-0.5 text-xs text-[#6E6E73] dark:text-[#98989D]"
                >
                  Нет
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                title="Удалить заявку"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-black/[0.08] bg-black/[0.04] text-[#6E6E73] transition hover:border-[#FF3B30]/40 hover:text-[#FF3B30] dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#98989D] dark:hover:text-[#FF453A]"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть карточку"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-black/[0.08] bg-black/[0.04] text-[#1C1C1E] transition hover:bg-black/[0.08] dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.15]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Тело drawer со скроллом */}
        <div className="safe-bottom-lg flex-1 overflow-y-auto px-3.5 pt-3.5 sm:px-5 sm:pt-5 space-y-4">
          {/* Предложение перевести на согласование после прикрепления счёта */}
          {canOfferApproval && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#0062CC]/25 bg-[#0062CC]/10 px-3.5 py-2.5 text-xs text-[#1C1C1E] dark:border-[#0066D6]/35 dark:bg-[#0066D6]/18 dark:text-[#F5F5F7]">
              <div className="flex items-center gap-2 font-medium">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#0062CC] dark:text-[#64D2FF]" />
                <span>
                  Счёт прикреплён! Перевести заявку в «На согласовании (Руководитель)»?
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={async () => {
                    await onChangeStatus(request, 'waiting_approval');
                    onDismissApprovalPrompt();
                  }}
                  className="ios-btn-blue rounded-full px-3.5 py-1.5 text-[13px] transition"
                >
                  На согласование
                </button>
                <button
                  type="button"
                  onClick={onDismissApprovalPrompt}
                  aria-label="Скрыть подсказку"
                  className="rounded-full p-1 text-[#6E6E73] hover:bg-black/[0.06] dark:text-[#98989D] dark:hover:bg-white/[0.1]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* SLA предупреждение с быстрым напоминанием */}
          {sla.level !== 'none' && sla.hint && (
            <div
              className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 text-xs ${
                sla.level === 'danger'
                  ? 'border-[#FF3B30]/25 bg-[#FF3B30]/10 text-[#D70015] dark:border-[#FF453A]/30 dark:bg-[#FF453A]/15 dark:text-[#FF6961]'
                  : 'border-[#FF9500]/30 bg-[#FF9500]/10 text-[#B25000] dark:border-[#FF9F0A]/30 dark:bg-[#FF9F0A]/15 dark:text-[#FFB340]'
              }`}
            >
              <div className="flex items-center gap-2 font-medium">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>
                  {sla.hint} — на этапе уже {sla.days} дн.
                </span>
              </div>
              <button
                type="button"
                onClick={() =>
                  onCopyText(buildSmartNudgeText(request), 'Текст напоминания')
                }
                className="inline-flex items-center gap-1 rounded-full border border-current/25 bg-white/70 px-3 py-1 font-medium transition hover:bg-white dark:bg-black/30 dark:hover:bg-black/50"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                <span>Скопировать напоминание</span>
              </button>
            </div>
          )}

          {/* Баннер при 100% приходе позиций */}
          {allReceived && request.status !== 'completed' && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#34C759]/30 bg-[#34C759]/12 px-3.5 py-2.5 text-xs text-[#1C1C1E] dark:border-[#30D158]/30 dark:bg-[#30D158]/15 dark:text-[#F5F5F7]">
              <div className="flex items-center gap-2 font-medium">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#34C759] dark:text-[#30D158]" />
                <span>
                  Все позиции получены ({receivedCount}/{totalItems}). Можно закрывать заявку.
                </span>
              </div>
              <button
                type="button"
                onClick={() => void onChangeStatus(request, 'completed')}
                className="rounded-full bg-[#34C759] px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-[#28B34B] dark:bg-[#30D158] dark:text-black"
              >
                Перевести в «Закрыто»
              </button>
            </div>
          )}

          {/* Блок управления и метаданных */}
          <div className="ios-card grid grid-cols-1 gap-3 rounded-2xl p-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="block text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">
                Статус заявки
              </label>
              <div className="relative mt-1">
                <select
                  value={request.status}
                  onChange={(e) =>
                    void onChangeStatus(request, e.target.value as RequestStatus)
                  }
                  className="w-full appearance-none rounded-xl border border-black/[0.08] bg-white/80 py-2 pr-9 pl-3 text-xs font-semibold text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:focus:border-[#0066D6]"
                >
                {STATUS_ORDER.map((status) => (
                  <option key={status} value={status}>
                    {STATUS_META[status].label}
                  </option>
                ))}
                </select>
                <ChevronDown className="pointer-events-none absolute top-1/2 right-3 h-3.5 w-3.5 -translate-y-1/2 text-[#6E6E73] dark:text-[#98989D]" />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">
                Расчётная сумма
              </label>
              <div className="mt-1 flex h-[34px] items-center justify-between rounded-xl border border-black/[0.07] bg-black/[0.03] px-3 font-mono text-xs font-semibold tabular-nums text-[#1C1C1E] dark:border-white/[0.08] dark:bg-white/[0.05] dark:text-[#F5F5F7]">
                <span>{formatCurrency(request.totalAmount)}</span>
                {delta && (
                  <span
                    className={`text-[11px] font-medium ${
                      delta.tone === 'over'
                        ? 'text-[#D70015] dark:text-[#FF6961]'
                        : delta.tone === 'under'
                          ? 'text-[#248A3D] dark:text-[#30D158]'
                          : 'text-[#8E8E93]'
                    }`}
                  >
                    {delta.formatted}
                  </span>
                )}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">
                Номер счёта
              </label>
              <input
                type="text"
                value={request.invoiceNumber ?? ''}
                onChange={(e) =>
                  handleFieldPatch({ invoiceNumber: e.target.value || undefined })
                }
                placeholder="Напр. СЧ-4812"
                className="mt-1 w-full rounded-xl border border-black/[0.08] bg-white/80 px-3 py-2 font-mono text-xs text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:focus:border-[#0066D6]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">
                Сумма по счёту (₽)
              </label>
              <input
                type="number"
                step="0.01"
                value={request.invoiceAmount ?? ''}
                onChange={(e) => {
                  const val = e.target.value;
                  handleFieldPatch({
                    invoiceAmount: val === '' ? undefined : Number(val),
                  });
                }}
                placeholder="Финальная сумма"
                className="mt-1 w-full rounded-xl border border-black/[0.08] bg-white/80 px-3 py-2 font-mono text-xs tabular-nums text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:focus:border-[#0066D6]"
              />
            </div>

            {/* Блок загрузки и просмотра файла счёта (PDF) */}
            <div className="sm:col-span-2 lg:col-span-4">
              <label className="block text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">
                Файл счёта (PDF) — автозаполнение номера и суммы
              </label>
              <input
                ref={invoiceInputRef}
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void onAttachInvoiceFile(request, file);
                  e.target.value = '';
                }}
              />
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsInvoiceDragOver(true);
                }}
                onDragLeave={(e) => {
                  e.stopPropagation();
                  setIsInvoiceDragOver(false);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsInvoiceDragOver(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) void onAttachInvoiceFile(request, file);
                }}
                className={`mt-1 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-dashed px-3.5 py-2.5 text-xs transition ${
                  isInvoiceDragOver
                    ? 'border-[#0062CC] bg-[#0062CC]/10 dark:border-[#0066D6] dark:bg-[#0066D6]/15'
                    : 'border-black/15 bg-black/[0.025] dark:border-white/15 dark:bg-white/[0.03]'
                }`}
              >
                {isParsingInvoice ? (
                  <div className="flex items-center gap-2 font-medium text-[#0062CC] dark:text-[#64D2FF]">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Читаем PDF-счёт и распознаём номер и сумму...</span>
                  </div>
                ) : request.invoiceFileName ? (
                  <>
                    <div className="flex items-center gap-2 min-w-0">
                      <FileCheck2 className="h-4 w-4 shrink-0 text-[#34C759] dark:text-[#30D158]" />
                      <span className="truncate font-mono font-medium text-[#1C1C1E] dark:text-[#F5F5F7]">
                        {request.invoiceFileName}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void onOpenInvoiceFile(request.id)}
                        className="ios-btn-blue inline-flex items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] transition"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>Открыть PDF</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => invoiceInputRef.current?.click()}
                        className="inline-flex items-center justify-center gap-1.5 rounded-full border border-slate-900/[0.12] bg-white px-3 py-1.5 text-xs font-medium leading-none text-[#1C1C1E] transition hover:bg-slate-100 dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
                      >
                        <FileUp className="h-3.5 w-3.5" />
                        <span className="leading-none">Заменить</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void onRemoveInvoiceFile(request)}
                        title="Удалить файл счёта"
                        className="inline-flex items-center justify-center rounded-full border border-slate-900/[0.12] bg-white p-1.5 text-[#6E6E73] transition hover:text-[#FF3B30] dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#98989D] dark:hover:text-[#FF453A]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <span className="text-[#6E6E73] dark:text-[#98989D]">
                      Перетащите PDF-счёт от Антона сюда или выберите файл — номер и сумма подставятся автоматически
                    </span>
                    <button
                      type="button"
                      onClick={() => invoiceInputRef.current?.click()}
                      className="ios-btn-blue inline-flex items-center justify-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] transition"
                    >
                      <FileUp className="h-3.5 w-3.5" />
                      <span>Загрузить счёт (PDF)</span>
                    </button>
                  </>
                )}
              </div>
              {invoiceParseWarning && (
                <p className="mt-1.5 text-[11px] font-medium text-[#B25000] dark:text-[#FFB340]">
                  {invoiceParseWarning}
                </p>
              )}
            </div>

            {/* Ссылка на Яндекс.Почту и шаблоны писем */}
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">
                Ссылка на цепочку в Яндекс.Почте
              </label>
              <div className="mt-1 flex gap-1.5">
                <input
                  type="url"
                  value={request.emailUrl ?? ''}
                  onChange={(e) =>
                    handleFieldPatch({ emailUrl: e.target.value.trim() || undefined })
                  }
                  placeholder="https://mail.yandex.ru/..."
                  className="min-w-0 flex-1 rounded-xl border border-black/[0.08] bg-white/80 px-3 py-2 text-xs text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:focus:border-[#0066D6]"
                />
                {request.emailUrl && (
                  <a
                    href={request.emailUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-black/[0.08] bg-black/[0.04] px-3 py-2 text-xs font-medium text-[#1C1C1E] transition hover:bg-black/[0.08] dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#F5F5F7]"
                  >
                    <Mail className="h-3.5 w-3.5" />
                    <ExternalLink className="h-3 w-3 opacity-70" />
                  </a>
                )}
              </div>
            </div>

            <div className="sm:col-span-2 flex flex-wrap items-end gap-2">
              <button
                type="button"
                onClick={() =>
                  onCopyText(buildAntonEmailText(request.title), 'Текст письма Антону')
                }
                className="inline-flex items-center justify-center gap-1.5 rounded-full border border-slate-900/[0.12] bg-white px-3.5 py-2 text-xs font-medium leading-none text-[#1C1C1E] transition hover:bg-slate-100 dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
              >
                <Copy className="h-3.5 w-3.5 text-[#6E6E73] dark:text-[#98989D]" />
                <span className="leading-none">Скопировать текст письма</span>
              </button>

              <button
                type="button"
                onClick={() => onOpenEmailTemplates(request)}
                className="ios-btn-blue inline-flex items-center justify-center gap-1.5 rounded-full px-3.5 py-2 text-[13px] transition"
              >
                <Mail className="h-3.5 w-3.5" />
                <span>Шаблоны писем</span>
              </button>
            </div>

            <div className="sm:col-span-2 lg:col-span-4">
              <label className="block text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">
                Заметки / комментарии / причина отклонения
              </label>
              <textarea
                rows={2}
                value={request.notes}
                onChange={(e) => handleFieldPatch({ notes: e.target.value })}
                placeholder="Комментарии по доставке, поставщику, счёту или причине отклонения..."
                className="mt-1 w-full rounded-xl border border-black/[0.08] bg-white/80 px-3 py-2 text-xs text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:focus:border-[#0066D6]"
              />
            </div>

            {/* Сворачиваемая история этапов */}
            <div className="sm:col-span-2 lg:col-span-4 border-t border-black/[0.06] pt-2.5 dark:border-white/[0.08]">
              <button
                type="button"
                onClick={() => setShowHistory((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6E6E73] hover:text-[#1C1C1E] dark:text-[#98989D] dark:hover:text-[#F5F5F7]"
              >
                <History className="h-3.5 w-3.5" />
                <span>История этапов ({request.statusHistory.length})</span>
                {showHistory ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>

              {showHistory && (
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {request.statusHistory.map((entry, idx) => (
                    <div
                      key={`${entry.status}-${entry.changedAt}-${idx}`}
                      className="inline-flex items-center gap-1.5 rounded-full border border-black/[0.07] bg-black/[0.03] px-2.5 py-1 text-[11px] dark:border-white/[0.09] dark:bg-white/[0.05]"
                    >
                      <StatusBadge status={entry.status} compact />
                      <span className="font-mono text-[#6E6E73] dark:text-[#98989D]">
                        {formatDateTime(entry.changedAt)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Панель позиций */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-3">
                <h3 className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                  Позиции{' '}
                  <span className="font-mono text-xs font-medium text-[#6E6E73] tabular-nums dark:text-[#98989D]">
                    ({receivedCount}/{totalItems} получено)
                  </span>
                </h3>
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[#6E6E73] dark:text-[#98989D]">
                  <input
                    type="checkbox"
                    checked={onlyPendingItems}
                    onChange={(e) => setOnlyPendingItems(e.target.checked)}
                    className="h-3.5 w-3.5 rounded accent-[#0062CC]"
                  />
                  <span>Только не полученные</span>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {totalItems > 0 && (
                  <button
                    type="button"
                    onClick={() => void onToggleAllItemsReceived(request, !allReceived)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-black/[0.08] bg-black/[0.04] px-3 py-1.5 text-xs font-medium text-[#1C1C1E] transition hover:bg-black/[0.08] dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
                  >
                    {allReceived ? (
                      <>
                        <Square className="h-3.5 w-3.5 text-[#6E6E73] dark:text-[#98989D]" />
                        <span>Снять все</span>
                      </>
                    ) : (
                      <>
                        <CheckSquare className="h-3.5 w-3.5 text-[#34C759] dark:text-[#30D158]" />
                        <span>Отметить все</span>
                      </>
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={onOpenAddItem}
                  className="inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-black/[0.04] px-3 py-1.5 text-xs font-medium text-[#1C1C1E] transition hover:bg-black/[0.08] dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Добавить позицию</span>
                </button>
              </div>
            </div>

            {visibleItems.length === 0 ? (
              <div className="ios-card rounded-2xl p-6 text-center text-xs text-[#6E6E73] dark:text-[#98989D]">
                {request.items.length === 0
                  ? 'В этой заявке пока нет позиций. Добавьте первую позицию вручную.'
                  : 'Все позиции в списке уже отмечены как полученные.'}
              </div>
            ) : (
              <>
                <ItemsDesktopTable
                  items={visibleItems}
                  allItemsCount={totalItems}
                  receivedItemsCount={receivedCount}
                  onToggleReceived={(itemId, rec) =>
                    void onToggleItemReceived(request, itemId, rec)
                  }
                  onToggleAllReceived={(rec) =>
                    void onToggleAllItemsReceived(request, rec)
                  }
                  onEditItem={onOpenEditItem}
                  onDeleteItem={handleDeleteItem}
                  onCopyText={onCopyText}
                />
                <ItemsMobileList
                  items={visibleItems}
                  onToggleReceived={(itemId, rec) =>
                    void onToggleItemReceived(request, itemId, rec)
                  }
                  onEditItem={onOpenEditItem}
                  onDeleteItem={handleDeleteItem}
                  onCopyText={onCopyText}
                />
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
