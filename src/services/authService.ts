import type { SupabaseClient, User } from '@supabase/supabase-js';
import { isValidLoginId, normalizeLoginId } from '../utils/loginId';
import { logSecurityEvent } from '../utils/securityLogger';
import {
  setRememberMePreference,
  setRememberedEmail,
  supabaseClient,
} from './supabaseClient';
import { clearCrossUserBrowserState } from './userSettingsService';

export const MIN_NEW_PASSWORD_LENGTH = 8;

const LOGIN_ID_FORMAT_MESSAGE =
  'Логин должен содержать 3–32 символа (латиница a–z, цифры 0–9, точка, _ или -) и начинаться с буквы или цифры';

function translateAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('invalid login credentials')) {
    return 'Неверный email или пароль';
  }
  if (lower.includes('user already registered') || lower.includes('already exists')) {
    return 'Пользователь с таким email уже зарегистрирован — попробуйте войти';
  }
  if (lower.includes('duplicate key') || lower.includes('занят')) {
    return 'Этот логин уже занят — выберите другой';
  }
  if (lower.includes('password should be at least')) {
    return 'Пароль должен содержать минимум 6 символов';
  }
  if (lower.includes('unable to validate email') || lower.includes('invalid format')) {
    return 'Проверьте правильность адреса электронной почты';
  }
  if (lower.includes('email not confirmed')) {
    return 'Почта ещё не подтверждена — проверьте папку «Входящие» или «Спам»';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Слишком много попыток — подождите минуту и попробуйте снова';
  }
  if (lower.includes('otp_expired') || lower.includes('expired')) {
    return 'Ссылка для сброса пароля истекла — запросите новую';
  }
  if (lower.includes('same_password') || lower.includes('different from the old password')) {
    return 'Новый пароль должен отличаться от старого';
  }
  if (lower.includes('weak_password')) {
    return 'Выберите более надёжный пароль (минимум 8 символов)';
  }
  if (lower.includes('network') || lower.includes('fetch')) {
    return 'Нет связи с сервером — проверьте подключение к интернету';
  }
  return message;
}

export async function checkLoginIdAvailable(
  loginId: string,
  client: SupabaseClient | null = supabaseClient
): Promise<boolean> {
  const clean = normalizeLoginId(loginId);
  if (!isValidLoginId(clean)) return false;
  if (!client) return true;

  const { data, error } = await client.rpc('check_login_id_available', {
    p_login_id: clean,
  });

  if (error) {
    throw new Error('Не удалось проверить уникальность логина — повторите попытку');
  }
  return Boolean(data);
}

export async function fetchMyLoginId(
  userId: string,
  client: SupabaseClient | null = supabaseClient
): Promise<string | null> {
  if (!client || !userId) return null;

  const { data, error } = await client
    .from('user_profiles')
    .select('login_id')
    .eq('user_id', userId)
    .maybeSingle();

  if (!error && data && typeof (data as { login_id?: unknown }).login_id === 'string') {
    return normalizeLoginId((data as { login_id: string }).login_id) || null;
  }

  try {
    const { data: userRes } = await client.auth.getUser();
    const rawMetaLogin = userRes?.user?.user_metadata?.login_id;
    const metaLogin = typeof rawMetaLogin === 'string' ? normalizeLoginId(rawMetaLogin) : '';
    if (metaLogin && isValidLoginId(metaLogin)) {
      await client.rpc('set_my_login_id', { p_login_id: metaLogin });
      return metaLogin;
    }
  } catch {
    // ignore if table/RPC is not yet applied
  }

  return null;
}

export async function saveMyLoginId(
  loginId: string,
  client: SupabaseClient | null = supabaseClient
): Promise<string> {
  const clean = normalizeLoginId(loginId);
  if (!isValidLoginId(clean)) {
    throw new Error(LOGIN_ID_FORMAT_MESSAGE);
  }
  if (!client) {
    throw new Error('Supabase не настроен в переменных окружения');
  }

  const { data, error } = await client.rpc('set_my_login_id', {
    p_login_id: clean,
  });

  if (error) {
    throw new Error(translateAuthError(error.message));
  }

  const saved = normalizeLoginId(typeof data === 'string' ? data : clean) || clean;
  await client.auth.updateUser({ data: { login_id: saved } }).catch(() => {});
  return saved;
}

export async function signUpWithEmail(
  email: string,
  password: string,
  loginId?: string,
  profile?: { fullName?: string; position?: string }
): Promise<{ user: User | null; needsEmailConfirmation: boolean }> {
  if (!supabaseClient) {
    throw new Error('Supabase не настроен в переменных окружения');
  }
  const cleanEmail = email.trim().toLowerCase();
  const cleanLogin = loginId !== undefined ? normalizeLoginId(loginId) : '';
  const cleanFullName = profile?.fullName?.trim() ?? '';
  const cleanPosition = profile?.position?.trim() ?? '';

  if (loginId !== undefined) {
    if (!isValidLoginId(cleanLogin)) {
      throw new Error(LOGIN_ID_FORMAT_MESSAGE);
    }
    const available = await checkLoginIdAvailable(cleanLogin);
    if (!available) {
      throw new Error('Этот логин уже занят — выберите другой');
    }
  }

  const userMeta: Record<string, string> = {};
  if (cleanLogin) userMeta.login_id = cleanLogin;
  if (cleanFullName) userMeta.full_name = cleanFullName;
  if (cleanPosition) userMeta.position = cleanPosition;

  const { data, error } = await supabaseClient.auth.signUp({
    email: cleanEmail,
    password,
    ...(Object.keys(userMeta).length > 0 ? { options: { data: userMeta } } : {}),
  });
  if (error) {
    throw new Error(translateAuthError(error.message));
  }

  if (data.session && cleanLogin) {
    await saveMyLoginId(cleanLogin).catch(() => {});
  }

  const needsEmailConfirmation = Boolean(data.user && !data.session);
  return { user: data.user, needsEmailConfirmation };
}

export async function signInWithEmail(
  email: string,
  password: string,
  options?: { rememberMe?: boolean }
): Promise<User> {
  if (!supabaseClient) {
    throw new Error('Supabase не настроен в переменных окружения');
  }
  const cleanEmail = email.trim().toLowerCase();
  const rememberMe = options?.rememberMe ?? true;
  if (typeof setRememberMePreference === 'function') {
    setRememberMePreference(rememberMe);
  }
  if (typeof setRememberedEmail === 'function') {
    setRememberedEmail(rememberMe ? cleanEmail : '');
  }

  const { data, error } = await supabaseClient.auth.signInWithPassword({
    email: cleanEmail,
    password,
  });
  if (error) {
    const emailDomain = cleanEmail.split('@')[1] || 'unknown';
    logSecurityEvent('auth_login_failed', { emailDomain });
    throw new Error(translateAuthError(error.message));
  }
  if (!data.user) {
    throw new Error('Не удалось выполнить вход');
  }
  return data.user;
}

export async function signOut(
  client: SupabaseClient | null = supabaseClient,
  globalTimeoutMs = 3500
): Promise<void> {
  await clearCrossUserBrowserState();
  if (!client) return;

  let timerId: ReturnType<typeof setTimeout> | undefined;
  let globalSucceeded = false;

  try {
    const result = await Promise.race([
      client.auth.signOut({ scope: 'global' }),
      new Promise<{ error: Error }>((resolve) => {
        timerId = setTimeout(() => {
          resolve({ error: new Error('Превышено время ожидания серверного выхода') });
        }, globalTimeoutMs);
      }),
    ]);
    globalSucceeded = !result?.error;
  } catch {
    globalSucceeded = false;
  } finally {
    if (timerId !== undefined) {
      clearTimeout(timerId);
    }
  }

  if (!globalSucceeded) {
    await client.auth.signOut({ scope: 'local' }).catch(() => {});
  }
}

export async function requestPasswordReset(
  email: string,
  client: SupabaseClient | null = supabaseClient
): Promise<void> {
  if (!client) {
    throw new Error('Supabase не настроен в переменных окружения');
  }
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Введите корректный адрес электронной почты');
  }

  const redirectTo =
    typeof window !== 'undefined' && window.location
      ? `${window.location.origin}${window.location.pathname}`
      : undefined;

  const { error } = await client.auth.resetPasswordForEmail(
    cleanEmail,
    redirectTo ? { redirectTo } : undefined
  );
  const emailDomain = cleanEmail.split('@')[1] || 'unknown';
  if (error) {
    logSecurityEvent('auth_password_reset_failed', { emailDomain, stage: 'request' });
    throw new Error(translateAuthError(error.message));
  }
  logSecurityEvent('auth_password_reset_requested', { emailDomain });
}

export async function completePasswordReset(
  newPassword: string,
  client: SupabaseClient | null = supabaseClient
): Promise<void> {
  if (!client) {
    throw new Error('Supabase не настроен в переменных окружения');
  }
  if (newPassword.length < MIN_NEW_PASSWORD_LENGTH) {
    throw new Error(`Пароль должен содержать минимум ${MIN_NEW_PASSWORD_LENGTH} символов`);
  }

  const { error } = await client.auth.updateUser({ password: newPassword });
  if (error) {
    logSecurityEvent('auth_password_reset_failed', { stage: 'complete' });
    throw new Error(translateAuthError(error.message));
  }
  logSecurityEvent('auth_password_updated');

  if (typeof window !== 'undefined' && window.history?.replaceState) {
    try {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    } catch {
      // ignore
    }
  }

  await signOut(client);
}
