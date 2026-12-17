import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  Clock,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Mail,
  MessageSquare,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  ApprovalStatus,
  IncomingApprovalItem,
  ProcurementRequest,
  RequestItem,
} from '../types/procurement';
import { formatCurrency, formatDate, formatDateTime } from '../utils/formatters';
import { formatApprovalOwnerLabel } from '../utils/loginId';
import { getRequestPriceComparison } from '../utils/priceComparison';
import { ItemsDesktopTable } from './ItemsDesktopTable';
import { ItemsMobileList } from './ItemsMobileList';
import { RequestCommentsSection } from './RequestCommentsSection';

interface ApprovalsViewProps {
  items: IncomingApprovalItem[];
  isLoading: boolean;
  isCloudAccount: boolean;
  currentUserId?: string | null;
  commentsRealtimeVersion?: number;
  onRefresh: () => void;
  onDecide: (
    approvalId: string,
    decision: 'approved' | 'changes_requested',
    comment: string
  ) => Promise<boolean>;
  onDownloadExcel: (request: ProcurementRequest) => void;
  onOpenSharedFile: (storagePath: string) => Promise<void>;
  onOpenEmailTemplates?: (
    request: ProcurementRequest,
    preset?: { templateId?: string }
  ) => void;
  onCopyText: (text: string, label: string) => void;
  onEditItem?: (request: ProcurementRequest, item: RequestItem) => void;
  onDeleteItem?: (request: ProcurementRequest, itemId: string) => void;
  onNotify?: (message: string, tone?: 'info' | 'success' | 'error') => void;
}

type ApprovalsSubTab = 'pending' | 'reviewed';

const APPROVAL_BADGE_MAP: Record<
  ApprovalStatus,
  { label: string; badgeClass: string; Icon: typeof Clock }
> = {
  pending: {
    label: 'Ожидает решения',
    badgeClass:
      'bg-[#FF9500]/14 text-[#B25000] dark:bg-[#FF9F0A]/20 dark:text-[#FFD60A]',
    Icon: Clock,
  },
  approved: {
    label: 'Согласовано',
    badgeClass:
      'bg-[#34C759]/15 text-[#1B7A34] dark:bg-[#30D158]/20 dark:text-[#30D158]',
    Icon: CheckCircle2,
  },
  changes_requested: {
    label: 'На доработку',
    badgeClass:
      'bg-[#FF3B30]/14 text-[#C41E14] dark:bg-[#FF453A]/20 dark:text-[#FF6961]',
    Icon: RotateCcw,
  },
};

const noopToggle = () => {};
const noopChangeQty = () => {};

export function ApprovalsView({
  items,
  isLoading,
  isCloudAccount,
  currentUserId = null,
  commentsRealtimeVersion = 0,
  onRefresh,
  onDecide,
  onDownloadExcel,
  onOpenSharedFile,
  onOpenEmailTemplates,
  onCopyText,
  onEditItem,
  onDeleteItem,
  onNotify,
}: ApprovalsViewProps) {
  const [subTab, setSubTab] = useState<ApprovalsSubTab>('pending');
  const [selectedApprovalId, setSelectedApprovalId] = useState<string | null>(null);
  const [decisionComment, setDecisionComment] = useState('');
  const [isSubmittingDecision, setIsSubmittingDecision] = useState(false);

  const pendingItems = useMemo(
    () => items.filter((item) => item.approval.status === 'pending'),
    [items]
  );

  const reviewedItems = useMemo(
    () => items.filter((item) => item.approval.status !== 'pending'),
    [items]
  );

  const visibleItems = subTab === 'pending' ? pendingItems : reviewedItems;

  const selectedItem = useMemo(
    () => items.find((item) => item.approval.id === selectedApprovalId) ?? null,
    [items, selectedApprovalId]
  );

  const handleOpenItem = (item: IncomingApprovalItem) => {
    setSelectedApprovalId(item.approval.id);
    setDecisionComment(item.approval.decisionComment ?? '');
  };

  const handleCloseModal = () => {
    if (isSubmittingDecision) return;
    setSelectedApprovalId(null);
    setDecisionComment('');
  };

  useEffect(() => {
    if (!selectedItem) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmittingDecision) {
        e.stopPropagation();
        setSelectedApprovalId(null);
        setDecisionComment('');
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [selectedItem, isSubmittingDecision]);

  const handleSubmitDecision = async (
    decision: 'approved' | 'changes_requested'
  ) => {
    if (!selectedItem || isSubmittingDecision) return;
    setIsSubmittingDecision(true);
    try {
      const ok = await onDecide(
        selectedItem.approval.id,
        decision,
        decisionComment.trim()
      );
      if (ok) {
        const reqToEmail = selectedItem.request;
        setSelectedApprovalId(null);
        setDecisionComment('');
        if (decision === 'approved' && reqToEmail && onOpenEmailTemplates) {
          onOpenEmailTemplates(reqToEmail, { templateId: 'director_approved' });
        }
      }
    } finally {
      setIsSubmittingDecision(false);
    }
  };

  const handleDownloadOriginalOrExport = (req: ProcurementRequest) => {
    onDownloadExcel(req);
  };

  return (
    <section className="space-y-5">
      {/* Заголовок и фильтр вкладок */}
      <div className="ios-card flex flex-col gap-3 rounded-3xl p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[#0062CC] dark:text-[#64D2FF]" />
            <h2 className="text-base font-semibold text-[#1C1C1E] sm:text-lg dark:text-[#F5F5F7]">
              Входящие согласования
            </h2>
          </div>
          <p className="text-[13px] leading-relaxed text-[#475569] dark:text-[#CBD5E1]">
            Все заявки компании, ожидающие согласования: позиции, суммы, PDF-счета,
            переписка команды и исходный Excel.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-full border border-slate-900/[0.16] bg-[#E2E8F0] p-1 dark:border-transparent dark:bg-white/[0.08]">
            <button
              type="button"
              onClick={() => setSubTab('pending')}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs transition ${
                subTab === 'pending'
                  ? 'bg-white font-semibold text-[#0F172A] shadow-sm dark:bg-white/[0.16] dark:text-[#F5F5F7]'
                  : 'font-medium text-[#334155] hover:text-[#0F172A] dark:text-[#CBD5E1] dark:hover:text-white'
              }`}
            >
              <span>Ожидают решения</span>
              <span className="rounded-full bg-[#FF9500]/18 px-1.5 py-0.5 text-xs font-semibold text-[#B25000] tabular-nums dark:bg-[#FF9F0A]/25 dark:text-[#FFD60A]">
                {pendingItems.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('reviewed')}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs transition ${
                subTab === 'reviewed'
                  ? 'bg-white font-semibold text-[#0F172A] shadow-sm dark:bg-white/[0.16] dark:text-[#F5F5F7]'
                  : 'font-medium text-[#334155] hover:text-[#0F172A] dark:text-[#CBD5E1] dark:hover:text-white'
              }`}
            >
              <span>Рассмотрены</span>
              <span className="rounded-full bg-slate-900/[0.1] px-1.5 py-0.5 text-xs font-semibold text-[#334155] tabular-nums dark:bg-white/[0.12] dark:text-[#D1D1D6]">
                {reviewedItems.length}
              </span>
            </button>
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={isLoading || !isCloudAccount}
            className="ios-pill-btn inline-flex h-9 items-center gap-1.5 rounded-full border border-slate-900/[0.16] bg-white px-3.5 text-xs font-medium text-[#0F172A] shadow-xs hover:bg-slate-50 dark:hover:bg-white/[0.14] disabled:opacity-50 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Обновить</span>
          </button>
        </div>
      </div>

      {/* Содержимое */}
      {!isCloudAccount ? (
        <div className="ios-card rounded-3xl p-8 text-center">
          <AlertCircle className="mx-auto mb-3 h-8 w-8 text-[#FF9500] dark:text-[#FFD60A]" />
          <h3 className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
            Требуется вход в облачный аккаунт
          </h3>
          <p className="mx-auto mt-1.5 max-w-md text-[13px] leading-relaxed text-[#475569] dark:text-[#CBD5E1]">
            Согласование между сотрудником и руководителем работает только при подключённом
            облачном аккаунте. Сейчас приложение открыто в локальном режиме.
          </p>
        </div>
      ) : visibleItems.length === 0 ? (
        <div className="ios-card rounded-3xl p-8 text-center">
          <ShieldCheck className="mx-auto mb-3 h-8 w-8 text-[#0062CC]/75 dark:text-[#64D2FF]/80" />
          <h3 className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
            {subTab === 'pending'
              ? 'Нет заявок, ожидающих вашего решения'
              : 'Рассмотренных заявок пока нет'}
          </h3>
          <p className="mx-auto mt-1.5 max-w-lg text-[13px] leading-relaxed text-[#475569] dark:text-[#CBD5E1]">
            {subTab === 'pending'
              ? 'Когда сотрудник отправит заявку по вашему логину или email, она сразу появится здесь и придёт в уведомления.'
              : 'После того как вы согласуете заявку или вернёте её на доработку, история решений сохранится в этом разделе.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
          {visibleItems.map((item) => {
            const { approval, request } = item;
            const badge = APPROVAL_BADGE_MAP[approval.status];
            const BadgeIcon = badge.Icon;
            const invoicesCount = request?.invoices?.length ?? 0;

            return (
              <button
                key={approval.id}
                type="button"
                onClick={() => handleOpenItem(item)}
                className="ios-card flex flex-col gap-3 rounded-3xl p-4 text-left transition hover:scale-[1.005] hover:border-[#0062CC]/30 active:scale-[0.995] dark:hover:border-[#0A84FF]/40"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center rounded-full bg-slate-900/[0.06] px-2 py-0.5 text-xs font-semibold text-[#475569] tabular-nums dark:bg-white/[0.1] dark:text-[#D1D1D6]">
                        {approval.requestId}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${badge.badgeClass}`}
                      >
                        <BadgeIcon className="h-3 w-3" />
                        <span>{badge.label}</span>
                      </span>
                    </div>
                    <h3 className="truncate text-sm font-semibold text-[#1C1C1E] sm:text-[15px] dark:text-[#F5F5F7]">
                      {request?.title || `Заявка ${approval.requestId}`}
                    </h3>
                  </div>

                  <div className="shrink-0 text-right">
                    <div className="text-sm font-bold text-[#1C1C1E] tabular-nums dark:text-[#F5F5F7]">
                      {formatCurrency(
                        request?.invoiceAmount ?? request?.totalAmount ?? 0
                      )}
                    </div>
                    <div className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                      {request?.invoiceAmount !== undefined
                        ? 'По счёту'
                        : 'Плановая сумма'}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[#475569] dark:text-[#CBD5E1]">
                  <span className="inline-flex items-center gap-1 truncate">
                    <Mail className="h-3.5 w-3.5 shrink-0 text-[#0062CC] dark:text-[#64D2FF]" />
                    <span className="truncate">{formatApprovalOwnerLabel(approval)}</span>
                  </span>
                  <span>·</span>
                  <span>{formatDateTime(approval.createdAt)}</span>
                  {request && (
                    <>
                      <span>·</span>
                      <span className="tabular-nums">
                        Позиций: {request.items.length}
                      </span>
                    </>
                  )}
                </div>

                {(approval.requestComment || approval.decisionComment) && (
                  <div className="rounded-2xl bg-slate-900/[0.035] px-3 py-2 text-xs text-[#3A3A3C] dark:bg-white/[0.045] dark:text-[#E5E5EA]">
                    <span className="font-medium text-[#475569] dark:text-[#CBD5E1]">
                      {approval.status !== 'pending' && approval.decisionComment
                        ? 'Ваш комментарий: '
                        : 'Комментарий автора: '}
                    </span>
                    <span className="line-clamp-2">
                      {approval.status !== 'pending' && approval.decisionComment
                        ? approval.decisionComment
                        : approval.requestComment}
                    </span>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs text-[#475569] dark:text-[#CBD5E1]">
                  <div className="flex flex-wrap items-center gap-2">
                    {(request?.excelFileName || request?.excelStoragePath) && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#34C759]/12 px-2 py-0.5 font-medium text-[#1B7A34] dark:bg-[#30D158]/16 dark:text-[#30D158]">
                        <FileSpreadsheet className="h-3 w-3" />
                        <span>Исходный Excel</span>
                      </span>
                    )}
                    {invoicesCount > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#007AFF]/10 px-2 py-0.5 font-medium text-[#0062CC] dark:bg-[#0A84FF]/18 dark:text-[#64D2FF]">
                        <ReceiptText className="h-3 w-3" />
                        <span>Счетов: {invoicesCount}</span>
                      </span>
                    )}
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full border border-slate-900/[0.12] bg-white/70 px-3 py-1 text-xs font-medium text-[#0062CC] transition group-hover:bg-white dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#64D2FF] dark:group-hover:bg-white/[0.14]">
                    Открыть заявку →
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Модалка детального просмотра и согласования заявки (через portal поверх шапки) */}
      {selectedItem &&
        (() => {
          const modalNode = (
            <div
              className="fixed inset-0 z-[70] flex items-end justify-center bg-black/45 backdrop-blur-sm md:items-center md:p-6"
              onClick={handleCloseModal}
            >
          <div
            className="ios-sheet relative flex h-[100dvh] w-full flex-col overflow-hidden md:h-[min(92vh,880px)] md:max-w-[1440px] md:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Шапка модалки */}
            <header className="ios-modal-top flex shrink-0 items-center justify-between gap-3 border-b border-black/[0.07] px-4 py-3 md:px-6 md:py-4 dark:border-white/[0.09]">
              <div className="flex min-w-0 items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleCloseModal}
                  className="ios-pill-btn inline-flex h-9 items-center gap-1 px-3 text-xs font-medium md:hidden"
                >
                  <ChevronLeft className="h-4 w-4" />
                  <span>Назад</span>
                </button>

                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center rounded-full bg-slate-900/[0.07] px-2 py-0.5 text-xs font-semibold text-[#475569] tabular-nums dark:bg-white/[0.12] dark:text-[#D1D1D6]">
                      {selectedItem.approval.requestId}
                    </span>
                    {(() => {
                      const badge =
                        APPROVAL_BADGE_MAP[selectedItem.approval.status];
                      const BadgeIcon = badge.Icon;
                      return (
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${badge.badgeClass}`}
                        >
                          <BadgeIcon className="h-3 w-3" />
                          <span>{badge.label}</span>
                        </span>
                      );
                    })()}
                  </div>
                  <h3 className="mt-0.5 truncate text-sm font-semibold text-[#1C1C1E] sm:text-base dark:text-[#F5F5F7]">
                    {selectedItem.request?.title ||
                      `Заявка ${selectedItem.approval.requestId}`}
                  </h3>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {selectedItem.request && (
                  <button
                    type="button"
                    onClick={() =>
                      handleDownloadOriginalOrExport(selectedItem.request!)
                    }
                    className="ios-pill-btn inline-flex h-9 items-center gap-1.5 px-3.5 text-xs font-medium"
                    title={
                      selectedItem.request.excelFileName
                        ? `Скачать ${selectedItem.request.excelFileName}`
                        : 'Скачать заявку в Excel'
                    }
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5 text-[#248A3D] dark:text-[#30D158]" />
                    <span className="hidden sm:inline">Скачать Excel</span>
                    <span className="sm:hidden">Excel</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleCloseModal}
                  aria-label="Закрыть окно согласования"
                  className="ios-pill-btn hidden h-9 w-9 items-center justify-center md:inline-flex"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </header>

            {/* Контент заявки (только чтение) */}
            <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 md:px-6">
              {/* Сводка отправителя и суммы */}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <div className="ios-card space-y-1.5 rounded-2xl p-3.5 md:col-span-2">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#475569] dark:text-[#CBD5E1]">
                    <span className="inline-flex items-center gap-1.5 font-medium text-[#1C1C1E] dark:text-[#F5F5F7]">
                      <Mail className="h-3.5 w-3.5 text-[#0062CC] dark:text-[#64D2FF]" />
                      От: {formatApprovalOwnerLabel(selectedItem.approval)}
                    </span>
                    <span>·</span>
                    <span>
                      Отправлено: {formatDateTime(selectedItem.approval.createdAt)}
                    </span>
                    {selectedItem.approval.decidedAt && (
                      <>
                        <span>·</span>
                        <span>
                          Решение: {formatDateTime(selectedItem.approval.decidedAt)}
                        </span>
                      </>
                    )}
                  </div>

                  {selectedItem.approval.requestComment ? (
                    <div className="rounded-xl bg-slate-900/[0.04] px-3 py-2 text-xs leading-relaxed text-[#1C1C1E] dark:bg-white/[0.05] dark:text-[#F5F5F7]">
                      <span className="font-semibold text-[#475569] dark:text-[#CBD5E1]">
                        Комментарий отправителя:{' '}
                      </span>
                      {selectedItem.approval.requestComment}
                    </div>
                  ) : (
                    <p className="text-[13px] text-[#475569] dark:text-[#CBD5E1]">
                      Отправитель не добавил дополнительный комментарий.
                    </p>
                  )}

                  {selectedItem.request?.notes && (
                    <div className="text-xs leading-relaxed text-[#475569] dark:text-[#CBD5E1]">
                      <span className="font-medium">Примечание к заявке: </span>
                      {selectedItem.request.notes}
                    </div>
                  )}
                </div>

                {(() => {
                  const cmp = selectedItem.request
                    ? getRequestPriceComparison(selectedItem.request)
                    : null;
                  return (
                    <div className="ios-card flex flex-col justify-between gap-2 rounded-2xl p-3.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                          Сумма по заявке
                        </span>
                        <span className="text-sm font-semibold text-[#1C1C1E] tabular-nums dark:text-[#F5F5F7]">
                          {formatCurrency(cmp?.requestTotal ?? selectedItem.request?.totalAmount ?? 0)}
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                          Сумма по счёту
                        </span>
                        <span className="text-sm font-bold text-[#0062CC] tabular-nums dark:text-[#64D2FF]">
                          {cmp?.invoiceTotal !== undefined
                            ? formatCurrency(cmp.invoiceTotal)
                            : 'Не указана'}
                        </span>
                      </div>
                      {cmp?.diffAmount !== null && cmp?.diffAmount !== undefined && (
                        <div className="flex items-baseline justify-between gap-2 text-xs">
                          <span className="text-[#475569] dark:text-[#CBD5E1]">Разница</span>
                          <span
                            className={`rounded-full px-2 py-0.5 font-mono font-semibold tabular-nums ${
                              cmp.tone === 'more_expensive'
                                ? 'bg-[#FF3B30]/12 text-[#D70015] dark:bg-[#FF453A]/20 dark:text-[#FF6961]'
                                : cmp.tone === 'cheaper'
                                  ? 'bg-[#34C759]/12 text-[#1B7A34] dark:bg-[#30D158]/20 dark:text-[#30D158]'
                                  : 'bg-black/[0.05] text-[#475569] dark:bg-white/[0.08] dark:text-[#CBD5E1]'
                            }`}
                          >
                            {cmp.diffAmount > 0 ? '+' : ''}
                            {formatCurrency(cmp.diffAmount)}
                            {cmp.diffPercent !== null && cmp.diffPercent !== 0
                              ? ` (${cmp.diffPercent > 0 ? '+' : ''}${cmp.diffPercent}%)`
                              : ''}
                          </span>
                        </div>
                      )}
                      {selectedItem.request?.expectedDeliveryDate && (
                        <div className="flex items-baseline justify-between gap-2 text-xs">
                          <span className="text-[#475569] dark:text-[#CBD5E1]">
                            Ожидаемая поставка
                          </span>
                          <span className="font-medium text-[#1C1C1E] tabular-nums dark:text-[#F5F5F7]">
                            {formatDate(selectedItem.request.expectedDeliveryDate)}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>

              {!selectedItem.request ? (
                <div className="ios-card rounded-2xl p-6 text-center text-xs text-[#475569] dark:text-[#CBD5E1]">
                  Не удалось загрузить карточку заявки (возможно, автор удалил её или ещё не
                  синхронизировал с облаком).
                </div>
              ) : (
                <>
                  {/* Исходный Excel и прикреплённые счета */}
                  <div className="ios-card space-y-3 rounded-2xl p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <ReceiptText className="h-4 w-4 text-[#0062CC] dark:text-[#64D2FF]" />
                        <h4 className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                          Файлы и счета ({selectedItem.request.invoices?.length ?? 0})
                        </h4>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {onOpenEmailTemplates && selectedItem.request && (
                          <button
                            type="button"
                            onClick={() => onOpenEmailTemplates(selectedItem.request!)}
                            className="ios-pill-btn inline-flex h-8 items-center gap-1.5 px-3 text-xs font-medium text-[#0062CC] dark:text-[#64D2FF]"
                          >
                            <Mail className="h-3.5 w-3.5" />
                            <span>Письмо</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            handleDownloadOriginalOrExport(selectedItem.request!)
                          }
                          className="ios-pill-btn inline-flex h-8 items-center gap-1.5 px-3 text-xs font-medium"
                        >
                          <Download className="h-3.5 w-3.5 text-[#248A3D] dark:text-[#30D158]" />
                          <span>
                            {selectedItem.request.excelFileName
                              ? `Скачать ${selectedItem.request.excelFileName}`
                              : 'Сформировать и скачать Excel'}
                          </span>
                        </button>
                      </div>
                    </div>

                    {(!selectedItem.request.invoices ||
                      selectedItem.request.invoices.length === 0) ? (
                      <div className="rounded-xl border border-dashed border-slate-900/[0.12] px-3 py-3 text-xs text-[#475569] dark:text-[#CBD5E1] dark:border-white/[0.12]">
                        PDF-счета к заявке не прикреплены.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {selectedItem.request.invoices.map((inv, idx) => (
                          <div
                            key={inv.id}
                            className="flex items-center justify-between gap-2.5 rounded-xl border border-slate-900/[0.08] bg-slate-900/[0.025] px-3 py-2.5 dark:border-white/[0.09] dark:bg-white/[0.035]"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-xs font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                                  Счёт #{idx + 1}
                                  {inv.number ? ` · № ${inv.number}` : ''}
                                </span>
                                {inv.amount !== undefined && (
                                  <span className="text-xs font-medium text-[#0062CC] tabular-nums dark:text-[#64D2FF]">
                                    {formatCurrency(inv.amount)}
                                  </span>
                                )}
                              </div>
                              <div className="truncate text-xs text-[#475569] dark:text-[#CBD5E1]">
                                {inv.supplier || 'Поставщик не указан'}
                              </div>
                            </div>

                            {inv.storagePath ? (
                              <button
                                type="button"
                                onClick={() =>
                                  void onOpenSharedFile(inv.storagePath!)
                                }
                                className="ios-pill-btn inline-flex h-8 shrink-0 items-center gap-1 px-2.5 text-xs font-medium text-[#0062CC] dark:text-[#64D2FF]"
                              >
                                <FileText className="h-3.5 w-3.5" />
                                <span>Открыть</span>
                                <ExternalLink className="h-3 w-3" />
                              </button>
                            ) : (
                              <span className="shrink-0 text-xs text-[#475569] dark:text-[#CBD5E1]">
                                Без файла в облаке
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Живая лента комментариев команды */}
                  <RequestCommentsSection
                    requestId={selectedItem.request.id}
                    requestOwnerId={selectedItem.request.ownerId}
                    currentUserId={currentUserId}
                    isCloudAccount={isCloudAccount}
                    legacyNotes={selectedItem.request.notes}
                    onChangeLegacyNotes={() => {}}
                    onBlurLegacyNotes={() => {}}
                    realtimeVersion={commentsRealtimeVersion}
                    onNotify={onNotify}
                  />

                  {/* Таблица позиций (редактируемая для корпоративных заявок с историей правок) */}
                  {(() => {
                    const currentReq = selectedItem.request!;
                    const canEditItems =
                      Boolean(currentReq.orgId) && Boolean(onEditItem || onDeleteItem);
                    return (
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h4 className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                            Позиции заявки ({currentReq.items.length})
                          </h4>
                          {canEditItems && (
                            <span className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                              Любые корректировки позиций сохраняются в истории для команды
                            </span>
                          )}
                        </div>

                        <ItemsDesktopTable
                          items={currentReq.items}
                          allItemsCount={currentReq.items.length}
                          receivedItemsCount={0}
                          readOnly={!canEditItems}
                          onToggleReceived={noopToggle}
                          onChangeReceivedQuantity={noopChangeQty}
                          onToggleAllReceived={noopToggle}
                          onEditItem={(item) => onEditItem?.(currentReq, item)}
                          onDeleteItem={(itemId) => onDeleteItem?.(currentReq, itemId)}
                          onCopyText={onCopyText}
                        />

                        <ItemsMobileList
                          items={currentReq.items}
                          readOnly={!canEditItems}
                          onToggleReceived={noopToggle}
                          onChangeReceivedQuantity={noopChangeQty}
                          onEditItem={(item) => onEditItem?.(currentReq, item)}
                          onDeleteItem={(itemId) => onDeleteItem?.(currentReq, itemId)}
                          onCopyText={onCopyText}
                        />
                      </div>
                    );
                  })()}
                </>
              )}
            </div>

            {/* Панель решения руководителя */}
            <footer className="safe-bottom shrink-0 border-t border-black/[0.07] bg-white/85 px-4 pt-3 backdrop-blur-md md:px-6 md:pb-4 dark:border-white/[0.09] dark:bg-zinc-900/85">
              <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
                <div className="relative flex-1">
                  <MessageSquare className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#475569] dark:text-[#CBD5E1]" />
                  <input
                    type="text"
                    value={decisionComment}
                    onChange={(e) => setDecisionComment(e.target.value)}
                    disabled={isSubmittingDecision}
                    placeholder="Комментарий к решению (необязательно для согласования)…"
                    className="w-full rounded-full border border-slate-900/[0.12] bg-white/90 py-2 pr-4 pl-9 text-[13px] text-[#1C1C1E] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.14] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:focus:border-[#0A84FF]"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCloseModal}
                    disabled={isSubmittingDecision}
                    className="ios-pill-btn inline-flex h-10 items-center justify-center px-3.5 text-xs font-medium md:hidden"
                  >
                    Закрыть
                  </button>

                  <button
                    type="button"
                    disabled={isSubmittingDecision}
                    onClick={() => void handleSubmitDecision('changes_requested')}
                    className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full border border-[#FF3B30]/35 bg-[#FF3B30]/10 px-4 text-xs font-semibold text-[#C41E14] transition hover:bg-[#FF3B30]/18 disabled:opacity-50 md:flex-initial dark:border-[#FF453A]/40 dark:bg-[#FF453A]/15 dark:text-[#FF6961] dark:hover:bg-[#FF453A]/25"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>На доработку</span>
                  </button>

                  <button
                    type="button"
                    disabled={isSubmittingDecision}
                    onClick={() => void handleSubmitDecision('approved')}
                    className="ios-btn-blue inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full px-5 text-xs font-semibold text-white transition disabled:opacity-50 md:flex-initial"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>
                      {isSubmittingDecision ? 'Сохранение…' : 'Согласовать'}
                    </span>
                  </button>
                </div>
              </div>
            </footer>
          </div>
        </div>
          );
          return typeof document !== 'undefined'
            ? createPortal(modalNode, document.body)
            : modalNode;
        })()}
    </section>
  );
}
