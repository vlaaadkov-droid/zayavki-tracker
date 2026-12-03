import { ACTIVE_STATUSES, getStatusMeta } from '../constants/statuses';
import type { ProcurementRequest, WorkspacePreferences } from '../types/procurement';
import { getSlaInfo } from './sla';
import { DEFAULT_WORKSPACE_PREFERENCES } from './workspacePrefs';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export interface OverdueEntry {
  request: ProcurementRequest;
  days: number;
  level: 'warning' | 'danger';
  hint: string;
  stageLabel: string;
}

export function collectOverdueRequests(
  requests: ProcurementRequest[],
  prefs: WorkspacePreferences = DEFAULT_WORKSPACE_PREFERENCES,
  now: number = Date.now()
): OverdueEntry[] {
  const entries: OverdueEntry[] = [];
  for (const req of requests) {
    if (!ACTIVE_STATUSES.includes(req.status)) continue;
    const sla = getSlaInfo(
      req.status,
      req.statusUpdatedAt,
      now,
      req.expectedDeliveryDate,
      prefs
    );
    if (sla.level === 'warning' || sla.level === 'danger') {
      entries.push({
        request: req,
        days: sla.days,
        level: sla.level,
        hint: sla.hint ?? '',
        stageLabel: getStatusMeta(req.status, prefs).label,
      });
    }
  }

  entries.sort((a, b) => {
    const rank = (lvl: 'warning' | 'danger') => (lvl === 'danger' ? 2 : 1);
    const diff = rank(b.level) - rank(a.level);
    return diff !== 0 ? diff : b.days - a.days;
  });

  return entries;
}

export function buildTelegramDigestMessage(
  requests: ProcurementRequest[],
  prefs: WorkspacePreferences = DEFAULT_WORKSPACE_PREFERENCES,
  now: number = Date.now(),
  appUrl = 'https://d5dn9geub09r5jiumj4o.xxg4zr82.apigw.yandexcloud.net/'
): string | null {
  const overdue = collectOverdueRequests(requests, prefs, now);
  if (overdue.length === 0) return null;

  const supplyCount = overdue.filter((o) => o.request.status === 'waiting_invoice').length;
  const directorCount = overdue.filter((o) => o.request.status === 'waiting_approval').length;
  const deliveryCount = overdue.filter(
    (o) => o.request.status === 'in_delivery' || o.request.status === 'partial'
  ).length;

  const supplyName = prefs.supplyName.trim() || DEFAULT_WORKSPACE_PREFERENCES.supplyName;
  const directorName = prefs.directorName.trim() || DEFAULT_WORKSPACE_PREFERENCES.directorName;

  const summaryParts: string[] = [];
  if (supplyCount > 0) summaryParts.push(`• Напомнить (${escapeHtml(supplyName)}, счёт): <b>${supplyCount}</b>`);
  if (directorCount > 0) summaryParts.push(`• На согласовании (${escapeHtml(directorName)}): <b>${directorCount}</b>`);
  if (deliveryCount > 0) summaryParts.push(`• Доставка / частичный приход: <b>${deliveryCount}</b>`);

  const topLines = overdue.slice(0, 10).map((o) => {
    const badge = o.level === 'danger' ? '🔴' : '🟠';
    const inv = o.request.invoiceNumber ? ` (сч. № ${escapeHtml(o.request.invoiceNumber)})` : '';
    return `${badge} <b>${escapeHtml(o.request.id)}</b> — ${escapeHtml(o.request.title)}${inv}\n   <i>${escapeHtml(o.hint || o.stageLabel)}</i>`;
  });

  const extraCount = overdue.length > 10 ? `\n\n…и ещё ${overdue.length - 10} просроч. заявок.` : '';

  return [
    `📋 <b>Утренний дайджест закупок</b> (просрочено: ${overdue.length})`,
    '',
    ...summaryParts,
    '',
    ...topLines,
    extraCount,
    '',
    `<a href="${escapeHtml(appUrl)}">Открыть трекер заявок</a>`,
  ]
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
    .join('\n');
}
