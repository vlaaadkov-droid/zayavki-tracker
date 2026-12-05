import { useState } from 'react';
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  Building2,
  CheckCircle2,
  Copy,
  KeyRound,
  Link2,
  Loader2,
  MapPin,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { ORG_ROLE_META, ORG_ROLE_ORDER } from '../constants/organization';
import { buildInviteUrl } from '../services/organizationService';
import type {
  Organization,
  OrganizationInvite,
  OrganizationMember,
  OrganizationSite,
  OrgRole,
} from '../types/procurement';
import { formatDate } from '../utils/formatters';
import { CustomSelect } from './CustomSelect';

interface CompanyViewProps {
  isCloudAccount: boolean;
  isLoading: boolean;
  organization: Organization | null;
  membership: OrganizationMember | null;
  members: OrganizationMember[];
  sites: OrganizationSite[];
  invites: OrganizationInvite[];
  personalRequestsCount: number;
  currentUserId: string | null;
  onRefresh: () => void;
  onCreateOrganization: (
    name: string,
    fullName: string,
    position: string
  ) => Promise<boolean>;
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
  }) => Promise<boolean>;
  onDeleteInvite: (inviteId: string) => Promise<void>;
  onUpdateMember: (params: {
    userId: string;
    role: OrgRole;
    siteId?: string | null;
    fullName?: string;
    position?: string;
    isActive: boolean;
  }) => Promise<boolean>;
  onAddSite: (name: string, code: string) => Promise<boolean>;
  onToggleSiteArchive: (siteId: string, isArchived: boolean) => Promise<void>;
  onMigratePersonalRequests: (defaultSiteId?: string | null) => Promise<void>;
  onCopyText: (text: string, label: string) => void;
}

const INPUT_CLASS =
  'w-full rounded-xl border border-slate-900/[0.14] bg-white px-3 py-2 text-xs text-[#1C1C1E] placeholder:text-[#8E8E93] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:focus:border-[#0A84FF]';

export function CompanyView({
  isCloudAccount,
  isLoading,
  organization,
  membership,
  members,
  sites,
  invites,
  personalRequestsCount,
  currentUserId,
  onRefresh,
  onCreateOrganization,
  onJoinByInviteCode,
  onCreateInvite,
  onDeleteInvite,
  onUpdateMember,
  onAddSite,
  onToggleSiteArchive,
  onMigratePersonalRequests,
  onCopyText,
}: CompanyViewProps) {
  const [orgName, setOrgName] = useState('');
  const [adminFullName, setAdminFullName] = useState('');
  const [adminPosition, setAdminPosition] = useState('Руководитель / Администратор');
  const [isCreatingOrg, setIsCreatingOrg] = useState(false);

  const [joinCode, setJoinCode] = useState('');
  const [joinFullName, setJoinFullName] = useState('');
  const [joinPosition, setJoinPosition] = useState('');
  const [isJoiningOrg, setIsJoiningOrg] = useState(false);

  const [inviteRole, setInviteRole] = useState<OrgRole>('buyer');
  const [inviteSiteId, setInviteSiteId] = useState<string>('none');
  const [inviteLabel, setInviteLabel] = useState('');
  const [isCreatingInvite, setIsCreatingInvite] = useState(false);

  const [siteName, setSiteName] = useState('');
  const [siteCode, setSiteCode] = useState('');
  const [isAddingSite, setIsAddingSite] = useState(false);

  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);
  const [isMigrating, setIsMigrating] = useState(false);

  const isOrgAdmin = membership?.role === 'admin';
  const activeSites = sites.filter((s) => !s.isArchived);

  if (!isCloudAccount) {
    return (
      <section className="ios-card rounded-3xl p-8 text-center">
        <AlertCircle className="mx-auto mb-3 h-8 w-8 text-[#FF9500] dark:text-[#FFD60A]" />
        <h2 className="text-base font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
          Командная работа доступна в облачном аккаунте
        </h2>
        <p className="mx-auto mt-1.5 max-w-lg text-xs leading-relaxed text-[#6E6E73] dark:text-[#98989D]">
          Чтобы создать пространство компании, пригласить снабженцев, руководителей и
          начальников цехов по ссылкам-приглашениям и вести общий учёт по птичникам,
          войдите в облачный аккаунт.
        </p>
      </section>
    );
  }

  if (!organization) {
    return (
      <section className="space-y-4">
        <div className="ios-card rounded-3xl p-5">
          <div className="flex items-start gap-3">
            <Building2 className="mt-0.5 h-6 w-6 shrink-0 text-[#0062CC] dark:text-[#64D2FF]" />
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-[#1C1C1E] sm:text-lg dark:text-[#F5F5F7]">
                Пространство компании (0 ₽/мес)
              </h2>
              <p className="text-xs leading-relaxed text-[#6E6E73] dark:text-[#98989D]">
                Создайте рабочее пространство для вашей птицефабрики или присоединитесь к
                существующей компании по коду приглашения от администратора. Личные заявки
                можно будет перенести в компанию в один клик.
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Создание компании */}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!orgName.trim() || isCreatingOrg) return;
              setIsCreatingOrg(true);
              try {
                await onCreateOrganization(orgName, adminFullName, adminPosition);
              } finally {
                setIsCreatingOrg(false);
              }
            }}
            className="ios-card space-y-3 rounded-3xl p-5"
          >
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#0062CC] dark:text-[#64D2FF]" />
              <h3 className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                Создать компанию
              </h3>
            </div>
            <p className="text-xs text-[#6E6E73] dark:text-[#98989D]">
              Вы станете администратором: сможете приглашать сотрудников, выдавать роли и
              настраивать список птичников/цехов.
            </p>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">
                Название компании
              </label>
              <input
                type="text"
                required
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                placeholder="Например: Птицефабрика «Рассвет»"
                className={INPUT_CLASS}
              />
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">
                  Ваше имя (ФИО)
                </label>
                <input
                  type="text"
                  value={adminFullName}
                  onChange={(e) => setAdminFullName(e.target.value)}
                  placeholder="Иванов Сергей"
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">
                  Должность
                </label>
                <input
                  type="text"
                  value={adminPosition}
                  onChange={(e) => setAdminPosition(e.target.value)}
                  placeholder="Главный инженер / Админ"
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
              <span>Создать компанию и стартовые цеха</span>
            </button>
          </form>

          {/* Присоединение по коду */}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!joinCode.trim() || isJoiningOrg) return;
              setIsJoiningOrg(true);
              try {
                await onJoinByInviteCode(joinCode, joinFullName, joinPosition);
              } finally {
                setIsJoiningOrg(false);
              }
            }}
            className="ios-card space-y-3 rounded-3xl p-5"
          >
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-[#248A3D] dark:text-[#30D158]" />
              <h3 className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                Присоединиться по коду приглашения
              </h3>
            </div>
            <p className="text-xs text-[#6E6E73] dark:text-[#98989D]">
              Если руководитель или администратор уже создал компанию и прислал вам код
              вида <code className="font-mono">PTF-XXXXXX</code>, введите его здесь.
            </p>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">
                Код приглашения
              </label>
              <input
                type="text"
                required
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value)}
                placeholder="PTF-XXXXXX"
                className={`${INPUT_CLASS} font-mono uppercase`}
              />
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">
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
                <label className="mb-1 block text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">
                  Должность
                </label>
                <input
                  type="text"
                  value={joinPosition}
                  onChange={(e) => setJoinPosition(e.target.value)}
                  placeholder="Снабженец / Инженер"
                  className={INPUT_CLASS}
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isJoiningOrg || !joinCode.trim()}
              className="ios-pill-btn inline-flex h-10 w-full items-center justify-center gap-2 rounded-full border border-slate-900/[0.14] bg-white text-xs font-semibold text-[#1C1C1E] transition hover:bg-slate-100 disabled:opacity-50 dark:border-white/[0.14] dark:bg-white/[0.08] dark:text-[#F5F5F7]"
            >
              {isJoiningOrg ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <UserPlus className="h-4 w-4" />
              )}
              <span>Вступить в компанию</span>
            </button>
          </form>
        </div>
      </section>
    );
  }

  const siteOptionsForSelect = [
    { value: 'none', label: 'Без привязки (все или по заявкам)' },
    ...activeSites.map((s) => ({
      value: s.id,
      label: s.code ? `${s.name} (${s.code})` : s.name,
    })),
  ];

  return (
    <section className="space-y-5">
      {/* Шапка компании */}
      <div className="ios-card flex flex-col gap-3 rounded-3xl p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Building2 className="h-5 w-5 text-[#0062CC] dark:text-[#64D2FF]" />
            <h2 className="text-base font-semibold text-[#1C1C1E] sm:text-lg dark:text-[#F5F5F7]">
              {organization.name}
            </h2>
            {membership && (
              <span
                className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                  ORG_ROLE_META[membership.role].badgeClass
                }`}
              >
                Ваша роль: {ORG_ROLE_META[membership.role].label}
              </span>
            )}
          </div>
          <p className="text-xs text-[#6E6E73] dark:text-[#98989D]">
            Участников: {members.filter((m) => m.isActive).length} · Объектов:{' '}
            {activeSites.length} · Видимость цехов: строгая (Вариант А)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
                  : `Перенести личные заявки в компанию (${personalRequestsCount})`}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={onRefresh}
            disabled={isLoading}
            className="ios-pill-btn inline-flex h-9 items-center gap-1.5 rounded-full border border-slate-900/[0.12] bg-white px-3.5 text-xs font-medium dark:border-white/[0.12] dark:bg-white/[0.08]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Обновить</span>
          </button>
        </div>
      </div>

      {/* Приглашения (только Админ) */}
      {isOrgAdmin && (
        <div className="ios-card space-y-4 rounded-3xl p-4 sm:p-5">
          <div className="flex items-center gap-2">
            <Link2 className="h-4 w-4 text-[#0062CC] dark:text-[#64D2FF]" />
            <h3 className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
              Пригласить сотрудника в компанию
            </h3>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (isCreatingInvite) return;
              setIsCreatingInvite(true);
              try {
                const ok = await onCreateInvite({
                  role: inviteRole,
                  siteId: inviteSiteId === 'none' ? null : inviteSiteId,
                  label: inviteLabel,
                });
                if (ok) setInviteLabel('');
              } finally {
                setIsCreatingInvite(false);
              }
            }}
            className="grid grid-cols-1 gap-2.5 sm:grid-cols-4 sm:items-end"
          >
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">
                Роль сотрудника
              </label>
              <CustomSelect<OrgRole>
                value={inviteRole}
                onChange={setInviteRole}
                variant="field"
                ariaLabel="Роль для приглашения"
                options={ORG_ROLE_ORDER.map((r) => ({
                  value: r,
                  label: ORG_ROLE_META[r].label,
                }))}
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">
                Закрепить за объектом / цехом
              </label>
              <CustomSelect<string>
                value={inviteSiteId}
                onChange={setInviteSiteId}
                variant="field"
                ariaLabel="Цех для приглашения"
                options={siteOptionsForSelect}
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">
                Кому (пометка)
              </label>
              <input
                type="text"
                value={inviteLabel}
                onChange={(e) => setInviteLabel(e.target.value)}
                placeholder="Напр.: Антон (снабжение)"
                className={INPUT_CLASS}
              />
            </div>

            <button
              type="submit"
              disabled={isCreatingInvite}
              className="ios-btn-blue inline-flex h-[38px] items-center justify-center gap-1.5 rounded-full px-4 text-xs font-semibold disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Создать ссылку</span>
            </button>
          </form>

          {invites.length > 0 && (
            <div className="space-y-2 pt-1">
              <div className="text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">
                Активные приглашения ({invites.length})
              </div>
              <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                {invites.map((inv) => {
                  const invSite = sites.find((s) => s.id === inv.siteId);
                  return (
                    <div
                      key={inv.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-900/[0.08] bg-slate-900/[0.025] px-3 py-2.5 dark:border-white/[0.09] dark:bg-white/[0.035]"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-xs font-bold text-[#1C1C1E] dark:text-[#F5F5F7]">
                            {inv.code}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              ORG_ROLE_META[inv.role].badgeClass
                            }`}
                          >
                            {ORG_ROLE_META[inv.role].shortLabel}
                          </span>
                          {invSite && (
                            <span className="rounded-full bg-slate-900/[0.06] px-2 py-0.5 text-[10px] text-[#6E6E73] dark:bg-white/[0.08] dark:text-[#D1D1D6]">
                              {invSite.name}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#6E6E73] dark:text-[#98989D]">
                          {inv.label ? `${inv.label} · ` : ''}
                          Использовано: {inv.usesCount}/{inv.maxUses} · до{' '}
                          {formatDate(inv.expiresAt)}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            onCopyText(
                              buildInviteUrl(inv.code),
                              `Ссылка-приглашение ${inv.code} скопирована`
                            )
                          }
                          className="ios-pill-btn inline-flex h-8 items-center gap-1 rounded-full border border-slate-900/[0.12] bg-white px-2.5 text-[11px] font-medium dark:border-white/[0.12] dark:bg-white/[0.08]"
                        >
                          <Copy className="h-3 w-3" />
                          <span>Ссылка</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDeleteInvite(inv.id)}
                          aria-label={`Удалить приглашение ${inv.code}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#FF3B30]/20 bg-[#FF3B30]/10 text-[#D70015] dark:border-[#FF453A]/30 dark:bg-[#FF453A]/15 dark:text-[#FF6961]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Сотрудники и Птичники / Цеха */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Сотрудники */}
        <div className="ios-card space-y-3 rounded-3xl p-4 sm:p-5 lg:col-span-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-[#0062CC] dark:text-[#64D2FF]" />
              <h3 className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                Сотрудники ({members.length})
              </h3>
            </div>
            <span className="text-[11px] text-[#6E6E73] dark:text-[#98989D]">
              Вариант А: инициатор видит свой цех
            </span>
          </div>

          <div className="space-y-2.5">
            {members.map((member) => {
              const memberSite = sites.find((s) => s.id === member.siteId);
              const isSelf = member.userId === currentUserId;
              const isBusy = busyMemberId === member.userId;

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
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                          {member.fullName ||
                            (member.loginId ? `@${member.loginId}` : member.email) ||
                            'Сотрудник'}
                        </span>
                        {isSelf && (
                          <span className="rounded-full bg-[#0062CC]/12 px-2 py-0.5 text-[10px] font-semibold text-[#0062CC] dark:bg-[#0A84FF]/20 dark:text-[#64D2FF]">
                            Вы
                          </span>
                        )}
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            ORG_ROLE_META[member.role].badgeClass
                          }`}
                        >
                          {ORG_ROLE_META[member.role].label}
                        </span>
                        {!member.isActive && (
                          <span className="rounded-full bg-[#FF3B30]/15 px-2 py-0.5 text-[10px] font-semibold text-[#C41E14] dark:text-[#FF6961]">
                            Отключён
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#6E6E73] dark:text-[#98989D]">
                        {member.position && <span>{member.position}</span>}
                        {member.loginId && <span className="font-mono">@{member.loginId}</span>}
                        {member.email && <span>{member.email}</span>}
                        {memberSite && (
                          <span className="inline-flex items-center gap-1 text-[#1C1C1E] dark:text-[#E5E5EA]">
                            <MapPin className="h-3 w-3 text-[#0062CC] dark:text-[#64D2FF]" />
                            {memberSite.name}
                          </span>
                        )}
                      </div>
                    </div>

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

                        <CustomSelect<string>
                          value={member.siteId || 'none'}
                          ariaLabel={`Цех ${member.fullName}`}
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
                            { value: 'none', label: 'Без цеха' },
                            ...activeSites.map((s) => ({
                              value: s.id,
                              label: s.name,
                            })),
                          ]}
                        />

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
                            className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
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
                </div>
              );
            })}
          </div>
        </div>

        {/* Объекты / Птичники и цеха */}
        <div className="ios-card space-y-3 rounded-3xl p-4 sm:p-5">
          <div className="flex items-center gap-2">
            <MapPin className="h-4 w-4 text-[#0062CC] dark:text-[#64D2FF]" />
            <h3 className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
              Птичники и цеха ({activeSites.length})
            </h3>
          </div>

          {isOrgAdmin && (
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
              <div className="flex gap-2">
                <input
                  type="text"
                  value={siteName}
                  onChange={(e) => setSiteName(e.target.value)}
                  placeholder="Напр.: Птичник №4"
                  className={`${INPUT_CLASS} flex-1`}
                />
                <input
                  type="text"
                  value={siteCode}
                  onChange={(e) => setSiteCode(e.target.value)}
                  placeholder="Код"
                  className={`${INPUT_CLASS} w-20 font-mono uppercase`}
                />
              </div>
              <button
                type="submit"
                disabled={isAddingSite || !siteName.trim()}
                className="ios-pill-btn inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-full border border-[#0062CC]/25 bg-[#0062CC]/10 text-xs font-semibold text-[#0062CC] disabled:opacity-50 dark:border-[#64D2FF]/25 dark:bg-[#0A84FF]/18 dark:text-[#64D2FF]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Добавить объект</span>
              </button>
            </form>
          )}

          <div className="space-y-2">
            {sites.map((site) => (
              <div
                key={site.id}
                className={`flex items-center justify-between gap-2 rounded-2xl border border-slate-900/[0.08] bg-slate-900/[0.025] px-3 py-2 text-xs dark:border-white/[0.09] dark:bg-white/[0.035] ${
                  site.isArchived ? 'opacity-55' : ''
                }`}
              >
                <div className="min-w-0">
                  <div className="truncate font-medium text-[#1C1C1E] dark:text-[#F5F5F7]">
                    {site.name}
                  </div>
                  {site.code && (
                    <div className="font-mono text-[10px] text-[#8E8E93]">{site.code}</div>
                  )}
                </div>

                {isOrgAdmin && (
                  <button
                    type="button"
                    onClick={() => void onToggleSiteArchive(site.id, !site.isArchived)}
                    title={site.isArchived ? 'Восстановить объект' : 'Переместить в архив'}
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#6E6E73] hover:bg-slate-900/[0.08] dark:text-[#98989D] dark:hover:bg-white/[0.1]"
                  >
                    {site.isArchived ? (
                      <ArchiveRestore className="h-3.5 w-3.5" />
                    ) : (
                      <Archive className="h-3.5 w-3.5" />
                    )}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
