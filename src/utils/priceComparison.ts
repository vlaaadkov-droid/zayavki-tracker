import type { ProcurementRequest, RequestItem } from '../types/procurement';
import { computeItemsTotal, roundMoney } from './formatters';

export type PriceDiffTone = 'neutral' | 'cheaper' | 'more_expensive';

export interface ItemPriceComparison {
  hasRequestPrice: boolean;
  hasInvoicePrice: boolean;
  hasBothPrices: boolean;
  requestPrice: number;
  invoicePrice: number | undefined;
  requestSum: number;
  invoiceSum: number | undefined;
  effectiveSum: number;
  diffAmount: number | null;
  diffPercent: number | null;
  tone: PriceDiffTone;
}

export interface RequestPriceComparison {
  requestTotal: number;
  invoiceTotal: number | undefined;
  effectiveTotal: number;
  diffAmount: number | null;
  diffPercent: number | null;
  tone: PriceDiffTone;
}

function toPositiveMoney(value: number | undefined | null): number | undefined {
  if (value === undefined || value === null || !Number.isFinite(value)) return undefined;
  const rounded = roundMoney(value);
  return rounded > 0 ? rounded : undefined;
}

/**
 * Применяет цену из счёта к позиции:
 * - если исходная цена заявки пустая или 0 — подставляет цену из счёта в price и пересчитывает sum;
 * - если цена заявки уже задана (> 0) — НЕ затирает её, а сохраняет invoicePrice отдельно.
 */
export function applyInvoicePriceToItem(
  item: RequestItem,
  rawInvoicePrice: number | undefined
): RequestItem {
  const invoicePrice = toPositiveMoney(rawInvoicePrice);
  if (invoicePrice === undefined) {
    return {
      ...item,
      invoicePrice: undefined,
    };
  }

  const hasExistingRequestPrice = Number.isFinite(item.price) && item.price > 0;
  if (!hasExistingRequestPrice) {
    return {
      ...item,
      price: invoicePrice,
      invoicePrice,
      sum: roundMoney(item.quantity * invoicePrice),
    };
  }

  return {
    ...item,
    invoicePrice,
  };
}

export function getItemEffectiveUnitPrice(item: RequestItem): number {
  const invoicePrice = toPositiveMoney(item.invoicePrice);
  if (invoicePrice !== undefined) return invoicePrice;
  return Number.isFinite(item.price) && item.price > 0 ? roundMoney(item.price) : 0;
}

export function getItemEffectiveSum(item: RequestItem): number {
  const invoicePrice = toPositiveMoney(item.invoicePrice);
  if (invoicePrice !== undefined) {
    return roundMoney(item.quantity * invoicePrice);
  }
  if (Number.isFinite(item.sum) && item.sum > 0) {
    return roundMoney(item.sum);
  }
  return roundMoney(item.quantity * getItemEffectiveUnitPrice(item));
}

export function getItemPriceComparison(item: RequestItem): ItemPriceComparison {
  const requestPrice = Number.isFinite(item.price) && item.price > 0 ? roundMoney(item.price) : 0;
  const hasRequestPrice = requestPrice > 0;
  const invoicePrice = toPositiveMoney(item.invoicePrice);
  const hasInvoicePrice = invoicePrice !== undefined;
  const hasBothPrices = hasRequestPrice && hasInvoicePrice;

  const requestSum = hasRequestPrice
    ? roundMoney(item.quantity * requestPrice)
    : Number.isFinite(item.sum) && item.sum > 0
      ? roundMoney(item.sum)
      : 0;
  const invoiceSum = hasInvoicePrice ? roundMoney(item.quantity * invoicePrice) : undefined;
  const effectiveSum = invoiceSum ?? requestSum;

  let diffAmount: number | null = null;
  let diffPercent: number | null = null;
  let tone: PriceDiffTone = 'neutral';

  if (hasBothPrices && invoiceSum !== undefined && requestSum > 0) {
    diffAmount = roundMoney(invoiceSum - requestSum);
    diffPercent = Math.round(((invoiceSum - requestSum) / requestSum) * 1000) / 10;
    if (diffAmount > 0.005) {
      tone = 'more_expensive';
    } else if (diffAmount < -0.005) {
      tone = 'cheaper';
    } else {
      tone = 'neutral';
    }
  }

  return {
    hasRequestPrice,
    hasInvoicePrice,
    hasBothPrices,
    requestPrice,
    invoicePrice,
    requestSum,
    invoiceSum,
    effectiveSum,
    diffAmount,
    diffPercent,
    tone,
  };
}

export function getRequestPriceComparison(
  request: Pick<ProcurementRequest, 'items' | 'totalAmount' | 'invoiceAmount'>
): RequestPriceComparison {
  const itemsPlanTotal = computeItemsTotal(request.items);
  const requestTotal =
    itemsPlanTotal > 0
      ? itemsPlanTotal
      : Number.isFinite(request.totalAmount) && request.totalAmount > 0
        ? roundMoney(request.totalAmount)
        : 0;

  const itemsWithInvoicePrice = request.items.some(
    (item) => toPositiveMoney(item.invoicePrice) !== undefined
  );
  const itemsInvoiceSum = itemsWithInvoicePrice
    ? roundMoney(request.items.reduce((acc, item) => acc + getItemEffectiveSum(item), 0))
    : undefined;

  const explicitInvoiceTotal = toPositiveMoney(request.invoiceAmount);
  const invoiceTotal = explicitInvoiceTotal ?? itemsInvoiceSum;
  const effectiveTotal = invoiceTotal ?? requestTotal;

  let diffAmount: number | null = null;
  let diffPercent: number | null = null;
  let tone: PriceDiffTone = 'neutral';

  if (invoiceTotal !== undefined && requestTotal > 0) {
    diffAmount = roundMoney(invoiceTotal - requestTotal);
    diffPercent = Math.round(((invoiceTotal - requestTotal) / requestTotal) * 1000) / 10;
    if (diffAmount > 0.005) {
      tone = 'more_expensive';
    } else if (diffAmount < -0.005) {
      tone = 'cheaper';
    } else {
      tone = 'neutral';
    }
  }

  return {
    requestTotal,
    invoiceTotal,
    effectiveTotal,
    diffAmount,
    diffPercent,
    tone,
  };
}
