import { ClipboardList, FileSpreadsheet, Moon, Plus, Settings, Sun } from 'lucide-react';
import type { Theme } from '../hooks/useTheme';
import type { AppView, StorageMode } from '../types/procurement';

interface HeaderProps {
  theme: Theme;
  onToggleTheme: () => void;
  activeView: AppView;
  onChangeView: (view: AppView) => void;
  catalogCount: number;
  storageMode: StorageMode;
  localBackupPendingCount: number;
  onOpenSettings: () => void;
  onTriggerExcelUpload: () => void;
  onOpenQuickDraft: () => void;
  onOpenWelcome?: () => void;
}

export function Header({
  theme,
  onToggleTheme,
  activeView,
  onChangeView,
  catalogCount,
  storageMode,
  localBackupPendingCount,
  onOpenSettings,
  onTriggerExcelUpload,
  onOpenQuickDraft,
  onOpenWelcome,
}: HeaderProps) {
  const viewSwitcher = (
    <div className="inline-flex w-full md:w-auto rounded-full border border-slate-900/[0.12] bg-slate-900/[0.06] p-0.5 dark:border-white/[0.1] dark:bg-white/[0.07]">
      <button
        type="button"
        onClick={() => onChangeView('requests')}
        className={`ios-pill-btn flex-1 md:flex-initial inline-flex h-7 items-center justify-center rounded-full px-3 text-xs font-medium transition ${
          activeView === 'requests'
            ? 'bg-white text-[#1C1C1E] shadow-xs dark:bg-white/[0.16] dark:text-[#F5F5F7]'
            : 'text-[#6E6E73] hover:text-[#1C1C1E] dark:text-[#98989D] dark:hover:text-[#F5F5F7]'
        }`}
      >
        <span>Заявки</span>
      </button>
      <button
        type="button"
        onClick={() => onChangeView('catalog')}
        className={`ios-pill-btn flex-1 md:flex-initial inline-flex h-7 items-center justify-center gap-1 rounded-full px-3 text-xs font-medium transition ${
          activeView === 'catalog'
            ? 'bg-white text-[#1C1C1E] shadow-xs dark:bg-white/[0.16] dark:text-[#F5F5F7]'
            : 'text-[#6E6E73] hover:text-[#1C1C1E] dark:text-[#98989D] dark:hover:text-[#F5F5F7]'
        }`}
      >
        <span>Каталог</span>
        <span className="font-mono text-[11px] opacity-70 tabular-nums">{catalogCount}</span>
      </button>
    </div>
  );

  return (
    <header className="ios-glass safe-top safe-x sticky top-0 z-30 border-b border-slate-900/[0.12] dark:border-white/[0.1]">
      <div className="mx-auto max-w-[1440px] px-3 py-2.5 sm:px-6 space-y-2 md:space-y-0">
        <div className="flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onOpenWelcome}
              title="Показать приветственное окно"
              className="group flex items-center gap-2.5 min-w-0 rounded-2xl pr-1.5 text-left transition hover:opacity-85 active:scale-[0.98]"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-900/[0.12] bg-slate-900/[0.05] text-[#1C1C1E] transition group-hover:border-[#0062CC]/30 group-hover:bg-[#0062CC]/10 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:group-hover:border-[#0A84FF]/35 dark:group-hover:bg-[#0A84FF]/15">
                <ClipboardList className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h1 className="truncate text-sm font-semibold tracking-tight text-[#1C1C1E] sm:text-base dark:text-[#F5F5F7]">
                  Трекер заявок
                </h1>
                <p className="hidden text-[11px] text-[#6E6E73] lg:block dark:text-[#98989D]">
                  Оборудование, материалы, счета и каталог
                </p>
              </div>
            </button>

            <div className="hidden md:block">{viewSwitcher}</div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему'}
              title={theme === 'dark' ? 'Светлая тема' : 'Тёмная тема'}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-900/[0.12] bg-white text-[#1C1C1E] transition hover:bg-slate-100 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Настройки"
              title={
                storageMode === 'supabase'
                  ? 'Настройки · Supabase подключён'
                  : 'Настройки · Локальный режим'
              }
              className="relative inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-900/[0.12] bg-white text-[#1C1C1E] transition hover:bg-slate-100 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
            >
              <Settings className="h-4 w-4" />
              {storageMode === 'supabase' && (
                <span
                  aria-hidden="true"
                  className={`absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-white dark:ring-[#1C1C1E] ${
                    localBackupPendingCount > 0
                      ? 'bg-[#007AFF] dark:bg-[#0A84FF]'
                      : 'bg-[#34C759] dark:bg-[#30D158]'
                  }`}
                />
              )}
            </button>

            <button
              type="button"
              onClick={onTriggerExcelUpload}
              className="ios-pill-btn hidden sm:inline-flex h-8 items-center justify-center gap-1.5 rounded-full border border-slate-900/[0.12] bg-white px-3.5 text-xs font-medium text-[#1C1C1E] transition hover:bg-slate-100 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-[#6E6E73] dark:text-[#98989D]" />
              <span>Загрузить Excel</span>
            </button>

            <button
              type="button"
              onClick={onOpenQuickDraft}
              aria-label="Создать новую заявку"
              className="ios-btn-blue inline-flex h-8 items-center justify-center gap-1.5 rounded-full px-3 sm:px-3.5 text-[13px] transition active:scale-[0.98]"
            >
              <Plus className="h-3.5 w-3.5 stroke-[2.5]" />
              <span className="hidden sm:inline">Новая заявка</span>
            </button>
          </div>
        </div>

        {/* На телефонах переключатель Заявки / Каталог аккуратно вынесен на вторую строку */}
        <div className="md:hidden">{viewSwitcher}</div>
      </div>
    </header>
  );
}
