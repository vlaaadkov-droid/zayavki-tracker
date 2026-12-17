import {
  Check,
  Copy,
  ExternalLink,
  Layers,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { CATALOG_CATEGORIES, countCatalogDuplicates } from '../services/catalogService';
import { sanitizeExternalUrl } from '../utils/urlSecurity';
import type {
  CatalogItem,
  OrganizationSite,
  OrganizationWorkshop,
  RequestItem,
} from '../types/procurement';
import { CatalogItemEditModal } from './CatalogItemEditModal';
import { CustomSelect } from './CustomSelect';
import { createUuid, formatCurrency, formatDate, roundMoney } from '../utils/formatters';

interface CatalogViewProps {
  items: CatalogItem[];
  requestsCount: number;
  sites?: OrganizationSite[];
  workshops?: OrganizationWorkshop[];
  defaultSiteId?: string | null;
  isInOrganization?: boolean;
  onSyncFromRequests: () => Promise<void>;
  onImportFromExcel?: (files: File[]) => Promise<void>;
  onAutoCategorize: () => Promise<void>;
  onMergeDuplicates: () => Promise<void>;
  onUpdateCatalogItem: (item: CatalogItem) => Promise<void>;
  onDeleteCatalogItem: (id: string) => Promise<void>;
  onCreateRequestFromBasket: (payload: {
    title: string;
    items: RequestItem[];
    siteId?: string | null;
    workshopId?: string | null;
  }) => Promise<void>;
  onCopyText: (text: string, label: string) => void;
}

type FrequencyFilter = 'all' | 'frequent' | 'rare' | 'favorite';
type SortMode = 'frequency' | 'recent' | 'price' | 'name';

export function CatalogView({
  items,
  requestsCount,
  sites = [],
  workshops = [],
  defaultSiteId = null,
  isInOrganization = false,
  onSyncFromRequests,
  onImportFromExcel,
  onAutoCategorize,
  onMergeDuplicates,
  onUpdateCatalogItem,
  onDeleteCatalogItem,
  onCreateRequestFromBasket,
  onCopyText,
}: CatalogViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [freqFilter, setFreqFilter] = useState<FrequencyFilter>('all');
  const [sortMode, setSortMode] = useState<SortMode>('frequency');
  const [isSyncing, setIsSyncing] = useState(false);
  const [isCategorizing, setIsCategorizing] = useState(false);
  const [isMerging, setIsMerging] = useState(false);

  const [basket, setBasket] = useState<Record<string, number>>({});
  const [draftTitle, setDraftTitle] = useState('');
  const [basketSiteId, setBasketSiteId] = useState<string>('none');
  const [basketWorkshopId, setBasketWorkshopId] = useState<string>('none');
  const [isCreating, setIsCreating] = useState(false);
  const [editingItem, setEditingItem] = useState<CatalogItem | null>(null);

  const activeSites = useMemo(() => sites.filter((s) => !s.isArchived), [sites]);
  const basketSiteWorkshops = useMemo(
    () => (basketSiteId !== 'none' ? workshops.filter((w) => w.siteId === basketSiteId) : []),
    [basketSiteId, workshops]
  );

  useEffect(() => {
    if (defaultSiteId) {
      setBasketSiteId(defaultSiteId);
    } else if (activeSites.length > 0 && basketSiteId === 'none') {
      setBasketSiteId(activeSites[0].id);
    }
    setBasketWorkshopId('none');
  }, [activeSites, defaultSiteId]);

  const duplicateCount = useMemo(() => countCatalogDuplicates(items), [items]);

  const categoriesPresent = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of items) {
      counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
    }
    return counts;
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];

    const list = items.filter((item) => {
      if (selectedCategory !== 'all' && item.category !== selectedCategory) return false;
      if (freqFilter === 'frequent' && item.usageCount < 2) return false;
      if (freqFilter === 'rare' && item.usageCount !== 1) return false;
      if (freqFilter === 'favorite' && !item.favorite) return false;

      if (tokens.length > 0) {
        const hay = [
          item.name,
          item.specs,
          item.model,
          item.manufacturer,
          item.article,
          item.category,
        ]
          .join(' ')
          .toLowerCase();
        if (!tokens.every((t) => hay.includes(t))) return false;
      }

      return true;
    });

    list.sort((a, b) => {
      switch (sortMode) {
        case 'recent':
          return Date.parse(b.lastOrderedAt) - Date.parse(a.lastOrderedAt);
        case 'price':
          return b.lastPrice - a.lastPrice;
        case 'name':
          return a.name.localeCompare(b.name, 'ru');
        case 'frequency':
        default:
          return b.usageCount - a.usageCount || b.totalQuantityOrdered - a.totalQuantityOrdered;
      }
    });

    return list;
  }, [freqFilter, items, searchQuery, selectedCategory, sortMode]);

  const basketEntries = useMemo(() => {
    const res: { catalogItem: CatalogItem; quantity: number }[] = [];
    for (const [id, qty] of Object.entries(basket)) {
      const found = items.find((i) => i.id === id);
      if (found && qty > 0) {
        res.push({ catalogItem: found, quantity: qty });
      }
    }
    return res;
  }, [basket, items]);

  const basketEstimatedSum = useMemo(
    () =>
      roundMoney(
        basketEntries.reduce(
          (acc, entry) => acc + entry.catalogItem.lastPrice * entry.quantity,
          0
        )
      ),
    [basketEntries]
  );

  const toggleBasketItem = (item: CatalogItem) => {
    setBasket((prev) => {
      const next = { ...prev };
      if (next[item.id]) {
        delete next[item.id];
      } else {
        next[item.id] = 1;
      }
      return next;
    });
  };

  const handleBuildRequest = async () => {
    if (basketEntries.length === 0) return;
    const title =
      draftTitle.trim() ||
      `Заявка из каталога (${new Date().toLocaleDateString('ru-RU')})`;

    const builtItems: RequestItem[] = basketEntries.map(({ catalogItem, quantity }) => ({
      id: createUuid(),
      section: catalogItem.category,
      name: catalogItem.name,
      specs: catalogItem.specs,
      model: catalogItem.model,
      manufacturer: catalogItem.manufacturer,
      unit: catalogItem.unit || 'шт',
      quantity,
      article: catalogItem.article,
      link: catalogItem.link,
      price: catalogItem.lastPrice,
      sum: roundMoney(catalogItem.lastPrice * quantity),
      priority: catalogItem.priority || 'Обычный',
      received: false,
    }));

    setIsCreating(true);
    try {
      await onCreateRequestFromBasket({
        title,
        items: builtItems,
        ...(isInOrganization && activeSites.length > 0
          ? {
              siteId: basketSiteId === 'none' ? null : basketSiteId,
              workshopId: basketWorkshopId === 'none' ? null : basketWorkshopId,
            }
          : {}),
      });
      setBasket({});
      setDraftTitle('');
    } finally {
      setIsCreating(false);
    }
  };

  const handleSync = async () => {
    setIsSyncing(true);
    try {
      await onSyncFromRequests();
    } finally {
      setIsSyncing(false);
    }
  };

  const handleAutoCategorize = async () => {
    setIsCategorizing(true);
    try {
      await onAutoCategorize();
    } finally {
      setIsCategorizing(false);
    }
  };

  const handleMergeDuplicates = async () => {
    setIsMerging(true);
    try {
      await onMergeDuplicates();
    } finally {
      setIsMerging(false);
    }
  };

  const [isImportingExcel, setIsImportingExcel] = useState(false);

  const handleExcelFilesChange = async (files: FileList | null) => {
    if (!files || files.length === 0 || !onImportFromExcel) return;
    setIsImportingExcel(true);
    try {
      await onImportFromExcel(Array.from(files));
    } finally {
      setIsImportingExcel(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Панель управления каталогом */}
      <div className="ios-card rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
              База закупаемых позиций ({items.length})
            </h2>
            <p className="text-[13px] text-[#475569] dark:text-[#CBD5E1]">
              Автоматически пополняется из импортируемых Excel-заявок. Отмечайте позиции для быстрой сборки новой заявки.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onImportFromExcel && (
              <label className="ios-pill-btn inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-[#0062CC]/30 bg-[#0062CC]/10 px-3.5 text-xs font-medium text-[#0062CC] transition hover:bg-[#0062CC]/15 dark:border-[#0A84FF]/35 dark:bg-[#0A84FF]/15 dark:text-[#64D2FF] dark:hover:bg-[#0A84FF]/25">
                <input
                  type="file"
                  accept=".xlsx,.xls"
                  multiple
                  disabled={isImportingExcel}
                  onChange={(e) => {
                    void handleExcelFilesChange(e.target.files);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
                <span>{isImportingExcel ? 'Импорт...' : 'Импорт из Excel'}</span>
              </label>
            )}
            <button
              type="button"
              disabled={isMerging || duplicateCount === 0}
              onClick={() => void handleMergeDuplicates()}
              title={
                duplicateCount > 0
                  ? `Найдено повторяющихся позиций: ${duplicateCount}`
                  : 'Дубликатов не обнаружено'
              }
              className={`ios-pill-btn inline-flex h-8 items-center justify-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition disabled:opacity-45 ${
                duplicateCount > 0
                  ? 'border-[#FF9500]/40 bg-[#FF9500]/12 text-[#B25000] hover:bg-[#FF9500]/20 dark:border-[#FF9F0A]/40 dark:bg-[#FF9F0A]/15 dark:text-[#FFB340]'
                  : 'border-slate-900/[0.12] bg-slate-900/[0.04] text-[#1C1C1E] hover:bg-slate-900/[0.08] dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              <span>
                {isMerging
                  ? 'Объединяем...'
                  : duplicateCount > 0
                    ? `Объединить дубли (${duplicateCount})`
                    : 'Дубликатов нет'}
              </span>
            </button>

            <button
              type="button"
              disabled={isCategorizing || items.length === 0}
              onClick={() => void handleAutoCategorize()}
              className="ios-pill-btn inline-flex h-8 items-center justify-center gap-1.5 rounded-full border border-slate-900/[0.12] bg-slate-900/[0.04] px-3.5 text-xs font-medium text-[#1C1C1E] transition hover:bg-slate-900/[0.08] disabled:opacity-45 dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
            >
              <Sparkles className={`h-3.5 w-3.5 text-[#0062CC] dark:text-[#64D2FF] ${isCategorizing ? 'animate-pulse' : ''}`} />
              <span>{isCategorizing ? 'Определяем...' : 'Автокатегории'}</span>
            </button>

            <button
              type="button"
              disabled={isSyncing || requestsCount === 0}
              onClick={() => void handleSync()}
              className="ios-pill-btn inline-flex h-8 items-center justify-center gap-1.5 rounded-full border border-slate-900/[0.12] bg-slate-900/[0.04] px-3.5 text-xs font-medium text-[#1C1C1E] transition hover:bg-slate-900/[0.08] disabled:opacity-45 dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>Синхронизировать из заявок</span>
            </button>
          </div>
        </div>

        {/* Поиск + фильтр частоты + сортировка */}
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#475569] dark:text-[#94A3B8]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Поиск по названию, модели, артикулу..."
              className="h-9 w-full rounded-full border border-slate-900/[0.18] bg-white pr-8 pl-9 text-[13px] text-[#0F172A] shadow-xs placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-white/[0.07] dark:text-[#F5F5F7] dark:focus:border-[#0066D6]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-full p-0.5 text-[#475569] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F5F5F7]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-full border border-slate-900/[0.16] bg-[#E2E8F0] p-1 dark:border-white/[0.1] dark:bg-white/[0.07]">
              {(
                [
                  { id: 'all', label: 'Все' },
                  { id: 'frequent', label: 'Частые (2+)' },
                  { id: 'rare', label: 'Редкие (1)' },
                  { id: 'favorite', label: 'Избранные' },
                ] as { id: FrequencyFilter; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFreqFilter(tab.id)}
                  className={`rounded-full px-3 py-1 text-xs transition ${
                    freqFilter === tab.id
                      ? 'bg-white font-semibold text-[#0F172A] shadow-sm dark:bg-white/[0.16] dark:text-[#F5F5F7]'
                      : 'font-medium text-[#334155] hover:text-[#0F172A] dark:text-[#CBD5E1] dark:hover:text-[#F5F5F7]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <CustomSelect<SortMode>
              value={sortMode}
              onChange={setSortMode}
              ariaLabel="Сортировка каталога"
              variant="pill"
              align="right"
              className="flex items-center"
              buttonClassName="min-w-[152px]"
              options={[
                { value: 'frequency', label: 'Сначала частые' },
                { value: 'recent', label: 'Сначала недавние' },
                { value: 'price', label: 'По цене' },
                { value: 'name', label: 'По алфавиту' },
              ]}
            />
          </div>
        </div>

        {/* Категории */}
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedCategory('all')}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
              selectedCategory === 'all'
                ? 'ios-btn-blue border-transparent'
                : 'border-slate-300 bg-slate-100 text-[#334155] hover:bg-slate-200 hover:text-[#0F172A] dark:border-white/[0.1] dark:bg-white/[0.05] dark:text-[#CBD5E1] dark:hover:bg-white/[0.12] dark:hover:text-[#F5F5F7]'
            }`}
          >
            Все категории ({items.length})
          </button>
          {CATALOG_CATEGORIES.map((cat) => {
            const count = categoriesPresent.get(cat) ?? 0;
            if (count === 0 && selectedCategory !== cat) return null;
            const selected = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(selected ? 'all' : cat)}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                  selected
                    ? 'ios-btn-blue border-transparent'
                    : 'border-slate-300 bg-slate-100 text-[#334155] hover:bg-slate-200 hover:text-[#0F172A] dark:border-white/[0.1] dark:bg-white/[0.05] dark:text-[#CBD5E1] dark:hover:bg-white/[0.12] dark:hover:text-[#F5F5F7]'
                }`}
              >
                {cat} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {/* Список позиций каталога */}
      {filteredItems.length === 0 ? (
        <div className="ios-card rounded-2xl p-8 text-center">
          <p className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
            {items.length === 0
              ? 'База позиций пока пуста'
              : 'По выбранным фильтрам ничего не найдено'}
          </p>
          <p className="mt-1 text-[13px] text-[#475569] dark:text-[#CBD5E1]">
            {items.length === 0
              ? 'Импортируйте Excel-файл или нажмите «Синхронизировать из заявок», чтобы наполнить базу из уже загруженных заявок.'
              : 'Измените поисковый запрос или выберите другую категорию.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
          {filteredItems.map((item) => {
            const qtyInBasket = basket[item.id] ?? 0;
            const inBasket = qtyInBasket > 0;

            return (
              <div
                key={item.id}
                className={`ios-card flex flex-col justify-between gap-2.5 rounded-2xl p-3.5 transition ${
                  inBasket
                    ? '!border-[#0062CC] ring-2 ring-[#0062CC]/20 dark:!border-[#0066D6] dark:ring-[#0066D6]/25'
                    : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <CustomSelect
                        value={item.category}
                        onChange={(nextCategory) =>
                          void onUpdateCatalogItem({ ...item, category: nextCategory })
                        }
                        ariaLabel={`Категория для ${item.name}`}
                        variant="compact"
                        align="left"
                        className="inline-flex items-center"
                        options={CATALOG_CATEGORIES.map((c) => ({
                          value: c,
                          label: c,
                        }))}
                      />

                      <span
                        className={`inline-flex h-7 items-center rounded-full px-2.5 text-xs font-medium tabular-nums ${
                          item.usageCount >= 2
                            ? 'bg-[#34C759]/14 text-[#248A3D] dark:bg-[#30D158]/20 dark:text-[#30D158]'
                            : 'bg-black/[0.045] text-[#475569] dark:bg-white/[0.08] dark:text-[#CBD5E1]'
                        }`}
                      >
                        Заказано: {item.usageCount} раз · {item.totalQuantityOrdered} {item.unit}
                      </span>
                    </div>

                    <h3 className="mt-1.5 text-sm font-semibold leading-snug text-[#1C1C1E] dark:text-[#F5F5F7]">
                      {item.name}
                    </h3>

                    {(item.specs || item.model || item.manufacturer) && (
                      <p className="mt-0.5 text-[13px] text-[#475569] dark:text-[#CBD5E1]">
                        {[item.model, item.manufacturer, item.specs].filter(Boolean).join(' · ')}
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        void onUpdateCatalogItem({ ...item, favorite: !item.favorite })
                      }
                      aria-label={item.favorite ? 'Убрать из избранного' : 'В избранное'}
                      className={`rounded-full p-1.5 transition ${
                        item.favorite
                          ? 'text-[#FF9500] dark:text-[#FF9F0A]'
                          : 'text-[#475569] dark:text-[#CBD5E1] hover:text-[#1C1C1E] dark:hover:text-[#F5F5F7]'
                      }`}
                    >
                      <Star className={`h-4 w-4 ${item.favorite ? 'fill-current' : ''}`} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingItem(item)}
                      aria-label={`Редактировать ${item.name}`}
                      title="Редактировать позицию"
                      className="rounded-full p-1.5 text-[#475569] transition hover:bg-black/[0.05] hover:text-[#0062CC] dark:text-[#CBD5E1] dark:hover:bg-white/[0.1] dark:hover:text-[#60A5FA]"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeleteCatalogItem(item.id)}
                      aria-label={`Удалить ${item.name} из каталога`}
                      className="rounded-full p-1.5 text-[#475569] dark:text-[#CBD5E1] hover:text-[#FF3B30]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-black/[0.06] pt-2.5 text-xs dark:border-white/[0.08]">
                  <div className="flex flex-wrap items-center gap-2">
                    {item.article && (
                      <button
                        type="button"
                        onClick={() => onCopyText(item.article, 'Артикул')}
                        className="inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-black/[0.03] px-2 py-0.5 font-mono text-xs text-[#1C1C1E] hover:bg-black/[0.07] dark:hover:bg-white/[0.14] dark:border-white/[0.1] dark:bg-white/[0.07] dark:text-[#F5F5F7]"
                      >
                        <span>{item.article}</span>
                        <Copy className="h-3 w-3 opacity-55" />
                      </button>
                    )}
                    {sanitizeExternalUrl(item.link) && (
                      <a
                        href={sanitizeExternalUrl(item.link)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="ios-btn-blue inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs"
                      >
                        <ExternalLink className="h-3 w-3" />
                        <span>Магазин</span>
                      </a>
                    )}
                    <span className="font-mono text-xs font-semibold tabular-nums text-[#1C1C1E] dark:text-[#F5F5F7]">
                      {item.lastPrice > 0 ? formatCurrency(item.lastPrice) : 'Цена —'}
                    </span>
                    {item.lastPrice > 0 &&
                      item.previousPrice !== undefined &&
                      item.previousPrice > 0 &&
                      item.previousPrice !== item.lastPrice && (() => {
                        const diffPct = Math.round(
                          ((item.lastPrice - item.previousPrice) / item.previousPrice) * 100
                        );
                        const isUp = diffPct > 0;
                        return (
                          <span
                            title={`Предыдущая цена: ${formatCurrency(item.previousPrice)}`}
                            className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 font-mono text-xs font-semibold tabular-nums ${
                              isUp
                                ? 'bg-[#FF3B30]/12 text-[#D70015] dark:bg-[#FF453A]/18 dark:text-[#FF6961]'
                                : 'bg-[#34C759]/12 text-[#1B7A34] dark:bg-[#30D158]/18 dark:text-[#30D158]'
                            }`}
                          >
                            <span>{isUp ? `+${diffPct}%` : `${diffPct}%`}</span>
                            <span className="font-normal opacity-75">
                              (было {formatCurrency(item.previousPrice)})
                            </span>
                          </span>
                        );
                      })()}
                    <span className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                      {formatDate(item.lastOrderedAt)}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {inBasket && (
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min="0.01"
                          step="any"
                          value={qtyInBasket}
                          onChange={(e) => {
                            const nextVal = Math.max(
                              0,
                              Number.parseFloat(e.target.value) || 0
                            );
                            setBasket((prev) => ({ ...prev, [item.id]: nextVal }));
                          }}
                          aria-label={`Количество для ${item.name}`}
                          className="w-16 rounded-full border border-black/[0.12] bg-white px-2.5 py-1 text-center font-mono text-xs text-[#1C1C1E] dark:border-white/[0.15] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                        />
                        <span className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                          {item.unit}
                        </span>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => toggleBasketItem(item)}
                      className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium transition ${
                        inBasket
                          ? 'border border-[#34C759]/40 bg-[#34C759]/14 text-[#248A3D] dark:border-[#30D158]/40 dark:bg-[#30D158]/20 dark:text-[#30D158]'
                          : 'ios-btn-blue'
                      }`}
                    >
                      {inBasket ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                      <span>{inBasket ? 'В заявке' : 'В заявку'}</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Плавающая корзина сборки новой заявки */}
      {basketEntries.length > 0 && (
        <div className="ios-sheet safe-bottom sticky bottom-[calc(0.75rem+env(safe-area-inset-bottom,0px))] z-20 flex flex-col gap-2.5 rounded-3xl p-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="ios-btn-blue flex h-9 w-9 shrink-0 items-center justify-center rounded-full">
              <ShoppingBag className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                Выбрано позиций: {basketEntries.length} · ~{formatCurrency(basketEstimatedSum)}
              </div>
              <div className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                Заявка создастся со всеми артикулами и ссылками
              </div>
            </div>
          </div>

          <div className="flex flex-1 flex-wrap items-center gap-2 sm:max-w-xl sm:justify-end">
            {isInOrganization && activeSites.length > 0 && (
              <>
                <CustomSelect<string>
                  value={basketSiteId}
                  onChange={(nextSite) => {
                    setBasketSiteId(nextSite);
                    setBasketWorkshopId('none');
                  }}
                  ariaLabel="Площадка для заявки"
                  variant="pill"
                  options={[
                    { value: 'none', label: 'Без площадки' },
                    ...activeSites.map((s) => ({ value: s.id, label: s.name })),
                  ]}
                />
                {basketSiteWorkshops.length > 0 && (
                  <CustomSelect<string>
                    value={basketWorkshopId}
                    onChange={setBasketWorkshopId}
                    ariaLabel="Цех для заявки"
                    variant="pill"
                    options={[
                      { value: 'none', label: 'Без цеха' },
                      ...basketSiteWorkshops.map((w) => ({ value: w.id, label: w.name })),
                    ]}
                  />
                )}
              </>
            )}
            <input
              type="text"
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              placeholder="Название заявки (напр. Цех 2 — кабель и автоматы)"
              className="min-w-[200px] flex-1 rounded-full border border-black/[0.08] bg-white px-3.5 py-1.5 text-[13px] text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
            />
            <button
              type="button"
              onClick={() => setBasket({})}
              className="rounded-full border border-black/[0.08] bg-black/[0.04] px-3 py-1.5 text-xs font-medium text-[#475569] hover:text-[#1C1C1E] dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#CBD5E1]"
            >
              Очистить
            </button>
            <button
              type="button"
              disabled={isCreating}
              onClick={() => void handleBuildRequest()}
              className="ios-btn-blue rounded-full px-4 py-1.5 text-[13px] disabled:opacity-50"
            >
              {isCreating ? 'Создаём...' : 'Сформировать заявку'}
            </button>
          </div>
        </div>
      )}
      <CatalogItemEditModal
        item={editingItem}
        onClose={() => setEditingItem(null)}
        onSave={async (updated) => {
          await onUpdateCatalogItem(updated);
        }}
      />
    </div>
  );
}
