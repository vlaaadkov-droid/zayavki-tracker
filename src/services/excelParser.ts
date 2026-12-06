import * as XLSX from 'xlsx';
import type { RequestItem } from '../types/procurement';
import { computeItemsTotal, createUuid, roundMoney } from '../utils/formatters';

export type ExcelColumnKey =
  | 'name'
  | 'specs'
  | 'model'
  | 'manufacturer'
  | 'unit'
  | 'quantity'
  | 'article'
  | 'link'
  | 'price'
  | 'sum'
  | 'priority';

export interface SheetSummary {
  name: string;
  headerRowIndex: number;
  matchedColumns: number;
  estimatedRows: number;
}

export interface InspectedWorkbook {
  workbook: XLSX.WorkBook;
  fileName: string;
  defaultTitle: string;
  sheets: SheetSummary[];
}

export interface ParsedExcelResult {
  title: string;
  sheetName: string;
  items: RequestItem[];
  totalAmount: number;
}

const COLUMN_ALIASES: Record<ExcelColumnKey, string[]> = {
  name: ['наименование оборудования и материалов', 'наименование оборудования', 'наименование'],
  specs: ['технические хар-ки', 'технические характеристики', 'характеристики', 'тех хар-ки'],
  model: ['марка / модель', 'марка/модель', 'модель', 'марка'],
  manufacturer: ['завод изготов.', 'завод изготовитель', 'производитель', 'изготовитель'],
  unit: ['ед. изм.', 'ед изм', 'единица измерения', 'ед.'],
  quantity: ['кол-во', 'количество', 'кол во'],
  article: ['артикул/примечание', 'артикул / примечание', 'артикул', 'примечание'],
  link: ['ссылка/фото', 'ссылка / фото', 'ссылка', 'url'],
  price: ['цена за ед.', 'цена за ед', 'цена за единицу', 'цена'],
  sum: ['сумма', 'стоимость', 'итого'],
  priority: ['приоритет', 'срочность'],
};

function normalizeHeader(value: unknown): string {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildTitleFromFileName(fileName: string): string {
  return fileName
    .replace(/\.xlsx?$/i, '')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchColumnKey(headerText: string): ExcelColumnKey | null {
  const norm = normalizeHeader(headerText);
  if (!norm) return null;

  for (const [key, aliases] of Object.entries(COLUMN_ALIASES) as [ExcelColumnKey, string[]][]) {
    if (aliases.some((alias) => norm === alias)) {
      return key;
    }
  }
  for (const [key, aliases] of Object.entries(COLUMN_ALIASES) as [ExcelColumnKey, string[]][]) {
    if (aliases.some((alias) => norm.includes(alias))) {
      return key;
    }
  }
  return null;
}

function getCell(sheet: XLSX.WorkSheet, r: number, c: number): XLSX.CellObject | undefined {
  const addr = XLSX.utils.encode_cell({ r, c });
  return sheet[addr] as XLSX.CellObject | undefined;
}

function getCellText(cell: XLSX.CellObject | undefined): string {
  if (!cell) return '';
  if (typeof cell.w === 'string' && cell.w.trim() !== '') {
    return cell.w.trim();
  }
  if (cell.v === undefined || cell.v === null) return '';
  return String(cell.v).trim();
}

/**
 * Сохраняет длинные числовые артикулы строго как строку без научной нотации.
 */
function getCellArticleString(cell: XLSX.CellObject | undefined): string {
  if (!cell) return '';
  if (typeof cell.v === 'string') return cell.v.trim();
  if (typeof cell.w === 'string' && cell.w.trim() && !/[eE][+-]?\d+/.test(cell.w)) {
    return cell.w.trim();
  }
  if (typeof cell.v === 'number') {
    if (Number.isFinite(cell.v)) {
      return cell.v.toLocaleString('fullwide', { useGrouping: false });
    }
    return String(cell.v);
  }
  return getCellText(cell);
}

/**
 * Критически важная функция: извлекает реальный URL из cell.l.Target,
 * формулы =HYPERLINK(...) или текста ячейки, отбрасывая слово «ссылка».
 */
export function extractCellLink(cell: XLSX.CellObject | undefined): string {
  if (!cell) return '';

  const target = cell.l?.Target;
  if (typeof target === 'string' && target.trim()) {
    return normalizeUrl(target.trim());
  }

  if (typeof cell.f === 'string') {
    const match = cell.f.match(/HYPERLINK\s*\(\s*"([^"]+)"/i);
    if (match?.[1]) {
      return normalizeUrl(match[1].trim());
    }
  }

  const raw = typeof cell.v === 'string' ? cell.v.trim() : getCellText(cell);
  if (/^(https?:\/\/|www\.)/i.test(raw)) {
    return normalizeUrl(raw);
  }

  return '';
}

function normalizeUrl(url: string): string {
  const decoded = url.replace(/&amp;/g, '&').trim();
  if (/^www\./i.test(decoded)) {
    return `https://${decoded}`;
  }
  return decoded;
}

export function parseExcelNumberString(raw: string): number | null {
  const cleaned = raw
    .replace(/\u00a0/g, ' ')
    .replace(/(?:руб\.?|р\.?|₽)/gi, '')
    .replace(/\s+/g, '')
    .trim();
  if (!cleaned) return null;

  let normalized = cleaned;
  const hasComma = normalized.includes(',');
  const hasDot = normalized.includes('.');

  if (hasComma && hasDot) {
    // 1,250.00 -> 1250.00 | 12.500,00 -> 12500.00
    if (normalized.lastIndexOf('.') > normalized.lastIndexOf(',')) {
      normalized = normalized.replace(/,/g, '');
    } else {
      normalized = normalized.replace(/\./g, '').replace(',', '.');
    }
  } else if (hasComma) {
    if (/^-?\d{1,3}(?:,\d{3})+$/.test(normalized)) {
      normalized = normalized.replace(/,/g, '');
    } else {
      normalized = normalized.replace(',', '.');
    }
  } else if (hasDot) {
    if (/^-?\d{1,3}(?:\.\d{3})+$/.test(normalized)) {
      normalized = normalized.replace(/\./g, '');
    }
  }

  if (!/^-?\d+(?:\.\d+)?$/.test(normalized)) {
    return null;
  }
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseRussianNumber(cell: XLSX.CellObject | undefined): number | null {
  if (!cell) return null;
  if (typeof cell.v === 'number' && Number.isFinite(cell.v)) {
    return cell.v;
  }
  return parseExcelNumberString(getCellText(cell));
}

function detectHeaderRow(
  sheet: XLSX.WorkSheet,
  range: XLSX.Range
): { headerRowIndex: number; colMap: Partial<Record<ExcelColumnKey, number>> } {
  const maxScanRow = Math.min(range.e.r, range.s.r + 20);
  let bestRow = range.s.r;
  let bestMap: Partial<Record<ExcelColumnKey, number>> = {};
  let bestScore = -1;

  for (let r = range.s.r; r <= maxScanRow; r++) {
    const map: Partial<Record<ExcelColumnKey, number>> = {};
    for (let c = range.s.c; c <= range.e.c; c++) {
      const text = getCellText(getCell(sheet, r, c));
      const key = matchColumnKey(text);
      if (key && map[key] === undefined) {
        map[key] = c;
      }
    }
    const score = Object.keys(map).length + (map.name !== undefined ? 2 : 0);
    if (score > bestScore) {
      bestScore = score;
      bestRow = r;
      bestMap = map;
    }
  }

  return { headerRowIndex: bestRow, colMap: bestMap };
}

function getMergeSpanAt(
  merges: XLSX.Range[] | undefined,
  r: number,
  c: number
): XLSX.Range | undefined {
  if (!merges) return undefined;
  return merges.find((m) => r >= m.s.r && r <= m.e.r && c >= m.s.c && c <= m.e.c);
}

function isTotalRow(firstCellText: string, nameText: string): boolean {
  const check = (txt: string) => /^(итого|всего)(?=$|[\s:.,;!?-])/i.test(txt.trim());
  return check(firstCellText) || check(nameText);
}

export function inspectExcelWorkbook(
  buffer: ArrayBuffer,
  fileName: string
): InspectedWorkbook {
  const workbook = XLSX.read(buffer, {
    type: 'array',
    cellFormula: true,
    cellHTML: false,
  });

  const sheets: SheetSummary[] = workbook.SheetNames.map((name) => {
    const sheet = workbook.Sheets[name];
    const ref = sheet?.['!ref'];
    if (!sheet || !ref) {
      return { name, headerRowIndex: 0, matchedColumns: 0, estimatedRows: 0 };
    }
    const range = XLSX.utils.decode_range(ref);
    const { headerRowIndex, colMap } = detectHeaderRow(sheet, range);
    const matchedColumns = Object.keys(colMap).length;

    let estimatedRows = 0;
    const nameCol = colMap.name ?? range.s.c;
    for (let r = headerRowIndex + 1; r <= range.e.r; r++) {
      const firstText = getCellText(getCell(sheet, r, range.s.c));
      const nameText = getCellText(getCell(sheet, r, nameCol));
      if (!nameText || isTotalRow(firstText, nameText)) continue;
      estimatedRows += 1;
    }

    return { name, headerRowIndex, matchedColumns, estimatedRows };
  });

  return {
    workbook,
    fileName,
    defaultTitle: buildTitleFromFileName(fileName),
    sheets,
  };
}

export function parseExcelSheet(
  workbook: XLSX.WorkBook,
  sheetName: string,
  fileName: string
): ParsedExcelResult {
  const sheet = workbook.Sheets[sheetName];
  if (!sheet || !sheet['!ref']) {
    throw new Error(`Лист «${sheetName}» пуст или не найден`);
  }

  const range = XLSX.utils.decode_range(sheet['!ref']);
  const { headerRowIndex, colMap } = detectHeaderRow(sheet, range);

  if (colMap.name === undefined) {
    throw new Error(
      `На листе «${sheetName}» не найдена колонка «Наименование оборудования и материалов»`
    );
  }

  const merges = sheet['!merges'];
  const items: RequestItem[] = [];
  let currentSection = '';
  let fallbackTotalFromSummaryRow = 0;

  interface ExtractedRowData {
    rowIndex: number;
    firstColText: string;
    nameText: string;
    specs: string;
    model: string;
    manufacturer: string;
    unitRaw: string;
    qtyVal: number | null;
    article: string;
    link: string;
    priceVal: number | null;
    sumVal: number | null;
    priorityRaw: string;
    isHorizontalMerge: boolean;
    hasItemFields: boolean;
  }

  const parsedRows: ExtractedRowData[] = [];

  for (let r = headerRowIndex + 1; r <= range.e.r; r++) {
    const firstColText = getCellText(getCell(sheet, r, range.s.c));
    const nameCell = getCell(sheet, r, colMap.name);
    let nameText = getCellText(nameCell);

    // Если ячейка наименования объединена и значение лежит в левом верхнем углу merge-области:
    if (!nameText) {
      const merge = getMergeSpanAt(merges, r, colMap.name);
      if (merge && merge.s.r === r) {
        nameText = getCellText(getCell(sheet, merge.s.r, merge.s.c));
      }
    }

    // Проверка на пустую строку
    let hasAnyRowContent = Boolean(nameText || firstColText);
    if (!hasAnyRowContent) {
      for (let c = range.s.c; c <= range.e.c; c++) {
        if (getCellText(getCell(sheet, r, c))) {
          hasAnyRowContent = true;
          break;
        }
      }
    }
    if (!hasAnyRowContent) continue;

    // Пропуск строки ИТОГО (но запоминаем итоговую сумму на случай пустых сумм в позициях;
    // в фирменном шаблоне сумма ИТОГО находится в колонке K / последнем столбце)
    if (isTotalRow(firstColText, nameText)) {
      let totalVal: number | null = null;
      if (colMap.sum !== undefined) {
        totalVal = parseRussianNumber(getCell(sheet, r, colMap.sum));
      }
      if ((totalVal === null || totalVal <= 0) && colMap.priority !== undefined) {
        totalVal = parseRussianNumber(getCell(sheet, r, colMap.priority));
      }
      if (totalVal === null || totalVal <= 0) {
        for (let c = range.e.c; c >= range.s.c; c--) {
          const candidate = parseRussianNumber(getCell(sheet, r, c));
          if (candidate !== null && candidate > 0) {
            totalVal = candidate;
            break;
          }
        }
      }
      if (totalVal !== null && totalVal > 0) {
        fallbackTotalFromSummaryRow = roundMoney(totalVal);
      }
      continue;
    }

    const specs = colMap.specs !== undefined ? getCellText(getCell(sheet, r, colMap.specs)) : '';
    const model = colMap.model !== undefined ? getCellText(getCell(sheet, r, colMap.model)) : '';
    const manufacturer =
      colMap.manufacturer !== undefined ? getCellText(getCell(sheet, r, colMap.manufacturer)) : '';
    const unitRaw = colMap.unit !== undefined ? getCellText(getCell(sheet, r, colMap.unit)) : '';
    const qtyVal = colMap.quantity !== undefined ? parseRussianNumber(getCell(sheet, r, colMap.quantity)) : null;
    const article =
      colMap.article !== undefined ? getCellArticleString(getCell(sheet, r, colMap.article)) : '';
    const link = colMap.link !== undefined ? extractCellLink(getCell(sheet, r, colMap.link)) : '';
    const priceVal = colMap.price !== undefined ? parseRussianNumber(getCell(sheet, r, colMap.price)) : null;
    const sumVal = colMap.sum !== undefined ? parseRussianNumber(getCell(sheet, r, colMap.sum)) : null;
    const priorityRaw =
      colMap.priority !== undefined ? getCellText(getCell(sheet, r, colMap.priority)) : '';

    const rowMerge = getMergeSpanAt(merges, r, range.s.c) || getMergeSpanAt(merges, r, colMap.name);
    const isHorizontalMerge = Boolean(rowMerge && rowMerge.e.c - rowMerge.s.c >= 2);
    const hasItemFields =
      qtyVal !== null ||
      priceVal !== null ||
      sumVal !== null ||
      Boolean(specs || model || manufacturer || unitRaw || article || link);

    parsedRows.push({
      rowIndex: r,
      firstColText,
      nameText,
      specs,
      model,
      manufacturer,
      unitRaw,
      qtyVal,
      article,
      link,
      priceVal,
      sumVal,
      priorityRaw,
      isHorizontalMerge,
      hasItemFields,
    });
  }

  for (let i = 0; i < parsedRows.length; i += 1) {
    const row = parsedRows[i];
    const nameOrFirst = row.nameText || row.firstColText;
    const isNumberedItemRow =
      colMap.name > range.s.c && /^\d+\.?$/.test(row.firstColText.trim());
    const hasItemFieldsBelow = parsedRows.slice(i + 1).some((next) => next.hasItemFields);

    // Определение строки-раздела: объединённая шапка либо ненумерованная подпись перед строками с полями
    if (
      (row.isHorizontalMerge && !row.hasItemFields) ||
      (nameOrFirst && !row.hasItemFields && !isNumberedItemRow && hasItemFieldsBelow)
    ) {
      currentSection = nameOrFirst;
      continue;
    }

    if (!row.nameText) continue;

    const quantity = row.qtyVal !== null && row.qtyVal >= 0 ? row.qtyVal : 1;
    const price = row.priceVal !== null && row.priceVal >= 0 ? roundMoney(row.priceVal) : 0;
    const sum =
      row.sumVal !== null && row.sumVal >= 0
        ? roundMoney(row.sumVal)
        : roundMoney(quantity * price);

    items.push({
      id: createUuid(),
      section: currentSection,
      name: row.nameText,
      specs: row.specs,
      model: row.model,
      manufacturer: row.manufacturer,
      unit: row.unitRaw || 'шт',
      quantity,
      article: row.article,
      link: row.link,
      price,
      sum,
      priority: row.priorityRaw || 'Обычный',
      received: false,
    });
  }

  if (items.length === 0) {
    throw new Error(`На листе «${sheetName}» не удалось распознать ни одной товарной позиции`);
  }

  const computedTotal = computeItemsTotal(items);
  const totalAmount = computedTotal > 0 ? computedTotal : fallbackTotalFromSummaryRow;

  return {
    title: buildTitleFromFileName(fileName) || sheetName,
    sheetName,
    items,
    totalAmount,
  };
}
