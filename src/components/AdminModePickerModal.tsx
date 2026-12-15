import { createPortal } from 'react-dom';
import { ShieldCheck, Wrench } from 'lucide-react';

export type AdminSessionMode = 'admin' | 'initiator';

interface AdminModePickerModalProps {
  isOpen: boolean;
  positionLabel: string;
  onSelectMode: (mode: AdminSessionMode) => void;
}

export function AdminModePickerModal({
  isOpen,
  positionLabel,
  onSelectMode,
}: AdminModePickerModalProps) {
  if (!isOpen) return null;

  const modalNode = (
    <div className="ios-backdrop-anim fixed inset-0 z-[70] flex items-center justify-center bg-black/55 p-4 backdrop-blur-md">
      <div className="ios-sheet ios-sheet-anim w-full max-w-lg overflow-hidden rounded-3xl p-5 sm:p-6">
        <div className="text-center">
          <div className="mx-auto inline-flex items-center gap-1.5 rounded-full border border-blue-500/25 bg-blue-500/10 px-3 py-1 text-[11px] font-semibold text-[#0062CC] dark:border-blue-400/25 dark:bg-blue-400/15 dark:text-[#64D2FF]">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>Выбор режима сессии</span>
          </div>
          <h2 className="mt-3 text-lg font-bold text-[#0F172A] sm:text-xl dark:text-[#F5F5F7]">
            Как вы хотите войти сейчас?
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-[#475569] dark:text-[#CBD5E1]">
            Выбор сохранится до выхода или закрытия приложения. Переключить режим в любой момент можно в Настройках без повторного входа.
          </p>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => onSelectMode('admin')}
            className="group flex flex-col justify-between rounded-2xl border border-blue-500/35 bg-blue-500/[0.08] p-4 text-left shadow-[0_0_20px_rgba(59,130,246,0.12)] transition hover:-translate-y-0.5 hover:border-blue-500/60 hover:bg-blue-500/[0.13] dark:border-blue-400/35 dark:bg-blue-500/[0.12] dark:hover:border-blue-400/60"
          >
            <div>
              <div className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-blue-500/15 text-[#0062CC] dark:bg-blue-400/20 dark:text-[#64D2FF]">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div className="mt-3 text-sm font-bold text-[#0F172A] dark:text-[#F5F5F7]">
                Администратор + {positionLabel}
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-[#475569] dark:text-[#CBD5E1]">
                Полный доступ: переключение ролей на Главной, согласование, управление бюджетами и компанией.
              </p>
            </div>
            <div className="mt-4 text-xs font-semibold text-[#0062CC] dark:text-[#64D2FF]">
              Войти как администратор →
            </div>
          </button>

          <button
            type="button"
            onClick={() => onSelectMode('initiator')}
            className="group flex flex-col justify-between rounded-2xl border border-emerald-500/35 bg-emerald-500/[0.08] p-4 text-left shadow-[0_0_20px_rgba(16,185,129,0.12)] transition hover:-translate-y-0.5 hover:border-emerald-500/60 hover:bg-emerald-500/[0.13] dark:border-emerald-400/35 dark:bg-emerald-500/[0.12] dark:hover:border-emerald-400/60"
          >
            <div>
              <div className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-700 dark:bg-emerald-400/20 dark:text-emerald-300">
                <Wrench className="h-5 w-5" />
              </div>
              <div className="mt-3 text-sm font-bold text-[#0F172A] dark:text-[#F5F5F7]">
                Только {positionLabel}
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-[#475569] dark:text-[#CBD5E1]">
                Чистый рабочий интерфейс: Главная, Заявки, Каталог, Компания и Бюджеты (только просмотр), без Согласования и админки.
              </p>
            </div>
            <div className="mt-4 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
              Войти как {positionLabel} →
            </div>
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}
