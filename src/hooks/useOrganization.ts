import { useCallback, useEffect, useRef, useState } from 'react';
import {
  acceptOrgInvite,
  assignRequestBuyer,
  captureInviteCodeFromLocation,
  clearPendingInviteCode,
  clearSavedWorkspaceId,
  consumePendingJoinProfile,
  createOrgInvite,
  createOrgSite,
  createOrgWorkshop,
  createOrganization,
  deleteOrgWorkshop,
  deleteOrganization,
  fetchMyOrganizationContext,
  getPendingInviteCode,
  getSavedWorkspaceId,
  migrateMyRequestsToOrg,
  previewOrgInvite,
  renameOrgWorkshop,
  renameOrganization,
  revokeOrgInvite,
  setSavedWorkspaceId,
  updateMyOrgProfile,
  updateOrgMember,
  updateOrgSite,
} from '../services/organizationService';
import { getActiveOrgContext, setActiveOrgContext } from '../services/storageService';
import { isSupabaseConfigured } from '../services/supabaseClient';
import type {
  InvitePreview,
  OrgRole,
  OrganizationContextData,
  OrganizationInvite,
} from '../types/procurement';
import type { PendingInviteModalState } from '../components/InviteConfirmModal';

const EMPTY_CONTEXT: OrganizationContextData = {
  isPlatformAdmin: false,
  canCreateOrganization: false,
  ownedOrganizationsCount: 0,
  organizations: [],
  organization: null,
  membership: null,
  members: [],
  sites: [],
  workshops: [],
  invites: [],
  personalRequestsCount: 0,
};

interface UseOrganizationOptions {
  authUserId: string | null;
  fallbackActorName?: string;
  onShowToast: (
    message: string,
    tone?: 'info' | 'success' | 'error'
  ) => void;
  onOrgRequestsChanged?: () => Promise<void>;
}

export function useOrganization({
  authUserId,
  fallbackActorName = '',
  onShowToast,
  onOrgRequestsChanged,
}: UseOrganizationOptions) {
  const [context, setContext] = useState<OrganizationContextData>(EMPTY_CONTEXT);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>('');
  const [isLoadingOrg, setIsLoadingOrg] = useState(false);
  const [pendingInviteModal, setPendingInviteModal] = useState<PendingInviteModalState | null>(
    null
  );
  const [pendingJoinProfile, setPendingJoinProfile] = useState<{
    fullName: string;
    position: string;
  }>({ fullName: '', position: '' });

  const activeWorkspaceRef = useRef(activeWorkspaceId);
  activeWorkspaceRef.current = activeWorkspaceId;

  const lastSyncedStorageOrgRef = useRef<string | null>(null);
  const initializedForUserRef = useRef<string | null>(null);
  const fallbackActorNameRef = useRef(fallbackActorName);
  fallbackActorNameRef.current = fallbackActorName;

  const syncStorageContext = useCallback(
    (
      next: OrganizationContextData,
      resolvedWorkspaceId: string
    ): { changedOrg: boolean } => {
      const explicitPersonal =
        resolvedWorkspaceId === 'personal' && next.organizations.length > 0;
      const effectiveOrgId = explicitPersonal ? null : (next.organization?.id ?? null);
      const changedOrg = lastSyncedStorageOrgRef.current !== effectiveOrgId;
      lastSyncedStorageOrgRef.current = effectiveOrgId;

      setActiveOrgContext({
        orgId: effectiveOrgId,
        excludeOrgRequests: explicitPersonal,
        defaultSiteId: explicitPersonal ? null : (next.membership?.siteId ?? null),
        actorName: next.membership?.fullName || fallbackActorNameRef.current || '',
      });
      return { changedOrg };
    },
    []
  );

  useEffect(() => {
    if (!authUserId || context.membership?.fullName) return;
    const current = getActiveOrgContext();
    if (current.actorName !== fallbackActorName) {
      setActiveOrgContext({
        ...current,
        actorName: fallbackActorName,
      });
    }
  }, [authUserId, context.membership?.fullName, fallbackActorName]);

  const refreshOrganization = useCallback(
    async (overrideWorkspaceId?: string) => {
      if (!authUserId || !isSupabaseConfigured) {
        setContext(EMPTY_CONTEXT);
        setActiveWorkspaceId('');
        lastSyncedStorageOrgRef.current = null;
        initializedForUserRef.current = null;
        setActiveOrgContext({
          orgId: null,
          excludeOrgRequests: false,
          defaultSiteId: null,
          actorName: '',
        });
        return;
      }

      setIsLoadingOrg(true);
      try {
        const isInitialForUser = initializedForUserRef.current !== authUserId;
        const savedForUser = getSavedWorkspaceId(authUserId);
        let targetWorkspace =
          overrideWorkspaceId !== undefined
            ? overrideWorkspaceId
            : isInitialForUser
              ? (savedForUser || '')
              : activeWorkspaceRef.current;

        const preferredOrgId =
          targetWorkspace && targetWorkspace !== 'personal' ? targetWorkspace : null;
        const next = await fetchMyOrganizationContext(preferredOrgId);

        const explicitPersonalRequested =
          overrideWorkspaceId === 'personal' ||
          (overrideWorkspaceId === undefined && savedForUser === 'personal');

        let resolvedWorkspace = targetWorkspace;
        if (explicitPersonalRequested && next.organizations.length > 0) {
          resolvedWorkspace = 'personal';
        } else if (next.organization) {
          resolvedWorkspace = next.organization.id;
          setSavedWorkspaceId(next.organization.id, authUserId);
        } else {
          resolvedWorkspace = 'personal';
        }

        initializedForUserRef.current = authUserId;
        setActiveWorkspaceId(resolvedWorkspace);
        setContext(next);
        const { changedOrg } = syncStorageContext(next, resolvedWorkspace);

        if (isInitialForUser || changedOrg || overrideWorkspaceId !== undefined) {
          await onOrgRequestsChanged?.();
        }
      } catch {
        // Если RPC недоступен (например, офлайн), всё равно разрешаем первичную загрузку кеша заявок
        if (initializedForUserRef.current !== authUserId) {
          initializedForUserRef.current = authUserId;
          await onOrgRequestsChanged?.();
        }
      } finally {
        setIsLoadingOrg(false);
      }
    },
    [authUserId, onOrgRequestsChanged, onShowToast, syncStorageContext]
  );

  useEffect(() => {
    if (!authUserId || !isSupabaseConfigured) {
      setContext(EMPTY_CONTEXT);
      setActiveWorkspaceId('');
      setPendingInviteModal(null);
      lastSyncedStorageOrgRef.current = null;
      initializedForUserRef.current = null;
      return;
    }
    void refreshOrganization();
  }, [authUserId, refreshOrganization]);

  const openPendingInviteModal = useCallback(async (code: string) => {
    setPendingInviteModal({ code, loading: true, preview: null });
    const profile = consumePendingJoinProfile();
    if (profile.fullName || profile.position) {
      setPendingJoinProfile(profile);
    }
    try {
      const preview = await previewOrgInvite(code);
      setPendingInviteModal({ code, loading: false, preview });
    } catch (err) {
      setPendingInviteModal({
        code,
        loading: false,
        preview: {
          valid: false,
          error: err instanceof Error ? err.message : 'Не удалось проверить ключ доступа',
        },
      });
    }
  }, []);

  useEffect(() => {
    if (!authUserId || !isSupabaseConfigured) return;
    const fromUrl = captureInviteCodeFromLocation();
    const pending = fromUrl || getPendingInviteCode();
    if (!pending) return;
    void openPendingInviteModal(pending);
  }, [authUserId, openPendingInviteModal]);

  const handleConfirmPendingInvite = useCallback(
    async (fullName: string, position: string) => {
      if (!pendingInviteModal) return;
      try {
        const res = await acceptOrgInvite(pendingInviteModal.code, fullName, position);
        clearPendingInviteCode();
        setPendingInviteModal(null);
        if (res.orgId) {
          setActiveWorkspaceId(res.orgId);
          setSavedWorkspaceId(res.orgId, authUserId);
        }
        await refreshOrganization(res.orgId || undefined);
        onShowToast(
          res.alreadyMember
            ? `Вы уже состоите в «${res.orgName}» — переключили рабочее пространство`
            : `Добро пожаловать в компанию «${res.orgName}»!`,
          'success'
        );
      } catch (err) {
        onShowToast(
          err instanceof Error ? err.message : 'Не удалось применить ключ доступа',
          'error'
        );
      }
    },
    [authUserId, onShowToast, pendingInviteModal, refreshOrganization]
  );

  const handleDismissPendingInvite = useCallback(() => {
    clearPendingInviteCode();
    setPendingInviteModal(null);
  }, []);

  const handleSelectWorkspace = useCallback(
    async (workspaceId: string) => {
      const clean = workspaceId || 'personal';
      setActiveWorkspaceId(clean);
      setSavedWorkspaceId(clean, authUserId);
      await refreshOrganization(clean);
    },
    [authUserId, refreshOrganization]
  );

  const handleCreateOrganization = useCallback(
    async (name: string, fullName: string, position: string): Promise<boolean> => {
      try {
        const res = await createOrganization(name, fullName, position);
        if (res.orgId) {
          setActiveWorkspaceId(res.orgId);
          setSavedWorkspaceId(res.orgId, authUserId);
        }
        await refreshOrganization(res.orgId || undefined);
        onShowToast(`Компания «${res.name}» создана`, 'success');
        return true;
      } catch (err) {
        onShowToast(
          err instanceof Error ? err.message : 'Не удалось создать компанию',
          'error'
        );
        return false;
      }
    },
    [authUserId, onShowToast, refreshOrganization]
  );

  const handleJoinByInviteCode = useCallback(
    async (code: string, fullName: string, position: string): Promise<boolean> => {
      try {
        const res = await acceptOrgInvite(code, fullName, position);
        clearPendingInviteCode();
        if (res.orgId) {
          setActiveWorkspaceId(res.orgId);
          setSavedWorkspaceId(res.orgId, authUserId);
        }
        await refreshOrganization(res.orgId || undefined);
        onShowToast(
          res.alreadyMember
            ? `Вы уже состоите в «${res.orgName}» — переключили рабочее пространство`
            : `Добро пожаловать в компанию «${res.orgName}»!`,
          'success'
        );
        return true;
      } catch (err) {
        onShowToast(
          err instanceof Error ? err.message : 'Не удалось применить ключ доступа',
          'error'
        );
        return false;
      }
    },
    [authUserId, onShowToast, refreshOrganization]
  );

  const handlePreviewInviteCode = useCallback(
    async (code: string): Promise<InvitePreview> => previewOrgInvite(code),
    []
  );

  const handleCreateInvite = useCallback(
    async (params: {
      role: OrgRole;
      siteId?: string | null;
      label?: string;
      maxUses?: number;
      daysValid?: number;
    }): Promise<OrganizationInvite | null> => {
      if (!context.organization) return null;
      try {
        const created = await createOrgInvite({
          orgId: context.organization.id,
          ...params,
        });
        await refreshOrganization(context.organization.id);
        onShowToast(`Ключ доступа ${created.code} выпущен`, 'success');
        return created;
      } catch (err) {
        onShowToast(
          err instanceof Error ? err.message : 'Не удалось выпустить ключ доступа',
          'error'
        );
        return null;
      }
    },
    [context.organization, onShowToast, refreshOrganization]
  );

  const handleDeleteInvite = useCallback(
    async (inviteId: string) => {
      try {
        await revokeOrgInvite(inviteId);
        await refreshOrganization(context.organization?.id);
        onShowToast('Ключ доступа отозван', 'info');
      } catch (err) {
        onShowToast(
          err instanceof Error ? err.message : 'Не удалось отозвать ключ доступа',
          'error'
        );
      }
    },
    [context.organization?.id, onShowToast, refreshOrganization]
  );

  const handleUpdateMember = useCallback(
    async (params: {
      userId: string;
      role: OrgRole;
      siteId?: string | null;
      fullName?: string;
      position?: string;
      isActive: boolean;
    }): Promise<boolean> => {
      if (!context.organization) return false;
      try {
        await updateOrgMember({
          orgId: context.organization.id,
          ...params,
        });
        await refreshOrganization(context.organization.id);
        onShowToast('Права сотрудника обновлены', 'success');
        return true;
      } catch (err) {
        onShowToast(
          err instanceof Error ? err.message : 'Не удалось обновить сотрудника',
          'error'
        );
        return false;
      }
    },
    [context.organization, onShowToast, refreshOrganization]
  );

  const handleUpdateMyProfile = useCallback(
    async (
      fullName: string,
      position: string,
      extra?: {
        avatarUrl?: string;
        phone?: string;
        telegram?: string;
        birthday?: string;
        workSchedule?: string;
        bio?: string;
      }
    ): Promise<boolean> => {
      try {
        const res = await updateMyOrgProfile({
          fullName,
          position,
          ...extra,
          orgId: context.organization?.id ?? null,
          currentUserId: authUserId,
          currentRole: context.membership?.role ?? null,
          currentSiteId: context.membership?.siteId ?? null,
          currentIsActive: context.membership?.isActive ?? true,
        });
        if (res.syncedToCompany) {
          await refreshOrganization(activeWorkspaceRef.current || undefined);
          await onOrgRequestsChanged?.();
          onShowToast(`Профиль сохранён: ${res.fullName}`, 'success');
        } else {
          onShowToast(
            'ФИО сохранено в вашем аккаунте. Чтобы его увидели коллеги по компании, нужно применить SQL-обновление в Supabase',
            'info'
          );
        }
        return true;
      } catch (err) {
        onShowToast(
          err instanceof Error ? err.message : 'Не удалось сохранить ФИО и должность',
          'error'
        );
        return false;
      }
    },
    [
      authUserId,
      context.membership?.isActive,
      context.membership?.role,
      context.membership?.siteId,
      context.organization?.id,
      onOrgRequestsChanged,
      onShowToast,
      refreshOrganization,
    ]
  );

  const handleAddSite = useCallback(
    async (name: string, code: string): Promise<boolean> => {
      if (!context.organization) return false;
      try {
        await createOrgSite({
          orgId: context.organization.id,
          name,
          code,
          sortOrder: context.sites.length + 1,
        });
        await refreshOrganization(context.organization.id);
        onShowToast(`Площадка «${name.trim()}» добавлена`, 'success');
        return true;
      } catch (err) {
        onShowToast(
          err instanceof Error ? err.message : 'Не удалось добавить площадку',
          'error'
        );
        return false;
      }
    },
    [context.organization, context.sites.length, onShowToast, refreshOrganization]
  );

  const handleToggleSiteArchive = useCallback(
    async (siteId: string, isArchived: boolean) => {
      try {
        await updateOrgSite({ siteId, isArchived });
        await refreshOrganization(context.organization?.id);
        onShowToast(isArchived ? 'Площадка перемещена в архив' : 'Площадка восстановлена', 'info');
      } catch (err) {
        onShowToast(
          err instanceof Error ? err.message : 'Не удалось изменить статус площадки',
          'error'
        );
      }
    },
    [context.organization?.id, onShowToast, refreshOrganization]
  );

  const handleRenameSite = useCallback(
    async (siteId: string, nextName: string): Promise<boolean> => {
      const cleanName = nextName.trim();
      if (!cleanName) return false;
      try {
        await updateOrgSite({ siteId, name: cleanName });
        await refreshOrganization(context.organization?.id);
        onShowToast(`Площадка переименована в «${cleanName}»`, 'success');
        return true;
      } catch (err) {
        onShowToast(
          err instanceof Error ? err.message : 'Не удалось переименовать площадку',
          'error'
        );
        return false;
      }
    },
    [context.organization?.id, onShowToast, refreshOrganization]
  );

  const handleMigratePersonalRequests = useCallback(
    async (defaultSiteId?: string | null) => {
      if (!context.organization) return;
      try {
        const count = await migrateMyRequestsToOrg(context.organization.id, defaultSiteId);
        await onOrgRequestsChanged?.();
        await refreshOrganization(context.organization.id);
        onShowToast(
          count > 0
            ? `Перенесено личных заявок в компанию: ${count}`
            : 'Личных заявок для переноса нет',
          count > 0 ? 'success' : 'info'
        );
      } catch (err) {
        onShowToast(
          err instanceof Error ? err.message : 'Не удалось перенести заявки',
          'error'
        );
      }
    },
    [context.organization, onOrgRequestsChanged, onShowToast, refreshOrganization]
  );

  const handleAssignBuyer = useCallback(
    async (
      requestOwnerId: string,
      requestId: string,
      buyerId: string | null
    ): Promise<boolean> => {
      try {
        const res = await assignRequestBuyer({ requestOwnerId, requestId, buyerId });
        await onOrgRequestsChanged?.();
        onShowToast(
          res.assignedBuyerId
            ? `Ответственный поставщик: ${res.assignedBuyerName}`
            : 'Ответственный поставщик снят',
          'success'
        );
        return true;
      } catch (err) {
        onShowToast(
          err instanceof Error ? err.message : 'Не удалось назначить поставщика',
          'error'
        );
        return false;
      }
    },
    [onOrgRequestsChanged, onShowToast]
  );

  const handleDeleteOrganization = useCallback(
    async (orgId: string, confirmName: string): Promise<boolean> => {
      try {
        const res = await deleteOrganization(orgId, confirmName);
        const nextOrg = context.organizations.find((o) => o.id !== orgId);
        const nextWorkspace = nextOrg ? nextOrg.id : 'personal';
        if (nextOrg) {
          setSavedWorkspaceId(nextOrg.id, authUserId);
        } else {
          clearSavedWorkspaceId(authUserId);
        }
        setActiveWorkspaceId(nextWorkspace);
        await refreshOrganization(nextWorkspace);
        await onOrgRequestsChanged?.();
        onShowToast(`Компания «${res.name}» удалена`, 'info');
        return true;
      } catch (err) {
        onShowToast(
          err instanceof Error ? err.message : 'Не удалось удалить компанию',
          'error'
        );
        return false;
      }
    },
    [authUserId, context.organizations, onOrgRequestsChanged, onShowToast, refreshOrganization]
  );

  const handleRenameOrganization = useCallback(
    async (orgId: string, name: string, settings?: Record<string, unknown>): Promise<boolean> => {
      try {
        const updated = await renameOrganization({ orgId, name, settings });
        await refreshOrganization(orgId);
        onShowToast(`Настройки компании «${updated.name}» сохранены`, 'success');
        return true;
      } catch (err) {
        onShowToast(
          err instanceof Error ? err.message : 'Не удалось обновить компанию',
          'error'
        );
        return false;
      }
    },
    [onShowToast, refreshOrganization]
  );

  const handleAddWorkshop = useCallback(
    async (siteId: string, name: string): Promise<boolean> => {
      if (!context.organization) return false;
      try {
        await createOrgWorkshop({ orgId: context.organization.id, siteId, name });
        await refreshOrganization(context.organization.id);
        onShowToast(`Цех «${name.trim()}» добавлен`, 'success');
        return true;
      } catch (err) {
        onShowToast(
          err instanceof Error ? err.message : 'Не удалось добавить цех',
          'error'
        );
        return false;
      }
    },
    [context.organization, onShowToast, refreshOrganization]
  );

  const handleRenameWorkshop = useCallback(
    async (workshopId: string, name: string): Promise<boolean> => {
      if (!context.organization) return false;
      try {
        await renameOrgWorkshop(workshopId, name);
        await refreshOrganization(context.organization.id);
        onShowToast('Название цеха обновлено', 'success');
        return true;
      } catch (err) {
        onShowToast(
          err instanceof Error ? err.message : 'Не удалось переименовать цех',
          'error'
        );
        return false;
      }
    },
    [context.organization, onShowToast, refreshOrganization]
  );

  const handleDeleteWorkshop = useCallback(
    async (workshopId: string): Promise<boolean> => {
      if (!context.organization) return false;
      try {
        await deleteOrgWorkshop(workshopId);
        await refreshOrganization(context.organization.id);
        onShowToast('Цех удалён', 'info');
        return true;
      } catch (err) {
        onShowToast(
          err instanceof Error ? err.message : 'Не удалось удалить цех',
          'error'
        );
        return false;
      }
    },
    [context.organization, onShowToast, refreshOrganization]
  );

  const isPersonalMode =
    activeWorkspaceId === 'personal' && context.organizations.length > 0;
  const activeOrganization = isPersonalMode ? null : context.organization;
  const activeMembership = isPersonalMode ? null : context.membership;
  const activeMembers = isPersonalMode ? [] : context.members;
  const activeSites = isPersonalMode ? [] : context.sites;
  const activeWorkshops = isPersonalMode ? [] : (context.workshops ?? []);
  const activeInvites = isPersonalMode ? [] : context.invites;

  return {
    isPlatformAdmin: context.isPlatformAdmin,
    canCreateOrganization: Boolean(context.canCreateOrganization ?? context.isPlatformAdmin),
    ownedOrganizationsCount: context.ownedOrganizationsCount ?? 0,
    organizations: context.organizations,
    activeWorkspaceId: activeWorkspaceId || (context.organization?.id ?? 'personal'),
    isPersonalMode,
    organization: activeOrganization,
    membership: activeMembership,
    members: activeMembers,
    sites: activeSites,
    workshops: activeWorkshops,
    invites: activeInvites,
    personalRequestsCount: context.personalRequestsCount,
    isOrgAdmin: activeMembership?.role === 'admin',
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
  };
}
