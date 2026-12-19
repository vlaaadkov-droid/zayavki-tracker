import { Archive, Bell, BellOff, BellRing, CheckCheck, Loader2, ShieldCheck, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { AppNotification } from '../types/procurement';
import { formatDate } from '../utils/formatters';

interface NotificationsPopoverProps {
  notifications: AppNotification[];
  unreadCount: number;
  pushSupported: boolean;
  needsIosPwaInstall: boolean;
  isPushSubscribed: boolean;
  isPushBusy: boolean;
  isTestingPush?: boolean;
  onTogglePush: () => Promise<void>;
  onSendTestPush?: () => Promise<void>;
  onMarkRead: (id: string) => Promise<void>;
  onMarkAllRead: () => Promise<void>;
  onArchiveAll?: () => Promise<void>;
  onOpenNotificationTarget: (notification: AppNotification) => void;
}

export function NotificationsPopover({
  notifications,
  unreadCount,
  pushSupported,
  needsIosPwaInstall,
  isPushSubscribed,
  isPushBusy,
  isTestingPush = false,
  onTogglePush,
  onSendTestPush,
  onMarkRead,
  onMarkAllRead,
  onArchiveAll,
  onOpenNotificationTarget,
}: NotificationsPopoverProps) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'active' | 'archive'>('active');
  const containerRef = useRef<HTMLDivElement | null>(null);

  const activeNotifications = notifications.filter((n) => !n.archivedAt);
  const archivedNotifications = notifications.filter((n) => Boolean(n.archivedAt));
  const displayedNotifications = tab === 'active' ? activeNotifications : archivedNotifications;

  useEffect(() => {
    if (!open) return;
    const handleOutside = (event: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Уведомления и Push"
        title={
          unreadCount > 0
            ? `Уведомления (${unreadCount} непрочитанных)`
            : 'Уведомления и Push'
        }
        className="relative inline-flex h-9 w-9 md:h-10 md:w-10 items-center justify-center rounded-full border border-slate-900/[0.18] bg-white text-[#0F172A] shadow-xs transition hover:bg-slate-50 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
      >
        {isPushSubscribed ? (
          <BellRing className="h-[18px] w-[18px] text-[#0062CC] dark:text-[#64D2FF]" />
        ) : (
          <Bell className="h-[18px] w-[18px]" />
        )}
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 inline-flex min-w-[16px] items-center justify-center rounded-full bg-[#FF3B30] px-1 text-xs font-bold leading-4 text-white ring-2 ring-white dark:bg-[#FF453A] dark:ring-[#1C1C1E]">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="ios-sheet ios-popover-anim fixed inset-x-3 top-[calc(3.75rem+env(safe-area-inset-top,0px))] z-50 flex max-h-[75dvh] flex-col overflow-hidden rounded-3xl !bg-white/95 dark:!bg-[#11192B]/95 sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-2 sm:w-[360px]">
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-900/[0.08] px-4 py-3 dark:border-white/[0.09]">
            <div className="flex shrink-0 items-center gap-2">
              <Bell className="h-4 w-4 text-[#0062CC] dark:text-[#64D2FF]" />
              <span className="text-xs font-semibold whitespace-nowrap text-[#1C1C1E] dark:text-[#F5F5F7]">
                Уведомления
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {tab === 'active' && unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void onMarkAllRead()}
                  className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-slate-900/[0.1] bg-slate-900/[0.04] px-2.5 text-xs font-medium text-[#1C1C1E] transition hover:bg-slate-900/[0.08] dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
                >
                  <CheckCheck className="h-3 w-3 shrink-0" />
                  <span>Прочитать все</span>
                </button>
              )}
              {tab === 'active' && activeNotifications.length > 0 && onArchiveAll && (
                <button
                  type="button"
                  onClick={() => void onArchiveAll()}
                  title="Перенести все текущие уведомления в архив"
                  className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-slate-900/[0.1] bg-slate-900/[0.04] px-2.5 text-xs font-medium text-[#1C1C1E] transition hover:bg-slate-900/[0.08] dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
                >
                  <Trash2 className="h-3 w-3 shrink-0" />
                  <span>Очистить</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Закрыть уведомления"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#475569] hover:bg-slate-900/[0.06] hover:text-[#1C1C1E] dark:text-[#CBD5E1] dark:hover:bg-white/[0.1] dark:hover:text-[#F5F5F7]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Вкладки Актуальные / Архив */}
          <div className="shrink-0 border-b border-slate-900/[0.08] px-4 py-2 dark:border-white/[0.08]">
            <div className="grid grid-cols-2 rounded-full border border-[#2563EB]/[0.18] bg-[#E3EEFD] p-0.5 text-xs dark:border-white/[0.12] dark:bg-white/[0.08]">
              <button
                type="button"
                onClick={() => setTab('active')}
                className={`inline-flex h-7 items-center justify-center gap-1.5 rounded-full transition ${
                  tab === 'active'
                    ? 'bg-white font-semibold text-[#0F172A] shadow-xs dark:bg-white/[0.16] dark:text-[#F5F5F7]'
                    : 'font-medium text-[#334155] dark:text-[#CBD5E1]'
                }`}
              >
                <span>Актуальные</span>
                <span className="font-mono text-xs opacity-75 tabular-nums">
                  {activeNotifications.length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setTab('archive')}
                className={`inline-flex h-7 items-center justify-center gap-1.5 rounded-full transition ${
                  tab === 'archive'
                    ? 'bg-white font-semibold text-[#0F172A] shadow-xs dark:bg-white/[0.16] dark:text-[#F5F5F7]'
                    : 'font-medium text-[#334155] dark:text-[#CBD5E1]'
                }`}
              >
                <Archive className="h-3 w-3" />
                <span>Архив</span>
                <span className="font-mono text-xs opacity-75 tabular-nums">
                  {archivedNotifications.length}
                </span>
              </button>
            </div>
          </div>

          {/* Настройка Web Push на этом устройстве */}
          <div className="shrink-0 border-b border-slate-900/[0.12] bg-white/80 px-4 py-2.5 dark:border-white/[0.09] dark:bg-white/[0.03]">
            {needsIosPwaInstall ? (
              <p className="text-[13px] leading-relaxed text-[#475569] dark:text-[#CBD5E1]">
                Для Push на экран iPhone: откройте сайт через <strong className="text-[#0F172A] dark:text-[#F5F5F7]">«На экран „Домой“»</strong> (Поделиться → На экран «Домой»).
              </p>
            ) : pushSupported ? (
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                    {isPushSubscribed ? 'Push на этом устройстве включён' : 'Push-уведомления на экран'}
                  </div>
                  <div className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                    {isPushSubscribed
                      ? 'Работают на экране блокировки без VPN'
                      : 'Чтобы не пропускать согласования и ответы'}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {isPushSubscribed && onSendTestPush && (
                    <button
                      type="button"
                      disabled={isTestingPush || isPushBusy}
                      onClick={() => void onSendTestPush()}
                      title="Проверить доставку Push на это устройство"
                      className="ios-pill-btn inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-[#0062CC]/25 bg-[#0062CC]/10 px-2.5 text-xs font-medium text-[#0062CC] transition hover:bg-[#0062CC]/15 disabled:opacity-50 dark:border-[#64D2FF]/30 dark:bg-[#0A84FF]/18 dark:text-[#64D2FF]"
                    >
                      {isTestingPush && <Loader2 className="h-3 w-3 animate-spin" />}
                      <span>Тест</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isPushBusy}
                    onClick={() => void onTogglePush()}
                    className={
                      isPushSubscribed
                        ? 'ios-pill-btn inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-slate-900/[0.12] bg-white px-2.5 text-xs font-medium text-[#1C1C1E] dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7]'
                        : 'ios-btn-blue inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-3 text-xs'
                    }
                  >
                    {isPushBusy ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : isPushSubscribed ? (
                      <BellOff className="h-3 w-3" />
                    ) : (
                      <BellRing className="h-3 w-3" />
                    )}
                    <span>{isPushSubscribed ? 'Выключить' : 'Включить'}</span>
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-[13px] text-[#475569] dark:text-[#CBD5E1]">
                Системные Push-уведомления в этом браузере недоступны; уведомления работают внутри сайта.
              </p>
            )}
          </div>

          <div className="min-h-0 flex-1 divide-y divide-slate-900/[0.06] overflow-y-auto dark:divide-white/[0.08]">
            {displayedNotifications.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-4 py-8 text-center">
                <ShieldCheck className="h-7 w-7 text-[#475569] dark:text-[#CBD5E1] opacity-70" />
                <p className="mt-2 text-[13px] font-medium text-[#1C1C1E] dark:text-[#F5F5F7]">
                  {tab === 'active' ? 'Нет актуальных уведомлений' : 'Архив пуст'}
                </p>
                <p className="mt-0.5 text-[13px] text-[#475569] dark:text-[#CBD5E1]">
                  {tab === 'active'
                    ? 'Здесь появятся входящие заявки на согласование и ответы коллег.'
                    : 'Очищенные уведомления попадают сюда.'}
                </p>
              </div>
            ) : (
              displayedNotifications.map((item) => {
                const isUnread = !item.readAt;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (isUnread) void onMarkRead(item.id);
                      onOpenNotificationTarget(item);
                      setOpen(false);
                    }}
                    className={`flex w-full items-start gap-2.5 px-4 py-3 text-left transition hover:bg-slate-900/[0.04] dark:hover:bg-white/[0.05] ${
                      isUnread ? 'bg-[#007AFF]/[0.05] dark:bg-[#0A84FF]/[0.08]' : ''
                    }`}
                  >
                    <span
                      className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                        isUnread
                          ? item.type === 'approval_approved'
                            ? 'bg-[#34C759] dark:bg-[#30D158]'
                            : item.type === 'approval_changes_requested'
                              ? 'bg-[#FF9500] dark:bg-[#FF9F0A]'
                              : 'bg-[#007AFF] dark:bg-[#0A84FF]'
                          : 'bg-transparent'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                        {item.title}
                      </div>
                      {item.body && (
                        <p className="mt-0.5 text-[13px] leading-relaxed text-[#475569] dark:text-[#CBD5E1]">
                          {item.body}
                        </p>
                      )}
                      <div className="mt-1 text-xs text-[#475569] dark:text-[#CBD5E1]">
                        {formatDate(item.createdAt)}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {tab === 'archive' && (
            <div className="shrink-0 border-t border-slate-900/[0.08] px-4 py-2 text-center text-xs text-[#64748B] dark:border-white/[0.08] dark:text-[#94A3B8]">
              История хранится 30 дней
            </div>
          )}
        </div>
      )}
    </div>
  );
}
