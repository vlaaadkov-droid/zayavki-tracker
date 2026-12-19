import { useEffect, useRef, useState } from 'react';
import {
  Building2,
  Check,
  ChevronDown,
  ClipboardList,
  FileSpreadsheet,
  HelpCircle,
  Home,
  Layers,
  LogOut,
  Moon,
  Package,
  Plus,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sun,
  UserPen,
  Wallet,
} from 'lucide-react';
import { formatShortPersonName, getInitials } from '../utils/avatar';
import { getAppBuildLabel } from '../utils/appUpdate';
import { sanitizeAvatarUrl } from '../utils/urlSecurity';
import { BrandLogoOrbit, BrandWordmark } from './BrandMark';
import { NotificationsPopover } from './NotificationsPopover';
import type { Theme } from '../hooks/useTheme';
import type { AppNotification, AppView, OrgRole, StorageMode } from '../types/procurement';

interface HeaderProps {
  theme: Theme;
  onToggleTheme: () => void;
  onSelectTheme?: (nextTheme: Theme) => void;
  activeView: AppView;
  onChangeView: (view: AppView) => void;
  catalogCount: number;
  pendingApprovalsCount: number;
  showBudgetsTab?: boolean;
  unsetBudgetsCount?: number;
  organizationName?: string | null;
  orgRole?: OrgRole | null;
  orgPosition?: string | null;
  userFullName?: string;
  userEmail?: string | null;
  userAvatarUrl?: string;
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
  onOpenProfile?: () => void;
  onSignOut?: () => void;
  onTriggerExcelUpload: () => void;
  onOpenQuickDraft: () => void;
  onOpenWelcome?: () => void;
  hasAppUpdate?: boolean;
  onHardRefreshApp?: () => void;
}

export function Header({
  theme,
  onToggleTheme,
  onSelectTheme,
  activeView,
  onChangeView,
  catalogCount,
  pendingApprovalsCount,
  showBudgetsTab = false,
  unsetBudgetsCount = 0,
  organizationName,
  orgRole,
  userFullName = '',
  userEmail = null,
  userAvatarUrl = '',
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
  onOpenProfile,
  onSignOut,
  onTriggerExcelUpload,
  onOpenQuickDraft,
  onOpenWelcome,
  hasAppUpdate = false,
  onHardRefreshApp,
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
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const [isThemeMenuOpen, setIsThemeMenuOpen] = useState(false);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const profileMenuRef = useRef<HTMLDivElement | null>(null);
  const themeMenuRef = useRef<HTMLDivElement | null>(null);
  const themeButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    if (!isProfileMenuOpen) return;
    const handleOutside = (event: MouseEvent | TouchEvent) => {
      if (
        profileMenuRef.current &&
        !profileMenuRef.current.contains(event.target as Node)
      ) {
        setIsProfileMenuOpen(false);
      }
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsProfileMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isProfileMenuOpen]);

  useEffect(() => {
    if (!isThemeMenuOpen) return;
    const handleOutside = (event: MouseEvent | TouchEvent) => {
      if (
        themeMenuRef.current &&
        !themeMenuRef.current.contains(event.target as Node)
      ) {
        setIsThemeMenuOpen(false);
      }
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsThemeMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isThemeMenuOpen]);

  const applyThemeWithTransition = (nextTheme: Theme) => {
    setIsThemeMenuOpen(false);
    if (nextTheme === theme) return;

    const triggerChange = () => {
      if (onSelectTheme) {
        onSelectTheme(nextTheme);
      } else {
        onToggleTheme();
      }
    };

    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => { ready: Promise<void> };
    };
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const triggerEl = themeButtonRef.current;
    if (!doc.startViewTransition || reduced || !triggerEl) {
      triggerChange();
      return;
    }

    const rect = triggerEl.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const endRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y)
    );
    const transition = doc.startViewTransition(() => {
      triggerChange();
    });
    transition.ready.then(() => {
      const points = 40;
      const steps = [0, 0.16, 0.34, 0.54, 0.74, 0.9, 1];
      const keyframes = steps.map((progress, stepIdx) => {
        if (progress === 0) {
          const zeroPts = Array.from({ length: points }, () => `${x}px ${y}px`);
          return `polygon(${zeroPts.join(', ')})`;
        }
        if (progress === 1) {
          const fullR = endRadius * 1.25;
          const fullPts = Array.from({ length: points }, (_, i) => {
            const angle = (i / points) * Math.PI * 2;
            return `${(x + Math.cos(angle) * fullR).toFixed(1)}px ${(y + Math.sin(angle) * fullR).toFixed(1)}px`;
          });
          return `polygon(${fullPts.join(', ')})`;
        }
        const baseR = endRadius * progress;
        const jaggedAmp = Math.sin(progress * Math.PI) * 0.28;
        const pts = Array.from({ length: points }, (_, i) => {
          const angle = (i / points) * Math.PI * 2;
          const wave =
            Math.sin(angle * 5 + stepIdx * 1.1) * 0.5 +
            Math.cos(angle * 9 - stepIdx * 0.8) * 0.35 +
            Math.sin(angle * 15 + stepIdx * 1.7) * 0.25;
          const r = Math.max(0, baseR * (1 + wave * jaggedAmp));
          return `${(x + Math.cos(angle) * r).toFixed(1)}px ${(y + Math.sin(angle) * r).toFixed(1)}px`;
        });
        return `polygon(${pts.join(', ')})`;
      });

      document.documentElement.animate(
        {
          clipPath: keyframes,
          opacity: [0, 0.28, 0.58, 0.82, 0.95, 0.99, 1],
        },
        {
          duration: 850,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          fill: 'forwards',
          pseudoElement: '::view-transition-new(root)',
        }
      );
      document.documentElement.animate(
        {
          opacity: [1, 0.82, 0.6, 0.36, 0.14, 0],
        },
        {
          duration: 850,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          fill: 'forwards',
          pseudoElement: '::view-transition-old(root)',
        }
      );
    }).catch(() => {});
  };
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
          className={`ios-pill-btn relative z-10 shrink-0 md:flex-initial inline-flex h-8 md:h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2 xl:px-2.5 text-[12.5px] sm:text-[13px] transition-colors ${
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
          className={`ios-pill-btn relative z-10 shrink-0 md:flex-initial inline-flex h-8 md:h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2 xl:px-2.5 text-[12.5px] sm:text-[13px] transition-colors ${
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
      <div className="w-full px-3 py-2.5 sm:px-6 lg:px-8 space-y-2 md:space-y-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => onChangeView('home')}
              title="На главную (Командный центр)"
              className="group flex shrink-0 items-center gap-1.5 rounded-2xl pr-0.5 text-left transition hover:opacity-90 active:scale-[0.98] sm:gap-2.5 sm:pr-1"
            >
              <BrandLogoOrbit size="sm" />
              <div className="py-0.5">
                <BrandWordmark size="sm" as="h1" />
                {organizationName && (
                  <div className="hidden sm:block max-w-[190px] truncate text-[10.5px] font-medium text-[#475569] dark:text-[#94A3B8]">
                    {organizationName}
                  </div>
                )}
              </div>
            </button>

            <div className="hidden md:block min-w-0 shrink">{viewSwitcher}</div>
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
                className="hidden sm:inline-flex h-9 w-9 md:h-10 md:w-10 items-center justify-center rounded-full border border-[#2563EB]/[0.20] bg-[#F7FAFF] text-[#0F172A] shadow-xs transition hover:-translate-y-0.5 hover:border-[#0062CC]/45 hover:bg-white active:translate-y-px dark:border-white/[0.14] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.15]"
              >
                <HelpCircle className="h-[18px] w-[18px]" />
              </button>
            )}

            <div ref={themeMenuRef} className="relative">
              <button
                ref={themeButtonRef}
                type="button"
                onClick={() => setIsThemeMenuOpen((v) => !v)}
                aria-expanded={isThemeMenuOpen}
                aria-label="Выбор оформления"
                title="Оформление"
                className="inline-flex h-9 w-9 md:h-10 md:w-10 items-center justify-center rounded-full border border-[#2563EB]/[0.20] bg-[#F7FAFF] text-[#0F172A] shadow-xs transition hover:-translate-y-0.5 hover:border-[#0062CC]/45 hover:bg-white active:scale-95 active:translate-y-px dark:border-white/[0.14] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.15]"
              >
                {theme === 'light' ? (
                  <Sun className="h-[18px] w-[18px] transition-transform duration-300 hover:rotate-45" />
                ) : theme === 'glass' ? (
                  <Layers className="h-[18px] w-[18px] transition-transform duration-300 hover:scale-105" />
                ) : (
                  <Moon className="h-[18px] w-[18px] transition-transform duration-300 hover:-rotate-12" />
                )}
              </button>

              {isThemeMenuOpen && (
                <div className="ios-sheet ios-popover-anim absolute right-0 top-full z-50 mt-2 w-44 overflow-hidden rounded-2xl p-1.5 shadow-xl">
                  {(
                    [
                      { id: 'light', label: 'Светлая', icon: Sun },
                      { id: 'dark', label: 'Тёмная', icon: Moon },
                      { id: 'glass', label: 'Стекло', icon: Layers },
                    ] as const
                  ).map(({ id, label, icon: Icon }) => {
                    const isSelected = theme === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => applyThemeWithTransition(id)}
                        className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-medium transition ${
                          isSelected
                            ? 'bg-[#0062CC]/12 text-[#0058B8] dark:bg-white/[0.12] dark:text-[#F5F5F7]'
                            : 'text-[#0F172A] hover:bg-[#0F172A]/[0.06] dark:text-[#E2E8F0] dark:hover:bg-white/[0.14]'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5 shrink-0" />
                        <span>{label}</span>
                        {isSelected && (
                          <Check className="ml-auto h-3.5 w-3.5 text-[#0A84FF]" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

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
                  title="Загрузить заявку из Excel (.xlsx)"
                  className="ios-pill-btn hidden sm:inline-flex h-9 md:h-10 items-center justify-center gap-1.5 rounded-full border border-slate-900/[0.18] bg-white px-3 2xl:px-4 text-xs md:text-[13.5px] font-medium text-[#0F172A] shadow-xs transition hover:bg-slate-50 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
                >
                  <FileSpreadsheet className="h-4 w-4 text-[#475569] dark:text-[#CBD5E1]" />
                  <span className="hidden sm:inline 2xl:hidden">Excel</span>
                  <span className="hidden 2xl:inline">Загрузить Excel</span>
                </button>

                <button
                  type="button"
                  onClick={onOpenQuickDraft}
                  aria-label="Создать новую заявку"
                  title="Создать новую заявку"
                  className="ios-btn-blue inline-flex h-9 w-9 md:h-10 items-center justify-center gap-1.5 rounded-full p-0 text-[13px] md:text-[13.5px] sm:w-auto sm:px-3 2xl:px-4"
                >
                  <Plus className="h-4 w-4 stroke-[2.5]" />
                  <span className="hidden sm:inline 2xl:hidden">Заявка</span>
                  <span className="hidden 2xl:inline">Новая заявка</span>
                </button>
              </>
            )}

            {onOpenProfile && (
              <div ref={profileMenuRef} className="relative">
                <div
                  className={`relative inline-flex overflow-hidden rounded-full p-[1.5px] transition ${
                    isOnline
                      ? 'shadow-[0_0_12px_rgba(48,209,88,0.22)]'
                      : 'border border-[#2563EB]/[0.20] dark:border-white/[0.14]'
                  }`}
                >
                  {isOnline && (
                    <span
                      aria-hidden="true"
                      className="profile-orbit-rotor profile-orbit-green"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => setIsProfileMenuOpen((v) => !v)}
                    aria-expanded={isProfileMenuOpen}
                    aria-label="Меню профиля"
                    title={userFullName || userEmail || 'Профиль'}
                    className="relative z-10 inline-flex h-9 md:h-10 items-center gap-2 rounded-full bg-[#F7FAFF] p-0.5 2xl:pr-3 text-left transition hover:bg-white dark:bg-[#131C2E] dark:hover:bg-[#1C2840]"
                  >
                    <span className="relative inline-flex h-8 w-8 md:h-9 md:w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-[#0A84FF] to-[#0058B8] text-xs font-bold text-white">
                      {sanitizeAvatarUrl(userAvatarUrl) ? (
                        <img
                          src={sanitizeAvatarUrl(userAvatarUrl)}
                          alt={userFullName || 'Профиль'}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <span>{getInitials(userFullName, userEmail)}</span>
                      )}
                    </span>
                    <span className="hidden 2xl:block max-w-[140px] leading-tight">
                      <span className="block truncate text-[12px] font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                        {formatShortPersonName(userFullName, userEmail)}
                      </span>
                    </span>
                    <ChevronDown className="hidden 2xl:block h-3.5 w-3.5 shrink-0 text-[#475569] dark:text-[#CBD5E1]" />
                  </button>
                </div>

                {isProfileMenuOpen && (
                  <div className="ios-sheet absolute right-0 top-full z-50 mt-2 w-56 overflow-hidden rounded-2xl p-1.5 shadow-xl">
                    <div className="border-b border-slate-900/[0.08] px-3 py-2 dark:border-white/[0.08]">
                      <div className="truncate text-xs font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                        {userFullName || 'Профиль'}
                      </div>
                      {userEmail && (
                        <div className="truncate text-[11px] text-[#475569] dark:text-[#94A3B8]">
                          {userEmail}
                        </div>
                      )}
                    </div>
                    <div className="mt-1 space-y-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setIsProfileMenuOpen(false);
                          onOpenProfile();
                        }}
                        className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-[#0F172A] transition hover:bg-slate-100 dark:text-[#F5F5F7] dark:hover:bg-white/[0.1]"
                      >
                        <UserPen className="h-3.5 w-3.5 text-[#0062CC] dark:text-[#64D2FF]" />
                        <span>Редактировать профиль</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsProfileMenuOpen(false);
                          onOpenSettings();
                        }}
                        className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-[#0F172A] transition hover:bg-slate-100 dark:text-[#F5F5F7] dark:hover:bg-white/[0.1]"
                      >
                        <Settings className="h-3.5 w-3.5 text-[#475569] dark:text-[#CBD5E1]" />
                        <span>Настройки</span>
                      </button>
                      {onHardRefreshApp && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsProfileMenuOpen(false);
                            onHardRefreshApp();
                          }}
                          className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-[#0F172A] transition hover:bg-slate-100 dark:text-[#F5F5F7] dark:hover:bg-white/[0.1]"
                        >
                          <RefreshCw className="h-3.5 w-3.5 text-[#0062CC] dark:text-[#64D2FF]" />
                          <span className="flex-1">Обновить приложение</span>
                          {hasAppUpdate && (
                            <span
                              title="Доступна новая версия"
                              className="h-2 w-2 shrink-0 rounded-full bg-[#34C759] dark:bg-[#30D158]"
                            />
                          )}
                        </button>
                      )}
                      {onSignOut && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsProfileMenuOpen(false);
                            onSignOut();
                          }}
                          className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-[#D70015] transition hover:bg-[#FF3B30]/10 dark:text-[#FF6961] dark:hover:bg-[#FF453A]/15"
                        >
                          <LogOut className="h-3.5 w-3.5" />
                          <span>Выйти</span>
                        </button>
                      )}
                    </div>
                    <div className="mt-1 border-t border-slate-900/[0.08] px-3 py-1.5 text-[10.5px] text-[#64748B] dark:border-white/[0.08] dark:text-[#94A3B8]">
                      Версия от {getAppBuildLabel()}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* На телефонах переключатель Заявки / Каталог аккуратно вынесен на вторую строку */}
        <div className="md:hidden">{viewSwitcher}</div>
      </div>
    </header>
  );
}
