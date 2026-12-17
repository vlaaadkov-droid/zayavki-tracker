import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileSpreadsheet, Loader2, Send, X } from 'lucide-react';
import { REQUEST_URGENCY_ORDER, URGENCY_META } from '../constants/organization';
import type { ConfirmExcelImportOptions, PendingExcelImport } from '../hooks/useRequests';
import type {
  OrganizationMember,
  OrganizationSite,
  OrganizationWorkshop,
  RequestUrgency,
} from '../types/procurement';
import { formatCurrency } from '../utils/formatters';
import { matchSiteAndWorkshopFromFileName } from '../utils/organizationMatch';
import { CustomSelect } from './CustomSelect';

interface ExcelImportConfirmModalProps {
  pendingImport: PendingExcelImport | null;
  sites: OrganizationSite[];
  workshops?: OrganizationWorkshop[];
  members: OrganizationMember[];
  currentUserId?: string | null;
  defaultSiteId?: string | null;
  isInOrganization: boolean;
  onConfirm: (options: ConfirmExcelImportOptions) => Promise<void>;
  onClose: () => void;
}

const INPUT_CLASS =
  'w-full rounded-xl border border-slate-900/[0.2] bg-white px-3 py-2 text-[13px] text-[#0F172A] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:focus:border-[#0066D6]';

export function ExcelImportConfirmModal({
  pendingImport,
  sites,
  workshops = [],
  members,
  currentUserId = null,
  defaultSiteId = null,
  isInOrganization,
  onConfirm,
  onClose,
}: ExcelImportConfirmModalProps) {
  const activeSites = sites.filter((s) => !s.isArchived);
  const buyerMembers = members.filter(
    (m) => m.isActive && m.role === 'buyer' && m.userId !== currentUserId
  );
  const defaultBuyer = buyerMembers[0] ?? null;

  const [title, setTitle] = useState('');
  const [siteId, setSiteId] = useState<string>('none');
  const [workshopId, setWorkshopId] = useState<string>('none');
  const [autoMatchedFromFile, setAutoMatchedFromFile] = useState(false);
  const [urgency, setUrgency] = useState<RequestUrgency>('normal');
  const [buyerId, setBuyerId] = useState<string>('none');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!pendingImport) return;
    setTitle(pendingImport.parsed.title);
    const matched = isInOrganization
      ? matchSiteAndWorkshopFromFileName(pendingImport.fileName, sites, workshops)
      : { siteId: null, workshopId: null };
    setAutoMatchedFromFile(Boolean(matched.siteId || matched.workshopId));
    setSiteId(matched.siteId || defaultSiteId || activeSites[0]?.id || 'none');
    setWorkshopId(matched.workshopId || 'none');
    setUrgency('normal');
    setBuyerId(defaultBuyer?.userId || 'none');
    setIsSaving(false);
  }, [pendingImport]);

  useEffect(() => {
    if (!pendingImport) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [pendingImport, isSaving, onClose]);

  if (!pendingImport) return null;

  const siteWorkshops =
    siteId !== 'none' ? workshops.filter((w) => w.siteId === siteId) : [];

  const selectedBuyer = buyerMembers.find((b) => b.userId === buyerId) ?? null;
  const buyerDisplayName = selectedBuyer
    ? selectedBuyer.fullName ||
      (selectedBuyer.loginId ? `@${selectedBuyer.loginId}` : selectedBuyer.email) ||
      'Поставщик'
    : '';

  const handleSubmit = async (openEmailAfter: boolean) => {
    if (isSaving || !title.trim()) return;
    setIsSaving(true);
    try {
      await onConfirm({
        title: title.trim(),
        siteId: isInOrganization ? (siteId === 'none' ? null : siteId) : undefined,
        workshopId:
          isInOrganization && siteWorkshops.length > 0
            ? workshopId === 'none'
              ? null
              : workshopId
            : undefined,
        urgency,
        assignedBuyerId: isInOrganization ? (buyerId === 'none' ? null : buyerId) : undefined,
        assignedBuyerName: buyerDisplayName,
        openEmailAfter,
      });
    } finally {
      setIsSaving(false);
    }
  };

  const modalNode = (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSaving) onClose();
      }}
      className="ios-modal-top fixed inset-0 z-[70] flex items-end justify-center bg-black/45 sm:items-center sm:p-4 backdrop-blur-md"
    >
      <div className="ios-sheet flex max-h-full sm:max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-900/[0.1] px-4 py-3.5 sm:px-5 dark:border-white/[0.09]">
          <div className="flex min-w-0 items-center gap-2">
            <FileSpreadsheet className="h-4 w-4 shrink-0 text-[#248A3D] dark:text-[#30D158]" />
            <h2 className="truncate text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
              Подтверждение импорта из Excel
            </h2>
          </div>
          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            aria-label="Закрыть окно импорта"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-900/[0.12] bg-white text-[#0F172A] hover:bg-slate-100 dark:hover:bg-white/[0.14] disabled:opacity-50 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto p-4 sm:p-5">
          <div className="ios-card flex flex-wrap items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-xs">
            <div className="min-w-0">
              <div className="truncate font-mono text-xs font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                {pendingImport.fileName}
              </div>
              <div className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                Лист: {pendingImport.parsed.sheetName}
              </div>
            </div>
            <div className="flex items-center gap-2 tabular-nums">
              <span className="rounded-full bg-[#34C759]/15 px-2.5 py-0.5 text-xs font-semibold text-[#1B7A34] dark:bg-[#30D158]/20 dark:text-[#30D158]">
                {pendingImport.parsed.items.length} поз.
              </span>
              {pendingImport.parsed.totalAmount > 0 && (
                <span className="rounded-full bg-slate-900/[0.06] px-2.5 py-0.5 text-xs font-semibold text-[#1C1C1E] dark:bg-white/[0.1] dark:text-[#F5F5F7]">
                  {formatCurrency(pendingImport.parsed.totalAmount)}
                </span>
              )}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
              Название заявки
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              disabled={isSaving}
              placeholder="Например: Вентиляция птичника №3"
              className={INPUT_CLASS}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                Срочность
              </label>
              <CustomSelect<RequestUrgency>
                variant="field"
                value={urgency}
                ariaLabel="Срочность заявки"
                onChange={setUrgency}
                options={REQUEST_URGENCY_ORDER.map((u) => ({
                  value: u,
                  label: URGENCY_META[u].label,
                }))}
              />
            </div>

            {isInOrganization && activeSites.length > 0 && (
              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                    Площадка
                  </label>
                  {autoMatchedFromFile && (
                    <span className="text-xs font-medium text-[#1B7A34] dark:text-[#30D158]">
                      Определено по файлу
                    </span>
                  )}
                </div>
                <CustomSelect<string>
                  variant="field"
                  value={siteId}
                  ariaLabel="Площадка"
                  onChange={(nextSite) => {
                    setSiteId(nextSite);
                    setWorkshopId('none');
                  }}
                  options={[
                    { value: 'none', label: 'Без привязки к площадке' },
                    ...activeSites.map((s) => ({ value: s.id, label: s.name })),
                  ]}
                />
              </div>
            )}
          </div>

          {isInOrganization && siteWorkshops.length > 0 && (
            <div>
              <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                Цех (опционально)
              </label>
              <CustomSelect<string>
                variant="field"
                value={workshopId}
                ariaLabel="Цех"
                onChange={setWorkshopId}
                options={[
                  { value: 'none', label: 'Без привязки к цеху' },
                  ...siteWorkshops.map((w) => ({ value: w.id, label: w.name })),
                ]}
              />
            </div>
          )}

          {isInOrganization && (
            <div>
              <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                Ответственный поставщик (получит уведомление сразу)
              </label>
              <CustomSelect<string>
                variant="field"
                value={buyerMembers.length === 0 ? 'none' : buyerId}
                ariaLabel="Ответственный поставщик"
                onChange={(val) => {
                  if (buyerMembers.length === 0) return;
                  setBuyerId(val);
                }}
                options={
                  buyerMembers.length === 0
                    ? [{ value: 'none', label: 'В компании пока не добавлены поставщики' }]
                    : [
                        { value: 'none', label: 'Общая очередь (все поставщики)' },
                        ...buyerMembers.map((m) => ({
                          value: m.userId,
                          label:
                            m.fullName ||
                            (m.loginId ? `@${m.loginId}` : m.email) ||
                            'Поставщик',
                        })),
                      ]
                }
              />
            </div>
          )}
        </div>

        <div className="safe-bottom flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-slate-900/[0.1] px-4 pt-3.5 sm:px-5 dark:border-white/[0.09]">
          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            className="ios-pill-btn inline-flex h-9 items-center justify-center rounded-full border border-slate-900/[0.14] bg-white px-4 text-xs font-medium text-[#1C1C1E] hover:bg-slate-100 dark:hover:bg-white/[0.14] disabled:opacity-50 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7]"
          >
            Отмена
          </button>
          <button
            type="button"
            disabled={isSaving || !title.trim()}
            onClick={() => void handleSubmit(false)}
            className="ios-pill-btn inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-[#0062CC]/25 bg-[#0062CC]/10 px-4 text-xs font-semibold text-[#0062CC] hover:bg-[#0062CC]/15 disabled:opacity-50 dark:border-[#64D2FF]/25 dark:bg-[#0A84FF]/18 dark:text-[#64D2FF]"
          >
            {isSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{isInOrganization ? 'Сохранить черновик' : 'Создать заявку'}</span>
          </button>
          <button
            type="button"
            disabled={isSaving || !title.trim()}
            onClick={() => void handleSubmit(true)}
            className="ios-btn-blue inline-flex h-9 items-center justify-center gap-1.5 rounded-full px-4 text-xs font-medium disabled:opacity-50"
          >
            {isSaving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
            <span>Создать и отправить</span>
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}
