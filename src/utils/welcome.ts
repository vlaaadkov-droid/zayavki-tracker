export const WELCOME_PENDING_EMAIL_KEY = 'procurement_welcome_pending_email_v1';
export const WELCOME_SEEN_PREFIX = 'procurement_welcome_seen_v2_';
export const NEW_USER_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface ShouldAutoOpenWelcomeParams {
  userId?: string | null;
  userEmail?: string | null;
  createdAt?: string | null;
  pendingSignupEmail?: string | null;
  alreadySeen: boolean;
  nowMs?: number;
}

function normalizeEmail(value?: string | null): string {
  return (value ?? '').trim().toLowerCase();
}

export function shouldAutoOpenWelcome({
  userId,
  userEmail,
  createdAt,
  pendingSignupEmail,
  alreadySeen,
  nowMs = Date.now(),
}: ShouldAutoOpenWelcomeParams): boolean {
  if (!userId || alreadySeen) {
    return false;
  }

  const normalizedUserEmail = normalizeEmail(userEmail);
  const normalizedPending = normalizeEmail(pendingSignupEmail);
  if (normalizedPending && normalizedUserEmail && normalizedPending === normalizedUserEmail) {
    return true;
  }

  if (createdAt) {
    const createdMs = Date.parse(createdAt);
    if (Number.isFinite(createdMs)) {
      const ageMs = nowMs - createdMs;
      if (ageMs >= 0 && ageMs < NEW_USER_WINDOW_MS) {
        return true;
      }
    }
  }

  return false;
}

export function markPendingSignupWelcome(email: string): void {
  const normalized = normalizeEmail(email);
  if (!normalized) return;
  try {
    window.localStorage.setItem(WELCOME_PENDING_EMAIL_KEY, normalized);
  } catch {
    // Игнорируем ограничения приватного режима браузера
  }
}

export function getPendingSignupWelcomeEmail(): string | null {
  try {
    return window.localStorage.getItem(WELCOME_PENDING_EMAIL_KEY);
  } catch {
    return null;
  }
}

export function hasSeenWelcomeForUser(userId: string): boolean {
  if (!userId) return true;
  try {
    return window.localStorage.getItem(`${WELCOME_SEEN_PREFIX}${userId}`) === '1';
  } catch {
    return false;
  }
}

export function markWelcomeSeenForUser(userId: string): void {
  if (!userId) return;
  try {
    window.localStorage.setItem(`${WELCOME_SEEN_PREFIX}${userId}`, '1');
    window.localStorage.removeItem(WELCOME_PENDING_EMAIL_KEY);
  } catch {
    // Игнорируем ограничения приватного режима браузера
  }
}
