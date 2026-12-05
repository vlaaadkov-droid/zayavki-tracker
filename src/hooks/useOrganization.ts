import { useCallback, useEffect, useState } from 'react';
import {
  acceptOrgInvite,
  assignRequestBuyer,
  clearPendingInviteCode,
  consumePendingJoinProfile,
  createOrgInvite,
  createOrgSite,
  createOrganization,
  deleteOrgInvite,
  fetchMyOrganizationContext,
  getPendingInviteCode,
  migrateMyRequestsToOrg,
  updateOrgMember,
  updateOrgSite,
} from '../services/organizationService';
import { isSupabaseConfigured } from '../services/supabaseClient';
import type {
  OrgRole,
  OrganizationContextData,
} from '../types/procurement';

const EMPTY_CONTEXT: OrganizationContextData = {
  organization: null,
  membership: null,
  members: [],
  sites: [],
  invites: [],
};

interface UseOrganizationOptions {
  authUserId: string | null;
  onShowToast: (
    message: string,
    tone?: 'info' | 'success' | 'error'
  ) => void;
  onOrgRequestsChanged?: () => Promise<void>;
}

export function useOrganization({
  authUserId,
  onShowToast,
  onOrgRequestsChanged,
}: UseOrganizationOptions) {
  const [context, setContext] = useState<OrganizationContextData>(EMPTY_CONTEXT);
  const [isLoadingOrg, setIsLoadingOrg] = useState(false);

  const refreshOrganization = useCallback(async () => {
    if (!authUserId || !isSupabaseConfigured) {
      setContext(EMPTY_CONTEXT);
      return;
    }

    setIsLoadingOrg(true);
    try {
      const pendingInvite = getPendingInviteCode();
      if (pendingInvite) {
        const joinProfile = consumePendingJoinProfile();
        try {
          const accepted = await acceptOrgInvite(
            pendingInvite,
            joinProfile.fullName,
            joinProfile.position
          );
          clearPendingInviteCode();
          onShowToast(
            `Вы присоединились к компании «${accepted.orgName}»`,
            'success'
          );
          await onOrgRequestsChanged?.();
        } catch (err) {
          clearPendingInviteCode();
          onShowToast(
            err instanceof Error
              ? err.message
              : 'Не удалось применить приглашение в компанию',
            'error'
          );
        }
      }

      const next = await fetchMyOrganizationContext();
      setContext(next);
    } catch {
      // Игнорируем ошибку до накатки SQL-миграции организации
    } finally {
      setIsLoadingOrg(false);
    }
  }, [authUserId, onOrgRequestsChanged, onShowToast]);

  useEffect(() => {
    if (!authUserId || !isSupabaseConfigured) {
      setContext(EMPTY_CONTEXT);
      return;
    }
    void refreshOrganization();
  }, [authUserId, refreshOrganization]);

  const handleCreateOrganization = useCallback(
    async (name: string, fullName: string, position: string): Promise<boolean> => {
      try {
        const res = await createOrganization(name, fullName, position);
        await refreshOrganization();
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
    [onShowToast, refreshOrganization]
  );

  const handleJoinByInviteCode = useCallback(
    async (code: string, fullName: string, position: string): Promise<boolean> => {
      try {
        const res = await acceptOrgInvite(code, fullName, position);
        clearPendingInviteCode();
        await refreshOrganization();
        await onOrgRequestsChanged?.();
        onShowToast(`Добро пожаловать в компанию «${res.orgName}»!`, 'success');
        return true;
      } catch (err) {
        onShowToast(
          err instanceof Error ? err.message : 'Не удалось принять приглашение',
          'error'
        );
        return false;
      }
    },
    [onOrgRequestsChanged, onShowToast, refreshOrganization]
  );

  const handleCreateInvite = useCallback(
    async (params: {
      role: OrgRole;
      siteId?: string | null;
      label?: string;
      maxUses?: number;
      daysValid?: number;
    }): Promise<boolean> => {
      if (!context.organization) return false;
      try {
        await createOrgInvite({
          orgId: context.organization.id,
          ...params,
        });
        await refreshOrganization();
        onShowToast('Ссылка-приглашение создана', 'success');
        return true;
      } catch (err) {
        onShowToast(
          err instanceof Error ? err.message : 'Не удалось создать приглашение',
          'error'
        );
        return false;
      }
    },
    [context.organization, onShowToast, refreshOrganization]
  );

  const handleDeleteInvite = useCallback(
    async (inviteId: string) => {
      try {
        await deleteOrgInvite(inviteId);
        await refreshOrganization();
        onShowToast('Приглашение удалено', 'info');
      } catch (err) {
        onShowToast(
          err instanceof Error ? err.message : 'Не удалось удалить приглашение',
          'error'
        );
      }
    },
    [onShowToast, refreshOrganization]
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
        await refreshOrganization();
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
        await refreshOrganization();
        onShowToast(`Объект «${name.trim()}» добавлен`, 'success');
        return true;
      } catch (err) {
        onShowToast(
          err instanceof Error ? err.message : 'Не удалось добавить объект',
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
        await refreshOrganization();
        onShowToast(isArchived ? 'Объект перемещён в архив' : 'Объект восстановлен', 'info');
      } catch (err) {
        onShowToast(
          err instanceof Error ? err.message : 'Не удалось изменить статус объекта',
          'error'
        );
      }
    },
    [onShowToast, refreshOrganization]
  );

  const handleMigratePersonalRequests = useCallback(
    async (defaultSiteId?: string | null) => {
      if (!context.organization) return;
      try {
        const count = await migrateMyRequestsToOrg(context.organization.id, defaultSiteId);
        await onOrgRequestsChanged?.();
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
    [context.organization, onOrgRequestsChanged, onShowToast]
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
            ? `Ответственный снабженец: ${res.assignedBuyerName}`
            : 'Ответственный снабженец снят',
          'success'
        );
        return true;
      } catch (err) {
        onShowToast(
          err instanceof Error ? err.message : 'Не удалось назначить снабженца',
          'error'
        );
        return false;
      }
    },
    [onOrgRequestsChanged, onShowToast]
  );

  return {
    organization: context.organization,
    membership: context.membership,
    members: context.members,
    sites: context.sites,
    invites: context.invites,
    isOrgAdmin: context.membership?.role === 'admin',
    isLoadingOrg,
    refreshOrganization,
    handleCreateOrganization,
    handleJoinByInviteCode,
    handleCreateInvite,
    handleDeleteInvite,
    handleUpdateMember,
    handleAddSite,
    handleToggleSiteArchive,
    handleMigratePersonalRequests,
    handleAssignBuyer,
  };
}
