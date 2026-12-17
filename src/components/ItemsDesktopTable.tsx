import { Check, Copy, ExternalLink, Pencil, Trash2 } from 'lucide-react';
import { Fragment, useEffect, useRef, useState } from 'react';
import { getItemReceivedQuantity } from '../services/storageService';
import type { RequestItem } from '../types/procurement';
import { formatCurrency } from '../utils/formatters';
import { getItemPriceComparison } from '../utils/priceComparison';
import { sanitizeExternalUrl } from '../utils/urlSecurity';
import { ReceivedQuantityControl } from './ReceivedQuantityControl';

interface ItemsDesktopTableProps {
  items: RequestItem[];
  allItemsCount: number;
  receivedItemsCount: number;
  readOnly?: boolean;
  onToggleReceived: (itemId: string, received: boolean) => void;
  onChangeReceivedQuantity: (itemId: string, receivedQuantity: number) => void;
  onToggleAllReceived: (received: boolean) => void;
  onEditItem: (item: RequestItem) => void;
  onDeleteItem: (itemId: string) => void;
  onCopyText: (text: string, label: string) => void;
}

export function ItemsDesktopTable({
  items,
  allItemsCount,
  receivedItemsCount,
  readOnly = false,
  onToggleReceived,
  onChangeReceivedQuantity,
  onToggleAllReceived,
  onEditItem,
  onDeleteItem,
  onCopyText,
}: ItemsDesktopTableProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const masterCheckboxRef = useRef<HTMLInputElement | null>(null);

  const allChecked = allItemsCount > 0 && receivedItemsCount === allItemsCount;
  const isIndeterminate = receivedItemsCount > 0 && receivedItemsCount < allItemsCount;

  useEffect(() => {
    if (masterCheckboxRef.current) {
      masterCheckboxRef.current.indeterminate = isIndeterminate;
    }
  }, [isIndeterminate]);

  const handleCopyArticle = (item: RequestItem) => {
    if (!item.article) return;
    onCopyText(item.article, 'Артикул');
    setCopiedId(item.id);
    setTimeout(() => setCopiedId((prev) => (prev === item.id ? null : prev)), 1500);
  };

  let lastSection = '';

  return (
    <div className="ios-card hidden md:block overflow-x-auto rounded-2xl">
      <table className="w-full border-collapse text-left text-xs">
        <thead>
          <tr className="border-b border-slate-900/[0.12] bg-[#F1F5F9] text-xs font-semibold text-[#334155] dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-[#CBD5E1]">
            {!readOnly && (
              <th className="w-16 px-2.5 py-2 text-center" title="Выбрать или снять все позиции">
                <label className="inline-flex cursor-pointer items-center justify-center gap-1">
                  <input
                    ref={masterCheckboxRef}
                    type="checkbox"
                    checked={allChecked}
                    disabled={allItemsCount === 0}
                    onChange={() => onToggleAllReceived(!allChecked)}
                    aria-label={allChecked ? 'Снять приход со всех позиций' : 'Отметить приход всех позиций'}
                    className="h-4 w-4 cursor-pointer rounded accent-[#34C759]"
                  />
                  <span>Все</span>
                </label>
              </th>
            )}
            <th className="px-2 py-2 min-w-[165px]">Наименование оборудования и материалов</th>
            <th className="px-2 py-2 min-w-[105px]">Технические хар-ки</th>
            <th className="px-2 py-2 min-w-[85px]">Марка / модель</th>
            <th className="px-2 py-2 min-w-[80px]">Завод изготов.</th>
            <th className="px-2 py-2 whitespace-nowrap">Ед.</th>
            <th className="px-2 py-2 text-right whitespace-nowrap">
              {readOnly ? 'Кол-во' : 'Принято / План'}
            </th>
            <th className="px-2 py-2 min-w-[105px]">Артикул/Прим.</th>
            <th className="px-2 py-2 text-center whitespace-nowrap">Ссылка</th>
            <th className="px-2 py-2 text-right whitespace-nowrap">Цена</th>
            <th className="px-2 py-2 text-right whitespace-nowrap">Сумма</th>
            <th className="px-2 py-2 whitespace-nowrap">Приоритет</th>
            {!readOnly && <th className="w-14 px-2 py-2 text-right">Правка</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-900/[0.09] dark:divide-white/[0.06]">
          {items.map((item) => {
            const showSection = Boolean(item.section && item.section !== lastSection);
            if (item.section) {
              lastSection = item.section;
            }
            const isHighPriority = /высок|срочн/i.test(item.priority);
            const recQty = getItemReceivedQuantity(item);
            const isPartialRow = !item.received && recQty > 0 && recQty < item.quantity;
            const priceCmp = getItemPriceComparison(item);

            return (
              <Fragment key={item.id}>
                {showSection && (
                  <tr className="bg-[#F1F5F9] dark:bg-white/[0.05]">
                    <td
                      colSpan={readOnly ? 11 : 13}
                      className="px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-[#334155] dark:text-[#CBD5E1]"
                    >
                      {item.section}
                    </td>
                  </tr>
                )}
                <tr
                  className={`transition ${
                    !readOnly && item.received
                      ? 'bg-[#34C759]/[0.06] text-[#475569] dark:text-[#CBD5E1] dark:bg-[#30D158]/[0.08]'
                      : !readOnly && isPartialRow
                        ? 'bg-[#FF9500]/[0.05] dark:bg-[#FF9F0A]/[0.07]'
                        : 'hover:bg-black/[0.02] dark:hover:bg-white/[0.03]'
                  }`}
                >
                  {!readOnly && (
                    <td className="px-2.5 py-2.5 text-center align-top">
                      <input
                        type="checkbox"
                        checked={item.received}
                        ref={(el) => {
                          if (el) el.indeterminate = isPartialRow;
                        }}
                        onChange={(e) => onToggleReceived(item.id, e.target.checked)}
                        aria-label={`Отметить приход: ${item.name}`}
                        className="h-4 w-4 cursor-pointer rounded accent-[#34C759]"
                      />
                    </td>
                  )}
                  <td className="px-2.5 py-2.5 align-top font-medium text-[#1C1C1E] dark:text-[#F5F5F7]">
                    <span className={!readOnly && item.received ? 'line-through opacity-65' : ''}>
                      {item.name}
                    </span>
                  </td>
                  <td className="px-2.5 py-2.5 align-top text-[#475569] dark:text-[#CBD5E1]">
                    {item.specs || '—'}
                  </td>
                  <td className="px-2.5 py-2.5 align-top font-mono text-xs text-[#1C1C1E] dark:text-[#F5F5F7]">
                    {item.model || '—'}
                  </td>
                  <td className="px-2.5 py-2.5 align-top text-[#475569] dark:text-[#CBD5E1]">
                    {item.manufacturer || '—'}
                  </td>
                  <td className="px-2.5 py-2.5 align-top whitespace-nowrap text-[#475569] dark:text-[#CBD5E1]">
                    {item.unit}
                  </td>
                  <td className="px-2.5 py-2 text-right align-top whitespace-nowrap">
                    {readOnly ? (
                      <span className="font-mono font-semibold tabular-nums text-[#1C1C1E] dark:text-[#F5F5F7]">
                        {item.quantity}
                      </span>
                    ) : (
                      <ReceivedQuantityControl
                        item={item}
                        onChangeQuantity={onChangeReceivedQuantity}
                      />
                    )}
                  </td>
                  <td className="px-2.5 py-2.5 align-top">
                    {item.article ? (
                      <button
                        type="button"
                        onClick={() => handleCopyArticle(item)}
                        title="Скопировать артикул"
                        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-xs text-[#1C1C1E] hover:bg-black/[0.06] dark:text-[#F5F5F7] dark:hover:bg-white/[0.1]"
                      >
                        <span>{item.article}</span>
                        {copiedId === item.id ? (
                          <Check className="h-3 w-3 text-[#34C759]" />
                        ) : (
                          <Copy className="h-3 w-3 opacity-45" />
                        )}
                      </button>
                    ) : (
                      <span className="text-[#475569] dark:text-[#CBD5E1]">—</span>
                    )}
                  </td>
                  <td className="px-2.5 py-2.5 text-center align-top">
                    {sanitizeExternalUrl(item.link) ? (
                      <a
                        href={sanitizeExternalUrl(item.link)}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={sanitizeExternalUrl(item.link)}
                        className="ios-btn-blue inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs transition"
                      >
                        <ExternalLink className="h-3 w-3" />
                        <span>Открыть</span>
                      </a>
                    ) : (
                      <span className="text-[#475569] dark:text-[#CBD5E1]">—</span>
                    )}
                  </td>
                  <td className="px-2.5 py-2.5 text-right align-top font-mono tabular-nums whitespace-nowrap text-[#475569] dark:text-[#CBD5E1]">
                    <div>{formatCurrency(item.price)}</div>
                    {priceCmp.hasBothPrices && priceCmp.invoicePrice !== undefined && (
                      <div className="mt-0.5 text-[11px] font-medium text-[#0062CC] dark:text-[#64D2FF]">
                        Счёт: {formatCurrency(priceCmp.invoicePrice)}
                      </div>
                    )}
                  </td>
                  <td className="px-2.5 py-2.5 text-right align-top font-mono font-semibold tabular-nums whitespace-nowrap text-[#1C1C1E] dark:text-[#F5F5F7]">
                    <div>{formatCurrency(priceCmp.effectiveSum)}</div>
                    {priceCmp.hasBothPrices && priceCmp.diffAmount !== null && (
                      <div className="mt-0.5 flex flex-col items-end gap-0.5 text-[11px] font-normal">
                        <span className="text-[#475569] dark:text-[#CBD5E1]">
                          Заявка: {formatCurrency(priceCmp.requestSum)}
                        </span>
                        <span
                          className={`inline-block rounded-full px-1.5 py-0.5 font-semibold ${
                            priceCmp.tone === 'more_expensive'
                              ? 'bg-[#FF3B30]/12 text-[#D70015] dark:bg-[#FF453A]/20 dark:text-[#FF6961]'
                              : priceCmp.tone === 'cheaper'
                                ? 'bg-[#34C759]/12 text-[#1B7A34] dark:bg-[#30D158]/20 dark:text-[#30D158]'
                                : 'bg-black/[0.05] text-[#475569] dark:bg-white/[0.08] dark:text-[#CBD5E1]'
                          }`}
                        >
                          {priceCmp.diffAmount > 0 ? '+' : ''}
                          {formatCurrency(priceCmp.diffAmount)}
                          {priceCmp.diffPercent !== null && priceCmp.diffPercent !== 0
                            ? ` (${priceCmp.diffPercent > 0 ? '+' : ''}${priceCmp.diffPercent}%)`
                            : ''}
                        </span>
                      </div>
                    )}
                  </td>
                  <td className="px-2.5 py-2.5 align-top whitespace-nowrap">
                    <span
                      className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${
                        isHighPriority
                          ? 'bg-[#FF3B30]/12 text-[#D70015] dark:bg-[#FF453A]/18 dark:text-[#FF6961]'
                          : 'bg-black/[0.045] text-[#475569] dark:bg-white/[0.08] dark:text-[#CBD5E1]'
                      }`}
                    >
                      {item.priority || 'Обычный'}
                    </span>
                  </td>
                  {!readOnly && (
                    <td className="px-2 py-2.5 text-right align-top whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onEditItem(item)}
                          title="Редактировать позицию"
                          className="rounded-full p-1 text-[#475569] hover:bg-black/[0.06] hover:text-[#1C1C1E] dark:text-[#CBD5E1] dark:hover:bg-white/[0.1] dark:hover:text-[#F5F5F7]"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteItem(item.id)}
                          title="Удалить позицию"
                          className="rounded-full p-1 text-[#475569] dark:text-[#CBD5E1] hover:bg-[#FF3B30]/12 hover:text-[#FF3B30] dark:hover:text-[#FF453A]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
