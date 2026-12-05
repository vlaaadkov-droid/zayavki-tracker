import { Check, XCircle } from 'lucide-react';
import type { RequestStatus } from '../types/procurement';

interface RequestStepperProps {
  status: RequestStatus;
  currentOwnerHint?: string;
}

interface StepDef {
  id: string;
  label: string;
  shortLabel: string;
}

const CHAIN_STEPS: readonly StepDef[] = [
  { id: 'created', label: '1. Создана (Инженер)', shortLabel: 'Создана' },
  { id: 'supply', label: '2. У снабженца (Ждём счёт)', shortLabel: 'У снабженца' },
  { id: 'approval', label: '3. На согласовании', shortLabel: 'Согласование' },
  { id: 'delivery', label: '4. Согласовано · Ждёт поставки', shortLabel: 'Ждёт поставки' },
  { id: 'done', label: '5. Закрыто', shortLabel: 'Закрыто' },
];

function statusToStepIndex(status: RequestStatus): number {
  switch (status) {
    case 'draft':
      return 0;
    case 'waiting_invoice':
      return 1;
    case 'waiting_approval':
      return 2;
    case 'in_delivery':
    case 'partial':
      return 3;
    case 'completed':
      return 4;
    case 'rejected':
      return -1;
  }
}

export function RequestStepper({ status, currentOwnerHint }: RequestStepperProps) {
  if (status === 'rejected') {
    return (
      <div className="flex items-center gap-2 rounded-2xl border border-[#FF3B30]/30 bg-[#FF3B30]/[0.08] px-3.5 py-2 text-xs font-medium text-[#C41E14] dark:border-[#FF453A]/35 dark:bg-[#FF453A]/[0.14] dark:text-[#FF6961]">
        <XCircle className="h-4 w-4 shrink-0" />
        <span>Заявка отклонена на этапе маршрута</span>
      </div>
    );
  }

  const activeIndex = statusToStepIndex(status);

  return (
    <div className="ios-card rounded-2xl px-3 py-2.5 sm:px-4">
      <div className="grid grid-cols-5 gap-1 sm:gap-2">
        {CHAIN_STEPS.map((step, idx) => {
          const isCompleted = idx < activeIndex || (status === 'completed' && idx === 4);
          const isCurrent = idx === activeIndex && status !== 'completed';
          const isDeliveryYellow = isCurrent && idx === 3;

          const dotClass = isCompleted
            ? 'border-[#34C759] bg-[#34C759] text-white dark:border-[#30D158] dark:bg-[#30D158] dark:text-[#0B1C0E]'
            : isDeliveryYellow
              ? 'border-[#E5A400] bg-[#FFCC00] text-[#5C4100] ring-4 ring-[#FFCC00]/20 dark:border-[#FFD60A] dark:bg-[#FFD60A] dark:text-[#1C1C1E] dark:ring-[#FFD60A]/20'
              : isCurrent
                ? 'border-[#0062CC] bg-[#0062CC] text-white ring-4 ring-[#0062CC]/18 dark:border-[#0A84FF] dark:bg-[#0A84FF] dark:ring-[#0A84FF]/22'
                : 'border-slate-900/18 bg-white text-[#8E8E93] dark:border-white/18 dark:bg-zinc-900 dark:text-[#8E8E93]';

          const textClass = isCompleted
            ? 'text-[#1B7A34] dark:text-[#30D158]'
            : isDeliveryYellow
              ? 'font-semibold text-[#8C6500] dark:text-[#FFD60A]'
              : isCurrent
                ? 'font-semibold text-[#0062CC] dark:text-[#64D2FF]'
                : 'text-[#8E8E93]';

          return (
            <div key={step.id} className="flex min-w-0 flex-col items-center text-center">
              <div
                className={`flex h-6 w-6 items-center justify-center rounded-full border text-[11px] font-bold transition ${dotClass}`}
              >
                {isCompleted ? <Check className="h-3.5 w-3.5 stroke-[2.5]" /> : idx + 1}
              </div>
              <span
                className={`mt-1 hidden truncate text-[10.5px] leading-tight md:block ${textClass}`}
                title={step.label}
              >
                {step.label}
              </span>
              <span
                className={`mt-1 block max-w-full truncate text-[9.5px] leading-tight md:hidden ${textClass}`}
                title={step.label}
              >
                {step.shortLabel}
              </span>
            </div>
          );
        })}
      </div>

      {currentOwnerHint && (
        <div className="mt-2 border-t border-black/[0.05] pt-1.5 text-center text-[11px] text-[#6E6E73] dark:border-white/[0.06] dark:text-[#98989D]">
          Сейчас этап: <strong className="font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">{currentOwnerHint}</strong>
        </div>
      )}
    </div>
  );
}
