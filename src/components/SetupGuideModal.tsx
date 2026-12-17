import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  KeyRound,
  Mail,
  RotateCcw,
  Sparkles,
  X,
  ZoomIn,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

export type MailGuideProvider = 'yandex_mail' | 'mailru' | 'gmail' | 'rambler' | 'custom';
export type SetupGuideMode = 'alice' | MailGuideProvider;

interface SetupGuideModalProps {
  isOpen: boolean;
  mode: SetupGuideMode;
  onClose: () => void;
}

export interface GuideStep {
  title: string;
  body: string;
  tip?: string;
  linkLabel?: string;
  linkUrl?: string;
  imageSrc?: string;
  imageAlt?: string;
  imageCaption?: string;
}

function getGuideStorageKey(provider: MailGuideProvider): string {
  return provider === 'yandex_mail'
    ? 'procurement_ymail_guide_done_v1'
    : `procurement_mail_guide_done_${provider}_v1`;
}

function readSavedDoneSteps(provider: MailGuideProvider): number[] {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return [];
    const raw = window.sessionStorage.getItem(getGuideStorageKey(provider));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((n): n is number => typeof n === 'number' && Number.isInteger(n));
  } catch {
    return [];
  }
}

function saveDoneSteps(provider: MailGuideProvider, indices: number[]): void {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    const key = getGuideStorageKey(provider);
    if (indices.length === 0) {
      window.sessionStorage.removeItem(key);
    } else {
      window.sessionStorage.setItem(key, JSON.stringify(indices));
    }
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

export const ALICE_STEPS: GuideStep[] = [
  {
    title: 'Войдите в консоль Yandex Cloud',
    body: 'Откройте console.yandex.cloud под своим Яндекс-аккаунтом. Если вы заходите впервые, сервис предложит создать облако, каталог (по умолчанию «default») и привязать платёжный аккаунт (обычно выдаётся стартовый грант — с него списываются копейки только за ваши личные запросы).',
    linkLabel: 'Открыть console.yandex.cloud',
    linkUrl: 'https://console.yandex.cloud/',
  },
  {
    title: 'Скопируйте Folder ID (Идентификатор каталога)',
    body: 'На главной странице каталога (сверху или в правой колонке «Информация о каталоге») найдите поле «ID каталога». Он всегда начинается с символов «b1g...» (например: b1g9a8b7c6d5e4f3g2h1). Нажмите на значок копирования и вставьте в поле Folder ID.',
    tip: 'Также Folder ID виден прямо в адресной строке браузера после слова /folders/b1g...',
  },
  {
    title: 'Создайте сервисный аккаунт и выдайте роль',
    body: 'В левом меню откройте «Сервисные аккаунты» (или раздел IAM → Сервисные аккаунты) → нажмите «Создать сервисный аккаунт». Введите любое имя латиницей, например alice-helper. В блоке «Роли в каталоге» нажмите «Добавить роль», введите в поиск languageModels и выберите ровно одну роль: ai.languageModels.user.',
    tip: 'Без роли ai.languageModels.user Алиса вернёт ошибку доступа 403.',
  },
  {
    title: 'Выпустите API-ключ (самый важный шаг!)',
    body: 'Откройте созданный сервисный аккаунт → сверху нажмите «Создать новый ключ» → «Создать API-ключ». Можете задать короткое описание, срок действия — бессрочный, и нажмите «Создать».',
    tip: 'ВАЖНО: на экране покажут «Идентификатор ключа» (начинается на aje...) и «Секретный ключ» (начинается на AQVN...). Скопируйте именно СЕКРЕТНЫЙ КЛЮЧ (AQVN...) — его показывают только один раз!',
  },
  {
    title: 'Сохраните и проверьте в приложении',
    body: 'Вставьте Folder ID (b1g...) и секретный ключ (AQVN...) в поля во вкладке «Алиса AI», нажмите синюю кнопку «Сохранить», а затем «Проверить ключ». После зелёного сообщения ИИ-помощник заработает на всех ваших устройствах.',
  },
];

export const YANDEX_MAIL_STEPS: GuideStep[] = [
  {
    title: 'Откройте настройки Яндекс.Почты',
    body: 'Откройте Яндекс.Почту на компьютере (Яндекс 360) → нажмите значок шестерёнки в самом низу левой панели → в открывшемся окне нажмите справа сверху «Все настройки →».',
    linkLabel: 'Настройки Яндекс.Почты',
    linkUrl: 'https://mail.yandex.ru/#setup/client',
    imageSrc: './guides/yandex-mail/step-1-yandex-settings.png',
    imageAlt: 'Шаг 1: шестерёнка настроек слева внизу и кнопка «Все настройки» в Яндекс 360',
    imageCaption: 'Шестерёнка ⚙ слева внизу → «Все настройки →»',
  },
  {
    title: 'Перейдите в раздел «Почтовые программы»',
    body: 'На странице «Все настройки» выберите плитку или пункт левого меню «Почтовые программы» (с пометкой «Доступ к ящику с помощью почтовых программ по протоколу IMAP»).',
    imageSrc: './guides/yandex-mail/step-2-yandex-all-settings.png',
    imageAlt: 'Шаг 2: раздел «Почтовые программы» в разделе «Все настройки» Яндекс.Почты',
    imageCaption: 'Раздел «Почтовые программы» в меню «Все настройки»',
  },
  {
    title: 'Включите протокол IMAP и откройте «Пароли приложений»',
    body: 'Поставьте галочку «С сервера imap.yandex.ru по протоколу IMAP» и убедитесь, что отмечено «Пароли приложений и OAuth-токены» (галочка сохраняется сама сразу после клика). Затем нажмите синюю ссылку «Пароли приложений».',
    tip: 'Даже для отправки писем из нашего приложения Яндекс требует, чтобы переключатель IMAP был включён.',
    linkLabel: 'Открыть раздел IMAP сразу',
    linkUrl: 'https://mail.yandex.ru/#setup/client',
    imageSrc: './guides/yandex-mail/step-3-yandex-imap.png',
    imageAlt: 'Шаг 3: галочка IMAP и синяя ссылка «Пароли приложений» в Яндекс.Почте',
    imageCaption: 'Галочка IMAP + синяя ссылка «Пароли приложений»',
  },
  {
    title: 'Откройте «Безопасность → Пароли приложений» в Яндекс ID',
    body: 'Если вы открывали ссылку из шага 3 — сразу попадёте в нужный раздел. Если открыли id.yandex.ru самостоятельно, выберите слева «Безопасность», пролистайте страницу вниз до блока «Доступ к вашим данным» и нажмите «Пароли приложений».',
    linkLabel: 'Открыть Пароли приложений',
    linkUrl: 'https://id.yandex.ru/security/app-passwords',
    imageSrc: './guides/yandex-mail/step-4-yandex-id-security.png',
    imageAlt: 'Шаг 4: раздел «Безопасность» и ссылка «Пароли приложений» в Яндекс ID',
    imageCaption: 'Яндекс ID → «Безопасность» → «Пароли приложений»',
  },
  {
    title: 'Выберите «Почта (IMAP, POP3, SMTP) +»',
    body: 'В разделе «Создать пароль приложения» найдите первую строку «Почта (IMAP, POP3, SMTP)» и нажмите значок «+» справа от неё.',
    imageSrc: './guides/yandex-mail/step-5-yandex-id-mail-plus.png',
    imageAlt: 'Шаг 5: выбор строки «Почта (IMAP, POP3, SMTP) +» в Яндекс ID',
    imageCaption: 'Выбор «Почта (IMAP, POP3, SMTP) +» в Яндекс ID',
  },
  {
    title: 'Придумайте имя и скопируйте одноразовый 16-значный код',
    body: 'В окне «1 из 2» введите любое понятное название (например, «Трекер заявок») и нажмите «Далее». В окне «2 из 2» нажмите значок копирования справа от 16-значного кода.',
    tip: 'Пароль показывается только один раз! Не нажимайте «Закрыть», пока не вставите скопированный код на следующем шаге. Обычный пароль от Яндекса здесь не подойдёт.',
    imageSrc: './guides/yandex-mail/step-6-yandex-id-modal.png',
    imageAlt: 'Шаг 6: окна создания и копирования 16-значного пароля приложения в Яндекс ID',
    imageCaption: 'Окно «1 из 2» (название) → окно «2 из 2» (копирование пароля)',
  },
  {
    title: 'Вставьте адрес и пароль в «Настройки → Почта» и проверьте',
    body: 'Вернитесь в это окно настроек: введите свой полный адрес почты и вставьте скопированный 16-значный код в поле пароля. Нажмите «Сохранить», затем «Проверить подключение».',
    tip: 'Сервер отправки Yandex Cloud уже подключён автоматически — вручную искать ссылки не нужно. Если код скопировался с пробелами, сайт удалит лишние пробелы сам.',
    imageSrc: './guides/yandex-mail/step-7-app-settings.png',
    imageAlt: 'Шаг 7: заполнение полей адреса и пароля в окне «Настройки → Почта» приложения',
    imageCaption: 'Поля «Адрес» и «Пароль приложения» + кнопки «Сохранить» и «Проверить подключение»',
  },
];

export const MAILRU_STEPS: GuideStep[] = [
  {
    title: 'Проверьте, что к почте привязан телефон',
    body: 'Чтобы создать специальный пароль для почтовой программы, к ящику должен быть привязан номер телефона. Перейдите в «Контакты и адреса» в Mail ID и убедитесь, что телефон привязан (если нет — привяжите).',
    tip: 'С обычным паролем от почты Mail.ru войти в стороннюю программу не получится.',
    linkLabel: 'Проверить телефон в «Контакты и адреса»',
    linkUrl: 'https://id.mail.ru/contacts',
    imageSrc: './guides/mailru/step-1-settings.svg',
    imageAlt: 'Шаг 1: Настройки → Все настройки → Безопасность в Mail.ru',
    imageCaption: 'Сначала проверьте телефон, затем в почте: Настройки ⚙ → Все настройки → Безопасность',
  },
  {
    title: 'Откройте «Пароли для внешних приложений» и нажмите «Создать»',
    body: 'Откройте почту (e.mail.ru/inbox), в левом нижнем углу перейдите в Настройки → Все настройки → Безопасность → «Пароли для внешних приложений» (или сразу по кнопке ниже). Нажмите «Создать», дайте паролю название (например, «Трекер заявок»), нажмите «Продолжить», выберите тип протокола («Полный доступ к Почте») и снова нажмите «Продолжить».',
    linkLabel: 'Открыть «Пароли для внешних приложений»',
    linkUrl: 'https://account.mail.ru/user/2-step-auth/passwords/',
    imageSrc: './guides/mailru/step-2-app-password.svg',
    imageAlt: 'Шаг 2: создание пароля для внешнего приложения в Mail.ru',
    imageCaption: '«Пароли для внешних приложений» → «Создать» → название → протокол → «Продолжить»',
  },
  {
    title: 'Скопируйте пароль и вставьте в «Настройки → Почта»',
    body: 'Скопируйте сгенерированный пароль (он показывается только один раз!), вернитесь в «Настройки → Почта», выберите провайдер «Mail.ru / VK WorkMail», вставьте адрес и пароль приложения, нажмите «Сохранить» и «Проверить подключение».',
    imageSrc: './guides/mailru/step-3-copy-and-test.svg',
    imageAlt: 'Шаг 3: копирование одноразового пароля Mail.ru и вставка в приложение',
    imageCaption: 'Скопируйте пароль → вставьте в «Настройки → Почта» → тест отправки',
  },
];

export const GMAIL_STEPS: GuideStep[] = [
  {
    title: 'Убедитесь, что включена двухэтапная аутентификация (2FA)',
    body: 'Google разрешает создавать пароли приложений только при включённой двухэтапной аутентификации. Откройте раздел «Безопасность» Google Аккаунта и проверьте статус 2FA.',
    tip: 'Если у вас корпоративный Google Workspace, администратор домена должен разрешить пароли приложений в консоли.',
    linkLabel: 'Открыть безопасность Google Аккаунта',
    linkUrl: 'https://myaccount.google.com/security',
    imageSrc: './guides/gmail/step-1-2fa.svg',
    imageAlt: 'Шаг 1: включение двухэтапной аутентификации в Google Аккаунте',
    imageCaption: 'Google Аккаунт → «Безопасность» → «Двухэтапная аутентификация»',
  },
  {
    title: 'Создайте 16-значный пароль приложения и вставьте в настройки',
    body: 'Откройте страницу «Пароли приложений» по прямой ссылке ниже, введите название «Трекер заявок» и нажмите «Создать». Скопируйте 16-буквенный код и вставьте его в «Настройки → Почта» (провайдер «Gmail / Google Workspace»).',
    tip: 'Пробелы внутри 16-значного кода можно не удалять — приложение очистит их автоматически.',
    linkLabel: 'Открыть Пароли приложений Google',
    linkUrl: 'https://myaccount.google.com/apppasswords',
    imageSrc: './guides/gmail/step-2-app-password.svg',
    imageAlt: 'Шаг 2: создание 16-значного пароля приложения в Google',
    imageCaption: 'myaccount.google.com/apppasswords → введите имя → скопируйте 16-значный код',
  },
];

export const RAMBLER_STEPS: GuideStep[] = [
  {
    title: 'Включите доступ для почтовых программ и проверьте пароль',
    body: 'Откройте настройки Рамблер/почты → раздел «Программы» и переведите тумблер «Доступ к почтовому ящику с помощью почтовых клиентов» в положение «Вкл.» (подтвердите капчей). После этого укажите в нашем приложении обычный пароль от почты (или пароль приложения из id.rambler.ru, если включена 2FA).',
    linkLabel: 'Настройки почтовых программ Rambler',
    linkUrl: 'https://mail.rambler.ru/settings/mailapps',
    imageSrc: './guides/rambler/step-1-programs.svg',
    imageAlt: 'Шаг 1: включение доступа для почтовых программ в Рамблер/почте',
    imageCaption: 'Настройки → «Программы» → включить доступ (и пароль 2FA при наличии)',
  },
  {
    title: 'Если включена 2FA — создайте пароль приложения в Rambler ID',
    body: 'При включённой двухфакторной защите откройте раздел безопасности Rambler ID по ссылке ниже, выпустите пароль для внешнего приложения и вставьте его в «Настройки → Почта» (провайдер «Rambler», smtp.rambler.ru · порт 465 SSL).',
    linkLabel: 'Открыть безопасность Rambler ID',
    linkUrl: 'https://id.rambler.ru/account/security',
  },
];

export const CUSTOM_SMTP_STEPS: GuideStep[] = [
  {
    title: 'Запросите параметры SMTP у системного администратора',
    body: 'Для корпоративной почты на своём домене выберите провайдер «Свой SMTP-сервер» и укажите: адрес SMTP-сервера (например, mail.company.ru), порт (465 для SSL/TLS или 587 / 2525 для STARTTLS), ваш рабочий email и пароль.',
    tip: 'После сохранения обязательно нажмите «Проверить и отправить тест себе», чтобы убедиться, что сервер принимает подключения.',
    imageSrc: './guides/custom/step-1-smtp.svg',
    imageAlt: 'Параметры подключения своего корпоративного SMTP-сервера',
    imageCaption: 'SMTP-хост + порт 465/587 + рабочий email и пароль → тест отправки',
  },
];

export const MAIL_GUIDE_PROVIDERS: {
  id: MailGuideProvider;
  tabLabel: string;
  modalTitle: string;
  bannerTitle: string;
  steps: GuideStep[];
}[] = [
  {
    id: 'yandex_mail',
    tabLabel: 'Яндекс / 360',
    modalTitle: 'Пошаговая инструкция: подключение Яндекс.Почты',
    bannerTitle: 'Отправка идёт строго с вашего рабочего ящика на Яндексе — письма не теряются и видны коллегам.',
    steps: YANDEX_MAIL_STEPS,
  },
  {
    id: 'mailru',
    tabLabel: 'Mail.ru / VK',
    modalTitle: 'Пошаговая инструкция: подключение Mail.ru / VK WorkMail',
    bannerTitle: 'Для Mail.ru и корпоративного VK WorkMail нужен одноразовый пароль внешнего приложения (обычный пароль не подойдёт).',
    steps: MAILRU_STEPS,
  },
  {
    id: 'gmail',
    tabLabel: 'Gmail',
    modalTitle: 'Пошаговая инструкция: подключение Gmail / Google Workspace',
    bannerTitle: 'Для Gmail требуется включённая двухэтапная аутентификация (2FA) и 16-значный пароль приложения.',
    steps: GMAIL_STEPS,
  },
  {
    id: 'rambler',
    tabLabel: 'Rambler',
    modalTitle: 'Пошаговая инструкция: подключение Рамблер/почты',
    bannerTitle: 'Включите доступ для почтовых программ в настройках Rambler и используйте пароль от почты (или пароль 2FA).',
    steps: RAMBLER_STEPS,
  },
  {
    id: 'custom',
    tabLabel: 'Свой SMTP',
    modalTitle: 'Пошаговая инструкция: свой корпоративный SMTP',
    bannerTitle: 'Подключите любой корпоративный почтовый сервер по портам 465 (SSL/TLS) или 587/2525 (STARTTLS).',
    steps: CUSTOM_SMTP_STEPS,
  },
];

export function SetupGuideModal({ isOpen, mode, onClose }: SetupGuideModalProps) {
  const isAlice = mode === 'alice';
  const [activeMailProvider, setActiveMailProvider] = useState<MailGuideProvider>(
    mode === 'alice' ? 'yandex_mail' : mode
  );

  useEffect(() => {
    if (mode !== 'alice') {
      setActiveMailProvider(mode);
    }
  }, [mode]);

  const mailMeta =
    MAIL_GUIDE_PROVIDERS.find((p) => p.id === activeMailProvider) ?? MAIL_GUIDE_PROVIDERS[0];
  const steps = isAlice ? ALICE_STEPS : mailMeta.steps;

  const [doneByProvider, setDoneByProvider] = useState<Record<MailGuideProvider, number[]>>(() => ({
    yandex_mail: readSavedDoneSteps('yandex_mail'),
    mailru: readSavedDoneSteps('mailru'),
    gmail: readSavedDoneSteps('gmail'),
    rambler: readSavedDoneSteps('rambler'),
    custom: readSavedDoneSteps('custom'),
  }));
  const doneSteps = doneByProvider[activeMailProvider] ?? [];
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setLightboxIndex(null);
    }
  }, [isOpen]);

  useEffect(() => {
    setLightboxIndex(null);
  }, [activeMailProvider]);

  useEffect(() => {
    if (lightboxIndex === null) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        setLightboxIndex(null);
      } else if (e.key === 'ArrowRight') {
        setLightboxIndex((prev) => {
          if (prev === null) return null;
          return prev + 1 < steps.length ? prev + 1 : prev;
        });
      } else if (e.key === 'ArrowLeft') {
        setLightboxIndex((prev) => {
          if (prev === null) return null;
          return prev > 0 ? prev - 1 : prev;
        });
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [lightboxIndex, steps.length]);

  useEffect(() => {
    if (!isOpen || lightboxIndex !== null) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, lightboxIndex, onClose]);

  if (!isOpen) return null;

  const doneCount = isAlice ? 0 : doneSteps.filter((idx) => idx >= 0 && idx < steps.length).length;
  const progressPercent = steps.length > 0 ? Math.round((doneCount / steps.length) * 100) : 0;

  const toggleStepDone = (index: number) => {
    setDoneByProvider((prev) => {
      const current = prev[activeMailProvider] ?? [];
      const next = current.includes(index)
        ? current.filter((item) => item !== index)
        : [...current, index].sort((a, b) => a - b);
      saveDoneSteps(activeMailProvider, next);
      return { ...prev, [activeMailProvider]: next };
    });
  };

  const resetDoneSteps = () => {
    setDoneByProvider((prev) => ({ ...prev, [activeMailProvider]: [] }));
    saveDoneSteps(activeMailProvider, []);
  };

  const activeLightboxStep = lightboxIndex !== null ? steps[lightboxIndex] : undefined;

  const modalNode = (
    <>
      <div
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
        className="ios-modal-top ios-backdrop-anim fixed inset-0 z-[75] flex items-end justify-center bg-black/50 sm:items-center sm:p-4 backdrop-blur-md"
      >
        <div
          className={`ios-sheet ios-sheet-anim flex max-h-full sm:max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl ${
            isAlice ? 'max-w-2xl' : 'max-w-3xl'
          }`}
        >
          <div className="flex shrink-0 items-center justify-between gap-2.5 border-b border-slate-900/[0.1] px-4 py-3.5 sm:px-5 dark:border-white/[0.09]">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              {isAlice ? (
                <Sparkles className="h-4 w-4 shrink-0 text-[#0062CC] dark:text-[#64D2FF]" />
              ) : (
                <Mail className="h-4 w-4 shrink-0 text-[#0062CC] dark:text-[#64D2FF]" />
              )}
              <h2 className="min-w-0 text-[13px] font-semibold leading-snug text-[#0F172A] sm:text-sm dark:text-[#F5F5F7]">
                {isAlice
                  ? 'Пошаговая инструкция: как подключить Алису AI'
                  : mailMeta.modalTitle}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть инструкцию"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-900/[0.12] bg-white text-[#0F172A] hover:bg-slate-100 dark:hover:bg-white/[0.14] dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-[#F5F5F7]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 text-[13px] sm:p-5">
            {!isAlice && (
              <div className="flex flex-wrap gap-1.5">
                {MAIL_GUIDE_PROVIDERS.map((p) => {
                  const isActive = p.id === activeMailProvider;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setActiveMailProvider(p.id)}
                      className={`ios-pill-btn inline-flex h-8 items-center rounded-full border px-3 text-xs font-medium transition ${
                        isActive
                          ? 'border-[#0062CC]/40 bg-[#0062CC]/15 text-[#0062CC] dark:border-[#0A84FF]/50 dark:bg-[#0A84FF]/25 dark:text-[#64D2FF]'
                          : 'border-slate-900/[0.12] bg-slate-900/[0.03] text-[#475569] hover:bg-slate-900/[0.07] dark:border-white/[0.1] dark:bg-white/[0.05] dark:text-[#CBD5E1] dark:hover:bg-white/[0.1]'
                      }`}
                    >
                      {p.tabLabel}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="rounded-2xl border border-[#0062CC]/20 bg-[#0062CC]/[0.06] px-4 py-3 text-[#0F172A] dark:border-[#0A84FF]/30 dark:bg-[#0A84FF]/[0.12] dark:text-[#F5F5F7]">
              <div className="flex items-start gap-2 font-semibold">
                <BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-[#0062CC] dark:text-[#64D2FF]" />
                <span>
                  {isAlice
                    ? 'Подключение занимает 3–5 минут и делается один раз для вашего аккаунта.'
                    : mailMeta.bannerTitle}
                </span>
              </div>
              <p className="mt-1 text-[13px] leading-relaxed text-[#475569] dark:text-[#D1D1D6]">
                {isAlice
                  ? 'Ключи сохраняются в защищённой облачной строке вашего профиля (никто из коллег не имеет к ним доступа и не тратит ваш баланс).'
                  : 'Нажимайте на мини-карточки, чтобы приблизить их на весь экран. Нажимайте на номер шага, чтобы отмечать выполненные этапы.'}
              </p>
            </div>

            {!isAlice && (
              <div className="ios-card rounded-2xl px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#0F172A] dark:text-[#F5F5F7]">
                    Выполнено {doneCount} из {steps.length}
                  </span>
                  <div className="flex items-center gap-2">
                    {doneCount === steps.length && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#34C759]/15 px-2.5 py-0.5 text-xs font-semibold text-[#1B7A34] dark:bg-[#30D158]/20 dark:text-[#30D158]">
                        <CheckCircle2 className="h-3 w-3" />
                        Все шаги пройдены
                      </span>
                    )}
                    {doneCount > 0 && (
                      <button
                        type="button"
                        onClick={resetDoneSteps}
                        className="inline-flex items-center gap-1 rounded-full border border-slate-900/[0.12] px-2.5 py-0.5 text-xs font-medium text-[#475569] hover:bg-slate-100 dark:border-white/[0.14] dark:text-[#D1D1D6] dark:hover:bg-white/[0.1]"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Сбросить
                      </button>
                    )}
                  </div>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-900/[0.08] dark:bg-white/[0.12]">
                  <div
                    className="h-full rounded-full bg-[#34C759] transition-all duration-300 dark:bg-[#30D158]"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
              </div>
            )}

            <div className="space-y-3">
              {steps.map((step, index) => {
                const isDone = !isAlice && doneSteps.includes(index);
                return (
                  <div key={step.title} className="ios-card rounded-2xl p-3.5 sm:p-4 space-y-2.5">
                    <div className="flex min-w-0 items-start gap-2.5">
                      {!isAlice ? (
                        <button
                          type="button"
                          onClick={() => toggleStepDone(index)}
                          aria-pressed={isDone}
                          aria-label={`Отметить шаг ${index + 1} как выполненный`}
                          title={isDone ? 'Снять отметку' : 'Отметить выполненным'}
                          className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold transition ${
                            isDone
                              ? 'bg-[#34C759] text-white dark:bg-[#30D158]'
                              : 'bg-[#0062CC] text-white hover:bg-[#0052AC] dark:bg-[#0A84FF] dark:hover:bg-[#389BFF]'
                          }`}
                        >
                          {isDone ? <Check className="h-3.5 w-3.5" /> : index + 1}
                        </button>
                      ) : (
                        <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0062CC] text-xs font-bold text-white dark:bg-[#0A84FF]">
                          {index + 1}
                        </span>
                      )}
                      <h3 className="min-w-0 flex-1 text-sm font-semibold leading-snug text-[#0F172A] dark:text-[#F5F5F7]">
                        {step.title}
                      </h3>
                    </div>

                    <p className="text-[13px] leading-relaxed text-[#334155] sm:pl-8 dark:text-[#E5E5EA]">
                      {step.body}
                    </p>

                    {step.imageSrc && (
                      <div className="sm:pl-8">
                        <button
                          type="button"
                          onClick={() => setLightboxIndex(index)}
                          aria-label={`Увеличить карточку: шаг ${index + 1}`}
                          className="group block w-full max-w-xl overflow-hidden rounded-2xl border border-slate-900/[0.12] bg-slate-900/[0.03] text-left transition hover:border-[#0062CC]/45 hover:shadow-md dark:border-white/[0.14] dark:bg-white/[0.04] dark:hover:border-[#64D2FF]/50"
                        >
                          <div className="relative overflow-hidden">
                            <img
                              src={step.imageSrc}
                              alt={step.imageAlt ?? step.title}
                              loading="lazy"
                              decoding="async"
                              className="aspect-[12/7] w-full object-cover transition duration-200 group-hover:scale-[1.01]"
                            />
                            <span className="absolute right-2.5 bottom-2.5 inline-flex items-center gap-1 rounded-full bg-black/70 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur-sm">
                              <ZoomIn className="h-3.5 w-3.5" />
                              Увеличить
                            </span>
                          </div>
                          {step.imageCaption && (
                            <div className="border-t border-slate-900/[0.08] px-3 py-2 text-xs font-medium text-[#475569] dark:border-white/[0.1] dark:text-[#D1D1D6]">
                              {step.imageCaption}
                            </div>
                          )}
                        </button>
                      </div>
                    )}

                    {step.linkUrl && step.linkLabel && (
                      <div className="pt-0.5 sm:pl-8">
                        <a
                          href={step.linkUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="ios-pill-btn inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-full border border-[#0062CC]/25 bg-[#0062CC]/10 px-3 py-1.5 text-xs font-semibold text-[#0062CC] transition hover:bg-[#0062CC]/15 dark:border-[#64D2FF]/25 dark:bg-[#0A84FF]/18 dark:text-[#64D2FF]"
                        >
                          <span className="truncate">{step.linkLabel}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                      </div>
                    )}

                    {step.tip && (
                      <div className="flex items-start gap-2 rounded-xl border border-[#FF9500]/30 bg-[#FF9500]/10 px-3 py-2 text-[13px] leading-relaxed text-[#8C5200] sm:ml-8 dark:border-[#FF9F0A]/30 dark:bg-[#FF9F0A]/15 dark:text-[#FFD60A]">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>{step.tip}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="rounded-2xl border border-[#34C759]/25 bg-[#34C759]/[0.08] px-4 py-3 dark:border-[#30D158]/30 dark:bg-[#30D158]/[0.1]">
              <div className="flex items-start gap-2 font-semibold text-[#1B7A34] dark:text-[#30D158]">
                {isAlice ? (
                  <KeyRound className="mt-0.5 h-4 w-4 shrink-0" />
                ) : (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                )}
                <span>Частые ошибки, если что-то не сработало с первого раза:</span>
              </div>
              <ul className="mt-1.5 list-disc space-y-1 pl-5 text-[13px] leading-relaxed text-[#334155] dark:text-[#E5E5EA]">
                {isAlice ? (
                  <>
                    <li>
                      <strong>Ошибка 401:</strong> вставлен «Идентификатор ключа (aje...)» вместо «Секретного ключа (AQVN...)» или лишний пробел в начале/конце.
                    </li>
                    <li>
                      <strong>Ошибка 403:</strong> у сервисного аккаунта не выбрана роль{' '}
                      <code className="font-mono">ai.languageModels.user</code> либо ещё не привязан платёжный аккаунт в Yandex Cloud.
                    </li>
                  </>
                ) : (
                  <>
                    <li>
                      <strong>Не пускает с паролем:</strong> введён обычный пароль от Яндекса вместо одноразового 16-значного пароля приложения для Почты, или не отмечена галочка IMAP (в новом Яндекс 360 она сохраняется сразу после клика).
                    </li>
                    <li>
                      <strong>Пароль скопировался с пробелами:</strong> ничего страшного — при нажатии «Сохранить» или «Проверить подключение» сайт автоматически удалит лишние пробелы.
                    </li>
                    <li>
                      <strong>Как отправить без настройки автоотправки:</strong> в любой заявке доступна кнопка «Открыть в Яндекс.Почте» — откроется готовый черновик.
                    </li>
                  </>
                )}
              </ul>
            </div>
          </div>

          <div className="safe-bottom flex shrink-0 justify-end border-t border-slate-900/[0.1] px-4 pt-3.5 sm:px-5 dark:border-white/[0.09]">
            <button
              type="button"
              onClick={onClose}
              className="ios-btn-blue inline-flex h-9 w-full items-center justify-center rounded-full px-5 text-xs font-medium sm:w-auto"
            >
              Понятно, вернуться в настройки
            </button>
          </div>
        </div>
      </div>

      {lightboxIndex !== null && activeLightboxStep?.imageSrc && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Просмотр карточки: шаг ${lightboxIndex + 1}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setLightboxIndex(null);
          }}
          className="ios-modal-top safe-bottom fixed inset-0 z-[85] flex flex-col items-center justify-between bg-black/85 p-3 sm:p-6 backdrop-blur-md"
        >
          <div className="flex w-full max-w-5xl items-center justify-between gap-3">
            <div className="min-w-0 text-white">
              <div className="text-xs font-semibold text-[#64D2FF]">
                Шаг {lightboxIndex + 1} из {steps.length}
              </div>
              <div className="truncate text-sm font-semibold sm:text-base">
                {activeLightboxStep.title}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setLightboxIndex(null)}
              aria-label="Закрыть просмотр"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/25 bg-white/10 text-white hover:bg-white/20"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setLightboxIndex(null);
            }}
            className="flex min-h-0 w-full max-w-5xl flex-1 items-center justify-center py-2"
          >
            <img
              src={activeLightboxStep.imageSrc}
              alt={activeLightboxStep.imageAlt ?? activeLightboxStep.title}
              className="max-h-[72dvh] w-auto max-w-full rounded-2xl border border-white/15 object-contain shadow-2xl"
            />
          </div>

          <div className="flex w-full max-w-5xl flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={lightboxIndex <= 0}
              onClick={() => setLightboxIndex((prev) => (prev !== null && prev > 0 ? prev - 1 : prev))}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-4 text-xs font-semibold text-white transition hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" />
              <span>Предыдущий</span>
            </button>

            {activeLightboxStep.imageCaption && (
              <span className="hidden text-center text-xs text-white/80 md:inline">
                {activeLightboxStep.imageCaption}
              </span>
            )}

            <button
              type="button"
              disabled={lightboxIndex >= steps.length - 1}
              onClick={() =>
                setLightboxIndex((prev) =>
                  prev !== null && prev + 1 < steps.length ? prev + 1 : prev
                )
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-4 text-xs font-semibold text-white transition hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <span>Следующий</span>
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}
