import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Loader2,
  MapPin,
  Wallet,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type {
  OrganizationSite,
  ProcurementRequest,
  SiteBudget,
} from '../types/procurement';
import {
  BUDGET_PERIOD_OPTIONS,
  calculateSiteBudgetSummary,
  formatBudgetMonthLabel,
  shiftBudgetMonth,
  type BudgetPeriodMonths,
} from '../utils/budget';
import { formatCurrency } from '../utils/formatters';
import { CustomSelect } from './CustomSelect';

interface SiteBudgetsViewProps {
  organizationName: string;
  sites: OrganizationSite[];
  requests: ProcurementRequest[];
  budgets: SiteBudget[];
  selectedMonth: string;
  onChangeMonth: (nextMonth: string) => void;
  canManage: boolean;
  isLoading: boolean;
  onSaveSiteBudget: (params: {
    siteId: string;
    siteName: string;
    startMonth: string;
    monthsCount: number;
    limitAmount: number;
  }) => Promise<boolean>;
  onCopyFromPreviousMonth: () => Promise<boolean>;
}

export function SiteBudgetsView({
  organizationName,
  sites,
  requests,
  budgets,
  selectedMonth,
  onChangeMonth,
  canManage,
  isLoading,
  onSaveSiteBudget,
  onCopyFromPreviousMonth,
}: SiteBudgetsViewProps) {
  const activeSites = useMemo(() => sites.filter((s) => !s.isArchived), [sites]);
  const [limitDraftBySite, setLimitDraftBySite] = useState<Record<string, string>>({});
  const [periodBySite, setPeriodBySite] = useState<Record<string, BudgetPeriodMonths>>({});
  const [savingSiteId, setSavingSiteId] = useState<string | null>(null);
  const [isCopyingPrev, setIsCopyingPrev] = useState(false);

  const budgetBySiteId = useMemo(() => {
    const map = new Map<string, SiteBudget>();
    for (const b of budgets) {
      map.set(b.siteId, b);
    }
    return map;
  }, [budgets]);

  useEffect(() => {
    const nextDrafts: Record<string, string> = {};
    for (const s of activeSites) {
      const existing = budgetBySiteId.get(s.id);
      nextDrafts[s.id] = existing && existing.limitAmount > 0 ? String(existing.limitAmount) : '';
    }
    setLimitDraftBySite(nextDrafts);
  }, [activeSites, budgetBySiteId, selectedMonth]);

  const summaries = useMemo(() => {
    return activeSites.map((site) => {
      const b = budgetBySiteId.get(site.id);
      return {
        site,
        summary: calculateSiteBudgetSummary({
          siteId: site.id,
          periodMonth: selectedMonth,
          limitAmount: b?.limitAmount ?? 0,
          requests,
        }),
      };
    });
  }, [activeSites, budgetBySiteId, requests, selectedMonth]);

  const totals = useMemo(() => {
    let limit = 0;
    let fact = 0;
    let reserve = 0;
    let unsetCount = 0;
    for (const item of summaries) {
      if (item.summary.hasLimit) {
        limit += item.summary.limitAmount;
      } else {
        unsetCount += 1;
      }
      fact += item.summary.factAmount;
      reserve += item.summary.reserveAmount;
    }
    const remaining = limit - (fact + reserve);
    return { limit, fact, reserve, remaining, unsetCount };
  }, [summaries]);

  return (
    <section className="space-y-4">
      {/* Шапка и управление месяцем */}
      <div className="ios-card rounded-3xl p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#007AFF]/12 text-[#0062CC] dark:bg-[#0A84FF]/20 dark:text-[#64D2FF]">
              <Wallet className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-base font-semibold text-[#1C1C1E] sm:text-lg dark:text-[#F5F5F7]">
                Бюджеты площадок · «{organizationName}»
              </h2>
              <p className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                {canManage
                  ? 'Задайте лимиты на 1, 2, 3, 6 или 12 месяцев. Факт и резерв считаются автоматически.'
                  : 'Режим просмотра: актуальный расход и резерв по площадкам компании.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 rounded-full border border-slate-900/[0.12] bg-white/80 p-1 dark:border-white/[0.12] dark:bg-white/[0.06]">
              <button
                type="button"
                onClick={() => onChangeMonth(shiftBudgetMonth(selectedMonth, -1))}
                aria-label="Предыдущий месяц"
                className="ios-pill-btn inline-flex h-8 w-8 items-center justify-center rounded-full text-[#334155] hover:bg-slate-900/[0.06] dark:text-[#E5E5EA] dark:hover:bg-white/[0.1]"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-[126px] px-2 text-center text-xs font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                {formatBudgetMonthLabel(selectedMonth)}
              </span>
              <button
                type="button"
                onClick={() => onChangeMonth(shiftBudgetMonth(selectedMonth, 1))}
                aria-label="Следующий месяц"
                className="ios-pill-btn inline-flex h-8 w-8 items-center justify-center rounded-full text-[#334155] hover:bg-slate-900/[0.06] dark:text-[#E5E5EA] dark:hover:bg-white/[0.1]"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {canManage && (
              <button
                type="button"
                disabled={isCopyingPrev || isLoading}
                onClick={async () => {
                  setIsCopyingPrev(true);
                  try {
                    await onCopyFromPreviousMonth();
                  } finally {
                    setIsCopyingPrev(false);
                  }
                }}
                className="ios-pill-btn inline-flex h-10 items-center gap-1.5 rounded-full border border-slate-900/[0.12] bg-white px-3.5 text-xs font-semibold text-[#0F172A] transition hover:bg-slate-100 disabled:opacity-50 dark:border-white/[0.14] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
              >
                {isCopyingPrev ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>Скопировать лимиты с прошлого месяца</span>
              </button>
            )}
          </div>
        </div>

        {/* Общая сводка компании за месяц */}
        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-2xl border border-slate-900/[0.08] bg-slate-900/[0.025] p-3 dark:border-white/[0.08] dark:bg-white/[0.03]">
            <div className="text-xs text-[#64748B] dark:text-[#94A3B8]">Общий лимит</div>
            <div className="mt-0.5 font-mono text-sm font-bold text-[#0F172A] tabular-nums dark:text-[#F5F5F7]">
              {totals.limit > 0 ? formatCurrency(totals.limit) : 'Не задан'}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-900/[0.08] bg-slate-900/[0.025] p-3 dark:border-white/[0.08] dark:bg-white/[0.03]">
            <div className="text-xs text-[#64748B] dark:text-[#94A3B8]">Факт (в работе/оплачено)</div>
            <div className="mt-0.5 font-mono text-sm font-bold text-[#0062CC] tabular-nums dark:text-[#64D2FF]">
              {formatCurrency(totals.fact)}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-900/[0.08] bg-slate-900/[0.025] p-3 dark:border-white/[0.08] dark:bg-white/[0.03]">
            <div className="text-xs text-[#64748B] dark:text-[#94A3B8]">Резерв (согласование)</div>
            <div className="mt-0.5 font-mono text-sm font-bold text-[#B25000] tabular-nums dark:text-[#FFD60A]">
              {formatCurrency(totals.reserve)}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-900/[0.08] bg-slate-900/[0.025] p-3 dark:border-white/[0.08] dark:bg-white/[0.03]">
            <div className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              {totals.limit > 0 && totals.remaining < 0 ? 'Перерасход' : 'Остаток'}
            </div>
            <div
              className={`mt-0.5 font-mono text-sm font-bold tabular-nums ${
                totals.limit <= 0
                  ? 'text-[#64748B] dark:text-[#94A3B8]'
                  : totals.remaining < 0
                    ? 'text-[#D70015] dark:text-[#FF6961]'
                    : 'text-[#1B7A34] dark:text-[#30D158]'
              }`}
            >
              {totals.limit > 0 ? formatCurrency(Math.abs(totals.remaining)) : '—'}
            </div>
          </div>
        </div>
      </div>

      {/* Карточки по площадкам */}
      {activeSites.length === 0 ? (
        <div className="ios-card rounded-3xl p-6 text-center text-sm text-[#475569] dark:text-[#CBD5E1]">
          В компании пока нет активных площадок. Добавьте площадки во вкладке «Компания».
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {summaries.map(({ site, summary }) => {
            const draftVal = limitDraftBySite[site.id] ?? '';
            const periodVal = periodBySite[site.id] ?? 1;
            const factWidth = summary.hasLimit
              ? Math.min(100, summary.factPercent)
              : 0;
            const reserveWidth = summary.hasLimit
              ? Math.min(Math.max(0, 100 - factWidth), summary.reservePercent)
              : 0;

            return (
              <div key={site.id} className="ios-card space-y-3.5 rounded-3xl p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <MapPin className="h-4 w-4 text-[#0062CC] dark:text-[#64D2FF]" />
                    <div>
                      <h3 className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                        {site.name}
                      </h3>
                      {site.code && (
                        <span className="font-mono text-xs text-[#64748B] dark:text-[#94A3B8]">
                          {site.code}
                        </span>
                      )}
                    </div>
                  </div>

                  {summary.status === 'unset' ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-900/[0.06] px-2.5 py-0.5 text-xs font-medium text-[#475569] dark:bg-white/[0.08] dark:text-[#CBD5E1]">
                      Лимит не задан
                    </span>
                  ) : summary.status === 'over' ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#FF3B30]/15 px-2.5 py-0.5 text-xs font-semibold text-[#D70015] dark:bg-[#FF453A]/20 dark:text-[#FF6961]">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Перерасход {formatCurrency(summary.overrunAmount)}
                    </span>
                  ) : summary.status === 'warn' ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#FF9500]/15 px-2.5 py-0.5 text-xs font-semibold text-[#B25000] dark:bg-[#FF9F0A]/20 dark:text-[#FFD60A]">
                      Остаток {formatCurrency(summary.remainingAmount)} ({summary.totalPercent}%)
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#34C759]/15 px-2.5 py-0.5 text-xs font-semibold text-[#1B7A34] dark:bg-[#30D158]/20 dark:text-[#30D158]">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Остаток {formatCurrency(summary.remainingAmount)} ({summary.totalPercent}%)
                    </span>
                  )}
                </div>

                {/* Двухцветная шкала прогресса: Факт + Резерв */}
                <div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-900/[0.08] dark:bg-white/[0.1]">
                    <div className="flex h-full w-full">
                      {factWidth > 0 && (
                        <div
                          style={{ width: `${factWidth}%` }}
                          className={`h-full transition-all ${
                            summary.status === 'over'
                              ? 'bg-[#FF3B30] dark:bg-[#FF453A]'
                              : 'bg-[#007AFF] dark:bg-[#0A84FF]'
                          }`}
                          title={`Факт: ${formatCurrency(summary.factAmount)}`}
                        />
                      )}
                      {reserveWidth > 0 && (
                        <div
                          style={{ width: `${reserveWidth}%` }}
                          className="h-full bg-[#FF9500] transition-all dark:bg-[#FFD60A]"
                          title={`Резерв: ${formatCurrency(summary.reserveAmount)}`}
                        />
                      )}
                    </div>
                  </div>

                  <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <div className="text-[#64748B] dark:text-[#94A3B8]">Факт</div>
                      <div className="font-mono font-semibold text-[#0062CC] tabular-nums dark:text-[#64D2FF]">
                        {formatCurrency(summary.factAmount)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#64748B] dark:text-[#94A3B8]">Резерв</div>
                      <div className="font-mono font-semibold text-[#B25000] tabular-nums dark:text-[#FFD60A]">
                        {formatCurrency(summary.reserveAmount)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#64748B] dark:text-[#94A3B8]">Лимит</div>
                      <div className="font-mono font-semibold text-[#0F172A] tabular-nums dark:text-[#F5F5F7]">
                        {summary.hasLimit ? formatCurrency(summary.limitAmount) : 'Не задан'}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Назначение лимита на выбранный период (для руководителя / админа) */}
                {canManage && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const numeric = Number(String(draftVal).replace(/\s+/g, '').replace(',', '.'));
                      if (!Number.isFinite(numeric) || numeric < 0) return;
                      setSavingSiteId(site.id);
                      try {
                        await onSaveSiteBudget({
                          siteId: site.id,
                          siteName: site.name,
                          startMonth: selectedMonth,
                          monthsCount: periodVal,
                          limitAmount: numeric,
                        });
                      } finally {
                        setSavingSiteId(null);
                      }
                    }}
                    className="grid grid-cols-1 gap-2 border-t border-slate-900/[0.08] pt-3 sm:grid-cols-12 sm:items-end dark:border-white/[0.08]"
                  >
                    <div className="sm:col-span-5">
                      <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                        Лимит на месяц (₽)
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={1000}
                        value={draftVal}
                        onChange={(e) =>
                          setLimitDraftBySite((prev) => ({
                            ...prev,
                            [site.id]: e.target.value,
                          }))
                        }
                        placeholder="Например, 500000"
                        className="w-full rounded-xl border border-slate-900/[0.16] bg-white px-3 py-2 font-mono text-xs text-[#0F172A] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                      />
                    </div>
                    <div className="sm:col-span-4">
                      <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                        На период
                      </label>
                      <CustomSelect<string>
                        value={String(periodVal)}
                        onChange={(v) =>
                          setPeriodBySite((prev) => ({
                            ...prev,
                            [site.id]: Number(v) as BudgetPeriodMonths,
                          }))
                        }
                        variant="field"
                        ariaLabel={`Период бюджета для ${site.name}`}
                        options={BUDGET_PERIOD_OPTIONS.map((opt) => ({
                          value: String(opt.value),
                          label: opt.label,
                        }))}
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <button
                        type="submit"
                        disabled={savingSiteId === site.id}
                        className="ios-btn-blue inline-flex h-[36px] w-full items-center justify-center gap-1.5 rounded-full px-3 text-xs font-semibold text-white disabled:opacity-50"
                      >
                        {savingSiteId === site.id && (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        )}
                        <span>Сохранить</span>
                      </button>
                    </div>
                  </form>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
