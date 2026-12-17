import { Plus, Trash2, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { REQUEST_URGENCY_ORDER, URGENCY_META } from '../constants/organization';
import { getStatusMeta, STATUS_ORDER } from '../constants/statuses';
import { useWorkspacePrefs } from '../contexts/WorkspacePrefsContext';
import type {
  OrganizationSite,
  OrganizationWorkshop,
  RequestItem,
  RequestStatus,
  RequestUrgency,
} from '../types/procurement';
import { createUuid } from '../utils/formatters';
import { CustomSelect } from './CustomSelect';

interface QuickDraftModalProps {
  isOpen: boolean;
  onClose: () => void;
  sites?: OrganizationSite[];
  workshops?: OrganizationWorkshop[];
  defaultSiteId?: string | null;
  canChooseSite?: boolean;
  isInOrganization?: boolean;
  onCreate: (payload: {
    title: string;
    status: RequestStatus;
    notes: string;
    items: RequestItem[];
    siteId?: string | null;
    workshopId?: string | null;
    urgency?: RequestUrgency;
  }) => Promise<void>;
}

interface DraftRow {
  tempId: string;
  name: string;
  specs: string;
  article: string;
  link: string;
  quantity: string;
  unit: string;
  price: string;
}

export function QuickDraftModal({
  isOpen,
  onClose,
  sites = [],
  workshops = [],
  defaultSiteId = null,
  canChooseSite = false,
  isInOrganization = false,
  onCreate,
}: QuickDraftModalProps) {
  const prefs = useWorkspacePrefs();
  const [title, setTitle] = useState('');
  const [status, setStatus] = useState<RequestStatus>('draft');
  const [urgency, setUrgency] = useState<RequestUrgency>('normal');
  const [siteId, setSiteId] = useState<string>(defaultSiteId ?? '');
  const [workshopId, setWorkshopId] = useState<string>('');
  const [notes, setNotes] = useState('');
  const [rows, setRows] = useState<DraftRow[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    const activeSites = sites.filter((s) => !s.isArchived);
    setSiteId(defaultSiteId || activeSites[0]?.id || '');
    setWorkshopId('');
  }, [defaultSiteId, isOpen, sites]);

  const [itemName, setItemName] = useState('');
  const [itemSpecs, setItemSpecs] = useState('');
  const [itemArticle, setItemArticle] = useState('');
  const [itemLink, setItemLink] = useState('');
  const [itemQty, setItemQty] = useState('1');
  const [itemUnit, setItemUnit] = useState('шт');
  const [itemPrice, setItemPrice] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, isSaving, onClose]);

  if (!isOpen) return null;

  const appendRow = () => {
    const clean = itemName.trim();
    if (!clean) return;
    setRows((prev) => [
      ...prev,
      {
        tempId: createUuid(),
        name: clean,
        specs: itemSpecs.trim(),
        article: itemArticle.trim(),
        link: itemLink.trim(),
        quantity: itemQty || '1',
        unit: itemUnit.trim() || 'шт',
        price: itemPrice.trim(),
      },
    ]);
    setItemName('');
    setItemSpecs('');
    setItemArticle('');
    setItemLink('');
    setItemQty('1');
    setItemPrice('');
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) return;

    const allRows = [...rows];
    if (itemName.trim()) {
      allRows.push({
        tempId: createUuid(),
        name: itemName.trim(),
        specs: itemSpecs.trim(),
        article: itemArticle.trim(),
        link: itemLink.trim(),
        quantity: itemQty || '1',
        unit: itemUnit.trim() || 'шт',
        price: itemPrice.trim(),
      });
    }

    const items: RequestItem[] = allRows.map((row) => {
      const rawLink = row.link.trim();
      const link = rawLink
        ? /^www\./i.test(rawLink)
          ? `https://${rawLink}`
          : rawLink
        : '';
      const qty = Math.max(0, Number.parseFloat(row.quantity.replace(',', '.')) || 1);
      const price = Math.max(0, Number.parseFloat(row.price.replace(',', '.')) || 0);
      const sum = Math.round(qty * price * 100) / 100;

      return {
        id: createUuid(),
        section: '',
        name: row.name,
        specs: row.specs,
        model: '',
        manufacturer: '',
        unit: row.unit,
        quantity: qty,
        receivedQuantity: 0,
        article: row.article,
        link,
        price,
        sum,
        priority: 'Средний',
        received: false,
      };
    });

    setIsSaving(true);
    try {
      await onCreate({
        title: cleanTitle,
        status,
        notes: notes.trim(),
        items,
        urgency,
        ...(sites.length > 0 ? { siteId: siteId || null } : {}),
        ...(workshopId ? { workshopId } : {}),
      });
      setTitle('');
      setStatus('draft');
      setUrgency('normal');
      setNotes('');
      setRows([]);
      setItemName('');
      setItemSpecs('');
      setItemArticle('');
      setItemLink('');
      setItemQty('1');
      setItemUnit('шт');
      setItemPrice('');
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const modalNode = (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="ios-modal-top ios-backdrop-anim fixed inset-0 z-[70] flex items-end justify-center bg-black/45 sm:items-center sm:p-4 backdrop-blur-md"
    >
      <form
        onSubmit={handleSubmit}
        className="ios-sheet ios-sheet-anim flex max-h-full sm:max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-900/[0.1] px-4 py-3.5 sm:px-5 dark:border-white/[0.09]">
          <h2 className="min-w-0 truncate text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
            Новая заявка / быстрый черновик
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть создание заявки"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-900/[0.14] bg-white text-[#0F172A] hover:bg-slate-100 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto p-4 sm:p-5">
          <div>
            <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">
              Название заявки / объект *
            </label>
            <input
              type="text"
              required
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Напр. Цех 2 — автоматы и клеммы"
              className="mt-1 w-full rounded-xl border border-slate-900/[0.2] bg-white px-3 py-2 text-sm text-[#0F172A] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:focus:border-[#0A84FF]"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {!isInOrganization && (
              <div>
                <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">
                  Начальный статус
                </label>
                <CustomSelect<RequestStatus>
                  value={status}
                  onChange={setStatus}
                  ariaLabel="Начальный статус"
                  variant="field"
                  className="mt-1 w-full"
                  options={STATUS_ORDER.map((s) => ({
                    value: s,
                    label: getStatusMeta(s, prefs).label,
                  }))}
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">
                Срочность
              </label>
              <CustomSelect<RequestUrgency>
                value={urgency}
                onChange={setUrgency}
                ariaLabel="Срочность заявки"
                variant="field"
                className="mt-1 w-full"
                options={REQUEST_URGENCY_ORDER.map((u) => ({
                  value: u,
                  label: URGENCY_META[u].label,
                }))}
              />
            </div>

            {canChooseSite && sites.filter((s) => !s.isArchived).length > 0 && (
              <div>
                <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">
                  Площадка
                </label>
                <CustomSelect<string>
                  value={siteId || 'none'}
                  onChange={(val) => {
                    setSiteId(val === 'none' ? '' : val);
                    setWorkshopId('');
                  }}
                  ariaLabel="Площадка"
                  variant="field"
                  className="mt-1 w-full"
                  options={[
                    { value: 'none', label: 'Без привязки к площадке' },
                    ...sites
                      .filter((s) => !s.isArchived)
                      .sort((a, b) => a.name.localeCompare(b.name, 'ru', { numeric: true, sensitivity: 'base' }))
                      .map((s) => ({
                        value: s.id,
                        label: s.name,
                      })),
                  ]}
                />
              </div>
            )}

            {siteId && workshops.filter((w) => w.siteId === siteId).length > 0 && (
              <div>
                <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">
                  Цех (опционально)
                </label>
                <CustomSelect<string>
                  value={workshopId || 'none'}
                  onChange={(val) => setWorkshopId(val === 'none' ? '' : val)}
                  ariaLabel="Цех"
                  variant="field"
                  className="mt-1 w-full"
                  options={[
                    { value: 'none', label: 'Без привязки к цеху' },
                    ...workshops
                      .filter((w) => w.siteId === siteId)
                      .sort((a, b) => a.name.localeCompare(b.name, 'ru', { numeric: true, sensitivity: 'base' }))
                      .map((w) => ({
                        value: w.id,
                        label: w.name,
                      })),
                  ]}
                />
              </div>
            )}

            <div
              className={
                canChooseSite && sites.filter((s) => !s.isArchived).length > 0
                  ? ''
                  : 'sm:col-span-2'
              }
            >
              <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">
                Заметка (опционально)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Что сломалось, кому нужно..."
                className="mt-1 w-full rounded-xl border border-slate-900/[0.2] bg-white px-3 py-2 text-[13px] text-[#0F172A] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:focus:border-[#0A84FF]"
              />
            </div>
          </div>

          {/* Позиции заявки (по шаблону) */}
          <div className="ios-card rounded-2xl p-3.5">
            <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
              Позиции заявки (по шаблону)
            </div>

            <div className="mt-2.5 grid grid-cols-12 gap-2">
              <input
                type="text"
                value={itemName}
                onChange={(e) => setItemName(e.target.value)}
                placeholder="Наименование товара *"
                className="col-span-12 sm:col-span-6 rounded-xl border border-slate-900/[0.2] bg-white px-2.5 py-1.5 text-[13px] text-[#0F172A] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
              />
              <input
                type="number"
                step="any"
                value={itemQty}
                onChange={(e) => setItemQty(e.target.value)}
                placeholder="Кол-во"
                className="col-span-4 sm:col-span-2 rounded-xl border border-slate-900/[0.2] bg-white px-2.5 py-1.5 font-mono text-[13px] text-[#0F172A] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
              />
              <input
                type="text"
                value={itemUnit}
                onChange={(e) => setItemUnit(e.target.value)}
                placeholder="Ед."
                className="col-span-4 sm:col-span-2 rounded-xl border border-slate-900/[0.2] bg-white px-2.5 py-1.5 text-[13px] text-[#0F172A] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
              />
              <input
                type="number"
                step="any"
                value={itemPrice}
                onChange={(e) => setItemPrice(e.target.value)}
                placeholder="Цена, ₽"
                className="col-span-4 sm:col-span-2 rounded-xl border border-slate-900/[0.2] bg-white px-2.5 py-1.5 font-mono text-[13px] text-[#0F172A] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
              />
              <input
                type="text"
                value={itemSpecs}
                onChange={(e) => setItemSpecs(e.target.value)}
                placeholder="Характеристики / марка / параметры (опционально)"
                className="col-span-12 rounded-xl border border-slate-900/[0.2] bg-white px-2.5 py-1.5 text-[13px] text-[#0F172A] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
              />
              <input
                type="text"
                value={itemArticle}
                onChange={(e) => setItemArticle(e.target.value)}
                placeholder="Артикул"
                className="col-span-12 sm:col-span-5 rounded-xl border border-slate-900/[0.2] bg-white px-2.5 py-1.5 text-[13px] text-[#0F172A] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
              />
              <input
                type="text"
                value={itemLink}
                onChange={(e) => setItemLink(e.target.value)}
                placeholder="Ссылка (URL)"
                className="col-span-12 sm:col-span-7 rounded-xl border border-slate-900/[0.2] bg-white px-2.5 py-1.5 text-[13px] text-[#0F172A] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
              />
            </div>

            <button
              type="button"
              onClick={appendRow}
              disabled={!itemName.trim()}
              className="mt-2.5 inline-flex items-center gap-1 rounded-full border border-slate-900/[0.16] bg-white px-3 py-1 text-xs font-medium text-[#0F172A] hover:bg-slate-100 disabled:opacity-40 dark:border-white/[0.12] dark:bg-zinc-800 dark:text-[#F5F5F7] dark:hover:bg-zinc-700"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Добавить строку в список</span>
            </button>

            {rows.length > 0 && (
              <ul className="mt-2.5 divide-y divide-slate-900/[0.08] rounded-xl border border-slate-900/[0.12] bg-white dark:divide-white/[0.08] dark:border-white/[0.08] dark:bg-zinc-900/80">
                {rows.map((r) => {
                  const qtyNum = Number.parseFloat(r.quantity.replace(',', '.')) || 1;
                  const priceNum = Number.parseFloat(r.price.replace(',', '.')) || 0;
                  const sumNum = Math.round(qtyNum * priceNum * 100) / 100;
                  return (
                    <li
                      key={r.tempId}
                      className="flex items-start justify-between gap-2 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="font-medium text-[#1C1C1E] dark:text-[#F5F5F7]">
                            {r.name}
                          </span>
                          <span className="font-mono text-[#475569] dark:text-[#CBD5E1]">
                            {r.quantity} {r.unit}
                          </span>
                          {priceNum > 0 && (
                            <span className="font-mono text-[#0062CC] dark:text-[#64D2FF]">
                              × {priceNum.toLocaleString('ru-RU')} ₽ = {sumNum.toLocaleString('ru-RU')} ₽
                            </span>
                          )}
                        </div>
                        {(r.specs || r.article || r.link) && (
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                            {r.specs && <span>{r.specs}</span>}
                            {r.article && <span className="font-mono">Арт: {r.article}</span>}
                            {r.link && (
                              <span className="truncate text-[#007AFF] dark:text-[#0A84FF]">
                                {r.link}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setRows((prev) => prev.filter((item) => item.tempId !== r.tempId))
                        }
                        className="shrink-0 p-1 text-[#475569] dark:text-[#CBD5E1] hover:text-[#FF3B30]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        <div className="safe-bottom flex shrink-0 items-center justify-end gap-2.5 border-t border-slate-900/[0.1] px-4 pt-3.5 sm:px-5 dark:border-white/[0.09]">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 items-center justify-center rounded-full border border-slate-900/[0.14] bg-white px-4 text-xs font-medium leading-none text-[#1C1C1E] transition hover:bg-slate-100 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
          >
            Отмена
          </button>
          <button
            type="submit"
            disabled={!title.trim() || isSaving}
            className="ios-btn-blue inline-flex h-9 items-center justify-center rounded-full px-4 text-xs transition active:scale-[0.98] disabled:opacity-50"
          >
            <span>{isSaving ? 'Сохраняем...' : 'Создать заявку'}</span>
          </button>
        </div>
      </form>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}
