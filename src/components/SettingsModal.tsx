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
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  getGeminiApiKey,
  getOpenRouterApiKey,
  saveGeminiApiKey,
  saveOpenRouterApiKey,
  testGeminiApiKey,
  testOpenRouterApiKey,
} from '../services/aiEmailService';
import type { StorageMode } from '../types/procurement';

export type SettingsTab = 'ai' | 'storage';

interface SettingsModalProps {
  isOpen: boolean;
  initialTab: SettingsTab;
  onClose: () => void;
  storageMode: StorageMode;
  requestsCount: number;
  localBackupCount: number;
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
  onExportJson,
  onImportJson,
  onMigrateLocalToSupabase,
  onLoadDemoData,
  onKeyChanged,
  onNotify,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [hasSavedKey, setHasSavedKey] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const [orKeyInput, setOrKeyInput] = useState('');
  const [hasSavedOrKey, setHasSavedOrKey] = useState(false);
  const [showOrKey, setShowOrKey] = useState(false);
  const [isTestingOr, setIsTestingOr] = useState(false);
  const [orTestResult, setOrTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const fileRef = useRef<HTMLInputElement | null>(null);
  const [storageBusy, setStorageBusy] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const saved = getGeminiApiKey();
    const savedOr = getOpenRouterApiKey();
    setActiveTab(initialTab);
    setApiKeyInput(saved);
    setHasSavedKey(Boolean(saved));
    setShowKey(false);
    setTestResult(null);
    setOrKeyInput(savedOr);
    setHasSavedOrKey(Boolean(savedOr));
    setShowOrKey(false);
    setOrTestResult(null);
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  const candidateKey = apiKeyInput.trim() || getGeminiApiKey();
  const candidateOrKey = orKeyInput.trim() || getOpenRouterApiKey();

  const handleSaveKey = () => {
    const trimmed = apiKeyInput.trim();
    saveGeminiApiKey(trimmed);
    setHasSavedKey(Boolean(trimmed));
    setTestResult(null);
    onKeyChanged?.();
    if (trimmed) {
      onNotify?.('API-ключ Gemini сохранён в этом браузере', 'success');
    } else {
      onNotify?.('API-ключ Gemini удалён с этого устройства', 'info');
    }
  };

  const handleRemoveKey = () => {
    saveGeminiApiKey('');
    setApiKeyInput('');
    setHasSavedKey(false);
    setTestResult(null);
    onKeyChanged?.();
    onNotify?.('API-ключ Gemini удалён с этого устройства', 'info');
  };

  const handleTestKey = async () => {
    if (!candidateKey) return;
    setIsTesting(true);
    setTestResult(null);
    try {
      await testGeminiApiKey(candidateKey);
      setTestResult({
        ok: true,
        message: 'Ключ работает! Модель Gemini 4 Hydrogen готова к работе.',
      });
    } catch (err) {
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Не удалось проверить ключ',
      });
    } finally {
      setIsTesting(false);
    }
  };

  const handleSaveOrKey = () => {
    const trimmed = orKeyInput.trim();
    saveOpenRouterApiKey(trimmed);
    setHasSavedOrKey(Boolean(trimmed));
    setOrTestResult(null);
    onKeyChanged?.();
    if (trimmed) {
      onNotify?.('Резервный API-ключ OpenRouter сохранён в этом браузере', 'success');
    } else {
      onNotify?.('API-ключ OpenRouter удалён с этого устройства', 'info');
    }
  };

  const handleRemoveOrKey = () => {
    saveOpenRouterApiKey('');
    setOrKeyInput('');
    setHasSavedOrKey(false);
    setOrTestResult(null);
    onKeyChanged?.();
    onNotify?.('API-ключ OpenRouter удалён с этого устройства', 'info');
  };

  const handleTestOrKey = async () => {
    if (!candidateOrKey) return;
    setIsTestingOr(true);
    setOrTestResult(null);
    try {
      await testOpenRouterApiKey(candidateOrKey);
      setOrTestResult({
        ok: true,
        message: 'Ключ работает! Резервный OpenRouter готов подхватить письма.',
      });
    } catch (err) {
      setOrTestResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Не удалось проверить ключ OpenRouter',
      });
    } finally {
      setIsTestingOr(false);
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

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/45 sm:items-center sm:p-4 backdrop-blur-md">
      <div className="ios-sheet flex max-h-[90vh] w-full max-w-lg flex-col rounded-t-3xl sm:rounded-3xl">
        <div className="flex items-center justify-between border-b border-slate-900/[0.1] px-5 py-3.5 dark:border-white/[0.09]">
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
            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[#8E8E93] hover:bg-slate-900/[0.06] hover:text-[#1C1C1E] dark:hover:bg-white/[0.1] dark:hover:text-[#F5F5F7]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-5 pt-3.5">
          <div className="grid grid-cols-2 rounded-full border border-slate-900/[0.12] bg-slate-900/[0.06] p-1 dark:border-white/[0.1] dark:bg-white/[0.07]">
            <button
              type="button"
              onClick={() => setActiveTab('ai')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium leading-none transition ${
                activeTab === 'ai'
                  ? 'bg-white text-[#1C1C1E] shadow-xs dark:bg-white/[0.16] dark:text-[#F5F5F7]'
                  : 'text-[#6E6E73] hover:text-[#1C1C1E] dark:text-[#98989D] dark:hover:text-[#F5F5F7]'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span>ИИ и письма</span>
              {(hasSavedKey || hasSavedOrKey) && (
                <span
                  title="Ключ сохранён"
                  className="h-2 w-2 rounded-full bg-[#34C759] dark:bg-[#30D158]"
                />
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('storage')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium leading-none transition ${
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
              <span>Хранилище и бэкап</span>
              {storageMode === 'supabase' && localBackupCount > 0 && (
                <span
                  title={`Есть ${localBackupCount} локальных заявок для переноса`}
                  className="h-2 w-2 rounded-full bg-[#007AFF] dark:bg-[#0A84FF]"
                />
              )}
            </button>
          </div>
        </div>

        <div className="safe-bottom-lg flex-1 space-y-3.5 overflow-y-auto px-5 pt-5 text-xs">
          {activeTab === 'ai' ? (
            <>
              <div className="rounded-2xl border border-slate-900/[0.1] bg-slate-900/[0.03] p-4 dark:border-white/[0.08] dark:bg-white/[0.04]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                    Основной ИИ · Gemini 4 Hydrogen
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium leading-none ${
                      hasSavedKey
                        ? 'bg-[#34C759]/15 text-[#1B7A34] dark:bg-[#30D158]/20 dark:text-[#30D158]'
                        : 'bg-slate-900/[0.07] text-[#6E6E73] dark:bg-white/[0.1] dark:text-[#98989D]'
                    }`}
                  >
                    {hasSavedKey ? 'Ключ подключён' : 'Ключ не задан'}
                  </span>
                </div>

                <p className="mt-1.5 flex items-start gap-1.5 text-[11px] leading-relaxed text-[#6E6E73] dark:text-[#98989D]">
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#34C759] dark:text-[#30D158]" />
                  <span>
                    Ключ хранится только локально в этом браузере. Он не отправляется в Supabase, GitHub и не попадает в JSON-бэкап.
                  </span>
                </p>

                <div className="relative mt-3">
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={apiKeyInput}
                    onChange={(e) => {
                      setApiKeyInput(e.target.value);
                      if (testResult) setTestResult(null);
                    }}
                    placeholder="AIzaSy..."
                    autoComplete="off"
                    spellCheck={false}
                    aria-label="API-ключ Google Gemini"
                    className="w-full rounded-xl border border-slate-900/[0.14] bg-white py-2 pr-10 pl-3 font-mono text-xs text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:focus:border-[#0066D6]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((v) => !v)}
                    aria-label={showKey ? 'Скрыть ключ' : 'Показать ключ'}
                    title={showKey ? 'Скрыть ключ' : 'Показать ключ'}
                    className="absolute top-1/2 right-2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-[#6E6E73] hover:bg-slate-900/[0.06] hover:text-[#1C1C1E] dark:text-[#98989D] dark:hover:bg-white/[0.1] dark:hover:text-[#F5F5F7]"
                  >
                    {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSaveKey}
                    className="ios-btn-blue inline-flex h-8 items-center justify-center gap-1.5 rounded-full px-3.5 text-xs leading-none"
                  >
                    <span>Сохранить ключ</span>
                  </button>

                  <button
                    type="button"
                    disabled={isTesting || !candidateKey}
                    onClick={() => void handleTestKey()}
                    className="inline-flex h-8 items-center justify-center gap-1.5 rounded-full border border-slate-900/[0.14] bg-white px-3.5 text-xs font-medium leading-none text-[#1C1C1E] transition hover:bg-slate-100 disabled:opacity-50 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
                  >
                    {isTesting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>{isTesting ? 'Проверяем...' : 'Проверить ключ'}</span>
                  </button>

                  {hasSavedKey && (
                    <button
                      type="button"
                      onClick={handleRemoveKey}
                      className="inline-flex h-8 items-center justify-center gap-1 rounded-full border border-[#FF3B30]/25 bg-[#FF3B30]/10 px-3 text-xs font-medium leading-none text-[#D70015] transition hover:bg-[#FF3B30]/15 dark:border-[#FF453A]/30 dark:bg-[#FF453A]/15 dark:text-[#FF6961]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Удалить</span>
                    </button>
                  )}
                </div>

                {testResult && (
                  <div
                    className={`mt-3 flex items-start gap-2 rounded-2xl border px-3 py-2.5 text-xs ${
                      testResult.ok
                        ? 'border-[#34C759]/30 bg-[#34C759]/10 text-[#1B7A34] dark:border-[#30D158]/30 dark:bg-[#30D158]/15 dark:text-[#30D158]'
                        : 'border-[#FF3B30]/25 bg-[#FF3B30]/10 text-[#D70015] dark:border-[#FF453A]/30 dark:bg-[#FF453A]/15 dark:text-[#FF6961]'
                    }`}
                  >
                    {testResult.ok ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                    ) : (
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    )}
                    <span>{testResult.message}</span>
                  </div>
                )}

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-900/[0.08] pt-3 dark:border-white/[0.08]">
                  <span className="text-[11px] text-[#6E6E73] dark:text-[#98989D]">
                    1. Включите VPN → 2. Create API key → 3. Вставьте выше
                  </span>
                  <a
                    href="https://aistudio.google.com/apikey"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-full border border-slate-900/[0.12] bg-white px-2.5 py-1 text-[11px] font-medium leading-none text-[#0062CC] hover:bg-slate-100 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#64D2FF] dark:hover:bg-white/[0.14]"
                  >
                    <span>Google AI Studio</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-900/[0.1] bg-slate-900/[0.03] p-4 dark:border-white/[0.08] dark:bg-white/[0.04]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                    Резервный ИИ · OpenRouter (бесплатно)
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium leading-none ${
                      hasSavedOrKey
                        ? 'bg-[#34C759]/15 text-[#1B7A34] dark:bg-[#30D158]/20 dark:text-[#30D158]'
                        : 'bg-slate-900/[0.07] text-[#6E6E73] dark:bg-white/[0.1] dark:text-[#98989D]'
                    }`}
                  >
                    {hasSavedOrKey ? 'Резерв подключён' : 'Не задан'}
                  </span>
                </div>

                <p className="mt-1.5 text-[11px] leading-relaxed text-[#6E6E73] dark:text-[#98989D]">
                  Автоматически подхватывает письмо, если Gemini 4 Hydrogen перегружена (503). Бесплатный тариф без банковской карты (модель <code className="font-mono">openrouter/free</code>).
                </p>

                <div className="relative mt-3">
                  <input
                    type={showOrKey ? 'text' : 'password'}
                    value={orKeyInput}
                    onChange={(e) => {
                      setOrKeyInput(e.target.value);
                      if (orTestResult) setOrTestResult(null);
                    }}
                    placeholder="sk-or-v1-..."
                    autoComplete="off"
                    spellCheck={false}
                    aria-label="API-ключ OpenRouter"
                    className="w-full rounded-xl border border-slate-900/[0.14] bg-white py-2 pr-10 pl-3 font-mono text-xs text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:focus:border-[#0066D6]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowOrKey((v) => !v)}
                    aria-label={showOrKey ? 'Скрыть ключ OpenRouter' : 'Показать ключ OpenRouter'}
                    title={showOrKey ? 'Скрыть ключ' : 'Показать ключ'}
                    className="absolute top-1/2 right-2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-[#6E6E73] hover:bg-slate-900/[0.06] hover:text-[#1C1C1E] dark:text-[#98989D] dark:hover:bg-white/[0.1] dark:hover:text-[#F5F5F7]"
                  >
                    {showOrKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSaveOrKey}
                    className="ios-btn-blue inline-flex h-8 items-center justify-center gap-1.5 rounded-full px-3.5 text-xs leading-none"
                  >
                    <span>Сохранить ключ</span>
                  </button>

                  <button
                    type="button"
                    disabled={isTestingOr || !candidateOrKey}
                    onClick={() => void handleTestOrKey()}
                    className="inline-flex h-8 items-center justify-center gap-1.5 rounded-full border border-slate-900/[0.14] bg-white px-3.5 text-xs font-medium leading-none text-[#1C1C1E] transition hover:bg-slate-100 disabled:opacity-50 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
                  >
                    {isTestingOr && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>{isTestingOr ? 'Проверяем...' : 'Проверить ключ'}</span>
                  </button>

                  {hasSavedOrKey && (
                    <button
                      type="button"
                      onClick={handleRemoveOrKey}
                      className="inline-flex h-8 items-center justify-center gap-1 rounded-full border border-[#FF3B30]/25 bg-[#FF3B30]/10 px-3 text-xs font-medium leading-none text-[#D70015] transition hover:bg-[#FF3B30]/15 dark:border-[#FF453A]/30 dark:bg-[#FF453A]/15 dark:text-[#FF6961]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Удалить</span>
                    </button>
                  )}
                </div>

                {orTestResult && (
                  <div
                    className={`mt-3 flex items-start gap-2 rounded-2xl border px-3 py-2.5 text-xs ${
                      orTestResult.ok
                        ? 'border-[#34C759]/30 bg-[#34C759]/10 text-[#1B7A34] dark:border-[#30D158]/30 dark:bg-[#30D158]/15 dark:text-[#30D158]'
                        : 'border-[#FF3B30]/25 bg-[#FF3B30]/10 text-[#D70015] dark:border-[#FF453A]/30 dark:bg-[#FF453A]/15 dark:text-[#FF6961]'
                    }`}
                  >
                    {orTestResult.ok ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                    ) : (
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    )}
                    <span>{orTestResult.message}</span>
                  </div>
                )}

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-900/[0.08] pt-3 dark:border-white/[0.08]">
                  <ol className="list-decimal space-y-1 pl-4 text-[11px] leading-relaxed text-[#6E6E73] dark:text-[#98989D]">
                    <li>Откройте OpenRouter и войдите через Google (карта не нужна).</li>
                    <li>
                      Нажмите <strong className="text-[#1C1C1E] dark:text-[#F5F5F7]">«Create API Key»</strong> и скопируйте ключ (<code className="font-mono">sk-or-v1-...</code>).
                    </li>
                    <li>
                      Вставьте ключ выше, нажмите <strong className="text-[#1C1C1E] dark:text-[#F5F5F7]">«Сохранить ключ»</strong> и <strong className="text-[#1C1C1E] dark:text-[#F5F5F7]">«Проверить ключ»</strong>.
                    </li>
                  </ol>
                  <a
                    href="https://openrouter.ai/settings/keys"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex shrink-0 items-center gap-1 rounded-full border border-slate-900/[0.12] bg-white px-2.5 py-1 text-[11px] font-medium leading-none text-[#0062CC] hover:bg-slate-100 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#64D2FF] dark:hover:bg-white/[0.14]"
                  >
                    <span>OpenRouter</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>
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
                  className="ios-btn-blue flex w-full items-center justify-between rounded-2xl px-3.5 py-2.5 text-[13px] leading-none"
                >
                  <span className="flex items-center gap-2">
                    <ArrowRightLeft className="h-4 w-4" />
                    <span>Перенести локальные заявки в Supabase ({localBackupCount})</span>
                  </span>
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
