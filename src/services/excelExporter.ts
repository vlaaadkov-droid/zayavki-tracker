import * as XLSX from 'xlsx';
import type { ProcurementRequest } from '../types/procurement';
import { computeItemsTotal, roundMoney } from '../utils/formatters';

const HEADERS = [
  'Наименование оборудования и материалов',
  'Технические хар-ки',
  'Марка / модель',
  'Завод изготов.',
  'Ед. изм.',
  'Кол-во',
  'Артикул/Примечание',
  'Ссылка/фото',
  'Цена за ед.',
  'Сумма',
  'Приоритет',
];

export function buildRequestWorkbook(request: ProcurementRequest): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const rows: (string | number)[][] = [HEADERS];
  const merges: XLSX.Range[] = [];
  const linkRowMeta: { rowIndex: number; url: string }[] = [];
  const articleRowMeta: { rowIndex: number; value: string }[] = [];

  let lastSection = '';

  for (const item of request.items) {
    const section = item.section.trim();
    if (section && section !== lastSection) {
      const sectionRowIdx = rows.length;
      rows.push([section]);
      merges.push({
        s: { r: sectionRowIdx, c: 0 },
        e: { r: sectionRowIdx, c: HEADERS.length - 1 },
      });
      lastSection = section;
    }

    const rowIdx = rows.length;
    const qty = Number.isFinite(item.quantity) ? item.quantity : 1;
    const price = roundMoney(item.price || 0);
    const sum = item.sum > 0 ? roundMoney(item.sum) : roundMoney(qty * price);

    rows.push([
      item.name,
      item.specs,
      item.model,
      item.manufacturer,
      item.unit || 'шт',
      qty,
      item.article,
      item.link ? 'ссылка' : '',
      price,
      sum,
      item.priority || 'Обычный',
    ]);

    if (item.link) {
      linkRowMeta.push({ rowIndex: rowIdx, url: item.link });
    }
    if (item.article) {
      articleRowMeta.push({ rowIndex: rowIdx, value: item.article });
    }
  }

  const totalSum =
    request.totalAmount > 0 ? roundMoney(request.totalAmount) : computeItemsTotal(request.items);
  rows.push(['ИТОГО', '', '', '', '', '', '', '', '', totalSum, '']);

  const ws = XLSX.utils.aoa_to_sheet(rows);
  if (merges.length > 0) {
    ws['!merges'] = merges;
  }

  // Явно сохраняем длинные артикулы как строки
  for (const meta of articleRowMeta) {
    const addr = XLSX.utils.encode_cell({ r: meta.rowIndex, c: 6 });
    ws[addr] = { t: 's', v: meta.value };
  }

  // Зашиваем реальные кликабельные гиперссылки в cell.l.Target
  for (const meta of linkRowMeta) {
    const addr = XLSX.utils.encode_cell({ r: meta.rowIndex, c: 7 });
    const cell = ws[addr] ?? { t: 's', v: 'ссылка' };
    cell.l = { Target: meta.url };
    ws[addr] = cell;
  }

  ws['!cols'] = [
    { wch: 36 },
    { wch: 28 },
    { wch: 18 },
    { wch: 18 },
    { wch: 9 },
    { wch: 9 },
    { wch: 18 },
    { wch: 12 },
    { wch: 12 },
    { wch: 13 },
    { wch: 12 },
  ];

  XLSX.utils.book_append_sheet(wb, ws, 'Заказ материалов');
  return wb;
}

export function buildRequestExcelFilename(request: ProcurementRequest): string {
  const safeBase =
    request.title
      .trim()
      .replace(/[\\/:*?"<>|]/g, '')
      .replace(/\s+/g, '_') || request.id;
  return `${safeBase}.xlsx`;
}

export function exportRequestToExcel(request: ProcurementRequest): string {
  const wb = buildRequestWorkbook(request);
  const fileName = buildRequestExcelFilename(request);
  XLSX.writeFile(wb, fileName);
  return fileName;
}

export function buildRequestExcelBase64(request: ProcurementRequest): {
  filename: string;
  contentBase64: string;
  contentType: string;
} {
  const wb = buildRequestWorkbook(request);
  const contentBase64 = XLSX.write(wb, {
    type: 'base64',
    bookType: 'xlsx',
  }) as string;
  return {
    filename: buildRequestExcelFilename(request),
    contentBase64,
    contentType:
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  };
}
