import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  LogIn,
  Moon,
  Sun,
  UserPlus,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { BrandLogoOrbit, BrandWordmark } from './BrandMark';
import type { Theme } from '../hooks/useTheme';
import {
  MIN_NEW_PASSWORD_LENGTH,
  checkLoginIdAvailable,
  completePasswordReset,
  requestPasswordReset,
  signInWithEmail,
  signUpWithEmail,
} from '../services/authService';
import {
  captureInviteCodeFromLocation,
  clearPendingInviteCode,
  getPendingInviteCode,
  savePendingJoinProfile,
} from '../services/organizationService';
import {
  getRememberMePreference,
  getRememberedEmail,
  setRememberMePreference,
} from '../services/supabaseClient';
import { isValidLoginId, normalizeLoginId } from '../utils/loginId';
import { markPendingSignupWelcome } from '../utils/welcome';

type LoginCheckState = 'idle' | 'checking' | 'available' | 'taken' | 'error';

function tryStoreBrowserCredential(email: string, password: string, displayName?: string): void {
  try {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
    const win = window as unknown as {
      PasswordCredential?: new (init: {
        id: string;
        password: string;
        name?: string;
      }) => Credential;
    };
    const credsApi = navigator.credentials as
      | (CredentialsContainer & { store?: (cred: Credential) => Promise<Credential | void> })
      | undefined;
    if (win.PasswordCredential && credsApi?.store) {
      const cred = new win.PasswordCredential({
        id: email.trim().toLowerCase(),
        password,
        name: displayName?.trim() || email.trim().toLowerCase(),
      });
      void credsApi.store(cred).catch(() => {});
    }
  } catch {
    // Игнорируем в браузерах без PasswordCredential API
  }
}

interface AuthScreenProps {
  theme: Theme;
  onToggleTheme: () => void;
  isPasswordRecovery?: boolean;
  onPasswordRecoveryComplete?: () => void;
}

export function AuthScreen({
  theme,
  onToggleTheme,
  isPasswordRecovery = false,
  onPasswordRecoveryComplete,
}: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login');
  const [email, setEmail] = useState(() => getRememberedEmail());
  const [rememberMe, setRememberMe] = useState(() => getRememberMePreference());
  const [loginId, setLoginId] = useState('');
  const [loginCheckState, setLoginCheckState] = useState<LoginCheckState>('idle');
  const [fullName, setFullName] = useState('');
  const [position, setPosition] = useState('');
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    if (mode !== 'register') {
      setLoginCheckState('idle');
      return;
    }
    const clean = normalizeLoginId(loginId);
    if (!clean || !isValidLoginId(clean)) {
      setLoginCheckState('idle');
      return;
    }

    let cancelled = false;
    setLoginCheckState('checking');
    const timerId = window.setTimeout(() => {
      void checkLoginIdAvailable(clean)
        .then((available) => {
          if (cancelled) return;
          setLoginCheckState(available ? 'available' : 'taken');
        })
        .catch(() => {
          if (cancelled) return;
          setLoginCheckState('error');
        });
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, [loginId, mode]);

  useEffect(() => {
    const captured = captureInviteCodeFromLocation();
    const activeCode = captured || getPendingInviteCode();
    if (!activeCode) return;

    setInviteCode(activeCode);
    if (captured) {
      setMode('register');
    }
  }, []);

  const handleSwitchMode = (nextMode: 'login' | 'register' | 'forgot') => {
    setMode(nextMode);
    setError(null);
    setInfo(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);

    if (isPasswordRecovery) {
      if (password.length < MIN_NEW_PASSWORD_LENGTH) {
        setError(`Пароль должен содержать минимум ${MIN_NEW_PASSWORD_LENGTH} символов`);
        return;
      }
      if (password !== confirmPassword) {
        setError('Пароли не совпадают');
        return;
      }
      setIsSubmitting(true);
      try {
        await completePasswordReset(password);
        setPassword('');
        setConfirmPassword('');
        setInfo('Пароль обновлён! Войдите с новым паролем.');
        setMode('login');
        onPasswordRecoveryComplete?.();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Не удалось обновить пароль');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (!email.trim()) {
      setError('Введите адрес электронной почты');
      return;
    }

    if (mode === 'forgot') {
      setIsSubmitting(true);
      try {
        await requestPasswordReset(email);
        setInfo(
          'Если аккаунт с этой почтой существует, мы отправили одноразовую ссылку для сброса пароля. Проверьте «Входящие» и «Спам».'
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Не удалось отправить ссылку для сброса');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    const cleanLogin = normalizeLoginId(loginId);
    if (mode === 'register' && !isValidLoginId(cleanLogin)) {
      setError(
        'Укажите логин (Login ID): 3–32 символа — латиница (a–z), цифры (0–9), точка, «_» или «-»'
      );
      return;
    }
    const minPasswordLen = mode === 'register' ? MIN_NEW_PASSWORD_LENGTH : 6;
    if (password.length < minPasswordLen) {
      setError(`Пароль должен содержать минимум ${minPasswordLen} символов`);
      return;
    }
    if (mode === 'register' && password !== confirmPassword) {
      setError('Пароли не совпадают');
      return;
    }

    if (mode === 'register' && loginCheckState === 'taken') {
      setError('Этот логин уже занят — выберите другой');
      return;
    }

    setIsSubmitting(true);
    try {
      if (mode === 'login') {
        await signInWithEmail(email, password, { rememberMe });
        if (rememberMe) {
          tryStoreBrowserCredential(email, password);
        }
      } else {
        if (inviteCode) {
          savePendingJoinProfile(fullName, position);
        }
        const res = await signUpWithEmail(email, password, cleanLogin, {
          fullName,
          position,
        });
        markPendingSignupWelcome(email);
        tryStoreBrowserCredential(email, password, fullName || `@${cleanLogin}`);
        if (res.needsEmailConfirmation) {
          setInfo(
            `Аккаунт @${cleanLogin} создан! Подтвердите почту по ссылке из письма, затем войдите.`
          );
          setMode('login');
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось выполнить вход');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="ios-canvas safe-top safe-bottom safe-x relative flex min-h-[100dvh] flex-col items-center justify-center px-4 py-8 text-[#1C1C1E] dark:text-[#F5F5F7]">
      <button
        type="button"
        onClick={onToggleTheme}
        aria-label={theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему'}
        title={theme === 'dark' ? 'Светлая тема' : 'Тёмная тема'}
        className="fixed top-[calc(1rem+env(safe-area-inset-top,0px))] right-4 inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-900/[0.12] bg-white text-[#1C1C1E] shadow-xs transition hover:bg-slate-100 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
      >
        {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
      </button>

      <div className="mb-5 flex flex-col items-center text-center">
        <BrandLogoOrbit size="md" />
        <BrandWordmark size="md" as="h1" className="mt-3.5" />
        <p className="mt-2 text-[13px] text-[#475569] dark:text-[#CBD5E1]">
          Личный кабинет и синхронизация между устройствами
        </p>
      </div>

      <div className="ios-sheet w-full max-w-sm rounded-3xl p-6">
        {inviteCode && (
          <div className="mb-3 flex items-start justify-between gap-2 rounded-2xl border border-[#0062CC]/25 bg-[#0062CC]/10 px-3 py-2.5 text-xs text-[#0058B8] dark:border-[#0A84FF]/30 dark:bg-[#0A84FF]/15 dark:text-[#64D2FF]">
            <div className="flex min-w-0 items-start gap-2">
              <Building2 className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="min-w-0 leading-snug">
                <div className="font-semibold">
                  У вас есть приглашение в компанию ({inviteCode})
                </div>
                <div className="mt-0.5 opacity-90">
                  Войдите или зарегистрируйтесь, чтобы вступить.
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                clearPendingInviteCode();
                setInviteCode(null);
              }}
              aria-label="Сбросить ключ доступа"
              title="Убрать ключ доступа"
              className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full opacity-75 transition hover:bg-black/10 hover:opacity-100 dark:hover:bg-white/10"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {!isPasswordRecovery && mode !== 'forgot' && (
          <div className="grid grid-cols-2 rounded-full border border-slate-900/[0.12] bg-slate-900/[0.06] p-1 dark:border-white/[0.1] dark:bg-white/[0.07]">
            <button
              type="button"
              onClick={() => handleSwitchMode('login')}
              className={`inline-flex h-8 items-center justify-center rounded-full px-3 text-xs font-medium leading-none transition ${
                mode === 'login'
                  ? 'bg-white text-[#1C1C1E] shadow-xs dark:bg-white/[0.16] dark:text-[#F5F5F7]'
                  : 'text-[#475569] hover:text-[#1C1C1E] dark:text-[#CBD5E1] dark:hover:text-[#F5F5F7]'
              }`}
            >
              Вход
            </button>
            <button
              type="button"
              onClick={() => handleSwitchMode('register')}
              className={`inline-flex h-8 items-center justify-center rounded-full px-3 text-xs font-medium leading-none transition ${
                mode === 'register'
                  ? 'bg-white text-[#1C1C1E] shadow-xs dark:bg-white/[0.16] dark:text-[#F5F5F7]'
                  : 'text-[#475569] hover:text-[#1C1C1E] dark:text-[#CBD5E1] dark:hover:text-[#F5F5F7]'
              }`}
            >
              Регистрация
            </button>
          </div>
        )}

        {isPasswordRecovery && (
          <div className="mb-1 space-y-1">
            <h2 className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
              Установка нового пароля
            </h2>
            <p className="text-xs text-[#475569] dark:text-[#CBD5E1]">
              Придумайте новый пароль (минимум {MIN_NEW_PASSWORD_LENGTH} символов). После сохранения все старые сессии будут завершены.
            </p>
          </div>
        )}

        {!isPasswordRecovery && mode === 'forgot' && (
          <div className="mb-1 space-y-1">
            <h2 className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
              Восстановление пароля
            </h2>
            <p className="text-xs text-[#475569] dark:text-[#CBD5E1]">
              Укажите почту аккаунта — мы отправим одноразовую ссылку с ограниченным сроком действия.
            </p>
          </div>
        )}

        <form
          method="post"
          action="#"
          autoComplete="on"
          onSubmit={(e) => void handleSubmit(e)}
          className="mt-4 space-y-3"
        >
          {!isPasswordRecovery && (
            <div>
              <label
                htmlFor="auth-email"
                className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]"
              >
                Электронная почта
              </label>
              <input
                id="auth-email"
                name={mode === 'login' ? 'username' : 'email'}
                type="email"
                inputMode="email"
                autoComplete={mode === 'login' ? 'username' : 'email'}
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@yandex.ru"
                className="w-full rounded-xl border border-slate-900/[0.14] bg-white px-3.5 py-2.5 text-sm text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:focus:border-[#0066D6]"
              />
            </div>
          )}

          {mode === 'register' && (
            <div>
              <label
                htmlFor="auth-login-id"
                className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]"
              >
                Индивидуальный логин (Login ID)
              </label>
              <div className="relative">
                <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-sm font-medium text-[#475569] dark:text-[#CBD5E1]">
                  @
                </span>
                <input
                  id="auth-login-id"
                  name="nickname"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  required
                  value={loginId}
                  onChange={(e) => setLoginId(e.target.value)}
                  placeholder="ivanov_s"
                  className="w-full rounded-xl border border-slate-900/[0.14] bg-white py-2.5 pr-3.5 pl-8 font-mono text-sm text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:focus:border-[#0066D6]"
                />
              </div>
              {loginCheckState === 'checking' && (
                <p className="mt-1 flex items-center gap-1.5 text-xs text-[#475569] dark:text-[#CBD5E1]">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  <span>Проверяем доступность логина…</span>
                </p>
              )}
              {loginCheckState === 'available' && (
                <p className="mt-1 flex items-center gap-1 text-xs font-medium text-[#1B7A34] dark:text-[#30D158]">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>Логин @{normalizeLoginId(loginId)} свободен</span>
                </p>
              )}
              {loginCheckState === 'taken' && (
                <p className="mt-1 flex items-center gap-1 text-xs font-medium text-[#D70015] dark:text-[#FF6961]">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>Этот логин уже занят — выберите другой</span>
                </p>
              )}
              {loginCheckState === 'error' && (
                <p className="mt-1 text-xs text-[#9A5200] dark:text-[#FFD60A]">
                  Не удалось проверить уникальность сейчас — проверка повторится при регистрации.
                </p>
              )}
              <p className="mt-1 text-[13px] leading-snug text-[#475569] dark:text-[#CBD5E1]">
                3–32 символа: латиница (a–z), цифры (0–9), «.» «_» «-». По логину коллеги
                отправляют заявки на согласование.
              </p>
            </div>
          )}

          {mode === 'register' && inviteCode && (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                  Имя (ФИО)
                </label>
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Иванов Сергей"
                  className="w-full rounded-xl border border-slate-900/[0.14] bg-white px-3 py-2 text-[13px] text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                  Должность
                </label>
                <input
                  type="text"
                  value={position}
                  onChange={(e) => setPosition(e.target.value)}
                  placeholder="Поставщик"
                  className="w-full rounded-xl border border-slate-900/[0.14] bg-white px-3 py-2 text-[13px] text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7]"
                />
              </div>
            </div>
          )}

          {(isPasswordRecovery || mode !== 'forgot') && (
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label
                  htmlFor="auth-password"
                  className="block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]"
                >
                  {isPasswordRecovery ? 'Новый пароль' : 'Пароль'}
                </label>
                {!isPasswordRecovery && mode === 'login' && (
                  <button
                    type="button"
                    onClick={() => handleSwitchMode('forgot')}
                    className="text-xs font-medium text-[#0062CC] hover:underline dark:text-[#64D2FF]"
                  >
                    Забыли пароль?
                  </button>
                )}
              </div>
              <div className="relative">
                <input
                  id="auth-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'login' && !isPasswordRecovery ? 'current-password' : 'new-password'}
                  minLength={isPasswordRecovery || mode === 'register' ? MIN_NEW_PASSWORD_LENGTH : 6}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={
                    isPasswordRecovery || mode === 'register'
                      ? `Минимум ${MIN_NEW_PASSWORD_LENGTH} символов`
                      : 'Минимум 6 символов'
                  }
                  className="w-full rounded-xl border border-slate-900/[0.14] bg-white py-2.5 pr-10 pl-3.5 text-sm text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:focus:border-[#0066D6]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
                  className="absolute top-1/2 right-2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-[#475569] hover:bg-slate-900/[0.06] hover:text-[#1C1C1E] dark:text-[#CBD5E1] dark:hover:bg-white/[0.1] dark:hover:text-[#F5F5F7]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
          )}

          {!isPasswordRecovery && mode === 'login' && (
            <label className="flex cursor-pointer items-start gap-2.5 pt-0.5 text-xs text-[#475569] select-none dark:text-[#CBD5E1]">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => {
                  const next = e.target.checked;
                  setRememberMe(next);
                  setRememberMePreference(next);
                }}
                className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-900/25 accent-[#0062CC] dark:accent-[#0A84FF]"
              />
              <span className="leading-snug">
                Запомнить меня на этом устройстве (сохранение пароля поддерживается менеджером паролей браузера / Face ID)
              </span>
            </label>
          )}

          {(isPasswordRecovery || mode === 'register') && (
            <div>
              <label
                htmlFor="auth-password-confirm"
                className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]"
              >
                Повторите пароль
              </label>
              <input
                id="auth-password-confirm"
                name="confirmPassword"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                minLength={MIN_NEW_PASSWORD_LENGTH}
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Ещё раз пароль"
                className="w-full rounded-xl border border-slate-900/[0.14] bg-white px-3.5 py-2.5 text-sm text-[#1C1C1E] focus:border-[#0062CC] focus:outline-none dark:border-white/[0.12] dark:bg-zinc-900 dark:text-[#F5F5F7] dark:focus:border-[#0066D6]"
              />
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-2xl border border-[#FF3B30]/25 bg-[#FF3B30]/10 px-3 py-2 text-xs text-[#D70015] dark:border-[#FF453A]/30 dark:bg-[#FF453A]/15 dark:text-[#FF6961]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {info && (
            <div className="flex items-start gap-2 rounded-2xl border border-[#34C759]/30 bg-[#34C759]/10 px-3 py-2 text-xs text-[#1B7A34] dark:border-[#30D158]/30 dark:bg-[#30D158]/15 dark:text-[#30D158]">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{info}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={
              isSubmitting ||
              (!isPasswordRecovery &&
                mode === 'register' &&
                (loginCheckState === 'taken' || loginCheckState === 'checking'))
            }
            className="ios-btn-blue mt-1 inline-flex h-10 w-full items-center justify-center gap-2 rounded-full text-sm transition active:scale-[0.99] disabled:opacity-50"
          >
            {isSubmitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : isPasswordRecovery || mode === 'login' || mode === 'forgot' ? (
              <LogIn className="h-4 w-4" />
            ) : (
              <UserPlus className="h-4 w-4" />
            )}
            <span>
              {isSubmitting
                ? 'Подождите...'
                : isPasswordRecovery
                  ? 'Сохранить новый пароль'
                  : mode === 'forgot'
                    ? 'Отправить ссылку для сброса'
                    : mode === 'login'
                      ? 'Войти'
                      : 'Создать аккаунт'}
            </span>
          </button>

          {!isPasswordRecovery && mode === 'forgot' && (
            <button
              type="button"
              onClick={() => handleSwitchMode('login')}
              className="inline-flex h-9 w-full items-center justify-center rounded-full border border-slate-900/[0.12] bg-white text-xs font-medium text-[#1C1C1E] transition hover:bg-slate-100 dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
            >
              Вернуться ко входу
            </button>
          )}
        </form>

        <p className="mt-4 text-center text-[13px] leading-relaxed text-[#475569] dark:text-[#CBD5E1]">
          Подходит любая почта (Яндекс, Mail, Gmail) · Работает без VPN на ПК, iPhone и Android
        </p>
      </div>
    </div>
  );
}
