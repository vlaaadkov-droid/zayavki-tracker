import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, WifiOff, RefreshCw, Database, Building2, Wallet, ArrowRight, X } from 'lucide-react';
import { hardRefreshApp, subscribeAppUpdate } from './utils/appUpdate';
import { AdminModePickerModal, type AdminSessionMode } from './components/AdminModePickerModal';
import { ApprovalsView } from './components/ApprovalsView';
import { AuthScreen } from './components/AuthScreen';
import { CatalogView } from './components/CatalogView';
import { CompanyView } from './components/CompanyView';
import { CustomSelect } from './components/CustomSelect';
import { DashboardCards } from './components/DashboardCards';
import { EmailTemplatesModal } from './components/EmailTemplatesModal';
import { ExcelDropZone } from './components/ExcelDropZone';
import { ExcelImportConfirmModal } from './components/ExcelImportConfirmModal';
import { FilterBar, type BuyerQueueFilter, type RequestsViewMode } from './components/FilterBar';
import { Header } from './components/Header';
import { InviteConfirmModal } from './components/InviteConfirmModal';
import { ItemEditModal } from './components/ItemEditModal';
import { ProfileModal } from './components/ProfileModal';
import { QuickDraftModal } from './components/QuickDraftModal';
import { RequestDetailDrawer } from './components/RequestDetailDrawer';
import { HomeDashboardView } from './components/HomeDashboardView';
import { RequestsCardList } from './components/RequestsCardList';
import { RequestsKanbanBoard } from './components/RequestsKanbanBoard';
import { RequestsTable } from './components/RequestsTable';
import { RoleActionBanner } from './components/RoleActionBanner';
import { SettingsModal, type SettingsTab } from './components/SettingsModal';
import { SheetPickerModal } from './components/SheetPickerModal';
import { SiteBudgetsView } from './components/SiteBudgetsView';
import { WelcomeModal } from './components/WelcomeModal';
import {
  getPublicAdminRoleLabel,
  ORG_ROLE_META,
  PUBLIC_ADMIN_ROLE_BADGE_CLASS,
  URGENCY_WEIGHT,
} from './constants/organization';
import { ACTIVE_STATUSES, ARCHIVE_STATUSES } from './constants/statuses';
import { WorkspacePrefsProvider } from './contexts/WorkspacePrefsContext';
import { useApprovalsAndNotifications } from './hooks/useApprovalsAndNotifications';
import { useAuthAndSettings } from './hooks/useAuthAndSettings';
import { useCatalog } from './hooks/useCatalog';
import { useOrganization } from './hooks/useOrganization';
import { useOrgPresence } from './hooks/useOrgPresence';
import { useRequests } from './hooks/useRequests';
import { useSiteBudgets } from './hooks/useSiteBudgets';
import { notifyOrgRequestEvent } from './services/commentService';
import { openSharedStorageFile } from './services/invoiceFileStore';
import { hasYandexMailAutoConfig } from './services/mailService';
import { clearSavedWorkspaceId } from './services/organizationService';
import {
  createOrgSupplier,
  deleteOrgSupplier,
  fetchOrgSuppliers,
  updateOrgSupplier,
} from './services/supplierService';
import { isSupabaseConfigured, supabaseClient } from './services/supabaseClient';
import { storageService } from './services/storageService';
import {
  isRequestVisibleForOrgMember,
  resolveAutoStatusAfterEmailSend,
} from './utils/roleGuides';
import type { EmailRecipient } from './utils/templates';
import type {
  AppView,
  DashboardFilter,
  IncomingApprovalItem,
  ListTab,
  OrganizationSupplier,
  ProcurementRequest,
  RequestItem,
  RequestStatus,
  RequestUrgency,
} from './types/procurement';
import { formatDate } from './utils/formatters';
import {
  canUserManageBudgets,
  canUserViewBudgets,
  formatBudgetMonthLabel,
  getCurrentBudgetMonth,
  isBudgetReminderSnoozed,
  snoozeBudgetReminder,
} from './utils/budget';
import { searchRequests } from './utils/search';
import { isRequestOverdue } from './utils/sla';
import {
  getPendingSignupWelcomeEmail,
  hasSeenWelcomeForUser,
  markWelcomeSeenForUser,
  shouldAutoOpenWelcome,
} from './utils/welcome';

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
  const [activeView, setActiveView] = useState<AppView>('home');

  const [activeTab, setActiveTab] = useState<ListTab>('active');
  const [dashboardFilter, setDashboardFilter] = useState<DashboardFilter>('all');
  const [statusFilter, setStatusFilter] = useState<RequestStatus | 'all'>('all');
  const [siteFilter, setSiteFilter] = useState<string>('all');
  const [workshopFilter, setWorkshopFilter] = useState<string>('all');
  const [urgencyFilter, setUrgencyFilter] = useState<RequestUrgency | 'all'>('all');
  const [buyerFilter, setBuyerFilter] = useState<BuyerQueueFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [requestsViewMode, setRequestsViewMode] = useState<RequestsViewMode>(() => {
    try {
      const saved =
        typeof window !== 'undefined'
          ? window.localStorage.getItem('procurement_requests_view_mode_v1')
          : null;
      return saved === 'table' ? 'table' : 'stages';
    } catch {
      return 'stages';
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem('procurement_requests_view_mode_v1', requestsViewMode);
    } catch {
      // ignore storage errors
    }
  }, [requestsViewMode]);

  const [isSettingsOpen, setIsSettingsOpen] = useState(() => {
    try {
      const raw = localStorage.getItem('procurement_settings_resume_v1');
      if (!raw) return false;
      const parsed = JSON.parse(raw) as { open?: boolean; ts?: number };
      return Boolean(parsed.open && parsed.ts && Date.now() - parsed.ts < 30 * 60 * 1000);
    } catch {
      return false;
    }
  });
  const [settingsTab, setSettingsTab] = useState<SettingsTab>(() => {
    try {
      const raw = localStorage.getItem('procurement_settings_resume_v1');
      if (!raw) return 'profile';
      const parsed = JSON.parse(raw) as { tab?: SettingsTab; ts?: number };
      if (parsed.tab && parsed.ts && Date.now() - parsed.ts < 30 * 60 * 1000) {
        return parsed.tab;
      }
      return 'profile';
    } catch {
      return 'profile';
    }
  });
  const [isQuickDraftOpen, setIsQuickDraftOpen] = useState(false);
  const [isItemModalOpen, setIsItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<RequestItem | null>(null);
  const [itemModalOverrideRequest, setItemModalOverrideRequest] =
    useState<ProcurementRequest | null>(null);
  const [emailModalState, setEmailModalState] = useState<{
    request: ProcurementRequest;
    templateId?: string | null;
  } | null>(null);
  const openEmailModal = useCallback(
    (request: ProcurementRequest, preset?: { templateId?: string }) => {
      setEmailModalState({
        request,
        templateId: preset?.templateId ?? null,
      });
    },
    []
  );
  const [isWelcomeOpen, setIsWelcomeOpen] = useState(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [commentsRealtimeVersion, setCommentsRealtimeVersion] = useState(0);
  const [emailLogVersion, setEmailLogVersion] = useState(0);
  const [suppliers, setSuppliers] = useState<OrganizationSupplier[]>([]);

  const [toast, setToast] = useState<ToastState | null>(null);
  const [hasAppUpdate, setHasAppUpdate] = useState(false);
  const [isUpdateBannerDismissed, setIsUpdateBannerDismissed] = useState(false);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return subscribeAppUpdate((available) => {
      setHasAppUpdate(available);
      if (available) {
        setIsUpdateBannerDismissed(false);
      }
    });
  }, []);
  const excelInputRef = useRef<HTMLInputElement>(null);

  const showToast = useCallback(
    (
      message: string,
      tone: 'info' | 'success' | 'error' = 'success',
      action?: { label: string; onClick: () => void },
      durationMs = 3800
    ) => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      const id = Date.now();
      setToast({ id, message, tone, action });
      toastTimerRef.current = window.setTimeout(() => {
        setToast((prev) => (prev?.id === id ? null : prev));
      }, durationMs);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const loadAllRef = useRef<() => Promise<void>>(async () => {});
  const resetRequestsRef = useRef<() => void>(() => {});
  const resetCatalogRef = useRef<() => void>(() => {});

  const handleSessionReady = useCallback(async () => {
    if (!isSupabaseConfigured) {
      await loadAllRef.current();
    }
  }, []);

  const handleSignedOutReset = useCallback(() => {
    clearSavedWorkspaceId();
    resetRequestsRef.current();
    resetCatalogRef.current();
  }, []);

  const {
    theme,
    authUser,
    userLoginId,
    isAuthChecking,
    isPasswordRecovery,
    clearPasswordRecovery,
    workspacePrefs,
    emailSignature,
    knownEmails,
    aiKeyVersion,
    bumpAiKeyVersion,
    handleSelectTheme,
    handleToggleTheme,
    handleCloudSettingsChange,
    handleSaveEmailSignature,
    handleRememberEmails,
    handleSaveLoginId,
    handleSignOut,
  } = useAuthAndSettings({
    onShowToast: showToast,
    onSessionReady: handleSessionReady,
    onSignedOutReset: handleSignedOutReset,
  });

  const handleCloseWelcome = useCallback(() => {
    if (authUser?.id) {
      markWelcomeSeenForUser(authUser.id);
    }
    setIsWelcomeOpen(false);
  }, [authUser?.id]);

  useEffect(() => {
    if (isAuthChecking || !authUser?.id) return;
    if (
      shouldAutoOpenWelcome({
        userId: authUser.id,
        userEmail: authUser.email,
        createdAt: authUser.created_at,
        pendingSignupEmail: getPendingSignupWelcomeEmail(),
        alreadySeen: hasSeenWelcomeForUser(authUser.id),
      })
    ) {
      markWelcomeSeenForUser(authUser.id);
      setIsWelcomeOpen(true);
    }
  }, [authUser?.created_at, authUser?.email, authUser?.id, isAuthChecking]);

  const {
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
  } = useCatalog({
    onShowToast: showToast,
  });

  resetCatalogRef.current = resetCatalogState;

  const {
    requests,
    selectedId,
    setSelectedId,
    selectedRequest,
    isLoadingRequests,
    offlineRequestsInfo,
    isParsingExcel,
    isParsingInvoice,
    invoicePromptRequestId,
    setInvoicePromptRequestId,
    invoiceParseWarning,
    setInvoiceParseWarning,
    inspectedWorkbook,
    setInspectedWorkbook,
    pendingExcelImport,
    cancelPendingExcelImport,
    confirmExcelImport,
    localBackupCount,
    loadRequests,
    loadRequestsSilent,
    resetRequestsState,
    handleUpdateRequest,
    handleUpdateRequestMeta,
    handleAttachInvoiceFile,
    handleAddManualInvoice,
    handleUpdateInvoice,
    handleDeleteInvoice,
    handleOpenInvoiceFile,
    handleChangeStatus,
    handleUpdateItemReceivedQuantity,
    handleToggleItemReceived,
    handleToggleAllItemsReceived,
    handleDeleteRequest,
    finalizeExcelSheet,
    handleExcelFile,
    handleCreateQuickDraft,
    handleCreateRequestFromCatalog,
    handleSaveItemFromModal,
    handleDeleteRequestItem,
    handleExportExcel,
    handleExportJson,
    handleImportJson,
    handleMigrateLocalToSupabase,
    handleLoadDemoData,
  } = useRequests({
    onShowToast: showToast,
    onUpsertCatalogFromItems: upsertCatalogFromItems,
    onSyncCatalogFromRequests: handleSyncCatalogFromRequests,
    onAfterExcelImport: () => setActiveView('requests'),
    onReloadAll: () => loadAllRef.current(),
  });

  resetRequestsRef.current = resetRequestsState;

  loadAllRef.current = useCallback(async () => {
    await Promise.all([loadRequests(), loadCatalog()]);
  }, [loadCatalog, loadRequests]);

  const handleReloadRequestsOnly = useCallback(async () => {
    await Promise.all([loadRequests(), loadCatalog()]);
  }, [loadCatalog, loadRequests]);

  const {
    outgoingApprovals,
    incomingApprovals,
    notifications,
    unreadCount,
    isLoadingApprovals,
    pushSupported,
    needsIosPwaInstall,
    isPushSubscribed,
    isPushBusy,
    isTestingPush,
    pushDiagnostics,
    refreshApprovalsAndNotifications,
    refreshPushDiagnostics,
    handleSendForApproval,
    handleDecideApproval,
    handleDirectDecideApproval,
    handleMarkNotificationRead,
    handleMarkAllNotificationsRead,
    handleArchiveAllNotifications,
    handleTogglePush,
    handleSendTestPush,
  } = useApprovalsAndNotifications({
    authUserId: authUser?.id ?? null,
    onShowToast: showToast,
    onRequestsChanged: handleReloadRequestsOnly,
  });

  const {
    isPlatformAdmin,
    canCreateOrganization,
    ownedOrganizationsCount,
    organizations,
    activeWorkspaceId,
    isPersonalMode,
    organization,
    membership,
    members,
    sites,
    workshops,
    invites,
    personalRequestsCount,
    isLoadingOrg,
    pendingInviteModal,
    pendingJoinProfile,
    refreshOrganization,
    handleSelectWorkspace,
    handleCreateOrganization,
    handleRenameOrganization,
    handleDeleteOrganization,
    handlePreviewInviteCode,
    handleJoinByInviteCode,
    handleConfirmPendingInvite,
    handleDismissPendingInvite,
    handleCreateInvite,
    handleDeleteInvite,
    handleUpdateMember,
    handleUpdateMyProfile,
    handleAddSite,
    handleRenameSite,
    handleToggleSiteArchive,
    handleAddWorkshop,
    handleRenameWorkshop,
    handleDeleteWorkshop,
    handleMigratePersonalRequests,
    handleAssignBuyer,
  } = useOrganization({
    authUserId: authUser?.id ?? null,
    fallbackActorName: userLoginId ? `@${userLoginId}` : authUser?.email ?? '',
    onShowToast: showToast,
    onOrgRequestsChanged: handleReloadRequestsOnly,
  });

  const [adminSessionMode, setAdminSessionMode] = useState<AdminSessionMode | null>(null);
  const [adminSessionHydratedKey, setAdminSessionHydratedKey] = useState<string | null>(null);
  const adminSessionStorageKey = `procurement_admin_session_mode_v2:${authUser?.id || 'guest'}:${organization?.id || 'personal'}`;

  useEffect(() => {
    if (!authUser?.id) {
      setAdminSessionMode(null);
      setAdminSessionHydratedKey(null);
      return;
    }
    try {
      const saved = localStorage.getItem(adminSessionStorageKey);
      if (saved === 'admin' || saved === 'initiator') {
        setAdminSessionMode(saved);
      } else {
        setAdminSessionMode(null);
      }
    } catch {
      setAdminSessionMode(null);
    }
    setAdminSessionHydratedKey(adminSessionStorageKey);
  }, [adminSessionStorageKey, authUser?.id]);

  const handleSelectAdminSessionMode = useCallback(
    (mode: AdminSessionMode) => {
      setAdminSessionMode(mode);
      try {
        localStorage.setItem(adminSessionStorageKey, mode);
      } catch {
        // ignore storage errors
      }
    },
    [adminSessionStorageKey]
  );

  const clearAdminSessionMode = useCallback(() => {
    setAdminSessionMode(null);
  }, []);

  const onlineUserIds = useOrgPresence(organization?.id ?? null, authUser?.id ?? null);

  const isRealAdmin = membership?.role === 'admin';
  const isAdminInInitiatorMode = isRealAdmin && adminSessionMode === 'initiator';
  const effectiveMembership = useMemo(
    () =>
      membership && isAdminInInitiatorMode
        ? { ...membership, role: 'initiator' as const }
        : membership,
    [isAdminInInitiatorMode, membership]
  );
  const effectiveIsPlatformAdmin = isAdminInInitiatorMode ? false : isPlatformAdmin;

  const canViewBudgets = useMemo(
    () =>
      isAdminInInitiatorMode
        ? true
        : canUserViewBudgets(organization, effectiveMembership, authUser?.id ?? null),
    [authUser?.id, effectiveMembership, isAdminInInitiatorMode, organization]
  );
  const canManageBudgets = useMemo(
    () =>
      isAdminInInitiatorMode
        ? false
        : canUserManageBudgets(organization, effectiveMembership, authUser?.id ?? null),
    [authUser?.id, effectiveMembership, isAdminInInitiatorMode, organization]
  );

  const {
    selectedMonth: budgetSelectedMonth,
    setSelectedMonth: setBudgetSelectedMonth,
    budgets: siteBudgets,
    currentMonthBudgets,
    budgetsByMonth: siteBudgetsByMonth,
    isLoadingBudgets,
    loadMonthBudgets,
    handleSaveSiteBudget,
    handleCopyFromPreviousMonth,
  } = useSiteBudgets({
    orgId: organization?.id ?? null,
    userId: authUser?.id ?? null,
    canViewBudgets,
    onShowToast: showToast,
  });

  const [budgetReminderSnoozed, setBudgetReminderSnoozed] = useState(false);

  useEffect(() => {
    if (!organization?.id || !canManageBudgets) {
      setBudgetReminderSnoozed(false);
      return;
    }
    setBudgetReminderSnoozed(isBudgetReminderSnoozed(organization.id, authUser?.id ?? null));
  }, [authUser?.id, canManageBudgets, organization?.id]);

  const unsetBudgetSitesCurrentMonth = useMemo(() => {
    if (!organization || membership?.role !== 'director') return [];
    const active = sites.filter((s) => !s.isArchived);
    const configuredIds = new Set(
      currentMonthBudgets.filter((b) => b.limitAmount > 0).map((b) => b.siteId)
    );
    return active.filter((s) => !configuredIds.has(s.id));
  }, [canManageBudgets, currentMonthBudgets, organization, sites]);

  const sitesMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const s of sites) {
      map[s.id] = s.name;
    }
    return map;
  }, [sites]);

  const workshopsMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const w of workshops) {
      map[w.id] = w.name;
    }
    return map;
  }, [workshops]);

  const visibilityContext = useMemo(
    () => ({
      isInOrganization: Boolean(organization),
      role: membership?.role ?? null,
      currentUserId: authUser?.id ?? null,
      memberSiteId: membership?.siteId ?? null,
    }),
    [authUser?.id, membership?.role, membership?.siteId, organization]
  );

  const visibleRequests = useMemo(
    () => requests.filter((req) => isRequestVisibleForOrgMember(req, visibilityContext)),
    [requests, visibilityContext]
  );

  const visibleSelectedRequest = useMemo(() => {
    if (!selectedRequest) return null;
    return isRequestVisibleForOrgMember(selectedRequest, visibilityContext)
      ? selectedRequest
      : null;
  }, [selectedRequest, visibilityContext]);

  const latestSelectedApproval = useMemo(() => {
    if (!visibleSelectedRequest) return null;
    return (
      outgoingApprovals.find(
        (item) =>
          item.requestId === visibleSelectedRequest.id &&
          (!visibleSelectedRequest.ownerId || item.ownerId === visibleSelectedRequest.ownerId)
      ) ?? null
    );
  }, [outgoingApprovals, visibleSelectedRequest]);

  useEffect(() => {
    if (!authUser?.id || !organization?.id || !isSupabaseConfigured) {
      setSuppliers([]);
      return;
    }
    void fetchOrgSuppliers(organization.id)
      .then(setSuppliers)
      .catch(() => {});
  }, [authUser?.id, organization?.id]);

  const handleAddOrgSupplier = useCallback(
    async (params: {
      name: string;
      email?: string;
      contactName?: string;
      phone?: string;
    }): Promise<OrganizationSupplier | null> => {
      if (!organization?.id) return null;
      try {
        const created = await createOrgSupplier({
          orgId: organization.id,
          ...params,
        });
        setSuppliers((prev) =>
          [...prev, created].sort((a, b) => a.name.localeCompare(b.name, 'ru'))
        );
        showToast(`Поставщик «${created.name}» добавлен`, 'success');
        return created;
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Не удалось добавить поставщика',
          'error'
        );
        return null;
      }
    },
    [organization?.id, showToast]
  );

  const handleUpdateOrgSupplier = useCallback(
    async (
      supplierId: string,
      params: {
        name: string;
        email?: string;
        contactName?: string;
        phone?: string;
      }
    ) => {
      try {
        const updated = await updateOrgSupplier(supplierId, params);
        setSuppliers((prev) =>
          prev
            .map((s) => (s.id === supplierId ? updated : s))
            .sort((a, b) => a.name.localeCompare(b.name, 'ru'))
        );
        showToast(`Поставщик «${updated.name}» обновлён`, 'success');
        return true;
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Не удалось обновить поставщика',
          'error'
        );
        return false;
      }
    },
    [showToast]
  );

  const handleDeleteOrgSupplier = useCallback(
    async (supplierId: string) => {
      try {
        await deleteOrgSupplier(supplierId);
        setSuppliers((prev) => prev.filter((s) => s.id !== supplierId));
        showToast('Поставщик удалён', 'info');
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Не удалось удалить поставщика',
          'error'
        );
      }
    },
    [showToast]
  );

  const handleImportCatalogFromExcelFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      try {
        const { inspectExcelWorkbook, parseExcelSheet } = await import('./services/excelParser');
        const allItems: RequestItem[] = [];
        let processedFiles = 0;
        let failedFiles = 0;

        for (const file of files) {
          try {
            const buffer = await file.arrayBuffer();
            const inspected = inspectExcelWorkbook(buffer, file.name);
            const firstSheet = inspected.sheets[0]?.name;
            if (!firstSheet) {
              failedFiles += 1;
              continue;
            }
            const parsed = parseExcelSheet(inspected.workbook, firstSheet, file.name);
            if (parsed.items.length > 0) {
              allItems.push(...parsed.items);
            }
            processedFiles += 1;
          } catch {
            failedFiles += 1;
          }
        }

        if (allItems.length === 0) {
          showToast(
            failedFiles > 0
              ? 'Не удалось распознать позиции в выбранных Excel-файлах'
              : 'В выбранных файлах не найдено позиций для каталога',
            'error'
          );
          return;
        }

        await upsertCatalogFromItems(allItems);
        const failSuffix = failedFiles > 0 ? ` (ошибок файлов: ${failedFiles})` : '';
        showToast(
          `Каталог обновлён: обработано файлов — ${processedFiles}, позиций — ${allItems.length}${failSuffix}`,
          'success'
        );
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Ошибка импорта каталога из Excel',
          'error'
        );
      }
    },
    [showToast, upsertCatalogFromItems]
  );

  const mergedApprovals = useMemo<IncomingApprovalItem[]>(() => {
    if (!organization) return incomingApprovals;
    const existingPendingKeys = new Set(
      incomingApprovals
        .filter((item) => item.approval.status === 'pending')
        .map((item) => `${item.approval.ownerId}:${item.approval.requestId}`)
    );
    const fallbackItems: IncomingApprovalItem[] = [];
    for (const req of visibleRequests) {
      if (req.orgId !== organization.id || req.status !== 'waiting_approval') continue;
      const ownerId = req.ownerId || authUser?.id || '';
      const key = `${ownerId}:${req.id}`;
      if (existingPendingKeys.has(key)) continue;
      fallbackItems.push({
        approval: {
          id: `direct:${ownerId}:${req.id}`,
          ownerId,
          requestId: req.id,
          ownerEmail: req.createdByName || '',
          approverId: authUser?.id ?? null,
          approverEmail: authUser?.email ?? '',
          status: 'pending',
          requestComment: req.notes || '',
          decisionComment: '',
          createdAt: req.statusUpdatedAt || req.createdAt,
        },
        request: req,
      });
    }
    return [...incomingApprovals, ...fallbackItems];
  }, [authUser?.email, authUser?.id, incomingApprovals, organization, visibleRequests]);

  const effectivePendingApprovals = useMemo(
    () => mergedApprovals.filter((item) => item.approval.status === 'pending'),
    [mergedApprovals]
  );
  const effectivePendingApprovalsCount = effectivePendingApprovals.length;
  const effectivePendingApprovalsAmount = useMemo(
    () =>
      effectivePendingApprovals.reduce(
        (acc, item) =>
          acc + (item.request?.invoiceAmount ?? item.request?.totalAmount ?? 0),
        0
      ),
    [effectivePendingApprovals]
  );

  const canShowApprovalsTab = isAdminInInitiatorMode
    ? false
    : !organization ||
      effectiveMembership?.role === 'director' ||
      effectiveMembership?.role === 'admin' ||
      effectivePendingApprovalsCount > 0;

  useEffect(() => {
    if (activeView === 'approvals' && !canShowApprovalsTab) {
      setActiveView('requests');
    }
  }, [activeView, canShowApprovalsTab]);

  // Автосинхронизация заявок, счетов и комментариев в реальном времени между участниками компании
  useEffect(() => {
    if (!authUser?.id || !isSupabaseConfigured || !supabaseClient) return;
    const client = supabaseClient;
    let debounceTimer: number | null = null;
    const scheduleRefresh = () => {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => {
        void loadRequestsSilent();
        void refreshApprovalsAndNotifications();
      }, 600);
    };

    const channel = client
      .channel(`team-sync-${authUser.id}-${organization?.id ?? 'personal'}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'requests' }, scheduleRefresh)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'request_invoices' },
        scheduleRefresh
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'request_comments' },
        () => {
          setCommentsRealtimeVersion((v) => v + 1);
          scheduleRefresh();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'request_emails' },
        () => {
          setEmailLogVersion((v) => v + 1);
          setCommentsRealtimeVersion((v) => v + 1);
          scheduleRefresh();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'organization_suppliers' },
        () => {
          if (organization?.id) {
            void fetchOrgSuppliers(organization.id).then(setSuppliers).catch(() => {});
          }
        }
      )
      .subscribe();

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadRequestsSilent();
      }
    }, 30_000);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void loadRequestsSilent();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
      void client.removeChannel(channel);
    };
  }, [authUser?.id, loadRequestsSilent, organization?.id, refreshApprovalsAndNotifications]);

  const handleOpenNotificationTarget = useCallback(
    async (notification: { type: string; requestId: string }) => {
      if (notification.type === 'approval_requested') {
        setActiveView('approvals');
        return;
      }
      if (isPersonalMode && organizations.length > 0) {
        await handleSelectWorkspace(organizations[0].id);
      }
      setActiveView('requests');
      setSearchQuery('');
      setDashboardFilter('all');
      setStatusFilter('all');
      setSiteFilter('all');
      setUrgencyFilter('all');
      setBuyerFilter('all');
      setActiveTab('all');
      void loadRequestsSilent();
      if (notification.requestId) {
        setSelectedId(notification.requestId);
      }
    },
    [
      handleSelectWorkspace,
      isPersonalMode,
      loadRequestsSilent,
      organizations,
      setSelectedId,
    ]
  );

  const handleOpenSharedStorageFile = useCallback(
    async (storagePath: string) => {
      const ok = await openSharedStorageFile(storagePath);
      if (!ok) {
        showToast('Не удалось открыть файл из облачного хранилища', 'error');
      }
    },
    [showToast]
  );

  // Обработка deep-link параметров из Push-уведомления (?view=approvals / ?request=...)
  useEffect(() => {
    if (isAuthChecking || !authUser?.id) return;
    const params = new URLSearchParams(window.location.search);
    const viewParam = params.get('view');
    const reqParam = params.get('request');
    if (!viewParam && !reqParam) return;

    if (viewParam === 'approvals') {
      setActiveView('approvals');
    } else if (reqParam) {
      setActiveView('requests');
      setSelectedId(reqParam);
    }

    params.delete('view');
    params.delete('request');
    const nextSearch = params.toString();
    const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
    window.history.replaceState(null, '', cleanUrl);
  }, [authUser?.id, isAuthChecking, setSelectedId]);

  const handleCopyText = useCallback(
    async (text: string, label: string) => {
      try {
        await navigator.clipboard.writeText(text);
        showToast(label);
      } catch {
        showToast('Не удалось скопировать в буфер обмена', 'error');
      }
    },
    [showToast]
  );

  const activeCount = useMemo(
    () => visibleRequests.filter((r) => ACTIVE_STATUSES.includes(r.status)).length,
    [visibleRequests]
  );

  const archiveCount = useMemo(
    () => visibleRequests.filter((r) => ARCHIVE_STATUSES.includes(r.status)).length,
    [visibleRequests]
  );

  const filteredMatches = useMemo(() => {
    const trimmed = searchQuery.trim();
    const matches = searchRequests(visibleRequests, trimmed);
    const nowMs = Date.now();

    const filtered = trimmed
      ? matches
      : matches.filter(({ request }) => {
          if (activeTab === 'active' && !ACTIVE_STATUSES.includes(request.status)) {
            return false;
          }
          if (activeTab === 'archive' && !ARCHIVE_STATUSES.includes(request.status)) {
            return false;
          }
          if (dashboardFilter === 'waiting_invoice' && request.status !== 'waiting_invoice') {
            return false;
          }
          if (dashboardFilter === 'waiting_approval' && request.status !== 'waiting_approval') {
            return false;
          }
          if (
            dashboardFilter === 'in_delivery_or_partial' &&
            request.status !== 'in_delivery' &&
            request.status !== 'partial'
          ) {
            return false;
          }
          if (dashboardFilter === 'overdue' && !isRequestOverdue(request, nowMs, workspacePrefs)) {
            return false;
          }
          if (statusFilter !== 'all' && request.status !== statusFilter) {
            return false;
          }
          if (siteFilter !== 'all' && request.siteId !== siteFilter) {
            return false;
          }
          if (workshopFilter !== 'all' && request.workshopId !== workshopFilter) {
            return false;
          }
          if (urgencyFilter !== 'all' && (request.urgency ?? 'normal') !== urgencyFilter) {
            return false;
          }
          if (buyerFilter === 'unassigned' && request.assignedBuyerId) {
            return false;
          }
          if (
            buyerFilter === 'mine' &&
            (!authUser?.id || request.assignedBuyerId !== authUser.id)
          ) {
            return false;
          }
          return true;
        });

    return [...filtered].sort((a, b) => {
      const urgA = URGENCY_WEIGHT[a.request.urgency ?? 'normal'] ?? 2;
      const urgB = URGENCY_WEIGHT[b.request.urgency ?? 'normal'] ?? 2;
      if (urgA !== urgB) return urgA - urgB;
      return (
        new Date(b.request.createdAt).getTime() - new Date(a.request.createdAt).getTime()
      );
    });
  }, [
    activeTab,
    authUser?.id,
    buyerFilter,
    dashboardFilter,
    searchQuery,
    siteFilter,
    workshopFilter,
    statusFilter,
    urgencyFilter,
    visibleRequests,
    workspacePrefs,
  ]);

  const handleEmailSentWorkflow = useCallback(
    async (payload: {
      request: ProcurementRequest;
      templateId: string;
      recipientGroup: EmailRecipient;
      toEmails: string[];
      ccEmails: string[];
      deliveryMode: 'smtp_auto' | 'yandex_compose';
    }) => {
      const liveReq =
        requests.find((r) => r.id === payload.request.id) ?? payload.request;

      const decision = resolveAutoStatusAfterEmailSend({
        request: liveReq,
        templateId: payload.templateId,
        recipientGroup: payload.recipientGroup,
        toEmails: payload.toEmails,
        ccEmails: payload.ccEmails,
        orgMembers: members,
        currentUserRole: membership?.role ?? null,
      });

      const ownerId = liveReq.ownerId || authUser?.id || '';

      if (decision.directApprove && ownerId && liveReq.orgId) {
        const ok = await handleDirectDecideApproval(
          ownerId,
          liveReq.id,
          'approved',
          'Согласовано письмом'
        );
        if (ok) {
          void refreshApprovalsAndNotifications();
        }
        return;
      }

      if (decision.nextStatus && decision.nextStatus !== liveReq.status) {
        const skipStatusNotify = Boolean(
          decision.notifyEvent === 'sent_to_supply' || decision.createApprovalTarget
        );
        await handleChangeStatus(liveReq, decision.nextStatus, { skipStatusNotify });
      }

      if (decision.autoAssignBuyerId && ownerId && liveReq.orgId) {
        await handleAssignBuyer(ownerId, liveReq.id, decision.autoAssignBuyerId);
      }

      if (decision.createApprovalTarget && liveReq.orgId && authUser?.id) {
        const commentText = liveReq.invoiceNumber
          ? `Счёт № ${liveReq.invoiceNumber} отправлен на согласование по почте`
          : 'Счёт отправлен на согласование по почте';
        await handleSendForApproval(
          liveReq.id,
          decision.createApprovalTarget.target,
          commentText,
          decision.createApprovalTarget.targetType,
          liveReq.ownerId ?? null
        );
      }

      if (decision.notifyEvent === 'sent_to_supply' && ownerId && liveReq.orgId) {
        void notifyOrgRequestEvent(
          ownerId,
          liveReq.id,
          'sent_to_supply',
          payload.toEmails.join(', ')
        );
      }

      if (decision.toastMessage) {
        showToast(decision.toastMessage, 'success');
      }
      void refreshApprovalsAndNotifications();
    },
    [
      authUser?.id,
      handleAssignBuyer,
      handleChangeStatus,
      handleDirectDecideApproval,
      handleSendForApproval,
      members,
      membership?.role,
      refreshApprovalsAndNotifications,
      requests,
      showToast,
    ]
  );

  // Закрытие выдвижной карточки по Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === 'Escape' &&
        selectedId &&
        !isItemModalOpen &&
        !emailModalState &&
        !isWelcomeOpen
      ) {
        setSelectedId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [emailModalState, isItemModalOpen, isWelcomeOpen, selectedId, setSelectedId]);

  if (isSupabaseConfigured && isAuthChecking) {
    return (
      <div className="ios-canvas flex min-h-screen items-center justify-center p-6">
        <div className="ios-card flex items-center gap-3 rounded-2xl px-5 py-4 text-sm text-[#475569] dark:text-[#CBD5E1]">
          <div className="h-4 w-4 animate-spin rounded-full border-2 border-[#0062CC] border-t-transparent dark:border-[#0A84FF]" />
          <span>Проверяем сессию…</span>
        </div>
      </div>
    );
  }

  if (isSupabaseConfigured && (!authUser || isPasswordRecovery)) {
    return (
      <AuthScreen
        theme={theme}
        onToggleTheme={handleToggleTheme}
        isPasswordRecovery={isPasswordRecovery}
        onPasswordRecoveryComplete={clearPasswordRecovery}
      />
    );
  }

  const isOfflineCacheBannerVisible =
    offlineRequestsInfo.active || offlineCatalogInfo.active;
  const offlineCachedAt = offlineRequestsInfo.cachedAt ?? offlineCatalogInfo.cachedAt;

  return (
    <WorkspacePrefsProvider value={workspacePrefs}>
      <div className="ios-canvas min-h-screen text-[#1C1C1E] dark:text-[#F5F5F7]">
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

        <Header
          theme={theme}
          onToggleTheme={handleToggleTheme}
          onSelectTheme={handleSelectTheme}
          activeView={activeView}
          onChangeView={setActiveView}
          catalogCount={catalogItems.length}
          pendingApprovalsCount={isAdminInInitiatorMode ? 0 : effectivePendingApprovalsCount}
          showBudgetsTab={canViewBudgets}
          unsetBudgetsCount={canManageBudgets ? unsetBudgetSitesCurrentMonth.length : 0}
          organizationName={organization?.name ?? null}
          orgRole={effectiveMembership?.role ?? null}
          orgPosition={effectiveMembership?.position ?? null}
          userFullName={
            (membership?.fullName?.trim() && membership.fullName.trim() !== userLoginId
              ? membership.fullName.trim()
              : typeof authUser?.user_metadata?.full_name === 'string'
                ? authUser.user_metadata.full_name.trim()
                : membership?.fullName?.trim()) ?? ''
          }
          userEmail={authUser?.email ?? null}
          userAvatarUrl={
            membership?.avatarUrl ||
            (typeof authUser?.user_metadata?.avatar_url === 'string'
              ? authUser.user_metadata.avatar_url
              : '')
          }
          storageMode={storageService.mode}
          localBackupPendingCount={localBackupCount}
          notifications={notifications}
          unreadNotificationsCount={unreadCount}
          pushSupported={pushSupported}
          needsIosPwaInstall={needsIosPwaInstall}
          isPushSubscribed={isPushSubscribed}
          isPushBusy={isPushBusy}
          isTestingPush={isTestingPush}
          onTogglePush={handleTogglePush}
          onSendTestPush={handleSendTestPush}
          onMarkNotificationRead={handleMarkNotificationRead}
          onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
          onArchiveAllNotifications={handleArchiveAllNotifications}
          onOpenNotificationTarget={handleOpenNotificationTarget}
          onOpenSettings={() => {
            setSettingsTab('profile');
            setIsSettingsOpen(true);
          }}
          onOpenProfile={() => setIsProfileModalOpen(true)}
          onSignOut={
            authUser
              ? async () => {
                  clearAdminSessionMode();
                  await handleSignOut();
                }
              : undefined
          }
          onTriggerExcelUpload={() => excelInputRef.current?.click()}
          onOpenQuickDraft={() => setIsQuickDraftOpen(true)}
          onOpenWelcome={() => setIsWelcomeOpen(true)}
          hasAppUpdate={hasAppUpdate}
          onHardRefreshApp={() => void hardRefreshApp()}
        />

        <main className="safe-bottom-page mx-auto w-full max-w-[1440px] space-y-5 px-4 py-5 sm:px-6 lg:px-8">
          {organizations.length > 0 && (
            <div className="ios-card flex flex-wrap items-center justify-between gap-2.5 rounded-2xl px-3.5 py-2.5">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Building2 className="h-4 w-4 text-[#0062CC] dark:text-[#64D2FF]" />
                {effectiveIsPlatformAdmin || organizations.length > 1 || personalRequestsCount > 0 ? (
                  <>
                    <span className="font-medium text-[#475569] dark:text-[#CBD5E1]">
                      Пространство:
                    </span>
                    <div className="min-w-[190px]">
                      <CustomSelect<string>
                        value={activeWorkspaceId}
                        onChange={(id) => {
                          setSiteFilter('all');
                          void handleSelectWorkspace(id);
                        }}
                        ariaLabel="Выбор активной компании"
                        variant="pill"
                        options={[
                          ...organizations.map((org) => ({
                            value: org.id,
                            label: org.name,
                          })),
                          { value: 'personal', label: 'Личные заявки' },
                        ]}
                      />
                    </div>
                  </>
                ) : (
                  <span className="font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                    {organization?.name || organizations[0].name}
                  </span>
                )}
                {effectiveMembership && (
                  effectiveMembership.role === 'admin' ? (
                    <div className="inline-flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${PUBLIC_ADMIN_ROLE_BADGE_CLASS}`}
                      >
                        {getPublicAdminRoleLabel(effectiveMembership.position)}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${ORG_ROLE_META.admin.badgeClass}`}
                      >
                        {ORG_ROLE_META.admin.label}
                      </span>
                    </div>
                  ) : isAdminInInitiatorMode ? (
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${PUBLIC_ADMIN_ROLE_BADGE_CLASS}`}
                    >
                      {getPublicAdminRoleLabel(effectiveMembership.position)}
                    </span>
                  ) : (
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        ORG_ROLE_META[effectiveMembership.role].badgeClass
                      }`}
                    >
                      {ORG_ROLE_META[effectiveMembership.role].label}
                    </span>
                  )
                )}
              </div>

              {activeView !== 'company' && (
                <button
                  type="button"
                  onClick={() => setActiveView('company')}
                  className="inline-flex items-center gap-1 rounded-full border border-slate-900/[0.12] bg-white/70 px-3 py-1 text-xs font-medium text-[#0062CC] transition hover:bg-white dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#64D2FF] dark:hover:bg-white/[0.14]"
                >
                  <span>
                    {effectiveMembership?.role === 'admin'
                      ? 'Управление компанией'
                      : 'Коллеги и поставщики'}
                  </span>
                  <ArrowRight className="h-3 w-3" />
                </button>
              )}
            </div>
          )}

          {canManageBudgets &&
            organization &&
            !budgetReminderSnoozed &&
            !isLoadingBudgets &&
            unsetBudgetSitesCurrentMonth.length > 0 &&
            (activeView === 'requests' || activeView === 'approvals') && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#FF9500]/35 bg-[#FF9500]/10 px-4 py-2.5 text-xs dark:border-[#FF9F0A]/35 dark:bg-[#FF9F0A]/15">
                <div className="flex min-w-0 items-center gap-2 text-[#B25000] dark:text-[#FFD60A]">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>
                    На <strong>{formatBudgetMonthLabel(getCurrentBudgetMonth())}</strong> не задан бюджет для площадок:{' '}
                    <strong>
                      {unsetBudgetSitesCurrentMonth.map((s) => s.name).join(', ')}
                    </strong>
                    .
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setBudgetSelectedMonth(getCurrentBudgetMonth());
                      setActiveView('budgets');
                    }}
                    className="ios-btn-blue inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-white"
                  >
                    <Wallet className="h-3 w-3" />
                    <span>Задать лимиты</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      snoozeBudgetReminder(organization.id, authUser?.id ?? null, 3);
                      setBudgetReminderSnoozed(true);
                    }}
                    className="ios-pill-btn inline-flex h-7 items-center rounded-full border border-[#B25000]/25 bg-white/80 px-2.5 text-xs font-medium text-[#B25000] dark:border-[#FFD60A]/30 dark:bg-white/[0.08] dark:text-[#FFD60A]"
                  >
                    Напомнить через 3 дня
                  </button>
                </div>
              </div>
            )}

          {isOfflineCacheBannerVisible && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#FF9500]/35 bg-[#FF9500]/10 px-4 py-2.5 text-xs dark:border-[#FF9F0A]/35 dark:bg-[#FF9F0A]/15">
              <div className="flex items-center gap-2 text-[#B25000] dark:text-[#FFB340]">
                <WifiOff className="h-4 w-4 shrink-0" />
                <span>
                  Офлайн-копия: сервер временно недоступен
                  {offlineCachedAt ? ` · снимок от ${formatDate(offlineCachedAt)}` : ''}.
                </span>
              </div>
              <button
                type="button"
                onClick={() => void loadAllRef.current()}
                className="ios-pill-btn inline-flex h-7 items-center justify-center gap-1.5 rounded-full border border-slate-900/[0.14] bg-white px-3 text-xs font-medium text-[#1C1C1E] transition hover:bg-slate-100 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Обновить</span>
              </button>
            </div>
          )}

          <div key={activeView} className="ios-tab-enter space-y-5">
          {activeView === 'home' ? (
            <HomeDashboardView
              requests={visibleRequests}
              sites={sites}
              workshops={workshops}
              catalogItems={catalogItems}
              siteBudgets={siteBudgets}
              siteBudgetsByMonth={siteBudgetsByMonth}
              notifications={notifications}
              members={members}
              organization={organization}
              membership={effectiveMembership}
              userDisplayName={
                (membership?.fullName?.trim() && membership.fullName.trim() !== userLoginId
                  ? membership.fullName.trim()
                  : null) ||
                authUser?.email?.split('@')[0] ||
                'Коллега'
              }
              canViewBudgets={Boolean(organization && canViewBudgets)}
              isMailConfigured={hasYandexMailAutoConfig()}
              isPushSubscribed={isPushSubscribed}
              onOpenRequest={(requestId) => {
                setActiveView('requests');
                setSelectedId(requestId);
              }}
              onOpenSiteRequests={(nextSiteId) => {
                setActiveView('requests');
                setSiteFilter(nextSiteId);
                setDashboardFilter('all');
                setStatusFilter('all');
              }}
              onOpenStageRequests={(nextStatus) => {
                setActiveView('requests');
                setStatusFilter(nextStatus);
                setDashboardFilter('all');
              }}
              onOpenBudgets={() => setActiveView('budgets')}
              onOpenApprovals={() => setActiveView('approvals')}
              onOpenCompany={() => setActiveView('company')}
              onExcelFile={(file) => void handleExcelFile(file)}
              onTriggerExcelUpload={() => excelInputRef.current?.click()}
              onOpenQuickDraft={() => setIsQuickDraftOpen(true)}
              onDownloadTemplate={() => {
                void import('./services/excelExporter').then(
                  ({ exportBlankTemplateExcel }) => {
                    const fileName = exportBlankTemplateExcel();
                    showToast(`Скачан ${fileName}`);
                  }
                );
              }}
              onLoadDemoData={() => void handleLoadDemoData()}
              onOpenNotificationTarget={(n) => void handleOpenNotificationTarget(n)}
            />
          ) : activeView === 'requests' ? (
            <>
              {organization && (
                <RoleActionBanner
                  role={membership?.role ?? null}
                  requests={visibleRequests}
                  currentUserId={authUser?.id ?? null}
                  pendingApprovalsCount={effectivePendingApprovalsCount}
                  pendingApprovalsAmount={effectivePendingApprovalsAmount}
                  hasYandexMailConfigured={hasYandexMailAutoConfig()}
                  onOpenApprovals={() => setActiveView('approvals')}
                  onSelectBuyerFilter={(f) => {
                    setActiveTab('active');
                    setBuyerFilter(f);
                  }}
                  onSelectDashboardFilter={(f) => {
                    setActiveTab('active');
                    setDashboardFilter(f);
                  }}
                  onTriggerExcelUpload={() => excelInputRef.current?.click()}
                  onOpenMailSettings={() => {
                    setSettingsTab('mail');
                    setIsSettingsOpen(true);
                  }}
                  onOpenHelp={() => setIsWelcomeOpen(true)}
                />
              )}

              <DashboardCards
                requests={visibleRequests}
                activeFilter={dashboardFilter}
                isInOrganization={Boolean(organization)}
                onSelectFilter={(filter) => {
                  setDashboardFilter((prev) => (prev === filter ? 'all' : filter));
                  if (filter !== 'all') setActiveTab('active');
                }}
              />

              {(!organization ||
                effectiveMembership?.role === 'admin' ||
                effectiveMembership?.role === 'initiator') && (
                <ExcelDropZone
                  isProcessing={isParsingExcel}
                  onFileSelected={(file) => void handleExcelFile(file)}
                  onTriggerClick={() => excelInputRef.current?.click()}
                  onDownloadTemplate={() => {
                    void import('./services/excelExporter').then(
                      ({ exportBlankTemplateExcel }) => {
                        const fileName = exportBlankTemplateExcel();
                        showToast(`Скачан ${fileName}`);
                      }
                    );
                  }}
                />
              )}

              <FilterBar
                activeTab={activeTab}
                onTabChange={setActiveTab}
                viewMode={requestsViewMode}
                onViewModeChange={setRequestsViewMode}
                activeCount={activeCount}
                archiveCount={archiveCount}
                allCount={visibleRequests.length}
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                statusFilter={statusFilter}
                onStatusFilterChange={setStatusFilter}
                sites={sites}
                siteFilter={siteFilter}
                onSiteFilterChange={(nextSite) => {
                  setSiteFilter(nextSite);
                  setWorkshopFilter('all');
                }}
                workshops={workshops}
                workshopFilter={workshopFilter}
                onWorkshopFilterChange={setWorkshopFilter}
                urgencyFilter={urgencyFilter}
                onUrgencyFilterChange={setUrgencyFilter}
                showBuyerFilter={Boolean(
                  organization &&
                    (effectiveMembership?.role === 'buyer' || effectiveMembership?.role === 'admin')
                )}
                buyerFilter={buyerFilter}
                onBuyerFilterChange={setBuyerFilter}
                isInOrganization={Boolean(organization)}
              />

              {isLoadingRequests && visibleRequests.length === 0 ? (
                <div className="ios-card flex items-center justify-center gap-3 rounded-2xl p-10 text-sm text-[#475569] dark:text-[#CBD5E1]">
                  <div className="h-4 w-4 animate-spin rounded-full border-2 border-[#0062CC] border-t-transparent dark:border-[#0A84FF]" />
                  <span>Загружаем заявки…</span>
                </div>
              ) : filteredMatches.length === 0 ? (
                <div className="ios-card flex flex-col items-center justify-center gap-3 rounded-2xl p-10 text-center">
                  <Database className="h-9 w-9 text-[#475569] dark:text-[#CBD5E1]" />
                  <div className="space-y-1">
                    <div className="text-[15px] font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                      {visibleRequests.length === 0
                        ? 'Пока нет ни одной заявки'
                        : 'По текущим фильтрам заявки не найдены'}
                    </div>
                    <p className="text-[13px] text-[#475569] dark:text-[#CBD5E1]">
                      {visibleRequests.length === 0
                        ? 'Перетащите Excel-файл заявки выше, создайте новую вручную или загрузите 4 демо-заявки для проверки.'
                        : 'Попробуйте сбросить поиск или фильтр статуса.'}
                    </p>
                  </div>
                  {visibleRequests.length === 0 ? (
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setIsQuickDraftOpen(true)}
                        className="ios-btn-blue inline-flex h-9 items-center justify-center gap-1.5 rounded-full px-4 text-xs transition active:scale-[0.98]"
                      >
                        Создать заявку вручную
                      </button>
                      {!organization && (
                        <button
                          type="button"
                          onClick={() => void handleLoadDemoData()}
                          className="ios-pill-btn inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-slate-900/[0.14] bg-white px-4 text-xs font-medium text-[#1C1C1E] transition hover:bg-slate-100 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
                        >
                          Загрузить демо-данные
                        </button>
                      )}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setStatusFilter('all');
                        setDashboardFilter('all');
                        setSiteFilter('all');
                        setWorkshopFilter('all');
                        setUrgencyFilter('all');
                        setBuyerFilter('all');
                      }}
                      className="ios-pill-btn inline-flex h-8 items-center justify-center gap-1.5 rounded-full border border-slate-900/[0.14] bg-white px-3.5 text-xs font-medium text-[#1C1C1E] transition hover:bg-slate-100 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
                    >
                      Сбросить фильтры
                    </button>
                  )}
                </div>
              ) : requestsViewMode === 'stages' ? (
                <RequestsKanbanBoard
                  items={filteredMatches}
                  selectedId={selectedId}
                  sitesMap={sitesMap}
                  workshopsMap={workshopsMap}
                  currentUserRole={membership?.role ?? null}
                  currentUserId={authUser?.id ?? null}
                  isInOrganization={Boolean(organization)}
                  hasActiveDirector={members.some((m) => m.isActive && m.role === 'director')}
                  onSelect={setSelectedId}
                  onOpenInvoiceFile={(reqId, invId, sp) =>
                    void handleOpenInvoiceFile(reqId, invId, sp)
                  }
                  onQuickTakeInWork={(req) => {
                    const ownerId = req.ownerId || authUser?.id;
                    if (ownerId && authUser?.id) {
                      void handleAssignBuyer(ownerId, req.id, authUser.id);
                    }
                  }}
                />
              ) : (
                <>
                  <RequestsTable
                    items={filteredMatches}
                    selectedId={selectedId}
                    sitesMap={sitesMap}
                    workshopsMap={workshopsMap}
                    currentUserRole={membership?.role ?? null}
                    currentUserId={authUser?.id ?? null}
                    isInOrganization={Boolean(organization)}
                    hasActiveDirector={members.some((m) => m.isActive && m.role === 'director')}
                    onSelect={setSelectedId}
                    onAttachInvoice={(req, file) => void handleAttachInvoiceFile(req, file)}
                    onOpenInvoiceFile={(reqId, invId, sp) =>
                      void handleOpenInvoiceFile(reqId, invId, sp)
                    }
                    onQuickTakeInWork={(req) => {
                      const ownerId = req.ownerId || authUser?.id;
                      if (ownerId && authUser?.id) {
                        void handleAssignBuyer(ownerId, req.id, authUser.id);
                      }
                    }}
                  />
                  <RequestsCardList
                    items={filteredMatches}
                    sitesMap={sitesMap}
                    workshopsMap={workshopsMap}
                    currentUserRole={membership?.role ?? null}
                    currentUserId={authUser?.id ?? null}
                    isInOrganization={Boolean(organization)}
                    hasActiveDirector={members.some((m) => m.isActive && m.role === 'director')}
                    onSelect={setSelectedId}
                    onOpenInvoiceFile={(reqId, invId, sp) =>
                      void handleOpenInvoiceFile(reqId, invId, sp)
                    }
                    onQuickTakeInWork={(req) => {
                      const ownerId = req.ownerId || authUser?.id;
                      if (ownerId && authUser?.id) {
                        void handleAssignBuyer(ownerId, req.id, authUser.id);
                      }
                    }}
                  />
                </>
              )}
            </>
          ) : activeView === 'approvals' ? (
            <ApprovalsView
              items={mergedApprovals}
              isLoading={isLoadingApprovals}
              isCloudAccount={Boolean(authUser) && storageService.mode === 'supabase'}
              currentUserId={authUser?.id ?? null}
              commentsRealtimeVersion={commentsRealtimeVersion}
              onRefresh={() => void refreshApprovalsAndNotifications()}
              onDecide={async (approvalId, decision, comment) => {
                if (approvalId.startsWith('direct:')) {
                  const parts = approvalId.split(':');
                  const ownerId = parts[1] || '';
                  const requestId = parts.slice(2).join(':');
                  const ok = await handleDirectDecideApproval(
                    ownerId,
                    requestId,
                    decision,
                    comment
                  );
                  if (ok) void refreshApprovalsAndNotifications();
                  return ok;
                }
                return handleDecideApproval(approvalId, decision, comment);
              }}
              onDownloadExcel={(req) => void handleExportExcel(req)}
              onOpenSharedFile={handleOpenSharedStorageFile}
              onOpenEmailTemplates={(req, preset) => openEmailModal(req, preset)}
              onCopyText={(text, label) => void handleCopyText(text, label)}
              onNotify={showToast}
              onEditItem={(req, item) => {
                setItemModalOverrideRequest(req);
                setEditingItem(item);
                setIsItemModalOpen(true);
              }}
              onDeleteItem={async (req, itemId) => {
                await handleDeleteRequestItem(req, itemId);
                void refreshApprovalsAndNotifications();
              }}
            />
          ) : activeView === 'budgets' && organization && canViewBudgets ? (
            <SiteBudgetsView
              organizationName={organization.name}
              sites={sites}
              requests={visibleRequests}
              budgets={siteBudgets}
              selectedMonth={budgetSelectedMonth}
              onChangeMonth={setBudgetSelectedMonth}
              canManage={canManageBudgets}
              isLoading={isLoadingBudgets}
              onSaveSiteBudget={handleSaveSiteBudget}
              onCopyFromPreviousMonth={handleCopyFromPreviousMonth}
            />
          ) : activeView === 'company' ? (
            <CompanyView
              isCloudAccount={Boolean(authUser) && storageService.mode === 'supabase'}
              isLoading={isLoadingOrg}
              isPlatformAdmin={effectiveIsPlatformAdmin}
              canCreateOrganization={canCreateOrganization}
              ownedOrganizationsCount={ownedOrganizationsCount}
              organizations={organizations}
              activeWorkspaceId={activeWorkspaceId}
              onSelectWorkspace={handleSelectWorkspace}
              organization={organization}
              membership={effectiveMembership}
              members={members}
              sites={sites}
              workshops={workshops}
              invites={invites}
              personalRequestsCount={personalRequestsCount}
              requestsCount={visibleRequests.length}
              itemsCount={visibleRequests.reduce((acc, r) => acc + r.items.length, 0)}
              currentUserId={authUser?.id ?? null}
              onlineUserIds={onlineUserIds}
              onRefresh={() => void refreshOrganization()}
              onCreateOrganization={handleCreateOrganization}
              onRenameOrganization={handleRenameOrganization}
              onDeleteOrganization={handleDeleteOrganization}
              onPreviewInvite={handlePreviewInviteCode}
              onJoinByInviteCode={handleJoinByInviteCode}
              onCreateInvite={handleCreateInvite}
              onDeleteInvite={handleDeleteInvite}
              onUpdateMember={handleUpdateMember}
              onUpdateMyProfile={handleUpdateMyProfile}
              onAddSite={handleAddSite}
              onRenameSite={handleRenameSite}
              onToggleSiteArchive={handleToggleSiteArchive}
              onAddWorkshop={handleAddWorkshop}
              onRenameWorkshop={handleRenameWorkshop}
              onDeleteWorkshop={handleDeleteWorkshop}
              suppliers={suppliers}
              onAddSupplier={async (params) => Boolean(await handleAddOrgSupplier(params))}
              onUpdateSupplier={handleUpdateOrgSupplier}
              onDeleteSupplier={handleDeleteOrgSupplier}
              onMigratePersonalRequests={handleMigratePersonalRequests}
              onCopyText={(text, label) => void handleCopyText(text, label)}
            />
          ) : (
            <CatalogView
              items={catalogItems}
              requestsCount={visibleRequests.length}
              sites={sites}
              workshops={workshops}
              defaultSiteId={membership?.siteId ?? null}
              isInOrganization={Boolean(organization)}
              onSyncFromRequests={() => handleSyncCatalogFromRequests(visibleRequests)}
              onImportFromExcel={handleImportCatalogFromExcelFiles}
              onAutoCategorize={handleAutoCategorizeCatalog}
              onMergeDuplicates={handleMergeCatalogDuplicates}
              onUpdateCatalogItem={handleUpdateCatalogItem}
              onDeleteCatalogItem={handleDeleteCatalogItem}
              onCreateRequestFromBasket={handleCreateRequestFromCatalog}
              onCopyText={(text, label) => void handleCopyText(text, label)}
            />
          )}
          </div>
        </main>

        <RequestDetailDrawer
          request={visibleSelectedRequest}
          isParsingInvoice={isParsingInvoice}
          showApprovalPrompt={
            visibleSelectedRequest !== null && invoicePromptRequestId === visibleSelectedRequest.id
          }
          invoiceParseWarning={
            visibleSelectedRequest && invoiceParseWarning?.requestId === visibleSelectedRequest.id
              ? invoiceParseWarning.text
              : null
          }
          onDismissApprovalPrompt={() => setInvoicePromptRequestId(null)}
          onClose={() => {
            setSelectedId(null);
            setInvoiceParseWarning(null);
          }}
          onUpdateRequest={handleUpdateRequest}
          onUpdateRequestMeta={handleUpdateRequestMeta}
          onChangeStatus={handleChangeStatus}
          onChangeReceivedQuantity={handleUpdateItemReceivedQuantity}
          onToggleItemReceived={handleToggleItemReceived}
          onToggleAllItemsReceived={handleToggleAllItemsReceived}
          onDeleteRequest={handleDeleteRequest}
          onDeleteItem={handleDeleteRequestItem}
          onAttachInvoiceFile={handleAttachInvoiceFile}
          onAddManualInvoice={handleAddManualInvoice}
          onUpdateInvoice={handleUpdateInvoice}
          onDeleteInvoice={handleDeleteInvoice}
          onOpenInvoiceFile={handleOpenInvoiceFile}
          onExportExcel={(req) => void handleExportExcel(req)}
          onOpenEmailTemplates={(req, preset) => openEmailModal(req, preset)}
          onOpenAddItem={() => {
            setEditingItem(null);
            setIsItemModalOpen(true);
          }}
          onOpenEditItem={(item) => {
            setEditingItem(item);
            setIsItemModalOpen(true);
          }}
          onCopyText={(text, label) => void handleCopyText(text, label)}
          isCloudAccount={Boolean(authUser) && storageService.mode === 'supabase'}
          latestApproval={latestSelectedApproval}
          onSendForApproval={handleSendForApproval}
          onDirectDecideApproval={handleDirectDecideApproval}
          commentsRealtimeVersion={commentsRealtimeVersion}
          emailLogVersion={emailLogVersion}
          onNotify={showToast}
          organization={organization}
          orgSites={sites}
          orgWorkshops={workshops}
          orgMembers={members}
          currentUserId={authUser?.id ?? null}
          currentUserRole={effectiveMembership?.role ?? null}
          isPlatformAdmin={effectiveIsPlatformAdmin}
          onAssignBuyer={handleAssignBuyer}
          allOrgRequests={visibleRequests}
          siteBudgetsByMonth={siteBudgetsByMonth}
          canViewBudgets={canViewBudgets}
          canManageBudgets={canManageBudgets}
          onLoadBudgetsForMonth={loadMonthBudgets}
          orgSuppliers={suppliers}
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

        <ExcelImportConfirmModal
          pendingImport={pendingExcelImport}
          sites={sites}
          workshops={workshops}
          members={members}
          currentUserId={authUser?.id ?? null}
          defaultSiteId={membership?.siteId ?? null}
          isInOrganization={Boolean(organization)}
          onConfirm={async (options) => {
            await confirmExcelImport({
              ...options,
              onOpenEmailAfter: (req) => openEmailModal(req),
            });
          }}
          onClose={cancelPendingExcelImport}
        />

        <QuickDraftModal
          isOpen={isQuickDraftOpen}
          onClose={() => setIsQuickDraftOpen(false)}
          sites={sites}
          workshops={workshops}
          defaultSiteId={membership?.siteId ?? null}
          canChooseSite={effectiveMembership?.role === 'admin'}
          isInOrganization={Boolean(organization)}
          onCreate={handleCreateQuickDraft}
        />

        <ItemEditModal
          isOpen={isItemModalOpen}
          initialItem={editingItem}
          onClose={() => {
            setIsItemModalOpen(false);
            setEditingItem(null);
            setItemModalOverrideRequest(null);
          }}
          onSave={async (item, saveToCatalog) => {
            await handleSaveItemFromModal(
              item,
              saveToCatalog,
              itemModalOverrideRequest ?? undefined
            );
            if (itemModalOverrideRequest) {
              void refreshApprovalsAndNotifications();
            }
            setItemModalOverrideRequest(null);
          }}
        />

        <EmailTemplatesModal
          request={emailModalState?.request ?? null}
          initialTemplateId={emailModalState?.templateId ?? null}
          isOpen={emailModalState !== null}
          onClose={() => setEmailModalState(null)}
          onCopyText={(text, label) => void handleCopyText(text, label)}
          onOpenAiSettings={() => {
            setEmailModalState(null);
            setSettingsTab('ai');
            setIsSettingsOpen(true);
          }}
          onOpenMailSettings={() => {
            setEmailModalState(null);
            setSettingsTab('mail');
            setIsSettingsOpen(true);
          }}
          onSaveWorkspacePrefs={handleCloudSettingsChange}
          aiKeyVersion={aiKeyVersion}
          orgMembers={members}
          orgSuppliers={suppliers}
          primarySupplierId={
            typeof organization?.settings?.primarySupplierId === 'string'
              ? organization.settings.primarySupplierId
              : null
          }
          orgSupplyEmail={
            typeof organization?.settings?.supplyEmail === 'string'
              ? organization.settings.supplyEmail
              : null
          }
          knownEmails={knownEmails}
          onRememberEmails={handleRememberEmails}
          currentUserId={authUser?.id ?? null}
          currentUserEmail={authUser?.email ?? null}
          currentUserRole={membership?.role ?? null}
          emailSignature={emailSignature}
          onSaveEmailSignature={handleSaveEmailSignature}
          onEmailSentSuccess={handleEmailSentWorkflow}
          onAddSupplier={organization ? handleAddOrgSupplier : undefined}
          onEmailLogged={() => {
            setEmailLogVersion((v) => v + 1);
            setCommentsRealtimeVersion((v) => v + 1);
          }}
          onExportExcel={(req) => void handleExportExcel(req)}
          onNotify={showToast}
        />

        <SettingsModal
          isOpen={isSettingsOpen}
          initialTab={settingsTab}
          onClose={() => {
            try {
              localStorage.removeItem('procurement_settings_resume_v1');
            } catch {
              // ignore storage errors
            }
            setIsSettingsOpen(false);
          }}
          storageMode={storageService.mode}
          requestsCount={visibleRequests.length}
          localBackupCount={localBackupCount}
          userEmail={authUser?.email ?? null}
          userLoginId={userLoginId}
          userFullName={
            (membership?.fullName?.trim() && membership.fullName.trim() !== userLoginId
              ? membership.fullName.trim()
              : typeof authUser?.user_metadata?.full_name === 'string'
                ? authUser.user_metadata.full_name.trim()
                : membership?.fullName?.trim()) ?? ''
          }
          userPosition={
            (membership?.position?.trim() ||
              (typeof authUser?.user_metadata?.position === 'string'
                ? authUser.user_metadata.position.trim()
                : '')) ?? ''
          }
          isInOrganization={Boolean(organization)}
          workspacePrefs={workspacePrefs}
          emailSignature={emailSignature}
          onSaveEmailSignature={handleSaveEmailSignature}
          onSignOut={async () => {
            clearAdminSessionMode();
            await handleSignOut();
          }}
          isRealAdmin={isRealAdmin}
          adminSessionMode={adminSessionMode}
          onChangeAdminSessionMode={handleSelectAdminSessionMode}
          onSaveMyProfile={authUser ? handleUpdateMyProfile : undefined}
          onSaveLoginId={async (nextLoginId) => {
            const ok = await handleSaveLoginId(nextLoginId);
            if (ok) {
              void refreshApprovalsAndNotifications();
            }
            return ok;
          }}
          onCopyText={(text, label) => void handleCopyText(text, label)}
          onCloudSettingsChange={handleCloudSettingsChange}
          onExportJson={() => handleExportJson(visibleRequests)}
          onImportJson={handleImportJson}
          onMigrateLocalToSupabase={handleMigrateLocalToSupabase}
          onLoadDemoData={handleLoadDemoData}
          onKeyChanged={bumpAiKeyVersion}
          onNotify={showToast}
          pushSupported={pushSupported}
          needsIosPwaInstall={needsIosPwaInstall}
          isPushSubscribed={isPushSubscribed}
          isPushBusy={isPushBusy}
          isTestingPush={isTestingPush}
          pushDiagnostics={pushDiagnostics}
          onTogglePush={handleTogglePush}
          onSendTestPush={handleSendTestPush}
          onRefreshPushDiagnostics={refreshPushDiagnostics}
          hasAppUpdate={hasAppUpdate}
          onHardRefreshApp={() => void hardRefreshApp()}
        />

        <ProfileModal
          isOpen={isProfileModalOpen}
          onClose={() => setIsProfileModalOpen(false)}
          userEmail={authUser?.email ?? null}
          userFullName={
            (membership?.fullName?.trim() && membership.fullName.trim() !== userLoginId
              ? membership.fullName.trim()
              : typeof authUser?.user_metadata?.full_name === 'string'
                ? authUser.user_metadata.full_name.trim()
                : membership?.fullName?.trim()) ?? ''
          }
          userPosition={
            (membership?.position?.trim() ||
              (typeof authUser?.user_metadata?.position === 'string'
                ? authUser.user_metadata.position.trim()
                : '')) ?? ''
          }
          userAvatarUrl={
            membership?.avatarUrl ||
            (typeof authUser?.user_metadata?.avatar_url === 'string'
              ? authUser.user_metadata.avatar_url
              : '')
          }
          userPhone={
            membership?.phone ||
            (typeof authUser?.user_metadata?.phone === 'string'
              ? authUser.user_metadata.phone
              : '')
          }
          userTelegram={
            membership?.telegram ||
            (typeof authUser?.user_metadata?.telegram === 'string'
              ? authUser.user_metadata.telegram
              : '')
          }
          userBirthday={
            membership?.birthday ||
            (typeof authUser?.user_metadata?.birthday === 'string'
              ? authUser.user_metadata.birthday
              : '')
          }
          userWorkSchedule={
            membership?.workSchedule ||
            (typeof authUser?.user_metadata?.work_schedule === 'string'
              ? authUser.user_metadata.work_schedule
              : '')
          }
          userBio={
            membership?.bio ||
            (typeof authUser?.user_metadata?.bio === 'string'
              ? authUser.user_metadata.bio
              : '')
          }
          emailSignature={emailSignature}
          orgRole={effectiveMembership?.role ?? null}
          siteName={
            membership?.siteId ? sitesMap[membership.siteId] ?? null : null
          }
          onSaveProfile={
            authUser
              ? async (p) =>
                  handleUpdateMyProfile(p.fullName, p.position, {
                    avatarUrl: p.avatarUrl,
                    phone: p.phone,
                    telegram: p.telegram,
                    birthday: p.birthday,
                    workSchedule: p.workSchedule,
                    bio: p.bio,
                  })
              : undefined
          }
          onSaveEmailSignature={handleSaveEmailSignature}
          onNotify={showToast}
        />

        <WelcomeModal
          isOpen={isWelcomeOpen}
          onClose={handleCloseWelcome}
          activeRequestsCount={activeCount}
          catalogCount={catalogItems.length}
          userEmail={authUser?.email ?? null}
          orgRole={membership?.role ?? null}
          orgPosition={membership?.position ?? null}
          organizationName={organization?.name ?? null}
          pendingApprovalsCount={effectivePendingApprovalsCount}
          hasYandexMailConfigured={hasYandexMailAutoConfig()}
          onOpenMailSettings={() => {
            setSettingsTab('mail');
            setIsSettingsOpen(true);
          }}
          onOpenApprovals={() => setActiveView('approvals')}
        />

        <InviteConfirmModal
          modal={pendingInviteModal}
          defaultFullName={pendingJoinProfile.fullName || membership?.fullName || ''}
          defaultPosition={pendingJoinProfile.position || membership?.position || ''}
          onConfirm={handleConfirmPendingInvite}
          onDismiss={handleDismissPendingInvite}
        />

        <AdminModePickerModal
          isOpen={Boolean(
            authUser &&
              organization &&
              isRealAdmin &&
              adminSessionHydratedKey === adminSessionStorageKey &&
              adminSessionMode === null
          )}
          positionLabel={getPublicAdminRoleLabel(membership?.position)}
          onSelectMode={handleSelectAdminSessionMode}
        />

        {hasAppUpdate && !isUpdateBannerDismissed && (
          <div className="fixed right-4 bottom-4 left-4 z-[88] mx-auto max-w-md sm:left-auto sm:mx-0">
            <div className="ios-card flex items-center justify-between gap-3 rounded-2xl border border-[#0062CC]/35 bg-white/95 px-4 py-3 shadow-2xl dark:border-[#0A84FF]/40 dark:bg-[#11192B]/95">
              <div className="flex min-w-0 items-center gap-2.5">
                <RefreshCw className="h-4 w-4 shrink-0 text-[#0062CC] dark:text-[#64D2FF]" />
                <span className="text-xs font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                  Доступна новая версия приложения
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void hardRefreshApp()}
                  className="ios-btn-blue rounded-full px-3 py-1.5 text-xs font-semibold whitespace-nowrap"
                >
                  Обновить сейчас
                </button>
                <button
                  type="button"
                  onClick={() => setIsUpdateBannerDismissed(true)}
                  aria-label="Скрыть уведомление об обновлении"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[#475569] hover:bg-slate-900/[0.06] dark:text-[#CBD5E1] dark:hover:bg-white/[0.12]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}

        {toast && (
          <div className="fixed bottom-4 left-1/2 z-[90] -translate-x-1/2 px-4">
            <div
              className={`ios-card flex items-center gap-3 rounded-2xl px-4 py-2.5 text-[13px] font-medium shadow-xl ${
                toast.tone === 'error'
                  ? 'border-[#FF3B30]/40 bg-red-950/95 text-red-100'
                  : toast.tone === 'info'
                    ? 'border-[#0062CC]/40 text-[#1C1C1E] dark:border-[#0A84FF]/40 dark:text-[#F5F5F7]'
                    : 'border-[#34C759]/40 text-[#1C1C1E] dark:border-[#30D158]/40 dark:text-[#F5F5F7]'
              }`}
            >
              <span>{toast.message}</span>
              {toast.action && (
                <button
                  type="button"
                  onClick={() => {
                    toast.action?.onClick();
                    setToast(null);
                  }}
                  className="ios-btn-blue rounded-full px-3 py-1 text-xs"
                >
                  {toast.action.label}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </WorkspacePrefsProvider>
  );
}

export default App;
