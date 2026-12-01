import { Search, X } from 'lucide-react';
import { STATUS_META, STATUS_ORDER } from '../constants/statuses';
import type { ListTab, RequestStatus } from '../types/procurement';

interface FilterBarProps {
  activeTab: ListTab;
  onTabChange: (tab: ListTab) => void;
  activeCount: number;
  archiveCount: number;
  allCount: number;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  statusFilter: RequestStatus | 'all';
  onStatusFilterChange: (status: RequestStatus | 'all') => void;
}

export function FilterBar({
  activeTab,
  onTabChange,
  activeCount,
  archiveCount,
  allCount,
  searchQuery,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
}: FilterBarProps) {
  const tabs: { id: ListTab; label: string; count: number }[] = [
    { id: 'active', label: 'Активные', count: activeCount },
    { id: 'archive', label: 'Архив', count: archiveCount },
    { id: 'all', label: 'Все', count: allCount },
  ];

  const isGlobalSearch = searchQuery.trim().length > 0;

  return (
    <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
      <div className="inline-flex rounded-full border border-slate-900/[0.12] bg-slate-900/[0.06] p-1 dark:border-white/[0.1] dark:bg-white/[0.07]">
        {tabs.map((tab) => {
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              className={`inline-flex items-center justify-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium leading-none transition ${
                selected
                  ? 'bg-white text-[#1C1C1E] shadow-xs dark:bg-white/[0.16] dark:text-[#F5F5F7]'
                  : 'text-[#52525B] hover:text-[#1C1C1E] dark:text-[#98989D] dark:hover:text-[#F5F5F7]'
              }`}
            >
              <span className="leading-none">{tab.label}</span>
              <span className="font-mono text-[11px] opacity-70 tabular-nums leading-none">
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-1 flex-col gap-2 sm:max-w-xl sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#6E6E73]" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Поиск по заявкам, счёту, артикулу, модели, товару..."
            className="w-full rounded-full border border-slate-900/[0.14] bg-white py-1.5 pr-8 pl-9 text-xs text-[#1C1C1E] placeholder:text-[#8E8E93] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-white/[0.07] dark:text-[#F5F5F7] dark:focus:border-[#0A84FF]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Очистить поиск"
              className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-full p-0.5 text-[#8E8E93] hover:text-[#1C1C1E] dark:hover:text-[#F5F5F7]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <select
          value={statusFilter}
          onChange={(e) => onStatusFilterChange(e.target.value as RequestStatus | 'all')}
          aria-label="Фильтр по статусу"
          className="rounded-full border border-slate-900/[0.14] bg-white px-3.5 py-1.5 text-xs font-medium text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:focus:border-[#0A84FF]"
        >
          <option value="all">Все статусы</option>
          {STATUS_ORDER.map((status) => (
            <option key={status} value={status}>
              {STATUS_META[status].label}
            </option>
          ))}
        </select>
      </div>

      {isGlobalSearch && (
        <span className="text-[11px] font-medium text-[#007AFF] dark:text-[#0A84FF]">
          Сквозной поиск по всем заявкам (включая архив)
        </span>
      )}
    </div>
  );
}
