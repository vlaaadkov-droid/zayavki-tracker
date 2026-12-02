import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Mail,
  Plus,
  ReceiptText,
  Send,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { STATUS_ORDER, getStatusMeta } from '../constants/statuses';
import { useWorkspacePrefs } from '../contexts/WorkspacePrefsContext';
import { summarizeRequestInvoices } from '../services/storageService';
import type {
  InvoicePaymentStatus,
  ProcurementRequest,
  RequestInvoice,
  RequestItem,
  RequestStatus,
} from '../types/procurement';
import {
  computeItemsTotal,
  formatCurrency,
  formatDate,
} from '../utils/formatters';
import { getSlaInfo } from '../utils/sla';
import { CustomSelect } from './CustomSelect';
import { ItemsDesktopTable } from './ItemsDesktopTable';
import { ItemsMobileList } from './ItemsMobileList';
import { StatusBadge } from './StatusBadge';

interface RequestDetailDrawerProps {
  request: ProcurementRequest | null;
  isParsingInvoice: boolean;
  showApprovalPrompt: boolean;
  invoiceParseWarning: string | null;
  onDismissApprovalPrompt: () => void;
  onClose: () => void;
  onUpdateRequest: (updated: ProcurementRequest) => Promise<void>;
  onUpdateRequestMeta: (updated: ProcurementRequest) => Promise<void>;
  onChangeStatus: (request: ProcurementRequest, nextStatus: RequestStatus) => Promise<void>;
  onChangeReceivedQuantity: (
    request: ProcurementRequest,
    itemId: string,
    receivedQuantity: number
  ) => Promise<void>;
  onToggleItemReceived: (
    request: ProcurementRequest,
    itemId: string,
    received: boolean
  ) => Promise<void>;
  onToggleAllItemsReceived: (request: ProcurementRequest, received: boolean) => Promise<void>;
  onDeleteRequest: (id: string) => Promise<void>;
  onAttachInvoiceFile: (
    request: ProcurementRequest,
    file: File,
    targetInvoiceId?: string
  ) => Promise<void>;
  onAddManualInvoice: (request: ProcurementRequest) => Promise<void>;
  onUpdateInvoice: (
    request: ProcurementRequest,
    invoiceId: string,
    patch: Partial<RequestInvoice>
  ) => Promise<void>;
  onDeleteInvoice: (request: ProcurementRequest, invoiceId: string) => Promise<void>;
  onOpenInvoiceFile: (
    requestId: string,
    invoiceId?: string,
    storagePath?: string
  ) => Promise<void>;
  onExportExcel: (request: ProcurementRequest) => void;
  onOpenEmailTemplates: (request: ProcurementRequest) => void;
  onOpenAddItem: () => void;
  onOpenEditItem: (item: RequestItem) => void;
  onCopyText: (text: string, label: string) => void;
}

const DEBOUNCE_DELAY_MS = 600;

const PAYMENT_STATUS_OPTIONS: Array<{ value: InvoicePaymentStatus; label: string }> = [
  { value: 'unpaid', label: 'Не оплачен' },
  { value: 'approved', label: 'Согласован' },
  { value: 'paid', label: 'Оплачен' },
];

function getQuickNextStatusAction(
  status: RequestStatus
): { next: RequestStatus; label: string; tone: 'blue' | 'amber' | 'green' } | null {
  switch (status) {
    case 'draft':
      return { next: 'waiting_invoice', label: 'Отправить в работу', tone: 'blue' };
    case 'waiting_invoice':
      return { next: 'waiting_approval', label: 'На согласование', tone: 'blue' };
    case 'waiting_approval':
      return { next: 'in_delivery', label: 'Согласовано · в поставку', tone: 'blue' };
    case 'in_delivery':
    case 'partial':
      return { next: 'completed', label: 'Получено полностью', tone: 'green' };
    case 'completed':
    case 'rejected':
      return null;
  }
}

interface InvoiceDraftValues {
  number: string;
  supplier: string;
  amount: string;
}

function toInvoiceDraftMap(invoices: RequestInvoice[]): Record<string, InvoiceDraftValues> {
  const map: Record<string, InvoiceDraftValues> = {};
  for (const inv of invoices) {
    map[inv.id] = {
      number: inv.number ?? '',
      supplier: inv.supplier ?? '',
      amount: inv.amount !== undefined && !Number.isNaN(inv.amount) ? String(inv.amount) : '',
    };
  }
  return map;
}

export function RequestDetailDrawer({
  request,
  isParsingInvoice,
  showApprovalPrompt,
  invoiceParseWarning,
  onDismissApprovalPrompt,
  onClose,
  onUpdateRequest,
  onUpdateRequestMeta,
  onChangeStatus,
  onChangeReceivedQuantity,
  onToggleItemReceived,
  onToggleAllItemsReceived,
  onDeleteRequest,
  onAttachInvoiceFile,
  onAddManualInvoice,
  onUpdateInvoice,
  onDeleteInvoice,
  onOpenInvoiceFile,
  onExportExcel,
  onOpenEmailTemplates,
  onOpenAddItem,
  onOpenEditItem,
  onCopyText,
}: RequestDetailDrawerProps) {
  const workspacePrefs = useWorkspacePrefs();
  const pdfInputRef = useRef<HTMLInputElement>(null);
  const perInvoiceInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const [isPdfDragging, setIsPdfDragging] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmDeleteInvoiceId, setConfirmDeleteInvoiceId] = useState<string | null>(null);

  // Локальные черновики для защиты от сетевого шторма при вводе текста
  const [titleDraft, setTitleDraft] = useState(request?.title ?? '');
  const [emailUrlDraft, setEmailUrlDraft] = useState(request?.emailUrl ?? '');
  const [notesDraft, setNotesDraft] = useState(request?.notes ?? '');
  const [expectedDeliveryDateDraft, setExpectedDeliveryDateDraft] = useState(
    request?.expectedDeliveryDate ?? ''
  );
  const [invoiceDrafts, setInvoiceDrafts] = useState<Record<string, InvoiceDraftValues>>(() =>
    toInvoiceDraftMap(request?.invoices ?? [])
  );

  const metaTimerRef = useRef<number | null>(null);
  const metaDirtyRef = useRef(false);
  const invoiceTimersRef = useRef<Map<string, number>>(new Map());
  const dirtyInvoicesRef = useRef<Set<string>>(new Set());

  const latestMetaRef = useRef({
    request,
    title: titleDraft,
    emailUrl: emailUrlDraft,
    notes: notesDraft,
    expectedDeliveryDate: expectedDeliveryDateDraft,
  });
  latestMetaRef.current = {
    request,
    title: titleDraft,
    emailUrl: emailUrlDraft,
    notes: notesDraft,
    expectedDeliveryDate: expectedDeliveryDateDraft,
  };

  const latestInvoicesRef = useRef({ request, invoiceDrafts });
  latestInvoicesRef.current = { request, invoiceDrafts };

  const flushMetaDraft = useCallback(() => {
    if (metaTimerRef.current !== null) {
      window.clearTimeout(metaTimerRef.current);
      metaTimerRef.current = null;
    }
    if (!metaDirtyRef.current) return;
    const {
      request: currentReq,
      title,
      emailUrl,
      notes,
      expectedDeliveryDate,
    } = latestMetaRef.current;
    metaDirtyRef.current = false;
    if (!currentReq) return;

    const normalizedTitle = title.trim() ? title : currentReq.title;
    const normalizedEmail = emailUrl.trim() || undefined;
    const normalizedEta = expectedDeliveryDate.trim() || undefined;
    if (
      normalizedTitle === currentReq.title &&
      (normalizedEmail ?? '') === (currentReq.emailUrl ?? '') &&
      notes === (currentReq.notes ?? '') &&
      (normalizedEta ?? '') === (currentReq.expectedDeliveryDate ?? '')
    ) {
      return;
    }

    void onUpdateRequestMeta({
      ...currentReq,
      title: normalizedTitle,
      emailUrl: normalizedEmail,
      notes,
      expectedDeliveryDate: normalizedEta,
    });
  }, [onUpdateRequestMeta]);

  const flushInvoiceDraft = useCallback(
    (invoiceId: string) => {
      const timer = invoiceTimersRef.current.get(invoiceId);
      if (timer !== undefined) {
        window.clearTimeout(timer);
        invoiceTimersRef.current.delete(invoiceId);
      }
      if (!dirtyInvoicesRef.current.has(invoiceId)) return;
      dirtyInvoicesRef.current.delete(invoiceId);

      const { request: currentReq, invoiceDrafts: drafts } = latestInvoicesRef.current;
      if (!currentReq) return;
      const existing = (currentReq.invoices ?? []).find((inv) => inv.id === invoiceId);
      const draft = drafts[invoiceId];
      if (!existing || !draft) return;

      const parsedAmount =
        draft.amount.trim() === ''
          ? undefined
          : Number(draft.amount.replace(',', '.'));
      const validAmount =
        parsedAmount !== undefined && Number.isFinite(parsedAmount) && parsedAmount >= 0
          ? parsedAmount
          : undefined;

      if (
        draft.number === (existing.number ?? '') &&
        draft.supplier === (existing.supplier ?? '') &&
        validAmount === existing.amount
      ) {
        return;
      }

      void onUpdateInvoice(currentReq, invoiceId, {
        number: draft.number,
        supplier: draft.supplier,
        amount: validAmount,
      });
    },
    [onUpdateInvoice]
  );

  const flushAllDrafts = useCallback(() => {
    flushMetaDraft();
    for (const invoiceId of Array.from(dirtyInvoicesRef.current)) {
      flushInvoiceDraft(invoiceId);
    }
  }, [flushInvoiceDraft, flushMetaDraft]);

  // Синхронизация при открытии другой заявки или изменении негрязных полей извне
  const currentRequestId = request?.id ?? null;
  useEffect(() => {
    if (metaTimerRef.current !== null) {
      window.clearTimeout(metaTimerRef.current);
      metaTimerRef.current = null;
    }
    for (const timer of invoiceTimersRef.current.values()) {
      window.clearTimeout(timer);
    }
    invoiceTimersRef.current.clear();
    metaDirtyRef.current = false;
    dirtyInvoicesRef.current.clear();

    setTitleDraft(request?.title ?? '');
    setEmailUrlDraft(request?.emailUrl ?? '');
    setNotesDraft(request?.notes ?? '');
    setExpectedDeliveryDateDraft(request?.expectedDeliveryDate ?? '');
    setInvoiceDrafts(toInvoiceDraftMap(request?.invoices ?? []));
    setConfirmDeleteId(null);
    setConfirmDeleteInvoiceId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentRequestId]);

  useEffect(() => {
    if (!request) return;
    if (!metaDirtyRef.current) {
      setTitleDraft(request.title ?? '');
      setEmailUrlDraft(request.emailUrl ?? '');
      setNotesDraft(request.notes ?? '');
      setExpectedDeliveryDateDraft(request.expectedDeliveryDate ?? '');
    }
    setInvoiceDrafts((prev) => {
      const next: Record<string, InvoiceDraftValues> = { ...prev };
      const existingIds = new Set<string>();
      for (const inv of request.invoices ?? []) {
        existingIds.add(inv.id);
        if (!dirtyInvoicesRef.current.has(inv.id)) {
          next[inv.id] = {
            number: inv.number ?? '',
            supplier: inv.supplier ?? '',
            amount:
              inv.amount !== undefined && !Number.isNaN(inv.amount) ? String(inv.amount) : '',
          };
        }
      }
      for (const key of Object.keys(next)) {
        if (!existingIds.has(key)) {
          delete next[key];
        }
      }
      return next;
    });
  }, [request]);

  // Очистка таймеров при размонтировании
  useEffect(() => {
    return () => {
      if (metaTimerRef.current !== null) {
        window.clearTimeout(metaTimerRef.current);
      }
      for (const timer of invoiceTimersRef.current.values()) {
        window.clearTimeout(timer);
      }
    };
  }, []);

  if (!request) return null;

  const scheduleMetaSave = () => {
    metaDirtyRef.current = true;
    if (metaTimerRef.current !== null) {
      window.clearTimeout(metaTimerRef.current);
    }
    metaTimerRef.current = window.setTimeout(() => {
      flushMetaDraft();
    }, DEBOUNCE_DELAY_MS);
  };

  const scheduleInvoiceSave = (invoiceId: string) => {
    dirtyInvoicesRef.current.add(invoiceId);
    const existingTimer = invoiceTimersRef.current.get(invoiceId);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
    }
    const timer = window.setTimeout(() => {
      flushInvoiceDraft(invoiceId);
    }, DEBOUNCE_DELAY_MS);
    invoiceTimersRef.current.set(invoiceId, timer);
  };

  const handleCloseDrawer = () => {
    flushAllDrafts();
    onClose();
  };

  const invoices = request.invoices ?? [];
  const invoiceSummary = summarizeRequestInvoices(invoices);
  const invoiceTotalAmount = invoiceSummary.invoiceAmount ?? 0;
  const paidInvoicesCount = invoices.filter((inv) => inv.paymentStatus === 'paid').length;
  const itemsTotal = computeItemsTotal(request.items);
  const invoiceDelta =
    invoiceTotalAmount > 0 && itemsTotal > 0 ? invoiceTotalAmount - itemsTotal : null;

  const receivedCount = request.items.filter((i) => i.received).length;
  const allReceived = request.items.length > 0 && receivedCount === request.items.length;

  const quickNext = getQuickNextStatusAction(request.status);
  const slaInfo = getSlaInfo(
    request.status,
    request.statusUpdatedAt,
    Date.now(),
    request.expectedDeliveryDate,
    workspacePrefs
  );

  const handlePdfDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsPdfDragging(false);
    const files = Array.from(e.dataTransfer.files);
    if (files.length > 0) {
      void onAttachInvoiceFile(request, files[0]);
    }
  };

  const statusOptions = STATUS_ORDER.map((s) => ({
    value: s,
    label: getStatusMeta(s, workspacePrefs).label,
  }));

  const handleDeleteItem = (itemId: string) => {
    const nextItems = request.items.filter((i) => i.id !== itemId);
    void onUpdateRequest({
      ...request,
      items: nextItems,
      totalAmount: computeItemsTotal(nextItems),
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end ios-overlay backdrop-blur-md"
      onClick={handleCloseDrawer}
    >
      <aside
        className="ios-sheet relative flex h-full w-full max-w-[960px] flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Шапка карточки */}
        <header className="border-b border-[var(--border-subtle)] px-5 py-4 sm:px-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-lg bg-[var(--surface-hover)] px-2.5 py-1 text-[12px] font-bold text-[var(--text-primary)] tabular-nums">
                  {request.id}
                </span>
                <StatusBadge status={request.status} />
                {(slaInfo.level === 'warning' || slaInfo.level === 'danger') && slaInfo.hint && (
                  <span
                    className={
                      slaInfo.level === 'danger' ? 'ios-badge ios-badge-red' : 'ios-badge ios-badge-amber'
                    }
                  >
                    {slaInfo.hint}
                  </span>
                )}
                {slaInfo.level === 'none' && request.expectedDeliveryDate && (
                  <span className="ios-badge ios-badge-blue">
                    План поставки: {formatDate(request.expectedDeliveryDate)}
                  </span>
                )}
              </div>

              <input
                type="text"
                value={titleDraft}
                onChange={(e) => {
                  setTitleDraft(e.target.value);
                  scheduleMetaSave();
                }}
                onBlur={flushMetaDraft}
                placeholder="Название заявки"
                className="w-full rounded-xl border border-transparent bg-transparent px-1.5 py-1 text-[18px] font-bold text-[var(--text-primary)] transition hover:border-[var(--border-subtle)] focus:border-[var(--accent-blue)] focus:bg-[var(--surface-hover)] focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenEmailTemplates(request)}
                className="ios-btn-blue h-9 px-3.5 text-[13px]"
                title={`Подготовить письмо (${workspacePrefs.supplyName} / ${workspacePrefs.directorGreeting})`}
              >
                <Mail className="h-4 w-4" />
                <span className="hidden sm:inline">Письмо</span>
              </button>

              <button
                type="button"
                onClick={() => onExportExcel(request)}
                className="ios-btn-secondary h-9 px-3 text-[13px]"
                title="Скачать заявку в Excel"
              >
                <FileSpreadsheet className="h-4 w-4 text-[#248A3D]" />
                <span className="hidden md:inline">Excel</span>
              </button>

              <button
                type="button"
                onClick={handleCloseDrawer}
                aria-label="Закрыть карточку"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-hover)] text-[var(--text-primary)] transition hover:bg-[var(--surface-active)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Быстрая смена статуса и удаление */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="w-[240px]">
                <CustomSelect
                  value={request.status}
                  onChange={(val) => {
                    flushAllDrafts();
                    void onChangeStatus(request, val as RequestStatus);
                  }}
                  options={statusOptions}
                />
              </div>

              {quickNext && (
                <button
                  type="button"
                  onClick={() => {
                    flushAllDrafts();
                    void onChangeStatus(request, quickNext.next);
                  }}
                  className={
                    quickNext.tone === 'green'
                      ? 'ios-btn-green h-9 px-3.5 text-[12.5px]'
                      : 'ios-btn-secondary h-9 px-3.5 text-[12.5px]'
                  }
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>{quickNext.label}</span>
                </button>
              )}
            </div>

            {confirmDeleteId === request.id ? (
              <div className="flex items-center gap-2 rounded-full border border-red-500/35 bg-red-500/10 px-3 py-1">
                <span className="text-[12px] font-medium text-red-400">
                  Удалить заявку?
                </span>
                <button
                  type="button"
                  onClick={() => void onDeleteRequest(request.id)}
                  className="rounded-full bg-red-600 px-2.5 py-0.5 text-[11.5px] font-semibold text-white hover:bg-red-500"
                >
                  Да
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(null)}
                  className="text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  Нет
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDeleteId(request.id)}
                className="flex h-9 items-center gap-1.5 rounded-full border border-red-500/20 bg-red-500/5 px-3 text-[12.5px] font-medium text-red-400 transition hover:border-red-500/40 hover:bg-red-500/15"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Удалить</span>
              </button>
            )}
          </div>
        </header>

        {/* Прокручиваемое содержимое */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-6">
          {/* Подсказка согласования после распознавания счёта */}
          {showApprovalPrompt && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-4 py-3">
              <div className="flex items-start gap-2.5 text-[13px] text-[var(--text-primary)]">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <div>
                  <div className="font-semibold">
                    Счёт прикреплён — перевести заявку на согласование ({workspacePrefs.directorGreeting})?
                  </div>
                  <div className="text-[12px] text-[var(--text-secondary)]">
                    Статус станет «На согласовании», а таймер SLA начнёт отсчёт с сегодняшнего дня.
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void onChangeStatus(request, 'waiting_approval');
                    onDismissApprovalPrompt();
                  }}
                  className="ios-btn-blue h-8 px-3 text-[12px]"
                >
                  Перевести
                </button>
                <button
                  type="button"
                  onClick={onDismissApprovalPrompt}
                  className="ios-btn-secondary h-8 px-3 text-[12px]"
                >
                  Позже
                </button>
              </div>
            </div>
          )}

          {invoiceParseWarning && (
            <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-[12.5px] text-amber-200">
              {invoiceParseWarning}
            </div>
          )}

          {/* Секция «Счета по заявке» (мульти-счета + загрузка PDF/скана) */}
          <section
            onDragOver={(e) => {
              e.preventDefault();
              setIsPdfDragging(true);
            }}
            onDragLeave={() => setIsPdfDragging(false)}
            onDrop={handlePdfDrop}
            className={`ios-card space-y-3.5 p-4 transition ${
              isPdfDragging ? 'border-[var(--accent-blue)] ring-2 ring-[var(--accent-blue)]/30' : ''
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <ReceiptText className="h-4 w-4 text-[var(--accent-blue)]" />
                <h3 className="text-[14px] font-bold text-[var(--text-primary)]">
                  Счета по заявке
                </h3>
                {invoices.length > 0 && (
                  <span className="ios-badge ios-badge-gray tabular-nums">
                    {invoices.length} шт. · {formatCurrency(invoiceTotalAmount)}
                  </span>
                )}
                {paidInvoicesCount > 0 && (
                  <span className="ios-badge ios-badge-green tabular-nums">
                    Оплачено: {paidInvoicesCount} из {invoices.length}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={pdfInputRef}
                  type="file"
                  accept=".pdf,.xlsx,.xls,.png,.jpg,.jpeg"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void onAttachInvoiceFile(request, file);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  disabled={isParsingInvoice}
                  onClick={() => pdfInputRef.current?.click()}
                  className="ios-btn-blue h-8 px-3 text-[12px]"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>{isParsingInvoice ? 'Распознавание…' : 'Прикрепить PDF / скан'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void onAddManualInvoice(request)}
                  className="ios-btn-secondary h-8 px-3 text-[12px]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Добавить счёт</span>
                </button>
              </div>
            </div>

            {invoices.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--surface-hover)]/40 px-4 py-4 text-center text-[12.5px] text-[var(--text-secondary)]">
                Счета ещё не прикреплены. Перетащите PDF / скан счёта сюда или добавьте вручную.
              </div>
            ) : (
              <div className="space-y-2.5">
                {invoices.map((inv, idx) => {
                  const draft = invoiceDrafts[inv.id] ?? {
                    number: inv.number ?? '',
                    supplier: inv.supplier ?? '',
                    amount:
                      inv.amount !== undefined && !Number.isNaN(inv.amount)
                        ? String(inv.amount)
                        : '',
                  };

                  return (
                    <div
                      key={inv.id}
                      className="space-y-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-hover)]/45 p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="rounded-md bg-[var(--surface-active)] px-2 py-0.5 text-[11px] font-bold text-[var(--text-primary)]">
                            Счёт #{idx + 1}
                          </span>
                          {inv.fileName ? (
                            <button
                              type="button"
                              onClick={() =>
                                void onOpenInvoiceFile(request.id, inv.id, inv.storagePath)
                              }
                              className="inline-flex min-w-0 items-center gap-1 truncate text-[12px] font-medium text-[var(--accent-blue)] hover:underline"
                            >
                              <FileText className="h-3.5 w-3.5 shrink-0" />
                              <span className="truncate">{inv.fileName}</span>
                              <ExternalLink className="h-3 w-3 shrink-0" />
                            </button>
                          ) : (
                            <span className="text-[11.5px] text-[var(--text-muted)]">
                              Без PDF-файла
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5">
                          <input
                            ref={(el) => {
                              perInvoiceInputRefs.current[inv.id] = el;
                            }}
                            type="file"
                            accept=".pdf,.xlsx,.xls,.png,.jpg,.jpeg"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) void onAttachInvoiceFile(request, file, inv.id);
                              e.target.value = '';
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => perInvoiceInputRefs.current[inv.id]?.click()}
                            className="ios-btn-secondary h-7 px-2.5 text-[11.5px]"
                          >
                            {inv.fileName ? 'Заменить PDF' : 'Прикрепить PDF'}
                          </button>

                          {confirmDeleteInvoiceId === inv.id ? (
                            <div className="flex items-center gap-1.5 rounded-full bg-red-500/15 px-2.5 py-0.5 text-[11px]">
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmDeleteInvoiceId(null);
                                  void onDeleteInvoice(request, inv.id);
                                }}
                                className="font-semibold text-red-400 hover:underline"
                              >
                                Удалить
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteInvoiceId(null)}
                                className="text-[var(--text-muted)]"
                              >
                                Отмена
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteInvoiceId(inv.id)}
                              title="Удалить счёт"
                              className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-muted)] transition hover:bg-red-500/15 hover:text-red-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                        <label className="block space-y-1">
                          <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                            Номер счёта
                          </span>
                          <input
                            type="text"
                            value={draft.number}
                            onChange={(e) => {
                              const val = e.target.value;
                              setInvoiceDrafts((prev) => ({
                                ...prev,
                                [inv.id]: { ...draft, number: val },
                              }));
                              scheduleInvoiceSave(inv.id);
                            }}
                            onBlur={() => flushInvoiceDraft(inv.id)}
                            placeholder="Например, УТ-1415"
                            className="ios-input w-full px-3 py-1.5 text-[12.5px]"
                          />
                        </label>

                        <label className="block space-y-1">
                          <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                            Поставщик
                          </span>
                          <input
                            type="text"
                            value={draft.supplier}
                            onChange={(e) => {
                              const val = e.target.value;
                              setInvoiceDrafts((prev) => ({
                                ...prev,
                                [inv.id]: { ...draft, supplier: val },
                              }));
                              scheduleInvoiceSave(inv.id);
                            }}
                            onBlur={() => flushInvoiceDraft(inv.id)}
                            placeholder="ЭТМ / Русский Свет"
                            className="ios-input w-full px-3 py-1.5 text-[12.5px]"
                          />
                        </label>

                        <label className="block space-y-1">
                          <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                            Сумма (₽)
                          </span>
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            value={draft.amount}
                            onChange={(e) => {
                              const val = e.target.value;
                              setInvoiceDrafts((prev) => ({
                                ...prev,
                                [inv.id]: { ...draft, amount: val },
                              }));
                              scheduleInvoiceSave(inv.id);
                            }}
                            onBlur={() => flushInvoiceDraft(inv.id)}
                            placeholder="0.00"
                            className="ios-input w-full px-3 py-1.5 text-[12.5px] tabular-nums"
                          />
                        </label>

                        <div className="space-y-1">
                          <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
                            Статус оплаты
                          </span>
                          <CustomSelect
                            value={inv.paymentStatus}
                            onChange={(val) =>
                              void onUpdateInvoice(request, inv.id, {
                                paymentStatus: val as InvoicePaymentStatus,
                              })
                            }
                            options={PAYMENT_STATUS_OPTIONS}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Итоги по счетам и заявке */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2.5 text-[12px] text-[var(--text-secondary)]">
              <div className="flex flex-wrap items-center gap-3 tabular-nums">
                <span>
                  По позициям: <strong className="text-[var(--text-primary)]">{formatCurrency(itemsTotal)}</strong>
                </span>
                <span>
                  По счетам:{' '}
                  <strong className="text-[var(--text-primary)]">
                    {formatCurrency(invoiceTotalAmount)}
                  </strong>
                </span>
                {invoiceDelta !== null && Math.abs(invoiceDelta) >= 1 && (
                  <span
                    className={
                      invoiceDelta > 0 ? 'font-medium text-amber-400' : 'font-medium text-emerald-400'
                    }
                  >
                    Разница: {invoiceDelta > 0 ? '+' : ''}
                    {formatCurrency(invoiceDelta)}
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() =>
                  onCopyText(
                    invoiceSummary.invoiceNumber || request.invoiceNumber || request.id,
                    'Номер счёта скопирован'
                  )
                }
                className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--accent-blue)] hover:underline"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>Копировать № счёта</span>
              </button>
            </div>
          </section>

          {/* Метаданные: Ожидаемая дата поставки, Письмо / Почта, Примечание */}
          <section className="ios-card grid grid-cols-1 gap-3.5 p-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="req-expected-date"
                  className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-secondary)]"
                >
                  <CalendarClock className="h-3.5 w-3.5 text-[var(--accent-blue)]" />
                  <span>Ожидаемая дата поставки (ETA)</span>
                </label>
                {expectedDeliveryDateDraft && (
                  <button
                    type="button"
                    onClick={() => {
                      setExpectedDeliveryDateDraft('');
                      metaDirtyRef.current = true;
                      if (metaTimerRef.current !== null) {
                        window.clearTimeout(metaTimerRef.current);
                        metaTimerRef.current = null;
                      }
                      metaDirtyRef.current = false;
                      void onUpdateRequestMeta({
                        ...request,
                        title: titleDraft.trim() || request.title,
                        emailUrl: emailUrlDraft.trim() || undefined,
                        notes: notesDraft,
                        expectedDeliveryDate: undefined,
                      });
                    }}
                    className="text-[11px] font-medium text-[var(--text-muted)] hover:text-red-400"
                  >
                    Сбросить
                  </button>
                )}
              </div>
              <input
                id="req-expected-date"
                type="date"
                value={expectedDeliveryDateDraft}
                onChange={(e) => {
                  const val = e.target.value;
                  setExpectedDeliveryDateDraft(val);
                  metaDirtyRef.current = true;
                  if (metaTimerRef.current !== null) {
                    window.clearTimeout(metaTimerRef.current);
                    metaTimerRef.current = null;
                  }
                  metaDirtyRef.current = false;
                  void onUpdateRequestMeta({
                    ...request,
                    title: titleDraft.trim() || request.title,
                    emailUrl: emailUrlDraft.trim() || undefined,
                    notes: notesDraft,
                    expectedDeliveryDate: val || undefined,
                  });
                }}
                className="ios-input w-full px-3 py-2 text-[13px]"
              />
              <div className="text-[11px] text-[var(--text-muted)]">
                Если указана, просрочка считается после этой даты вместо {workspacePrefs.slaInDeliveryWarn} дн.
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="req-email-url"
                  className="text-[12px] font-medium text-[var(--text-secondary)]"
                >
                  Ссылка на письмо / переписку
                </label>
                {emailUrlDraft.trim() && (
                  <a
                    href={emailUrlDraft.trim()}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent-blue)] hover:underline"
                  >
                    <span>Открыть</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
              <input
                id="req-email-url"
                type="url"
                value={emailUrlDraft}
                onChange={(e) => {
                  setEmailUrlDraft(e.target.value);
                  scheduleMetaSave();
                }}
                onBlur={flushMetaDraft}
                placeholder="https://mail.yandex.ru/..."
                className="ios-input w-full px-3 py-2 text-[13px]"
              />
              <div className="text-[11px] text-[var(--text-muted)]">
                Создано: {formatDate(request.createdAt)} · Статус от {formatDate(request.statusUpdatedAt)}
              </div>
            </div>

            <div className="space-y-1.5 md:col-span-2">
              <label
                htmlFor="req-notes"
                className="text-[12px] font-medium text-[var(--text-secondary)]"
              >
                Примечание / комментарии
              </label>
              <textarea
                id="req-notes"
                rows={2}
                value={notesDraft}
                onChange={(e) => {
                  setNotesDraft(e.target.value);
                  scheduleMetaSave();
                }}
                onBlur={flushMetaDraft}
                placeholder="Срочность, условия доставки, комментарии снабженца или цеха…"
                className="ios-input w-full resize-y px-3 py-2 text-[13px]"
              />
            </div>
          </section>

          {/* Позиции заявки */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[14px] font-bold text-[var(--text-primary)]">
                  Позиции заявки ({request.items.length})
                </h3>
                {request.items.length > 0 && (
                  <span className="ios-badge ios-badge-gray tabular-nums">
                    Получено: {receivedCount} из {request.items.length}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {request.items.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void onToggleAllItemsReceived(request, !allReceived)}
                    className="ios-btn-secondary h-8 px-3 text-[12px]"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#248A3D]" />
                    <span>{allReceived ? 'Снять все отметки' : 'Отметить все полученными'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={onOpenAddItem}
                  className="ios-btn-blue h-8 px-3 text-[12px]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Добавить позицию</span>
                </button>
              </div>
            </div>

            <ItemsDesktopTable
              items={request.items}
              allItemsCount={request.items.length}
              receivedItemsCount={receivedCount}
              onToggleReceived={(itemId, received) =>
                void onToggleItemReceived(request, itemId, received)
              }
              onChangeReceivedQuantity={(itemId, receivedQuantity) =>
                void onChangeReceivedQuantity(request, itemId, receivedQuantity)
              }
              onToggleAllReceived={(received) =>
                void onToggleAllItemsReceived(request, received)
              }
              onEditItem={onOpenEditItem}
              onDeleteItem={handleDeleteItem}
              onCopyText={onCopyText}
            />

            <ItemsMobileList
              items={request.items}
              onToggleReceived={(itemId, received) =>
                void onToggleItemReceived(request, itemId, received)
              }
              onChangeReceivedQuantity={(itemId, receivedQuantity) =>
                void onChangeReceivedQuantity(request, itemId, receivedQuantity)
              }
              onEditItem={onOpenEditItem}
              onDeleteItem={handleDeleteItem}
              onCopyText={onCopyText}
            />
          </section>
        </div>
      </aside>
    </div>
  );
}
