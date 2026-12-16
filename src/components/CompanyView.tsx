import { useState } from 'react';
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Link2,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Settings,
  ShieldCheck,
  Star,
  Store,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  getPublicAdminRoleLabel,
  getPublicMemberRoleLabel,
  ORG_ROLE_META,
  ORG_ROLE_ORDER,
  PUBLIC_ADMIN_ROLE_BADGE_CLASS,
} from '../constants/organization';
import {
  buildInviteShareText,
  buildInviteUrl,
  extractInviteCodeFromInput,
} from '../services/organizationService';
import type {
  InvitePreview,
  Organization,
  OrganizationInvite,
  OrganizationMember,
  OrganizationSite,
  OrganizationSummary,
  OrganizationSupplier,
  OrganizationWorkshop,
  OrgRole,
} from '../types/procurement';
import { formatDate } from '../utils/formatters';
import { getBudgetViewerRoles } from '../utils/budget';
import { getInitials } from '../utils/avatar';
import { sanitizeAvatarUrl } from '../utils/urlSecurity';
import { CustomSelect } from './CustomSelect';

interface CompanyViewProps {
  isCloudAccount: boolean;
  isLoading: boolean;
  isPlatformAdmin: boolean;
  canCreateOrganization?: boolean;
  ownedOrganizationsCount?: number;
  organizations: OrganizationSummary[];
  activeWorkspaceId: string;
  onSelectWorkspace: (workspaceId: string) => Promise<void> | void;
  organization: Organization | null;
  membership: OrganizationMember | null;
  members: OrganizationMember[];
  sites: OrganizationSite[];
  workshops?: OrganizationWorkshop[];
  invites: OrganizationInvite[];
  personalRequestsCount: number;
  requestsCount?: number;
  itemsCount?: number;
  currentUserId: string | null;
  onlineUserIds?: Set<string>;
  onRefresh: () => void;
  onCreateOrganization: (
    name: string,
    fullName: string,
    position: string
  ) => Promise<boolean>;
  onRenameOrganization?: (
    orgId: string,
    name: string,
    settings?: Record<string, unknown>
  ) => Promise<boolean>;
  onDeleteOrganization?: (orgId: string, confirmName: string) => Promise<boolean>;
  onPreviewInvite?: (code: string) => Promise<InvitePreview>;
  onJoinByInviteCode: (
    code: string,
    fullName: string,
    position: string
  ) => Promise<boolean>;
  onCreateInvite: (params: {
    role: OrgRole;
    siteId?: string | null;
    label?: string;
    maxUses?: number;
    daysValid?: number;
  }) => Promise<OrganizationInvite | null>;
  onDeleteInvite: (inviteId: string) => Promise<void>;
  onUpdateMember: (params: {
    userId: string;
    role: OrgRole;
    siteId?: string | null;
    fullName?: string;
    position?: string;
    isActive: boolean;
  }) => Promise<boolean>;
  onUpdateMyProfile?: (fullName: string, position: string) => Promise<boolean>;
  onAddSite: (name: string, code: string) => Promise<boolean>;
  onRenameSite?: (siteId: string, name: string) => Promise<boolean>;
  onToggleSiteArchive: (siteId: string, isArchived: boolean) => Promise<void>;
  onAddWorkshop?: (siteId: string, name: string) => Promise<boolean>;
  onRenameWorkshop?: (workshopId: string, name: string) => Promise<boolean>;
  onDeleteWorkshop?: (workshopId: string) => Promise<boolean>;
  suppliers?: OrganizationSupplier[];
  onAddSupplier?: (params: {
    name: string;
    email?: string;
    contactName?: string;
    phone?: string;
  }) => Promise<boolean>;
  onUpdateSupplier?: (
    supplierId: string,
    params: {
      name: string;
      email?: string;
      contactName?: string;
      phone?: string;
    }
  ) => Promise<boolean>;
  onDeleteSupplier?: (supplierId: string) => Promise<void>;
  onMigratePersonalRequests: (defaultSiteId?: string | null) => Promise<void>;
  onCopyText: (text: string, label: string) => void;
}

const INPUT_CLASS =
  'w-full rounded-xl border border-slate-900/[0.2] bg-white px-3 py-2 text-[13px] text-[#0F172A] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:focus:border-[#0A84FF]';

export function CompanyView({
  isCloudAccount,
  isLoading,
  isPlatformAdmin,
  canCreateOrganization = isPlatformAdmin,
  ownedOrganizationsCount = 0,
  organizations,
  activeWorkspaceId,
  onSelectWorkspace,
  organization,
  membership,
  members,
  sites,
  workshops = [],
  invites,
  personalRequestsCount,
  requestsCount = 0,
  itemsCount = 0,
  currentUserId,
  onlineUserIds,
  onRefresh,
  onCreateOrganization,
  onRenameOrganization,
  onDeleteOrganization,
  onPreviewInvite,
  onJoinByInviteCode,
  onCreateInvite,
  onDeleteInvite,
  onUpdateMember,
  onUpdateMyProfile,
  onAddSite,
  onRenameSite,
  onToggleSiteArchive,
  onAddWorkshop,
  onRenameWorkshop,
  onDeleteWorkshop,
  suppliers = [],
  onAddSupplier,
  onUpdateSupplier,
  onDeleteSupplier,
  onMigratePersonalRequests,
  onCopyText,
}: CompanyViewProps) {
  const [orgName, setOrgName] = useState('');
  const [adminFullName, setAdminFullName] = useState('');
  const [adminPosition, setAdminPosition] = useState('Инженер КИПиА');
  const [isCreatingOrg, setIsCreatingOrg] = useState(false);
  const [showNewOrgForm, setShowNewOrgForm] = useState(false);

  const [joinCode, setJoinCode] = useState('');
  const [joinFullName, setJoinFullName] = useState('');
  const [joinPosition, setJoinPosition] = useState('');
  const [isJoiningOrg, setIsJoiningOrg] = useState(false);
  const [isCheckingInvite, setIsCheckingInvite] = useState(false);
  const [checkedInviteCode, setCheckedInviteCode] = useState('');
  const [checkedInvitePreview, setCheckedInvitePreview] = useState<InvitePreview | null>(null);
  const [showJoinOrgForm, setShowJoinOrgForm] = useState(false);

  const [inviteRole, setInviteRole] = useState<OrgRole>('buyer');
  const [inviteSiteId, setInviteSiteId] = useState<string>('none');
  const [inviteLabel, setInviteLabel] = useState('');
  const [isCreatingInvite, setIsCreatingInvite] = useState(false);
  const [lastCreatedInvite, setLastCreatedInvite] = useState<OrganizationInvite | null>(null);

  const [siteName, setSiteName] = useState('');
  const [siteCode, setSiteCode] = useState('');
  const [isAddingSite, setIsAddingSite] = useState(false);
  const [editingSiteId, setEditingSiteId] = useState<string | null>(null);
  const [editingSiteName, setEditingSiteName] = useState('');
  const [isSavingSiteName, setIsSavingSiteName] = useState(false);

  const [workshopDraftBySite, setWorkshopDraftBySite] = useState<Record<string, string>>({});
  const [addingWorkshopSiteId, setAddingWorkshopSiteId] = useState<string | null>(null);
  const [editingWorkshopId, setEditingWorkshopId] = useState<string | null>(null);
  const [editingWorkshopName, setEditingWorkshopName] = useState('');
  const [isSavingWorkshop, setIsSavingWorkshop] = useState(false);

  const [showOrgSettings, setShowOrgSettings] = useState(false);
  const [editOrgNameDraft, setEditOrgNameDraft] = useState('');
  const [editOrgSupplyEmailDraft, setEditOrgSupplyEmailDraft] = useState('');
  const [budgetViewerRolesDraft, setBudgetViewerRolesDraft] = useState<OrgRole[]>(['initiator']);
  const [isSavingOrgSettings, setIsSavingOrgSettings] = useState(false);

  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);
  const [editingProfileUserId, setEditingProfileUserId] = useState<string | null>(null);
  const [editFullNameDraft, setEditFullNameDraft] = useState('');
  const [editPositionDraft, setEditPositionDraft] = useState('');
  const [isSavingMemberProfile, setIsSavingMemberProfile] = useState(false);
  const [isMigrating, setIsMigrating] = useState(false);

  const [supName, setSupName] = useState('');
  const [supEmail, setSupEmail] = useState('');
  const [supContact, setSupContact] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [isAddingSupplier, setIsAddingSupplier] = useState(false);
  const [editingSupplierId, setEditingSupplierId] = useState<string | null>(null);
  const [editSupName, setEditSupName] = useState('');
  const [editSupEmail, setEditSupEmail] = useState('');
  const [editSupContact, setEditSupContact] = useState('');
  const [editSupPhone, setEditSupPhone] = useState('');
  const [isSavingSupplier, setIsSavingSupplier] = useState(false);
  const [togglingPrimarySupplierId, setTogglingPrimarySupplierId] = useState<string | null>(null);

  const [showDeleteOrgConfirm, setShowDeleteOrgConfirm] = useState(false);
  const [deleteOrgConfirmName, setDeleteOrgConfirmName] = useState('');
  const [isDeletingOrg, setIsDeletingOrg] = useState(false);

  const [showAllMembers, setShowAllMembers] = useState(false);
  const [expandedMemberUserId, setExpandedMemberUserId] = useState<string | null>(null);
  const [showAddSiteForm, setShowAddSiteForm] = useState(false);
  const [showInviteForm, setShowInviteForm] = useState(false);

  const isOrgAdmin = membership?.role === 'admin';
  const activeSites = sites.filter((s) => !s.isArchived);

  if (!isCloudAccount) {
    return (
      <section className="ios-card rounded-3xl p-8 text-center">
        <AlertCircle className="mx-auto mb-3 h-8 w-8 text-[#FF9500] dark:text-[#FFD60A]" />
        <h2 className="text-base font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
          Командная работа доступна в облачном аккаунте
        </h2>
        <p className="mx-auto mt-1.5 max-w-lg text-[13px] leading-relaxed text-[#475569] dark:text-[#CBD5E1]">
          Чтобы управлять компаниями, подключать специалистов закупок, руководителей и сотрудников
          площадок по ключам доступа, войдите в облачный аккаунт.
        </p>
      </section>
    );
  }

  const createCompanyForm = (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!orgName.trim() || isCreatingOrg) return;
        setIsCreatingOrg(true);
        try {
          const ok = await onCreateOrganization(orgName, adminFullName, adminPosition);
          if (ok) {
            setOrgName('');
            setShowNewOrgForm(false);
          }
        } finally {
          setIsCreatingOrg(false);
        }
      }}
      className="ios-card space-y-3 rounded-3xl p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-[#0062CC] dark:text-[#64D2FF]" />
          <h3 className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
            {organization ? 'Создать ещё одну компанию' : 'Создать компанию'}
          </h3>
        </div>
        {organization && (
          <button
            type="button"
            onClick={() => setShowNewOrgForm(false)}
            className="text-xs font-medium text-[#475569] hover:text-[#1C1C1E] dark:text-[#CBD5E1] dark:hover:text-white"
          >
            Отмена
          </button>
        )}
      </div>
      <p className="text-[13px] text-[#475569] dark:text-[#CBD5E1]">
        Созданная компания полностью изолирована от других. Внутри неё вы сможете
        добавлять нужные площадки, выдавать роли и выпускать ключи доступа для сотрудников.
      </p>

      <div>
        <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
          Название компании
        </label>
        <input
          type="text"
          required
          value={orgName}
          onChange={(e) => setOrgName(e.target.value)}
          placeholder="Например: ООО «Агрофирма Липецк»"
          className={INPUT_CLASS}
        />
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
            Ваше имя (ФИО)
          </label>
          <input
            type="text"
            value={adminFullName}
            onChange={(e) => setAdminFullName(e.target.value)}
            placeholder="Ковалёв Владислав"
            className={INPUT_CLASS}
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
            Должность
          </label>
          <input
            type="text"
            value={adminPosition}
            onChange={(e) => setAdminPosition(e.target.value)}
            placeholder="Инженер КИПиА"
            className={INPUT_CLASS}
          />
        </div>
      </div>

      <button
        type="submit"
        disabled={isCreatingOrg || orgName.trim().length < 2}
        className="ios-btn-blue inline-flex h-10 w-full items-center justify-center gap-2 rounded-full text-xs font-semibold disabled:opacity-50"
      >
        {isCreatingOrg ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <Building2 className="h-4 w-4" />
        )}
        <span>Создать компанию</span>
      </button>
    </form>
  );

  const normalizedJoinInput = extractInviteCodeFromInput(joinCode);

  const handleCheckInvite = async () => {
    const clean = normalizedJoinInput;
    if (!clean || isCheckingInvite) return;
    setJoinCode(clean);
    if (!onPreviewInvite) {
      setCheckedInviteCode(clean);
      setCheckedInvitePreview({ valid: true });
      return;
    }
    setIsCheckingInvite(true);
    try {
      const res = await onPreviewInvite(clean);
      setCheckedInviteCode(clean);
      setCheckedInvitePreview(res);
    } finally {
      setIsCheckingInvite(false);
    }
  };

  const joinCompanyCard = (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        const clean = normalizedJoinInput;
        if (!clean || isJoiningOrg) return;
        if (onPreviewInvite && (!checkedInvitePreview || checkedInviteCode !== clean)) {
          await handleCheckInvite();
          return;
        }
        if (checkedInvitePreview && !checkedInvitePreview.valid) return;
        setIsJoiningOrg(true);
        try {
          const ok = await onJoinByInviteCode(clean, joinFullName, joinPosition);
          if (ok) {
            setJoinCode('');
            setCheckedInviteCode('');
            setCheckedInvitePreview(null);
            setShowJoinOrgForm(false);
          }
        } finally {
          setIsJoiningOrg(false);
        }
      }}
      className="ios-card space-y-3 rounded-3xl p-5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-[#248A3D] dark:text-[#30D158]" />
          <h3 className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
            Вступить в компанию
          </h3>
        </div>
        {organization && (
          <button
            type="button"
            onClick={() => setShowJoinOrgForm(false)}
            className="text-xs text-[#475569] hover:text-[#0F172A] dark:text-[#CBD5E1] dark:hover:text-white"
          >
            Свернуть
          </button>
        )}
      </div>
      <p className="text-[13px] text-[#475569] dark:text-[#CBD5E1]">
        Вставьте ссылку доступа или введите короткий код (например,{' '}
        <code className="font-mono">AL-7K9M2P</code>) — пробелы и дефисы обработаются автоматически.
      </p>

      <div>
        <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
          Ссылка или код доступа
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            required
            value={joinCode}
            onChange={(e) => {
              const raw = e.target.value;
              const extracted = raw.includes('invite=') || /^https?:\/\//i.test(raw)
                ? extractInviteCodeFromInput(raw)
                : raw;
              setJoinCode(extracted);
              if (checkedInviteCode && extractInviteCodeFromInput(extracted) !== checkedInviteCode) {
                setCheckedInvitePreview(null);
              }
            }}
            placeholder="Вставьте ссылку или код (напр. AL-7K9M2P)"
            className={`${INPUT_CLASS} flex-1 font-mono`}
          />
          {onPreviewInvite && (
            <button
              type="button"
              disabled={isCheckingInvite || !normalizedJoinInput}
              onClick={() => void handleCheckInvite()}
              className="ios-pill-btn inline-flex h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-full border border-slate-900/[0.14] bg-white px-4 text-xs font-semibold text-[#0F172A] transition hover:bg-slate-100 disabled:opacity-50 dark:border-white/[0.14] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
            >
              {isCheckingInvite && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Проверить</span>
            </button>
          )}
        </div>
      </div>

      {checkedInvitePreview && checkedInviteCode === normalizedJoinInput && (
        checkedInvitePreview.valid ? (
          <div className="rounded-2xl border border-[#34C759]/25 bg-[#34C759]/10 p-3.5 text-xs dark:border-[#30D158]/30 dark:bg-[#30D158]/12">
            <div className="font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
              {checkedInvitePreview.orgName || 'Компания'}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[#334155] dark:text-[#E5E5EA]">
              <span>
                Роль:{' '}
                <strong>
                  {checkedInvitePreview.role
                    ? ORG_ROLE_META[checkedInvitePreview.role].label
                    : 'Участник'}
                </strong>
              </span>
              {checkedInvitePreview.siteName && (
                <span>· Площадка: {checkedInvitePreview.siteName}</span>
              )}
            </div>
            {checkedInvitePreview.alreadyMember && (
              <div className="mt-1.5 font-medium text-[#1B7A34] dark:text-[#30D158]">
                Вы уже состоите в этой компании — можно сразу перейти в неё.
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-2xl border border-[#FF3B30]/25 bg-[#FF3B30]/10 p-3 text-xs text-[#D70015] dark:border-[#FF453A]/30 dark:bg-[#FF453A]/15 dark:text-[#FF6961]">
            {checkedInvitePreview.error || 'Ключ доступа недействителен'}
          </div>
        )
      )}

      {(!checkedInvitePreview || (checkedInvitePreview.valid && !checkedInvitePreview.alreadyMember)) && (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
              Ваше имя (ФИО)
            </label>
            <input
              type="text"
              value={joinFullName}
              onChange={(e) => setJoinFullName(e.target.value)}
              placeholder="Петров Антон"
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
              Должность
            </label>
            <input
              type="text"
              value={joinPosition}
              onChange={(e) => setJoinPosition(e.target.value)}
              placeholder="Поставщик / Инженер"
              className={INPUT_CLASS}
            />
          </div>
        </div>
      )}

      {(!onPreviewInvite || (checkedInvitePreview?.valid && checkedInviteCode === normalizedJoinInput)) && (
        <button
          type="submit"
          disabled={isJoiningOrg || !normalizedJoinInput}
          className="ios-btn-blue inline-flex h-10 w-full items-center justify-center gap-2 rounded-full text-xs font-semibold text-white disabled:opacity-50"
        >
          {isJoiningOrg ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <UserPlus className="h-4 w-4" />
          )}
          <span>
            {checkedInvitePreview?.alreadyMember ? 'Перейти в компанию' : 'Вступить в компанию'}
          </span>
        </button>
      )}
    </form>
  );

  if (!organization) {
    return (
      <section className="space-y-4">
        <div className="ios-card rounded-3xl p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <Building2 className="mt-0.5 h-6 w-6 shrink-0 text-[#0062CC] dark:text-[#64D2FF]" />
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-[#1C1C1E] sm:text-lg dark:text-[#F5F5F7]">
                  {organizations.length > 0
                    ? 'Выбран режим «Личные заявки»'
                    : 'Пространство компании (0 ₽/мес)'}
                </h2>
                <p className="text-[13px] leading-relaxed text-[#475569] dark:text-[#CBD5E1]">
                  {isPlatformAdmin
                    ? 'Создайте отдельную компанию и настройте внутри неё площадки и сотрудников, или вступите по ключу доступа.'
                    : canCreateOrganization
                      ? 'Создайте свою компанию (доступна 1 компания на аккаунт) или подключитесь по ключу доступа от администратора.'
                      : ownedOrganizationsCount > 0
                        ? 'Вы уже создали свою компанию (лимит: 1 собственная компания на аккаунт). Выберите её в списке выше или подключитесь к другой компании по ключу доступа.'
                        : 'Подключитесь к компании по ключу или ссылке доступа от администратора.'}
                </p>
              </div>
            </div>

            {organizations.length > 0 && (
              <div className="w-full sm:w-64">
                <CustomSelect<string>
                  value={activeWorkspaceId}
                  onChange={(id) => void onSelectWorkspace(id)}
                  ariaLabel="Выбрать компанию"
                  variant="field"
                  options={[
                    { value: 'personal', label: 'Личные заявки' },
                    ...organizations.map((org) => ({
                      value: org.id,
                      label: org.name,
                    })),
                  ]}
                />
              </div>
            )}
          </div>
        </div>

        <div
          className={`grid grid-cols-1 gap-4 ${canCreateOrganization ? 'lg:grid-cols-2' : 'max-w-xl'}`}
        >
          {canCreateOrganization && createCompanyForm}
          {joinCompanyCard}
        </div>
      </section>
    );
  }

  const siteOptionsForSelect = [
    { value: 'none', label: 'Без привязки к площадке' },
    ...activeSites.map((s) => ({
      value: s.id,
      label: s.name,
    })),
  ];

  return (
    <section className="space-y-5">
      {/* Шапка выбранной компании */}
      <div className="ios-card flex flex-col gap-3 rounded-3xl p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Building2 className="h-5 w-5 text-[#0062CC] dark:text-[#64D2FF]" />
            <h2 className="text-base font-semibold text-[#1C1C1E] sm:text-lg dark:text-[#F5F5F7]">
              Управление компанией и подразделениями
            </h2>
            {membership && (
              membership.role === 'admin' ? (
                <div className="inline-flex flex-wrap items-center gap-1.5">
                  <span
                    className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${PUBLIC_ADMIN_ROLE_BADGE_CLASS}`}
                  >
                    {getPublicAdminRoleLabel(membership.position)}
                  </span>
                  <span
                    className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${ORG_ROLE_META.admin.badgeClass}`}
                  >
                    {ORG_ROLE_META.admin.label}
                  </span>
                </div>
              ) : (
                <span
                  className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    ORG_ROLE_META[membership.role].badgeClass
                  }`}
                >
                  {ORG_ROLE_META[membership.role].label}
                </span>
              )
            )}
          </div>
          <p className="text-[13px] text-[#475569] dark:text-[#CBD5E1]">
            {organization.name} · Площадок: {activeSites.length} · Участников:{' '}
            {members.filter((m) => m.isActive).length}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {organizations.length > 0 && (
            <div className="w-full sm:w-52">
              <CustomSelect<string>
                value={activeWorkspaceId}
                onChange={(id) => void onSelectWorkspace(id)}
                ariaLabel="Переключить компанию"
                variant="pill"
                align="right"
                buttonClassName="w-full"
                options={[
                  ...organizations.map((org) => ({
                    value: org.id,
                    label: org.name,
                  })),
                  { value: 'personal', label: 'Личные заявки' },
                ]}
              />
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              const next = !(showJoinOrgForm || showNewOrgForm);
              setShowJoinOrgForm(next);
              setShowNewOrgForm(canCreateOrganization ? next : false);
            }}
            className="ios-pill-btn inline-flex h-9 items-center gap-1.5 rounded-full border border-[#0062CC]/25 bg-[#0062CC]/10 px-3.5 text-xs font-semibold text-[#0062CC] dark:border-[#64D2FF]/25 dark:bg-[#0A84FF]/18 dark:text-[#64D2FF]"
          >
            <UserPlus className="h-3.5 w-3.5" />
            <span>{showJoinOrgForm || showNewOrgForm ? 'Скрыть' : 'Создать / Вступить'}</span>
          </button>

          {(isOrgAdmin || organization.canDelete || isPlatformAdmin) && onRenameOrganization && (
            <button
              type="button"
              onClick={() => {
                setEditOrgNameDraft(organization.name);
                setEditOrgSupplyEmailDraft(
                  typeof organization.settings?.supplyEmail === 'string'
                    ? organization.settings.supplyEmail
                    : ''
                );
                setBudgetViewerRolesDraft(getBudgetViewerRoles(organization));
                setShowOrgSettings((prev) => !prev);
              }}
              className="ios-pill-btn inline-flex h-9 items-center gap-1.5 rounded-full border border-slate-900/[0.14] bg-white px-3.5 text-xs font-semibold text-[#0F172A] dark:border-white/[0.14] dark:bg-white/[0.08] dark:text-[#F5F5F7]"
            >
              <Settings className="h-3.5 w-3.5" />
              <span>Настройки</span>
            </button>
          )}

          {personalRequestsCount > 0 && (
            <button
              type="button"
              disabled={isMigrating}
              onClick={async () => {
                setIsMigrating(true);
                try {
                  await onMigratePersonalRequests(activeSites[0]?.id ?? null);
                } finally {
                  setIsMigrating(false);
                }
              }}
              className="ios-btn-blue inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-xs font-semibold disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>
                {isMigrating
                  ? 'Перенос…'
                  : `Перенести личные заявки (${personalRequestsCount})`}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={onRefresh}
            disabled={isLoading}
            aria-label="Обновить данные компании"
            className="ios-pill-btn inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-900/[0.12] bg-white text-xs font-medium dark:border-white/[0.12] dark:bg-white/[0.08]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {(showJoinOrgForm || (canCreateOrganization && showNewOrgForm)) && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {canCreateOrganization && showNewOrgForm && createCompanyForm}
          {showJoinOrgForm && joinCompanyCard}
        </div>
      )}

      {showOrgSettings && onRenameOrganization && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (isSavingOrgSettings || editOrgNameDraft.trim().length < 2) return;
            setIsSavingOrgSettings(true);
            try {
              const ok = await onRenameOrganization(organization.id, editOrgNameDraft, {
                ...(organization.settings ?? {}),
                supplyEmail: editOrgSupplyEmailDraft.trim().toLowerCase(),
                budgetViewerRoles: budgetViewerRolesDraft,
              });
              if (ok) setShowOrgSettings(false);
            } finally {
              setIsSavingOrgSettings(false);
            }
          }}
          className="ios-card space-y-3 rounded-3xl p-4 sm:p-5"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
              Настройки компании
            </h3>
            <button
              type="button"
              onClick={() => setShowOrgSettings(false)}
              className="text-xs text-[#475569] hover:text-[#0F172A] dark:text-[#CBD5E1] dark:hover:text-white"
            >
              Свернуть
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                Название компании
              </label>
              <input
                type="text"
                required
                value={editOrgNameDraft}
                onChange={(e) => setEditOrgNameDraft(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                Общий email поставщиков (опционально)
              </label>
              <input
                type="email"
                value={editOrgSupplyEmailDraft}
                onChange={(e) => setEditOrgSupplyEmailDraft(e.target.value)}
                placeholder="snab@company.ru"
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div className="rounded-2xl border border-slate-900/[0.08] bg-slate-900/[0.025] p-3 dark:border-white/[0.08] dark:bg-white/[0.03]">
            <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
              Кто видит сводку бюджетов площадок (только чтение)
            </div>
            <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
              Руководитель и администратор компании видят и настраивают бюджеты всегда.
            </p>
            <div className="mt-2 flex flex-wrap gap-3">
              {(
                [
                  { role: 'initiator' as OrgRole, label: 'Инициатор / инженер' },
                  { role: 'buyer' as OrgRole, label: 'Отдел закупок' },
                ]
              ).map((item) => {
                const checked = budgetViewerRolesDraft.includes(item.role);
                return (
                  <label
                    key={item.role}
                    className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#1C1C1E] dark:text-[#F5F5F7]"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setBudgetViewerRolesDraft((prev) =>
                          prev.includes(item.role)
                            ? prev.filter((r) => r !== item.role)
                            : [...prev, item.role]
                        )
                      }
                      className="h-4 w-4 rounded accent-[#007AFF]"
                    />
                    <span>{item.label}</span>
                  </label>
                );
              })}
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={isSavingOrgSettings || editOrgNameDraft.trim().length < 2}
              className="ios-btn-blue inline-flex h-8 items-center gap-1.5 rounded-full px-4 text-xs font-semibold disabled:opacity-50"
            >
              {isSavingOrgSettings && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Сохранить настройки</span>
            </button>
          </div>
        </form>
      )}

      {/* 2-колоночная сетка: Структура компании и Участники/Приглашения */}

      {/* Сотрудники и Площадки */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:items-start">
        {/* Правая колонка: Участники и приглашения */}
        <div className="ios-card space-y-4 rounded-3xl p-4 sm:p-5 lg:order-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 shrink-0 text-[#0062CC] dark:text-[#64D2FF]" />
                <h3 className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                  Участники и приглашения
                </h3>
              </div>
              <p className="mt-0.5 text-xs text-[#475569] dark:text-[#CBD5E1]">
                Команда ({members.length}) и пригласительные коды
              </p>
            </div>
            {isOrgAdmin && (
              <button
                type="button"
                onClick={() => setShowInviteForm((v) => !v)}
                className="ios-pill-btn inline-flex h-8 items-center gap-1 rounded-full border border-[#0062CC]/25 bg-[#0062CC]/10 px-3 text-xs font-semibold text-[#0062CC] dark:border-[#64D2FF]/25 dark:bg-[#0A84FF]/18 dark:text-[#64D2FF]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{showInviteForm ? 'Скрыть' : 'Создать приглашение'}</span>
              </button>
            )}
          </div>

          {isOrgAdmin && showInviteForm && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (isCreatingInvite) return;
                setIsCreatingInvite(true);
                try {
                  const created = await onCreateInvite({
                    role: inviteRole,
                    siteId: inviteSiteId === 'none' ? null : inviteSiteId,
                    label: inviteLabel,
                  });
                  if (created) {
                    setInviteLabel('');
                    setLastCreatedInvite(created);
                    setShowInviteForm(false);
                  }
                } finally {
                  setIsCreatingInvite(false);
                }
              }}
              className="grid grid-cols-1 gap-2.5 rounded-2xl border border-slate-900/[0.08] bg-slate-900/[0.025] p-3 sm:grid-cols-2 dark:border-white/[0.09] dark:bg-white/[0.035]"
            >
              <div>
                <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                  Роль сотрудника
                </label>
                <CustomSelect<OrgRole>
                  value={inviteRole}
                  onChange={setInviteRole}
                  variant="field"
                  ariaLabel="Роль для ключа доступа"
                  options={ORG_ROLE_ORDER.map((r) => ({
                    value: r,
                    label: ORG_ROLE_META[r].label,
                  }))}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                  Площадка (опционально)
                </label>
                <CustomSelect<string>
                  value={inviteSiteId}
                  onChange={setInviteSiteId}
                  variant="field"
                  ariaLabel="Площадка для ключа доступа"
                  options={siteOptionsForSelect}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                  Подпись (необязательно)
                </label>
                <input
                  type="text"
                  value={inviteLabel}
                  onChange={(e) => setInviteLabel(e.target.value)}
                  placeholder="Напр.: Антон (поставщик)"
                  className={INPUT_CLASS}
                />
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={isCreatingInvite}
                  className="ios-btn-blue inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-full px-4 text-xs font-semibold disabled:opacity-50"
                >
                  {isCreatingInvite ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <KeyRound className="h-3.5 w-3.5" />
                  )}
                  <span>Создать код</span>
                </button>
              </div>
            </form>
          )}

          {isOrgAdmin && lastCreatedInvite && (
            <div className="rounded-2xl border border-[#34C759]/35 bg-[#34C759]/10 p-3 dark:border-[#30D158]/35 dark:bg-[#30D158]/15">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-[#1B7A34] dark:text-[#30D158]">
                  Код создан: <span className="font-mono">{lastCreatedInvite.code}</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      onCopyText(
                        buildInviteUrl(lastCreatedInvite.code),
                        'Ссылка приглашения скопирована'
                      )
                    }
                    className="ios-pill-btn inline-flex h-7 items-center gap-1 rounded-full bg-white px-2.5 text-xs font-medium text-[#0F172A] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                  >
                    <Link2 className="h-3 w-3" />
                    <span>Ссылка</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onCopyText(lastCreatedInvite.code, `Код ${lastCreatedInvite.code} скопирован`)
                    }
                    className="ios-pill-btn inline-flex h-7 items-center gap-1 rounded-full bg-white px-2.5 text-xs font-medium text-[#0F172A] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                  >
                    <Copy className="h-3 w-3" />
                    <span>Код</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {isOrgAdmin && invites.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                Активные приглашения ({invites.length})
              </div>
              <div className="space-y-2">
                {invites.map((inv) => {
                  const invSite = sites.find((s) => s.id === inv.siteId);
                  return (
                    <div
                      key={inv.id}
                      className="rounded-2xl border border-slate-900/[0.08] bg-slate-900/[0.025] p-3 text-xs dark:border-white/[0.09] dark:bg-white/[0.035]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-sm font-bold text-[#0F172A] dark:text-[#F5F5F7]">
                              Код: {inv.code}
                            </span>
                            {inv.label && (
                              <span className="text-[#475569] dark:text-[#CBD5E1]">
                                · {inv.label}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[#475569] dark:text-[#CBD5E1]">
                            Роль: {ORG_ROLE_META[inv.role].label}
                            {invSite ? ` · ${invSite.name}` : ''} · до {formatDate(inv.expiresAt)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void onDeleteInvite(inv.id)}
                          title="Отозвать ключ доступа"
                          className="inline-flex h-7 items-center gap-1 rounded-full border border-[#FF3B30]/20 bg-[#FF3B30]/10 px-2.5 text-[11px] font-medium text-[#D70015] dark:border-[#FF453A]/30 dark:bg-[#FF453A]/15 dark:text-[#FF6961]"
                        >
                          <X className="h-3 w-3" />
                          <span>Отозвать</span>
                        </button>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            onCopyText(
                              buildInviteUrl(inv.code),
                              `Ссылка доступа ${inv.code} скопирована`
                            )
                          }
                          className="ios-pill-btn inline-flex h-7 items-center gap-1 rounded-full border border-slate-900/[0.12] bg-white px-2.5 text-[11px] font-medium dark:border-white/[0.12] dark:bg-white/[0.08]"
                        >
                          <Link2 className="h-3 w-3" />
                          <span>Скопировать ссылку</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onCopyText(inv.code, `Код ${inv.code} скопирован`)
                          }
                          className="ios-pill-btn inline-flex h-7 items-center gap-1 rounded-full border border-slate-900/[0.12] bg-white px-2.5 text-[11px] font-medium dark:border-white/[0.12] dark:bg-white/[0.08]"
                        >
                          <Copy className="h-3 w-3" />
                          <span>Скопировать код</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onCopyText(
                              buildInviteShareText({
                                code: inv.code,
                                orgName: organization.name,
                                roleLabel: ORG_ROLE_META[inv.role].label,
                                siteName: invSite?.name ?? null,
                              }),
                              'Текст приглашения скопирован'
                            );
                          }}
                          className="ios-pill-btn inline-flex h-7 items-center gap-1 rounded-full border border-slate-900/[0.12] bg-white px-2.5 text-[11px] font-medium dark:border-white/[0.12] dark:bg-white/[0.08]"
                        >
                          <Copy className="h-3 w-3" />
                          <span>Текст</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="space-y-2.5">
            <div className="text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
              Текущие участники ({members.length})
            </div>
            {(showAllMembers ? members : members.slice(0, 5)).map((member) => {
              const memberSite = sites.find((s) => s.id === member.siteId);
              const isSelf = member.userId === currentUserId;
              const isBusy = busyMemberId === member.userId;
              const canEditProfile = (isSelf && Boolean(onUpdateMyProfile)) || isOrgAdmin;
              const isEditingThisProfile = editingProfileUserId === member.userId;
              const hasPlaceholderName =
                !member.fullName.trim() ||
                (Boolean(member.loginId) && member.fullName.trim() === member.loginId);

              const isAdminMember = member.role === 'admin';
              const publicRoleLabel = getPublicMemberRoleLabel(
                member.role,
                member.position
              );
              const showSeparatePosition =
                Boolean(member.position.trim()) &&
                member.position.trim().toLowerCase() !== publicRoleLabel.toLowerCase();

              return (
                <div
                  key={member.userId}
                  className={`rounded-2xl border p-3 transition ${
                    member.isActive
                      ? 'border-slate-900/[0.08] bg-slate-900/[0.025] dark:border-white/[0.09] dark:bg-white/[0.035]'
                      : 'border-slate-900/[0.06] bg-slate-900/[0.02] opacity-60 dark:border-white/[0.06]'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedMemberUserId((prev) =>
                          prev === member.userId ? null : member.userId
                        )
                      }
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                    >
                      <span className="relative inline-flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-[#0A84FF] to-[#0058B8] text-xs font-bold text-white">
                        {sanitizeAvatarUrl(member.avatarUrl) ? (
                          <img
                            src={sanitizeAvatarUrl(member.avatarUrl)}
                            alt={member.fullName || 'Аватар'}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <span>{getInitials(member.fullName, member.email)}</span>
                        )}
                      </span>
                      <span className="min-w-0 space-y-0.5">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                          {member.fullName ||
                            (member.loginId ? `@${member.loginId}` : member.email) ||
                            'Сотрудник'}
                        </span>
                        {isSelf && (
                          <span className="rounded-full bg-[#0062CC]/12 px-2 py-0.5 text-xs font-semibold text-[#0062CC] dark:bg-[#0A84FF]/20 dark:text-[#64D2FF]">
                            Вы
                          </span>
                        )}
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                            isAdminMember
                              ? PUBLIC_ADMIN_ROLE_BADGE_CLASS
                              : ORG_ROLE_META[member.role].badgeClass
                          }`}
                        >
                          {publicRoleLabel}
                        </span>
                        {isAdminMember && isSelf && (
                          <span
                            className={`rounded-full px-2 py-0.5 text-xs font-semibold ${ORG_ROLE_META.admin.badgeClass}`}
                          >
                            {ORG_ROLE_META.admin.label}
                          </span>
                        )}
                        {onlineUserIds?.has(member.userId) && member.isActive && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[#34C759]/30 bg-[#34C759]/15 px-2 py-0.5 text-[10.5px] font-semibold text-[#1B7A34] dark:border-[#30D158]/30 dark:bg-[#30D158]/20 dark:text-[#30D158]">
                            <span className="h-1.5 w-1.5 rounded-full bg-[#34C759] dark:bg-[#30D158]" />
                            <span>В сети</span>
                          </span>
                        )}
                        {!member.isActive && (
                          <span className="rounded-full bg-[#FF3B30]/15 px-2 py-0.5 text-xs font-semibold text-[#C41E14] dark:text-[#FF6961]">
                            Отключён
                          </span>
                        )}
                      </span>
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#475569] dark:text-[#CBD5E1]">
                        {showSeparatePosition && <span>{member.position}</span>}
                        {member.loginId && <span className="font-mono">@{member.loginId}</span>}
                        {memberSite && (
                          <span className="inline-flex items-center gap-1 text-[#1C1C1E] dark:text-[#E5E5EA]">
                            <MapPin className="h-3 w-3 text-[#0062CC] dark:text-[#64D2FF]" />
                            {memberSite.name}
                          </span>
                        )}
                      </span>
                      </span>
                    </button>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {canEditProfile && !isEditingThisProfile && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingProfileUserId(member.userId);
                            setEditFullNameDraft(
                              hasPlaceholderName ? '' : member.fullName.trim()
                            );
                            setEditPositionDraft(member.position.trim());
                          }}
                          title="Изменить ФИО и должность"
                          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium text-[#475569] transition hover:bg-slate-900/[0.08] hover:text-[#0F172A] dark:text-[#CBD5E1] dark:hover:bg-white/[0.12] dark:hover:text-white"
                        >
                          <Pencil className="h-2.5 w-2.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {expandedMemberUserId === member.userId && (
                    member.phone ||
                    member.telegram ||
                    member.workSchedule ||
                    member.birthday ||
                    member.bio ||
                    member.email
                  ) && (
                    <div className="mt-2.5 grid grid-cols-1 gap-1.5 rounded-xl bg-white/60 p-2.5 text-[11.5px] text-[#334155] sm:grid-cols-2 dark:bg-white/[0.04] dark:text-[#CBD5E1]">
                      {member.email && <div className="truncate">Email: {member.email}</div>}
                      {member.phone && <div>Тел.: {member.phone}</div>}
                      {member.telegram && <div>Telegram: {member.telegram}</div>}
                      {member.workSchedule && <div>График: {member.workSchedule}</div>}
                      {member.birthday && <div>Дата рожд.: {member.birthday}</div>}
                      {member.bio && (
                        <div className="sm:col-span-2 text-[#475569] dark:text-[#94A3B8]">
                          {member.bio}
                        </div>
                      )}
                    </div>
                  )}

                  {expandedMemberUserId === member.userId && (
                    <div className="mt-2.5 space-y-2.5 border-t border-slate-900/[0.08] pt-2.5 dark:border-white/[0.08]">

                    {isOrgAdmin && (
                      <div className="flex flex-wrap items-center gap-2">
                        <CustomSelect<OrgRole>
                          value={member.role}
                          ariaLabel={`Роль ${member.fullName}`}
                          variant="pill"
                          onChange={async (nextRole) => {
                            setBusyMemberId(member.userId);
                            try {
                              await onUpdateMember({
                                userId: member.userId,
                                role: nextRole,
                                siteId: member.siteId ?? null,
                                isActive: member.isActive,
                              });
                            } finally {
                              setBusyMemberId(null);
                            }
                          }}
                          options={ORG_ROLE_ORDER.map((r) => ({
                            value: r,
                            label: ORG_ROLE_META[r].shortLabel,
                          }))}
                        />

                        {activeSites.length > 0 && (
                          <CustomSelect<string>
                            value={member.siteId || 'none'}
                            ariaLabel={`Площадка ${member.fullName}`}
                            variant="pill"
                            align="right"
                            onChange={async (nextSite) => {
                              setBusyMemberId(member.userId);
                              try {
                                await onUpdateMember({
                                  userId: member.userId,
                                  role: member.role,
                                  siteId: nextSite === 'none' ? null : nextSite,
                                  isActive: member.isActive,
                                });
                              } finally {
                                setBusyMemberId(null);
                              }
                            }}
                            options={[
                              { value: 'none', label: 'Без площадки' },
                              ...activeSites.map((s) => ({
                                value: s.id,
                                label: s.name,
                              })),
                            ]}
                          />
                        )}

                        {!isSelf && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setBusyMemberId(member.userId);
                              try {
                                await onUpdateMember({
                                  userId: member.userId,
                                  role: member.role,
                                  siteId: member.siteId ?? null,
                                  isActive: !member.isActive,
                                });
                              } finally {
                                setBusyMemberId(null);
                              }
                            }}
                            className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${
                              member.isActive
                                ? 'border border-[#FF3B30]/25 bg-[#FF3B30]/10 text-[#C41E14] dark:text-[#FF6961]'
                                : 'border border-[#34C759]/30 bg-[#34C759]/12 text-[#1B7A34] dark:text-[#30D158]'
                            }`}
                          >
                            {member.isActive ? 'Отключить' : 'Вернуть'}
                          </button>
                        )}
                      </div>
                    )}
                    </div>
                  )}

                  {isEditingThisProfile && (
                    <div className="mt-2.5 space-y-2 border-t border-slate-900/[0.08] pt-2.5 dark:border-white/[0.09]">
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">
                            Фамилия, имя, отчество *
                          </label>
                          <input
                            type="text"
                            value={editFullNameDraft}
                            onChange={(e) => setEditFullNameDraft(e.target.value)}
                            placeholder="Иванов Сергей Александрович"
                            className={INPUT_CLASS}
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">
                            Должность
                          </label>
                          <input
                            type="text"
                            value={editPositionDraft}
                            onChange={(e) => setEditPositionDraft(e.target.value)}
                            placeholder="Напр. Поставщик"
                            className={INPUT_CLASS}
                          />
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={isSavingMemberProfile || editFullNameDraft.trim().length < 2}
                          onClick={async () => {
                            setIsSavingMemberProfile(true);
                            try {
                              const ok =
                                isSelf && onUpdateMyProfile
                                  ? await onUpdateMyProfile(editFullNameDraft, editPositionDraft)
                                  : await onUpdateMember({
                                      userId: member.userId,
                                      role: member.role,
                                      siteId: member.siteId ?? null,
                                      fullName: editFullNameDraft,
                                      position: editPositionDraft,
                                      isActive: member.isActive,
                                    });
                              if (ok) setEditingProfileUserId(null);
                            } finally {
                              setIsSavingMemberProfile(false);
                            }
                          }}
                          className="ios-btn-blue inline-flex h-8 items-center gap-1 rounded-full px-3 text-xs font-semibold disabled:opacity-50"
                        >
                          {isSavingMemberProfile ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Check className="h-3 w-3" />
                          )}
                          <span>Сохранить</span>
                        </button>
                        <button
                          type="button"
                          disabled={isSavingMemberProfile}
                          onClick={() => setEditingProfileUserId(null)}
                          className="inline-flex h-8 items-center gap-1 rounded-full border border-slate-900/[0.14] bg-white px-3 text-xs font-medium text-[#334155] hover:bg-slate-100 dark:hover:bg-white/[0.14] dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7]"
                        >
                          <X className="h-3 w-3" />
                          <span>Отмена</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
            {members.length > 5 && (
              <button
                type="button"
                onClick={() => setShowAllMembers((v) => !v)}
                className="ios-pill-btn inline-flex h-9 w-full items-center justify-center rounded-full border border-slate-900/[0.12] bg-white px-4 text-xs font-semibold text-[#0F172A] transition hover:bg-slate-50 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
              >
                {showAllMembers
                  ? 'Свернуть список участников'
                  : `Показать всех участников (${members.length})`}
              </button>
            )}
          </div>
        </div>

        {/* Левая колонка: Структура компании (площадки и цехи) */}
        <div className="ios-card space-y-4 rounded-3xl p-4 sm:p-5 lg:order-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-[#0062CC] dark:text-[#64D2FF]" />
                <h3 className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                  Структура компании: {organization.name}
                </h3>
              </div>
              <p className="mt-0.5 text-xs text-[#475569] dark:text-[#CBD5E1]">
                Площадки и цехи подразделений ({activeSites.length} площ.)
              </p>
            </div>
            {isOrgAdmin && (
              <button
                type="button"
                onClick={() => setShowAddSiteForm((v) => !v)}
                className="ios-pill-btn inline-flex h-8 items-center gap-1 rounded-full border border-[#0062CC]/25 bg-[#0062CC]/10 px-3 text-xs font-semibold text-[#0062CC] dark:border-[#64D2FF]/25 dark:bg-[#0A84FF]/18 dark:text-[#64D2FF]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{showAddSiteForm ? 'Скрыть' : 'Добавить площадку'}</span>
              </button>
            )}
          </div>

          {isOrgAdmin && showAddSiteForm && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!siteName.trim() || isAddingSite) return;
                setIsAddingSite(true);
                try {
                  const ok = await onAddSite(siteName, siteCode);
                  if (ok) {
                    setSiteName('');
                    setSiteCode('');
                  }
                } finally {
                  setIsAddingSite(false);
                }
              }}
              className="space-y-2"
            >
              <div className="grid grid-cols-12 gap-2">
                <input
                  type="text"
                  value={siteName}
                  onChange={(e) => setSiteName(e.target.value)}
                  placeholder="Название (напр. Птицефабрика Гнилуша)"
                  className={`${INPUT_CLASS} col-span-8 min-w-0 sm:col-span-9`}
                />
                <input
                  type="text"
                  value={siteCode}
                  onChange={(e) => setSiteCode(e.target.value)}
                  placeholder="Код (ГН)"
                  className={`${INPUT_CLASS} col-span-4 min-w-0 font-mono uppercase sm:col-span-3`}
                />
              </div>
              <button
                type="submit"
                disabled={isAddingSite || !siteName.trim()}
                className="ios-pill-btn inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-full border border-[#0062CC]/25 bg-[#0062CC]/10 text-xs font-semibold text-[#0062CC] disabled:opacity-50 dark:border-[#64D2FF]/25 dark:bg-[#0A84FF]/18 dark:text-[#64D2FF]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Добавить площадку</span>
              </button>
            </form>
          )}

          {sites.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-slate-900/[0.12] px-3 py-4 text-center text-[13px] leading-relaxed text-[#475569] dark:border-white/[0.12] dark:text-[#CBD5E1]">
              Площадки ещё не добавлены. Администратор добавляет только нужные площадки
              компании и закрепляет за ними сотрудников.
            </p>
          ) : (
            <div className="space-y-2.5">
              {sites.map((site) => {
                const isEditingThisSite = editingSiteId === site.id;
                const siteWorkshops = workshops
                  .filter((w) => w.siteId === site.id)
                  .sort((a, b) => a.name.localeCompare(b.name, 'ru', { numeric: true, sensitivity: 'base' }));
                const workshopDraft = workshopDraftBySite[site.id] ?? '';
                return (
                  <div
                    key={site.id}
                    className={`space-y-2 rounded-2xl border border-slate-900/[0.08] bg-slate-900/[0.025] px-3 py-2.5 text-xs dark:border-white/[0.09] dark:bg-white/[0.035] ${
                      site.isArchived ? 'opacity-55' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      {isEditingThisSite ? (
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            if (!onRenameSite || isSavingSiteName) return;
                            const clean = editingSiteName.trim();
                            if (!clean) return;
                            setIsSavingSiteName(true);
                            try {
                              const ok = await onRenameSite(site.id, clean);
                              if (ok) {
                                setEditingSiteId(null);
                                setEditingSiteName('');
                              }
                            } finally {
                              setIsSavingSiteName(false);
                            }
                          }}
                          className="flex items-center gap-1.5"
                        >
                          <input
                            type="text"
                            value={editingSiteName}
                            onChange={(e) => setEditingSiteName(e.target.value)}
                            disabled={isSavingSiteName}
                            autoFocus
                            className={`${INPUT_CLASS} py-1`}
                            aria-label="Новое название площадки"
                          />
                          <button
                            type="submit"
                            disabled={isSavingSiteName || !editingSiteName.trim()}
                            title="Сохранить название"
                            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#34C759]/15 text-[#1B7A34] hover:bg-[#34C759]/25 disabled:opacity-50 dark:text-[#30D158]"
                          >
                            {isSavingSiteName ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Check className="h-3.5 w-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={isSavingSiteName}
                            onClick={() => {
                              setEditingSiteId(null);
                              setEditingSiteName('');
                            }}
                            title="Отмена"
                            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#475569] hover:bg-slate-900/[0.08] dark:text-[#CBD5E1] dark:hover:bg-white/[0.1]"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </form>
                      ) : (
                        <>
                          <div className="truncate text-[15px] font-bold text-[#1C1C1E] dark:text-[#F5F5F7]">
                            {site.name}
                          </div>
                          {site.code && (
                            <span className="mt-1 inline-block rounded-md bg-slate-900/[0.06] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[#475569] dark:bg-white/[0.08] dark:text-[#CBD5E1]">
                              {site.code}
                            </span>
                          )}
                        </>
                      )}
                    </div>

                    {isOrgAdmin && !isEditingThisSite && (
                      <div className="flex shrink-0 items-center gap-1">
                        {onRenameSite && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingSiteId(site.id);
                              setEditingSiteName(site.name);
                            }}
                            title="Переименовать площадку"
                            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[#475569] hover:bg-slate-900/[0.08] dark:text-[#CBD5E1] dark:hover:bg-white/[0.1]"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void onToggleSiteArchive(site.id, !site.isArchived)}
                          title={
                            site.isArchived
                              ? 'Восстановить площадку'
                              : 'Переместить в архив'
                          }
                          className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[#475569] hover:bg-slate-900/[0.08] dark:text-[#CBD5E1] dark:hover:bg-white/[0.1]"
                        >
                          {site.isArchived ? (
                            <ArchiveRestore className="h-3.5 w-3.5" />
                          ) : (
                            <Archive className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    )}
                    </div>

                    {(siteWorkshops.length > 0 || (isOrgAdmin && !site.isArchived && onAddWorkshop)) && (
                      <div className="space-y-1.5 border-t border-slate-900/[0.07] pt-2 dark:border-white/[0.08]">
                        {siteWorkshops.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {siteWorkshops.map((w) => {
                              const isEditingW = editingWorkshopId === w.id;
                              if (isEditingW && onRenameWorkshop) {
                                return (
                                  <form
                                    key={w.id}
                                    onSubmit={async (e) => {
                                      e.preventDefault();
                                      if (isSavingWorkshop || !editingWorkshopName.trim()) return;
                                      setIsSavingWorkshop(true);
                                      try {
                                        const ok = await onRenameWorkshop(w.id, editingWorkshopName);
                                        if (ok) {
                                          setEditingWorkshopId(null);
                                          setEditingWorkshopName('');
                                        }
                                      } finally {
                                        setIsSavingWorkshop(false);
                                      }
                                    }}
                                    className="inline-flex items-center gap-1"
                                  >
                                    <input
                                      type="text"
                                      value={editingWorkshopName}
                                      onChange={(e) => setEditingWorkshopName(e.target.value)}
                                      className="h-8 w-32 rounded-full border border-slate-900/[0.2] bg-white px-3 text-xs text-[#0F172A] dark:border-white/[0.15] dark:bg-zinc-900 dark:text-white"
                                      autoFocus
                                    />
                                    <button
                                      type="submit"
                                      disabled={isSavingWorkshop}
                                      className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#34C759]/15 text-[#1B7A34] dark:text-[#30D158]"
                                    >
                                      <Check className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingWorkshopId(null)}
                                      className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#475569] dark:text-[#CBD5E1]"
                                    >
                                      <X className="h-3.5 w-3.5" />
                                    </button>
                                  </form>
                                );
                              }
                              return (
                                <span
                                  key={w.id}
                                  className="inline-flex items-center gap-1 rounded-full border border-slate-900/[0.12] bg-white px-2.5 py-0.5 text-xs text-[#1C1C1E] dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7]"
                                >
                                  <span>{w.name}</span>
                                  {isOrgAdmin && onRenameWorkshop && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingWorkshopId(w.id);
                                        setEditingWorkshopName(w.name);
                                      }}
                                      title="Переименовать цех"
                                      className="opacity-65 hover:opacity-100"
                                    >
                                      <Pencil className="h-2.5 w-2.5" />
                                    </button>
                                  )}
                                  {isOrgAdmin && onDeleteWorkshop && (
                                    <button
                                      type="button"
                                      onClick={() => void onDeleteWorkshop(w.id)}
                                      title="Удалить цех"
                                      className="text-[#D70015] opacity-70 hover:opacity-100 dark:text-[#FF6961]"
                                    >
                                      <X className="h-3 w-3" />
                                    </button>
                                  )}
                                </span>
                              );
                            })}
                          </div>
                        )}

                        {isOrgAdmin && !site.isArchived && onAddWorkshop && (
                          <form
                            onSubmit={async (e) => {
                              e.preventDefault();
                              if (!workshopDraft.trim() || addingWorkshopSiteId === site.id) return;
                              setAddingWorkshopSiteId(site.id);
                              try {
                                const ok = await onAddWorkshop(site.id, workshopDraft);
                                if (ok) {
                                  setWorkshopDraftBySite((prev) => ({ ...prev, [site.id]: '' }));
                                }
                              } finally {
                                setAddingWorkshopSiteId(null);
                              }
                            }}
                            className="flex items-center gap-1.5"
                          >
                            <input
                              type="text"
                              value={workshopDraft}
                              onChange={(e) =>
                                setWorkshopDraftBySite((prev) => ({
                                  ...prev,
                                  [site.id]: e.target.value,
                                }))
                              }
                              placeholder="+ Цех (напр. Цех 11)"
                              className="h-8 flex-1 rounded-full border border-slate-900/[0.14] bg-white px-3 text-xs text-[#0F172A] placeholder:text-[#64748B] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                            />
                            <button
                              type="submit"
                              disabled={!workshopDraft.trim() || addingWorkshopSiteId === site.id}
                              className="ios-pill-btn inline-flex h-8 items-center gap-1 rounded-full border border-[#0062CC]/25 bg-[#0062CC]/10 px-3 text-xs font-semibold text-[#0062CC] disabled:opacity-45 dark:border-[#64D2FF]/25 dark:bg-[#0A84FF]/18 dark:text-[#64D2FF]"
                            >
                              <Plus className="h-3 w-3" />
                              <span>Цех</span>
                            </button>
                          </form>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Общий справочник поставщиков и дилеров компании */}
      {onAddSupplier && (() => {
        const primarySupplierId =
          typeof organization.settings?.primarySupplierId === 'string'
            ? organization.settings.primarySupplierId
            : '';
        const sortedSuppliers = [...suppliers].sort((a, b) => {
          if (a.id === primarySupplierId) return -1;
          if (b.id === primarySupplierId) return 1;
          return a.name.localeCompare(b.name, 'ru');
        });
        return (
        <div className="ios-card space-y-3 rounded-3xl p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Store className="h-4 w-4 text-[#0062CC] dark:text-[#64D2FF]" />
              <h3 className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                Поставщики и дилеры ({suppliers.length})
              </h3>
            </div>
            <span className="text-xs text-[#475569] dark:text-[#CBD5E1]">
              ★ Основной поставщик — резерв для новых заявок без ответственного поставщика; остальные — для запроса КП
            </span>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!supName.trim() || isAddingSupplier) return;
              setIsAddingSupplier(true);
              try {
                const ok = await onAddSupplier({
                  name: supName,
                  email: supEmail,
                  contactName: supContact,
                  phone: supPhone,
                });
                if (ok) {
                  setSupName('');
                  setSupEmail('');
                  setSupContact('');
                  setSupPhone('');
                }
              } finally {
                setIsAddingSupplier(false);
              }
            }}
            className="grid grid-cols-1 gap-2 sm:grid-cols-5"
          >
            <input
              type="text"
              value={supName}
              onChange={(e) => setSupName(e.target.value)}
              placeholder="Напр.: Агромакс"
              className={INPUT_CLASS}
            />
            <input
              type="email"
              value={supEmail}
              onChange={(e) => setSupEmail(e.target.value)}
              placeholder="E-mail (sales@agromax.ru)"
              className={INPUT_CLASS}
            />
            <input
              type="text"
              value={supContact}
              onChange={(e) => setSupContact(e.target.value)}
              placeholder="Контактное лицо"
              className={INPUT_CLASS}
            />
            <input
              type="text"
              value={supPhone}
              onChange={(e) => setSupPhone(e.target.value)}
              placeholder="Телефон"
              className={INPUT_CLASS}
            />
            <button
              type="submit"
              disabled={isAddingSupplier || !supName.trim()}
              className="ios-pill-btn inline-flex h-8 items-center justify-center gap-1.5 rounded-full border border-[#0062CC]/25 bg-[#0062CC]/10 px-3 text-xs font-semibold text-[#0062CC] disabled:opacity-50 dark:border-[#64D2FF]/25 dark:bg-[#0A84FF]/18 dark:text-[#64D2FF]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Добавить</span>
            </button>
          </form>

          {sortedSuppliers.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-slate-900/[0.12] px-3 py-4 text-center text-[13px] text-[#475569] dark:border-white/[0.12] dark:text-[#CBD5E1]">
              Добавьте постоянных поставщиков и дилеров (например, Комплекс СП, Агромакс, Топэкс),
              чтобы выбирать их в 1 клик при отправке писем и в счетах.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {sortedSuppliers.map((sup) => {
                const isPrimary = sup.id === primarySupplierId;
                const isEditingSup = editingSupplierId === sup.id;

                if (isEditingSup && onUpdateSupplier) {
                  return (
                    <form
                      key={sup.id}
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (isSavingSupplier || editSupName.trim().length < 2) return;
                        setIsSavingSupplier(true);
                        try {
                          const ok = await onUpdateSupplier(sup.id, {
                            name: editSupName,
                            email: editSupEmail,
                            contactName: editSupContact,
                            phone: editSupPhone,
                          });
                          if (ok) setEditingSupplierId(null);
                        } finally {
                          setIsSavingSupplier(false);
                        }
                      }}
                      className="space-y-2 rounded-2xl border border-[#0062CC]/30 bg-white/80 p-3 text-xs dark:border-[#0A84FF]/35 dark:bg-white/[0.05]"
                    >
                      <input
                        type="text"
                        required
                        value={editSupName}
                        onChange={(e) => setEditSupName(e.target.value)}
                        placeholder="Название фирмы"
                        className={INPUT_CLASS}
                      />
                      <input
                        type="text"
                        value={editSupContact}
                        onChange={(e) => setEditSupContact(e.target.value)}
                        placeholder="Контактное лицо"
                        className={INPUT_CLASS}
                      />
                      <input
                        type="email"
                        value={editSupEmail}
                        onChange={(e) => setEditSupEmail(e.target.value)}
                        placeholder="E-mail"
                        className={INPUT_CLASS}
                      />
                      <input
                        type="text"
                        value={editSupPhone}
                        onChange={(e) => setEditSupPhone(e.target.value)}
                        placeholder="Телефон"
                        className={INPUT_CLASS}
                      />
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingSupplierId(null)}
                          className="ios-pill-btn inline-flex h-8 items-center rounded-full border border-slate-900/[0.12] bg-white px-3 text-xs font-medium dark:border-white/[0.14] dark:bg-white/[0.08]"
                        >
                          Отмена
                        </button>
                        <button
                          type="submit"
                          disabled={isSavingSupplier || editSupName.trim().length < 2}
                          className="ios-btn-blue inline-flex h-8 items-center rounded-full px-3 text-xs font-semibold text-white disabled:opacity-50"
                        >
                          Сохранить
                        </button>
                      </div>
                    </form>
                  );
                }

                return (
                  <div
                    key={sup.id}
                    className={`flex items-start justify-between gap-2 rounded-2xl border px-3.5 py-2.5 text-xs ${
                      isPrimary
                        ? 'border-[#FF9500]/35 bg-[#FF9500]/[0.07] dark:border-[#FFD60A]/35 dark:bg-[#FFD60A]/[0.08]'
                        : 'border-slate-900/[0.08] bg-slate-900/[0.025] dark:border-white/[0.09] dark:bg-white/[0.035]'
                    }`}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                          {sup.name}
                        </span>
                        {isPrimary && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-[#FF9500]/20 px-2 py-0.5 text-[11px] font-semibold text-[#B25000] dark:bg-[#FFD60A]/20 dark:text-[#FFD60A]">
                            ★ Основной
                          </span>
                        )}
                      </div>
                      {sup.email && (
                        <button
                          type="button"
                          onClick={() => onCopyText(sup.email, `E-mail ${sup.name} скопирован`)}
                          className="block truncate font-mono text-xs text-[#0062CC] hover:underline dark:text-[#64D2FF]"
                        >
                          {sup.email}
                        </button>
                      )}
                      {(sup.contactName || sup.phone) && (
                        <div className="truncate text-xs text-[#475569] dark:text-[#CBD5E1]">
                          {[sup.contactName, sup.phone].filter(Boolean).join(' · ')}
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      {(isOrgAdmin || isPlatformAdmin) && onRenameOrganization && (
                        <button
                          type="button"
                          disabled={togglingPrimarySupplierId === sup.id}
                          onClick={async () => {
                            setTogglingPrimarySupplierId(sup.id);
                            try {
                              await onRenameOrganization(organization.id, organization.name, {
                                ...(organization.settings ?? {}),
                                primarySupplierId: isPrimary ? '' : sup.id,
                              });
                            } finally {
                              setTogglingPrimarySupplierId(null);
                            }
                          }}
                          title={
                            isPrimary
                              ? 'Снять отметку основного поставщика'
                              : 'Сделать основным поставщиком'
                          }
                          className={`inline-flex h-8 w-8 items-center justify-center rounded-full transition ${
                            isPrimary
                              ? 'bg-[#FF9500]/20 text-[#B25000] dark:bg-[#FFD60A]/20 dark:text-[#FFD60A]'
                              : 'text-[#64748B] hover:bg-slate-900/[0.06] hover:text-[#B25000] dark:text-[#94A3B8] dark:hover:bg-white/[0.1] dark:hover:text-[#FFD60A]'
                          }`}
                        >
                          <Star className={`h-3.5 w-3.5 ${isPrimary ? 'fill-current' : ''}`} />
                        </button>
                      )}
                      {onUpdateSupplier && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingSupplierId(sup.id);
                            setEditSupName(sup.name);
                            setEditSupContact(sup.contactName);
                            setEditSupEmail(sup.email);
                            setEditSupPhone(sup.phone);
                          }}
                          title="Редактировать поставщика"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#475569] hover:bg-slate-900/[0.08] dark:text-[#CBD5E1] dark:hover:bg-white/[0.1]"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {onDeleteSupplier && (
                        <button
                          type="button"
                          onClick={() => void onDeleteSupplier(sup.id)}
                          title="Удалить поставщика"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#475569] dark:text-[#CBD5E1] hover:bg-[#FF3B30]/12 hover:text-[#D70015] dark:hover:text-[#FF6961]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
        );
      })()}

      {(organization.canDelete || isPlatformAdmin) && onDeleteOrganization && (
        <div className="ios-card space-y-3 rounded-3xl border border-[#FF3B30]/20 p-4 sm:p-5 dark:border-[#FF453A]/25">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <h3 className="text-sm font-semibold text-[#D70015] dark:text-[#FF6961]">
                Удаление компании
              </h3>
              <p className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                Безвозвратно удаляет компанию «{organization.name}»,{' '}
                <strong>{requestsCount}</strong> заявок ({itemsCount} позиций), все
                прикреплённые счета PDF/Excel в облаке, площадки, цехи, каталог и ключи доступа.
              </p>
            </div>
            {!showDeleteOrgConfirm && (
              <button
                type="button"
                onClick={() => {
                  setDeleteOrgConfirmName('');
                  setShowDeleteOrgConfirm(true);
                }}
                className="ios-pill-btn inline-flex h-9 items-center gap-1.5 rounded-full border border-[#FF3B30]/30 bg-[#FF3B30]/10 px-3.5 text-xs font-semibold text-[#D70015] transition hover:bg-[#FF3B30]/15 dark:border-[#FF453A]/35 dark:bg-[#FF453A]/15 dark:text-[#FF6961]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Удалить компанию</span>
              </button>
            )}
          </div>

          {showDeleteOrgConfirm && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (isDeletingOrg) return;
                if (
                  deleteOrgConfirmName.trim().toLowerCase() !==
                  organization.name.trim().toLowerCase()
                ) {
                  return;
                }
                setIsDeletingOrg(true);
                try {
                  const ok = await onDeleteOrganization(organization.id, deleteOrgConfirmName);
                  if (ok) {
                    setShowDeleteOrgConfirm(false);
                    setDeleteOrgConfirmName('');
                  }
                } finally {
                  setIsDeletingOrg(false);
                }
              }}
              className="space-y-2.5 border-t border-slate-900/[0.08] pt-3 dark:border-white/[0.08]"
            >
              <label className="block text-xs font-medium text-[#1C1C1E] dark:text-[#F5F5F7]">
                Для подтверждения введите точное название компании:{' '}
                <span className="font-semibold">{organization.name}</span>
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={deleteOrgConfirmName}
                  onChange={(e) => setDeleteOrgConfirmName(e.target.value)}
                  placeholder={organization.name}
                  className={`${INPUT_CLASS} min-w-[220px] flex-1`}
                />
                <button
                  type="submit"
                  disabled={
                    isDeletingOrg ||
                    deleteOrgConfirmName.trim().toLowerCase() !==
                      organization.name.trim().toLowerCase()
                  }
                  className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full bg-[#FF3B30] px-4 text-xs font-semibold text-white transition hover:bg-[#D70015] disabled:opacity-45 dark:bg-[#FF453A]"
                >
                  {isDeletingOrg && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Удалить навсегда</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowDeleteOrgConfirm(false);
                    setDeleteOrgConfirmName('');
                  }}
                  className="ios-pill-btn inline-flex h-9 items-center rounded-full border border-slate-900/[0.12] bg-white px-3.5 text-xs font-medium text-[#475569] dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#CBD5E1]"
                >
                  Отмена
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </section>
  );
}
