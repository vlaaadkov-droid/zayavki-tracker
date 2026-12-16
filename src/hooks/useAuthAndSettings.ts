import type { User } from '@supabase/supabase-js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchMyLoginId, saveMyLoginId, signOut } from '../services/authService';
import {
  fetchRecentLoggedEmails,
  getEmailSignature,
  getKnownEmails,
  mergeKnownEmailLists,
  rememberKnownEmails,
  saveEmailSignature,
  saveKnownEmails,
  syncEmailSignatureToCloud,
  syncKnownEmailsToCloud,
  type KnownEmailEntry,
} from '../services/mailService';
import { isSupabaseConfigured, supabaseClient } from '../services/supabaseClient';
import {
  applyCloudSettingsLocally,
  extractWorkspacePreferences,
  fetchUserSettings,
  saveUserSettings,
  syncSettingsOnLogin,
  type UserCloudSettings,
} from '../services/userSettingsService';
import type { WorkspacePreferences } from '../types/procurement';
import { getWorkspacePreferences } from '../utils/workspacePrefs';
import { useTheme, type Theme } from './useTheme';

interface UseAuthAndSettingsOptions {
  onShowToast: (
    message: string,
    tone?: 'info' | 'success' | 'error'
  ) => void;
  onSessionReady: () => Promise<void>;
  onSignedOutReset: () => void;
}

export function useAuthAndSettings({
  onShowToast,
  onSessionReady,
  onSignedOutReset,
}: UseAuthAndSettingsOptions) {
  const { theme, setTheme } = useTheme();
  const latestThemeRef = useRef(theme);
  latestThemeRef.current = theme;

  const [authUser, setAuthUser] = useState<User | null>(null);
  const [userLoginId, setUserLoginId] = useState<string | null>(null);
  const [isAuthChecking, setIsAuthChecking] = useState(isSupabaseConfigured);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return /type=recovery/i.test(window.location.hash || window.location.search);
  });
  const [workspacePrefs, setWorkspacePrefs] = useState<WorkspacePreferences>(
    getWorkspacePreferences
  );
  const [emailSignature, setEmailSignature] = useState<string>(getEmailSignature);
  const [knownEmails, setKnownEmails] = useState<KnownEmailEntry[]>(getKnownEmails);
  const [aiKeyVersion, setAiKeyVersion] = useState(0);

  const authUserMetaRef = useRef<Record<string, unknown> | undefined>(undefined);
  authUserMetaRef.current = authUser?.user_metadata as Record<string, unknown> | undefined;

  const onSessionReadyRef = useRef(onSessionReady);
  onSessionReadyRef.current = onSessionReady;

  const onSignedOutResetRef = useRef(onSignedOutReset);
  onSignedOutResetRef.current = onSignedOutReset;

  const bumpAiKeyVersion = useCallback(() => {
    setAiKeyVersion((v) => v + 1);
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabaseClient) {
      setIsAuthChecking(false);
      void onSessionReadyRef.current();
      return;
    }

    let mounted = true;
    const sessionTimeoutId = window.setTimeout(() => {
      if (!mounted) return;
      setIsAuthChecking(false);
    }, 8000);

    const applyNextAuthUser = (nextUser: User | null) => {
      setAuthUser((prev) => {
        if (
          prev?.id === nextUser?.id &&
          prev?.email === nextUser?.email &&
          prev?.updated_at === nextUser?.updated_at
        ) {
          return prev;
        }
        return nextUser;
      });
    };

    void supabaseClient.auth
      .getSession()
      .then(({ data }) => {
        if (!mounted) return;
        window.clearTimeout(sessionTimeoutId);
        applyNextAuthUser(data.session?.user ?? null);
        setIsAuthChecking(false);
      })
      .catch(() => {
        if (!mounted) return;
        window.clearTimeout(sessionTimeoutId);
        applyNextAuthUser(null);
        setIsAuthChecking(false);
      });

    const {
      data: { subscription },
    } = supabaseClient.auth.onAuthStateChange((event, session) => {
      window.clearTimeout(sessionTimeoutId);
      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true);
      } else if (event === 'SIGNED_OUT') {
        setIsPasswordRecovery(false);
      }
      applyNextAuthUser(session?.user ?? null);
      setIsAuthChecking(false);
    });

    return () => {
      mounted = false;
      window.clearTimeout(sessionTimeoutId);
      subscription.unsubscribe();
    };
  }, []);

  const authUserId = authUser?.id ?? null;

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    if (!authUserId) {
      setUserLoginId(null);
      setEmailSignature('');
      setKnownEmails([]);
      onSignedOutResetRef.current();
      return;
    }

    let cancelled = false;
    const bootstrapUserSession = async () => {
      try {
        const [synced, loginId, recentLogged] = await Promise.all([
          syncSettingsOnLogin(authUserId, latestThemeRef.current),
          fetchMyLoginId(authUserId),
          fetchRecentLoggedEmails().catch(() => []),
        ]);
        if (!cancelled) {
          setTheme(
            synced.theme === 'dark' && latestThemeRef.current === 'glass'
              ? 'glass'
              : synced.theme
          );
          setWorkspacePrefs(extractWorkspacePreferences(synced));
          const metaSig = authUserMetaRef.current?.email_signature;
          if (typeof metaSig === 'string') {
            const cleanSig = metaSig.replace(/\r\n/g, '\n').trim();
            saveEmailSignature(cleanSig);
            setEmailSignature(cleanSig);
          } else {
            setEmailSignature(getEmailSignature());
          }
          const metaKnownRaw = authUserMetaRef.current?.known_emails;
          const metaKnown = Array.isArray(metaKnownRaw)
            ? (metaKnownRaw as KnownEmailEntry[])
            : [];
          const mergedKnown = saveKnownEmails(
            mergeKnownEmailLists(
              mergeKnownEmailLists(getKnownEmails(), metaKnown),
              recentLogged
            )
          );
          setKnownEmails(mergedKnown);
          setAiKeyVersion((v) => v + 1);
          setUserLoginId(loginId);
        }
      } catch {
        // Не блокируем загрузку заявок, если таблица настроек ещё обновляется
        const loginId = await fetchMyLoginId(authUserId).catch(() => null);
        if (!cancelled) {
          setUserLoginId(loginId);
        }
      }
      if (!cancelled) {
        await onSessionReadyRef.current();
      }
    };

    void bootstrapUserSession();
    return () => {
      cancelled = true;
    };
  }, [authUserId, onShowToast, setTheme]);

  useEffect(() => {
    if (!authUserId) return;
    const handleVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      void fetchUserSettings(authUserId)
        .then((cloud) => {
          if (!cloud) return;
          applyCloudSettingsLocally(cloud);
          setTheme(
            cloud.theme === 'dark' && latestThemeRef.current === 'glass'
              ? 'glass'
              : cloud.theme
          );
          setWorkspacePrefs(extractWorkspacePreferences(cloud));
          setAiKeyVersion((v) => v + 1);
        })
        .catch(() => {});
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [authUserId, setTheme]);

  const handleSelectTheme = useCallback(
    (nextTheme: Theme) => {
      setTheme(nextTheme);
      if (authUserId) {
        void saveUserSettings(authUserId, { theme: nextTheme }).catch(() => {});
      }
    },
    [authUserId, setTheme]
  );

  const handleToggleTheme = useCallback(() => {
    const nextTheme: Theme =
      theme === 'light' ? 'dark' : theme === 'dark' ? 'glass' : 'light';
    handleSelectTheme(nextTheme);
  }, [handleSelectTheme, theme]);

  const handleCloudSettingsChange = useCallback(
    (patch: Partial<UserCloudSettings>) => {
      // Локально применяем workspacePrefs даже в local-режиме без авторизации
      const currentLocal = { ...workspacePrefs, ...patch };
      const nextPrefs = extractWorkspacePreferences(currentLocal);
      setWorkspacePrefs(nextPrefs);

      const targetUserId = authUserId ?? '';
      if (!authUserId) {
        void saveUserSettings(targetUserId, { ...patch, theme }, null).catch(() => {});
        return;
      }

      void saveUserSettings(authUserId, { ...patch, theme: patch.theme ?? theme }).catch((err) => {
        onShowToast(
          err instanceof Error ? err.message : 'Ошибка синхронизации настроек',
          'error'
        );
      });
    },
    [authUserId, onShowToast, theme, workspacePrefs]
  );

  const handleSaveLoginId = useCallback(
    async (rawLoginId: string): Promise<boolean> => {
      if (!authUserId) {
        onShowToast('Войдите в облачный аккаунт, чтобы задать Login ID', 'error');
        return false;
      }
      try {
        const saved = await saveMyLoginId(rawLoginId);
        setUserLoginId(saved);
        onShowToast(`Login ID сохранён: @${saved}`, 'success');
        return true;
      } catch (err) {
        onShowToast(
          err instanceof Error ? err.message : 'Не удалось сохранить Login ID',
          'error'
        );
        return false;
      }
    },
    [authUserId, onShowToast]
  );

  const handleSaveEmailSignature = useCallback(
    async (rawSignature: string) => {
      const clean = rawSignature.replace(/\r\n/g, '\n').trim();
      saveEmailSignature(clean);
      setEmailSignature(clean);
      if (authUserId) {
        try {
          await syncEmailSignatureToCloud(clean);
        } catch (err) {
          onShowToast(
            err instanceof Error ? err.message : 'Ошибка синхронизации подписи с аккаунтом',
            'error'
          );
          return;
        }
      }
      onShowToast(
        clean ? 'Личная подпись к письмам сохранена' : 'Подпись к письмам очищена',
        clean ? 'success' : 'info'
      );
    },
    [authUserId, onShowToast]
  );

  const handleRememberEmails = useCallback(
    (items: Array<string | { email: string; label?: string }>) => {
      const updated = rememberKnownEmails(items);
      setKnownEmails(updated);
      if (authUserId) {
        void syncKnownEmailsToCloud(updated).catch(() => {});
      }
    },
    [authUserId]
  );

  const handleSignOut = useCallback(async () => {
    try {
      await signOut();
      setUserLoginId(null);
      setEmailSignature('');
      setKnownEmails([]);
      setWorkspacePrefs(getWorkspacePreferences());
      onSignedOutResetRef.current();
      setAiKeyVersion((v) => v + 1);
      onShowToast('Вы вышли из аккаунта', 'info');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Ошибка выхода из аккаунта', 'error');
    }
  }, [onShowToast]);

  const clearPasswordRecovery = useCallback(() => {
    setIsPasswordRecovery(false);
  }, []);

  return {
    theme,
    authUser,
    authUserId,
    userLoginId,
    isAuthChecking,
    isPasswordRecovery,
    clearPasswordRecovery,
    workspacePrefs,
    emailSignature,
    knownEmails,
    aiKeyVersion,
    bumpAiKeyVersion,
    handleSelectTheme,
    handleToggleTheme,
    handleCloudSettingsChange,
    handleSaveEmailSignature,
    handleRememberEmails,
    handleSaveLoginId,
    handleSignOut,
  };
}
