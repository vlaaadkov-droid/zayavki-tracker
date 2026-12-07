import { AlertTriangle, Clock } from 'lucide-react';
import { getStatusMeta, getStatusProgressStep } from '../constants/statuses';
import { useWorkspacePrefs } from '../contexts/WorkspacePrefsContext';
import type { RequestStatus } from '../types/procurement';
import { formatDays } from '../utils/formatters';
import { getSlaInfo } from '../utils/sla';

interface StatusBadgeProps {
  status: RequestStatus;
  compact?: boolean;
  isInOrganization?: boolean;
}

export function StatusBadge({
  status,
  compact = false,
  isInOrganization = false,
}: StatusBadgeProps) {
  const prefs = useWorkspacePrefs();
  const meta = getStatusMeta(status, prefs, isInOrganization);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium leading-none whitespace-nowrap ${meta.badgeClass}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${meta.dotClass}`} />
      <span className="leading-none">{compact ? meta.shortLabel : meta.label}</span>
    </span>
  );
}

/**
 * Компактный 5-шаговый мини-прогрессбар цепочки заявки для стиля «Тихий хрусталь».
 */
export function StatusProgressBar({ status }: { status: RequestStatus }) {
  const step = getStatusProgressStep(status);
  const isRejected = status === 'rejected';
  const isCompleted = status === 'completed';

  return (
    <div
      className="inline-flex items-center gap-1"
      title={isRejected ? 'Заявка отклонена' : `Этап ${step} из 5`}
      aria-label={isRejected ? 'Заявка отклонена' : `Этап ${step} из 5`}
    >
      {[1, 2, 3, 4, 5].map((index) => {
        let barClass = 'bg-slate-900/[0.12] dark:bg-white/[0.14]';
        if (isRejected) {
          if (index === 1) barClass = 'bg-[#FF3B30] dark:bg-[#FF453A]';
        } else if (isCompleted) {
          barClass = 'bg-[#34C759] dark:bg-[#30D158]';
        } else if (index <= step) {
          barClass = 'bg-[#0062CC] dark:bg-[#0A84FF]';
        }
        return <span key={index} className={`h-1.5 w-3.5 rounded-full ${barClass}`} />;
      })}
    </div>
  );
}

interface SlaBadgeProps {
  status: RequestStatus;
  statusUpdatedAt: string;
  expectedDeliveryDate?: string;
  showHint?: boolean;
}

export function SlaBadge({
  status,
  statusUpdatedAt,
  expectedDeliveryDate,
  showHint = true,
}: SlaBadgeProps) {
  const prefs = useWorkspacePrefs();
  const sla = getSlaInfo(
    status,
    statusUpdatedAt,
    Date.now(),
    expectedDeliveryDate,
    prefs
  );

  if (sla.level === 'danger') {
    return (
      <div className="inline-flex flex-col items-start gap-0.5">
        <span
          title={sla.hint}
          className="inline-flex items-center gap-1 rounded-full border border-[#FF3B30]/30 bg-[#FF3B30]/12 px-2 py-1 text-xs font-semibold leading-none text-[#D70015] tabular-nums dark:border-[#FF453A]/30 dark:bg-[#FF453A]/18 dark:text-[#FF6961]"
        >
          <AlertTriangle className="h-3 w-3 shrink-0" />
          <span className="leading-none">{formatDays(sla.days)}</span>
        </span>
        {showHint && sla.hint && (
          <span className="text-xs font-medium text-[#D70015] dark:text-[#FF6961]">
            {sla.hint}
          </span>
        )}
      </div>
    );
  }

  if (sla.level === 'warning') {
    return (
      <div className="inline-flex flex-col items-start gap-0.5">
        <span
          title={sla.hint}
          className="inline-flex items-center gap-1 rounded-full border border-[#FF9500]/35 bg-[#FF9500]/12 px-2 py-1 text-xs font-semibold leading-none text-[#B25000] tabular-nums dark:border-[#FF9F0A]/30 dark:bg-[#FF9F0A]/18 dark:text-[#FFB340]"
        >
          <Clock className="h-3 w-3 shrink-0" />
          <span className="leading-none">{formatDays(sla.days)}</span>
        </span>
        {showHint && sla.hint && (
          <span className="text-xs font-medium text-[#B25000] dark:text-[#FFB340]">
            {sla.hint}
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="inline-flex flex-col items-start gap-0.5">
      <span className="inline-flex items-center gap-1 text-xs font-medium leading-none text-[#475569] tabular-nums dark:text-zinc-400">
        <Clock className="h-3 w-3 shrink-0 opacity-80" />
        <span className="leading-none">{formatDays(sla.days)}</span>
      </span>
      {showHint && sla.hint && (
        <span className="text-xs text-[#475569] dark:text-[#CBD5E1]">
          {sla.hint}
        </span>
      )}
    </div>
  );
}
