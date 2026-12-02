import { useEffect, useRef, useState } from 'react';
import type { RequestItem } from '../types/procurement';
import { getItemReceivedQuantity } from '../services/storageService';

interface ReceivedQuantityControlProps {
  item: RequestItem;
  onChangeQuantity: (itemId: string, receivedQty: number) => void;
  compact?: boolean;
}

export function ReceivedQuantityControl({
  item,
  onChangeQuantity,
  compact = false,
}: ReceivedQuantityControlProps) {
  const actual = getItemReceivedQuantity(item);
  const [draft, setDraft] = useState<string>(String(actual));
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastCommittedRef = useRef<number>(actual);

  useEffect(() => {
    setDraft(String(actual));
    lastCommittedRef.current = actual;
  }, [actual, item.id]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const commitValue = (rawStr: string) => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const normalized = rawStr.trim().replace(',', '.');
    const parsed = normalized === '' ? 0 : Number.parseFloat(normalized);
    const next = Number.isFinite(parsed)
      ? Math.max(0, Math.min(item.quantity, Math.round(parsed * 1000) / 1000))
      : 0;
    setDraft(String(next));
    if (next !== lastCommittedRef.current) {
      lastCommittedRef.current = next;
      onChangeQuantity(item.id, next);
    }
  };

  const isPartial = actual > 0 && actual < item.quantity;
  const isFull = item.quantity > 0 && actual >= item.quantity;

  const toneClass = isFull
    ? 'border-[#34C759]/35 bg-[#34C759]/10 text-[#1B7A34] dark:border-[#30D158]/35 dark:bg-[#30D158]/15 dark:text-[#30D158]'
    : isPartial
      ? 'border-[#FF9500]/40 bg-[#FF9500]/10 text-[#B25000] dark:border-[#FF9F0A]/40 dark:bg-[#FF9F0A]/15 dark:text-[#FFB340]'
      : 'border-slate-900/[0.12] bg-white text-[#1C1C1E] dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]';

  return (
    <div
      className={`inline-flex items-center gap-1 font-mono tabular-nums ${
        compact ? 'text-[11px]' : 'text-xs'
      }`}
      onClick={(e) => e.stopPropagation()}
    >
      <input
        type="number"
        min={0}
        max={item.quantity}
        step="any"
        value={draft}
        aria-label={`Принято по позиции ${item.name}`}
        onChange={(e) => {
          const val = e.target.value;
          setDraft(val);
          if (timerRef.current) clearTimeout(timerRef.current);
          timerRef.current = setTimeout(() => commitValue(val), 600);
        }}
        onBlur={(e) => commitValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.currentTarget.blur();
          }
        }}
        className={`w-14 rounded-lg border px-1.5 py-0.5 text-right font-mono font-semibold focus:border-[#0062CC] focus:outline-none dark:focus:border-[#0A84FF] ${toneClass}`}
      />
      <span className="text-[11px] text-[#6E6E73] dark:text-[#98989D]">
        / {item.quantity}
      </span>
    </div>
  );
}
