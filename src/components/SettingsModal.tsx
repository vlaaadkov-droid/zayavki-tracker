import {
  AlertCircle,
  ArrowRightLeft,
  CheckCircle2,
  Database,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  HardDrive,
  Loader2,
  LogOut,
  Send,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  UserCircle2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  getAliceConfig,
  getOpenRouterApiKey,
  hasAliceConfig,
  saveAliceConfig,
  saveOpenRouterApiKey,
  testAliceApiKey,
  testOpenRouterApiKey,
} from '../services/aiEmailService';
import type { UserCloudSettings } from '../services/userSettingsService';
import type { StorageMode, WorkspacePreferences } from '../types/procurement';
import {
  DEFAULT_WORKSPACE_PREFERENCES,
  getWorkspacePreferences,
  normalizeWorkspacePreferences,
} from '../utils/workspacePrefs';

export type SettingsTab = 'ai' | 'profile' | 'storage';

interface SettingsModalProps {
  isOpen: boolean;
  initialTab: SettingsTab;
  onClose: () => void;
  storageMode: StorageMode;
  requestsCount: number;
  localBackupCount: number;
  userEmail?: string | null;
  workspacePrefs?: WorkspacePreferences;
  onSignOut?: () => Promise<void>;
  onCloudSettingsChange?: (patch: Partial<UserCloudSettings>) => void;
  onExportJson: () => void;
  onImportJson: (file: File) => Promise<void>;
  onMigrateLocalToSupabase: () => Promise<void>;
  onLoadDemoData: () => Promise<void>;
  onKeyChanged?: () => void;
  onNotify?: (message: string, tone?: 'info' | 'success' | 'error') => void;
}

export function SettingsModal({
  isOpen,
  initialTab,
  onClose,
  storageMode,
  requestsCount,
  localBackupCount,
  userEmail,
  workspacePrefs,
  onSignOut,
  onCloudSettingsChange,
  onExportJson,
  onImportJson,
  onMigrateLocalToSupabase,
  onLoadDemoData,
  onKeyChanged,
  onNotify,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
  const [openRouterKeyInput, setOpenRouterKeyInput] = useState('');
  const [hasSavedOpenRouter, setHasSavedOpenRouter] = useState(false);
  const [showOpenRouterKey, setShowOpenRouterKey] = useState(false);
  const [isTestingOpenRouter, setIsTestingOpenRouter] = useState(false);
  const [openRouterTestResult, setOpenRouterTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const [aliceFolderInput, setAliceFolderInput] = useState('');
  const [aliceKeyInput, setAliceKeyInput] = useState('');
  const [hasSavedAlice, setHasSavedAlice] = useState(false);
  const [showAliceKey, setShowAliceKey] = useState(false);
  const [isTestingAlice, setIsTestingAlice] = useState(false);
  const [aliceTestResult, setAliceTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const fileRef = useRef<HTMLInputElement | null>(null);
  const [storageBusy, setStorageBusy] = useState(false);

  const [prefsDraft, setPrefsDraft] = useState<WorkspacePreferences>(
    DEFAULT_WORKSPACE_PREFERENCES
  );

  useEffect(() => {
    if (!isOpen) return;
    const savedOpenRouter = getOpenRouterApiKey();
    const savedAlice = getAliceConfig();
    setActiveTab(initialTab);
    setOpenRouterKeyInput(savedOpenRouter);
    setHasSavedOpenRouter(Boolean(savedOpenRouter));
    setShowOpenRouterKey(false);
    setOpenRouterTestResult(null);
    setAliceFolderInput(savedAlice.folderId);
    setAliceKeyInput(savedAlice.apiKey);
    setHasSavedAlice(hasAliceConfig());
    setShowAliceKey(false);
    setAliceTestResult(null);
    setPrefsDraft(
      normalizeWorkspacePreferences(workspacePrefs ?? getWorkspacePreferences())
    );
  }, [isOpen, initialTab, workspacePrefs]);

  if (!isOpen) return null;

  const candidateOpenRouterKey = openRouterKeyInput.trim() || getOpenRouterApiKey();
  const savedAliceFallback = getAliceConfig();
  const candidateAliceFolder = aliceFolderInput.trim() || savedAliceFallback.folderId;
  const candidateAliceKey = aliceKeyInput.trim() || savedAliceFallback.apiKey;

  const handleSaveOpenRouter = () => {
    const trimmed = openRouterKeyInput.trim();
    saveOpenRouterApiKey(trimmed);
    setHasSavedOpenRouter(Boolean(trimmed));
    setOpenRouterTestResult(null);
    onKeyChanged?.();
    onCloudSettingsChange?.({ openRouterApiKey: trimmed });
    if (trimmed) {
      onNotify?.(
        userEmail
          ? 'API-ключ OpenRouter сохранён и синхронизирован с аккаунтом'
          : 'API-ключ OpenRouter сохранён в этом браузере',
        'success'
      );
    } else {
      onNotify?.('API-ключ OpenRouter удалён', 'info');
    }
  };

  const handleRemoveOpenRouter = () => {
    saveOpenRouterApiKey('');
    setOpenRouterKeyInput('');
    setHasSavedOpenRouter(false);
    setOpenRouterTestResult(null);
    onKeyChanged?.();
    onCloudSettingsChange?.({ openRouterApiKey: '' });
    onNotify?.('API-ключ OpenRouter удалён', 'info');
  };

  const handleTestOpenRouter = async () => {
    if (!candidateOpenRouterKey) return;
    setIsTestingOpenRouter(true);
    setOpenRouterTestResult(null);
    try {
      await testOpenRouterApiKey(candidateOpenRouterKey);
      setOpenRouterTestResult({
        ok: true,
        message: 'Ключ работает! Бесплатный ИИ (DeepSeek / OpenRouter) готов к работе.',
      });
    } catch (err) {
      setOpenRouterTestResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Не удалось проверить ключ',
      });
    } finally {
      setIsTestingOpenRouter(false);
    }
  };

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
        ? 'Настройки профиля, SLA и Telegram сохранены и синхронизированы'
        : 'Настройки профиля и SLA сохранены в этом браузере',
      'success'
    );
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/45 pt-8 sm:items-center sm:p-4 backdrop-blur-md"
    >
      <div className="ios-sheet flex max-h-[calc(100dvh-2rem)] sm:max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl">
        <div className="flex shrink-0 items-center justify-between border-b border-slate-900/[0.1] px-5 py-3.5 dark:border-white/[0.09]">
          <div className="flex items-center gap-2">
            <Settings className="h-4 w-4 text-[#0062CC] dark:text-[#64D2FF]" />
            <h2 className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
              Настройки
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть настройки"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-900/[0.12] bg-white text-[#1C1C1E] transition hover:bg-slate-100 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="shrink-0 px-5 pt-3.5 pb-2">
          <div className="grid grid-cols-3 gap-1 rounded-full border border-slate-900/[0.12] bg-slate-900/[0.06] p-1 dark:border-white/[0.1] dark:bg-white/[0.07]">
            <button
              type="button"
              onClick={() => setActiveTab('ai')}
              className={`ios-pill-btn inline-flex items-center justify-center gap-1 rounded-full px-2 py-1.5 text-xs font-medium transition ${
                activeTab === 'ai'
                  ? 'bg-white text-[#1C1C1E] shadow-xs dark:bg-white/[0.16] dark:text-[#F5F5F7]'
                  : 'text-[#6E6E73] hover:text-[#1C1C1E] dark:text-[#98989D] dark:hover:text-[#F5F5F7]'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span>ИИ и письма</span>
              {(hasSavedOpenRouter || hasSavedAlice) && (
                <span
                  title="Ключ сохранён"
                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#34C759] dark:bg-[#30D158]"
                />
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('profile')}
              className={`ios-pill-btn inline-flex items-center justify-center gap-1 rounded-full px-2 py-1.5 text-xs font-medium transition ${
                activeTab === 'profile'
                  ? 'bg-white text-[#1C1C1E] shadow-xs dark:bg-white/[0.16] dark:text-[#F5F5F7]'
                  : 'text-[#6E6E73] hover:text-[#1C1C1E] dark:text-[#98989D] dark:hover:text-[#F5F5F7]'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
              <span>Профиль и SLA</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('storage')}
              className={`ios-pill-btn inline-flex items-center justify-center gap-1 rounded-full px-2 py-1.5 text-xs font-medium transition ${
                activeTab === 'storage'
                  ? 'bg-white text-[#1C1C1E] shadow-xs dark:bg-white/[0.16] dark:text-[#F5F5F7]'
                  : 'text-[#6E6E73] hover:text-[#1C1C1E] dark:text-[#98989D] dark:hover:text-[#F5F5F7]'
              }`}
            >
              {storageMode === 'supabase' ? (
                <Database className="h-3.5 w-3.5 shrink-0 text-[#34C759] dark:text-[#30D158]" />
              ) : (
                <HardDrive className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>Бэкап</span>
              {storageMode === 'supabase' && localBackupCount > 0 && (
                <span
                  title={`Есть ${localBackupCount} локальных заявок для переноса`}
                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#007AFF] dark:bg-[#0A84FF]"
                />
              )}
            </button>
          </div>
        </div>

        <div className="safe-bottom-lg min-h-0 flex-1 space-y-3.5 overflow-y-auto px-5 pt-2 text-xs">
          {userEmail && (
            <div className="flex items-center justify-between gap-2 rounded-2xl border border-slate-900/[0.1] bg-slate-900/[0.03] px-3.5 py-2.5 text-xs dark:border-white/[0.08] dark:bg-white/[0.04]">
              <div className="flex items-center gap-2.5 min-w-0">
                <UserCircle2 className="h-5 w-5 shrink-0 text-[#0062CC] dark:text-[#64D2FF]" />
                <div className="min-w-0">
                  <div className="truncate font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                    {userEmail}
                  </div>
                  <div className="text-[11px] text-[#1B7A34] dark:text-[#30D158]">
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
          )}

          {activeTab === 'ai' ? (
            <>
              <div className="rounded-2xl border border-slate-900/[0.1] bg-slate-900/[0.03] p-4 dark:border-white/[0.08] dark:bg-white/[0.04]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                    Ассистент 1 · Алиса AI (Яндекс, без VPN)
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                      hasSavedAlice
                        ? 'bg-[#34C759]/15 text-[#1B7A34] dark:bg-[#30D158]/20 dark:text-[#30D158]'
                        : 'bg-slate-900/[0.07] text-[#6E6E73] dark:bg-white/[0.1] dark:text-[#98989D]'
                    }`}
                  >
                    {hasSavedAlice ? 'Подключена' : 'Не настроена'}
                  </span>
                </div>

                <p className="mt-1.5 text-[11px] leading-relaxed text-[#6E6E73] dark:text-[#98989D]">
                  Официальная модель Яндекса (<code className="font-mono">aliceai-llm</code>) через Supabase — работает без VPN.{' '}
                  {userEmail
                    ? 'Ключи синхронизируются только в вашем защищённом аккаунте.'
                    : 'Ключи хранятся только локально в этом браузере.'}
                </p>

                <div className="mt-3 space-y-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">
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
                      className="w-full rounded-xl border border-slate-900/[0.14] bg-white px-3 py-2 font-mono text-xs text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:focus:border-[#0066D6]"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">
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
                        className="w-full rounded-xl border border-slate-900/[0.14] bg-white py-2 pr-10 pl-3 font-mono text-xs text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:focus:border-[#0066D6]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowAliceKey((v) => !v)}
                        aria-label={showAliceKey ? 'Скрыть ключ Алисы AI' : 'Показать ключ Алисы AI'}
                        title={showAliceKey ? 'Скрыть ключ' : 'Показать ключ'}
                        className="absolute top-1/2 right-2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-[#6E6E73] hover:bg-slate-900/[0.06] hover:text-[#1C1C1E] dark:text-[#98989D] dark:hover:bg-white/[0.1] dark:hover:text-[#F5F5F7]"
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
                  <ol className="list-decimal space-y-1 pl-4 text-[11px] leading-relaxed text-[#6E6E73] dark:text-[#98989D]">
                    <li>Опубликуйте Edge Function <code className="font-mono">alice-ai-proxy</code> в Supabase.</li>
                    <li>В Yandex Cloud создайте сервисный аккаунт с ролью <code className="font-mono">ai.languageModels.user</code> и API-ключ.</li>
                    <li>Укажите Folder ID и ключ выше и нажмите <strong className="text-[#1C1C1E] dark:text-[#F5F5F7]">«Сохранить»</strong>.</li>
                  </ol>
                  <a
                    href="https://console.yandex.cloud/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="ios-pill-btn inline-flex shrink-0 items-center gap-1 rounded-full border border-slate-900/[0.12] bg-white px-2.5 py-1 text-[11px] font-medium text-[#0062CC] hover:bg-slate-100 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#64D2FF] dark:hover:bg-white/[0.14]"
                  >
                    <span>Yandex Cloud</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-900/[0.1] bg-slate-900/[0.03] p-4 dark:border-white/[0.08] dark:bg-white/[0.04]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                    Ассистент 2 · Бесплатный ИИ (DeepSeek / OpenRouter)
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                      hasSavedOpenRouter
                        ? 'bg-[#34C759]/15 text-[#1B7A34] dark:bg-[#30D158]/20 dark:text-[#30D158]'
                        : 'bg-slate-900/[0.07] text-[#6E6E73] dark:bg-white/[0.1] dark:text-[#98989D]'
                    }`}
                  >
                    {hasSavedOpenRouter ? 'Ключ подключён' : 'Ключ не задан'}
                  </span>
                </div>

                <p className="mt-1.5 flex items-start gap-1.5 text-[11px] leading-relaxed text-[#6E6E73] dark:text-[#98989D]">
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#34C759] dark:text-[#30D158]" />
                  <span>
                    Бесплатный доступ к нейросети DeepSeek и другим открытым моделям через OpenRouter (без карты).{' '}
                    {userEmail
                      ? 'Ключ синхронизируется только внутри вашего защищённого аккаунта (RLS) и не попадает в JSON-бэкап.'
                      : 'Ключ хранится только локально в этом браузере и не попадает в JSON-бэкап.'}
                  </span>
                </p>

                <div className="relative mt-3">
                  <input
                    type={showOpenRouterKey ? 'text' : 'password'}
                    name="openrouter_api_key"
                    value={openRouterKeyInput}
                    onChange={(e) => {
                      setOpenRouterKeyInput(e.target.value);
                      if (openRouterTestResult) setOpenRouterTestResult(null);
                    }}
                    placeholder="sk-or-v1-..."
                    autoComplete="new-password"
                    spellCheck={false}
                    aria-label="API-ключ OpenRouter"
                    className="w-full rounded-xl border border-slate-900/[0.14] bg-white py-2 pr-10 pl-3 font-mono text-xs text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:focus:border-[#0066D6]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowOpenRouterKey((v) => !v)}
                    aria-label={showOpenRouterKey ? 'Скрыть ключ' : 'Показать ключ'}
                    title={showOpenRouterKey ? 'Скрыть ключ' : 'Показать ключ'}
                    className="absolute top-1/2 right-2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-[#6E6E73] hover:bg-slate-900/[0.06] hover:text-[#1C1C1E] dark:text-[#98989D] dark:hover:bg-white/[0.1] dark:hover:text-[#F5F5F7]"
                  >
                    {showOpenRouterKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSaveOpenRouter}
                    className="ios-btn-blue inline-flex h-8 items-center justify-center gap-1.5 rounded-full px-3.5 text-xs"
                  >
                    <span>Сохранить ключ</span>
                  </button>

                  <button
                    type="button"
                    disabled={isTestingOpenRouter || !candidateOpenRouterKey}
                    onClick={() => void handleTestOpenRouter()}
                    className="ios-pill-btn inline-flex h-8 items-center justify-center gap-1.5 rounded-full border border-slate-900/[0.14] bg-white px-3.5 text-xs font-medium text-[#1C1C1E] transition hover:bg-slate-100 disabled:opacity-50 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
                  >
                    {isTestingOpenRouter && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>{isTestingOpenRouter ? 'Проверяем...' : 'Проверить ключ'}</span>
                  </button>

                  {hasSavedOpenRouter && (
                    <button
                      type="button"
                      onClick={handleRemoveOpenRouter}
                      className="ios-pill-btn inline-flex h-8 items-center justify-center gap-1 rounded-full border border-[#FF3B30]/25 bg-[#FF3B30]/10 px-3 text-xs font-medium text-[#D70015] transition hover:bg-[#FF3B30]/15 dark:border-[#FF453A]/30 dark:bg-[#FF453A]/15 dark:text-[#FF6961]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Удалить</span>
                    </button>
                  )}
                </div>

                {openRouterTestResult && (
                  <div
                    className={`mt-3 flex items-start gap-2 rounded-2xl border px-3 py-2.5 text-xs ${
                      openRouterTestResult.ok
                        ? 'border-[#34C759]/30 bg-[#34C759]/10 text-[#1B7A34] dark:border-[#30D158]/30 dark:bg-[#30D158]/15 dark:text-[#30D158]'
                        : 'border-[#FF3B30]/25 bg-[#FF3B30]/10 text-[#D70015] dark:border-[#FF453A]/30 dark:bg-[#FF453A]/15 dark:text-[#FF6961]'
                    }`}
                  >
                    {openRouterTestResult.ok ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                    ) : (
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    )}
                    <span>{openRouterTestResult.message}</span>
                  </div>
                )}

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-900/[0.08] pt-3 dark:border-white/[0.08]">
                  <span className="text-[11px] text-[#6E6E73] dark:text-[#98989D]">
                    1. Войдите через Google → 2. Create API Key → 3. Вставьте ключ выше
                  </span>
                  <a
                    href="https://openrouter.ai/settings/keys"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="ios-pill-btn inline-flex items-center gap-1 rounded-full border border-slate-900/[0.12] bg-white px-2.5 py-1 text-[11px] font-medium text-[#0062CC] hover:bg-slate-100 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#64D2FF] dark:hover:bg-white/[0.14]"
                  >
                    <span>OpenRouter Keys</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>
            </>
          ) : activeTab === 'profile' ? (
            <>
              <div className="rounded-2xl border border-slate-900/[0.1] bg-slate-900/[0.03] p-4 space-y-3 dark:border-white/[0.08] dark:bg-white/[0.04]">
                <div>
                  <div className="font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                    Имена в статусах и обращениях писем
                  </div>
                  <p className="mt-0.5 text-[11px] text-[#6E6E73] dark:text-[#98989D]">
                    Подставляются в карточки статусов, напоминания и шаблоны писем вместо шаблонных имён.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">
                      Снабженец (в статусе)
                    </label>
                    <input
                      type="text"
                      value={prefsDraft.supplyName}
                      onChange={(e) =>
                        setPrefsDraft((p) => ({ ...p, supplyName: e.target.value }))
                      }
                      placeholder="Антон"
                      className="w-full rounded-xl border border-slate-900/[0.14] bg-white px-3 py-2 text-xs text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">
                      Обращение к снабженцу в письме
                    </label>
                    <input
                      type="text"
                      value={prefsDraft.supplyGreeting}
                      onChange={(e) =>
                        setPrefsDraft((p) => ({ ...p, supplyGreeting: e.target.value }))
                      }
                      placeholder="Антон"
                      className="w-full rounded-xl border border-slate-900/[0.14] bg-white px-3 py-2 text-xs text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">
                      Согласующий (в статусе)
                    </label>
                    <input
                      type="text"
                      value={prefsDraft.directorName}
                      onChange={(e) =>
                        setPrefsDraft((p) => ({ ...p, directorName: e.target.value }))
                      }
                      placeholder="Руководитель"
                      className="w-full rounded-xl border border-slate-900/[0.14] bg-white px-3 py-2 text-xs text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">
                      Обращение к руководителю в письме
                    </label>
                    <input
                      type="text"
                      value={prefsDraft.directorGreeting}
                      onChange={(e) =>
                        setPrefsDraft((p) => ({ ...p, directorGreeting: e.target.value }))
                      }
                      placeholder="Сергей Александрович"
                      className="w-full rounded-xl border border-slate-900/[0.14] bg-white px-3 py-2 text-xs text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                    />
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-900/[0.1] bg-slate-900/[0.03] p-4 space-y-2.5 dark:border-white/[0.08] dark:bg-white/[0.04]">
                <div className="font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                  Пороги просрочки (SLA, дней)
                </div>

                <div className="grid grid-cols-3 gap-2 text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">
                  <span>Этап</span>
                  <span>Жёлтый (&gt; дн.)</span>
                  <span>Красный (&gt; дн.)</span>
                </div>

                <div className="grid grid-cols-3 items-center gap-2">
                  <span className="text-xs text-[#1C1C1E] dark:text-[#F5F5F7]">Ждёт счёт</span>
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

              <div className="rounded-2xl border border-slate-900/[0.1] bg-slate-900/[0.03] p-4 space-y-2.5 dark:border-white/[0.08] dark:bg-white/[0.04]">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                    <Send className="h-3.5 w-3.5 text-[#0062CC] dark:text-[#64D2FF]" />
                    <span>Утренний дайджест в Telegram (08:30 пн–пт)</span>
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-[#1C1C1E] dark:text-[#F5F5F7]">
                    <input
                      type="checkbox"
                      checked={prefsDraft.telegramDigestEnabled}
                      onChange={(e) =>
                        setPrefsDraft((p) => ({
                          ...p,
                          telegramDigestEnabled: e.target.checked,
                        }))
                      }
                      className="h-4 w-4 rounded accent-[#0062CC]"
                    />
                    <span>Включён</span>
                  </label>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">
                    Telegram Chat ID (можно узнать у @userinfobot)
                  </label>
                  <input
                    type="text"
                    value={prefsDraft.telegramChatId}
                    onChange={(e) =>
                      setPrefsDraft((p) => ({ ...p, telegramChatId: e.target.value }))
                    }
                    placeholder="Напр. 123456789"
                    className="w-full rounded-xl border border-slate-900/[0.14] bg-white px-3 py-2 font-mono text-xs text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                  />
                </div>

                <p className="text-[11px] leading-relaxed text-[#6E6E73] dark:text-[#98989D]">
                  Для автоотправки через GitHub Actions добавьте секреты{' '}
                  <code className="font-mono">TELEGRAM_BOT_TOKEN</code> и{' '}
                  <code className="font-mono">SUPABASE_SERVICE_ROLE_KEY</code> в настройках репозитория.
                </p>
              </div>

              <button
                type="button"
                onClick={handleSaveWorkspacePrefs}
                className="ios-btn-blue inline-flex h-9 w-full items-center justify-center rounded-full px-4 text-xs"
              >
                <span>Сохранить настройки профиля и SLA</span>
              </button>
            </>
          ) : (
            <>
              <div className="rounded-2xl border border-slate-900/[0.1] bg-slate-900/[0.03] p-4 dark:border-white/[0.08] dark:bg-white/[0.04]">
                <div className="font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                  Активный режим:{' '}
                  <span className="font-mono text-[#0062CC] dark:text-[#64D2FF]">
                    {storageMode === 'supabase' ? 'Supabase (PostgreSQL)' : 'localStorage (локально)'}
                  </span>
                </div>
                <p className="mt-1 text-[#6E6E73] dark:text-[#98989D]">
                  {storageMode === 'supabase'
                    ? 'Данные синхронизируются между ПК и телефоном через ваш проект Supabase.'
                    : 'Для синхронизации между ПК и телефоном добавьте VITE_SUPABASE_URL и VITE_SUPABASE_ANON_KEY в .env и выполните supabase/schema.sql.'}
                </p>
                <div className="mt-1.5 font-mono text-[11px] text-[#6E6E73] dark:text-[#98989D]">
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
                    <span>Перенести локальные заявки в Supabase ({localBackupCount})</span>
                  </div>
                </button>
              )}

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={onExportJson}
                  className="inline-flex items-center justify-center gap-1.5 rounded-full border border-slate-900/[0.14] bg-white px-3 py-2 font-medium leading-none text-[#1C1C1E] hover:bg-slate-100 dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
                >
                  <Download className="h-4 w-4 text-[#6E6E73] dark:text-[#98989D]" />
                  <span>Скачать JSON-бэкап</span>
                </button>

                <button
                  type="button"
                  disabled={storageBusy}
                  onClick={() => fileRef.current?.click()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-full border border-slate-900/[0.14] bg-white px-3 py-2 font-medium leading-none text-[#1C1C1E] hover:bg-slate-100 dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
                >
                  <Upload className="h-4 w-4 text-[#6E6E73] dark:text-[#98989D]" />
                  <span>Загрузить из JSON</span>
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
                className="flex w-full items-center justify-center gap-1.5 rounded-full border border-dashed border-slate-900/20 px-3 py-2 font-medium leading-none text-[#6E6E73] hover:border-[#0062CC] hover:text-[#0062CC] dark:border-white/20 dark:text-[#98989D] dark:hover:border-[#0A84FF] dark:hover:text-[#0A84FF]"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Добавить 4 демо-заявки для проверки интерфейса</span>
              </button>

              <p className="text-center text-[11px] text-[#6E6E73] dark:text-[#98989D]">
                JSON-бэкап содержит только заявки и позиции — API-ключ ИИ в него не включается.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
