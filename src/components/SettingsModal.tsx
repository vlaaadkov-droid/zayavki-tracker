import {
  AlertCircle,
  ArrowRightLeft,
  BellOff,
  BellRing,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  Database,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  HardDrive,
  Loader2,
  LogOut,
  Mail,
  Pencil,
  Plus,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserCircle2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getAppBuildLabel } from '../utils/appUpdate';
import { CustomSelect } from './CustomSelect';
import { SetupGuideModal, type SetupGuideMode } from './SetupGuideModal';
import {
  getAliceConfig,
  hasAliceConfig,
  saveAliceConfig,
  testAliceApiKey,
} from '../services/aiEmailService';
import {
  DEFAULT_YANDEX_MAIL_FUNCTION_URL,
  detectMailProviderByEmail,
  getEmailSignature,
  getYandexMailConfig,
  hasYandexMailAutoConfig,
  MAIL_PROVIDER_ORDER,
  MAIL_PROVIDER_PRESETS,
  normalizeMailProvider,
  normalizeSmtpPort,
  normalizeYandexAppPassword,
  saveYandexMailConfig,
  testYandexMailConnection,
} from '../services/mailService';
import type { PushDiagnosticsReport } from '../services/pushService';
import type { UserCloudSettings } from '../services/userSettingsService';
import type {
  ContactRolePreset,
  EmailContact,
  MailProvider,
  SmtpPort,
  StorageMode,
  WorkspacePreferences,
} from '../types/procurement';
import {
  createContactId,
  findContactById,
  formatContactGreeting,
  formatContactOptionLabel,
  formatContactStatusName,
  getContactsList,
} from '../utils/contacts';
import {
  DEFAULT_WORKSPACE_PREFERENCES,
  getWorkspacePreferences,
  normalizeWorkspacePreferences,
} from '../utils/workspacePrefs';

const ROLE_PRESET_OPTIONS: { value: ContactRolePreset; label: string }[] = [
  { value: 'supply', label: 'Поставщикам / доставка' },
  { value: 'director', label: 'Согласование' },
  { value: 'other', label: 'Общий участник' },
];

function applyContactsToDraft(
  prev: WorkspacePreferences,
  nextContacts: EmailContact[],
  nextSupplyId = prev.supplyContactId,
  nextDirectorId = prev.directorContactId
): WorkspacePreferences {
  const safeContacts = nextContacts.length > 0 ? nextContacts : getContactsList(prev);
  const supplyContact = findContactById(safeContacts, nextSupplyId) ?? safeContacts[0];
  const directorContact =
    findContactById(safeContacts, nextDirectorId) ?? safeContacts[1] ?? safeContacts[0];

  return {
    ...prev,
    emailContacts: safeContacts,
    supplyContactId: supplyContact.id,
    directorContactId: directorContact.id,
    supplyName: formatContactStatusName(
      supplyContact,
      'supply',
      DEFAULT_WORKSPACE_PREFERENCES.supplyName
    ),
    supplyGreeting: formatContactGreeting(supplyContact),
    directorName: formatContactStatusName(
      directorContact,
      'director',
      DEFAULT_WORKSPACE_PREFERENCES.directorName
    ),
    directorGreeting: formatContactGreeting(directorContact),
  };
}

export type SettingsTab = 'ai' | 'mail' | 'profile' | 'sla' | 'storage';

interface SettingsModalProps {
  isOpen: boolean;
  initialTab: SettingsTab;
  onClose: () => void;
  storageMode: StorageMode;
  requestsCount: number;
  localBackupCount: number;
  userEmail?: string | null;
  userLoginId?: string | null;
  userFullName?: string | null;
  userPosition?: string | null;
  isInOrganization?: boolean;
  workspacePrefs?: WorkspacePreferences;
  emailSignature?: string;
  onSaveEmailSignature?: (signature: string) => Promise<void>;
  onSignOut?: () => Promise<void>;
  onSaveLoginId?: (loginId: string) => Promise<boolean>;
  onSaveMyProfile?: (fullName: string, position: string) => Promise<boolean>;
  onCopyText?: (text: string, label: string) => void;
  onCloudSettingsChange?: (patch: Partial<UserCloudSettings>) => void;
  onExportJson: () => void;
  onImportJson: (file: File) => Promise<void>;
  onMigrateLocalToSupabase: () => Promise<void>;
  onLoadDemoData: () => Promise<void>;
  onKeyChanged?: () => void;
  onNotify?: (message: string, tone?: 'info' | 'success' | 'error') => void;
  pushSupported?: boolean;
  needsIosPwaInstall?: boolean;
  isPushSubscribed?: boolean;
  isPushBusy?: boolean;
  isTestingPush?: boolean;
  pushDiagnostics?: PushDiagnosticsReport | null;
  onTogglePush?: () => Promise<void>;
  onSendTestPush?: () => Promise<void>;
  onRefreshPushDiagnostics?: () => Promise<unknown>;
  isRealAdmin?: boolean;
  adminSessionMode?: 'admin' | 'initiator' | null;
  onChangeAdminSessionMode?: (mode: 'admin' | 'initiator') => void;
  hasAppUpdate?: boolean;
  onHardRefreshApp?: () => void;
}

export function SettingsModal({
  isOpen,
  initialTab = 'profile',
  onClose,
  storageMode,
  requestsCount,
  localBackupCount,
  userEmail,
  userLoginId,
  userFullName,
  userPosition,
  isInOrganization = false,
  workspacePrefs,
  emailSignature,
  onSaveEmailSignature,
  onSignOut,
  onSaveLoginId,
  onSaveMyProfile,
  onCopyText,
  onCloudSettingsChange,
  onExportJson,
  onImportJson,
  onMigrateLocalToSupabase,
  onLoadDemoData,
  onKeyChanged,
  onNotify,
  pushSupported = false,
  needsIosPwaInstall = false,
  isPushSubscribed = false,
  isPushBusy = false,
  isTestingPush = false,
  pushDiagnostics = null,
  onTogglePush,
  onSendTestPush,
  onRefreshPushDiagnostics,
  isRealAdmin = false,
  adminSessionMode,
  onChangeAdminSessionMode,
  hasAppUpdate = false,
  onHardRefreshApp,
}: SettingsModalProps) {
interface SettingsResumeState {
  open?: boolean;
  tab?: SettingsTab;
  guideMode?: SetupGuideMode | null;
  mailProvider?: MailProvider;
  ts?: number;
}

function readSettingsResumeState(): SettingsResumeState | null {
  try {
    const raw = localStorage.getItem('procurement_settings_resume_v1');
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SettingsResumeState;
    if (parsed?.open && parsed.ts && Date.now() - parsed.ts < 30 * 60 * 1000) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

  const [activeTab, setActiveTab] = useState<SettingsTab>(
    () => readSettingsResumeState()?.tab ?? initialTab
  );

  const [aliceFolderInput, setAliceFolderInput] = useState('');
  const [aliceKeyInput, setAliceKeyInput] = useState('');
  const [hasSavedAlice, setHasSavedAlice] = useState(false);
  const [showAliceKey, setShowAliceKey] = useState(false);
  const [isTestingAlice, setIsTestingAlice] = useState(false);
  const [aliceTestResult, setAliceTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const [mailProviderInput, setMailProviderInput] = useState<MailProvider>('yandex');
  const [mailAddressInput, setMailAddressInput] = useState('');
  const [mailPasswordInput, setMailPasswordInput] = useState('');
  const [mailSmtpHostInput, setMailSmtpHostInput] = useState('smtp.yandex.ru');
  const [mailSmtpPortInput, setMailSmtpPortInput] = useState<SmtpPort>(465);
  const [mailSmtpLoginInput, setMailSmtpLoginInput] = useState('');
  const [mailSenderNameInput, setMailSenderNameInput] = useState('');
  const [mailBccSelfInput, setMailBccSelfInput] = useState(false);
  const [mailCorporateHint, setMailCorporateHint] = useState(false);
  const [mailFnUrlInput, setMailFnUrlInput] = useState('');
  const [hasSavedMail, setHasSavedMail] = useState(false);
  const [showMailPass, setShowMailPass] = useState(false);
  const [showMailAdvanced, setShowMailAdvanced] = useState(false);
  const [isTestingMail, setIsTestingMail] = useState(false);
  const [mailTestResult, setMailTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const [guideMode, setGuideMode] = useState<SetupGuideMode | null>(
    () => readSettingsResumeState()?.guideMode ?? null
  );

  const fileRef = useRef<HTMLInputElement | null>(null);
  const [storageBusy, setStorageBusy] = useState(false);

  const [prefsDraft, setPrefsDraft] = useState<WorkspacePreferences>(
    DEFAULT_WORKSPACE_PREFERENCES
  );
  const [loginIdDraft, setLoginIdDraft] = useState('');
  const [isEditingLoginId, setIsEditingLoginId] = useState(false);
  const [isSavingLoginId, setIsSavingLoginId] = useState(false);
  const [profileFullNameDraft, setProfileFullNameDraft] = useState('');
  const [profilePositionDraft, setProfilePositionDraft] = useState('');
  const [isSavingMyProfile, setIsSavingMyProfile] = useState(false);
  const [signatureInput, setSignatureInput] = useState('');
  const [isSavingSignature, setIsSavingSignature] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const resumeState = readSettingsResumeState();

    const savedAlice = getAliceConfig();
    setActiveTab(resumeState?.tab ?? initialTab);
    setAliceFolderInput(savedAlice.folderId);
    setAliceKeyInput(savedAlice.apiKey);
    setHasSavedAlice(hasAliceConfig());
    setShowAliceKey(false);
    setAliceTestResult(null);

    const savedMail = getYandexMailConfig();
    const initialEmail = savedMail.address || userEmail || '';
    const detected =
      savedMail.address || !initialEmail
        ? { provider: null, isCorporateDomain: false }
        : detectMailProviderByEmail(initialEmail);
    const initialProvider = normalizeMailProvider(
      resumeState?.mailProvider ??
        (savedMail.address ? savedMail.provider : (detected.provider ?? savedMail.provider))
    );
    const preset = MAIL_PROVIDER_PRESETS[initialProvider];
    const initialPort = normalizeSmtpPort(savedMail.smtpPort ?? preset.port);
    setMailProviderInput(initialProvider);
    setMailAddressInput(initialEmail);
    setMailPasswordInput(savedMail.appPassword);
    setMailSmtpHostInput(
      initialProvider === 'custom' ? (savedMail.smtpHost ?? '') : preset.host
    );
    setMailSmtpPortInput(initialPort);
    setMailSmtpLoginInput(savedMail.smtpLogin ?? '');
    setMailSenderNameInput(savedMail.senderName ?? '');
    setMailBccSelfInput(
      typeof savedMail.bccSelf === 'boolean' ? savedMail.bccSelf : preset.defaultBccSelf
    );
    setMailCorporateHint(Boolean(detected.isCorporateDomain && initialProvider !== 'custom'));
    setMailFnUrlInput(savedMail.functionUrl || DEFAULT_YANDEX_MAIL_FUNCTION_URL);
    setHasSavedMail(hasYandexMailAutoConfig(savedMail));
    setShowMailPass(false);
    setShowMailAdvanced(false);
    setMailTestResult(null);
    setGuideMode(resumeState?.guideMode ?? null);
    setPrefsDraft(
      normalizeWorkspacePreferences(workspacePrefs ?? getWorkspacePreferences())
    );
    setLoginIdDraft(userLoginId ?? '');
    setIsEditingLoginId(!userLoginId);
    const cleanFullName = (userFullName ?? '').trim();
    const isJustLogin = Boolean(userLoginId && cleanFullName === userLoginId);
    setProfileFullNameDraft(isJustLogin ? '' : cleanFullName);
    setProfilePositionDraft((userPosition ?? '').trim());
    setSignatureInput(emailSignature ?? getEmailSignature());
  }, [isOpen, initialTab, userLoginId, userFullName, userPosition, workspacePrefs, emailSignature, userEmail]);

  useEffect(() => {
    if (!isOpen) return;
    try {
      localStorage.setItem(
        'procurement_settings_resume_v1',
        JSON.stringify({
          open: true,
          tab: activeTab,
          guideMode,
          mailProvider: mailProviderInput,
          ts: Date.now(),
        })
      );
    } catch {
      // ignore storage errors
    }
  }, [isOpen, activeTab, guideMode, mailProviderInput]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && guideMode === null) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [guideMode, isOpen, onClose]);

  if (!isOpen) return null;

  const savedAliceFallback = getAliceConfig();
  const candidateAliceFolder = aliceFolderInput.trim() || savedAliceFallback.folderId;
  const candidateAliceKey = aliceKeyInput.trim() || savedAliceFallback.apiKey;

  const handleSaveAlice = () => {
    const trimmedKey = aliceKeyInput.trim();
    const trimmedFolder = aliceFolderInput.trim();
    saveAliceConfig({ apiKey: trimmedKey, folderId: trimmedFolder });
    const configured = Boolean(trimmedKey && trimmedFolder);
    setHasSavedAlice(configured);
    setAliceTestResult(null);
    onKeyChanged?.();
    onCloudSettingsChange?.({
      aliceApiKey: trimmedKey,
      aliceFolderId: trimmedFolder,
    });
    if (configured) {
      onNotify?.(
        userEmail
          ? 'Настройки Алисы AI сохранены и синхронизированы с аккаунтом'
          : 'Настройки Алисы AI сохранены в этом браузере',
        'success'
      );
    } else if (trimmedKey || trimmedFolder) {
      onNotify?.('Для Алисы AI заполните оба поля: Folder ID и API-ключ', 'info');
    } else {
      onNotify?.('Настройки Алисы AI удалены', 'info');
    }
  };

  const handleRemoveAlice = () => {
    saveAliceConfig({ apiKey: '', folderId: '' });
    setAliceFolderInput('');
    setAliceKeyInput('');
    setHasSavedAlice(false);
    setAliceTestResult(null);
    onKeyChanged?.();
    onCloudSettingsChange?.({ aliceApiKey: '', aliceFolderId: '' });
    onNotify?.('Настройки Алисы AI удалены', 'info');
  };

  const handleTestAlice = async () => {
    setIsTestingAlice(true);
    setAliceTestResult(null);
    try {
      await testAliceApiKey({
        apiKey: candidateAliceKey,
        folderId: candidateAliceFolder,
      });
      setAliceTestResult({
        ok: true,
        message: 'Алиса AI подключена и готова улучшать письма (без VPN)!',
      });
    } catch (err) {
      setAliceTestResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Не удалось проверить Алису AI',
      });
    } finally {
      setIsTestingAlice(false);
    }
  };

  const buildDraftMailConfig = () => {
    const preset = MAIL_PROVIDER_PRESETS[mailProviderInput];
    const address = mailAddressInput.trim().toLowerCase();
    const appPassword = normalizeYandexAppPassword(mailPasswordInput);
    const functionUrl = (mailFnUrlInput.trim() || DEFAULT_YANDEX_MAIL_FUNCTION_URL).replace(
      /\/$/,
      ''
    );
    const smtpHost =
      mailProviderInput === 'custom'
        ? mailSmtpHostInput.trim().toLowerCase()
        : preset.host;
    const smtpPort: SmtpPort =
      mailProviderInput === 'custom' ? normalizeSmtpPort(mailSmtpPortInput) : preset.port;
    const smtpSecure = mailProviderInput === 'custom' ? smtpPort === 465 : preset.secure;
    return {
      address,
      appPassword,
      functionUrl,
      provider: mailProviderInput,
      smtpHost,
      smtpPort,
      smtpSecure,
      smtpLogin: mailSmtpLoginInput.trim(),
      senderName: mailSenderNameInput.trim(),
      bccSelf: mailBccSelfInput,
    };
  };

  const handleSelectMailProvider = (nextProvider: MailProvider) => {
    const preset = MAIL_PROVIDER_PRESETS[nextProvider];
    setMailProviderInput(nextProvider);
    if (nextProvider !== 'custom') {
      setMailSmtpHostInput(preset.host);
      setMailSmtpPortInput(preset.port);
    }
    setMailBccSelfInput(preset.defaultBccSelf);
    setMailCorporateHint(false);
    if (mailTestResult) setMailTestResult(null);
  };

  const handleSaveYandexMail = () => {
    const cfg = buildDraftMailConfig();
    saveYandexMailConfig(cfg);
    setMailPasswordInput(cfg.appPassword);
    setMailFnUrlInput(cfg.functionUrl);
    const configured = hasYandexMailAutoConfig(cfg);
    setHasSavedMail(configured);
    setMailTestResult(null);
    onCloudSettingsChange?.({
      yandexMailAddress: cfg.address,
      yandexMailAppPassword: cfg.appPassword,
      yandexMailFunctionUrl: cfg.functionUrl,
      mailProvider: cfg.provider,
      mailEmail: cfg.address,
      mailSmtpHost: cfg.smtpHost,
      mailSmtpPort: cfg.smtpPort,
      mailSmtpSecure: cfg.smtpSecure,
      mailSmtpLogin: cfg.smtpLogin,
      mailAppPassword: cfg.appPassword,
      mailSenderName: cfg.senderName,
      mailBccSelf: cfg.bccSelf,
    });
    const currentSavedSig = (emailSignature ?? getEmailSignature()).trim();
    const draftSig = signatureInput.replace(/\r\n/g, '\n').trim();
    if (onSaveEmailSignature && draftSig !== currentSavedSig) {
      void onSaveEmailSignature(signatureInput);
    }
    if (configured) {
      onNotify?.(
        userEmail
          ? 'Настройки почты сохранены и синхронизированы с аккаунтом'
          : 'Настройки почты сохранены в этом браузере',
        'success'
      );
    } else if (cfg.address || cfg.appPassword) {
      onNotify?.(
        cfg.provider === 'custom' && !cfg.smtpHost
          ? 'Укажите адрес SMTP-сервера, e-mail и пароль'
          : 'Для автоотправки укажите адрес почты и пароль приложения',
        'info'
      );
    } else {
      onNotify?.('Настройки почты очищены', 'info');
    }
  };

  const handleRemoveYandexMail = () => {
    saveYandexMailConfig({
      address: '',
      appPassword: '',
      functionUrl: '',
      provider: 'yandex',
      smtpHost: 'smtp.yandex.ru',
      smtpPort: 465,
      smtpSecure: true,
      smtpLogin: '',
      senderName: '',
      bccSelf: false,
    });
    setMailProviderInput('yandex');
    setMailAddressInput(userEmail || '');
    setMailPasswordInput('');
    setMailSmtpHostInput('smtp.yandex.ru');
    setMailSmtpPortInput(465);
    setMailSmtpLoginInput('');
    setMailSenderNameInput('');
    setMailBccSelfInput(false);
    setMailFnUrlInput(DEFAULT_YANDEX_MAIL_FUNCTION_URL);
    setHasSavedMail(false);
    setMailTestResult(null);
    onCloudSettingsChange?.({
      yandexMailAddress: '',
      yandexMailAppPassword: '',
      yandexMailFunctionUrl: '',
      mailProvider: 'yandex',
      mailEmail: '',
      mailSmtpHost: 'smtp.yandex.ru',
      mailSmtpPort: 465,
      mailSmtpSecure: true,
      mailSmtpLogin: '',
      mailAppPassword: '',
      mailSenderName: '',
      mailBccSelf: false,
    });
    onNotify?.('Настройки почты удалены', 'info');
  };

  const handleTestYandexMail = async () => {
    setIsTestingMail(true);
    setMailTestResult(null);
    try {
      const msg = await testYandexMailConnection(buildDraftMailConfig(), {
        sendTestEmail: true,
      });
      setMailTestResult({ ok: true, message: msg });
    } catch (err) {
      setMailTestResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Не удалось подключиться к почтовому серверу',
      });
    } finally {
      setIsTestingMail(false);
    }
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    setStorageBusy(true);
    try {
      await onImportJson(file);
      onClose();
    } finally {
      setStorageBusy(false);
    }
  };

  const handleSaveWorkspacePrefs = () => {
    const clean = normalizeWorkspacePreferences(prefsDraft);
    setPrefsDraft(clean);
    onCloudSettingsChange?.(clean);
    onNotify?.(
      userEmail
        ? 'Настройки профиля и SLA сохранены и синхронизированы'
        : 'Настройки профиля и SLA сохранены в этом браузере',
      'success'
    );
  };

  const modalNode = (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="ios-modal-top ios-backdrop-anim fixed inset-0 z-[70] flex items-end justify-center bg-black/45 sm:items-center sm:p-4 backdrop-blur-md"
    >
      <div className="ios-sheet ios-sheet-anim flex max-h-full sm:max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl">
        <div className="flex shrink-0 items-center justify-between border-b border-slate-900/[0.1] px-4 py-3.5 sm:px-5 dark:border-white/[0.09]">
          <div className="flex min-w-0 items-center gap-2">
            <Settings className="h-4 w-4 shrink-0 text-[#0062CC] dark:text-[#64D2FF]" />
            <h2 className="truncate text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
              Настройки
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть настройки"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-900/[0.12] bg-white text-[#1C1C1E] transition hover:bg-slate-100 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="shrink-0 px-4 pt-3.5 pb-2 sm:px-5">
          <div className="grid grid-cols-2 gap-1 rounded-2xl border border-slate-900/[0.16] bg-[#CBD5E1]/60 p-1 sm:grid-cols-5 sm:rounded-full dark:border-white/[0.1] dark:bg-white/[0.07]">
            <button
              type="button"
              onClick={() => setActiveTab('profile')}
              className={`ios-pill-btn inline-flex items-center justify-center gap-1 rounded-full px-2 py-1.5 text-xs transition ${
                activeTab === 'profile'
                  ? 'bg-white font-semibold text-[#0F172A] shadow-sm dark:bg-white/[0.16] dark:text-[#F5F5F7]'
                  : 'font-medium text-[#334155] hover:text-[#0F172A] dark:text-[#CBD5E1] dark:hover:text-[#F5F5F7]'
              }`}
            >
              <UserCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>Профиль</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('sla')}
              className={`ios-pill-btn inline-flex items-center justify-center gap-1 rounded-full px-2 py-1.5 text-xs transition ${
                activeTab === 'sla'
                  ? 'bg-white font-semibold text-[#0F172A] shadow-sm dark:bg-white/[0.16] dark:text-[#F5F5F7]'
                  : 'font-medium text-[#334155] hover:text-[#0F172A] dark:text-[#CBD5E1] dark:hover:text-[#F5F5F7]'
              }`}
            >
              <Clock className="h-3.5 w-3.5 shrink-0" />
              <span>Сроки</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('mail')}
              className={`ios-pill-btn inline-flex items-center justify-center gap-1 rounded-full px-2 py-1.5 text-xs transition ${
                activeTab === 'mail'
                  ? 'bg-white font-semibold text-[#0F172A] shadow-sm dark:bg-white/[0.16] dark:text-[#F5F5F7]'
                  : 'font-medium text-[#334155] hover:text-[#0F172A] dark:text-[#CBD5E1] dark:hover:text-[#F5F5F7]'
              }`}
            >
              <Mail className="h-3.5 w-3.5 shrink-0" />
              <span>Почта</span>
              {hasSavedMail && (
                <span
                  title="Яндекс.Почта подключена"
                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#34C759] dark:bg-[#30D158]"
                />
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('ai')}
              className={`ios-pill-btn inline-flex items-center justify-center gap-1 rounded-full px-2 py-1.5 text-xs transition ${
                activeTab === 'ai'
                  ? 'bg-white font-semibold text-[#0F172A] shadow-sm dark:bg-white/[0.16] dark:text-[#F5F5F7]'
                  : 'font-medium text-[#334155] hover:text-[#0F172A] dark:text-[#CBD5E1] dark:hover:text-[#F5F5F7]'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span>Алиса AI</span>
              {hasSavedAlice && (
                <span
                  title="Ключ сохранён"
                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#34C759] dark:bg-[#30D158]"
                />
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('storage')}
              className={`ios-pill-btn col-span-2 inline-flex items-center justify-center gap-1 rounded-full px-2 py-1.5 text-xs transition sm:col-span-1 ${
                activeTab === 'storage'
                  ? 'bg-white font-semibold text-[#0F172A] shadow-sm dark:bg-white/[0.16] dark:text-[#F5F5F7]'
                  : 'font-medium text-[#334155] hover:text-[#0F172A] dark:text-[#CBD5E1] dark:hover:text-[#F5F5F7]'
              }`}
            >
              {storageMode === 'supabase' ? (
                <Database className="h-3.5 w-3.5 shrink-0 text-[#34C759] dark:text-[#30D158]" />
              ) : (
                <HardDrive className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>Резервная копия</span>
              {storageMode === 'supabase' && localBackupCount > 0 && (
                <span
                  title={`Есть ${localBackupCount} локальных заявок для переноса`}
                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#007AFF] dark:bg-[#0A84FF]"
                />
              )}
            </button>
          </div>
        </div>

        <div className="safe-bottom-lg min-h-0 flex-1 space-y-3.5 overflow-y-auto px-4 pt-2 text-[13px] sm:px-5">
          {activeTab === 'ai' ? (
            <>
              <div className="ios-card rounded-2xl p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                    Алиса AI (Яндекс, без VPN)
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                      hasSavedAlice
                        ? 'bg-[#34C759]/15 text-[#1B7A34] dark:bg-[#30D158]/20 dark:text-[#30D158]'
                        : 'bg-slate-900/[0.07] text-[#475569] dark:bg-white/[0.1] dark:text-[#CBD5E1]'
                    }`}
                  >
                    {hasSavedAlice ? 'Подключена' : 'Не настроена'}
                  </span>
                </div>

                <p className="mt-1.5 flex items-start gap-1.5 text-[13px] leading-relaxed text-[#475569] dark:text-[#CBD5E1]">
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#34C759] dark:text-[#30D158]" />
                  <span>
                    Официальная модель Яндекса (<code className="font-mono">aliceai-llm</code>) — работает без VPN.
                    Каждый пользователь указывает собственный <strong className="text-[#0F172A] dark:text-[#F5F5F7]">Folder ID</strong> и <strong className="text-[#0F172A] dark:text-[#F5F5F7]">API-ключ</strong>: запросы оплачиваются строго с вашего личного баланса Yandex Cloud.{' '}
                    {userEmail
                      ? 'Ключи хранятся в облаке и доступны только вашему аккаунту.'
                      : 'Ключи хранятся только локально в этом браузере.'}
                  </span>
                </p>

                <div className="mt-3 space-y-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1]">
                      Folder ID (Идентификатор каталога)
                    </label>
                    <input
                      type="text"
                      value={aliceFolderInput}
                      onChange={(e) => {
                        setAliceFolderInput(e.target.value);
                        if (aliceTestResult) setAliceTestResult(null);
                      }}
                      placeholder="b1g..."
                      autoComplete="off"
                      spellCheck={false}
                      aria-label="Folder ID Yandex Cloud"
                      className="w-full rounded-xl border border-slate-900/[0.2] bg-white px-3 py-2 font-mono text-[13px] text-[#0F172A] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:focus:border-[#0066D6]"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1]">
                      API-ключ Yandex Cloud
                    </label>
                    <div className="relative">
                      <input
                        type={showAliceKey ? 'text' : 'password'}
                        name="alice_api_key"
                        value={aliceKeyInput}
                        onChange={(e) => {
                          setAliceKeyInput(e.target.value);
                          if (aliceTestResult) setAliceTestResult(null);
                        }}
                        placeholder="AQVN..."
                        autoComplete="new-password"
                        spellCheck={false}
                        aria-label="API-ключ Yandex Cloud"
                        className="w-full rounded-xl border border-slate-900/[0.2] bg-white py-2 pr-10 pl-3 font-mono text-[13px] text-[#0F172A] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:focus:border-[#0066D6]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowAliceKey((v) => !v)}
                        aria-label={showAliceKey ? 'Скрыть ключ Алисы AI' : 'Показать ключ Алисы AI'}
                        title={showAliceKey ? 'Скрыть ключ' : 'Показать ключ'}
                        className="absolute top-1/2 right-2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-[#475569] hover:bg-slate-900/[0.06] hover:text-[#1C1C1E] dark:text-[#CBD5E1] dark:hover:bg-white/[0.1] dark:hover:text-[#F5F5F7]"
                      >
                        {showAliceKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSaveAlice}
                    className="ios-btn-blue inline-flex h-8 items-center justify-center gap-1.5 rounded-full px-3.5 text-xs"
                  >
                    <span>Сохранить</span>
                  </button>

                  <button
                    type="button"
                    disabled={isTestingAlice || (!candidateAliceKey && !candidateAliceFolder)}
                    onClick={() => void handleTestAlice()}
                    className="ios-pill-btn inline-flex h-8 items-center justify-center gap-1.5 rounded-full border border-slate-900/[0.14] bg-white px-3.5 text-xs font-medium text-[#1C1C1E] transition hover:bg-slate-100 disabled:opacity-50 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
                  >
                    {isTestingAlice && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>{isTestingAlice ? 'Проверяем...' : 'Проверить ключ'}</span>
                  </button>

                  {hasSavedAlice && (
                    <button
                      type="button"
                      onClick={handleRemoveAlice}
                      className="ios-pill-btn inline-flex h-8 items-center justify-center gap-1 rounded-full border border-[#FF3B30]/25 bg-[#FF3B30]/10 px-3 text-xs font-medium text-[#D70015] transition hover:bg-[#FF3B30]/15 dark:border-[#FF453A]/30 dark:bg-[#FF453A]/15 dark:text-[#FF6961]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Удалить</span>
                    </button>
                  )}
                </div>

                {aliceTestResult && (
                  <div
                    className={`mt-3 flex items-start gap-2 rounded-2xl border px-3 py-2.5 text-xs ${
                      aliceTestResult.ok
                        ? 'border-[#34C759]/30 bg-[#34C759]/10 text-[#1B7A34] dark:border-[#30D158]/30 dark:bg-[#30D158]/15 dark:text-[#30D158]'
                        : 'border-[#FF3B30]/25 bg-[#FF3B30]/10 text-[#D70015] dark:border-[#FF453A]/30 dark:bg-[#FF453A]/15 dark:text-[#FF6961]'
                    }`}
                  >
                    {aliceTestResult.ok ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                    ) : (
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    )}
                    <span>{aliceTestResult.message}</span>
                  </div>
                )}

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-900/[0.08] pt-3 dark:border-white/[0.08]">
                  <ol className="list-decimal space-y-1 pl-4 text-xs leading-relaxed text-[#475569] dark:text-[#CBD5E1]">
                    <li>В своём Yandex Cloud создайте каталог и сервисный аккаунт с ролью <code className="font-mono">ai.languageModels.user</code>.</li>
                    <li>Выпустите API-ключ для этого сервисного аккаунта.</li>
                    <li>Укажите свои <strong className="text-[#1C1C1E] dark:text-[#F5F5F7]">Folder ID</strong> и <strong className="text-[#1C1C1E] dark:text-[#F5F5F7]">API-ключ</strong> выше и нажмите <strong className="text-[#1C1C1E] dark:text-[#F5F5F7]">«Сохранить»</strong>.</li>
                  </ol>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setGuideMode('alice')}
                      className="ios-pill-btn inline-flex max-w-full items-center gap-1.5 rounded-2xl border border-[#0062CC]/25 bg-[#0062CC]/10 px-3 py-1.5 text-left text-xs font-semibold text-[#0062CC] hover:bg-[#0062CC]/15 sm:rounded-full dark:border-[#64D2FF]/25 dark:bg-[#0A84FF]/18 dark:text-[#64D2FF]"
                    >
                      <BookOpen className="h-3.5 w-3.5 shrink-0" />
                      <span>Полная инструкция для новичков</span>
                    </button>
                    <a
                      href="https://console.yandex.cloud/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="ios-pill-btn inline-flex shrink-0 items-center gap-1 rounded-full border border-slate-900/[0.12] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1C1C1E] hover:bg-slate-100 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
                    >
                      <span>Yandex Cloud</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>
              </div>
            </>
          ) : activeTab === 'mail' ? (
            <>
              <div className="ios-card rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                    Почта (отправка заявок и вложений)
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                      hasSavedMail
                        ? 'bg-[#34C759]/15 text-[#1B7A34] dark:bg-[#30D158]/20 dark:text-[#30D158]'
                        : 'bg-slate-100 text-[#475569] dark:bg-white/[0.1] dark:text-[#CBD5E1]'
                    }`}
                  >
                    {hasSavedMail ? 'Автоотправка подключена' : 'Через веб-почту (базовый)'}
                  </span>
                </div>

                <p className="text-[13px] leading-relaxed text-[#475569] dark:text-[#CBD5E1]">
                  Подключите рабочую почту (<strong className="text-[#0F172A] dark:text-[#F5F5F7]">Яндекс, Mail.ru, Gmail, Rambler</strong> или свой корпоративный SMTP-сервер), чтобы отправлять письма с вложениями прямо с сайта.
                </p>

                <div className="space-y-2.5">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1]">
                      Почтовый провайдер
                    </label>
                    <CustomSelect<MailProvider>
                      value={mailProviderInput}
                      onChange={handleSelectMailProvider}
                      variant="field"
                      ariaLabel="Почтовый провайдер"
                      options={MAIL_PROVIDER_ORDER.map((id) => ({
                        value: id,
                        label: MAIL_PROVIDER_PRESETS[id].label,
                      }))}
                    />
                    {mailProviderInput !== 'custom' && (
                      <div className="mt-1 font-mono text-xs text-[#64748B] dark:text-[#94A3B8]">
                        {MAIL_PROVIDER_PRESETS[mailProviderInput].host} · порт{' '}
                        {MAIL_PROVIDER_PRESETS[mailProviderInput].port}{' '}
                        {MAIL_PROVIDER_PRESETS[mailProviderInput].secure ? 'SSL' : 'STARTTLS'}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setGuideMode(
                          mailProviderInput === 'yandex' ? 'yandex_mail' : mailProviderInput
                        )
                      }
                      className="ios-pill-btn inline-flex max-w-full items-center gap-2 rounded-2xl border border-[#0062CC]/25 bg-[#0062CC]/10 px-3 py-2 text-left text-xs font-semibold leading-snug text-[#0062CC] hover:bg-[#0062CC]/15 sm:rounded-full sm:py-1.5 dark:border-[#64D2FF]/25 dark:bg-[#0A84FF]/18 dark:text-[#64D2FF]"
                    >
                      <BookOpen className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        Пошаговая инструкция: как подключить{' '}
                        {mailProviderInput === 'yandex'
                          ? 'Яндекс.Почту'
                          : MAIL_PROVIDER_PRESETS[mailProviderInput].label}{' '}
                        с первого раза
                      </span>
                    </button>
                    {MAIL_PROVIDER_PRESETS[mailProviderInput].appPasswordUrl && (
                      <a
                        href={MAIL_PROVIDER_PRESETS[mailProviderInput].appPasswordUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-full border border-slate-900/[0.12] bg-white px-3 py-1.5 text-xs font-medium text-[#0062CC] hover:bg-slate-50 dark:border-white/[0.12] dark:bg-white/[0.06] dark:text-[#64D2FF] dark:hover:bg-white/[0.12]"
                      >
                        <span>Получить пароль</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1]">
                      Адрес электронной почты (От кого)
                    </label>
                    <input
                      type="email"
                      value={mailAddressInput}
                      onChange={(e) => {
                        const nextEmail = e.target.value;
                        setMailAddressInput(nextEmail);
                        const detected = detectMailProviderByEmail(nextEmail);
                        if (detected.provider && detected.provider !== mailProviderInput) {
                          const p = MAIL_PROVIDER_PRESETS[detected.provider];
                          setMailProviderInput(detected.provider);
                          setMailSmtpHostInput(p.host);
                          setMailSmtpPortInput(p.port);
                          setMailBccSelfInput(p.defaultBccSelf);
                        }
                        setMailCorporateHint(
                          Boolean(detected.isCorporateDomain && mailProviderInput !== 'custom')
                        );
                        if (mailTestResult) setMailTestResult(null);
                      }}
                      placeholder="name@company.ru"
                      className="w-full rounded-xl border border-slate-900/[0.2] bg-white px-3 py-2 text-[13px] text-[#0F172A] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:focus:border-[#0066D6]"
                    />
                    {mailCorporateHint && (
                      <p className="mt-1 text-xs text-[#475569] dark:text-[#CBD5E1]">
                        Корпоративный домен: если почта размещена на Яндекс 360 или VK WorkMail — выберите нужный пресет выше, иначе выберите «Свой SMTP-сервер».
                      </p>
                    )}
                  </div>

                  {mailProviderInput === 'custom' && (
                    <div className="grid grid-cols-1 gap-2.5 rounded-2xl border border-slate-900/[0.08] bg-slate-900/[0.025] p-3 sm:grid-cols-3 dark:border-white/[0.08] dark:bg-white/[0.03]">
                      <div className="sm:col-span-2">
                        <label className="mb-1 block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1]">
                          Адрес SMTP-сервера
                        </label>
                        <input
                          type="text"
                          value={mailSmtpHostInput}
                          onChange={(e) => {
                            setMailSmtpHostInput(e.target.value);
                            if (mailTestResult) setMailTestResult(null);
                          }}
                          placeholder="mail.company.ru"
                          spellCheck={false}
                          className="w-full rounded-xl border border-slate-900/[0.2] bg-white px-3 py-2 font-mono text-[13px] text-[#0F172A] placeholder:text-[#64748B] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1]">
                          Порт
                        </label>
                        <CustomSelect<string>
                          value={String(mailSmtpPortInput)}
                          onChange={(v) => {
                            const nextPort = normalizeSmtpPort(v);
                            setMailSmtpPortInput(nextPort);
                            if (mailTestResult) setMailTestResult(null);
                          }}
                          variant="field"
                          ariaLabel="SMTP-порт"
                          options={[
                            { value: '465', label: '465 (SSL)' },
                            { value: '587', label: '587 (STARTTLS)' },
                            { value: '2525', label: '2525 (STARTTLS)' },
                          ]}
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <label className="mb-1 block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1]">
                          Логин SMTP (опционально, если отличается от e-mail)
                        </label>
                        <input
                          type="text"
                          value={mailSmtpLoginInput}
                          onChange={(e) => {
                            setMailSmtpLoginInput(e.target.value);
                            if (mailTestResult) setMailTestResult(null);
                          }}
                          placeholder="Оставьте пустым, если совпадает с e-mail"
                          spellCheck={false}
                          className="w-full rounded-xl border border-slate-900/[0.2] bg-white px-3 py-2 text-[13px] text-[#0F172A] placeholder:text-[#64748B] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                        />
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1]">
                      Пароль приложения {mailProviderInput === 'custom' ? 'или SMTP-пароль' : ''}
                    </label>
                    <div className="relative">
                      <input
                        type={showMailPass ? 'text' : 'password'}
                        name="yandex_mail_app_password"
                        value={mailPasswordInput}
                        onChange={(e) => {
                          setMailPasswordInput(e.target.value);
                          if (mailTestResult) setMailTestResult(null);
                        }}
                        placeholder="abcd..."
                        autoComplete="new-password"
                        spellCheck={false}
                        className="w-full rounded-xl border border-slate-900/[0.2] bg-white py-2 pr-10 pl-3 font-mono text-[13px] text-[#0F172A] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:focus:border-[#0066D6]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowMailPass((v) => !v)}
                        aria-label={showMailPass ? 'Скрыть пароль' : 'Показать пароль'}
                        className="absolute top-1/2 right-2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-[#475569] hover:bg-slate-900/[0.06] hover:text-[#1C1C1E] dark:text-[#CBD5E1] dark:hover:bg-white/[0.1]"
                      >
                        {showMailPass ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:items-end">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1]">
                        Имя отправителя (опционально)
                      </label>
                      <input
                        type="text"
                        value={mailSenderNameInput}
                        onChange={(e) => setMailSenderNameInput(e.target.value)}
                        placeholder="Отдел закупок"
                        className="w-full rounded-xl border border-slate-900/[0.2] bg-white px-3 py-2 text-[13px] text-[#0F172A] placeholder:text-[#64748B] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                      />
                    </div>
                    <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-900/[0.08] bg-slate-900/[0.025] px-3 py-2 text-xs text-[#334155] dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-[#CBD5E1]">
                      <input
                        type="checkbox"
                        checked={mailBccSelfInput}
                        onChange={(e) => setMailBccSelfInput(e.target.checked)}
                        className="mt-0.5 h-4 w-4 shrink-0 rounded accent-[#007AFF]"
                      />
                      <span className="min-w-0">
                        <span className="block font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                          Дублировать письмо мне на почту
                        </span>
                        <span className="mt-0.5 block text-[11px] leading-snug text-[#475569] dark:text-[#CBD5E1]">
                          Отправит копию на ваш email, чтобы письмо сохранилось у вас в почте
                        </span>
                      </span>
                    </label>
                  </div>

                  <div className="pt-0.5">
                    <button
                      type="button"
                      onClick={() => setShowMailAdvanced((prev) => !prev)}
                      aria-expanded={showMailAdvanced}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#475569] transition hover:text-[#1C1C1E] dark:text-[#CBD5E1] dark:hover:text-[#F5F5F7]"
                    >
                      <ChevronDown
                        className={`h-3.5 w-3.5 transition-transform ${showMailAdvanced ? 'rotate-180' : ''}`}
                      />
                      <span>Дополнительные настройки сервера отправки</span>
                    </button>

                    {showMailAdvanced && (
                      <div className="mt-2 space-y-2 rounded-xl border border-slate-900/[0.08] bg-slate-900/[0.025] p-3 dark:border-white/[0.08] dark:bg-white/[0.03]">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                            URL функции Yandex Cloud (уже подключён по умолчанию)
                          </label>
                          {mailFnUrlInput.trim() !== DEFAULT_YANDEX_MAIL_FUNCTION_URL && (
                            <button
                              type="button"
                              onClick={() => {
                                setMailFnUrlInput(DEFAULT_YANDEX_MAIL_FUNCTION_URL);
                                if (mailTestResult) setMailTestResult(null);
                              }}
                              className="text-xs font-medium text-[#0062CC] hover:underline dark:text-[#64D2FF]"
                            >
                              Вернуть по умолчанию
                            </button>
                          )}
                        </div>
                        <input
                          type="url"
                          value={mailFnUrlInput}
                          onChange={(e) => {
                            setMailFnUrlInput(e.target.value);
                            if (mailTestResult) setMailTestResult(null);
                          }}
                          placeholder={DEFAULT_YANDEX_MAIL_FUNCTION_URL}
                          spellCheck={false}
                          className="w-full rounded-xl border border-slate-900/[0.14] bg-white px-3 py-2 font-mono text-[13px] text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:focus:border-[#0066D6]"
                        />
                        <p className="text-[13px] leading-relaxed text-[#475569] dark:text-[#CBD5E1]">
                          Общий бесплатный шлюз уже настроен для всей компании — менять это поле обычно не нужно.
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSaveYandexMail}
                    className="ios-btn-blue inline-flex h-8 items-center justify-center gap-1.5 rounded-full px-3.5 text-xs"
                  >
                    <span>Сохранить</span>
                  </button>

                  <button
                    type="button"
                    disabled={
                      isTestingMail ||
                      !mailAddressInput.trim() ||
                      !mailPasswordInput.trim() ||
                      (mailProviderInput === 'custom' && !mailSmtpHostInput.trim()) ||
                      !(mailFnUrlInput.trim() || DEFAULT_YANDEX_MAIL_FUNCTION_URL)
                    }
                    onClick={() => void handleTestYandexMail()}
                    className="ios-pill-btn inline-flex h-8 items-center justify-center gap-1.5 rounded-full border border-slate-900/[0.14] bg-white px-3.5 text-xs font-medium text-[#1C1C1E] transition hover:bg-slate-100 disabled:opacity-50 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
                  >
                    {isTestingMail && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>{isTestingMail ? 'Отправляем тест...' : 'Проверить и отправить тест себе'}</span>
                  </button>

                  {hasSavedMail && (
                    <button
                      type="button"
                      onClick={handleRemoveYandexMail}
                      className="ios-pill-btn inline-flex h-8 items-center justify-center gap-1 rounded-full border border-[#FF3B30]/25 bg-[#FF3B30]/10 px-3 text-xs font-medium text-[#D70015] transition hover:bg-[#FF3B30]/15 dark:border-[#FF453A]/30 dark:bg-[#FF453A]/15 dark:text-[#FF6961]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Удалить</span>
                    </button>
                  )}
                </div>

                {mailTestResult && (
                  <div
                    className={`flex items-start gap-2 rounded-2xl border px-3 py-2.5 text-xs ${
                      mailTestResult.ok
                        ? 'border-[#34C759]/30 bg-[#34C759]/10 text-[#1B7A34] dark:border-[#30D158]/30 dark:bg-[#30D158]/15 dark:text-[#30D158]'
                        : 'border-[#FF3B30]/25 bg-[#FF3B30]/10 text-[#D70015] dark:border-[#FF453A]/30 dark:bg-[#FF453A]/15 dark:text-[#FF6961]'
                    }`}
                  >
                    {mailTestResult.ok ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                    ) : (
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    )}
                    <span>{mailTestResult.message}</span>
                  </div>
                )}
              </div>

              {/* Личная подпись пользователя к письмам */}
              <div className="ios-card rounded-2xl p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                    Личная подпись к письмам
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                      signatureInput.trim()
                        ? 'bg-[#34C759]/15 text-[#1B7A34] dark:bg-[#30D158]/20 dark:text-[#30D158]'
                        : 'bg-slate-100 text-[#475569] dark:bg-white/[0.1] dark:text-[#CBD5E1]'
                    }`}
                  >
                    {signatureInput.trim() ? 'Настроена' : 'Не задана'}
                  </span>
                </div>

                <p className="text-[13px] leading-relaxed text-[#475569] dark:text-[#CBD5E1]">
                  Укажите индивидуальную подпись для вашего аккаунта — она будет автоматически подставляться в конец отправляемых писем (её можно отключить перед отправкой).
                </p>

                <textarea
                  rows={5}
                  value={signatureInput}
                  onChange={(e) => setSignatureInput(e.target.value)}
                  placeholder={`--\nС уважением,\nИнженер КИПиА\nООО «Компания»\nФамилия Имя Отчество\nМоб. телефон +7...`}
                  className="w-full rounded-xl border border-slate-900/[0.2] bg-white px-3 py-2 text-[13px] leading-relaxed text-[#0F172A] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:focus:border-[#0066D6]"
                />

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isSavingSignature || !onSaveEmailSignature}
                    onClick={async () => {
                      if (!onSaveEmailSignature) return;
                      setIsSavingSignature(true);
                      try {
                        await onSaveEmailSignature(signatureInput);
                      } finally {
                        setIsSavingSignature(false);
                      }
                    }}
                    className="ios-btn-blue inline-flex h-8 items-center justify-center gap-1.5 rounded-full px-3.5 text-xs disabled:opacity-50"
                  >
                    {isSavingSignature && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>Сохранить подпись</span>
                  </button>

                  {signatureInput.trim() && (
                    <button
                      type="button"
                      disabled={isSavingSignature || !onSaveEmailSignature}
                      onClick={async () => {
                        setSignatureInput('');
                        if (!onSaveEmailSignature) return;
                        setIsSavingSignature(true);
                        try {
                          await onSaveEmailSignature('');
                        } finally {
                          setIsSavingSignature(false);
                        }
                      }}
                      className="ios-pill-btn inline-flex h-8 items-center justify-center gap-1 rounded-full border border-[#FF3B30]/25 bg-[#FF3B30]/10 px-3 text-xs font-medium text-[#D70015] transition hover:bg-[#FF3B30]/15 dark:border-[#FF453A]/30 dark:bg-[#FF453A]/15 dark:text-[#FF6961]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Очистить</span>
                    </button>
                  )}
                </div>
              </div>
            </>
          ) : activeTab === 'profile' ? (
            <>
              {userEmail && (() => {
                const cleanAccFullName = (userFullName ?? '').trim();
                const hasRealFullName = Boolean(
                  cleanAccFullName && cleanAccFullName !== userLoginId
                );
                const cleanAccPosition = (userPosition ?? '').trim();
                return (
                  <div className="ios-card space-y-2.5 rounded-2xl px-3.5 py-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <UserCircle2 className="h-5 w-5 shrink-0 text-[#0062CC] dark:text-[#64D2FF]" />
                        <div className="min-w-0">
                          {hasRealFullName && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                                {cleanAccFullName}
                              </span>
                              {cleanAccPosition && (
                                <span className="truncate text-xs text-[#475569] dark:text-[#CBD5E1]">
                                  · {cleanAccPosition}
                                </span>
                              )}
                            </div>
                          )}
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`truncate ${
                                hasRealFullName
                                  ? 'text-xs text-[#475569] dark:text-[#CBD5E1]'
                                  : 'font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]'
                              }`}
                            >
                              {userEmail}
                            </span>
                            {userLoginId && !isEditingLoginId && (
                              <button
                                type="button"
                                onClick={() =>
                                  onCopyText?.(userLoginId, `Логин @${userLoginId} скопирован`)
                                }
                                title="Нажмите, чтобы скопировать короткий логин"
                                className="inline-flex items-center gap-1 rounded-full bg-[#0062CC]/12 px-2 py-0.5 font-mono text-xs font-semibold text-[#0062CC] transition hover:bg-[#0062CC]/20 dark:bg-[#0A84FF]/20 dark:text-[#64D2FF]"
                              >
                                <span>@{userLoginId}</span>
                                {onCopyText && <Copy className="h-2.5 w-2.5" />}
                              </button>
                            )}
                            {userLoginId && !isEditingLoginId && onSaveLoginId && (
                              <button
                                type="button"
                                onClick={() => {
                                  setLoginIdDraft(userLoginId);
                                  setIsEditingLoginId(true);
                                }}
                                title="Изменить короткий логин"
                                className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[#475569] hover:bg-slate-900/[0.08] hover:text-[#1C1C1E] dark:text-[#CBD5E1] dark:hover:bg-white/[0.12] dark:hover:text-white"
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                          <div className="text-xs text-[#1B7A34] dark:text-[#30D158]">
                            Синхронизация аккаунта активна
                          </div>
                        </div>
                      </div>
                      {onSignOut && (
                        <button
                          type="button"
                          onClick={() => void onSignOut()}
                          className="inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-full border border-[#FF3B30]/25 bg-[#FF3B30]/10 px-3 text-xs font-medium leading-none text-[#D70015] transition hover:bg-[#FF3B30]/15 dark:border-[#FF453A]/30 dark:bg-[#FF453A]/15 dark:text-[#FF6961]"
                        >
                          <LogOut className="h-3.5 w-3.5" />
                          <span>Выйти</span>
                        </button>
                      )}
                    </div>

                    {isRealAdmin && onChangeAdminSessionMode && (
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-900/[0.07] pt-2.5 dark:border-white/[0.08]">
                        <span className="text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                          Режим сессии:
                        </span>
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onChangeAdminSessionMode('admin')}
                            className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                              (adminSessionMode ?? 'admin') === 'admin'
                                ? 'bg-[#0062CC] text-white shadow-xs dark:bg-[#0A84FF]'
                                : 'border border-slate-900/[0.12] bg-white text-[#475569] hover:bg-slate-50 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#CBD5E1] dark:hover:bg-white/[0.14]'
                            }`}
                          >
                            Администратор
                          </button>
                          <button
                            type="button"
                            onClick={() => onChangeAdminSessionMode('initiator')}
                            className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                              adminSessionMode === 'initiator'
                                ? 'bg-emerald-600 text-white shadow-xs dark:bg-emerald-500'
                                : 'border border-slate-900/[0.12] bg-white text-[#475569] hover:bg-slate-50 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#CBD5E1] dark:hover:bg-white/[0.14]'
                            }`}
                          >
                            Только Инженер
                          </button>
                        </div>
                      </div>
                    )}

                    {onSaveLoginId && (isEditingLoginId || !userLoginId) && (
                      <div className="flex flex-wrap items-center gap-2 border-t border-slate-900/[0.07] pt-2.5 dark:border-white/[0.08]">
                        <div className="relative min-w-[180px] flex-1">
                          <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                            @
                          </span>
                          <input
                            type="text"
                            value={loginIdDraft}
                            onChange={(e) => setLoginIdDraft(e.target.value)}
                            spellCheck={false}
                            placeholder="Короткий логин (напр. ivanov_s)"
                            className="w-full rounded-xl border border-slate-900/[0.14] bg-white py-1.5 pr-3 pl-7 font-mono text-[13px] text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                          />
                        </div>
                        <button
                          type="button"
                          disabled={isSavingLoginId || !loginIdDraft.trim()}
                          onClick={async () => {
                            setIsSavingLoginId(true);
                            try {
                              const ok = await onSaveLoginId(loginIdDraft);
                              if (ok) setIsEditingLoginId(false);
                            } finally {
                              setIsSavingLoginId(false);
                            }
                          }}
                          className="ios-btn-blue inline-flex h-8 items-center gap-1 rounded-full px-3 text-xs font-semibold disabled:opacity-50"
                        >
                          {isSavingLoginId && <Loader2 className="h-3 w-3 animate-spin" />}
                          <span>Сохранить логин</span>
                        </button>
                        {userLoginId && (
                          <button
                            type="button"
                            onClick={() => {
                              setLoginIdDraft(userLoginId);
                              setIsEditingLoginId(false);
                            }}
                            className="text-xs font-medium text-[#475569] hover:text-[#1C1C1E] dark:text-[#CBD5E1] dark:hover:text-white"
                          >
                            Отмена
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

              {userEmail && onSaveMyProfile && (
                <div className="ios-card rounded-2xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                      Моё имя и должность
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                        (userFullName ?? '').trim() &&
                        (userFullName ?? '').trim() !== userLoginId
                          ? 'bg-[#34C759]/15 text-[#1B7A34] dark:bg-[#30D158]/20 dark:text-[#30D158]'
                          : 'bg-[#FF9500]/15 text-[#9A5200] dark:bg-[#FF9F0A]/20 dark:text-[#FFD60A]'
                      }`}
                    >
                      {(userFullName ?? '').trim() &&
                      (userFullName ?? '').trim() !== userLoginId
                        ? 'Заполнено'
                        : 'Не указано'}
                    </span>
                  </div>

                  <p className="text-[13px] leading-relaxed text-[#475569] dark:text-[#CBD5E1]">
                    Укажите фамилию, имя и должность — коллеги будут видеть их вместо логина в заявках, списке сотрудников и обращениях писем.
                  </p>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1]">
                        Фамилия, имя, отчество (ФИО) *
                      </label>
                      <input
                        type="text"
                        value={profileFullNameDraft}
                        onChange={(e) => setProfileFullNameDraft(e.target.value)}
                        placeholder="Иванов Сергей Александрович"
                        className="w-full rounded-xl border border-slate-900/[0.2] bg-white px-3 py-2 text-[13px] text-[#0F172A] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1]">
                        Должность
                      </label>
                      <input
                        type="text"
                        value={profilePositionDraft}
                        onChange={(e) => setProfilePositionDraft(e.target.value)}
                        placeholder="Напр. Поставщик / Инженер КИПиА"
                        className="w-full rounded-xl border border-slate-900/[0.2] bg-white px-3 py-2 text-[13px] text-[#0F172A] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isSavingMyProfile || profileFullNameDraft.trim().length < 2}
                      onClick={async () => {
                        setIsSavingMyProfile(true);
                        try {
                          await onSaveMyProfile(profileFullNameDraft, profilePositionDraft);
                        } finally {
                          setIsSavingMyProfile(false);
                        }
                      }}
                      className="ios-btn-blue inline-flex h-8 items-center justify-center gap-1.5 rounded-full px-3.5 text-xs disabled:opacity-50"
                    >
                      {isSavingMyProfile && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      <span>Сохранить ФИО и должность</span>
                    </button>
                  </div>
                </div>
              )}

              {storageMode === 'supabase' && userEmail && (
                <div className="ios-card rounded-2xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <BellRing className="h-4 w-4 text-[#0062CC] dark:text-[#64D2FF]" />
                      <div className="text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                        Push-уведомления и диагностика
                      </div>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                        isPushSubscribed
                          ? 'bg-[#34C759]/15 text-[#1B7A34] dark:bg-[#30D158]/20 dark:text-[#30D158]'
                          : 'bg-slate-900/[0.07] text-[#475569] dark:bg-white/[0.1] dark:text-[#CBD5E1]'
                      }`}
                    >
                      {isPushSubscribed ? 'Включены на устройстве' : 'Не включены'}
                    </span>
                  </div>

                  {needsIosPwaInstall ? (
                    <div className="rounded-xl border border-[#FF9500]/30 bg-[#FF9500]/10 p-3 text-xs leading-relaxed text-[#9A5200] dark:border-[#FF9F0A]/30 dark:bg-[#FF9F0A]/15 dark:text-[#FFD60A]">
                      Для пушей на iPhone добавьте сайт на экран «Домой» (Поделиться → На экран «Домой») и включите уведомления уже внутри него.
                    </div>
                  ) : !pushSupported ? (
                    <p className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                      Этот браузер не поддерживает системные Web Push уведомления.
                    </p>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      {onTogglePush && (
                        <button
                          type="button"
                          disabled={isPushBusy}
                          onClick={() => void onTogglePush()}
                          className={
                            isPushSubscribed
                              ? 'ios-pill-btn inline-flex h-8 items-center gap-1.5 rounded-full border border-slate-900/[0.14] bg-white px-3.5 text-xs font-medium text-[#1C1C1E] dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7]'
                              : 'ios-btn-blue inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold'
                          }
                        >
                          {isPushBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : isPushSubscribed ? (
                            <BellOff className="h-3.5 w-3.5" />
                          ) : (
                            <BellRing className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {isPushSubscribed ? 'Отключить на этом устройстве' : 'Включить Push'}
                          </span>
                        </button>
                      )}

                      {onSendTestPush && (
                        <button
                          type="button"
                          disabled={isTestingPush || isPushBusy}
                          onClick={() => void onSendTestPush()}
                          className="ios-pill-btn inline-flex h-8 items-center gap-1.5 rounded-full border border-[#0062CC]/25 bg-[#0062CC]/10 px-3.5 text-xs font-semibold text-[#0062CC] transition hover:bg-[#0062CC]/15 disabled:opacity-50 dark:border-[#64D2FF]/30 dark:bg-[#0A84FF]/18 dark:text-[#64D2FF]"
                        >
                          {isTestingPush && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                          <span>Отправить тестовое push-уведомление</span>
                        </button>
                      )}

                      {onRefreshPushDiagnostics && (
                        <button
                          type="button"
                          onClick={() => void onRefreshPushDiagnostics()}
                          className="text-xs font-medium text-[#475569] underline-offset-2 hover:underline dark:text-[#CBD5E1]"
                        >
                          Проверить статус
                        </button>
                      )}
                    </div>
                  )}

                  {pushDiagnostics && (
                    <div className="rounded-xl border border-slate-900/[0.1] bg-slate-900/[0.03] p-3 space-y-1.5 text-xs dark:border-white/[0.1] dark:bg-white/[0.04]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[#475569] dark:text-[#CBD5E1]">
                          Разрешение браузера:{' '}
                          <strong className="text-[#0F172A] dark:text-[#F5F5F7]">
                            {pushDiagnostics.permission === 'granted'
                              ? 'Разрешено'
                              : pushDiagnostics.permission === 'denied'
                                ? 'Запрещено в настройках'
                                : pushDiagnostics.permission === 'default'
                                  ? 'Не запрошено'
                                  : 'Недоступно'}
                          </strong>
                        </span>
                        <span className="text-[#475569] dark:text-[#CBD5E1]">
                          Устройств в облаке:{' '}
                          <strong className="font-mono text-[#0F172A] dark:text-[#F5F5F7]">
                            {pushDiagnostics.cloudDevicesCount}
                          </strong>
                        </span>
                      </div>

                      {pushDiagnostics.localHost && (
                        <div className="text-[#475569] dark:text-[#CBD5E1]">
                          Текущий шлюз устройства:{' '}
                          <span className="font-mono text-[#0F172A] dark:text-[#F5F5F7]">
                            {pushDiagnostics.localHost}
                          </span>
                        </div>
                      )}

                      {typeof pushDiagnostics.lastTestSent === 'number' && (
                        <div className="text-[#0F172A] dark:text-[#F5F5F7]">
                          Последний тест: доставлено{' '}
                          <strong>{pushDiagnostics.lastTestSent}</strong>
                          {pushDiagnostics.lastTestRemoved
                            ? `, удалено устаревших: ${pushDiagnostics.lastTestRemoved}`
                            : ''}
                          .
                        </div>
                      )}

                      {pushDiagnostics.lastTestResults &&
                        pushDiagnostics.lastTestResults.length > 0 && (
                          <div className="space-y-1 pt-1">
                            {pushDiagnostics.lastTestResults.map((res, idx) => (
                              <div
                                key={`${res.host}-${idx}`}
                                className={`flex flex-wrap items-center justify-between gap-1 rounded-lg px-2 py-1 font-mono text-xs ${
                                  res.ok
                                    ? 'bg-[#34C759]/12 text-[#1B7A34] dark:bg-[#30D158]/15 dark:text-[#30D158]'
                                    : 'bg-[#FF3B30]/10 text-[#D70015] dark:bg-[#FF453A]/15 dark:text-[#FF6961]'
                                }`}
                              >
                                <span>{res.host}</span>
                                <span>
                                  HTTP {res.status}
                                  {res.ok ? ' OK' : res.error ? ` · ${res.error}` : ''}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}

                      {pushDiagnostics.lastError && (
                        <div className="text-[#D70015] dark:text-[#FF6961]">
                          Ошибка: {pushDiagnostics.lastError}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {!isInOrganization && (() => {
                const contactsList = getContactsList(prefsDraft);
                const contactSelectOptions = contactsList.map((c) => ({
                  value: c.id,
                  label: formatContactOptionLabel(c),
                }));
                const activeSupplyId =
                  findContactById(contactsList, prefsDraft.supplyContactId)?.id ??
                  contactsList[0].id;
                const activeDirectorId =
                  findContactById(contactsList, prefsDraft.directorContactId)?.id ??
                  contactsList[1]?.id ??
                  contactsList[0].id;

                return (
                  <div className="ios-card rounded-2xl p-4 space-y-3.5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                          Участники для статусов и писем
                        </div>
                        <p className="mt-0.5 text-[13px] text-[#475569] dark:text-[#CBD5E1]">
                          Укажите должности и ФИО коллег — их можно выбирать в статусах и добавлять к любому письму.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const created: EmailContact = {
                            id: createContactId(),
                            position: '',
                            lastName: '',
                            firstName: '',
                            middleName: '',
                            rolePreset: 'other',
                          };
                          setPrefsDraft((p) =>
                            applyContactsToDraft(p, [...getContactsList(p), created])
                          );
                        }}
                        className="ios-pill-btn inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-[#0062CC]/25 bg-[#0062CC]/10 px-3 text-xs font-semibold text-[#0062CC] transition hover:bg-[#0062CC]/15 dark:border-[#64D2FF]/25 dark:bg-[#0A84FF]/18 dark:text-[#64D2FF] dark:hover:bg-[#0A84FF]/25"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Добавить участника</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:items-end">
                      <div className="min-w-0">
                        <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                          От кого ждёте счёт («Жду счёт»)
                        </label>
                        <CustomSelect
                          value={activeSupplyId}
                          options={contactSelectOptions}
                          variant="field"
                          ariaLabel="От кого ждёте счёт"
                          onChange={(id) =>
                            setPrefsDraft((p) =>
                              applyContactsToDraft(p, getContactsList(p), id, p.directorContactId)
                            )
                          }
                        />
                      </div>

                      <div className="min-w-0">
                        <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                          Кто согласует («На согласовании»)
                        </label>
                        <CustomSelect
                          value={activeDirectorId}
                          options={contactSelectOptions}
                          variant="field"
                          ariaLabel="Кто согласует заявку"
                          onChange={(id) =>
                            setPrefsDraft((p) =>
                              applyContactsToDraft(p, getContactsList(p), p.supplyContactId, id)
                            )
                          }
                        />
                      </div>
                    </div>

                    <div className="space-y-2.5">
                      {contactsList.map((contact, idx) => {
                        const updateField = (patch: Partial<EmailContact>) => {
                          setPrefsDraft((p) => {
                            const updated = getContactsList(p).map((item) =>
                              item.id === contact.id ? { ...item, ...patch } : item
                            );
                            return applyContactsToDraft(p, updated);
                          });
                        };

                        return (
                          <div
                            key={contact.id}
                            className="ios-card rounded-2xl p-3 space-y-2.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0 text-xs font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                                <span>Участник #{idx + 1}</span>
                                <span className="ml-2 font-normal text-[#475569] dark:text-[#CBD5E1]">
                                  · Обращение: «{formatContactGreeting(contact)}»
                                </span>
                              </div>
                              {contactsList.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPrefsDraft((p) => {
                                      const remaining = getContactsList(p).filter(
                                        (item) => item.id !== contact.id
                                      );
                                      return applyContactsToDraft(p, remaining);
                                    });
                                  }}
                                  aria-label={`Удалить участника ${formatContactOptionLabel(contact)}`}
                                  title="Удалить участника"
                                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#FF3B30]/20 bg-[#FF3B30]/10 text-[#D70015] transition hover:bg-[#FF3B30]/15 dark:border-[#FF453A]/25 dark:bg-[#FF453A]/15 dark:text-[#FF6961]"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>

                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <div>
                                <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                                  Должность
                                </label>
                                <input
                                  type="text"
                                  value={contact.position}
                                  onChange={(e) => updateField({ position: e.target.value })}
                                  placeholder="Напр. Начальник ОМТС"
                                  className="w-full rounded-xl border border-slate-900/[0.14] bg-white px-3 py-1.5 text-[13px] text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                                />
                              </div>

                              <div>
                                <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                                  Сценарий писем
                                </label>
                                <CustomSelect
                                  value={contact.rolePreset}
                                  options={ROLE_PRESET_OPTIONS}
                                  variant="field"
                                  ariaLabel="Сценарий писем для участника"
                                  onChange={(rolePreset) => updateField({ rolePreset })}
                                />
                              </div>
                            </div>

                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                              <div>
                                <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                                  Фамилия
                                </label>
                                <input
                                  type="text"
                                  value={contact.lastName}
                                  onChange={(e) => updateField({ lastName: e.target.value })}
                                  placeholder="Иванов"
                                  className="w-full rounded-xl border border-slate-900/[0.14] bg-white px-3 py-1.5 text-[13px] text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                                />
                              </div>

                              <div>
                                <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                                  Имя
                                </label>
                                <input
                                  type="text"
                                  value={contact.firstName}
                                  onChange={(e) => updateField({ firstName: e.target.value })}
                                  placeholder="Сергей"
                                  className="w-full rounded-xl border border-slate-900/[0.14] bg-white px-3 py-1.5 text-[13px] text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                                />
                              </div>

                              <div>
                                <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                                  Отчество
                                </label>
                                <input
                                  type="text"
                                  value={contact.middleName}
                                  onChange={(e) => updateField({ middleName: e.target.value })}
                                  placeholder="Александрович"
                                  className="w-full rounded-xl border border-slate-900/[0.14] bg-white px-3 py-1.5 text-[13px] text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                                />
                              </div>
                            </div>

                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <div>
                                <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                                  Короткий логин в приложении (@...)
                                </label>
                                <div className="relative">
                                  <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                                    @
                                  </span>
                                  <input
                                    type="text"
                                    value={contact.loginId ?? ''}
                                    onChange={(e) => updateField({ loginId: e.target.value })}
                                    spellCheck={false}
                                    placeholder="ivanov_s"
                                    className="w-full rounded-xl border border-slate-900/[0.14] bg-white py-1.5 pr-3 pl-7 font-mono text-[13px] text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                                  />
                                </div>
                              </div>

                              <div>
                                <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                                  Email аккаунта в приложении
                                </label>
                                <input
                                  type="email"
                                  value={contact.email ?? ''}
                                  onChange={(e) => updateField({ email: e.target.value })}
                                  placeholder="director@company.ru"
                                  className="w-full rounded-xl border border-slate-900/[0.14] bg-white px-3 py-1.5 text-[13px] text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              <button
                type="button"
                onClick={handleSaveWorkspacePrefs}
                className="ios-btn-blue inline-flex h-9 w-full items-center justify-center rounded-full px-4 text-xs"
              >
                <span>Сохранить настройки профиля</span>
              </button>
            </>
          ) : activeTab === 'sla' ? (
            <>
              <div className="ios-card rounded-2xl p-4 space-y-2.5">
                <div>
                  <div className="text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                    Сроки этапов до напоминания (дней)
                  </div>
                  <p className="mt-0.5 text-xs text-[#475569] dark:text-[#CBD5E1]">
                    Через сколько дней без движения по заявке подсвечивать SLA-индикатор жёлтым или красным цветом.
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-2 text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                  <span>Этап</span>
                  <span>Жёлтый (&gt; дн.)</span>
                  <span>Красный (&gt; дн.)</span>
                </div>

                <div className="grid grid-cols-3 items-center gap-2">
                  <span className="text-xs text-[#1C1C1E] dark:text-[#F5F5F7]">Отдел закупок</span>
                  <input
                    type="number"
                    min={0}
                    max={365}
                    value={prefsDraft.slaWaitingInvoiceWarn}
                    onChange={(e) =>
                      setPrefsDraft((p) => ({
                        ...p,
                        slaWaitingInvoiceWarn: Number(e.target.value) || 0,
                      }))
                    }
                    className="rounded-xl border border-slate-900/[0.14] bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                  />
                  <input
                    type="number"
                    min={0}
                    max={365}
                    value={prefsDraft.slaWaitingInvoiceDanger}
                    onChange={(e) =>
                      setPrefsDraft((p) => ({
                        ...p,
                        slaWaitingInvoiceDanger: Number(e.target.value) || 0,
                      }))
                    }
                    className="rounded-xl border border-slate-900/[0.14] bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                  />
                </div>

                <div className="grid grid-cols-3 items-center gap-2">
                  <span className="text-xs text-[#1C1C1E] dark:text-[#F5F5F7]">Согласование</span>
                  <input
                    type="number"
                    min={0}
                    max={365}
                    value={prefsDraft.slaWaitingApprovalWarn}
                    onChange={(e) =>
                      setPrefsDraft((p) => ({
                        ...p,
                        slaWaitingApprovalWarn: Number(e.target.value) || 0,
                      }))
                    }
                    className="rounded-xl border border-slate-900/[0.14] bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                  />
                  <input
                    type="number"
                    min={0}
                    max={365}
                    value={prefsDraft.slaWaitingApprovalDanger}
                    onChange={(e) =>
                      setPrefsDraft((p) => ({
                        ...p,
                        slaWaitingApprovalDanger: Number(e.target.value) || 0,
                      }))
                    }
                    className="rounded-xl border border-slate-900/[0.14] bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                  />
                </div>

                <div className="grid grid-cols-3 items-center gap-2">
                  <span className="text-xs text-[#1C1C1E] dark:text-[#F5F5F7]">В пути (без даты)</span>
                  <input
                    type="number"
                    min={0}
                    max={365}
                    value={prefsDraft.slaInDeliveryWarn}
                    onChange={(e) =>
                      setPrefsDraft((p) => ({
                        ...p,
                        slaInDeliveryWarn: Number(e.target.value) || 0,
                      }))
                    }
                    className="rounded-xl border border-slate-900/[0.14] bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                  />
                  <input
                    type="number"
                    min={0}
                    max={365}
                    value={prefsDraft.slaInDeliveryDanger}
                    onChange={(e) =>
                      setPrefsDraft((p) => ({
                        ...p,
                        slaInDeliveryDanger: Number(e.target.value) || 0,
                      }))
                    }
                    className="rounded-xl border border-slate-900/[0.14] bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={handleSaveWorkspacePrefs}
                className="ios-btn-blue inline-flex h-9 w-full items-center justify-center rounded-full px-4 text-xs"
              >
                <span>Сохранить сроки</span>
              </button>
            </>
          ) : (
            <>
              <div className="ios-card rounded-2xl p-4">
                <div className="text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                  Активный режим:{' '}
                  <span className="font-mono text-[#0062CC] dark:text-[#64D2FF]">
                    {storageMode === 'supabase' ? 'Облачное хранилище' : 'Локально в браузере'}
                  </span>
                </div>
                <p className="mt-1 text-[13px] leading-relaxed text-[#475569] dark:text-[#CBD5E1]">
                  {storageMode === 'supabase'
                    ? 'Заявки, счета и переписка автоматически синхронизируются между ПК и телефоном.'
                    : 'Данные сохраняются локально в этом браузере.'}
                </p>
                <div className="mt-1.5 font-mono text-xs text-[#475569] dark:text-[#CBD5E1]">
                  Заявок в текущем хранилище: {requestsCount}
                </div>
              </div>

              {storageMode === 'supabase' && localBackupCount > 0 && (
                <button
                  type="button"
                  disabled={storageBusy}
                  onClick={async () => {
                    setStorageBusy(true);
                    try {
                      await onMigrateLocalToSupabase();
                      onClose();
                    } finally {
                      setStorageBusy(false);
                    }
                  }}
                  className="ios-btn-blue flex w-full items-center justify-between rounded-2xl px-3.5 py-2.5 text-[13px]"
                >
                  <div className="flex items-center gap-2">
                    <ArrowRightLeft className="h-4 w-4" />
                    <span>Перенести локальные заявки в облако ({localBackupCount})</span>
                  </div>
                </button>
              )}

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={onExportJson}
                  className="inline-flex items-center justify-center gap-1.5 rounded-full border border-slate-900/[0.14] bg-white px-3 py-2 font-medium leading-none text-[#1C1C1E] hover:bg-slate-100 dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
                >
                  <Download className="h-4 w-4 text-[#475569] dark:text-[#CBD5E1]" />
                  <span>Сохранить копию заявок</span>
                </button>

                <button
                  type="button"
                  disabled={storageBusy}
                  onClick={() => fileRef.current?.click()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-full border border-slate-900/[0.14] bg-white px-3 py-2 font-medium leading-none text-[#1C1C1E] hover:bg-slate-100 dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
                >
                  <Upload className="h-4 w-4 text-[#475569] dark:text-[#CBD5E1]" />
                  <span>Восстановить из файла</span>
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={(e) => {
                    void handleImportFile(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </div>

              {!isInOrganization && (
                <button
                  type="button"
                  disabled={storageBusy}
                  onClick={async () => {
                    setStorageBusy(true);
                    try {
                      await onLoadDemoData();
                      onClose();
                    } finally {
                      setStorageBusy(false);
                    }
                  }}
                  className="flex w-full items-center justify-center gap-1.5 rounded-full border border-dashed border-slate-900/20 px-3 py-2 font-medium leading-none text-[#475569] hover:border-[#0062CC] hover:text-[#0062CC] dark:border-white/20 dark:text-[#CBD5E1] dark:hover:border-[#0A84FF] dark:hover:text-[#0A84FF]"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Добавить 4 демо-заявки для проверки интерфейса</span>
                </button>
              )}

              {onHardRefreshApp && (
                <div className="ios-card space-y-2.5 rounded-2xl border border-[#0062CC]/20 p-4 dark:border-[#0A84FF]/25">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2 text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                        <RefreshCw className="h-4 w-4 text-[#0062CC] dark:text-[#64D2FF]" />
                        <span>Обновление приложения и кэш</span>
                        {hasAppUpdate && (
                          <span className="rounded-full bg-[#34C759]/15 px-2 py-0.5 text-[11px] font-semibold text-[#1B7A34] dark:bg-[#30D158]/20 dark:text-[#30D158]">
                            Есть обновление
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                        Текущая версия от <strong className="font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">{getAppBuildLabel()}</strong>.
                        Если что-то отображается по-старому — сбросьте кэш в один клик. Вход в аккаунт и Push-уведомления сохранятся.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={onHardRefreshApp}
                      className="ios-btn-blue inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full px-4 text-xs font-semibold"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>Сбросить кэш и обновить</span>
                    </button>
                  </div>
                </div>
              )}

              <p className="text-center text-[13px] text-[#475569] dark:text-[#CBD5E1]">
                Резервная копия содержит только заявки и позиции — пароли и ключи в неё не включаются.
              </p>
            </>
          )}
        </div>
      </div>
      <SetupGuideModal
        isOpen={guideMode !== null}
        mode={guideMode ?? 'alice'}
        onClose={() => setGuideMode(null)}
      />
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}
