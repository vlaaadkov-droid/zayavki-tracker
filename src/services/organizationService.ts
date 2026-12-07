import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  InvitePreview,
  OrgRole,
  OrganizationContextData,
  OrganizationInvite,
  OrganizationSite,
  OrganizationWorkshop,
} from '../types/procurement';
import { triggerPushForNotification } from './pushService';
import { supabaseClient } from './supabaseClient';

export const PENDING_INVITE_STORAGE_KEY = 'procurement_pending_org_invite_v1';
export const PENDING_JOIN_PROFILE_STORAGE_KEY = 'procurement_pending_join_profile_v1';
export const ACTIVE_WORKSPACE_STORAGE_KEY = 'procurement_active_workspace_v1';

const EMPTY_ORG_CONTEXT: OrganizationContextData = {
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

function getStorage(): Storage | null {
  try {
    return typeof globalThis !== 'undefined' && 'localStorage' in globalThis
      ? (globalThis.localStorage ?? null)
      : null;
  } catch {
    return null;
  }
}

function buildWorkspaceStorageKey(userId?: string | null): string {
  const cleanUser = userId?.trim();
  return cleanUser
    ? `${ACTIVE_WORKSPACE_STORAGE_KEY}_${cleanUser}`
    : ACTIVE_WORKSPACE_STORAGE_KEY;
}

export function getSavedWorkspaceId(userId?: string | null): string | null {
  try {
    const raw = getStorage()?.getItem(buildWorkspaceStorageKey(userId));
    return raw ? raw.trim() : null;
  } catch {
    return null;
  }
}

export function setSavedWorkspaceId(
  workspaceId: string,
  userId?: string | null
): void {
  const clean = workspaceId.trim();
  if (!clean) return;
  try {
    getStorage()?.setItem(buildWorkspaceStorageKey(userId), clean);
  } catch {
    // ignore
  }
}

export function clearSavedWorkspaceId(userId?: string | null): void {
  try {
    const storage = getStorage();
    if (userId?.trim()) {
      storage?.removeItem(buildWorkspaceStorageKey(userId));
    }
    storage?.removeItem(ACTIVE_WORKSPACE_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function getPendingInviteCode(): string | null {
  try {
    const raw = getStorage()?.getItem(PENDING_INVITE_STORAGE_KEY);
    return raw ? raw.trim().toUpperCase() : null;
  } catch {
    return null;
  }
}

export function setPendingInviteCode(code: string): void {
  const clean = code.trim().toUpperCase();
  if (!clean) return;
  try {
    getStorage()?.setItem(PENDING_INVITE_STORAGE_KEY, clean);
  } catch {
    // ignore
  }
}

export function clearPendingInviteCode(): void {
  try {
    getStorage()?.removeItem(PENDING_INVITE_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function savePendingJoinProfile(fullName: string, position: string): void {
  try {
    getStorage()?.setItem(
      PENDING_JOIN_PROFILE_STORAGE_KEY,
      JSON.stringify({
        fullName: fullName.trim(),
        position: position.trim(),
      })
    );
  } catch {
    // ignore
  }
}

export function consumePendingJoinProfile(): { fullName: string; position: string } {
  try {
    const raw = getStorage()?.getItem(PENDING_JOIN_PROFILE_STORAGE_KEY);
    getStorage()?.removeItem(PENDING_JOIN_PROFILE_STORAGE_KEY);
    if (!raw) return { fullName: '', position: '' };
    const parsed = JSON.parse(raw) as { fullName?: string; position?: string };
    return {
      fullName: typeof parsed.fullName === 'string' ? parsed.fullName.trim() : '',
      position: typeof parsed.position === 'string' ? parsed.position.trim() : '',
    };
  } catch {
    return { fullName: '', position: '' };
  }
}

export function buildInviteUrl(code: string): string {
  const clean = code.trim().toUpperCase();
  if (typeof window === 'undefined' || !window.location) {
    return `?invite=${encodeURIComponent(clean)}`;
  }
  return `${window.location.origin}${window.location.pathname}?invite=${encodeURIComponent(clean)}`;
}

export async function fetchMyOrganizationContext(
  preferredOrgId?: string | null,
  client: SupabaseClient | null = supabaseClient
): Promise<OrganizationContextData> {
  if (!client) return EMPTY_ORG_CONTEXT;
  const { data, error } = await client.rpc('get_my_organization_context', {
    p_org_id: preferredOrgId || null,
  });
  if (error || !data) {
    return EMPTY_ORG_CONTEXT;
  }
  const payload = data as Partial<OrganizationContextData>;
  const isPlatformAdmin = Boolean(payload.isPlatformAdmin);
  const ownedOrganizationsCount =
    typeof payload.ownedOrganizationsCount === 'number'
      ? payload.ownedOrganizationsCount
      : 0;
  const canCreateOrganization =
    typeof payload.canCreateOrganization === 'boolean'
      ? payload.canCreateOrganization
      : isPlatformAdmin;

  return {
    isPlatformAdmin,
    canCreateOrganization,
    ownedOrganizationsCount,
    organizations: Array.isArray(payload.organizations) ? payload.organizations : [],
    organization: payload.organization ?? null,
    membership: payload.membership ?? null,
    members: Array.isArray(payload.members) ? payload.members : [],
    sites: Array.isArray(payload.sites) ? payload.sites : [],
    workshops: Array.isArray(payload.workshops) ? payload.workshops : [],
    invites: Array.isArray(payload.invites) ? payload.invites : [],
    personalRequestsCount:
      typeof payload.personalRequestsCount === 'number'
        ? payload.personalRequestsCount
        : 0,
  };
}

export async function cleanupOrgStorageFiles(
  orgId: string,
  client: SupabaseClient | null = supabaseClient
): Promise<void> {
  if (!client || !orgId) return;
  try {
    const { data, error } = await client
      .from('requests')
      .select('excel_storage_path, invoice_storage_path, invoices')
      .eq('org_id', orgId);
    if (error || !data) return;

    const paths = new Set<string>();
    for (const row of data as Array<{
      excel_storage_path?: string | null;
      invoice_storage_path?: string | null;
      invoices?: Array<{ storagePath?: string }> | null;
    }>) {
      if (row.excel_storage_path) paths.add(row.excel_storage_path);
      if (row.invoice_storage_path) paths.add(row.invoice_storage_path);
      if (Array.isArray(row.invoices)) {
        for (const inv of row.invoices) {
          if (inv?.storagePath) paths.add(inv.storagePath);
        }
      }
    }

    const list = Array.from(paths).filter(Boolean);
    for (let i = 0; i < list.length; i += 100) {
      await client.storage.from('invoices').remove(list.slice(i, i + 100)).catch(() => {});
    }
  } catch {
    // Ошибка чистки Storage не должна блокировать удаление компании из БД
  }
}

export async function renameOrganization(
  params: {
    orgId: string;
    name: string;
    settings?: Record<string, unknown>;
  },
  client: SupabaseClient | null = supabaseClient
): Promise<{ id: string; name: string; settings?: Record<string, unknown> }> {
  if (!client) {
    throw new Error('Требуется вход в облачный аккаунт');
  }
  const { data, error } = await client.rpc('rename_organization', {
    p_org_id: params.orgId,
    p_name: params.name.trim(),
    p_settings: params.settings ?? null,
  });
  if (error) {
    throw new Error(error.message || 'Не удалось обновить компанию');
  }
  const payload = (data ?? {}) as {
    id?: string;
    name?: string;
    settings?: Record<string, unknown>;
  };
  return {
    id: payload.id ?? params.orgId,
    name: payload.name ?? params.name.trim(),
    settings: payload.settings,
  };
}

export async function createOrgWorkshop(
  params: { orgId: string; siteId: string; name: string },
  client: SupabaseClient | null = supabaseClient
): Promise<OrganizationWorkshop> {
  if (!client) {
    throw new Error('Требуется вход в облачный аккаунт');
  }
  const { data, error } = await client.rpc('create_org_workshop', {
    p_org_id: params.orgId,
    p_site_id: params.siteId,
    p_name: params.name.trim(),
  });
  if (error) {
    throw new Error(error.message || 'Не удалось добавить цех');
  }
  return data as OrganizationWorkshop;
}

export async function renameOrgWorkshop(
  workshopId: string,
  name: string,
  client: SupabaseClient | null = supabaseClient
): Promise<void> {
  if (!client) {
    throw new Error('Требуется вход в облачный аккаунт');
  }
  const { error } = await client.rpc('rename_org_workshop', {
    p_workshop_id: workshopId,
    p_name: name.trim(),
  });
  if (error) {
    throw new Error(error.message || 'Не удалось переименовать цех');
  }
}

export async function deleteOrgWorkshop(
  workshopId: string,
  client: SupabaseClient | null = supabaseClient
): Promise<void> {
  if (!client) {
    throw new Error('Требуется вход в облачный аккаунт');
  }
  const { error } = await client.rpc('delete_org_workshop', {
    p_workshop_id: workshopId,
  });
  if (error) {
    throw new Error(error.message || 'Не удалось удалить цех');
  }
}

export async function deleteOrganization(
  orgId: string,
  confirmName: string,
  client: SupabaseClient | null = supabaseClient
): Promise<{ deletedOrgId: string; name: string }> {
  if (!client) {
    throw new Error('Требуется вход в облачный аккаунт');
  }
  await cleanupOrgStorageFiles(orgId, client);
  const { data, error } = await client.rpc('delete_organization', {
    p_org_id: orgId,
    p_confirm_name: confirmName.trim(),
  });
  if (error) {
    throw new Error(error.message || 'Не удалось удалить компанию');
  }
  const payload = (data ?? {}) as { deletedOrgId?: string; name?: string };
  return {
    deletedOrgId: payload.deletedOrgId ?? orgId,
    name: payload.name ?? confirmName.trim(),
  };
}

export async function createOrganization(
  name: string,
  fullName = '',
  position = 'Администратор',
  client: SupabaseClient | null = supabaseClient
): Promise<{ orgId: string; name: string }> {
  if (!client) {
    throw new Error('Требуется вход в облачный аккаунт');
  }
  const { data, error } = await client.rpc('create_organization', {
    p_name: name.trim(),
    p_full_name: fullName.trim(),
    p_position: position.trim() || 'Администратор',
  });
  if (error) {
    throw new Error(error.message || 'Не удалось создать компанию');
  }
  const payload = (data ?? {}) as { orgId?: string; name?: string };
  return {
    orgId: payload.orgId ?? '',
    name: payload.name ?? name.trim(),
  };
}

export async function previewOrgInvite(
  code: string,
  client: SupabaseClient | null = supabaseClient
): Promise<InvitePreview> {
  const clean = code.trim().toUpperCase();
  if (!clean || !client) {
    return { valid: false, error: 'Код приглашения не найден' };
  }
  const { data, error } = await client.rpc('preview_org_invite', { p_code: clean });
  if (error) {
    return { valid: false, error: error.message || 'Не удалось проверить приглашение' };
  }
  return (data ?? { valid: false, error: 'Приглашение не найдено' }) as InvitePreview;
}

export async function acceptOrgInvite(
  code: string,
  fullName = '',
  position = '',
  client: SupabaseClient | null = supabaseClient
): Promise<{ orgId: string; orgName: string; role: OrgRole }> {
  if (!client) {
    throw new Error('Требуется вход в облачный аккаунт');
  }
  const { data, error } = await client.rpc('accept_org_invite', {
    p_code: code.trim().toUpperCase(),
    p_full_name: fullName.trim(),
    p_position: position.trim(),
  });
  if (error) {
    throw new Error(error.message || 'Не удалось принять приглашение');
  }
  const payload = (data ?? {}) as { orgId?: string; orgName?: string; role?: OrgRole };
  return {
    orgId: payload.orgId ?? '',
    orgName: payload.orgName ?? 'Компания',
    role: payload.role ?? 'initiator',
  };
}

export async function createOrgInvite(
  params: {
    orgId: string;
    role: OrgRole;
    siteId?: string | null;
    label?: string;
    maxUses?: number;
    daysValid?: number;
  },
  client: SupabaseClient | null = supabaseClient
): Promise<OrganizationInvite> {
  if (!client) {
    throw new Error('Требуется вход в облачный аккаунт');
  }
  const { data, error } = await client.rpc('create_org_invite', {
    p_org_id: params.orgId,
    p_role: params.role,
    p_site_id: params.siteId || null,
    p_label: (params.label ?? '').trim(),
    p_max_uses: params.maxUses ?? 5,
    p_days_valid: params.daysValid ?? 14,
  });
  if (error) {
    throw new Error(error.message || 'Не удалось создать приглашение');
  }
  return data as OrganizationInvite;
}

export async function deleteOrgInvite(
  inviteId: string,
  client: SupabaseClient | null = supabaseClient
): Promise<void> {
  if (!client) return;
  const { error } = await client.from('organization_invites').delete().eq('id', inviteId);
  if (error) {
    throw new Error(error.message || 'Не удалось удалить приглашение');
  }
}

export async function updateOrgMember(
  params: {
    orgId: string;
    userId: string;
    role: OrgRole;
    siteId?: string | null;
    fullName?: string;
    position?: string;
    isActive: boolean;
  },
  client: SupabaseClient | null = supabaseClient
): Promise<void> {
  if (!client) {
    throw new Error('Требуется вход в облачный аккаунт');
  }
  const { error } = await client.rpc('update_org_member', {
    p_org_id: params.orgId,
    p_user_id: params.userId,
    p_role: params.role,
    p_site_id: params.siteId || null,
    p_full_name: params.fullName !== undefined ? params.fullName.trim() : null,
    p_position: params.position !== undefined ? params.position.trim() : null,
    p_is_active: params.isActive,
  });
  if (error) {
    throw new Error(error.message || 'Не удалось обновить данные сотрудника');
  }
}

export interface UpdateMyProfileResult {
  fullName: string;
  position: string;
  syncedToCompany: boolean;
}

export async function updateMyOrgProfile(
  params: {
    fullName: string;
    position?: string;
    orgId?: string | null;
    currentUserId?: string | null;
    currentRole?: OrgRole | null;
    currentSiteId?: string | null;
    currentIsActive?: boolean;
  },
  client: SupabaseClient | null = supabaseClient
): Promise<UpdateMyProfileResult> {
  const cleanFullName = params.fullName.trim();
  const cleanPosition = (params.position ?? '').trim();

  if (cleanFullName.length < 2) {
    throw new Error('Укажите имя и фамилию (минимум 2 символа)');
  }

  if (!client) {
    return {
      fullName: cleanFullName,
      position: cleanPosition,
      syncedToCompany: false,
    };
  }

  const { error: metaError } = await client.auth.updateUser({
    data: {
      full_name: cleanFullName,
      position: cleanPosition,
    },
  });
  if (metaError) {
    throw new Error(
      metaError.message || 'Не удалось сохранить ФИО и должность в аккаунте'
    );
  }

  const { error } = await client.rpc('update_my_org_profile', {
    p_full_name: cleanFullName,
    p_position: cleanPosition,
  });

  if (!error) {
    return {
      fullName: cleanFullName,
      position: cleanPosition,
      syncedToCompany: true,
    };
  }

  const msg = (error.message ?? '').toLowerCase();
  const isMissingRpc =
    error.code === 'PGRST202' ||
    error.code === '42883' ||
    msg.includes('could not find the function') ||
    msg.includes('does not exist');

  if (isMissingRpc) {
    if (
      params.currentRole === 'admin' &&
      params.orgId &&
      params.currentUserId
    ) {
      await updateOrgMember(
        {
          orgId: params.orgId,
          userId: params.currentUserId,
          role: 'admin',
          siteId: params.currentSiteId ?? null,
          fullName: cleanFullName,
          position: cleanPosition,
          isActive: params.currentIsActive ?? true,
        },
        client
      );
      return {
        fullName: cleanFullName,
        position: cleanPosition,
        syncedToCompany: true,
      };
    }

    return {
      fullName: cleanFullName,
      position: cleanPosition,
      syncedToCompany: false,
    };
  }

  throw new Error(error.message || 'Не удалось обновить ФИО и должность');
}

export async function createOrgSite(
  params: { orgId: string; name: string; code?: string; sortOrder?: number },
  client: SupabaseClient | null = supabaseClient
): Promise<OrganizationSite> {
  if (!client) {
    throw new Error('Требуется вход в облачный аккаунт');
  }
  const { data, error } = await client
    .from('organization_sites')
    .insert({
      org_id: params.orgId,
      name: params.name.trim(),
      code: (params.code ?? '').trim().toUpperCase(),
      sort_order: params.sortOrder ?? 10,
    })
    .select('*')
    .single();
  if (error) {
    throw new Error(error.message || 'Не удалось добавить площадку');
  }
  const row = data as {
    id: string;
    org_id: string;
    name: string;
    code: string;
    is_archived: boolean;
    sort_order: number;
    created_at: string;
  };
  return {
    id: row.id,
    orgId: row.org_id,
    name: row.name,
    code: row.code,
    isArchived: row.is_archived,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
  };
}

export async function updateOrgSite(
  params: { siteId: string; name?: string; code?: string; isArchived?: boolean },
  client: SupabaseClient | null = supabaseClient
): Promise<void> {
  if (!client) return;
  const patch: Record<string, unknown> = {};
  if (params.name !== undefined) patch.name = params.name.trim();
  if (params.code !== undefined) patch.code = params.code.trim().toUpperCase();
  if (params.isArchived !== undefined) patch.is_archived = params.isArchived;

  const { error } = await client
    .from('organization_sites')
    .update(patch)
    .eq('id', params.siteId);
  if (error) {
    throw new Error(error.message || 'Не удалось обновить объект');
  }
}

export async function migrateMyRequestsToOrg(
  orgId: string,
  defaultSiteId?: string | null,
  client: SupabaseClient | null = supabaseClient
): Promise<number> {
  if (!client) {
    throw new Error('Требуется вход в облачный аккаунт');
  }
  const { data, error } = await client.rpc('migrate_my_requests_to_org', {
    p_org_id: orgId,
    p_default_site_id: defaultSiteId || null,
  });
  if (error) {
    throw new Error(error.message || 'Не удалось перенести заявки в компанию');
  }
  return typeof data === 'number' ? data : 0;
}

export async function assignRequestBuyer(
  params: {
    requestOwnerId: string;
    requestId: string;
    buyerId: string | null;
  },
  client: SupabaseClient | null = supabaseClient
): Promise<{ assignedBuyerId: string | null; assignedBuyerName: string }> {
  if (!client) {
    throw new Error('Требуется вход в облачный аккаунт');
  }
  const { data, error } = await client.rpc('assign_request_buyer', {
    p_request_owner_id: params.requestOwnerId,
    p_request_id: params.requestId,
    p_buyer_id: params.buyerId,
  });
  if (error) {
    throw new Error(error.message || 'Не удалось назначить снабженца');
  }
  const payload = (data ?? {}) as {
    assignedBuyerId?: string | null;
    assignedBuyerName?: string;
    notificationId?: string | null;
  };
  if (payload.notificationId) {
    void triggerPushForNotification(payload.notificationId);
  }
  return {
    assignedBuyerId: payload.assignedBuyerId ?? null,
    assignedBuyerName: payload.assignedBuyerName ?? '',
  };
}
