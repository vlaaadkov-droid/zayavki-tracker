import * as XLSX from 'xlsx';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildCatalogDedupeKey,
  inferCatalogCategory,
  LocalCatalogAdapter,
} from '../services/catalogService';
import {
  buildBlankTemplateXlsxBytes,
  buildRequestWorkbook,
  buildStyledRequestXlsxBytes,
} from '../services/excelExporter';
import { inspectExcelWorkbook, parseExcelSheet } from '../services/excelParser';
import type { ProcurementRequest } from '../types/procurement';

function installMemoryLocalStorage() {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, val: string) => store.set(key, val),
      removeItem: (key: string) => store.delete(key),
      clear: () => store.clear(),
    },
    configurable: true,
  });
}

describe('catalogService & excelExporter', () => {
  beforeEach(() => {
    installMemoryLocalStorage();
  });

  it('дедуплицирует позиции по артикулу, модели и нормализованному имени (х/x)', () => {
    const k1 = buildCatalogDedupeKey({
      article: '',
      model: '',
      manufacturer: '',
      name: 'Кабель КВВГнг-LS 10х1 мм',
    });
    const k2 = buildCatalogDedupeKey({
      article: '',
      model: '',
      manufacturer: '',
      name: '  кабель   КВВГнг-LS 10x1  мм ',
    });
    expect(k1).toBe(k2);

    const a1 = buildCatalogDedupeKey({
      article: '4607123456789',
      model: 'iC60N',
      manufacturer: 'Schneider',
      name: 'Автомат',
    });
    const a2 = buildCatalogDedupeKey({
      article: '4607123456789',
      model: 'Другое',
      manufacturer: 'Другой',
      name: 'Автоматический выключатель',
    });
    expect(a1).toBe(a2);
  });

  it('автоматически определяет категории по ключевым словам', () => {
    expect(inferCatalogCategory('Кабель ВВГнг-LS 3х2.5')).toBe('Кабель и провод');
    expect(inferCatalogCategory('Кабель-канал 40х25 ПВХ')).toBe('Щиты, лотки и монтаж');
    expect(inferCatalogCategory('Автоматический выключатель 3P 25A')).toBe('Автоматы и защита');
    expect(inferCatalogCategory('Выключатель одноклавишный накладной')).toBe('Розетки и освещение');
    expect(inferCatalogCategory('Блок питания на DIN-рейку 24В 10А', 'Автоматика')).toBe(
      'ИБП и питание'
    );
    expect(inferCatalogCategory('Индуктивный датчик приближения M12', 'Автоматика')).toBe(
      'КИПиА и автоматика'
    );
    expect(inferCatalogCategory('Преобразователь частоты 7,5 кВт', '', '', 'ПЧВ3-7К5-В', 'ОВЕН')).toBe(
      'КИПиА и автоматика'
    );
    expect(inferCatalogCategory('Распаечная коробка 80х80х50 IP65')).toBe('Щиты, лотки и монтаж');
    expect(inferCatalogCategory('Анкер-болт M10x100')).toBe('Крепёж и метизы');
    expect(inferCatalogCategory('Розетка', '', '1-м ОП Этюд 16А с/з з/ш серая', '', 'Systeme Electric')).toBe(
      'Розетки и освещение'
    );
    expect(
      inferCatalogCategory('Блок управления', 'Расходники', '', 'ACU121', 'Big Dutchman')
    ).toBe('КИПиА и автоматика');
    expect(inferCatalogCategory('Газорегуляторный блок', '', '', '', 'Ermaf')).toBe(
      'Вентиляция и отопление'
    );
    expect(inferCatalogCategory('Насос циркуляционный UPS 25-60', '', '', '', 'Grundfos')).toBe(
      'Насосы и приводы'
    );
    expect(inferCatalogCategory('ИБП CyberPower BU600E')).toBe('ИБП и питание');
    expect(inferCatalogCategory('Стяжка нейлоновая 4.8x300')).toBe('Крепёж и метизы');
    expect(inferCatalogCategory('Наконечник НШВИ 2.5-12')).toBe('Расходники');
    expect(inferCatalogCategory('Конденсатор пусковой', '', '', 'CD60', 'VEBEX')).toBe(
      'Розетки и освещение'
    );
    expect(inferCatalogCategory('Плата для клап. Узла', '', '', '', 'Ermaf')).toBe(
      'КИПиА и автоматика'
    );
    expect(inferCatalogCategory('Флюгер', '', '', 'GP 14-120', 'Ermaf')).toBe(
      'Вентиляция и отопление'
    );
  });

  it('автоматически переопределяет категории в LocalCatalogAdapter через autoCategorizeAll()', async () => {
    const catalog = new LocalCatalogAdapter();
    await catalog.upsertFromItems([
      {
        id: 'c1',
        section: '',
        name: 'Блок управления',
        specs: '',
        model: 'ACU121',
        manufacturer: 'Big Dutchman',
        unit: 'шт',
        quantity: 2,
        article: '',
        link: '',
        price: 54912.5,
        sum: 109825,
        priority: 'Обычный',
        received: false,
      },
      {
        id: 'c2',
        section: '',
        name: 'Розетка',
        specs: '1-м ОП Этюд 16А',
        model: '',
        manufacturer: 'Systeme Electric',
        unit: 'шт',
        quantity: 10,
        article: '15170293',
        link: '',
        price: 390,
        sum: 3900,
        priority: 'Обычный',
        received: false,
      },
    ]);

    const current = await catalog.getAll();
    // Имитируем старые позиции до внедрения умных правил («Расходники» / «Прочее»)
    await catalog.update({ ...current[0], category: 'Прочее' });
    await catalog.update({ ...current[1], category: 'Расходники' });

    const { items: updated, updatedCount } = await catalog.autoCategorizeAll();
    expect(updatedCount).toBe(2);
    expect(updated.find((i) => i.name === 'Блок управления')?.category).toBe(
      'КИПиА и автоматика'
    );
    expect(updated.find((i) => i.name === 'Розетка')?.category).toBe('Розетки и освещение');
  });

  it('накапливает статистику заказов в LocalCatalogAdapter и сохраняет избранное при синхронизации', async () => {
    const catalog = new LocalCatalogAdapter();
    await catalog.upsertFromItems(
      [
        {
          id: '1',
          section: 'Электрика',
          name: 'Кабель КВВГнг-LS 10х1',
          specs: '10x1',
          model: 'КВВГнг-LS',
          manufacturer: 'Конкорд',
          unit: 'м',
          quantity: 100,
          article: '777111222333',
          link: 'https://www.vseinstrumenti.ru/',
          price: 150,
          sum: 15000,
          priority: 'Обычный',
          received: false,
        },
      ],
      '2026-11-20T10:00:00Z'
    );

    const first = await catalog.getAll();
    expect(first).toHaveLength(1);
    expect(first[0].category).toBe('Кабель и провод');

    await catalog.update({ ...first[0], favorite: true });

    const second = await catalog.upsertFromItems(
      [
        {
          id: '2',
          section: '',
          name: 'Кабель КВВГнг-LS 10x1',
          specs: '',
          model: 'КВВГнг-LS',
          manufacturer: 'Конкорд',
          unit: 'м',
          quantity: 50,
          article: '777111222333',
          link: 'https://www.vseinstrumenti.ru/new',
          price: 170,
          sum: 8500,
          priority: 'Обычный',
          received: false,
        },
      ],
      '2026-11-30T10:00:00Z'
    );

    expect(second).toHaveLength(1);
    expect(second[0].usageCount).toBe(2);
    expect(second[0].totalQuantityOrdered).toBe(150);
    expect(second[0].lastPrice).toBe(170);
    expect(second[0].favorite).toBe(true);
  });

  it('экспортирует заявку в .xlsx и корректно читается обратно через parseExcelSheet (round-trip)', () => {
    const req: ProcurementRequest = {
      id: 'REQ-2026-010',
      title: 'Цех 5 — Щит и кабель',
      status: 'draft',
      statusUpdatedAt: '2026-12-01T00:00:00Z',
      createdAt: '2026-12-01T00:00:00Z',
      totalAmount: 19000,
      notes: '',
      statusHistory: [],
      items: [
        {
          id: 'i1',
          section: 'Кабели',
          name: 'Кабель КВВГнг-LS 10х1',
          specs: 'Экранированный',
          model: 'КВВГнг-LS',
          manufacturer: 'Конкорд',
          unit: 'м',
          quantity: 100,
          article: '4607123456789',
          link: 'https://www.vseinstrumenti.ru/product/kabel-1/',
          price: 150,
          sum: 15000,
          priority: 'Высокий',
          received: false,
        },
        {
          id: 'i2',
          section: 'Щиты и коробки',
          name: 'Распаечная коробка 80х80х50',
          specs: 'IP65',
          model: 'КМ-80',
          manufacturer: 'DKC',
          unit: 'шт',
          quantity: 20,
          article: 'DKC-8080',
          link: 'https://www.chipdip.ru/product/km-80',
          price: 200,
          sum: 4000,
          priority: 'Обычный',
          received: false,
        },
      ],
    };

    const wb = buildRequestWorkbook(req);
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const inspected = inspectExcelWorkbook(buf, 'Цех_5_Щит_и_кабель.xlsx');
    const parsed = parseExcelSheet(inspected.workbook, 'Заказ материалов', 'Цех_5_Щит_и_кабель.xlsx');

    expect(parsed.items).toHaveLength(2);
    expect(parsed.items[0]).toMatchObject({
      section: 'Кабели',
      name: 'Кабель КВВГнг-LS 10х1',
      article: '4607123456789',
      link: 'https://www.vseinstrumenti.ru/product/kabel-1/',
      sum: 15000,
    });
    expect(parsed.items[1]).toMatchObject({
      section: 'Щиты и коробки',
      name: 'Распаечная коробка 80х80х50',
      article: 'DKC-8080',
      link: 'https://www.chipdip.ru/product/km-80',
      sum: 4000,
    });
    expect(parsed.totalAmount).toBe(19000);
  });

  it('фиксирует previousPrice при изменении цены и объединяет дубликаты через mergeDuplicates()', async () => {
    const catalog = new LocalCatalogAdapter();
    await catalog.upsertFromItems([
      {
        id: 'p1',
        section: 'Кабели',
        name: 'Кабель ВВГнг 3х2.5',
        specs: '',
        model: '',
        manufacturer: '',
        unit: 'м',
        quantity: 50,
        article: 'CAB-325',
        link: '',
        price: 110,
        sum: 5500,
        priority: 'Обычный',
        received: false,
      },
    ]);

    const updated = await catalog.upsertFromItems([
      {
        id: 'p2',
        section: 'Кабели',
        name: 'Кабель ВВГнг 3х2.5',
        specs: '',
        model: '',
        manufacturer: '',
        unit: 'м',
        quantity: 100,
        article: 'CAB-325',
        link: '',
        price: 135,
        sum: 13500,
        priority: 'Обычный',
        received: false,
      },
    ]);
    expect(updated).toHaveLength(1);
    expect(updated[0].lastPrice).toBe(135);
    expect(updated[0].previousPrice).toBe(110);

    // Вставляем искусственный дубликат с тем же дедуп-ключом напрямую в localStorage
    const rawKey = Object.keys({ ...globalThis.localStorage }).length;
    void rawKey;
    const duplicateList = [
      { ...updated[0], id: 'dup-1', usageCount: 1, totalQuantityOrdered: 20, lastPrice: 120 },
      { ...updated[0], id: 'dup-2', usageCount: 2, totalQuantityOrdered: 150, lastPrice: 135, favorite: true },
    ];
    globalThis.localStorage.setItem('procurement_catalog_v1', JSON.stringify(duplicateList));

    const merged = await catalog.mergeDuplicates();
    expect(merged.groupsMerged).toBe(1);
    expect(merged.mergedCount).toBe(1);
    expect(merged.items).toHaveLength(1);
    expect(merged.items[0].totalQuantityOrdered).toBe(170);
    expect(merged.items[0].favorite).toBe(true);
  });

  it('генерирует стилизованный .xlsx по фирменному шаблону (цвета, формулы, гиперссылки, валидация) и пустой шаблон', () => {
    const req: ProcurementRequest = {
      id: 'REQ-2026-099',
      title: 'Заявка НДБ тест',
      status: 'draft',
      statusUpdatedAt: '2026-12-06T00:00:00Z',
      createdAt: '2026-12-06T00:00:00Z',
      totalAmount: 10655,
      notes: '',
      statusHistory: [],
      items: [
        {
          id: 'n1',
          section: '',
          name: 'Кабель',
          specs: 'ВВГ-Пнг А LS 3x2,5',
          model: 'ККЗ',
          manufacturer: 'ККЗ',
          unit: 'м',
          quantity: 100,
          article: '16374246',
          link: 'https://www.vseinstrumenti.ru/search/?searchQuery=1&searchType=autocomplete',
          price: 106.55,
          sum: 10655,
          priority: 'Высокий',
          received: false,
        },
      ],
    };

    const bytes = buildStyledRequestXlsxBytes(req);
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);

    const rawText = new TextDecoder('utf-8').decode(bytes);
    expect(rawText).toContain('FF1F3864');
    expect(rawText).toContain('FFFFD700');
    expect(rawText).toContain('SUM(J2:J2)');
    expect(rawText).toContain('I2*F2');
    expect(rawText).toContain('state="frozen"');
    expect(rawText).toContain('<conditionalFormatting');
    expect(rawText).toContain('&quot;Высокий,Средний,Низкий&quot;');
    expect(rawText).toContain('searchQuery=1&amp;searchType=autocomplete');

    // Чтение обратно через excelParser (включая итог в колонке K при пустой J у ИТОГО)
    const wb = XLSX.read(bytes, { type: 'array', cellFormula: true });
    const parsed = parseExcelSheet(wb, 'Заказ материалов', 'Заявка_НДБ.xlsx');
    expect(parsed.items).toHaveLength(1);
    expect(parsed.items[0].link).toBe(
      'https://www.vseinstrumenti.ru/search/?searchQuery=1&searchType=autocomplete'
    );
    expect(parsed.totalAmount).toBe(10655);

    // Проверка пустого шаблона (2 форматированные строки шт/м + ИТОГО = 0)
    const blankBytes = buildBlankTemplateXlsxBytes();
    const blankRaw = new TextDecoder('utf-8').decode(blankBytes);
    expect(blankRaw).toContain('ИТОГО');
    expect(blankRaw).toContain('SUM(J2:J3)');
    expect(blankRaw).toContain('FF1F3864');
  });
});
