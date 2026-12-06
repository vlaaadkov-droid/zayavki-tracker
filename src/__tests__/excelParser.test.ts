import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import {
  buildTitleFromFileName,
  inspectExcelWorkbook,
  parseExcelNumberString,
  parseExcelSheet,
} from '../services/excelParser';

describe('excelParser', () => {
  it('формирует название заявки из имени файла без расширения и с заменой _ на пробел', () => {
    expect(buildTitleFromFileName('Цех_3_Щит_освещения.xlsx')).toBe('Цех 3 Щит освещения');
    expect(buildTitleFromFileName('Заявка_склад_май.xls')).toBe('Заявка склад май');
  });

  it('извлекает cell.l.Target вместо текста «ссылка», сохраняет длинный артикул строкой, разделы и пропускает ИТОГО', () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['Заявка на закупку оборудования для объекта Цех №3'],
      [],
      [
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
      ],
      ['Электрика'], // объединённый заголовок раздела
      [
        'Автомат 3P 25A',
        '6 кА, DIN',
        'iC60N',
        'Schneider',
        'шт',
        10,
        4607123456789,
        'ссылка',
        1500,
        15000,
        'Высокий',
      ],
      ['Крепёж'],
      [
        'Анкер M10x100',
        'Оцинк.',
        'MSA',
        'SORMAT',
        '',
        2,
        'ART-9988',
        'ссылка',
        '2 500,50',
        '',
        '',
      ],
      ['ИТОГО', '', '', '', '', '', '', '', '', 20001, ''],
    ]);

    // Добавляем реальные гиперссылки cell.l.Target при тексте ячейки "ссылка"
    ws['H5'].l = { Target: 'https://www.vseinstrumenti.ru/product/avtomat-123/' };
    // А во второй позиции — формулу HYPERLINK
    ws['H7'] = {
      t: 's',
      v: 'ссылка',
      f: 'HYPERLINK("https://www.chipdip.ru/product/anker-456", "ссылка")',
    };
    // Объединение ячеек для раздела «Электрика»
    ws['!merges'] = [{ s: { r: 3, c: 0 }, e: { r: 3, c: 10 } }];

    XLSX.utils.book_append_sheet(wb, ws, 'Заказ материалов');

    const arrayOut = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const inspected = inspectExcelWorkbook(arrayOut, 'Цех_3_Щит.xlsx');

    expect(inspected.sheets).toHaveLength(1);
    expect(inspected.sheets[0].name).toBe('Заказ материалов');
    expect(inspected.sheets[0].matchedColumns).toBe(11);

    const parsed = parseExcelSheet(inspected.workbook, 'Заказ материалов', 'Цех_3_Щит.xlsx');
    expect(parsed.title).toBe('Цех 3 Щит');
    expect(parsed.items).toHaveLength(2);

    expect(parsed.items[0]).toMatchObject({
      section: 'Электрика',
      name: 'Автомат 3P 25A',
      article: '4607123456789',
      link: 'https://www.vseinstrumenti.ru/product/avtomat-123/',
      price: 1500,
      sum: 15000,
      priority: 'Высокий',
      received: false,
    });

    expect(parsed.items[1]).toMatchObject({
      section: 'Крепёж',
      name: 'Анкер M10x100',
      unit: 'шт',
      quantity: 2,
      article: 'ART-9988',
      link: 'https://www.chipdip.ru/product/anker-456',
      price: 2500.5,
      sum: 5001,
      priority: 'Обычный',
    });

    expect(parsed.totalAmount).toBe(20001);
  });

  it('распознаёт несколько листов в одной книге для выбора пользователем', () => {
    const wb = XLSX.utils.book_new();
    const ws1 = XLSX.utils.aoa_to_sheet([['Пояснение', 'Текст']]);
    const ws2 = XLSX.utils.aoa_to_sheet([
      ['Наименование оборудования и материалов', 'Кол-во', 'Цена за ед.', 'Сумма'],
      ['Кабель ВВГнг 3х2.5', 100, 120, 12000],
    ]);
    XLSX.utils.book_append_sheet(wb, ws1, 'Инструкция');
    XLSX.utils.book_append_sheet(wb, ws2, 'Спецификация');

    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const inspected = inspectExcelWorkbook(buf, 'Многолистовая_заявка.xlsx');

    expect(inspected.sheets).toHaveLength(2);
    expect(inspected.sheets[1].name).toBe('Спецификация');
    expect(inspected.sheets[1].matchedColumns).toBe(4);
    expect(inspected.sheets[1].estimatedRows).toBe(1);
  });

  it('корректно разбирает западный, российский и рублёвый форматы чисел', () => {
    expect(parseExcelNumberString('1,250.00')).toBe(1250);
    expect(parseExcelNumberString('12.500,00')).toBe(12500);
    expect(parseExcelNumberString('1 250,50 руб.')).toBe(1250.5);
    expect(parseExcelNumberString('2 400.75 ₽')).toBe(2400.75);
  });

  it('не превращает нумерованные позиции и строки-черновики без цены/кол-ва в заголовки разделов', () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['№', 'Наименование оборудования и материалов', 'Кол-во', 'Цена за ед.', 'Сумма'],
      [1, 'Датчик давления ПД100', '', '', ''],
      [2, 'Клапан соленоидный EV220B', '', '', ''],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Черновик');

    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const parsed = parseExcelSheet(
      inspectExcelWorkbook(buf, 'Черновик_заявки.xlsx').workbook,
      'Черновик',
      'Черновик_заявки.xlsx'
    );

    expect(parsed.items).toHaveLength(2);
    expect(parsed.items[0]).toMatchObject({ name: 'Датчик давления ПД100', section: '', quantity: 1 });
    expect(parsed.items[1]).toMatchObject({ name: 'Клапан соленоидный EV220B', section: '', quantity: 1 });
  });
});
