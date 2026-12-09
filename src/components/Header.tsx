import { useEffect, useRef, useState } from 'react';
import {
  Building2,
  ClipboardList,
  FileSpreadsheet,
  HelpCircle,
  Home,
  Moon,
  Package,
  Plus,
  Settings,
  ShieldCheck,
  Sun,
  Wallet,
} from 'lucide-react';
import { BrandLogoOrbit, BrandWordmark } from './BrandMark';
import { NotificationsPopover } from './NotificationsPopover';
import type { Theme } from '../hooks/useTheme';
import type { AppNotification, AppView, OrgRole, StorageMode } from '../types/procurement';

interface HeaderProps {
  theme: Theme;
  onToggleTheme: () => void;
  activeView: AppView;
  onChangeView: (view: AppView) => void;
  catalogCount: number;
  pendingApprovalsCount: number;
  showBudgetsTab?: boolean;
  unsetBudgetsCount?: number;
  organizationName?: string | null;
  orgRole?: OrgRole | null;
  orgPosition?: string | null;
  storageMode: StorageMode;
  localBackupPendingCount: number;
  notifications: AppNotification[];
  unreadNotificationsCount: number;
  pushSupported: boolean;
  needsIosPwaInstall: boolean;
  isPushSubscribed: boolean;
  isPushBusy: boolean;
  isTestingPush?: boolean;
  onTogglePush: () => Promise<void>;
  onSendTestPush?: () => Promise<void>;
  onMarkNotificationRead: (id: string) => Promise<void>;
  onMarkAllNotificationsRead: () => Promise<void>;
  onArchiveAllNotifications?: () => Promise<void>;
  onOpenNotificationTarget: (notification: AppNotification) => void;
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
  pendingApprovalsCount,
  showBudgetsTab = false,
  unsetBudgetsCount = 0,
  organizationName,
  orgRole,
  storageMode,
  localBackupPendingCount,
  notifications,
  unreadNotificationsCount,
  pushSupported,
  needsIosPwaInstall,
  isPushSubscribed,
  isPushBusy,
  isTestingPush = false,
  onTogglePush,
  onSendTestPush,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onArchiveAllNotifications,
  onOpenNotificationTarget,
  onOpenSettings,
  onTriggerExcelUpload,
  onOpenQuickDraft,
  onOpenWelcome,
}: HeaderProps) {
  const showApprovalsTab =
    !organizationName ||
    orgRole === 'director' ||
    orgRole === 'admin' ||
    pendingApprovalsCount > 0;
  const hideCreateButtons = Boolean(organizationName && orgRole === 'director');

  const navRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Partial<Record<AppView, HTMLButtonElement | null>>>({});
  const [hoveredView, setHoveredView] = useState<AppView | null>(null);
  const [pillStyle, setPillStyle] = useState<{ left: number; width: number; opacity: number }>({
    left: 0,
    width: 0,
    opacity: 0,
  });

  useEffect(() => {
    const updatePill = () => {
      const targetView = hoveredView ?? activeView;
      const btn = tabRefs.current[targetView];
      const container = navRef.current;
      if (!btn || !container) {
        setPillStyle((prev) => ({ ...prev, opacity: 0 }));
        return;
      }
      setPillStyle({
        left: btn.offsetLeft,
        width: btn.offsetWidth,
        opacity: 1,
      });
    };
    updatePill();
    window.addEventListener('resize', updatePill);
    return () => window.removeEventListener('resize', updatePill);
  }, [activeView, hoveredView, pendingApprovalsCount, catalogCount, showApprovalsTab, showBudgetsTab]);

  const viewSwitcher = (
    <div
      ref={navRef}
      onMouseLeave={() => setHoveredView(null)}
      className="no-scrollbar relative inline-flex max-w-full w-full md:w-auto overflow-x-auto touch-pan-x rounded-full border border-[#2563EB]/[0.18] bg-[#E3EEFD] p-1 dark:border-white/[0.12] dark:bg-white/[0.08]"
    >
      <span
        aria-hidden="true"
        style={{
          left: `${pillStyle.left}px`,
          width: `${pillStyle.width}px`,
          opacity: pillStyle.opacity,
        }}
        className="pointer-events-none absolute top-1 bottom-1 rounded-full bg-white/95 shadow-sm ring-1 ring-slate-900/[0.08] backdrop-blur-md transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] dark:bg-white/[0.16] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_4px_12px_rgba(0,0,0,0.25)] dark:ring-white/[0.14]"
      />
      <button
        ref={(el) => {
          tabRefs.current.home = el;
        }}
        type="button"
        onMouseEnter={() => setHoveredView('home')}
        onClick={() => onChangeView('home')}
        className={`ios-pill-btn relative z-10 shrink-0 md:flex-initial inline-flex h-8 md:h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2.5 lg:px-3 text-[12.5px] sm:text-[13px] transition-colors ${
          activeView === 'home'
            ? 'font-semibold text-[#0F172A] dark:text-[#F5F5F7]'
            : 'font-medium text-[#334155] hover:text-[#0F172A] dark:text-[#CBD5E1] dark:hover:text-[#F5F5F7]'
        }`}
      >
        <Home className="hidden h-4 w-4 shrink-0 opacity-80 2xl:inline" />
        <span>Главная</span>
      </button>
      <button
        ref={(el) => {
          tabRefs.current.requests = el;
        }}
        type="button"
        onMouseEnter={() => setHoveredView('requests')}
        onClick={() => onChangeView('requests')}
        className={`ios-pill-btn relative z-10 shrink-0 md:flex-initial inline-flex h-8 md:h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2.5 lg:px-3 text-[12.5px] sm:text-[13px] transition-colors ${
          activeView === 'requests'
            ? 'font-semibold text-[#0F172A] dark:text-[#F5F5F7]'
            : 'font-medium text-[#334155] hover:text-[#0F172A] dark:text-[#CBD5E1] dark:hover:text-[#F5F5F7]'
        }`}
      >
        <ClipboardList className="hidden h-4 w-4 shrink-0 opacity-80 2xl:inline" />
        <span>Заявки</span>
      </button>
      {showApprovalsTab && (
        <button
          ref={(el) => {
            tabRefs.current.approvals = el;
          }}
          type="button"
          onMouseEnter={() => setHoveredView('approvals')}
          onClick={() => onChangeView('approvals')}
          className={`ios-pill-btn relative z-10 shrink-0 md:flex-initial inline-flex h-8 md:h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2.5 lg:px-3 text-[12.5px] sm:text-[13px] transition-colors ${
            activeView === 'approvals'
              ? 'font-semibold text-[#0F172A] dark:text-[#F5F5F7]'
              : 'font-medium text-[#334155] hover:text-[#0F172A] dark:text-[#CBD5E1] dark:hover:text-[#F5F5F7]'
          }`}
        >
          <ShieldCheck className="hidden h-4 w-4 shrink-0 opacity-80 2xl:inline" />
          <span>Согласование</span>
          {pendingApprovalsCount > 0 && (
            <span className="inline-flex min-w-[18px] items-center justify-center rounded-full bg-[#FF3B30] px-1.5 text-[11px] font-bold leading-4 text-white tabular-nums dark:bg-[#FF453A]">
              {pendingApprovalsCount}
            </span>
          )}
        </button>
      )}
      {showBudgetsTab && (
        <button
          ref={(el) => {
            tabRefs.current.budgets = el;
          }}
          type="button"
          onMouseEnter={() => setHoveredView('budgets')}
          onClick={() => onChangeView('budgets')}
          className={`ios-pill-btn relative z-10 shrink-0 md:flex-initial inline-flex h-8 md:h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2.5 lg:px-3 text-[12.5px] sm:text-[13px] transition-colors ${
            activeView === 'budgets'
              ? 'font-semibold text-[#0F172A] dark:text-[#F5F5F7]'
              : 'font-medium text-[#334155] hover:text-[#0F172A] dark:text-[#CBD5E1] dark:hover:text-[#F5F5F7]'
          }`}
        >
          <Wallet className="hidden h-4 w-4 shrink-0 opacity-80 2xl:inline" />
          <span>Бюджеты</span>
          {unsetBudgetsCount > 0 && (
            <span
              title={`Не задан лимит для ${unsetBudgetsCount} площ.`}
              className="h-2 w-2 shrink-0 rounded-full bg-[#FF9500] dark:bg-[#FFD60A]"
            />
          )}
        </button>
      )}
      <button
        ref={(el) => {
          tabRefs.current.catalog = el;
        }}
        type="button"
        onMouseEnter={() => setHoveredView('catalog')}
        onClick={() => onChangeView('catalog')}
        className={`ios-pill-btn relative z-10 shrink-0 md:flex-initial inline-flex h-8 md:h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2.5 lg:px-3 text-[12.5px] sm:text-[13px] transition-colors ${
          activeView === 'catalog'
            ? 'font-semibold text-[#0F172A] dark:text-[#F5F5F7]'
            : 'font-medium text-[#334155] hover:text-[#0F172A] dark:text-[#CBD5E1] dark:hover:text-[#F5F5F7]'
        }`}
      >
        <Package className="hidden h-4 w-4 shrink-0 opacity-80 2xl:inline" />
        <span>Каталог</span>
        <span className="hidden sm:inline font-mono text-xs opacity-80 tabular-nums">
          {catalogCount}
        </span>
      </button>
      <button
        ref={(el) => {
          tabRefs.current.company = el;
        }}
        type="button"
        onMouseEnter={() => setHoveredView('company')}
        onClick={() => onChangeView('company')}
        className={`ios-pill-btn relative z-10 shrink-0 md:flex-initial inline-flex h-8 md:h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2.5 lg:px-3 text-[12.5px] sm:text-[13px] transition-colors ${
          activeView === 'company'
            ? 'font-semibold text-[#0F172A] dark:text-[#F5F5F7]'
            : 'font-medium text-[#334155] hover:text-[#0F172A] dark:text-[#CBD5E1] dark:hover:text-[#F5F5F7]'
        }`}
      >
        <Building2 className="hidden h-4 w-4 shrink-0 opacity-80 2xl:inline" />
        <span>Компания</span>
      </button>
    </div>
  );

  return (
    <header className="ios-glass safe-top safe-x sticky top-0 z-30 border-b border-[#2563EB]/[0.16] dark:border-white/[0.1]">
      <div className="mx-auto max-w-[1440px] px-2.5 py-2.5 sm:px-6 space-y-2 md:space-y-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden sm:gap-3">
            <button
              type="button"
              onClick={() => onChangeView('home')}
              title="На главную (Командный центр)"
              className="group flex shrink-0 items-center gap-1.5 rounded-2xl pr-0.5 text-left transition hover:opacity-90 active:scale-[0.98] sm:gap-2.5 sm:pr-1"
            >
              <BrandLogoOrbit size="sm" />
              <div className="py-0.5">
                <BrandWordmark size="sm" as="h1" />
              </div>
            </button>

            <div className="hidden md:block shrink-0">{viewSwitcher}</div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {storageMode === 'supabase' && (
              <NotificationsPopover
                notifications={notifications}
                unreadCount={unreadNotificationsCount}
                pushSupported={pushSupported}
                needsIosPwaInstall={needsIosPwaInstall}
                isPushSubscribed={isPushSubscribed}
                isPushBusy={isPushBusy}
                isTestingPush={isTestingPush}
                onTogglePush={onTogglePush}
                onSendTestPush={onSendTestPush}
                onMarkRead={onMarkNotificationRead}
                onMarkAllRead={onMarkAllNotificationsRead}
                onArchiveAll={onArchiveAllNotifications}
                onOpenNotificationTarget={onOpenNotificationTarget}
              />
            )}

            {onOpenWelcome && (
              <button
                type="button"
                onClick={onOpenWelcome}
                aria-label="Как пользоваться приложением"
                title="Как пользоваться приложением"
                className="hidden min-[420px]:inline-flex h-9 w-9 md:h-10 md:w-10 items-center justify-center rounded-full border border-[#2563EB]/[0.20] bg-[#F7FAFF] text-[#0F172A] shadow-xs transition hover:-translate-y-0.5 hover:border-[#0062CC]/45 hover:bg-white active:translate-y-px dark:border-white/[0.14] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.15]"
              >
                <HelpCircle className="h-[18px] w-[18px]" />
              </button>
            )}

            <button
              type="button"
              onClick={(e) => {
                const doc = document as Document & {
                  startViewTransition?: (cb: () => void) => { ready: Promise<void> };
                };
                const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
                if (!doc.startViewTransition || reduced) {
                  onToggleTheme();
                  return;
                }
                const rect = e.currentTarget.getBoundingClientRect();
                const x = rect.left + rect.width / 2;
                const y = rect.top + rect.height / 2;
                const endRadius = Math.hypot(
                  Math.max(x, window.innerWidth - x),
                  Math.max(y, window.innerHeight - y)
                );
                const transition = doc.startViewTransition(() => {
                  onToggleTheme();
                });
                transition.ready.then(() => {
                  document.documentElement.animate(
                    {
                      clipPath: [
                        `circle(0px at ${x}px ${y}px)`,
                        `circle(${endRadius}px at ${x}px ${y}px)`,
                      ],
                    },
                    {
                      duration: 520,
                      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                      pseudoElement: '::view-transition-new(root)',
                    }
                  );
                }).catch(() => {});
              }}
              aria-label={theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему'}
              title={theme === 'dark' ? 'Светлая тема' : 'Тёмная тема'}
              className="inline-flex h-9 w-9 md:h-10 md:w-10 items-center justify-center rounded-full border border-[#2563EB]/[0.20] bg-[#F7FAFF] text-[#0F172A] shadow-xs transition hover:-translate-y-0.5 hover:border-[#0062CC]/45 hover:bg-white active:scale-95 active:translate-y-px dark:border-white/[0.14] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.15]"
            >
              {theme === 'dark' ? (
                <Sun className="h-[18px] w-[18px] transition-transform duration-300 hover:rotate-45" />
              ) : (
                <Moon className="h-[18px] w-[18px] transition-transform duration-300 hover:-rotate-12" />
              )}
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Настройки"
              title={
                storageMode === 'supabase'
                  ? 'Настройки · Облачная синхронизация активна'
                  : 'Настройки · Локальный режим'
              }
              className="group relative inline-flex h-9 w-9 md:h-10 md:w-10 items-center justify-center rounded-full border border-[#2563EB]/[0.20] bg-[#F7FAFF] text-[#0F172A] shadow-xs transition hover:-translate-y-0.5 hover:border-[#0062CC]/45 hover:bg-white active:scale-95 active:translate-y-px dark:border-white/[0.14] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.15]"
            >
              <Settings className="h-[18px] w-[18px] transition-transform duration-300 group-hover:rotate-45 group-active:rotate-90" />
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

            {!hideCreateButtons && (
              <>
                <button
                  type="button"
                  onClick={onTriggerExcelUpload}
                  className="ios-pill-btn hidden sm:inline-flex h-9 md:h-10 items-center justify-center gap-1.5 rounded-full border border-slate-900/[0.18] bg-white px-4 text-xs md:text-[13.5px] font-medium text-[#0F172A] shadow-xs transition hover:bg-slate-50 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
                >
                  <FileSpreadsheet className="h-4 w-4 text-[#475569] dark:text-[#CBD5E1]" />
                  <span>Загрузить Excel</span>
                </button>

                <button
                  type="button"
                  onClick={onOpenQuickDraft}
                  aria-label="Создать новую заявку"
                  className="ios-btn-blue inline-flex h-9 w-9 md:h-10 items-center justify-center gap-1.5 rounded-full p-0 text-[13px] md:text-[13.5px] sm:w-auto sm:px-4"
                >
                  <Plus className="h-4 w-4 stroke-[2.5]" />
                  <span className="hidden sm:inline">Новая заявка</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* На телефонах переключатель Заявки / Каталог аккуратно вынесен на вторую строку */}
        <div className="md:hidden">{viewSwitcher}</div>
      </div>
    </header>
  );
}
