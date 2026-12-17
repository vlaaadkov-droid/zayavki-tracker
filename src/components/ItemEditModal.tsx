import { X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import type { RequestItem } from '../types/procurement';
import { createUuid, formatCurrency, roundMoney } from '../utils/formatters';
import { applyInvoicePriceToItem, getItemPriceComparison } from '../utils/priceComparison';
import { CustomSelect } from './CustomSelect';

interface ItemEditModalProps {
  isOpen: boolean;
  initialItem: RequestItem | null;
  onClose: () => void;
  onSave: (item: RequestItem, saveToCatalog: boolean) => void;
}

export function ItemEditModal({
  isOpen,
  initialItem,
  onClose,
  onSave,
}: ItemEditModalProps) {
  const [section, setSection] = useState('');
  const [name, setName] = useState('');
  const [specs, setSpecs] = useState('');
  const [model, setModel] = useState('');
  const [manufacturer, setManufacturer] = useState('');
  const [unit, setUnit] = useState('шт');
  const [quantity, setQuantity] = useState('1');
  const [article, setArticle] = useState('');
  const [link, setLink] = useState('');
  const [price, setPrice] = useState('0');
  const [invoicePrice, setInvoicePrice] = useState('');
  const [sum, setSum] = useState('0');
  const [priority, setPriority] = useState('Средний');
  const [received, setReceived] = useState(false);
  const [saveToCatalog, setSaveToCatalog] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setSaveToCatalog(false);
    if (initialItem) {
      setSection(initialItem.section);
      setName(initialItem.name);
      setSpecs(initialItem.specs);
      setModel(initialItem.model);
      setManufacturer(initialItem.manufacturer);
      setUnit(initialItem.unit || 'шт');
      setQuantity(String(initialItem.quantity));
      setArticle(initialItem.article);
      setLink(initialItem.link);
      setPrice(String(initialItem.price));
      setInvoicePrice(
        initialItem.invoicePrice !== undefined && initialItem.invoicePrice > 0
          ? String(initialItem.invoicePrice)
          : ''
      );
      setSum(String(initialItem.sum));
      setPriority(initialItem.priority || 'Средний');
      setReceived(initialItem.received);
    } else {
      setSection('');
      setName('');
      setSpecs('');
      setModel('');
      setManufacturer('');
      setUnit('шт');
      setQuantity('1');
      setArticle('');
      setLink('');
      setPrice('0');
      setInvoicePrice('');
      setSum('0');
      setPriority('Средний');
      setReceived(false);
    }
  }, [isOpen, initialItem]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const recalcSum = (nextQty: string, nextPrice: string) => {
    const q = Number.parseFloat(nextQty.replace(',', '.')) || 0;
    const p = Number.parseFloat(nextPrice.replace(',', '.')) || 0;
    setSum(String(roundMoney(q * p)));
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const qtyNum = Number.parseFloat(quantity.replace(',', '.')) || 0;
    const priceNum = roundMoney(Number.parseFloat(price.replace(',', '.')) || 0);
    const invoicePriceParsed = Number.parseFloat(invoicePrice.replace(',', '.'));
    const invoicePriceNum =
      Number.isFinite(invoicePriceParsed) && invoicePriceParsed > 0
        ? roundMoney(invoicePriceParsed)
        : undefined;
    const sumNum = roundMoney(Number.parseFloat(sum.replace(',', '.')) || 0);

    const baseItem: RequestItem = {
      id: initialItem?.id || createUuid(),
      section: section.trim(),
      name: name.trim(),
      specs: specs.trim(),
      model: model.trim(),
      manufacturer: manufacturer.trim(),
      unit: unit.trim() || 'шт',
      quantity: qtyNum,
      article: article.trim(),
      link: link.trim(),
      price: priceNum,
      sum: sumNum,
      priority: priority.trim() || 'Средний',
      received,
    };

    onSave(applyInvoicePriceToItem(baseItem, invoicePriceNum), saveToCatalog);
    onClose();
  };

  const inputClass =
    'mt-1 w-full rounded-xl border border-slate-900/[0.2] bg-white px-3 py-2 text-[13px] text-[#0F172A] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:focus:border-[#0066D6]';

  const modalNode = (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="ios-modal-top fixed inset-0 z-[70] flex items-end justify-center bg-black/45 sm:items-center sm:p-4 backdrop-blur-md"
    >
      <form
        onSubmit={handleSubmit}
        className="ios-sheet flex max-h-full sm:max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-900/[0.1] px-4 py-3.5 sm:px-5 dark:border-white/[0.09]">
          <h2 className="min-w-0 truncate text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
            {initialItem ? 'Редактирование позиции' : 'Новая позиция'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть редактирование позиции"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-900/[0.12] bg-white text-[#0F172A] hover:bg-slate-100 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto p-4 sm:grid-cols-2 sm:p-5">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">
              Наименование оборудования и материалов *
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={inputClass}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">
              Раздел / группа (опционально)
            </label>
            <input
              type="text"
              value={section}
              onChange={(e) => setSection(e.target.value)}
              placeholder="Напр. Электрика"
              className={inputClass}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">
              Марка / модель
            </label>
            <input
              type="text"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className={`${inputClass} font-mono`}
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">
              Технические хар-ки
            </label>
            <input
              type="text"
              value={specs}
              onChange={(e) => setSpecs(e.target.value)}
              className={inputClass}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">
              Завод изготов.
            </label>
            <input
              type="text"
              value={manufacturer}
              onChange={(e) => setManufacturer(e.target.value)}
              className={inputClass}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">
              Артикул/Примечание
            </label>
            <input
              type="text"
              value={article}
              onChange={(e) => setArticle(e.target.value)}
              className={`${inputClass} font-mono`}
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">
                Кол-во
              </label>
              <input
                type="number"
                step="any"
                value={quantity}
                onChange={(e) => {
                  setQuantity(e.target.value);
                  recalcSum(e.target.value, price);
                }}
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">
                Ед. изм.
              </label>
              <input
                type="text"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">
                Цена за ед. (₽)
              </label>
              <input
                type="number"
                step="0.01"
                value={price}
                onChange={(e) => {
                  setPrice(e.target.value);
                  recalcSum(quantity, e.target.value);
                }}
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">
                Сумма (₽)
              </label>
              <input
                type="number"
                step="0.01"
                value={sum}
                onChange={(e) => setSum(e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </div>
          </div>

          <div className="sm:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">
                Цена по счёту за ед. (₽)
              </label>
              {(() => {
                const q = Number.parseFloat(quantity.replace(',', '.')) || 0;
                const p = roundMoney(Number.parseFloat(price.replace(',', '.')) || 0);
                const ip = roundMoney(Number.parseFloat(invoicePrice.replace(',', '.')) || 0);
                if (q <= 0 || ip <= 0) return null;
                if (p <= 0) {
                  return (
                    <span className="text-[11px] font-medium text-[#0062CC] dark:text-[#64D2FF]">
                      Подставится в цену заявки (сумма: {formatCurrency(roundMoney(q * ip))})
                    </span>
                  );
                }
                const cmp = getItemPriceComparison({
                  id: 'preview',
                  section: '',
                  name: '',
                  specs: '',
                  model: '',
                  manufacturer: '',
                  unit: 'шт',
                  quantity: q,
                  article: '',
                  link: '',
                  price: p,
                  invoicePrice: ip,
                  sum: roundMoney(q * p),
                  priority: 'Средний',
                  received: false,
                });
                if (cmp.diffAmount === null) return null;
                return (
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                      cmp.tone === 'more_expensive'
                        ? 'bg-[#FF3B30]/12 text-[#D70015] dark:bg-[#FF453A]/20 dark:text-[#FF6961]'
                        : cmp.tone === 'cheaper'
                          ? 'bg-[#34C759]/12 text-[#1B7A34] dark:bg-[#30D158]/20 dark:text-[#30D158]'
                          : 'bg-black/[0.05] text-[#475569] dark:bg-white/[0.08] dark:text-[#CBD5E1]'
                    }`}
                  >
                    Разница со счётом: {cmp.diffAmount > 0 ? '+' : ''}
                    {formatCurrency(cmp.diffAmount)}
                    {cmp.diffPercent !== null && cmp.diffPercent !== 0
                      ? ` (${cmp.diffPercent > 0 ? '+' : ''}${cmp.diffPercent}%)`
                      : ''}
                  </span>
                );
              })()}
            </div>
            <input
              type="number"
              step="0.01"
              min="0"
              value={invoicePrice}
              onChange={(e) => setInvoicePrice(e.target.value)}
              placeholder="Оставьте пустым, если счёт ещё не выставлен"
              className={`${inputClass} font-mono`}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">
              Ссылка на товар (URL)
            </label>
            <input
              type="url"
              value={link}
              onChange={(e) => setLink(e.target.value)}
              placeholder="https://..."
              className={inputClass}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">
              Приоритет
            </label>
            <CustomSelect
              variant="field"
              value={priority}
              ariaLabel="Приоритет позиции"
              onChange={setPriority}
              className="mt-1 w-full"
              options={[
                { value: 'Высокий', label: 'Высокий' },
                { value: 'Средний', label: 'Средний' },
                { value: 'Низкий', label: 'Низкий' },
                ...(priority === 'Обычный' ? [{ value: 'Обычный', label: 'Обычный' }] : []),
              ]}
            />
          </div>

          <div className="sm:col-span-2 pt-1">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#1C1C1E] dark:text-[#F5F5F7]">
              <input
                type="checkbox"
                checked={saveToCatalog}
                onChange={(e) => setSaveToCatalog(e.target.checked)}
                className="h-4 w-4 rounded accent-[#0062CC]"
              />
              <span>Сохранить эту позицию в постоянный каталог для повторного использования</span>
            </label>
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
            disabled={!name.trim()}
            className="ios-btn-blue inline-flex h-9 items-center justify-center rounded-full px-4 text-xs transition active:scale-[0.98] disabled:opacity-50"
          >
            <span>Сохранить</span>
          </button>
        </div>
      </form>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}
