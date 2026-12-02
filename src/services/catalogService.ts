import type { SupabaseClient } from '@supabase/supabase-js';
import type { CatalogItem, ProcurementRequest, RequestItem } from '../types/procurement';
import { createUuid, roundMoney } from '../utils/formatters';
import { classifyCatalogItemsWithAi, hasAnyAiApiKey, type AiProvider } from './aiEmailService';
import { readOfflineCatalogCache, saveOfflineCatalogCache } from './offlineCache';
import { getCurrentUserId, supabaseClient } from './supabaseClient';

export const CATALOG_STORAGE_KEY = 'procurement_catalog_v1';

export const CATALOG_CATEGORIES = [
  'Кабели',
  'Автоматы и защита',
  'Электрика и свет',
  'Щиты и коробки',
  'Датчики и автоматика',
  'Оборудование',
  'Крепёж',
  'Инструмент',
  'Расходники',
  'Прочее',
] as const;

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

function matchCategoryFromText(text: string): string | null {
  const normalized = text.trim().toLowerCase();
  if (!normalized) return null;

  if (/(кабел|провод|ввг|кввг|пвс|пугв|пв-?3|шввп|сип-?\d|витая пара|utp|ftp|коаксиал|патч-?корд)/i.test(normalized)) {
    return 'Кабели';
  }
  if (/(датчик|блок управления|блок питания|блок розжиг|плк|контроллер|преобразовател|частотн|энкодер|терморегулятор|термостат|гигростат|таймер|регулятор\s+(температур|скорост|мощност|давлен)|модул[ья]\s+(управлен|ввод|вывод|расширен|связи)|автоматик|клапан|сервопривод|электропривод|плата|платы|электрод\s+(розжиг|ионизац)|трансформатор\s+розжиг)/i.test(normalized)) {
    return 'Датчики и автоматика';
  }
  if (/(автоматическ[а-яё]*\s+выключател|выключател[а-яё]*\s+автоматическ|автомат(?![а-яё])|(?:^|[^а-яё])узо(?=$|[^а-яё])|дифавтомат|авдт|контактор|реле|пускател|предохранител|рубильник|разъединител|узип|ограничитель\s+перенапряж|варистор)/i.test(normalized)) {
    return 'Автоматы и защита';
  }
  if (/(розетк|вилк[аиуе]|разъ[её]м|удлинител|колодк|подрозетник|рамк[аиу]|выключател|переключател|диммер|патрон|ламп|светильник|прожектор|светодиод|\bled\b|конденсатор|cd60|cbb60|cbb61)/i.test(normalized)) {
    return 'Электрика и свет';
  }
  if (/(газорегулятор|теплогенератор|горелк|флюгер|заслонк|жалюзи|приточн|(?:^|[^а-яё])ибп(?=$|[^а-яё])|\bups\b|бесперебойн|стабилизатор|вентилятор|насос|электродвигател|двигател|мотор|компрессор|редуктор|трансформатор|обогревател|конвектор|калорифер|генератор|аккумулятор|(?:^|[^а-яё])акб(?=$|[^а-яё])|оборудован)/i.test(normalized)) {
    return 'Оборудование';
  }
  if (/(коробк|распаечн|щит(?=$|[^а-яё]|ов|ок|к[аи])|шкаф|бокс|корпус|дин-?рейк|din-?рейк|сальник|клемм|шин[аы]\s+(нулев|заземл|соединит|pe|n)|кабель-?канал|гофр|труб[аы]\s+(пнд|пвх|гладк)|металлорукав|лоток|заглушк)/i.test(normalized)) {
    return 'Щиты и коробки';
  }
  if (/(анкер|болт|гайк|шайб|саморез|дюбел|винт|шпильк|хомут|креп[её]ж|стяжк|скоб[аы]|кронштейн|перфолент|профил|гвозд|закл[её]п|трос|талреп|карабин|рым)/i.test(normalized)) {
    return 'Крепёж';
  }
  if (/(перфоратор|дрель|шурупов|болгарк|(?:^|[^а-яё])ушм(?=$|[^а-яё])|ключ\s+(гаечн|разводн|рожков|накидн|шестигран|динамометр)|отв[её]рт|плоскогуб|пассатиж|бокорез|кусачк|стриппер|кримпер|обжим|клещи|инструмент|тестер|мультиметр|уровень|рулетк|паяльник)/i.test(normalized)) {
    return 'Инструмент';
  }
  if (/((?:^|[^а-яё])бур(?:ы|ов|а|у|ом|е)?(?=$|[^а-яё])|сверл|диск\s+(отрезн|шлифов|алмаз)|изолент|герметик|перчатк|расходн|наконечник|ншви|гильз|термоусад|кембрик|припой|флюс|смазк|wd-?40|очистител|фильтр|скотч|лент[аы]\s+(маляр|армир|фум)|маркер|батарейк|салфетк)/i.test(normalized)) {
    return 'Расходники';
  }
  if (/(cyberpower|ermaf)/i.test(normalized)) {
    return 'Оборудование';
  }
  return null;
}

export function inferCatalogCategory(
  name: string,
  section = '',
  specs = '',
  model = '',
  manufacturer = ''
): string {
  const fromItem = matchCategoryFromText(`${name} ${specs} ${model} ${manufacturer}`);
  if (fromItem) return fromItem;

  const cleanSection = section.trim();
  if (cleanSection) {
    const exact = CATALOG_CATEGORIES.find((c) => c.toLowerCase() === cleanSection.toLowerCase());
    if (exact) return exact;
    const fromSection = matchCategoryFromText(cleanSection);
    if (fromSection) return fromSection;
  }
  return 'Прочее';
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
    category: raw.category || 'Прочее',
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
      item.manufacturer
    );

    if (prev) {
      const isNewer = Date.parse(orderedAt) >= Date.parse(prev.lastOrderedAt);
      const nextCategory =
        !prev.category || prev.category === 'Прочее' ? inferredCategory : prev.category;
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

  if (options?.useAi !== false && list.length > 0 && hasAnyAiApiKey()) {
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
            item.manufacturer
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
    const normalized = normalizeCatalogItem(item);
    const list = readLocalCatalog();
    const idx = list.findIndex((c) => c.id === normalized.id);
    if (idx >= 0) {
      list[idx] = normalized;
    } else {
      list.unshift(normalized);
    }
    writeLocalCatalog(list);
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

  private mapToDb(item: CatalogItem, userId: string): DbCatalogRow {
    return {
      id: item.id,
      user_id: userId,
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

  async getAllWithMeta(): Promise<LoadCatalogResult> {
    const userId = await getCurrentUserId();
    try {
      const { data, error } = await this.client
        .from('catalog_items')
        .select('*')
        .order('usage_count', { ascending: false });

      if (error) throw new Error(error.message);
      const items = ((data ?? []) as DbCatalogRow[]).map((row) => this.mapFromDb(row));
      if (userId) {
        saveOfflineCatalogCache(userId, items);
      }
      return { items, fromOfflineCache: false };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (userId && isCatalogNetworkError(msg)) {
        const cached = readOfflineCatalogCache(userId);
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
    const existing = await this.getAll();
    const merged = mergeIntoCatalogList(existing, items, orderedAt);
    if (merged.length > 0) {
      const { error } = await this.client
        .from('catalog_items')
        .upsert(merged.map((m) => this.mapToDb(m, userId)), {
          onConflict: 'user_id,dedupe_key',
        });
      if (error) throw new Error(`Supabase catalog: ${error.message}`);
    }
    return merged;
  }

  async update(item: CatalogItem): Promise<CatalogItem> {
    const userId = await this.requireUserId();
    const normalized = normalizeCatalogItem(item);
    const { error } = await this.client
      .from('catalog_items')
      .upsert(this.mapToDb(normalized, userId), {
        onConflict: 'user_id,dedupe_key',
      });
    if (error) throw new Error(`Supabase catalog: ${error.message}`);
    return normalized;
  }

  async delete(id: string): Promise<void> {
    const userId = await this.requireUserId();
    const { error } = await this.client
      .from('catalog_items')
      .delete()
      .eq('id', id)
      .eq('user_id', userId);
    if (error) throw new Error(`Supabase catalog: ${error.message}`);
  }

  async syncFromRequests(requests: ProcurementRequest[]): Promise<CatalogItem[]> {
    const userId = await this.requireUserId();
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
      if (!prev) return item;
      const category =
        prev.category && prev.category !== 'Прочее' ? prev.category : item.category;
      return { ...item, id: prev.id, favorite: prev.favorite, category };
    });

    if (finalItems.length > 0) {
      const { error } = await this.client
        .from('catalog_items')
        .upsert(finalItems.map((m) => this.mapToDb(m, userId)), {
          onConflict: 'user_id,dedupe_key',
        });
      if (error) throw new Error(`Supabase catalog: ${error.message}`);
    }
    return finalItems;
  }

  async autoCategorizeAll(options?: { useAi?: boolean }): Promise<AutoCategorizeResult> {
    const userId = await this.requireUserId();
    const list = await this.getAll();
    const { next, changed, usedAiProvider } = await buildAutoCategorizedCatalog(list, options);

    if (changed.length > 0) {
      const { error } = await this.client
        .from('catalog_items')
        .upsert(changed.map((m) => this.mapToDb(m, userId)), {
          onConflict: 'user_id,dedupe_key',
        });
      if (error) throw new Error(`Supabase catalog: ${error.message}`);
    }
    return { items: next, updatedCount: changed.length, usedAiProvider };
  }

  async mergeDuplicates(): Promise<MergeDuplicatesResult> {
    const userId = await this.requireUserId();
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
      const { error: delErr } = await this.client
        .from('catalog_items')
        .delete()
        .in('id', removedIds)
        .eq('user_id', userId);
      if (delErr) throw new Error(`Supabase catalog: ${delErr.message}`);
    }

    if (keepers.length > 0) {
      const { error: upErr } = await this.client
        .from('catalog_items')
        .upsert(keepers.map((k) => this.mapToDb(k, userId)), {
          onConflict: 'user_id,dedupe_key',
        });
      if (upErr) throw new Error(`Supabase catalog: ${upErr.message}`);
    }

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
