import type { User } from '@supabase/supabase-js';
import { clearWorkspacePreferences } from '../utils/workspacePrefs';
import { clearLocalAiSettings } from './aiEmailService';
import { clearAllOfflineCaches } from './offlineCache';
import { supabaseClient } from './supabaseClient';

function translateAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('invalid login credentials')) {
    return 'Неверный email или пароль';
  }
  if (lower.includes('user already registered') || lower.includes('already exists')) {
    return 'Пользователь с таким email уже зарегистрирован — попробуйте войти';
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
  if (lower.includes('network') || lower.includes('fetch')) {
    return 'Нет связи с сервером — проверьте подключение к интернету';
  }
  return message;
}

export async function signUpWithEmail(
  email: string,
  password: string
): Promise<{ user: User | null; needsEmailConfirmation: boolean }> {
  if (!supabaseClient) {
    throw new Error('Supabase не настроен в переменных окружения');
  }
  const cleanEmail = email.trim().toLowerCase();
  const { data, error } = await supabaseClient.auth.signUp({
    email: cleanEmail,
    password,
  });
  if (error) {
    throw new Error(translateAuthError(error.message));
  }
  const needsEmailConfirmation = Boolean(data.user && !data.session);
  return { user: data.user, needsEmailConfirmation };
}

export async function signInWithEmail(
  email: string,
  password: string
): Promise<User> {
  if (!supabaseClient) {
    throw new Error('Supabase не настроен в переменных окружения');
  }
  const cleanEmail = email.trim().toLowerCase();
  const { data, error } = await supabaseClient.auth.signInWithPassword({
    email: cleanEmail,
    password,
  });
  if (error) {
    throw new Error(translateAuthError(error.message));
  }
  if (!data.user) {
    throw new Error('Не удалось выполнить вход');
  }
  return data.user;
}

export async function signOut(): Promise<void> {
  clearLocalAiSettings();
  clearWorkspacePreferences();
  clearAllOfflineCaches();
  if (!supabaseClient) return;
  const { error } = await supabaseClient.auth.signOut();
  if (error) {
    throw new Error(translateAuthError(error.message));
  }
}

export async function claimLegacyDataIfAny(): Promise<number> {
  if (!supabaseClient) return 0;
  try {
    const { data, error } = await supabaseClient.rpc('claim_legacy_data');
    if (error) {
      // Игнорируем, если функция ещё не создана или данные уже привязаны
      return 0;
    }
    return typeof data === 'number' ? data : 0;
  } catch {
    return 0;
  }
}
