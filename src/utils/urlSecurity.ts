const SAFE_HTTP_PROTOCOLS = new Set(['http:', 'https:']);
const SAFE_DATA_AVATAR_RE = /^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i;

/**
 * Проверяет и нормализует внешний URL, разрешая только http: и https:
 * (защита от javascript:, data:, vbscript: и прочих XSS-схем).
 */
export function sanitizeExternalUrl(raw?: string | null): string | undefined {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) return undefined;

  try {
    const parsed = new URL(trimmed);
    if (!SAFE_HTTP_PROTOCOLS.has(parsed.protocol)) {
      return undefined;
    }
    return parsed.toString();
  } catch {
    return undefined;
  }
}

/**
 * Разрешает только безопасные растровые data:image/(png|jpeg|jpg|webp);base64 или https: URL.
 * Явно блокирует SVG (data:image/svg+xml) и небезопасные схемы.
 */
export function sanitizeAvatarUrl(raw?: string | null): string {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) return '';

  if (SAFE_DATA_AVATAR_RE.test(trimmed)) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    // ignore invalid URL
  }

  return '';
}
