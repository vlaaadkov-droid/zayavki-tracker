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

export const PENDING_INVITE_STORAGE_KEY = 'procurement_pending_invite';
const LEGACY_PENDING_INVITE_STORAGE_KEY = 'procurement_pending_org_invite_v1';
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

export function normalizeInviteCodeForCompare(raw: string): string {
  return extractInviteCodeFromInput(raw).replace(/[^A-Z0-9]/g, '');
}

export function extractInviteCodeFromInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  let candidate = trimmed;
  const queryMatch = trimmed.match(/[?&]invite=([^&#\s]+)/i);
  if (queryMatch?.[1]) {
    try {
      candidate = decodeURIComponent(queryMatch[1]);
    } catch {
      candidate = queryMatch[1];
    }
  } else if (/^invite=/i.test(trimmed)) {
    const val = trimmed.slice('invite='.length);
    try {
      candidate = decodeURIComponent(val);
    } catch {
      candidate = val;
    }
  } else if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const fromParam = parsed.searchParams.get('invite');
      if (fromParam) candidate = fromParam;
    } catch {
      // ignore invalid URL
    }
  }

  return candidate
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
    .replace(/[^A-Z0-9-]/g, '');
}

export function getPendingInviteCode(): string | null {
  try {
    const storage = getStorage();
    const raw =
      storage?.getItem(PENDING_INVITE_STORAGE_KEY) ||
      storage?.getItem(LEGACY_PENDING_INVITE_STORAGE_KEY);
    if (!raw) return null;
    const clean = extractInviteCodeFromInput(raw);
    return clean || null;
  } catch {
    return null;
  }
}

export function setPendingInviteCode(code: string): void {
  const clean = extractInviteCodeFromInput(code);
  if (!clean) return;
  try {
    const storage = getStorage();
    storage?.setItem(PENDING_INVITE_STORAGE_KEY, clean);
    storage?.removeItem(LEGACY_PENDING_INVITE_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function clearPendingInviteCode(): void {
  try {
    const storage = getStorage();
    storage?.removeItem(PENDING_INVITE_STORAGE_KEY);
    storage?.removeItem(LEGACY_PENDING_INVITE_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function captureInviteCodeFromLocation(): string | null {
  if (typeof window === 'undefined' || !window.location) return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const rawInvite = params.get('invite');
    if (!rawInvite) return null;
    const clean = extractInviteCodeFromInput(rawInvite);
    if (clean) {
      setPendingInviteCode(clean);
    }
    params.delete('invite');
    const qs = params.toString();
    const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`;
    window.history.replaceState(null, '', nextUrl);
    return clean || null;
  } catch {
    return null;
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
  const clean = extractInviteCodeFromInput(code);
  if (typeof window === 'undefined' || !window.location) {
    return `?invite=${encodeURIComponent(clean)}`;
  }
  return `${window.location.origin}${window.location.pathname}?invite=${encodeURIComponent(clean)}`;
}

export function buildInviteShareText(params: {
  code: string;
  orgName?: string;
  roleLabel?: string;
  siteName?: string | null;
}): string {
  const cleanCode = extractInviteCodeFromInput(params.code);
  const url = buildInviteUrl(cleanCode);
  const orgPart = params.orgName ? ` в «${params.orgName}»` : '';
  const details: string[] = [];
  if (params.roleLabel) details.push(`Роль: ${params.roleLabel}`);
  if (params.siteName) details.push(`Площадка: ${params.siteName}`);
  const detailsLine = details.length > 0 ? `\n${details.join(' · ')}` : '';
  return `Приглашение${orgPart} в трекер закупок.${detailsLine}\nСсылка для входа: ${url}\nКод доступа: ${cleanCode}\n\nЕсли открываете установленное приложение на iPhone — скопируйте код и вставьте во вкладке «Компания» → «Вступить в компанию».`;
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

  let membersList = Array.isArray(payload.members) ? payload.members : [];
  let membershipItem = payload.membership ?? null;
  const orgItem = payload.organization ?? null;

  if (orgItem?.id && membersList.length > 0) {
    try {
      const { data: profilesData, error: profilesError } = await client.rpc(
        'get_org_member_profiles',
        { p_org_id: orgItem.id }
      );
      if (!profilesError && Array.isArray(profilesData)) {
        const profileMap = new Map<
          string,
          {
            avatarUrl?: string;
            phone?: string;
            telegram?: string;
            birthday?: string;
            workSchedule?: string;
            bio?: string;
          }
        >();
        for (const p of profilesData as Array<Record<string, unknown>>) {
          if (typeof p.userId === 'string') {
            profileMap.set(p.userId, {
              avatarUrl: typeof p.avatarUrl === 'string' ? p.avatarUrl : '',
              phone: typeof p.phone === 'string' ? p.phone : '',
              telegram: typeof p.telegram === 'string' ? p.telegram : '',
              birthday: typeof p.birthday === 'string' ? p.birthday : '',
              workSchedule: typeof p.workSchedule === 'string' ? p.workSchedule : '',
              bio: typeof p.bio === 'string' ? p.bio : '',
            });
          }
        }
        membersList = membersList.map((m) => {
          const extra = profileMap.get(m.userId);
          return extra ? { ...m, ...extra } : m;
        });
        if (membershipItem) {
          const myExtra = profileMap.get(membershipItem.userId);
          if (myExtra) {
            membershipItem = { ...membershipItem, ...myExtra };
          }
        }
      }
    } catch {
      // Миграция v11 ещё не применена — продолжаем без расширенных полей
    }
  }

  return {
    isPlatformAdmin,
    canCreateOrganization,
    ownedOrganizationsCount,
    organizations: Array.isArray(payload.organizations) ? payload.organizations : [],
    organization: orgItem,
    membership: membershipItem,
    members: membersList,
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
  const clean = extractInviteCodeFromInput(code);
  if (!clean || !client) {
    return { valid: false, error: 'Код доступа не указан' };
  }
  const { data, error } = await client.rpc('preview_org_invite', { p_code: clean });
  if (error) {
    return { valid: false, error: error.message || 'Не удалось проверить ключ доступа' };
  }
  return (data ?? { valid: false, error: 'Ключ доступа не найден' }) as InvitePreview;
}

export async function acceptOrgInvite(
  code: string,
  fullName = '',
  position = '',
  client: SupabaseClient | null = supabaseClient
): Promise<{ orgId: string; orgName: string; role: OrgRole; alreadyMember: boolean }> {
  if (!client) {
    throw new Error('Требуется вход в облачный аккаунт');
  }
  const clean = extractInviteCodeFromInput(code);
  const { data, error } = await client.rpc('accept_org_invite', {
    p_code: clean,
    p_full_name: fullName.trim(),
    p_position: position.trim(),
  });
  if (error) {
    throw new Error(error.message || 'Не удалось применить ключ доступа');
  }
  const payload = (data ?? {}) as {
    orgId?: string;
    orgName?: string;
    role?: OrgRole;
    alreadyMember?: boolean;
  };
  return {
    orgId: payload.orgId ?? '',
    orgName: payload.orgName ?? 'Компания',
    role: payload.role ?? 'initiator',
    alreadyMember: Boolean(payload.alreadyMember),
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
    p_days_valid: params.daysValid ?? 7,
  });
  if (error) {
    throw new Error(error.message || 'Не удалось выпустить ключ доступа');
  }
  return data as OrganizationInvite;
}

export async function revokeOrgInvite(
  inviteId: string,
  client: SupabaseClient | null = supabaseClient
): Promise<void> {
  if (!client) return;
  const { error } = await client.rpc('revoke_org_invite', { p_invite_id: inviteId });
  if (error) {
    throw new Error(error.message || 'Не удалось отозвать ключ доступа');
  }
}

export async function deleteOrgInvite(
  inviteId: string,
  client: SupabaseClient | null = supabaseClient
): Promise<void> {
  await revokeOrgInvite(inviteId, client);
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
    avatarUrl?: string;
    phone?: string;
    telegram?: string;
    birthday?: string;
    workSchedule?: string;
    bio?: string;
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
  const hasExtendedFields =
    params.avatarUrl !== undefined ||
    params.phone !== undefined ||
    params.telegram !== undefined ||
    params.birthday !== undefined ||
    params.workSchedule !== undefined ||
    params.bio !== undefined;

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

  const userMetaData: Record<string, string> = {
    full_name: cleanFullName,
    position: cleanPosition,
  };
  if (params.avatarUrl !== undefined) {
    const cleanAvatar = params.avatarUrl.trim();
    userMetaData.avatar_url =
      cleanAvatar.startsWith('https://') && cleanAvatar.length <= 500 ? cleanAvatar : '';
  }
  if (params.phone !== undefined) userMetaData.phone = params.phone.trim();
  if (params.telegram !== undefined) userMetaData.telegram = params.telegram.trim();
  if (params.birthday !== undefined) userMetaData.birthday = params.birthday.trim();
  if (params.workSchedule !== undefined) userMetaData.work_schedule = params.workSchedule.trim();
  if (params.bio !== undefined) userMetaData.bio = params.bio.trim();

  const { error: metaError } = await client.auth.updateUser({
    data: userMetaData,
  });
  if (metaError) {
    throw new Error(
      metaError.message || 'Не удалось сохранить ФИО и должность в аккаунте'
    );
  }

  if (hasExtendedFields) {
    const { error: extError } = await client.rpc('update_my_org_profile_extended', {
      p_full_name: cleanFullName,
      p_position: cleanPosition,
      p_avatar_url: params.avatarUrl ?? null,
      p_phone: params.phone ?? null,
      p_telegram: params.telegram ?? null,
      p_birthday: params.birthday ?? null,
      p_work_schedule: params.workSchedule ?? null,
      p_bio: params.bio ?? null,
    });
    if (!extError) {
      return {
        fullName: cleanFullName,
        position: cleanPosition,
        syncedToCompany: true,
      };
    }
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
    throw new Error(error.message || 'Не удалось назначить поставщика');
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
