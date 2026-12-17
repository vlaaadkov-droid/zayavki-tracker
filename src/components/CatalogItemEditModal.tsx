import { ChevronLeft, Loader2, Save, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CATALOG_CATEGORIES } from '../services/catalogService';
import type { CatalogItem } from '../types/procurement';
import { CustomSelect } from './CustomSelect';

interface CatalogItemEditModalProps {
  item: CatalogItem | null;
  onClose: () => void;
  onSave: (updated: CatalogItem) => Promise<void>;
}

const PRIORITY_OPTIONS = [
  { value: 'Высокий', label: 'Высокий' },
  { value: 'Средний', label: 'Средний' },
  { value: 'Обычный', label: 'Обычный' },
  { value: 'Низкий', label: 'Низкий' },
];

const FIELD_CLASS =
  'w-full rounded-xl border border-slate-900/[0.2] bg-white px-3 py-2 text-[13px] text-[#0F172A] shadow-xs placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:focus:border-[#0066D6]';

export function CatalogItemEditModal({
  item,
  onClose,
  onSave,
}: CatalogItemEditModalProps) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState<string>('Прочее');
  const [model, setModel] = useState('');
  const [manufacturer, setManufacturer] = useState('');
  const [specs, setSpecs] = useState('');
  const [article, setArticle] = useState('');
  const [link, setLink] = useState('');
  const [lastPrice, setLastPrice] = useState('0');
  const [unit, setUnit] = useState('шт');
  const [priority, setPriority] = useState('Обычный');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!item) return;
    setName(item.name);
    setCategory(item.category || 'Прочее');
    setModel(item.model);
    setManufacturer(item.manufacturer);
    setSpecs(item.specs);
    setArticle(item.article);
    setLink(item.link);
    setLastPrice(String(item.lastPrice ?? 0));
    setUnit(item.unit || 'шт');
    setPriority(item.priority || 'Обычный');
  }, [item]);

  useEffect(() => {
    if (!item) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving) onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isSaving, item, onClose]);

  if (!item) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || isSaving) return;
    setIsSaving(true);
    try {
      const parsedPrice = Number(String(lastPrice).replace(/\s+/g, '').replace(',', '.'));
      await onSave({
        ...item,
        name: name.trim(),
        category,
        model: model.trim(),
        manufacturer: manufacturer.trim(),
        specs: specs.trim(),
        article: article.trim(),
        link: link.trim(),
        lastPrice: Number.isFinite(parsedPrice) && parsedPrice >= 0 ? parsedPrice : 0,
        unit: unit.trim() || 'шт',
        priority: priority.trim() || 'Обычный',
      });
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const modalNode = (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-black/45 backdrop-blur-xs md:items-center md:p-4"
      onClick={() => {
        if (!isSaving) onClose();
      }}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        onClick={(e) => e.stopPropagation()}
        className="ios-sheet flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl md:max-w-xl md:rounded-3xl"
      >
        <div className="ios-modal-top flex items-center justify-between gap-2 border-b border-slate-900/[0.1] px-4 pb-3 dark:border-white/[0.09] sm:px-5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isSaving}
              onClick={onClose}
              className="ios-pill-btn inline-flex h-8 items-center gap-1 rounded-full border border-slate-900/[0.14] bg-white px-2.5 text-xs font-medium text-[#1C1C1E] md:hidden dark:border-white/[0.12] dark:bg-white/[0.1] dark:text-[#F5F5F7]"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>Назад</span>
            </button>
            <h3 className="text-base font-bold text-[#0F172A] dark:text-[#F5F5F7]">
              Редактировать позицию каталога
            </h3>
          </div>
          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            aria-label="Закрыть окно"
            className="hidden h-8 w-8 items-center justify-center rounded-full border border-slate-900/[0.14] bg-white text-[#475569] hover:text-[#0F172A] md:inline-flex dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#CBD5E1] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3.5 text-xs sm:px-5">
          <div>
            <label className="mb-1 block font-semibold text-[#334155] dark:text-[#CBD5E1]">
              Наименование *
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Например, Коммутатор 24P PoE+"
              className={FIELD_CLASS}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-semibold text-[#334155] dark:text-[#CBD5E1]">
                Категория
              </label>
              <CustomSelect
                value={category}
                onChange={setCategory}
                variant="field"
                ariaLabel="Категория позиции каталога"
                options={CATALOG_CATEGORIES.map((c) => ({ value: c, label: c }))}
              />
            </div>

            <div>
              <label className="mb-1 block font-semibold text-[#334155] dark:text-[#CBD5E1]">
                Приоритет
              </label>
              <CustomSelect
                value={priority}
                onChange={setPriority}
                variant="field"
                ariaLabel="Приоритет позиции"
                options={PRIORITY_OPTIONS}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-semibold text-[#334155] dark:text-[#CBD5E1]">
                Марка / модель
              </label>
              <input
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="Модель"
                className={FIELD_CLASS}
              />
            </div>

            <div>
              <label className="mb-1 block font-semibold text-[#334155] dark:text-[#CBD5E1]">
                Завод изготовитель
              </label>
              <input
                type="text"
                value={manufacturer}
                onChange={(e) => setManufacturer(e.target.value)}
                placeholder="Производитель"
                className={FIELD_CLASS}
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block font-semibold text-[#334155] dark:text-[#CBD5E1]">
              Технические характеристики
            </label>
            <textarea
              rows={2}
              value={specs}
              onChange={(e) => setSpecs(e.target.value)}
              placeholder="Напряжение, мощность, размер, ГОСТ..."
              className={FIELD_CLASS}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block font-semibold text-[#334155] dark:text-[#CBD5E1]">
                Артикул / Примечание
              </label>
              <input
                type="text"
                value={article}
                onChange={(e) => setArticle(e.target.value)}
                placeholder="Артикул"
                className={FIELD_CLASS}
              />
            </div>

            <div>
              <label className="mb-1 block font-semibold text-[#334155] dark:text-[#CBD5E1]">
                Последняя цена (₽)
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={lastPrice}
                onChange={(e) => setLastPrice(e.target.value)}
                className={FIELD_CLASS}
              />
            </div>

            <div>
              <label className="mb-1 block font-semibold text-[#334155] dark:text-[#CBD5E1]">
                Ед. изм.
              </label>
              <input
                type="text"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                placeholder="шт"
                className={FIELD_CLASS}
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block font-semibold text-[#334155] dark:text-[#CBD5E1]">
              Ссылка на магазин (URL)
            </label>
            <input
              type="url"
              value={link}
              onChange={(e) => setLink(e.target.value)}
              placeholder="https://..."
              className={FIELD_CLASS}
            />
          </div>
        </div>

        <div className="safe-bottom flex items-center justify-end gap-2 border-t border-slate-900/[0.1] px-4 py-3 dark:border-white/[0.09] sm:px-5">
          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            className="ios-pill-btn h-9 rounded-full border border-slate-900/[0.14] bg-white px-4 text-xs font-medium text-[#1C1C1E] dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7]"
          >
            Отмена
          </button>
          <button
            type="submit"
            disabled={isSaving || !name.trim()}
            className="ios-btn-blue inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-xs font-semibold disabled:opacity-50"
          >
            {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            <span>Сохранить позицию</span>
          </button>
        </div>
      </form>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}
