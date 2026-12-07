import { useCallback, useState } from 'react';
import { catalogService } from '../services/catalogService';
import type { CatalogItem, ProcurementRequest, RequestItem } from '../types/procurement';

interface UseCatalogOptions {
  onShowToast: (message: string, tone?: 'info' | 'success' | 'error') => void;
}

export function useCatalog({ onShowToast }: UseCatalogOptions) {
  const [catalogItems, setCatalogItems] = useState<CatalogItem[]>([]);
  const [offlineCatalogInfo, setOfflineCatalogInfo] = useState<{
    active: boolean;
    cachedAt?: string;
  }>({ active: false });

  const loadCatalog = useCallback(async () => {
    try {
      const result = await catalogService.getAllWithMeta();
      setCatalogItems(result.items);
      setOfflineCatalogInfo({
        active: result.fromOfflineCache,
        cachedAt: result.cachedAt,
      });
    } catch (err) {
      onShowToast(
        err instanceof Error ? err.message : 'Ошибка загрузки каталога',
        'error'
      );
    }
  }, [onShowToast]);

  const resetCatalogState = useCallback(() => {
    setCatalogItems([]);
    setOfflineCatalogInfo({ active: false });
  }, []);

  const upsertCatalogFromItems = useCallback(
    async (items: RequestItem[], createdAt?: string) => {
      const next = await catalogService.upsertFromItems(items, createdAt);
      setCatalogItems(next);
    },
    []
  );

  const handleSyncCatalogFromRequests = useCallback(
    async (requests: ProcurementRequest[]) => {
      try {
        const synced = await catalogService.syncFromRequests(requests);
        setCatalogItems(synced);
        onShowToast(`Каталог обновлён: ${synced.length} уникальных позиций`);
      } catch (err) {
        onShowToast(
          err instanceof Error ? err.message : 'Ошибка синхронизации каталога',
          'error'
        );
      }
    },
    [onShowToast]
  );

  const handleAutoCategorizeCatalog = useCallback(async () => {
    try {
      const {
        items: nextItems,
        updatedCount,
        usedAiProvider,
      } = await catalogService.autoCategorizeAll();
      setCatalogItems(nextItems);
      const sourceLabel = usedAiProvider === 'alice' ? 'Алиса AI' : null;
      if (updatedCount > 0) {
        onShowToast(
          sourceLabel
            ? `${sourceLabel}: категории обновлены для ${updatedCount} поз.`
            : `Категории автоматически определены для ${updatedCount} поз.`
        );
      } else {
        onShowToast('Все категории в каталоге уже актуальны', 'info');
      }
    } catch (err) {
      onShowToast(
        err instanceof Error ? err.message : 'Ошибка автоопределения категорий',
        'error'
      );
    }
  }, [onShowToast]);

  const handleMergeCatalogDuplicates = useCallback(async () => {
    try {
      const { items: nextItems, mergedCount, groupsMerged } =
        await catalogService.mergeDuplicates();
      setCatalogItems(nextItems);
      if (mergedCount > 0) {
        onShowToast(
          `Объединено дубликатов: ${mergedCount} (групп: ${groupsMerged})`
        );
      } else {
        onShowToast('Дубликатов в каталоге не найдено', 'info');
      }
    } catch (err) {
      onShowToast(
        err instanceof Error ? err.message : 'Ошибка объединения дубликатов',
        'error'
      );
    }
  }, [onShowToast]);

  const handleUpdateCatalogItem = useCallback(
    async (item: CatalogItem) => {
      setCatalogItems((prev) => prev.map((c) => (c.id === item.id ? item : c)));
      try {
        const saved = await catalogService.update(item);
        setCatalogItems((prev) =>
          prev
            .filter((c) => c.id === saved.id || c.dedupeKey !== saved.dedupeKey)
            .map((c) => (c.id === saved.id ? saved : c))
        );
      } catch (err) {
        onShowToast(
          err instanceof Error ? err.message : 'Ошибка обновления каталога',
          'error'
        );
        await loadCatalog().catch(() => {});
      }
    },
    [loadCatalog, onShowToast]
  );

  const handleDeleteCatalogItem = useCallback(
    async (id: string) => {
      try {
        await catalogService.delete(id);
        setCatalogItems((prev) => prev.filter((c) => c.id !== id));
        onShowToast('Позиция удалена из каталога', 'info');
      } catch (err) {
        onShowToast(
          err instanceof Error ? err.message : 'Ошибка удаления из каталога',
          'error'
        );
      }
    },
    [onShowToast]
  );

  return {
    catalogItems,
    offlineCatalogInfo,
    loadCatalog,
    resetCatalogState,
    upsertCatalogFromItems,
    handleSyncCatalogFromRequests,
    handleAutoCategorizeCatalog,
    handleMergeCatalogDuplicates,
    handleUpdateCatalogItem,
    handleDeleteCatalogItem,
  };
}
