import { Columns3, LayoutList, Search, X } from 'lucide-react';
import { REQUEST_URGENCY_ORDER, URGENCY_META } from '../constants/organization';
import { getStatusMeta, STATUS_ORDER } from '../constants/statuses';
import { useWorkspacePrefs } from '../contexts/WorkspacePrefsContext';
import type {
  ListTab,
  OrganizationSite,
  OrganizationWorkshop,
  RequestStatus,
  RequestUrgency,
} from '../types/procurement';
import { CustomSelect } from './CustomSelect';

export type BuyerQueueFilter = 'all' | 'unassigned' | 'mine';
export type RequestsViewMode = 'table' | 'stages';

interface FilterBarProps {
  activeTab: ListTab;
  onTabChange: (tab: ListTab) => void;
  viewMode?: RequestsViewMode;
  onViewModeChange?: (mode: RequestsViewMode) => void;
  activeCount: number;
  archiveCount: number;
  allCount: number;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  statusFilter: RequestStatus | 'all';
  onStatusFilterChange: (status: RequestStatus | 'all') => void;
  sites?: OrganizationSite[];
  siteFilter?: string;
  onSiteFilterChange?: (siteId: string) => void;
  workshops?: OrganizationWorkshop[];
  workshopFilter?: string;
  onWorkshopFilterChange?: (workshopId: string) => void;
  urgencyFilter?: RequestUrgency | 'all';
  onUrgencyFilterChange?: (urgency: RequestUrgency | 'all') => void;
  showBuyerFilter?: boolean;
  buyerFilter?: BuyerQueueFilter;
  onBuyerFilterChange?: (filter: BuyerQueueFilter) => void;
  isInOrganization?: boolean;
}

export function FilterBar({
  activeTab,
  onTabChange,
  viewMode,
  onViewModeChange,
  activeCount,
  archiveCount,
  allCount,
  searchQuery,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  sites = [],
  siteFilter = 'all',
  onSiteFilterChange,
  workshops = [],
  workshopFilter = 'all',
  onWorkshopFilterChange,
  urgencyFilter = 'all',
  onUrgencyFilterChange,
  showBuyerFilter = false,
  buyerFilter = 'all',
  onBuyerFilterChange,
  isInOrganization = false,
}: FilterBarProps) {
  const prefs = useWorkspacePrefs();
  const tabs: { id: ListTab; label: string; count: number }[] = [
    { id: 'active', label: 'Активные', count: activeCount },
    { id: 'archive', label: 'Архив', count: archiveCount },
    { id: 'all', label: 'Все', count: allCount },
  ];

  const isGlobalSearch = searchQuery.trim().length > 0;
  const activeSites = sites.filter((s) => !s.isArchived);
  const filteredWorkshops =
    siteFilter !== 'all'
      ? workshops.filter((w) => w.siteId === siteFilter)
      : workshops;
  const hasOrgFilters =
    activeSites.length > 0 ||
    filteredWorkshops.length > 0 ||
    showBuyerFilter ||
    Boolean(onUrgencyFilterChange);

  return (
    <div className="space-y-2.5">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex h-10 items-center rounded-full border border-[#2563EB]/[0.18] bg-[#E3EEFD] p-1 dark:border-white/[0.12] dark:bg-white/[0.08]">
            {tabs.map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onTabChange(tab.id)}
                  className={`ios-pill-btn inline-flex h-8 items-center justify-center gap-1.5 rounded-full px-3.5 text-xs sm:text-[13px] transition ${
                    selected
                      ? 'bg-white font-semibold text-[#0F172A] shadow-sm ring-1 ring-slate-900/[0.08] dark:bg-white/[0.16] dark:text-[#F5F5F7] dark:ring-0'
                      : 'font-medium text-[#334155] hover:text-[#0F172A] dark:text-[#CBD5E1] dark:hover:text-[#F5F5F7]'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="font-mono text-xs opacity-75 tabular-nums">
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          {viewMode && onViewModeChange && (
            <div
              className="inline-flex h-10 items-center rounded-full border border-[#2563EB]/[0.18] bg-[#E3EEFD] p-1 dark:border-white/[0.12] dark:bg-white/[0.08]"
              role="group"
              aria-label="Вид списка заявок"
            >
              <button
                type="button"
                onClick={() => onViewModeChange('table')}
                className={`ios-pill-btn inline-flex h-8 items-center justify-center gap-1.5 rounded-full px-3 text-xs sm:text-[13px] transition ${
                  viewMode === 'table'
                    ? 'bg-white font-semibold text-[#0F172A] shadow-sm ring-1 ring-slate-900/[0.08] dark:bg-white/[0.16] dark:text-[#F5F5F7] dark:ring-0'
                    : 'font-medium text-[#334155] hover:text-[#0F172A] dark:text-[#CBD5E1] dark:hover:text-[#F5F5F7]'
                }`}
              >
                <LayoutList className="h-3.5 w-3.5" />
                <span>Таблица</span>
              </button>
              <button
                type="button"
                onClick={() => onViewModeChange('stages')}
                className={`ios-pill-btn inline-flex h-8 items-center justify-center gap-1.5 rounded-full px-3 text-xs sm:text-[13px] transition ${
                  viewMode === 'stages'
                    ? 'bg-white font-semibold text-[#0F172A] shadow-sm ring-1 ring-slate-900/[0.08] dark:bg-white/[0.16] dark:text-[#F5F5F7] dark:ring-0'
                    : 'font-medium text-[#334155] hover:text-[#0F172A] dark:text-[#CBD5E1] dark:hover:text-[#F5F5F7]'
                }`}
              >
                <Columns3 className="h-3.5 w-3.5" />
                <span>Этапы</span>
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-1 flex-col gap-2 sm:max-w-2xl sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#475569] dark:text-[#94A3B8]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Поиск по заявкам, счёту, артикулу..."
              className="h-9 md:h-10 w-full rounded-full border border-slate-900/[0.18] bg-white pr-8 pl-9.5 text-[13px] text-[#0F172A] shadow-xs placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-white/[0.07] dark:text-[#F5F5F7] dark:focus:border-[#0A84FF]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label="Очистить поиск"
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-full p-0.5 text-[#475569] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F5F5F7]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <CustomSelect<RequestStatus | 'all'>
            value={statusFilter}
            onChange={onStatusFilterChange}
            ariaLabel="Фильтр по статусу"
            variant="pill"
            align="right"
            className="flex w-full items-center sm:w-auto"
            buttonClassName="w-full sm:w-auto sm:min-w-[152px]"
            options={[
              { value: 'all', label: 'Все статусы' },
              ...STATUS_ORDER.map((status) => ({
                value: status,
                label: getStatusMeta(status, prefs, isInOrganization).label,
              })),
            ]}
          />
        </div>

        {isGlobalSearch && (
          <span className="text-xs font-medium text-[#007AFF] dark:text-[#0A84FF]">
            Сквозной поиск по всем заявкам (включая архив)
          </span>
        )}
      </div>

      {hasOrgFilters && (
        <div className="flex flex-wrap items-center gap-2">
          {activeSites.length > 0 && onSiteFilterChange && (
            <CustomSelect<string>
              value={siteFilter}
              onChange={onSiteFilterChange}
              ariaLabel="Фильтр по площадке"
              variant="pill"
              options={[
                { value: 'all', label: 'Все площадки' },
                ...activeSites.map((s) => ({
                  value: s.id,
                  label: s.name,
                })),
              ]}
            />
          )}

          {filteredWorkshops.length > 0 && onWorkshopFilterChange && (
            <CustomSelect<string>
              value={workshopFilter}
              onChange={onWorkshopFilterChange}
              ariaLabel="Фильтр по цеху"
              variant="pill"
              options={[
                { value: 'all', label: 'Все цехи' },
                ...filteredWorkshops.map((w) => ({
                  value: w.id,
                  label: w.name,
                })),
              ]}
            />
          )}

          {onUrgencyFilterChange && (
            <CustomSelect<RequestUrgency | 'all'>
              value={urgencyFilter}
              onChange={onUrgencyFilterChange}
              ariaLabel="Фильтр по срочности"
              variant="pill"
              options={[
                { value: 'all', label: 'Любая срочность' },
                ...REQUEST_URGENCY_ORDER.map((u) => ({
                  value: u,
                  label: URGENCY_META[u].shortLabel,
                })),
              ]}
            />
          )}

          {showBuyerFilter && onBuyerFilterChange && (
            <div className="inline-flex h-8 items-center rounded-full border border-slate-900/[0.16] bg-[#E2E8F0] p-0.5 dark:border-white/[0.1] dark:bg-white/[0.06]">
              {(
                [
                  { id: 'all', label: 'Вся очередь' },
                  { id: 'unassigned', label: 'Свободные' },
                  { id: 'mine', label: 'Мои в работе' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onBuyerFilterChange(item.id)}
                  className={`rounded-full px-2.5 py-1 text-xs transition ${
                    buyerFilter === item.id
                      ? 'bg-white font-semibold text-[#0F172A] shadow-sm ring-1 ring-slate-900/[0.08] dark:bg-white/[0.16] dark:text-[#F5F5F7] dark:ring-0'
                      : 'font-medium text-[#334155] hover:text-[#0F172A] dark:text-[#CBD5E1] dark:hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
