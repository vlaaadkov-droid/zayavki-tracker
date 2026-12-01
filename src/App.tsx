import type { User } from '@supabase/supabase-js';
import { FileSpreadsheet, Loader2, Plus, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AuthScreen } from './components/AuthScreen';
import { CatalogView } from './components/CatalogView';
import { DashboardCards } from './components/DashboardCards';
import { EmailTemplatesModal } from './components/EmailTemplatesModal';
import { ExcelDropZone } from './components/ExcelDropZone';
import { FilterBar } from './components/FilterBar';
import { Header } from './components/Header';
import { ItemEditModal } from './components/ItemEditModal';
import { QuickDraftModal } from './components/QuickDraftModal';
import { RequestDetailDrawer } from './components/RequestDetailDrawer';
import { RequestsCardList } from './components/RequestsCardList';
import { RequestsTable } from './components/RequestsTable';
import { SettingsModal, type SettingsTab } from './components/SettingsModal';
import { SheetPickerModal } from './components/SheetPickerModal';
import { ACTIVE_STATUSES, ARCHIVE_STATUSES } from './constants/statuses';
import { useTheme } from './hooks/useTheme';
import { claimLegacyDataIfAny, signOut } from './services/authService';
import { catalogService } from './services/catalogService';
import type { InspectedWorkbook } from './services/excelParser';
import {
  deleteInvoiceFile,
  openInvoiceFileInNewTab,
  saveInvoiceFile,
} from './services/invoiceFileStore';
import {
  applyItemReceiptToggle,
  applyToggleAllItemsReceived,
  changeRequestStatus,
  exportRequestsJson,
  getLocalStorageRequestsCount,
  migrateLocalStorageToSupabase,
  parseRequestsJson,
  storageService,
} from './services/storageService';
import { isSupabaseConfigured, supabaseClient } from './services/supabaseClient';
import {
  applyCloudSettingsLocally,
  fetchUserSettings,
  saveUserSettings,
  syncSettingsOnLogin,
  type UserCloudSettings,
} from './services/userSettingsService';
import type {
  AppView,
  CatalogItem,
  DashboardFilter,
  ListTab,
  ProcurementRequest,
  RequestItem,
  RequestStatus,
} from './types/procurement';
import { buildDemoRequests } from './utils/demoData';
import { computeItemsTotal, formatCurrency } from './utils/formatters';
import { searchRequests } from './utils/search';
import { getSlaInfo, isRequestOverdue } from './utils/sla';

interface ToastState {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'error';
  action?: {
    label: string;
    onClick: () => void;
  };
}

export function App() {
  const { theme, setTheme } = useTheme();
  const latestThemeRef = useRef(theme);
  latestThemeRef.current = theme;

  const [authUser, setAuthUser] = useState<User | null>(null);
  const [isAuthChecking, setIsAuthChecking] = useState(isSupabaseConfigured);
  const [activeView, setActiveView] = useState<AppView>('requests');
  const [requests, setRequests] = useState<ProcurementRequest[]>([]);
  const [catalogItems, setCatalogItems] = useState<CatalogItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<ListTab>('active');
  const [dashboardFilter, setDashboardFilter] = useState<DashboardFilter>('all');
  const [statusFilter, setStatusFilter] = useState<RequestStatus | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [isParsingExcel, setIsParsingExcel] = useState(false);
  const [isParsingInvoice, setIsParsingInvoice] = useState(false);
  const [invoicePromptRequestId, setInvoicePromptRequestId] = useState<string | null>(null);
  const [invoiceParseWarning, setInvoiceParseWarning] = useState<{
    requestId: string;
    text: string;
  } | null>(null);

  const [inspectedWorkbook, setInspectedWorkbook] = useState<InspectedWorkbook | null>(null);
  const [isQuickDraftOpen, setIsQuickDraftOpen] = useState(false);
  const [settingsModal, setSettingsModal] = useState<{ open: boolean; tab: SettingsTab }>({
    open: false,
    tab: 'ai',
  });
  const [aiKeyVersion, setAiKeyVersion] = useState(0);
  const [emailTemplatesRequest, setEmailTemplatesRequest] =
    useState<ProcurementRequest | null>(null);
  const [editingItemState, setEditingItemState] = useState<{
    open: boolean;
    item: RequestItem | null;
  }>({ open: false, item: null });

  const [toast, setToast] = useState<ToastState | null>(null);
  const excelInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = useCallback(
    (
      message: string,
      tone: ToastState['tone'] = 'success',
      action?: ToastState['action'],
      durationMs = 3500
    ) => {
      const id = Date.now();
      setToast({ id, message, tone, action });
      setTimeout(() => {
        setToast((prev) => (prev?.id === id ? null : prev));
      }, durationMs);
    },
    []
  );

  const loadData = useCallback(async () => {
    setIsLoading(true);
    try {
      const [reqList, catList] = await Promise.all([
        storageService.getAll(),
        catalogService.getAll(),
      ]);
      setRequests(reqList);
      setCatalogItems(catList);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Ошибка загрузки заявок',
        'error'
      );
    } finally {
      setIsLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabaseClient) {
      setIsAuthChecking(false);
      void loadData();
      return;
    }

    let mounted = true;
    void supabaseClient.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setAuthUser(data.session?.user ?? null);
      setIsAuthChecking(false);
    });

    const {
      data: { subscription },
    } = supabaseClient.auth.onAuthStateChange((_event, session) => {
      setAuthUser(session?.user ?? null);
      setIsAuthChecking(false);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [loadData]);

  const authUserId = authUser?.id ?? null;

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    if (!authUserId) {
      setRequests([]);
      setCatalogItems([]);
      setSelectedId(null);
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    const bootstrapUserSession = async () => {
      try {
        const claimed = await claimLegacyDataIfAny();
        if (claimed > 0 && !cancelled) {
          showToast(`К аккаунту привязаны ваши заявки (${claimed})`, 'info');
        }
        const synced = await syncSettingsOnLogin(authUserId, latestThemeRef.current);
        if (!cancelled) {
          setTheme(synced.theme);
          setAiKeyVersion((v) => v + 1);
        }
      } catch {
        // Не блокируем загрузку заявок, если таблица настроек ещё обновляется
      }
      if (!cancelled) {
        await loadData();
      }
    };

    void bootstrapUserSession();
    return () => {
      cancelled = true;
    };
  }, [authUserId, loadData, setTheme, showToast]);

  useEffect(() => {
    if (!authUserId) return;
    const handleVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      void fetchUserSettings(authUserId)
        .then((cloud) => {
          if (!cloud) return;
          applyCloudSettingsLocally(cloud);
          setTheme(cloud.theme);
          setAiKeyVersion((v) => v + 1);
        })
        .catch(() => {});
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [authUserId, setTheme]);

  const handleToggleTheme = useCallback(() => {
    const nextTheme = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
    if (authUserId) {
      void saveUserSettings(authUserId, { theme: nextTheme }).catch(() => {});
    }
  }, [authUserId, setTheme, theme]);

  const handleCloudSettingsChange = useCallback(
    (patch: Partial<UserCloudSettings>) => {
      if (!authUserId) return;
      void saveUserSettings(authUserId, patch).catch((err) => {
        showToast(
          err instanceof Error ? err.message : 'Ошибка синхронизации настроек',
          'error'
        );
      });
    },
    [authUserId, showToast]
  );

  const handleSignOut = useCallback(async () => {
    try {
      await signOut();
      setRequests([]);
      setCatalogItems([]);
      setSelectedId(null);
      setEmailTemplatesRequest(null);
      setSettingsModal((prev) => ({ ...prev, open: false }));
      setAiKeyVersion((v) => v + 1);
      showToast('Вы вышли из аккаунта', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Ошибка выхода из аккаунта', 'error');
    }
  }, [showToast]);

  const selectedRequest = useMemo(
    () => requests.find((r) => r.id === selectedId) ?? null,
    [requests, selectedId]
  );

  const handleCopyText = useCallback(
    (text: string, label: string) => {
      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(text).then(
          () => showToast(`${label} скопирован в буфер`),
          () => showToast('Не удалось скопировать в буфер', 'error')
        );
      } else {
        showToast(`${label}: буфер недоступен`, 'info');
      }
    },
    [showToast]
  );

  const finalizeExcelSheet = useCallback(
    async (inspected: InspectedWorkbook, sheetName: string) => {
      try {
        const { parseExcelSheet } = await import('./services/excelParser');
        const parsed = parseExcelSheet(inspected.workbook, sheetName, inspected.fileName);
        const created = await storageService.create({
          title: parsed.title,
          status: 'waiting_invoice',
          totalAmount: parsed.totalAmount,
          notes: '',
          items: parsed.items,
        });
        const nextCatalog = await catalogService.upsertFromItems(
          parsed.items,
          created.createdAt
        );
        setCatalogItems(nextCatalog);
        setRequests((prev) => [created, ...prev]);
        setActiveView('requests');
        setActiveTab('active');
        setDashboardFilter('all');
        setStatusFilter('all');
        setSelectedId(created.id);
        setInspectedWorkbook(null);
        showToast(
          `Импортирована заявка ${created.id} (${created.items.length} поз., база пополнена)`
        );
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Не удалось разобрать Excel-файл',
          'error'
        );
      }
    },
    [showToast]
  );

  const handleExcelFile = useCallback(
    async (file: File) => {
      if (!/\.(xlsx|xls)$/i.test(file.name)) {
        showToast('Выберите файл формата .xlsx или .xls', 'error');
        return;
      }
      setIsParsingExcel(true);
      try {
        const { inspectExcelWorkbook } = await import('./services/excelParser');
        const buffer = await file.arrayBuffer();
        const inspected = inspectExcelWorkbook(buffer, file.name);
        if (inspected.sheets.length === 0) {
          throw new Error('В Excel-файле не найдено ни одного листа');
        }
        if (inspected.sheets.length === 1) {
          await finalizeExcelSheet(inspected, inspected.sheets[0].name);
        } else {
          setInspectedWorkbook(inspected);
        }
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Ошибка чтения Excel-файла',
          'error'
        );
      } finally {
        setIsParsingExcel(false);
      }
    },
    [finalizeExcelSheet, showToast]
  );

  const handleUpdateRequest = useCallback(
    async (updated: ProcurementRequest) => {
      setRequests((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      try {
        const saved = await storageService.update(updated);
        setRequests((prev) => prev.map((r) => (r.id === saved.id ? saved : r)));
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Ошибка сохранения', 'error');
      }
    },
    [showToast]
  );

  const handleAttachInvoiceFile = useCallback(
    async (request: ProcurementRequest, file: File) => {
      setIsParsingInvoice(true);
      setInvoiceParseWarning(null);
      try {
        const { parseInvoiceFile } = await import('./services/invoiceParser');
        const parsed = await parseInvoiceFile(file);
        await saveInvoiceFile(request.id, file);

        const nextRequest: ProcurementRequest = {
          ...request,
          invoiceFileName: file.name,
          invoiceNumber: parsed.invoiceNumber ?? request.invoiceNumber,
          invoiceAmount: parsed.invoiceAmount ?? request.invoiceAmount,
        };

        await handleUpdateRequest(nextRequest);
        setSelectedId(request.id);

        if (request.status === 'waiting_invoice' || request.status === 'draft') {
          setInvoicePromptRequestId(request.id);
        }

        if (!parsed.hasTextLayer) {
          setInvoiceParseWarning({
            requestId: request.id,
            text: 'PDF похож на скан без текстового слоя — файл прикреплён, заполните номер и сумму вручную.',
          });
        } else if (parsed.invoiceNumber === undefined || parsed.invoiceAmount === undefined) {
          setInvoiceParseWarning({
            requestId: request.id,
            text: 'Не все реквизиты удалось распознать автоматически — проверьте номер и сумму счёта.',
          });
        }

        if (parsed.invoiceNumber && parsed.invoiceAmount !== undefined) {
          showToast(
            `Счёт № ${parsed.invoiceNumber} на ${formatCurrency(parsed.invoiceAmount)} распознан и прикреплён`
          );
        } else if (parsed.invoiceNumber) {
          showToast(`Распознан счёт № ${parsed.invoiceNumber} (проверьте сумму)`);
        } else if (parsed.invoiceAmount !== undefined) {
          showToast(
            `Распознана сумма счёта ${formatCurrency(parsed.invoiceAmount)} (проверьте номер)`
          );
        } else {
          showToast('Файл счёта прикреплён — заполните номер и сумму', 'info');
        }
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Не удалось обработать файл счёта',
          'error'
        );
      } finally {
        setIsParsingInvoice(false);
      }
    },
    [handleUpdateRequest, showToast]
  );

  const handleOpenInvoiceFile = useCallback(
    async (requestId: string) => {
      const opened = await openInvoiceFileInNewTab(requestId);
      if (!opened) {
        showToast(
          'PDF сохранён на другом устройстве — прикрепите файл заново для просмотра здесь',
          'info'
        );
      }
    },
    [showToast]
  );

  const handleRemoveInvoiceFile = useCallback(
    async (request: ProcurementRequest) => {
      await deleteInvoiceFile(request.id);
      await handleUpdateRequest({
        ...request,
        invoiceFileName: undefined,
      });
      setInvoiceParseWarning(null);
      showToast('Файл счёта удалён', 'info');
    },
    [handleUpdateRequest, showToast]
  );

  const handleChangeStatus = useCallback(
    async (request: ProcurementRequest, nextStatus: RequestStatus) => {
      const updated = changeRequestStatus(request, nextStatus);
      await handleUpdateRequest(updated);
      if (invoicePromptRequestId === request.id && nextStatus !== 'waiting_invoice') {
        setInvoicePromptRequestId(null);
      }
    },
    [handleUpdateRequest, invoicePromptRequestId]
  );

  const handleToggleItemReceived = useCallback(
    async (request: ProcurementRequest, itemId: string, received: boolean) => {
      const prevStatus = request.status;
      const { updatedRequest } = applyItemReceiptToggle(request, itemId, received);
      await handleUpdateRequest(updatedRequest);
      if (prevStatus !== 'partial' && updatedRequest.status === 'partial') {
        showToast('Статус автоматически обновлён: «Частично получено»', 'info');
      }
    },
    [handleUpdateRequest, showToast]
  );

  const handleToggleAllItemsReceived = useCallback(
    async (request: ProcurementRequest, received: boolean) => {
      const snapshot = request;
      const updated = applyToggleAllItemsReceived(request, received);
      await handleUpdateRequest(updated);
      showToast(
        received
          ? `Отмечены все позиции (${updated.items.length})`
          : 'Отметки прихода сняты со всех позиций',
        'info',
        {
          label: 'Отменить',
          onClick: () => {
            void handleUpdateRequest(snapshot);
            setToast(null);
          },
        },
        5000
      );
    },
    [handleUpdateRequest, showToast]
  );

  const handleDeleteRequest = useCallback(
    async (id: string) => {
      try {
        await storageService.delete(id);
        await deleteInvoiceFile(id);
        setRequests((prev) => prev.filter((r) => r.id !== id));
        if (selectedId === id) setSelectedId(null);
        showToast(`Заявка ${id} удалена`, 'info');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Ошибка удаления заявки', 'error');
      }
    },
    [selectedId, showToast]
  );

  const handleCreateQuickDraft = useCallback(
    async (payload: {
      title: string;
      status: RequestStatus;
      notes: string;
      items: RequestItem[];
    }) => {
      try {
        const created = await storageService.create({
          title: payload.title,
          status: payload.status,
          notes: payload.notes,
          items: payload.items,
        });
        setRequests((prev) => [created, ...prev]);
        setActiveView('requests');
        setSelectedId(created.id);
        showToast(`Создана заявка ${created.id}`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Ошибка создания заявки', 'error');
        throw err;
      }
    },
    [showToast]
  );

  const handleCreateRequestFromCatalog = useCallback(
    async (payload: { title: string; items: RequestItem[] }) => {
      try {
        const created = await storageService.create({
          title: payload.title,
          status: 'draft',
          notes: 'Сформировано из каталога позиций',
          items: payload.items,
        });
        setRequests((prev) => [created, ...prev]);
        setActiveView('requests');
        setActiveTab('active');
        setDashboardFilter('all');
        setStatusFilter('all');
        setSelectedId(created.id);
        showToast(`Заявка ${created.id} создана из каталога (${created.items.length} поз.)`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Ошибка сборки заявки', 'error');
      }
    },
    [showToast]
  );

  const handleSaveItemFromModal = useCallback(
    async (item: RequestItem, saveToCatalog: boolean) => {
      if (!selectedRequest) return;
      const exists = selectedRequest.items.some((i) => i.id === item.id);
      const nextItems = exists
        ? selectedRequest.items.map((i) => (i.id === item.id ? item : i))
        : [...selectedRequest.items, item];
      const nextTotal = computeItemsTotal(nextItems);
      await handleUpdateRequest({
        ...selectedRequest,
        items: nextItems,
        totalAmount: nextTotal,
      });
      if (saveToCatalog) {
        try {
          const nextCat = await catalogService.upsertFromItems([item]);
          setCatalogItems(nextCat);
          showToast(exists ? 'Позиция обновлена и сохранена в каталог' : 'Позиция добавлена и сохранена в каталог');
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'Ошибка сохранения в каталог', 'error');
        }
      } else {
        showToast(exists ? 'Позиция обновлена' : 'Позиция добавлена');
      }
    },
    [handleUpdateRequest, selectedRequest, showToast]
  );

  const handleSyncCatalogFromRequests = useCallback(async () => {
    try {
      const synced = await catalogService.syncFromRequests(requests);
      setCatalogItems(synced);
      showToast(`Каталог обновлён: ${synced.length} уникальных позиций`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Ошибка синхронизации каталога', 'error');
    }
  }, [requests, showToast]);

  const handleAutoCategorizeCatalog = useCallback(async () => {
    try {
      const {
        items: nextItems,
        updatedCount,
        usedAiProvider,
      } = await catalogService.autoCategorizeAll();
      setCatalogItems(nextItems);
      const sourceLabel =
        usedAiProvider === 'alice'
          ? 'Алиса AI'
          : usedAiProvider === 'openrouter'
            ? 'Бесплатный ИИ'
            : null;
      if (updatedCount > 0) {
        showToast(
          sourceLabel
            ? `${sourceLabel}: категории обновлены для ${updatedCount} поз.`
            : `Категории автоматически определены для ${updatedCount} поз.`
        );
      } else {
        showToast('Все категории в каталоге уже актуальны', 'info');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Ошибка автоопределения категорий', 'error');
    }
  }, [showToast]);

  const handleUpdateCatalogItem = useCallback(
    async (item: CatalogItem) => {
      setCatalogItems((prev) => prev.map((c) => (c.id === item.id ? item : c)));
      try {
        const saved = await catalogService.update(item);
        setCatalogItems((prev) => prev.map((c) => (c.id === saved.id ? saved : c)));
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Ошибка обновления каталога', 'error');
      }
    },
    [showToast]
  );

  const handleDeleteCatalogItem = useCallback(
    async (id: string) => {
      try {
        await catalogService.delete(id);
        setCatalogItems((prev) => prev.filter((c) => c.id !== id));
        showToast('Позиция удалена из каталога', 'info');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Ошибка удаления из каталога', 'error');
      }
    },
    [showToast]
  );

  const handleExportExcel = useCallback(
    async (request: ProcurementRequest) => {
      try {
        const { exportRequestToExcel } = await import('./services/excelExporter');
        const fileName = exportRequestToExcel(request);
        showToast(`Скачан файл ${fileName}`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Ошибка выгрузки Excel', 'error');
      }
    },
    [showToast]
  );

  const handleExportJson = useCallback(() => {
    const json = exportRequestsJson(requests);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `procurement-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('JSON-бэкап скачан');
  }, [requests, showToast]);

  const handleImportJson = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const imported = parseRequestsJson(text);
        for (const req of imported) {
          await storageService.create(req);
        }
        await loadData();
        showToast(`Импортировано заявок из JSON: ${imported.length}`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Ошибка импорта JSON', 'error');
      }
    },
    [loadData, showToast]
  );

  const handleMigrateLocalToSupabase = useCallback(async () => {
    try {
      const count = await migrateLocalStorageToSupabase(storageService);
      await loadData();
      showToast(`Перенесено в Supabase: ${count} заявок`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Ошибка переноса в Supabase', 'error');
    }
  }, [loadData, showToast]);

  const handleLoadDemoData = useCallback(async () => {
    try {
      const demos = buildDemoRequests();
      for (const demo of demos) {
        await storageService.create(demo);
      }
      const syncedCatalog = await catalogService.syncFromRequests(
        await storageService.getAll()
      );
      setCatalogItems(syncedCatalog);
      await loadData();
      showToast('Добавлены 4 демо-заявки и обновлён каталог');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Ошибка загрузки демо-данных', 'error');
    }
  }, [loadData, showToast]);

  const activeCount = useMemo(
    () => requests.filter((r) => ACTIVE_STATUSES.includes(r.status)).length,
    [requests]
  );
  const archiveCount = useMemo(
    () => requests.filter((r) => ARCHIVE_STATUSES.includes(r.status)).length,
    [requests]
  );

  const filteredItems = useMemo(() => {
    const isSearching = searchQuery.trim().length > 0;
    const searched = searchRequests(requests, searchQuery);

    const list = searched.filter(({ request }) => {
      if (!isSearching && dashboardFilter === 'all' && statusFilter === 'all') {
        if (activeTab === 'active' && !ACTIVE_STATUSES.includes(request.status)) return false;
        if (activeTab === 'archive' && !ARCHIVE_STATUSES.includes(request.status)) return false;
      }

      if (statusFilter !== 'all' && request.status !== statusFilter) return false;

      switch (dashboardFilter) {
        case 'waiting_invoice':
          return request.status === 'waiting_invoice';
        case 'waiting_approval':
          return request.status === 'waiting_approval';
        case 'in_delivery_or_partial':
          return request.status === 'in_delivery' || request.status === 'partial';
        case 'overdue':
          return isRequestOverdue(request);
        default:
          return true;
      }
    });

    if (dashboardFilter === 'overdue') {
      list.sort((a, b) => {
        const slaA = getSlaInfo(a.request.status, a.request.statusUpdatedAt);
        const slaB = getSlaInfo(b.request.status, b.request.statusUpdatedAt);
        const rank = (lvl: string) => (lvl === 'danger' ? 2 : lvl === 'warning' ? 1 : 0);
        const diff = rank(slaB.level) - rank(slaA.level);
        return diff !== 0 ? diff : slaB.days - slaA.days;
      });
    }

    return list;
  }, [activeTab, dashboardFilter, requests, searchQuery, statusFilter]);

  const localBackupCount =
    storageService.mode === 'supabase' ? getLocalStorageRequestsCount() : 0;

  if (isSupabaseConfigured && isAuthChecking) {
    return (
      <div className="ios-canvas flex min-h-[100dvh] items-center justify-center text-xs text-[#6E6E73] dark:text-[#98989D]">
        <div className="ios-sheet inline-flex items-center gap-2 rounded-full px-4 py-2.5">
          <Loader2 className="h-4 w-4 animate-spin text-[#0062CC] dark:text-[#64D2FF]" />
          <span>Проверяем сессию...</span>
        </div>
      </div>
    );
  }

  if (isSupabaseConfigured && !authUser) {
    return <AuthScreen theme={theme} onToggleTheme={handleToggleTheme} />;
  }

  return (
    <div className="ios-canvas min-h-screen text-[#1C1C1E] dark:text-[#F5F5F7]">
      <Header
        theme={theme}
        onToggleTheme={handleToggleTheme}
        activeView={activeView}
        onChangeView={setActiveView}
        catalogCount={catalogItems.length}
        storageMode={storageService.mode}
        localBackupPendingCount={localBackupCount}
        onOpenSettings={() => setSettingsModal({ open: true, tab: 'ai' })}
        onTriggerExcelUpload={() => excelInputRef.current?.click()}
        onOpenQuickDraft={() => setIsQuickDraftOpen(true)}
      />

      <input
        ref={excelInputRef}
        type="file"
        accept=".xlsx,.xls"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleExcelFile(file);
          e.target.value = '';
        }}
      />

      <main className="safe-bottom-page mx-auto max-w-[1440px] space-y-4 px-3 pt-4 sm:px-6">
        {activeView === 'catalog' ? (
          <CatalogView
            items={catalogItems}
            requestsCount={requests.length}
            onSyncFromRequests={handleSyncCatalogFromRequests}
            onAutoCategorize={handleAutoCategorizeCatalog}
            onUpdateCatalogItem={handleUpdateCatalogItem}
            onDeleteCatalogItem={handleDeleteCatalogItem}
            onCreateRequestFromBasket={handleCreateRequestFromCatalog}
            onCopyText={handleCopyText}
          />
        ) : (
          <>
            <DashboardCards
              requests={requests}
              activeFilter={dashboardFilter}
              onSelectFilter={(filter) => {
                setDashboardFilter(filter);
                if (filter !== 'all') setStatusFilter('all');
              }}
            />

            <ExcelDropZone
              onFileSelected={(file) => void handleExcelFile(file)}
              onTriggerClick={() => excelInputRef.current?.click()}
              isProcessing={isParsingExcel}
            />

            <FilterBar
              activeTab={activeTab}
              onTabChange={(tab) => {
                setActiveTab(tab);
                setDashboardFilter('all');
              }}
              activeCount={activeCount}
              archiveCount={archiveCount}
              allCount={requests.length}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              statusFilter={statusFilter}
              onStatusFilterChange={(st) => {
                setStatusFilter(st);
                if (st !== 'all') setDashboardFilter('all');
              }}
            />

            {isLoading ? (
              <div className="ios-card rounded-2xl p-8 text-center text-xs text-[#6E6E73] dark:text-[#98989D]">
                Загрузка заявок...
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="ios-card rounded-2xl p-8 text-center">
                <p className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                  {requests.length === 0
                    ? 'Заявок пока нет'
                    : 'По выбранным фильтрам ничего не найдено'}
                </p>
                <p className="mt-1 text-xs text-[#6E6E73] dark:text-[#98989D]">
                  {requests.length === 0
                    ? 'Перетащите .xlsx заявку на окно, создайте черновик или загрузите демо-данные для проверки.'
                    : 'Сбросьте фильтр на дашборде или измените поисковый запрос.'}
                </p>
                {requests.length === 0 && (
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => excelInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-full border border-black/[0.08] bg-black/[0.04] px-3.5 py-1.5 text-xs font-medium text-[#1C1C1E] hover:bg-black/[0.08] dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
                    >
                      <FileSpreadsheet className="h-4 w-4 text-[#6E6E73] dark:text-[#98989D]" />
                      <span>Загрузить Excel</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsQuickDraftOpen(true)}
                      className="ios-btn-blue inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px]"
                    >
                      <Plus className="h-4 w-4" />
                      <span>Создать черновик</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleLoadDemoData()}
                      className="inline-flex items-center gap-1.5 rounded-full border border-black/[0.08] bg-black/[0.04] px-3.5 py-1.5 text-xs font-medium text-[#1C1C1E] hover:bg-black/[0.08] dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
                    >
                      <Sparkles className="h-4 w-4 text-[#6E6E73] dark:text-[#98989D]" />
                      <span>Загрузить демо-данные</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <>
                <RequestsTable
                  items={filteredItems}
                  selectedId={selectedId}
                  onSelect={setSelectedId}
                  onAttachInvoice={(req, file) => void handleAttachInvoiceFile(req, file)}
                  onOpenInvoiceFile={(id) => void handleOpenInvoiceFile(id)}
                />
                <RequestsCardList
                  items={filteredItems}
                  onSelect={setSelectedId}
                  onOpenInvoiceFile={(id) => void handleOpenInvoiceFile(id)}
                />
              </>
            )}
          </>
        )}
      </main>

      <RequestDetailDrawer
        request={selectedRequest}
        isParsingInvoice={isParsingInvoice}
        showApprovalPrompt={
          Boolean(selectedRequest && invoicePromptRequestId === selectedRequest.id)
        }
        invoiceParseWarning={
          selectedRequest && invoiceParseWarning?.requestId === selectedRequest.id
            ? invoiceParseWarning.text
            : null
        }
        onDismissApprovalPrompt={() => setInvoicePromptRequestId(null)}
        onClose={() => {
          setSelectedId(null);
          setInvoiceParseWarning(null);
        }}
        onUpdateRequest={handleUpdateRequest}
        onChangeStatus={handleChangeStatus}
        onToggleItemReceived={handleToggleItemReceived}
        onToggleAllItemsReceived={handleToggleAllItemsReceived}
        onDeleteRequest={handleDeleteRequest}
        onAttachInvoiceFile={handleAttachInvoiceFile}
        onOpenInvoiceFile={handleOpenInvoiceFile}
        onRemoveInvoiceFile={handleRemoveInvoiceFile}
        onExportExcel={handleExportExcel}
        onOpenEmailTemplates={(req) => setEmailTemplatesRequest(req)}
        onOpenAddItem={() => setEditingItemState({ open: true, item: null })}
        onOpenEditItem={(item) => setEditingItemState({ open: true, item })}
        onCopyText={handleCopyText}
      />

      <EmailTemplatesModal
        request={emailTemplatesRequest}
        isOpen={Boolean(emailTemplatesRequest)}
        onClose={() => setEmailTemplatesRequest(null)}
        onCopyText={handleCopyText}
        onOpenAiSettings={() => setSettingsModal({ open: true, tab: 'ai' })}
        aiKeyVersion={aiKeyVersion}
        onAiProviderChanged={(provider) => handleCloudSettingsChange({ aiProvider: provider })}
      />

      <SheetPickerModal
        inspected={inspectedWorkbook}
        onSelectSheet={(sheetName) => {
          if (inspectedWorkbook) {
            void finalizeExcelSheet(inspectedWorkbook, sheetName);
          }
        }}
        onClose={() => setInspectedWorkbook(null)}
      />

      <QuickDraftModal
        isOpen={isQuickDraftOpen}
        onClose={() => setIsQuickDraftOpen(false)}
        onCreate={handleCreateQuickDraft}
      />

      <ItemEditModal
        isOpen={editingItemState.open}
        initialItem={editingItemState.item}
        onClose={() => setEditingItemState({ open: false, item: null })}
        onSave={(item, saveToCatalog) => void handleSaveItemFromModal(item, saveToCatalog)}
      />

      <SettingsModal
        isOpen={settingsModal.open}
        initialTab={settingsModal.tab}
        onClose={() => setSettingsModal((prev) => ({ ...prev, open: false }))}
        storageMode={storageService.mode}
        requestsCount={requests.length}
        localBackupCount={localBackupCount}
        userEmail={authUser?.email ?? null}
        onSignOut={authUser ? handleSignOut : undefined}
        onCloudSettingsChange={handleCloudSettingsChange}
        onExportJson={handleExportJson}
        onImportJson={handleImportJson}
        onMigrateLocalToSupabase={handleMigrateLocalToSupabase}
        onLoadDemoData={handleLoadDemoData}
        onKeyChanged={() => setAiKeyVersion((v) => v + 1)}
        onNotify={(msg, tone) => showToast(msg, tone)}
      />

      {toast && (
        <div
          role="status"
          className={`ios-sheet fixed right-4 bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] z-50 flex items-center gap-3 rounded-full px-4 py-2 text-xs font-medium ${
            toast.tone === 'error'
              ? '!border-[#FF3B30]/40 !bg-[#FF3B30] !text-white'
              : 'text-[#1C1C1E] dark:text-[#F5F5F7]'
          }`}
        >
          <span>{toast.message}</span>
          {toast.action && (
            <button
              type="button"
              onClick={toast.action.onClick}
              className="ios-btn-blue rounded-full px-2.5 py-0.5 text-[11px]"
            >
              {toast.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default App;
