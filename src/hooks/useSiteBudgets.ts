import { useCallback, useEffect, useState } from 'react';
import {
  copyBudgetsFromPreviousMonth,
  fetchOrgSiteBudgets,
  upsertSiteBudgetForMonths,
} from '../services/budgetService';
import { isSupabaseConfigured } from '../services/supabaseClient';
import type { SiteBudget } from '../types/procurement';
import { formatBudgetMonthLabel, getCurrentBudgetMonth } from '../utils/budget';

interface UseSiteBudgetsOptions {
  orgId: string | null;
  userId: string | null;
  canViewBudgets: boolean;
  onShowToast: (message: string, tone?: 'info' | 'success' | 'error') => void;
}

export function useSiteBudgets({
  orgId,
  userId,
  canViewBudgets,
  onShowToast,
}: UseSiteBudgetsOptions) {
  const [selectedMonth, setSelectedMonth] = useState<string>(() => getCurrentBudgetMonth());
  const [budgetsByMonth, setBudgetsByMonth] = useState<Record<string, SiteBudget[]>>({});
  const [isLoadingBudgets, setIsLoadingBudgets] = useState(false);

  const loadMonthBudgets = useCallback(
    async (targetOrgId: string, month: string): Promise<SiteBudget[]> => {
      if (!targetOrgId || !canViewBudgets || !isSupabaseConfigured) return [];
      const list = await fetchOrgSiteBudgets(targetOrgId, month);
      setBudgetsByMonth((prev) => ({
        ...prev,
        [`${targetOrgId}:${month}`]: list,
      }));
      return list;
    },
    [canViewBudgets]
  );

  const refreshBudgets = useCallback(async () => {
    if (!orgId || !canViewBudgets || !isSupabaseConfigured) {
      setBudgetsByMonth({});
      return;
    }
    setIsLoadingBudgets(true);
    try {
      const currentMonth = getCurrentBudgetMonth();
      await loadMonthBudgets(orgId, selectedMonth);
      if (selectedMonth !== currentMonth) {
        await loadMonthBudgets(orgId, currentMonth);
      }
    } catch {
      // ignore if table not migrated yet
    } finally {
      setIsLoadingBudgets(false);
    }
  }, [canViewBudgets, loadMonthBudgets, orgId, selectedMonth]);

  useEffect(() => {
    void refreshBudgets();
  }, [refreshBudgets]);

  const handleSaveSiteBudget = useCallback(
    async (params: {
      siteId: string;
      siteName: string;
      startMonth: string;
      monthsCount: number;
      limitAmount: number;
    }): Promise<boolean> => {
      if (!orgId) return false;
      try {
        await upsertSiteBudgetForMonths({
          orgId,
          siteId: params.siteId,
          startMonth: params.startMonth,
          monthsCount: params.monthsCount,
          limitAmount: params.limitAmount,
          updatedBy: userId,
        });
        await refreshBudgets();
        onShowToast(
          `Лимит для «${params.siteName}» сохранён (${params.monthsCount} мес.)`,
          'success'
        );
        return true;
      } catch (err) {
        onShowToast(
          err instanceof Error ? err.message : 'Не удалось сохранить бюджет площадки',
          'error'
        );
        return false;
      }
    },
    [onShowToast, orgId, refreshBudgets, userId]
  );

  const handleCopyFromPreviousMonth = useCallback(async (): Promise<boolean> => {
    if (!orgId) return false;
    try {
      const count = await copyBudgetsFromPreviousMonth(orgId, selectedMonth, userId);
      if (count === 0) {
        onShowToast('В прошлом месяце не задано ни одного лимита', 'info');
        return false;
      }
      await refreshBudgets();
      onShowToast(
        `Скопированы лимиты для ${count} площ. на ${formatBudgetMonthLabel(selectedMonth)}`,
        'success'
      );
      return true;
    } catch (err) {
      onShowToast(
        err instanceof Error ? err.message : 'Не удалось скопировать лимиты',
        'error'
      );
      return false;
    }
  }, [onShowToast, orgId, refreshBudgets, selectedMonth, userId]);

  const currentMonth = getCurrentBudgetMonth();
  const budgets = orgId ? (budgetsByMonth[`${orgId}:${selectedMonth}`] ?? []) : [];
  const currentMonthBudgets = orgId
    ? (budgetsByMonth[`${orgId}:${currentMonth}`] ?? [])
    : [];

  return {
    selectedMonth,
    setSelectedMonth,
    budgets,
    currentMonthBudgets,
    budgetsByMonth,
    isLoadingBudgets,
    refreshBudgets,
    loadMonthBudgets,
    handleSaveSiteBudget,
    handleCopyFromPreviousMonth,
  };
}
