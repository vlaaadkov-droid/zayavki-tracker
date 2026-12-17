import { Check, ChevronDown, ChevronUp, Copy, ExternalLink, Pencil, Trash2 } from 'lucide-react';
import { Fragment, useState } from 'react';
import { getItemReceivedQuantity } from '../services/storageService';
import type { RequestItem } from '../types/procurement';
import { formatCurrency } from '../utils/formatters';
import { getItemPriceComparison } from '../utils/priceComparison';
import { sanitizeExternalUrl } from '../utils/urlSecurity';
import { ReceivedQuantityControl } from './ReceivedQuantityControl';

interface ItemsMobileListProps {
  items: RequestItem[];
  readOnly?: boolean;
  onToggleReceived: (itemId: string, received: boolean) => void;
  onChangeReceivedQuantity: (itemId: string, receivedQuantity: number) => void;
  onEditItem: (item: RequestItem) => void;
  onDeleteItem: (itemId: string) => void;
  onCopyText: (text: string, label: string) => void;
}

export function ItemsMobileList({
  items,
  readOnly = false,
  onToggleReceived,
  onChangeReceivedQuantity,
  onEditItem,
  onDeleteItem,
  onCopyText,
}: ItemsMobileListProps) {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleCopyArticle = (item: RequestItem) => {
    if (!item.article) return;
    onCopyText(item.article, 'Артикул');
    setCopiedId(item.id);
    setTimeout(() => setCopiedId((prev) => (prev === item.id ? null : prev)), 1500);
  };

  let lastSection = '';

  return (
    <div className="space-y-2 md:hidden">
      {items.map((item) => {
        const showSection = Boolean(item.section && item.section !== lastSection);
        if (item.section) lastSection = item.section;
        const isExpanded = Boolean(expandedIds[item.id]);
        const recQty = getItemReceivedQuantity(item);
        const isPartial = recQty > 0 && recQty < item.quantity;
        const priceCmp = getItemPriceComparison(item);

        return (
          <Fragment key={item.id}>
            {showSection && (
              <div className="rounded-xl bg-[#F1F5F9] px-3 py-1 text-xs font-semibold uppercase tracking-wider text-[#334155] dark:bg-white/[0.07] dark:text-[#CBD5E1]">
                {item.section}
              </div>
            )}

            <div
              className={`ios-card rounded-2xl transition ${
                !readOnly && item.received
                  ? '!border-[#34C759]/35 bg-[#34C759]/[0.06] dark:bg-[#30D158]/[0.08]'
                  : !readOnly && isPartial
                    ? '!border-[#FF9500]/40 bg-[#FF9500]/[0.05] dark:bg-[#FF9F0A]/[0.08]'
                    : ''
              }`}
            >
              <div className="flex items-start gap-2.5 p-3">
                {!readOnly && (
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={item.received ? true : isPartial ? 'mixed' : false}
                    aria-label={`Отметить приход: ${item.name}`}
                    onClick={() => onToggleReceived(item.id, !item.received)}
                    className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 transition ${
                      item.received
                        ? 'border-[#34C759] bg-[#34C759] text-white dark:border-[#30D158] dark:bg-[#30D158] dark:text-black'
                        : isPartial
                          ? 'border-[#FF9500] bg-[#FF9500]/20 text-[#B25000] dark:border-[#FF9F0A] dark:text-[#FFB340]'
                          : 'border-black/20 bg-white/80 text-transparent dark:border-white/25 dark:bg-white/[0.05]'
                    }`}
                  >
                    {isPartial ? (
                      <span className="h-2.5 w-2.5 rounded-sm bg-current" />
                    ) : (
                      <Check className="h-4 w-4 stroke-[3]" />
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => toggleExpand(item.id)}
                  className="min-w-0 flex-1 text-left"
                >
                  <div
                    className={`text-sm font-semibold leading-snug text-[#1C1C1E] dark:text-[#F5F5F7] ${
                      !readOnly && item.received ? 'line-through opacity-65' : ''
                    }`}
                  >
                    {item.name}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#475569] dark:text-[#CBD5E1]">
                    {item.model && (
                      <span className="font-mono text-xs font-medium text-[#1C1C1E] dark:text-[#F5F5F7]">
                        {item.model}
                      </span>
                    )}
                    <span className="font-mono font-semibold text-[#1C1C1E] tabular-nums dark:text-[#F5F5F7]">
                      {!readOnly && isPartial
                        ? `${recQty} / ${item.quantity} ${item.unit}`
                        : `${item.quantity} ${item.unit}`}
                    </span>
                    {readOnly && priceCmp.effectiveSum > 0 && (
                      <span className="font-mono text-xs font-medium text-[#0062CC] dark:text-[#64D2FF]">
                        {formatCurrency(priceCmp.effectiveSum)}
                      </span>
                    )}
                    {priceCmp.hasBothPrices && priceCmp.diffAmount !== null && (
                      <span
                        className={`rounded-full px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                          priceCmp.tone === 'more_expensive'
                            ? 'bg-[#FF3B30]/12 text-[#D70015] dark:bg-[#FF453A]/20 dark:text-[#FF6961]'
                            : priceCmp.tone === 'cheaper'
                              ? 'bg-[#34C759]/12 text-[#1B7A34] dark:bg-[#30D158]/20 dark:text-[#30D158]'
                              : 'bg-black/[0.05] text-[#475569] dark:bg-white/[0.08] dark:text-[#CBD5E1]'
                        }`}
                      >
                        {priceCmp.diffAmount > 0 ? '+' : ''}
                        {formatCurrency(priceCmp.diffAmount)}
                      </span>
                    )}
                    {item.article && (
                      <span className="font-mono text-xs text-[#475569] dark:text-[#CBD5E1]">
                        арт. {item.article}
                      </span>
                    )}
                  </div>
                </button>

                <div className="flex shrink-0 items-center gap-1">
                  {sanitizeExternalUrl(item.link) && (
                    <a
                      href={sanitizeExternalUrl(item.link)}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Открыть товар в магазине"
                      className="ios-btn-blue inline-flex h-8 w-8 items-center justify-center rounded-full transition"
                    >
                      <ExternalLink className="h-4 w-4" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => toggleExpand(item.id)}
                    aria-label="Показать детали позиции"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-black/[0.08] text-[#475569] dark:border-white/[0.1] dark:text-[#CBD5E1]"
                  >
                    {isExpanded ? (
                      <ChevronUp className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              {!readOnly && (
                <div className="flex items-center justify-between border-t border-black/[0.05] px-3 py-1.5 text-xs dark:border-white/[0.06]">
                  <span className="text-[#475569] dark:text-[#CBD5E1]">
                    Принято ({item.unit}):
                  </span>
                  <ReceivedQuantityControl
                    item={item}
                    onChangeQuantity={onChangeReceivedQuantity}
                    compact
                  />
                </div>
              )}

              {isExpanded && (
                <div className="border-t border-black/[0.06] bg-black/[0.02] px-3 py-2.5 text-xs dark:border-white/[0.08] dark:bg-white/[0.02]">
                  <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5">
                    {item.specs && (
                      <div className="col-span-2">
                        <dt className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                          Технические хар-ки
                        </dt>
                        <dd className="text-[#1C1C1E] dark:text-[#F5F5F7]">{item.specs}</dd>
                      </div>
                    )}
                    <div>
                      <dt className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                        Артикул/Примечание
                      </dt>
                      <dd className="mt-0.5">
                        {item.article ? (
                          <button
                            type="button"
                            onClick={() => handleCopyArticle(item)}
                            className="inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-white px-2 py-0.5 font-mono text-xs font-medium text-[#1C1C1E] dark:border-white/[0.1] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                          >
                            <span>{item.article}</span>
                            {copiedId === item.id ? (
                              <Check className="h-3 w-3 text-[#34C759]" />
                            ) : (
                              <Copy className="h-3 w-3 opacity-55" />
                            )}
                          </button>
                        ) : (
                          '—'
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                        Завод изготов.
                      </dt>
                      <dd className="text-[#1C1C1E] dark:text-[#F5F5F7]">
                        {item.manufacturer || '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                        Цена за ед. (заявка)
                      </dt>
                      <dd className="font-mono tabular-nums text-[#1C1C1E] dark:text-[#F5F5F7]">
                        {formatCurrency(item.price)}
                      </dd>
                    </div>
                    {priceCmp.invoicePrice !== undefined ? (
                      <div>
                        <dt className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                          Цена по счёту
                        </dt>
                        <dd className="font-mono font-semibold tabular-nums text-[#0062CC] dark:text-[#64D2FF]">
                          {formatCurrency(priceCmp.invoicePrice)}
                        </dd>
                      </div>
                    ) : (
                      <div>
                        <dt className="text-xs text-[#475569] dark:text-[#CBD5E1]">Сумма</dt>
                        <dd className="font-mono font-semibold tabular-nums text-[#1C1C1E] dark:text-[#F5F5F7]">
                          {formatCurrency(item.sum)}
                        </dd>
                      </div>
                    )}
                    {priceCmp.hasBothPrices && priceCmp.diffAmount !== null && (
                      <div className="col-span-2">
                        <dt className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                          Сравнение «Заявка vs Счёт»
                        </dt>
                        <dd className="mt-0.5 flex flex-wrap items-center gap-2 font-mono tabular-nums">
                          <span className="text-[#475569] dark:text-[#CBD5E1]">
                            {formatCurrency(priceCmp.requestSum)} →{' '}
                            <strong className="text-[#1C1C1E] dark:text-[#F5F5F7]">
                              {formatCurrency(priceCmp.effectiveSum)}
                            </strong>
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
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
                        </dd>
                      </div>
                    )}
                    <div>
                      <dt className="text-xs text-[#475569] dark:text-[#CBD5E1]">Приоритет</dt>
                      <dd className="text-[#1C1C1E] dark:text-[#F5F5F7]">
                        {item.priority || 'Обычный'}
                      </dd>
                    </div>
                  </dl>

                  {!readOnly && (
                    <div className="mt-2.5 flex items-center justify-end gap-2 border-t border-black/[0.06] pt-2 dark:border-white/[0.08]">
                      <button
                        type="button"
                        onClick={() => onEditItem(item)}
                        className="inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-white px-3 py-1 text-xs font-medium text-[#1C1C1E] dark:border-white/[0.1] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        <span>Изменить</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteItem(item.id)}
                        className="inline-flex items-center gap-1 rounded-full border border-[#FF3B30]/25 bg-[#FF3B30]/10 px-3 py-1 text-xs font-medium text-[#D70015] dark:border-[#FF453A]/30 dark:bg-[#FF453A]/15 dark:text-[#FF6961]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Удалить</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}
