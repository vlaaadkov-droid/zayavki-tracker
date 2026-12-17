import type { SupabaseClient } from '@supabase/supabase-js';
import type { CatalogItem, ProcurementRequest, RequestItem } from '../types/procurement';
import { createUuid, roundMoney } from '../utils/formatters';
import { classifyCatalogItemsWithAi, hasAliceConfig, type AiProvider } from './aiEmailService';
import { readOfflineCatalogCache, saveOfflineCatalogCache } from './offlineCache';
import { getActiveOrgContext } from './storageService';
import { getCurrentUserId, supabaseClient } from './supabaseClient';

export const CATALOG_STORAGE_KEY = 'procurement_catalog_v1';

export const CATALOG_CATEGORIES = [
  'КИПиА и автоматика',
  'Автоматы и защита',
  'Вентиляция и отопление',
  'Насосы и приводы',
  'ИБП и питание',
  'Кабель и провод',
  'Щиты, лотки и монтаж',
  'Розетки и освещение',
  'Крепёж и метизы',
  'Инструмент',
  'Расходники',
  'Прочее',
] as const;

export type CatalogCategory = (typeof CATALOG_CATEGORIES)[number];

const LEGACY_CATEGORY_MAP: Record<string, CatalogCategory> = {
  Кабели: 'Кабель и провод',
  'Датчики и автоматика': 'КИПиА и автоматика',
  'Щиты и коробки': 'Щиты, лотки и монтаж',
  'Электрика и свет': 'Розетки и освещение',
  Крепёж: 'Крепёж и метизы',
};

export function normalizeTextKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/[x×*]/g, 'х')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildCatalogDedupeKey(item: Pick<RequestItem, 'article' | 'model' | 'manufacturer' | 'name'>): string {
  const cleanArticle = item.article.trim().toLowerCase().replace(/\s+/g, '');
  if (cleanArticle.length >= 4) {
    return `art:${cleanArticle}`;
  }
  const cleanModel = normalizeTextKey(item.model);
  if (cleanModel) {
    const cleanMfg = normalizeTextKey(item.manufacturer);
    return `mod:${cleanMfg}|${cleanModel}`;
  }
  return `name:${normalizeTextKey(item.name)}`;
}

interface CategoryRule {
  category: Exclude<CatalogCategory, 'Прочее'>;
  patterns: Array<{ re: RegExp; weight: number }>;
}

const CATEGORY_RULES: CategoryRule[] = [
  {
    category: 'Вентиляция и отопление',
    patterns: [
      {
        re: /(теплогенератор|газорегулятор[а-яё]*|горелк[аиуе]|блок\s+розжиг|электрод\s+(розжиг|ионизац)|трансформатор\s+розжиг|флюгер|заслонк|жалюзи|приточн[а-яё]*|вытяжн[а-яё]*|вентилятор|калорифер|обогревател|конвектор|воздухонагревател|тепловентилятор|дымоход|котельн|мультифлекс)/i,
        weight: 4,
      },
      { re: /(отоплен|вентиляц|климат|микроклимат|ermaf)/i, weight: 2 },
    ],
  },
  {
    category: 'Насосы и приводы',
    patterns: [
      {
        re: /(насос[а-яё]*|мотор-?редуктор|электродвигател|двигател[ья]|асинхронн|компрессор|редуктор|сервопривод|электропривод|привод\s+заслон|подшипник|шкив|ремен[ья]\s+приводн|крыльчатк)/i,
        weight: 4,
      },
      { re: /(мотор(?![а-яё])|grundfos|wilo|pedrollo|esbe)/i, weight: 2.5 },
    ],
  },
  {
    category: 'ИБП и питание',
    patterns: [
      {
        re: /((?:^|[^а-яё])ибп(?=$|[^а-яё])|\bups\b|бесперебойн|аккумулятор|(?<!каб)(?:^|[^а-яё])акб(?=$|[^а-яё])|блок\s+питани|источник\s+питани|драйвер\s+питани|стабилизатор|инвертор|зарядн[а-яё]*\s+устройств)/i,
        weight: 4.5,
      },
      {
        re: /(cyberpower|apc\b|ippon|mean\s*well|\bndr-|\bhdr-|\bmdr-|\bdr-|\blrs-|импульсн[а-яё]*\s+\d+\s*в)/i,
        weight: 3,
      },
    ],
  },
  {
    category: 'КИПиА и автоматика',
    patterns: [
      {
        re: /(датчик|термопар|термосопротивлен|pt1000|pt100|дтс\d*|пвт\d*|трм\d*|пчв\d*|преобразовател[ья]?\s+частот|частотн[а-яё]*\s+преобразовател|плк|\bplc\b|контроллер|терморегулятор|термостат|гигростат|манометр|мп3-?у|вакуумметр|расходомер|уровнемер|клапан\s+(соленоид|электромагнит|запорн|регулирующ)|ev220b|(?:^|[^а-яё])плат[аыуе](?=$|[^а-яё])|блок\s+управлен|энкодер|модул[ья]\s+(управлен|ввода|вывода|расширен|связи)|rs-?485|modbus)/i,
        weight: 4,
      },
      { re: /(овен|danfoss|wika|сигнализатор|таймер|регулятор\s+(температур|скорост|мощност|давлен)|кипиа|автоматик)/i, weight: 2.5 },
    ],
  },
  {
    category: 'Автоматы и защита',
    patterns: [
      {
        re: /(автоматическ[а-яё]*\s+выключател|выключател[а-яё]*\s+автоматическ|ва47|ic60n|a9f\d+|(?:^|[^а-яё])узо(?=$|[^а-яё])|дифавтомат|авдт|контактор|пускател|реле\s+(контрол|фаз|напряжен|теплов|промежуточ|времен)|рнпп|узип|опс1|ограничител[ья]?\s+перенапряж|предохранител|рубильник|разъединител|варистор)/i,
        weight: 4.5,
      },
      { re: /(автомат(?![а-яё])|реле|кнопка\s+(пуск|стоп|аварийн)|iek|ekf|chint|dekraft)/i, weight: 2 },
    ],
  },
  {
    category: 'Кабель и провод',
    patterns: [
      {
        re: /(кабел[ьяюе](?!-?канал|\s*рост|\s*стяжк|\s*наконеч|\s*маркер|\s*ввод)|провод(?![а-яё]*\s+датчик)|\bввг[а-яё-]*|\bкввг[а-яё-]*|\bпвс\b|\bпугв\b|\bпув\b|\bпв-?3\b|\bшввп\b|\bсип-?\d|витая\s+пара|\butp\b|\bftp\b|патч-?корд|коаксиал|термокабел|греющ[а-яё]*\s+кабел|конкорд)/i,
        weight: 4,
      },
    ],
  },
  {
    category: 'Щиты, лотки и монтаж',
    patterns: [
      {
        re: /(кабель-?канал|распаечн[а-яё]*\s+коробк|распределительн[а-яё]*\s+коробк|коробк[аиуе]\s+(распаеч|монтаж|клемм|установоч)|подрозетник|щит(?=$|[^а-яё]|ов|ок|к[аи])|шкаф\s+(управлен|распределит|автоматик|монтаж|настен|напольн)|бокс\s+(модул|пластик|металл)|(?<!на\s+)(?:дин-?рейк|din-?рейк)|сальник|кабельн[а-яё]*\s+ввод|\bpg\d+|\bmg\d+|клемм[аы]?\s*(винтов|пружин|wago|на\s+din)?|клеммник|шин[аы]\s+(нулев|заземл|соединит|pe|n)|гофр[аоуы]|труб[аы]\s+(пнд|пвх|гладк)|металлорукав|лоток|заглушк)/i,
        weight: 4.5,
      },
    ],
  },
  {
    category: 'Розетки и освещение',
    patterns: [
      {
        re: /(розетк|вилк[аиуе]\s*(силов|электрич|сетев|ip\d+)?|разъ[её]м|удлинител|сетев[а-яё]*\s+фильтр|колодк[аиу]|рамк[аиу]\s|выключател[ья]?\s+(одноклав|двухклав|проходн|клавиш|наклад|встраив)|переключател|диммер|светильник|прожектор|ламп[аыу]|светодиод|\bled\b|патрон|конденсатор|cd60|cbb60|cbb61)/i,
        weight: 4,
      },
      { re: /(освещен|свет|выключател(?!\s+автомат))/i, weight: 2 },
    ],
  },
  {
    category: 'Крепёж и метизы',
    patterns: [
      {
        re: /(анкер|болт|гайк|шайб|саморез|шуруп|дюбел|винт(?![а-яё]*\s+клемм)|шпильк|хомут|стяжк[аиу]|кабельн[а-яё]*\s+стяжк|скоб[аы]|кронштейн|перфолент|профил[ья]\s+монтаж|гвозд|закл[её]п|трос\s|талреп|карабин|рым-?болт|рым-?гайк|метиз)/i,
        weight: 4.5,
      },
    ],
  },
  {
    category: 'Инструмент',
    patterns: [
      {
        re: /(перфоратор|дрель|шурупов[её]рт|болгарк|(?:^|[^а-яё])ушм(?=$|[^а-яё])|ключ\s+(гаечн|разводн|рожков|накидн|шестигран|динамометр)|отв[её]рт|плоскогуб|пассатиж|бокорез|кусачк|стриппер|кримпер|пресс-?клещ|клещи\s+(токоизмер|обжим|перестав)|мультиметр|тестер|мегаомметр|уровень|рулетк|паяльник|фен\s+строитель|нож\s+(монтаж|кабель)|инструмент)/i,
        weight: 4.5,
      },
    ],
  },
  {
    category: 'Расходники',
    patterns: [
      {
        re: /(ншви|наконечник\s+(кабель|втулоч|штыр|кольц|вилоч)|гильз[аы]|термоусад|трубк[аи]\s+тут|кембрик|маркер\s+(кабель|строител|перманент)|бирк[аи]\s+маркир|изолент|((?:^|[^а-яё])бур(?:ы|ов|а|у|ом|е)?(?=$|[^а-яё]))|сверл|диск\s+(отрезн|шлифов|алмаз)|герметик|силикон|перчатк|смазк|wd-?40|очистител|фильтр\s+(воздуш|вод|масл|топлив)|скотч|лент[аы]\s+(маляр|армир|фум|сигналь)|батарейк|припой|флюс|салфетк|расходн)/i,
        weight: 4.5,
      },
    ],
  },
];

function scoreTextAgainstRules(
  text: string,
  fieldWeight: number,
  scores: Map<Exclude<CatalogCategory, 'Прочее'>, number>
): void {
  const normalized = text.trim().toLowerCase();
  if (!normalized) return;

  for (const rule of CATEGORY_RULES) {
    let bestRuleWeight = 0;
    for (const pattern of rule.patterns) {
      if (pattern.re.test(normalized) && pattern.weight > bestRuleWeight) {
        bestRuleWeight = pattern.weight;
      }
    }
    if (bestRuleWeight > 0) {
      scores.set(rule.category, (scores.get(rule.category) ?? 0) + bestRuleWeight * fieldWeight);
    }
  }
}

export function inferCatalogCategory(
  name: string,
  section = '',
  specs = '',
  model = '',
  manufacturer = '',
  article = ''
): string {
  const scores = new Map<Exclude<CatalogCategory, 'Прочее'>, number>();

  scoreTextAgainstRules(name, 3, scores);
  scoreTextAgainstRules(`${model} ${article}`, 2.5, scores);
  scoreTextAgainstRules(specs, 1.5, scores);
  scoreTextAgainstRules(manufacturer, 1, scores);

  if (scores.size > 0) {
    let bestCategory: CatalogCategory = 'Прочее';
    let bestScore = 0;
    for (const [category, score] of scores.entries()) {
      if (score > bestScore) {
        bestScore = score;
        bestCategory = category;
      }
    }
    if (bestScore > 0) return bestCategory;
  }

  const cleanSection = section.trim();
  if (cleanSection) {
    const mappedLegacy = LEGACY_CATEGORY_MAP[cleanSection];
    if (mappedLegacy) return mappedLegacy;

    const exact = CATALOG_CATEGORIES.find((c) => c.toLowerCase() === cleanSection.toLowerCase());
    if (exact && exact !== 'Прочее') return exact;

    const sectionScores = new Map<Exclude<CatalogCategory, 'Прочее'>, number>();
    scoreTextAgainstRules(cleanSection, 1, sectionScores);
    if (sectionScores.size > 0) {
      let bestCategory: CatalogCategory = 'Прочее';
      let bestScore = 0;
      for (const [category, score] of sectionScores.entries()) {
        if (score > bestScore) {
          bestScore = score;
          bestCategory = category;
        }
      }
      if (bestScore > 0) return bestCategory;
    }
  }

  return 'Прочее';
}

function resolveMigratedCategory(raw: Partial<CatalogItem>): string {
  const rawCat = (raw.category ?? '').trim();
  if (!rawCat) return 'Прочее';
  if (rawCat === 'Оборудование') {
    const inferred = inferCatalogCategory(
      raw.name ?? '',
      '',
      raw.specs ?? '',
      raw.model ?? '',
      raw.manufacturer ?? '',
      raw.article ?? ''
    );
    return inferred || 'Прочее';
  }
  if (LEGACY_CATEGORY_MAP[rawCat]) {
    return LEGACY_CATEGORY_MAP[rawCat];
  }
  return rawCat;
}

function normalizeCatalogItem(raw: Partial<CatalogItem>): CatalogItem {
  const prevPriceRaw = Number(raw.previousPrice);
  const previousPrice =
    raw.previousPrice !== undefined &&
    raw.previousPrice !== null &&
    Number.isFinite(prevPriceRaw) &&
    prevPriceRaw > 0
      ? roundMoney(prevPriceRaw)
      : undefined;

  return {
    id: raw.id || createUuid(),
    dedupeKey: raw.dedupeKey || `name:${normalizeTextKey(raw.name ?? '')}`,
    category: resolveMigratedCategory(raw),
    name: raw.name?.trim() || 'Позиция без названия',
    specs: raw.specs ?? '',
    model: raw.model ?? '',
    manufacturer: raw.manufacturer ?? '',
    unit: raw.unit || 'шт',
    article: raw.article ? String(raw.article) : '',
    link: raw.link ?? '',
    lastPrice: Number.isFinite(Number(raw.lastPrice)) ? roundMoney(Number(raw.lastPrice)) : 0,
    previousPrice,
    priority: raw.priority || 'Обычный',
    usageCount: Math.max(1, Number(raw.usageCount) || 1),
    totalQuantityOrdered: Number.isFinite(Number(raw.totalQuantityOrdered))
      ? Number(raw.totalQuantityOrdered)
      : 0,
    lastOrderedAt: raw.lastOrderedAt || new Date().toISOString(),
    favorite: Boolean(raw.favorite),
  };
}

function mergeIntoCatalogList(
  existing: CatalogItem[],
  sourceItems: RequestItem[],
  orderedAt: string
): CatalogItem[] {
  const byKey = new Map<string, CatalogItem>();
  for (const c of existing) {
    byKey.set(c.dedupeKey, { ...c });
  }

  for (const item of sourceItems) {
    const cleanName = item.name.trim();
    if (!cleanName) continue;
    const key = buildCatalogDedupeKey(item);
    const prev = byKey.get(key);
    const qty = Number.isFinite(item.quantity) && item.quantity > 0 ? item.quantity : 1;
    const price = item.price > 0 ? roundMoney(item.price) : 0;

    const inferredCategory = inferCatalogCategory(
      cleanName,
      item.section,
      item.specs,
      item.model,
      item.manufacturer,
      item.article
    );

    if (prev) {
      const isNewer = Date.parse(orderedAt) >= Date.parse(prev.lastOrderedAt);
      const isGenericPrev = !prev.category || prev.category === 'Прочее' || prev.category === 'Оборудование';
      const nextCategory = isGenericPrev
        ? inferredCategory
        : LEGACY_CATEGORY_MAP[prev.category] ?? prev.category;
      const shouldUpdatePrice = price > 0 && isNewer;
      const nextLastPrice = shouldUpdatePrice ? price : prev.lastPrice || price;
      const nextPreviousPrice =
        shouldUpdatePrice && prev.lastPrice > 0 && price !== prev.lastPrice
          ? prev.lastPrice
          : prev.previousPrice;

      byKey.set(key, {
        ...prev,
        category: nextCategory,
        name: prev.name.length >= cleanName.length ? prev.name : cleanName,
        specs: prev.specs || item.specs,
        model: prev.model || item.model,
        manufacturer: prev.manufacturer || item.manufacturer,
        unit: prev.unit || item.unit || 'шт',
        article: prev.article || item.article,
        link: isNewer && item.link ? item.link : prev.link || item.link,
        lastPrice: nextLastPrice,
        previousPrice: nextPreviousPrice,
        priority: prev.priority || item.priority || 'Обычный',
        usageCount: prev.usageCount + 1,
        totalQuantityOrdered: roundMoney(prev.totalQuantityOrdered + qty),
        lastOrderedAt: isNewer ? orderedAt : prev.lastOrderedAt,
      });
    } else {
      byKey.set(key, {
        id: createUuid(),
        dedupeKey: key,
        category: inferredCategory,
        name: cleanName,
        specs: item.specs,
        model: item.model,
        manufacturer: item.manufacturer,
        unit: item.unit || 'шт',
        article: item.article,
        link: item.link,
        lastPrice: price,
        previousPrice: undefined,
        priority: item.priority || 'Обычный',
        usageCount: 1,
        totalQuantityOrdered: roundMoney(qty),
        lastOrderedAt: orderedAt,
        favorite: false,
      });
    }
  }

  return Array.from(byKey.values()).sort((a, b) => b.usageCount - a.usageCount);
}

export interface AutoCategorizeResult {
  items: CatalogItem[];
  updatedCount: number;
  usedAiProvider?: AiProvider;
}

export interface MergeDuplicatesResult {
  items: CatalogItem[];
  mergedCount: number;
  groupsMerged: number;
}

export interface LoadCatalogResult {
  items: CatalogItem[];
  fromOfflineCache: boolean;
  cachedAt?: string;
}

function getFuzzyCatalogGroupKey(item: CatalogItem): string {
  const cleanArticle = item.article.trim().toLowerCase().replace(/[^a-zа-яё0-9]/gi, '');
  if (cleanArticle.length >= 4) {
    return `art:${cleanArticle}`;
  }
  const cleanName = normalizeTextKey(item.name)
    .replace(/[,.;:()"'«»/\\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const cleanModel = normalizeTextKey(item.model).replace(/\s+/g, '');
  if (cleanModel) {
    return `nm:${cleanName}|${cleanModel}`;
  }
  return `nm:${cleanName}`;
}

export function findCatalogDuplicateGroups(items: CatalogItem[]): CatalogItem[][] {
  const buckets = new Map<string, CatalogItem[]>();
  for (const item of items) {
    const key = getFuzzyCatalogGroupKey(item);
    const list = buckets.get(key);
    if (list) {
      list.push(item);
    } else {
      buckets.set(key, [item]);
    }
  }
  return Array.from(buckets.values()).filter((group) => group.length > 1);
}

export function countCatalogDuplicates(items: CatalogItem[]): number {
  return findCatalogDuplicateGroups(items).reduce((sum, group) => sum + (group.length - 1), 0);
}

function mergeCatalogDuplicateGroup(group: CatalogItem[]): {
  keeper: CatalogItem;
  removedIds: string[];
} {
  const sortedByUsage = group
    .slice()
    .sort((a, b) => b.usageCount - a.usageCount || Date.parse(b.lastOrderedAt) - Date.parse(a.lastOrderedAt));
  const sortedByRecency = group
    .slice()
    .sort((a, b) => Date.parse(b.lastOrderedAt) - Date.parse(a.lastOrderedAt));

  const primary = sortedByUsage[0];
  const latest = sortedByRecency[0];
  const olderWithPrice = sortedByRecency.find(
    (entry) => entry.lastPrice > 0 && entry.lastPrice !== latest.lastPrice
  );

  const nonOtherCategory =
    group.find((g) => g.category && g.category !== 'Прочее')?.category || primary.category;

  const keeper: CatalogItem = {
    ...primary,
    category: nonOtherCategory,
    name: group.reduce((best, cur) => (cur.name.length > best.length ? cur.name : best), primary.name),
    specs: group.find((g) => Boolean(g.specs))?.specs ?? primary.specs,
    model: group.find((g) => Boolean(g.model))?.model ?? primary.model,
    manufacturer: group.find((g) => Boolean(g.manufacturer))?.manufacturer ?? primary.manufacturer,
    article: group.find((g) => Boolean(g.article))?.article ?? primary.article,
    link: latest.link || group.find((g) => Boolean(g.link))?.link || '',
    lastPrice: latest.lastPrice > 0 ? latest.lastPrice : primary.lastPrice,
    previousPrice:
      olderWithPrice?.lastPrice ??
      group.find((g) => (g.previousPrice ?? 0) > 0)?.previousPrice,
    usageCount: group.reduce((sum, g) => sum + g.usageCount, 0),
    totalQuantityOrdered: roundMoney(group.reduce((sum, g) => sum + g.totalQuantityOrdered, 0)),
    lastOrderedAt: latest.lastOrderedAt,
    favorite: group.some((g) => g.favorite),
  };

  return {
    keeper,
    removedIds: group.filter((g) => g.id !== keeper.id).map((g) => g.id),
  };
}

export interface CatalogAdapter {
  getAll(): Promise<CatalogItem[]>;
  getAllWithMeta(): Promise<LoadCatalogResult>;
  upsertFromItems(items: RequestItem[], orderedAt?: string): Promise<CatalogItem[]>;
  update(item: CatalogItem): Promise<CatalogItem>;
  delete(id: string): Promise<void>;
  syncFromRequests(requests: ProcurementRequest[]): Promise<CatalogItem[]>;
  autoCategorizeAll(options?: { useAi?: boolean }): Promise<AutoCategorizeResult>;
  mergeDuplicates(): Promise<MergeDuplicatesResult>;
}

async function buildAutoCategorizedCatalog(
  list: CatalogItem[],
  options?: { useAi?: boolean }
): Promise<{ next: CatalogItem[]; changed: CatalogItem[]; usedAiProvider?: AiProvider }> {
  let aiCategories: Record<string, string> = {};
  let usedAiProvider: AiProvider | undefined;

  if (options?.useAi !== false && list.length > 0 && hasAliceConfig()) {
    try {
      const aiResult = await classifyCatalogItemsWithAi(list, CATALOG_CATEGORIES);
      aiCategories = aiResult.categoriesById;
      usedAiProvider = aiResult.provider;
    } catch {
      // Если ИИ недоступен или вернул неверный формат, безопасно падаем обратно на локальные правила
    }
  }

  const changed: CatalogItem[] = [];
  const next = list.map((item) => {
    const aiCategory = aiCategories[item.id];
    const resolved =
      aiCategory && aiCategory !== 'Прочее'
        ? aiCategory
        : inferCatalogCategory(
            item.name,
            '',
            item.specs,
            item.model,
            item.manufacturer,
            item.article
          );

    if (resolved !== 'Прочее' && resolved !== item.category) {
      const updated = { ...item, category: resolved };
      changed.push(updated);
      return updated;
    }
    return item;
  });

  return { next, changed, usedAiProvider };
}

function readLocalCatalog(): CatalogItem[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(CATALOG_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((entry) => normalizeCatalogItem(entry));
  } catch {
    return [];
  }
}

function writeLocalCatalog(items: CatalogItem[]): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(CATALOG_STORAGE_KEY, JSON.stringify(items));
}

export class LocalCatalogAdapter implements CatalogAdapter {
  async getAll(): Promise<CatalogItem[]> {
    return readLocalCatalog().sort((a, b) => b.usageCount - a.usageCount);
  }

  async getAllWithMeta(): Promise<LoadCatalogResult> {
    const items = await this.getAll();
    return { items, fromOfflineCache: false };
  }

  async upsertFromItems(
    items: RequestItem[],
    orderedAt: string = new Date().toISOString()
  ): Promise<CatalogItem[]> {
    const next = mergeIntoCatalogList(readLocalCatalog(), items, orderedAt);
    writeLocalCatalog(next);
    return next;
  }

  async update(item: CatalogItem): Promise<CatalogItem> {
    const normalizedBase = normalizeCatalogItem(item);
    const nextDedupeKey = buildCatalogDedupeKey(normalizedBase);
    let normalized: CatalogItem = { ...normalizedBase, dedupeKey: nextDedupeKey };
    const list = readLocalCatalog();
    const conflict = list.find(
      (c) => c.dedupeKey === nextDedupeKey && c.id !== normalized.id
    );
    if (conflict) {
      normalized = {
        ...normalized,
        usageCount: Math.max(normalized.usageCount, 1) + Math.max(conflict.usageCount, 1),
        totalQuantityOrdered: roundMoney(
          (normalized.totalQuantityOrdered || 0) + (conflict.totalQuantityOrdered || 0)
        ),
        favorite: Boolean(normalized.favorite || conflict.favorite),
      };
    }
    const filtered = list.filter((c) => !conflict || c.id !== conflict.id);
    const idx = filtered.findIndex((c) => c.id === normalized.id);
    if (idx >= 0) {
      filtered[idx] = normalized;
    } else {
      filtered.unshift(normalized);
    }
    writeLocalCatalog(filtered);
    return normalized;
  }

  async delete(id: string): Promise<void> {
    const filtered = readLocalCatalog().filter((c) => c.id !== id);
    writeLocalCatalog(filtered);
  }

  async syncFromRequests(requests: ProcurementRequest[]): Promise<CatalogItem[]> {
    const existing = readLocalCatalog();
    const favoritesByKey = new Map<string, { favorite: boolean; category: string }>();
    for (const entry of existing) {
      favoritesByKey.set(entry.dedupeKey, {
        favorite: entry.favorite,
        category: entry.category,
      });
    }

    let rebuilt: CatalogItem[] = [];
    const sortedRequests = requests
      .slice()
      .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));

    for (const req of sortedRequests) {
      rebuilt = mergeIntoCatalogList(rebuilt, req.items, req.createdAt);
    }

    // Сохраняем пользовательские пометки «Избранное» и ручную категорию (если не «Прочее»)
    const finalItems = rebuilt.map((item) => {
      const saved = favoritesByKey.get(item.dedupeKey);
      if (!saved) return item;
      const category =
        saved.category && saved.category !== 'Прочее' ? saved.category : item.category;
      return { ...item, favorite: saved.favorite, category };
    });

    writeLocalCatalog(finalItems);
    return finalItems;
  }

  async autoCategorizeAll(options?: { useAi?: boolean }): Promise<AutoCategorizeResult> {
    const list = readLocalCatalog().sort((a, b) => b.usageCount - a.usageCount);
    const { next, changed, usedAiProvider } = await buildAutoCategorizedCatalog(list, options);
    if (changed.length > 0) {
      writeLocalCatalog(next);
    }
    return { items: next, updatedCount: changed.length, usedAiProvider };
  }

  async mergeDuplicates(): Promise<MergeDuplicatesResult> {
    const list = readLocalCatalog().sort((a, b) => b.usageCount - a.usageCount);
    const groups = findCatalogDuplicateGroups(list);
    if (groups.length === 0) {
      return { items: list, mergedCount: 0, groupsMerged: 0 };
    }

    const replacements = new Map<string, CatalogItem>();
    const toRemove = new Set<string>();
    for (const group of groups) {
      const { keeper, removedIds } = mergeCatalogDuplicateGroup(group);
      replacements.set(keeper.id, keeper);
      for (const id of removedIds) toRemove.add(id);
    }

    const next = list
      .filter((item) => !toRemove.has(item.id))
      .map((item) => replacements.get(item.id) ?? item)
      .sort((a, b) => b.usageCount - a.usageCount);

    writeLocalCatalog(next);
    return { items: next, mergedCount: toRemove.size, groupsMerged: groups.length };
  }
}

interface DbCatalogRow {
  id: string;
  user_id?: string;
  org_id?: string | null;
  dedupe_key: string;
  category: string;
  name: string;
  specs: string;
  model: string;
  manufacturer: string;
  unit: string;
  article: string;
  link: string;
  last_price: number | string;
  previous_price?: number | string | null;
  priority: string;
  usage_count: number;
  total_quantity_ordered: number | string;
  last_ordered_at: string;
  favorite: boolean;
}

function isCatalogNetworkError(message: string): boolean {
  const lower = message.toLowerCase();
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  return (
    lower.includes('failed to fetch') ||
    lower.includes('network') ||
    lower.includes('fetch') ||
    lower.includes('offline') ||
    lower.includes('load failed')
  );
}

export class SupabaseCatalogAdapter implements CatalogAdapter {
  private client: SupabaseClient;

  constructor(client: SupabaseClient) {
    this.client = client;
  }

  private async requireUserId(): Promise<string> {
    const userId = await getCurrentUserId();
    if (!userId) {
      throw new Error('Требуется вход в аккаунт');
    }
    return userId;
  }

  private mapFromDb(row: DbCatalogRow): CatalogItem {
    return normalizeCatalogItem({
      id: row.id,
      orgId: row.org_id ?? null,
      dedupeKey: row.dedupe_key,
      category: row.category,
      name: row.name,
      specs: row.specs,
      model: row.model,
      manufacturer: row.manufacturer,
      unit: row.unit,
      article: row.article,
      link: row.link,
      lastPrice: Number(row.last_price),
      previousPrice:
        row.previous_price !== undefined && row.previous_price !== null
          ? Number(row.previous_price)
          : undefined,
      priority: row.priority,
      usageCount: row.usage_count,
      totalQuantityOrdered: Number(row.total_quantity_ordered),
      lastOrderedAt: row.last_ordered_at,
      favorite: row.favorite,
    });
  }

  private mapToDb(item: CatalogItem, userId: string, orgId: string | null): DbCatalogRow {
    return {
      id: item.id,
      user_id: userId,
      org_id: orgId,
      dedupe_key: item.dedupeKey,
      category: item.category,
      name: item.name,
      specs: item.specs,
      model: item.model,
      manufacturer: item.manufacturer,
      unit: item.unit,
      article: item.article,
      link: item.link,
      last_price: item.lastPrice,
      previous_price: item.previousPrice ?? null,
      priority: item.priority,
      usage_count: item.usageCount,
      total_quantity_ordered: item.totalQuantityOrdered,
      last_ordered_at: item.lastOrderedAt,
      favorite: item.favorite,
    };
  }

  private async saveCatalogRows(
    items: CatalogItem[],
    existingItems: CatalogItem[],
    userId: string,
    orgId: string | null
  ): Promise<void> {
    if (items.length === 0) return;

    // Дедуплицируем входящий батч по dedupeKey
    const dedupedMap = new Map<string, CatalogItem>();
    for (const item of items) {
      dedupedMap.set(item.dedupeKey, item);
    }
    const uniqueItems = Array.from(dedupedMap.values());

    const existingById = new Map(existingItems.map((item) => [item.id, item]));
    const existingByDedupe = new Map(existingItems.map((item) => [item.dedupeKey, item]));

    const updateExistingRow = async (matchedId: string, item: CatalogItem) => {
      const row = this.mapToDb({ ...item, id: matchedId, orgId }, userId, orgId);
      const { id: _id, user_id: _uid, ...updateFields } = row;
      let query = this.client
        .from('catalog_items')
        .update(updateFields)
        .eq('id', matchedId);
      query = orgId ? query.eq('org_id', orgId) : query.eq('user_id', userId).is('org_id', null);
      const { error } = await query;
      if (error) throw new Error(`Supabase catalog: ${error.message}`);
    };

    const toInsertItems: CatalogItem[] = [];
    for (const item of uniqueItems) {
      const matched = existingById.get(item.id) ?? existingByDedupe.get(item.dedupeKey);
      if (matched) {
        await updateExistingRow(matched.id, item);
      } else {
        toInsertItems.push(item);
      }
    }

    if (toInsertItems.length > 0) {
      const toInsertRows = toInsertItems.map((item) =>
        this.mapToDb({ ...item, orgId }, userId, orgId)
      );
      const { error } = await this.client.from('catalog_items').insert(toInsertRows);
      if (error) {
        const isDuplicate =
          error.code === '23505' ||
          error.message.includes('23505') ||
          error.message.toLowerCase().includes('duplicate key');
        if (!isDuplicate) {
          throw new Error(`Supabase catalog: ${error.message}`);
        }

        // При гонке или рассинхроне кэша дочитываем актуальные строки по dedupe_key и обновляем их
        let lookup = this.client
          .from('catalog_items')
          .select('id, dedupe_key')
          .in(
            'dedupe_key',
            toInsertItems.map((i) => i.dedupeKey)
          );
        lookup = orgId ? lookup.eq('org_id', orgId) : lookup.eq('user_id', userId).is('org_id', null);
        const { data: conflictRows, error: lookupErr } = await lookup;
        if (lookupErr) throw new Error(`Supabase catalog: ${lookupErr.message}`);

        const conflictByDedupe = new Map(
          ((conflictRows ?? []) as { id: string; dedupe_key: string }[]).map((r) => [
            r.dedupe_key,
            r.id,
          ])
        );

        const remainingInsert: DbCatalogRow[] = [];
        for (const item of toInsertItems) {
          const existingId = conflictByDedupe.get(item.dedupeKey);
          if (existingId) {
            await updateExistingRow(existingId, item);
          } else {
            remainingInsert.push(this.mapToDb({ ...item, orgId }, userId, orgId));
          }
        }
        if (remainingInsert.length > 0) {
          const { error: retryErr } = await this.client
            .from('catalog_items')
            .insert(remainingInsert);
          if (retryErr) throw new Error(`Supabase catalog: ${retryErr.message}`);
        }
      }
    }
  }

  async getAllWithMeta(): Promise<LoadCatalogResult> {
    const userId = await getCurrentUserId();
    const orgCtx = getActiveOrgContext();
    const orgId = orgCtx.orgId;
    const cacheScope = userId ? (orgId ? `${userId}__org_${orgId}` : userId) : null;
    try {
      let query = this.client
        .from('catalog_items')
        .select('*')
        .order('usage_count', { ascending: false });

      if (userId) {
        if (orgId) {
          query = query.eq('org_id', orgId);
        } else if (orgCtx.excludeOrgRequests) {
          query = query.eq('user_id', userId).is('org_id', null);
        } else {
          query = query.eq('user_id', userId);
        }
      }

      const { data, error } = await query;

      if (error) throw new Error(error.message);
      const items = ((data ?? []) as DbCatalogRow[]).map((row) => this.mapFromDb(row));
      if (cacheScope) {
        saveOfflineCatalogCache(cacheScope, items);
      }
      return { items, fromOfflineCache: false };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (cacheScope && isCatalogNetworkError(msg)) {
        const cached = readOfflineCatalogCache(cacheScope);
        if (cached) {
          return {
            items: cached.data.map((c) => normalizeCatalogItem(c)),
            fromOfflineCache: true,
            cachedAt: cached.cachedAt,
          };
        }
      }
      throw new Error(`Supabase catalog: ${msg}`);
    }
  }

  async getAll(): Promise<CatalogItem[]> {
    const res = await this.getAllWithMeta();
    return res.items;
  }

  async upsertFromItems(
    items: RequestItem[],
    orderedAt: string = new Date().toISOString()
  ): Promise<CatalogItem[]> {
    const userId = await this.requireUserId();
    const orgId = getActiveOrgContext().orgId;
    const existing = await this.getAll();
    const merged = mergeIntoCatalogList(existing, items, orderedAt);
    await this.saveCatalogRows(merged, existing, userId, orgId);
    return merged.map((m) => ({ ...m, orgId }));
  }

  async update(item: CatalogItem): Promise<CatalogItem> {
    const userId = await this.requireUserId();
    const orgId = item.orgId ?? getActiveOrgContext().orgId;
    const normalizedBase = normalizeCatalogItem({ ...item, orgId });
    const nextDedupeKey = buildCatalogDedupeKey(normalizedBase);
    let normalized: CatalogItem = { ...normalizedBase, dedupeKey: nextDedupeKey };

    const existing = await this.getAll();
    const conflict = existing.find(
      (c) => c.dedupeKey === nextDedupeKey && c.id !== normalized.id
    );

    let remainingExisting = existing;
    if (conflict) {
      normalized = {
        ...normalized,
        usageCount: Math.max(normalized.usageCount, 1) + Math.max(conflict.usageCount, 1),
        totalQuantityOrdered: roundMoney(
          (normalized.totalQuantityOrdered || 0) + (conflict.totalQuantityOrdered || 0)
        ),
        favorite: Boolean(normalized.favorite || conflict.favorite),
      };

      let delQuery = this.client.from('catalog_items').delete().eq('id', conflict.id);
      delQuery = orgId
        ? delQuery.eq('org_id', orgId)
        : delQuery.eq('user_id', userId).is('org_id', null);
      const { error: delErr } = await delQuery;
      if (delErr) throw new Error(`Supabase catalog: ${delErr.message}`);

      remainingExisting = existing.filter((c) => c.id !== conflict.id);
    }

    await this.saveCatalogRows([normalized], remainingExisting, userId, orgId ?? null);
    return normalized;
  }

  async delete(id: string): Promise<void> {
    const userId = await getCurrentUserId();
    if (!userId) throw new Error('Требуется вход в аккаунт');
    const orgId = getActiveOrgContext().orgId;
    let query = this.client.from('catalog_items').delete().eq('id', id);
    query = orgId ? query.eq('org_id', orgId) : query.eq('user_id', userId);
    const { error } = await query;
    if (error) throw new Error(`Supabase catalog: ${error.message}`);
  }

  async syncFromRequests(requests: ProcurementRequest[]): Promise<CatalogItem[]> {
    const userId = await this.requireUserId();
    const orgId = getActiveOrgContext().orgId;
    const existing = await this.getAll();
    const savedMeta = new Map<string, { id: string; favorite: boolean; category: string }>();
    for (const c of existing) {
      savedMeta.set(c.dedupeKey, { id: c.id, favorite: c.favorite, category: c.category });
    }

    let rebuilt: CatalogItem[] = [];
    const sorted = requests
      .slice()
      .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
    for (const req of sorted) {
      rebuilt = mergeIntoCatalogList(rebuilt, req.items, req.createdAt);
    }

    const finalItems = rebuilt.map((item) => {
      const prev = savedMeta.get(item.dedupeKey);
      if (!prev) return { ...item, orgId };
      const category =
        prev.category && prev.category !== 'Прочее' ? prev.category : item.category;
      return { ...item, id: prev.id, orgId, favorite: prev.favorite, category };
    });

    await this.saveCatalogRows(finalItems, existing, userId, orgId);
    return finalItems;
  }

  async autoCategorizeAll(options?: { useAi?: boolean }): Promise<AutoCategorizeResult> {
    const userId = await this.requireUserId();
    const orgId = getActiveOrgContext().orgId;
    const list = await this.getAll();
    const { next, changed, usedAiProvider } = await buildAutoCategorizedCatalog(list, options);

    await this.saveCatalogRows(changed, list, userId, orgId);
    return { items: next, updatedCount: changed.length, usedAiProvider };
  }

  async mergeDuplicates(): Promise<MergeDuplicatesResult> {
    const userId = await this.requireUserId();
    const orgId = getActiveOrgContext().orgId;
    const list = await this.getAll();
    const groups = findCatalogDuplicateGroups(list);
    if (groups.length === 0) {
      return { items: list, mergedCount: 0, groupsMerged: 0 };
    }

    const keepers: CatalogItem[] = [];
    const removedIds: string[] = [];
    const replacementMap = new Map<string, CatalogItem>();

    for (const group of groups) {
      const { keeper, removedIds: ids } = mergeCatalogDuplicateGroup(group);
      keepers.push(keeper);
      replacementMap.set(keeper.id, keeper);
      removedIds.push(...ids);
    }

    if (removedIds.length > 0) {
      let delQuery = this.client
        .from('catalog_items')
        .delete()
        .in('id', removedIds);
      delQuery = orgId ? delQuery.eq('org_id', orgId) : delQuery.eq('user_id', userId);
      const { error: delErr } = await delQuery;
      if (delErr) throw new Error(`Supabase catalog: ${delErr.message}`);
    }

    await this.saveCatalogRows(keepers, list, userId, orgId);

    const removeSet = new Set(removedIds);
    const next = list
      .filter((item) => !removeSet.has(item.id))
      .map((item) => replacementMap.get(item.id) ?? item)
      .sort((a, b) => b.usageCount - a.usageCount);

    return { items: next, mergedCount: removedIds.length, groupsMerged: groups.length };
  }
}

export function createCatalogService(): CatalogAdapter {
  if (supabaseClient) {
    return new SupabaseCatalogAdapter(supabaseClient);
  }
  return new LocalCatalogAdapter();
}

export const catalogService: CatalogAdapter = createCatalogService();
