export type SecurityEventType =
  | 'auth_login_failed'
  | 'auth_password_reset_requested'
  | 'auth_password_reset_failed'
  | 'auth_password_updated'
  | 'file_upload_rejected'
  | 'access_denied';

export interface SecurityLogEntry {
  ts: string;
  category: 'security';
  event: SecurityEventType;
  meta: Record<string, unknown>;
}

const SENSITIVE_KEY_RE = /pass|token|secret|key|auth|cookie|authorization/i;
const MAX_BUFFER_ENTRIES = 50;
const securityEventsBuffer: SecurityLogEntry[] = [];

function isDevEnvironment(): boolean {
  try {
    return Boolean((import.meta as unknown as { env?: { DEV?: boolean } })?.env?.DEV);
  } catch {
    return false;
  }
}

export function sanitizeSecurityMeta(
  meta?: Record<string, unknown>
): Record<string, unknown> {
  if (!meta || typeof meta !== 'object') return {};

  const safe: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (SENSITIVE_KEY_RE.test(k)) continue;
    if (typeof v === 'string') {
      safe[k] = v.slice(0, 200);
    } else if (typeof v === 'number' || typeof v === 'boolean' || v === null) {
      safe[k] = v;
    }
  }
  return safe;
}

export function logSecurityEvent(
  event: SecurityEventType,
  meta?: Record<string, unknown>
): SecurityLogEntry {
  const entry: SecurityLogEntry = {
    ts: new Date().toISOString(),
    category: 'security',
    event,
    meta: sanitizeSecurityMeta(meta),
  };

  securityEventsBuffer.push(entry);
  if (securityEventsBuffer.length > MAX_BUFFER_ENTRIES) {
    securityEventsBuffer.shift();
  }

  if (isDevEnvironment()) {
    console.warn('[security]', JSON.stringify(entry));
  }

  return entry;
}

export function getRecentSecurityEvents(): SecurityLogEntry[] {
  return [...securityEventsBuffer];
}

export function clearSecurityEventsForTests(): void {
  securityEventsBuffer.length = 0;
}
