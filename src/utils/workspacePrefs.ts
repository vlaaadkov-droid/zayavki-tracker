import type { Theme } from '../hooks/useTheme';
import type { WorkspacePreferences } from '../types/procurement';

export const WORKSPACE_PREFS_KEY = 'procurement_workspace_prefs_v1';
export const THEME_STORAGE_KEY = 'procurement_theme';

export const DEFAULT_WORKSPACE_PREFERENCES: WorkspacePreferences = {
  supplyName: 'Антон',
  supplyGreeting: 'Антон',
  directorName: 'Руководитель',
  directorGreeting: 'Сергей Александрович',
  slaWaitingInvoiceWarn: 2,
  slaWaitingInvoiceDanger: 4,
  slaWaitingApprovalWarn: 1,
  slaWaitingApprovalDanger: 3,
  slaInDeliveryWarn: 7,
  slaInDeliveryDanger: 14,
  telegramChatId: '',
  telegramDigestEnabled: false,
};

function getStorage(): Storage | null {
  try {
    return typeof globalThis !== 'undefined' && 'localStorage' in globalThis
      ? (globalThis.localStorage ?? null)
      : null;
  } catch {
    return null;
  }
}

export function normalizePositiveInt(value: unknown, fallback: number, min = 0, max = 365): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

export function normalizeWorkspacePreferences(
  raw?: Partial<WorkspacePreferences> | null
): WorkspacePreferences {
  const src = raw ?? {};
  const supplyName = src.supplyName?.trim() || DEFAULT_WORKSPACE_PREFERENCES.supplyName;
  const supplyGreeting = src.supplyGreeting?.trim() || supplyName;
  const directorName = src.directorName?.trim() || DEFAULT_WORKSPACE_PREFERENCES.directorName;
  const directorGreeting =
    src.directorGreeting?.trim() || DEFAULT_WORKSPACE_PREFERENCES.directorGreeting;

  const wInvWarn = normalizePositiveInt(
    src.slaWaitingInvoiceWarn,
    DEFAULT_WORKSPACE_PREFERENCES.slaWaitingInvoiceWarn
  );
  const wInvDanger = Math.max(
    wInvWarn,
    normalizePositiveInt(
      src.slaWaitingInvoiceDanger,
      DEFAULT_WORKSPACE_PREFERENCES.slaWaitingInvoiceDanger
    )
  );

  const wAppWarn = normalizePositiveInt(
    src.slaWaitingApprovalWarn,
    DEFAULT_WORKSPACE_PREFERENCES.slaWaitingApprovalWarn
  );
  const wAppDanger = Math.max(
    wAppWarn,
    normalizePositiveInt(
      src.slaWaitingApprovalDanger,
      DEFAULT_WORKSPACE_PREFERENCES.slaWaitingApprovalDanger
    )
  );

  const wDelWarn = normalizePositiveInt(
    src.slaInDeliveryWarn,
    DEFAULT_WORKSPACE_PREFERENCES.slaInDeliveryWarn
  );
  const wDelDanger = Math.max(
    wDelWarn,
    normalizePositiveInt(
      src.slaInDeliveryDanger,
      DEFAULT_WORKSPACE_PREFERENCES.slaInDeliveryDanger
    )
  );

  return {
    supplyName,
    supplyGreeting,
    directorName,
    directorGreeting,
    slaWaitingInvoiceWarn: wInvWarn,
    slaWaitingInvoiceDanger: wInvDanger,
    slaWaitingApprovalWarn: wAppWarn,
    slaWaitingApprovalDanger: wAppDanger,
    slaInDeliveryWarn: wDelWarn,
    slaInDeliveryDanger: wDelDanger,
    telegramChatId: typeof src.telegramChatId === 'string' ? src.telegramChatId.trim() : '',
    telegramDigestEnabled: Boolean(src.telegramDigestEnabled),
  };
}

export function readSavedLocalTheme(fallback: Theme = 'dark'): Theme {
  try {
    const saved = getStorage()?.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return fallback;
}

export function getWorkspacePreferences(): WorkspacePreferences {
  try {
    const raw = getStorage()?.getItem(WORKSPACE_PREFS_KEY);
    if (!raw) return { ...DEFAULT_WORKSPACE_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<WorkspacePreferences>;
    return normalizeWorkspacePreferences(parsed);
  } catch {
    return { ...DEFAULT_WORKSPACE_PREFERENCES };
  }
}

export function saveWorkspacePreferences(prefs: WorkspacePreferences): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(
      WORKSPACE_PREFS_KEY,
      JSON.stringify(normalizeWorkspacePreferences(prefs))
    );
  } catch {
    // ignore storage errors
  }
}

export function clearWorkspacePreferences(): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(WORKSPACE_PREFS_KEY);
  } catch {
    // ignore storage errors
  }
}
