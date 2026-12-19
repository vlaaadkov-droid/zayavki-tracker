import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { roundMoney } from '../utils/formatters';

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface ParsedInvoiceResult {
  invoiceNumber?: string;
  invoiceAmount?: number;
  hasTextLayer: boolean;
  parseError?: string;
}

interface TextItemLike {
  str?: string;
  transform?: number[];
}

export async function extractPdfText(arrayBuffer: ArrayBuffer): Promise<string> {
  const loadingTask = getDocument({ data: new Uint8Array(arrayBuffer) });
  const pdf = await loadingTask.promise;
  const maxPages = Math.min(pdf.numPages, 10);
  const pageLines: string[] = [];

  for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();
    const buckets = new Map<number, { x: number; text: string }[]>();

    for (const rawItem of content.items as TextItemLike[]) {
      const text = (rawItem.str ?? '').trim();
      if (!text) continue;
      const x = rawItem.transform?.[4] ?? 0;
      const y = rawItem.transform?.[5] ?? 0;
      const yBucket = Math.round(y / 3) * 3;
      const list = buckets.get(yBucket) ?? [];
      list.push({ x, text });
      buckets.set(yBucket, list);
    }

    const sortedYs = Array.from(buckets.keys()).sort((a, b) => b - a);
    for (const y of sortedYs) {
      const lineItems = buckets.get(y) ?? [];
      lineItems.sort((a, b) => a.x - b.x);
      pageLines.push(lineItems.map((i) => i.text).join(' '));
    }
  }

  return pageLines.join('\n');
}

const STOP_WORDS = new Set([
  'от',
  'на',
  'оплату',
  'договор',
  'оферта',
  'счет',
  'счёт',
  'за',
  'по',
  'без',
  'руб',
  'номер',
  'клиента',
  'покупателя',
  'заказ',
]);

function cleanInvoiceCandidate(raw: string): string | undefined {
  const trimmed = raw
    .trim()
    .replace(/^[№#:\s]+/, '')
    .replace(/[,;.\s]+$/, '');
  if (!trimmed || trimmed.length > 32) return undefined;
  if (STOP_WORDS.has(trimmed.toLowerCase())) return undefined;
  if (!/\d/.test(trimmed)) return undefined;
  // Отсекаем 20-значные банковские р/с и к/с (например, 30101810145250000411)
  if (/^\d{16,24}$/.test(trimmed)) return undefined;
  return trimmed;
}

export function extractInvoiceNumber(text: string, fileName?: string): string | undefined {
  const headerPatterns: RegExp[] = [
    /(?:сч[её]т\s*(?:-|на\s+оплату)?\s*(?:договор|оферта)?|сч\.|заказ\s*(?:клиента|покупателя)?|коммерческое\s+предложение|кп)\s*(?:№|#|номер)\s*([A-Za-zА-Яа-яЁё0-9][A-Za-zА-Яа-яЁё0-9/_-]{0,30})/gi,
    /(?:invoice)\s*(?:no\.?|#|number)?\s*[:№#]?\s*([A-Za-z0-9][A-Za-z0-9/_-]{0,30})/gi,
  ];

  for (const pattern of headerPatterns) {
    for (const match of text.matchAll(pattern)) {
      const candidate = cleanInvoiceCandidate(match[1] ?? '');
      if (candidate) return candidate;
    }
  }

  if (fileName) {
    const base = fileName.replace(/\.[^.]+$/, '');
    const filePatterns: RegExp[] = [
      /(?:сч[её]т(?:[\s_-]*на[\s_-]*оплату)?|заказ(?:[\s_-]*(?:клиента|покупателя))?|кп)[\s_-]*(?:номер|№|#|no\.?)?[\s_-]*([A-Za-zА-Яа-яЁё0-9/-]*\d+[A-Za-zА-Яа-яЁё0-9/-]*?)(?=$|[\s_.,)\]]|[\s_-]+(?:от|from)(?=$|[\s_.,]))/i,
      /(?:№|номер)[\s_-]*([A-Za-zА-Яа-яЁё0-9/-]*\d+[A-Za-zА-Яа-яЁё0-9/-]*?)(?=$|[\s_.,)\]])/i,
      /(?:^|[\s_(\[-])((?:СЧ|УТ|КП|ЗК|INV|SF)[-_]?\d+[A-Za-zА-Яа-яЁё0-9/-]*)(?=$|[\s_.,)\]])/i,
    ];
    for (const fp of filePatterns) {
      const m = base.match(fp);
      const candidate = cleanInvoiceCandidate(m?.[1] ?? '');
      if (candidate) return candidate;
    }
  }

  return undefined;
}

function parseAmountToken(raw: string): number | undefined {
  const cleaned = raw
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, '')
    .replace(',', '.');
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) return undefined;
  const val = Number.parseFloat(cleaned);
  if (!Number.isFinite(val) || val <= 0) return undefined;
  return roundMoney(val);
}

const AMOUNT_TOKEN = '(\\d{1,3}(?:[\\s\\u00a0]\\d{3})*(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)';

export function extractInvoiceAmount(text: string): number | undefined {
  const normalized = text.replace(/\u00a0/g, ' ');

  const priorityPatterns: RegExp[] = [
    new RegExp(`всего\\s+к\\s+оплате\\s*[:\\-–]?\\s*${AMOUNT_TOKEN}`, 'gi'),
    new RegExp(`итого\\s+к\\s+оплате\\s*[:\\-–]?\\s*${AMOUNT_TOKEN}`, 'gi'),
    new RegExp(`всего\\s+наименований\\s+\\d+[^\\n]*?на\\s+сумму\\s*[:\\-–]?\\s*${AMOUNT_TOKEN}`, 'gi'),
    new RegExp(`к\\s+оплате\\s*[:\\-–]?\\s*${AMOUNT_TOKEN}`, 'gi'),
    new RegExp(`итого\\s+с\\s+ндс\\s*[:\\-–]?\\s*${AMOUNT_TOKEN}`, 'gi'),
    new RegExp(`total\\s*(?:payable|due|amount)?\\s*[:\\-–]?\\s*${AMOUNT_TOKEN}`, 'gi'),
  ];

  for (const pattern of priorityPatterns) {
    const matches = Array.from(normalized.matchAll(pattern));
    for (let i = matches.length - 1; i >= 0; i--) {
      const parsed = parseAmountToken(matches[i][1] ?? '');
      if (parsed !== undefined) return parsed;
    }
  }

  // Запасной вариант: строки с "Итого" без упоминания НДС/без налога
  const lines = normalized.split(/\r?\n/);
  const genericPattern = new RegExp(`итого\\s*[:\\-–]?\\s*${AMOUNT_TOKEN}`, 'i');
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    if (!line) continue;
    if (/(?:в\s+т\.?\s*ч\.?|включая|сумма)\s*ндс|без\s+налога/i.test(line)) continue;
    const match = line.match(genericPattern);
    if (match?.[1]) {
      const parsed = parseAmountToken(match[1]);
      if (parsed !== undefined) return parsed;
    }
  }

  return undefined;
}

export function parseInvoiceText(text: string, fileName?: string): ParsedInvoiceResult {
  const trimmed = text.trim();
  const hasTextLayer = trimmed.length > 0;
  return {
    invoiceNumber: extractInvoiceNumber(trimmed, fileName),
    invoiceAmount: hasTextLayer ? extractInvoiceAmount(trimmed) : undefined,
    hasTextLayer,
  };
}

const PDF_PARSE_TIMEOUT_MS = 8_000;

export async function parseInvoiceFile(file: File): Promise<ParsedInvoiceResult> {
  if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
    let timerId: ReturnType<typeof setTimeout> | undefined;
    try {
      const buffer = await file.arrayBuffer();
      const timeoutPromise = new Promise<never>((_, reject) => {
        timerId = setTimeout(
          () => reject(new Error('Превышено время распознавания PDF')),
          PDF_PARSE_TIMEOUT_MS
        );
      });
      const text = await Promise.race([extractPdfText(buffer), timeoutPromise]);
      return parseInvoiceText(text, file.name);
    } catch {
      return {
        invoiceNumber: extractInvoiceNumber('', file.name),
        invoiceAmount: undefined,
        hasTextLayer: false,
        parseError:
          'Авто-распознавание PDF недоступно в этом браузере — файл прикреплён, заполните номер и сумму вручную.',
      };
    } finally {
      if (timerId !== undefined) clearTimeout(timerId);
    }
  }

  return {
    invoiceNumber: extractInvoiceNumber('', file.name),
    invoiceAmount: undefined,
    hasTextLayer: false,
  };
}
