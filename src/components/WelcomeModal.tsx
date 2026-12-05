import { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  Clock3,
  FileSpreadsheet,
  Sparkles,
  X,
} from 'lucide-react';

interface WelcomeModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeRequestsCount: number;
  catalogCount: number;
  userEmail?: string | null;
}

const HIGHLIGHTS = [
  {
    icon: FileSpreadsheet,
    iconTint: 'text-[#0062CC] dark:text-[#64D2FF]',
    badgeBg: 'bg-[#0062CC]/10 dark:bg-[#0A84FF]/18',
    title: 'Excel и счета за секунду',
    description:
      'Загружайте спецификации из Excel и прикрепляйте несколько PDF-счетов с распознаванием сумм.',
    delayMs: 180,
  },
  {
    icon: Clock3,
    iconTint: 'text-[#248A3D] dark:text-[#30D158]',
    badgeBg: 'bg-[#34C759]/12 dark:bg-[#30D158]/18',
    title: 'Контроль сроков и прихода',
    description:
      'Таймеры SLA, ожидаемая дата поставки (ETA) и точный учёт частичного прихода по количеству.',
    delayMs: 260,
  },
  {
    icon: Sparkles,
    iconTint: 'text-[#AF52DE] dark:text-[#BF5AF2]',
    badgeBg: 'bg-[#AF52DE]/12 dark:bg-[#BF5AF2]/18',
    title: 'Деловые письма с Алисой AI',
    description:
      'Готовые шаблоны для согласования и поставщиков с умным улучшением текста без VPN.',
    delayMs: 340,
  },
];

export function WelcomeModal({
  isOpen,
  onClose,
  activeRequestsCount,
  catalogCount,
  userEmail,
}: WelcomeModalProps) {
  const [isClosing, setIsClosing] = useState(false);

  const handleClose = useCallback(() => {
    if (isClosing) return;
    setIsClosing(true);
    window.setTimeout(() => {
      setIsClosing(false);
      onClose();
    }, 200);
  }, [isClosing, onClose]);

  useEffect(() => {
    if (!isOpen) {
      setIsClosing(false);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleClose, isOpen]);

  if (!isOpen) return null;

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
      className={`ios-modal-top fixed inset-0 z-[80] flex items-end justify-center bg-black/50 backdrop-blur-md sm:items-center sm:p-4 ${
        isClosing ? 'welcome-backdrop-out' : 'welcome-backdrop-in'
      }`}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="welcome-modal-title"
        className={`ios-sheet relative flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-t-3xl sm:max-h-[90dvh] sm:rounded-3xl ${
          isClosing ? 'welcome-sheet-out' : 'welcome-sheet-in'
        }`}
      >
        <button
          type="button"
          onClick={handleClose}
          aria-label="Закрыть приветственное окно"
          className="absolute top-4 right-4 z-10 inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-900/[0.12] bg-white/90 text-[#1C1C1E] transition hover:bg-slate-100 active:scale-[0.96] dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="safe-bottom min-h-0 flex-1 overflow-y-auto px-5 pt-7 pb-5 sm:px-7 sm:pt-8 sm:pb-6">
          {/* Анимированная стеклянная эмблема */}
          <div className="flex flex-col items-center text-center">
            <div className="relative flex items-center justify-center">
              <div
                aria-hidden="true"
                className="welcome-glow-pulse absolute h-24 w-24 rounded-full bg-[#007AFF]/25 blur-xl dark:bg-[#0A84FF]/30"
              />
              <div className="welcome-icon-pop relative h-16 w-16 overflow-hidden rounded-2xl border border-slate-900/[0.1] shadow-lg dark:border-white/[0.18]">
                <img
                  src="./icons/icon-192.png"
                  alt="Иконка Трекер заявок"
                  className="h-full w-full object-cover"
                />
              </div>
            </div>

            <h2
              id="welcome-modal-title"
              className="welcome-stagger mt-4 inline-flex items-center gap-2 rounded-full border border-[#007AFF]/20 bg-gradient-to-b from-white/95 to-[#ECF3FF]/85 px-4 py-1.5 shadow-[0_10px_24px_-12px_rgba(0,98,204,0.22),inset_0_1px_0_rgba(255,255,255,1)] dark:border-white/[0.18] dark:from-white/[0.12] dark:to-white/[0.04] dark:shadow-[0_10px_26px_-12px_rgba(0,0,0,0.6),inset_0_1px_0_rgba(255,255,255,0.28)]"
              style={{ animationDelay: '120ms' }}
            >
              <span className="pl-1 text-[21px] font-bold tracking-[-0.025em] text-[#1C1C1E] sm:text-[23px] dark:text-[#F5F5F7]">
                Трекер
              </span>
              <span className="rounded-full bg-gradient-to-b from-[#1A88FF] to-[#0062CC] px-3.5 py-0.5 text-[19px] font-bold tracking-[-0.02em] text-white shadow-[0_4px_12px_rgba(0,98,204,0.32)] sm:text-[21px] dark:from-[#3395FF] dark:to-[#0A84FF] dark:shadow-[0_4px_14px_rgba(10,132,255,0.45)]">
                заявок
              </span>
            </h2>

            <p
              className="welcome-stagger mt-3 max-w-md text-[13px] leading-relaxed text-[#6E6E73] dark:text-[#98989D]"
              style={{ animationDelay: '160ms' }}
            >
              Удобный рабочий центр для контроля закупок: от спецификации в Excel до оплаты счёта и приёмки на объекте.
            </p>

            {(activeRequestsCount > 0 || catalogCount > 0 || userEmail) && (
              <div
                className="welcome-stagger mt-3 inline-flex flex-wrap items-center justify-center gap-2 rounded-full border border-slate-900/[0.1] bg-slate-900/[0.04] px-3 py-1 text-[11px] text-[#6E6E73] tabular-nums dark:border-white/[0.1] dark:bg-white/[0.06] dark:text-[#98989D]"
                style={{ animationDelay: '175ms' }}
              >
                {activeRequestsCount > 0 && (
                  <span>
                    Активных заявок:{' '}
                    <strong className="font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                      {activeRequestsCount}
                    </strong>
                  </span>
                )}
                {activeRequestsCount > 0 && catalogCount > 0 && (
                  <span aria-hidden="true">·</span>
                )}
                {catalogCount > 0 && (
                  <span>
                    Позиций в каталоге:{' '}
                    <strong className="font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                      {catalogCount}
                    </strong>
                  </span>
                )}
              </div>
            )}
          </div>

          {/* 3 каскадно появляющиеся карточки возможностей */}
          <div className="mt-5 space-y-2.5">
            {HIGHLIGHTS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="welcome-stagger ios-card flex items-start gap-3 rounded-2xl p-3.5"
                  style={{ animationDelay: `${item.delayMs}ms` }}
                >
                  <div
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${item.badgeBg} ${item.iconTint}`}
                  >
                    <Icon className="h-4.5 w-4.5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                      {item.title}
                    </div>
                    <p className="mt-0.5 text-[11.5px] leading-relaxed text-[#6E6E73] dark:text-[#98989D]">
                      {item.description}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Кнопка перехода к работе */}
          <div
            className="welcome-stagger mt-5"
            style={{ animationDelay: '400ms' }}
          >
            <button
              type="button"
              onClick={handleClose}
              className="ios-btn-blue inline-flex h-11 w-full items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold transition active:scale-[0.98]"
            >
              <span>Перейти к заявкам</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
