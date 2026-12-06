import * as XLSX from 'xlsx';
import type { ProcurementRequest, RequestItem } from '../types/procurement';
import { computeItemsTotal, roundMoney } from '../utils/formatters';
import { buildZipArchive, bytesToBase64, utf8Bytes } from './xlsxZipBuilder';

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
] as const;

const COL_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K'] as const;

const COL_WIDTHS = [
  37.14,
  27,
  30,
  21,
  14.57,
  9,
  26.86,
  25.71,
  12,
  14,
  14,
] as const;

const XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const STYLE = {
  DEFAULT: 0,
  HEADER: 1,
  TEXT_LEFT: 2,
  TEXT_CENTER: 3,
  HYPERLINK: 4,
  MONEY: 5,
  PRIORITY_HIGH: 6,
  PRIORITY_MEDIUM: 7,
  PRIORITY_LOW: 8,
  SECTION: 9,
  TOTAL_LABEL: 10,
  TOTAL_FILL: 11,
  TOTAL_VALUE: 12,
} as const;

const XML_INVALID_CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

function escapeXml(value: string): string {
  return value
    .replace(XML_INVALID_CONTROL_CHARS_RE, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function normalizeHyperlinkUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^www\./i.test(trimmed)) return `https://${trimmed}`;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return '';
}

function resolvePriorityStyleAndLabel(rawPriority?: string): {
  label: string;
  styleIndex: number;
} {
  const clean = (rawPriority ?? '').trim();
  const lower = clean.toLowerCase();
  if (lower === 'высокий') {
    return { label: 'Высокий', styleIndex: STYLE.PRIORITY_HIGH };
  }
  if (lower === 'низкий') {
    return { label: 'Низкий', styleIndex: STYLE.PRIORITY_LOW };
  }
  if (lower === 'средний') {
    return { label: 'Средний', styleIndex: STYLE.PRIORITY_MEDIUM };
  }
  if (lower === 'обычный' || !clean) {
    return { label: clean || 'Средний', styleIndex: STYLE.PRIORITY_MEDIUM };
  }
  return { label: clean, styleIndex: STYLE.PRIORITY_MEDIUM };
}

function buildStylesXml(): string {
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<numFmts count="2">' +
    '<numFmt numFmtId="164" formatCode="#,##0.00\\ &quot;₽&quot;"/>' +
    '<numFmt numFmtId="165" formatCode="_-* #,##0.00\\ [$₽-419]_-;\\-* #,##0.00\\ [$₽-419]_-;_-* &quot;-&quot;??\\ [$₽-419]_-;_-@_-"/>' +
    '</numFmts>' +
    '<fonts count="10">' +
    '<font><sz val="11"/><color theme="1"/><name val="Calibri"/><charset val="204"/></font>' +
    '<font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Arial"/><charset val="204"/></font>' +
    '<font><u/><sz val="11"/><color rgb="FF0563C1"/><name val="Calibri"/><charset val="204"/></font>' +
    '<font><b/><sz val="10"/><color theme="1"/><name val="Arial"/><charset val="204"/></font>' +
    '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Arial"/><charset val="204"/></font>' +
    '<font><b/><sz val="11"/><color rgb="FFFFD700"/><name val="Arial"/><charset val="204"/></font>' +
    '<font><b/><sz val="10"/><color rgb="FF1F3864"/><name val="Arial"/><charset val="204"/></font>' +
    '<font><b/><sz val="10"/><color rgb="FFC00000"/><name val="Arial"/><charset val="204"/></font>' +
    '<font><b/><sz val="10"/><color rgb="FF974806"/><name val="Arial"/><charset val="204"/></font>' +
    '<font><b/><sz val="10"/><color rgb="FF00863D"/><name val="Arial"/><charset val="204"/></font>' +
    '</fonts>' +
    '<fills count="7">' +
    '<fill><patternFill patternType="none"/></fill>' +
    '<fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FF1F3864"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFD9E1F2"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFFFE0E0"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFFFF3CD"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFE8F5E9"/></patternFill></fill>' +
    '</fills>' +
    '<borders count="2">' +
    '<border><left/><right/><top/><bottom/><diagonal/></border>' +
    '<border>' +
    '<left style="thin"><color rgb="FFA5A5A5"/></left>' +
    '<right style="thin"><color rgb="FFA5A5A5"/></right>' +
    '<top style="thin"><color rgb="FFA5A5A5"/></top>' +
    '<bottom style="thin"><color rgb="FFA5A5A5"/></bottom>' +
    '<diagonal/>' +
    '</border>' +
    '</borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="13">' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>' +
    '<xf numFmtId="0" fontId="2" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>' +
    '<xf numFmtId="165" fontId="3" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>' +
    '<xf numFmtId="0" fontId="7" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>' +
    '<xf numFmtId="0" fontId="8" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>' +
    '<xf numFmtId="0" fontId="9" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>' +
    '<xf numFmtId="0" fontId="6" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>' +
    '<xf numFmtId="0" fontId="4" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>' +
    '<xf numFmtId="0" fontId="0" fillId="2" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>' +
    '<xf numFmtId="164" fontId="5" fillId="2" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' +
    '</cellXfs>' +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
    '<dxfs count="3">' +
    '<dxf><font><color rgb="FF00863D"/></font><fill><patternFill patternType="solid"><bgColor rgb="FFE8F5E9"/></patternFill></fill></dxf>' +
    '<dxf><font><color rgb="FF974806"/></font><fill><patternFill patternType="solid"><bgColor rgb="FFFFF3CD"/></patternFill></fill></dxf>' +
    '<dxf><font><color rgb="FFC00000"/></font><fill><patternFill patternType="solid"><bgColor rgb="FFFFE0E0"/></patternFill></fill></dxf>' +
    '</dxfs>' +
    '<tableStyles count="0" defaultTableStyle="TableStyleMedium9" defaultPivotStyle="PivotStyleLight16"/>' +
    '</styleSheet>'
  );
}

function buildThemeXml(): string {
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Office Theme">' +
    '<a:themeElements>' +
    '<a:clrScheme name="Office">' +
    '<a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1>' +
    '<a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>' +
    '<a:dk2><a:srgbClr val="1F497D"/></a:dk2>' +
    '<a:lt2><a:srgbClr val="EEECE1"/></a:lt2>' +
    '<a:accent1><a:srgbClr val="4F81BD"/></a:accent1>' +
    '<a:accent2><a:srgbClr val="C0504D"/></a:accent2>' +
    '<a:accent3><a:srgbClr val="9BBB59"/></a:accent3>' +
    '<a:accent4><a:srgbClr val="8064A2"/></a:accent4>' +
    '<a:accent5><a:srgbClr val="4BACC6"/></a:accent5>' +
    '<a:accent6><a:srgbClr val="F79646"/></a:accent6>' +
    '<a:hlink><a:srgbClr val="0563C1"/></a:hlink>' +
    '<a:folHlink><a:srgbClr val="954F72"/></a:folHlink>' +
    '</a:clrScheme>' +
    '<a:fontScheme name="Office">' +
    '<a:majorFont><a:latin typeface="Cambria"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont>' +
    '<a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont>' +
    '</a:fontScheme>' +
    '<a:fmtScheme name="Office">' +
    '<a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>' +
    '<a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="25400"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="38100"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>' +
    '<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>' +
    '<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst>' +
    '</a:fmtScheme>' +
    '</a:themeElements>' +
    '</a:theme>'
  );
}

interface BuildSheetOptions {
  items: RequestItem[];
  totalAmount?: number;
  preserveBlankQuantities?: boolean;
}

function buildStyledXlsxBytesFromItems(opts: BuildSheetOptions): Uint8Array {
  const sharedStrings: string[] = [];
  const sharedMap = new Map<string, number>();

  const intern = (value: string): number => {
    const existing = sharedMap.get(value);
    if (existing !== undefined) return existing;
    const idx = sharedStrings.length;
    sharedStrings.push(value);
    sharedMap.set(value, idx);
    return idx;
  };

  const merges: string[] = [];
  const hyperlinks: Array<{ cellRef: string; url: string; rId: string }> = [];
  const rowXmlParts: string[] = [];

  const textCell = (ref: string, style: number, text: string): string => {
    if (!text) return `<c r="${ref}" s="${style}"/>`;
    const idx = intern(text);
    return `<c r="${ref}" s="${style}" t="s"><v>${idx}</v></c>`;
  };

  const numCell = (ref: string, style: number, val: number): string =>
    `<c r="${ref}" s="${style}"><v>${val}</v></c>`;

  const formulaNumCell = (ref: string, style: number, formula: string, val: number): string =>
    `<c r="${ref}" s="${style}"><f>${formula}</f><v>${val}</v></c>`;

  // Строка 1: фирменная тёмно-синяя шапка #1F3864
  const headerCells = HEADERS.map((title, colIdx) =>
    textCell(`${COL_LETTERS[colIdx]}1`, STYLE.HEADER, title)
  ).join('');
  rowXmlParts.push(`<row r="1" spans="1:11" ht="40" customHeight="1">${headerCells}</row>`);

  let currentRow = 2;
  let lastSection = '';
  const itemRowNumbers: number[] = [];

  for (const item of opts.items) {
    const section = item.section.trim();
    if (section && section !== lastSection) {
      const r = currentRow++;
      merges.push(`A${r}:K${r}`);
      const secCells = COL_LETTERS.map((col, colIdx) =>
        colIdx === 0
          ? textCell(`${col}${r}`, STYLE.SECTION, section)
          : `<c r="${col}${r}" s="${STYLE.SECTION}"/>`
      ).join('');
      rowXmlParts.push(`<row r="${r}" spans="1:11" ht="24" customHeight="1">${secCells}</row>`);
      lastSection = section;
    }

    const r = currentRow++;
    itemRowNumbers.push(r);

    const qty = Number.isFinite(item.quantity) ? item.quantity : 1;
    const price = roundMoney(item.price || 0);
    const computedSum = roundMoney(qty * price);
    const explicitSum = roundMoney(item.sum || 0);
    const rowSum = explicitSum > 0 ? explicitSum : computedSum;
    const useFormula = price > 0 || rowSum === computedSum;

    const cleanUrl = normalizeHyperlinkUrl(item.link || '');
    let linkCellXml = `<c r="H${r}" s="${STYLE.HYPERLINK}"/>`;
    if (cleanUrl) {
      const rId = `rId${hyperlinks.length + 1}`;
      hyperlinks.push({ cellRef: `H${r}`, url: cleanUrl, rId });
      linkCellXml = textCell(`H${r}`, STYLE.HYPERLINK, 'ссылка');
    }

    const priorityMeta = resolvePriorityStyleAndLabel(item.priority);

    const cells: string[] = [
      textCell(`A${r}`, STYLE.TEXT_LEFT, item.name),
      textCell(`B${r}`, STYLE.TEXT_LEFT, item.specs),
      textCell(`C${r}`, STYLE.TEXT_LEFT, item.model),
      textCell(`D${r}`, STYLE.TEXT_LEFT, item.manufacturer),
      textCell(`E${r}`, STYLE.TEXT_CENTER, item.unit || 'шт'),
      opts.preserveBlankQuantities && !item.name
        ? `<c r="F${r}" s="${STYLE.TEXT_CENTER}"/>`
        : numCell(`F${r}`, STYLE.TEXT_CENTER, qty),
      textCell(`G${r}`, STYLE.TEXT_CENTER, item.article),
      linkCellXml,
      numCell(`I${r}`, STYLE.MONEY, price),
      useFormula
        ? formulaNumCell(`J${r}`, STYLE.MONEY, `I${r}*F${r}`, rowSum)
        : numCell(`J${r}`, STYLE.MONEY, rowSum),
      textCell(`K${r}`, priorityMeta.styleIndex, priorityMeta.label),
    ];

    rowXmlParts.push(`<row r="${r}" spans="1:11" ht="30" customHeight="1">${cells.join('')}</row>`);
  }

  // Строка ИТОГО в корпоративном стиле: тёмно-синяя полоса и золотой итог в колонке K
  const totalRow = currentRow;
  const computedItemsSum = computeItemsTotal(opts.items);
  const totalSum =
    computedItemsSum > 0
      ? computedItemsSum
      : roundMoney(opts.totalAmount ?? 0);

  const firstDataRow = itemRowNumbers[0] ?? 2;
  const lastDataRow = itemRowNumbers[itemRowNumbers.length - 1] ?? 1;
  const totalFormula =
    itemRowNumbers.length > 0 && lastDataRow >= firstDataRow
      ? `SUM(J${firstDataRow}:J${lastDataRow})`
      : '';

  const totalCells = [
    textCell(`A${totalRow}`, STYLE.TOTAL_LABEL, 'ИТОГО'),
    ...COL_LETTERS.slice(1, 10).map(
      (col) => `<c r="${col}${totalRow}" s="${STYLE.TOTAL_FILL}"/>`
    ),
    totalFormula
      ? formulaNumCell(`K${totalRow}`, STYLE.TOTAL_VALUE, totalFormula, totalSum)
      : numCell(`K${totalRow}`, STYLE.TOTAL_VALUE, totalSum),
  ].join('');
  rowXmlParts.push(`<row r="${totalRow}" spans="1:11" ht="30" customHeight="1">${totalCells}</row>`);

  const colsXml = COL_WIDTHS.map(
    (w, idx) =>
      `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`
  ).join('');

  const mergesXml =
    merges.length > 0
      ? `<mergeCells count="${merges.length}">${merges
          .map((ref) => `<mergeCell ref="${ref}"/>`)
          .join('')}</mergeCells>`
      : '';

  const cfTargetRange =
    itemRowNumbers.length > 0 ? `K2:K${lastDataRow}` : 'K2:K10';
  const conditionalFormattingXml =
    `<conditionalFormatting sqref="${cfTargetRange}">` +
    '<cfRule type="expression" dxfId="0" priority="1"><formula>$K2=&quot;Низкий&quot;</formula></cfRule>' +
    '<cfRule type="expression" dxfId="1" priority="2"><formula>$K2=&quot;Средний&quot;</formula></cfRule>' +
    '<cfRule type="expression" dxfId="2" priority="3"><formula>$K2=&quot;Высокий&quot;</formula></cfRule>' +
    '</conditionalFormatting>';

  const validationTargetRange =
    itemRowNumbers.length > 0
      ? `K2:K${Math.max(lastDataRow + 15, 25)}`
      : 'K2:K25';
  const dataValidationsXml =
    `<dataValidations count="1">` +
    `<dataValidation type="list" allowBlank="1" sqref="${validationTargetRange}">` +
    '<formula1>&quot;Высокий,Средний,Низкий&quot;</formula1>' +
    '</dataValidation>' +
    '</dataValidations>';

  const hyperlinksXml =
    hyperlinks.length > 0
      ? `<hyperlinks>${hyperlinks
          .map((h) => `<hyperlink ref="${h.cellRef}" r:id="${h.rId}"/>`)
          .join('')}</hyperlinks>`
      : '';

  const sheetXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    `<dimension ref="A1:K${totalRow}"/>` +
    '<sheetViews>' +
    '<sheetView tabSelected="1" zoomScale="85" zoomScaleNormal="85" workbookViewId="0">' +
    '<pane xSplit="1" ySplit="1" topLeftCell="B2" activePane="bottomRight" state="frozen"/>' +
    '<selection pane="topRight" activeCell="B1" sqref="B1"/>' +
    '<selection pane="bottomLeft" activeCell="A2" sqref="A2"/>' +
    '<selection pane="bottomRight" activeCell="B2" sqref="B2"/>' +
    '</sheetView>' +
    '</sheetViews>' +
    '<sheetFormatPr defaultColWidth="14.43" defaultRowHeight="15" customHeight="1"/>' +
    `<cols>${colsXml}</cols>` +
    `<sheetData>${rowXmlParts.join('')}</sheetData>` +
    `<autoFilter ref="A1:K${Math.max(1, totalRow - 1)}"/>` +
    mergesXml +
    conditionalFormattingXml +
    dataValidationsXml +
    hyperlinksXml +
    '<pageMargins left="0.75" right="0.75" top="1" bottom="1" header="0.3" footer="0.3"/>' +
    '<pageSetup paperSize="9" orientation="portrait"/>' +
    '</worksheet>';

  const sharedStringsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${sharedStrings.length}" uniqueCount="${sharedStrings.length}">` +
    sharedStrings.map((s) => `<si><t xml:space="preserve">${escapeXml(s)}</t></si>`).join('') +
    '</sst>';

  const sheetRelsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    hyperlinks
      .map(
        (h) =>
          `<Relationship Id="${h.rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${escapeXml(h.url)}" TargetMode="External"/>`
      )
      .join('') +
    '</Relationships>';

  const workbookXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<sheets><sheet name="Заказ материалов" sheetId="1" r:id="rId1"/></sheets>' +
    '<calcPr calcId="191029" fullCalcOnLoad="1"/>' +
    '</workbook>';

  const workbookRelsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
    '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>' +
    '<Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>' +
    '</Relationships>';

  const rootRelsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    '</Relationships>';

  const contentTypesXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>' +
    '<Override PartName="/xl/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>' +
    '</Types>';

  const entries = [
    { name: '[Content_Types].xml', data: utf8Bytes(contentTypesXml) },
    { name: '_rels/.rels', data: utf8Bytes(rootRelsXml) },
    { name: 'xl/workbook.xml', data: utf8Bytes(workbookXml) },
    { name: 'xl/_rels/workbook.xml.rels', data: utf8Bytes(workbookRelsXml) },
    { name: 'xl/styles.xml', data: utf8Bytes(buildStylesXml()) },
    { name: 'xl/theme/theme1.xml', data: utf8Bytes(buildThemeXml()) },
    { name: 'xl/sharedStrings.xml', data: utf8Bytes(sharedStringsXml) },
    { name: 'xl/worksheets/sheet1.xml', data: utf8Bytes(sheetXml) },
    ...(hyperlinks.length > 0
      ? [{ name: 'xl/worksheets/_rels/sheet1.xml.rels', data: utf8Bytes(sheetRelsXml) }]
      : []),
  ];

  return buildZipArchive(entries);
}

export function buildStyledRequestXlsxBytes(request: ProcurementRequest): Uint8Array {
  return buildStyledXlsxBytesFromItems({
    items: request.items,
    totalAmount: request.totalAmount,
  });
}

export function buildBlankTemplateXlsxBytes(): Uint8Array {
  const sampleRows: RequestItem[] = [
    {
      id: 'tpl-1',
      section: '',
      name: '',
      specs: '',
      model: '',
      manufacturer: '',
      unit: 'шт',
      quantity: 0,
      article: '',
      link: '',
      price: 0,
      sum: 0,
      priority: 'Высокий',
      received: false,
    },
    {
      id: 'tpl-2',
      section: '',
      name: '',
      specs: '',
      model: '',
      manufacturer: '',
      unit: 'м',
      quantity: 0,
      article: '',
      link: '',
      price: 0,
      sum: 0,
      priority: 'Высокий',
      received: false,
    },
  ];
  return buildStyledXlsxBytesFromItems({
    items: sampleRows,
    totalAmount: 0,
    preserveBlankQuantities: true,
  });
}

export function buildRequestWorkbook(request: ProcurementRequest): XLSX.WorkBook {
  const bytes = buildStyledRequestXlsxBytes(request);
  return XLSX.read(bytes, {
    type: 'array',
    cellFormula: true,
    cellStyles: true,
  });
}

export function buildRequestExcelFilename(request: ProcurementRequest): string {
  const safeBase =
    request.title
      .trim()
      .replace(/[\\/:*?"<>|]/g, '')
      .replace(/\s+/g, '_') || request.id;
  return `${safeBase}.xlsx`;
}

function downloadXlsxBytes(bytes: Uint8Array, fileName: string): void {
  const buffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  ) as ArrayBuffer;
  const blob = new Blob([buffer], { type: XLSX_MIME });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 30_000);
}

export function exportRequestToExcel(request: ProcurementRequest): string {
  const bytes = buildStyledRequestXlsxBytes(request);
  const fileName = buildRequestExcelFilename(request);
  downloadXlsxBytes(bytes, fileName);
  return fileName;
}

export function exportBlankTemplateExcel(): string {
  const fileName = 'Шаблон_заявки.xlsx';
  downloadXlsxBytes(buildBlankTemplateXlsxBytes(), fileName);
  return fileName;
}

export function buildRequestExcelBase64(request: ProcurementRequest): {
  filename: string;
  contentBase64: string;
  contentType: string;
} {
  const bytes = buildStyledRequestXlsxBytes(request);
  return {
    filename: buildRequestExcelFilename(request),
    contentBase64: bytesToBase64(bytes),
    contentType: XLSX_MIME,
  };
}
