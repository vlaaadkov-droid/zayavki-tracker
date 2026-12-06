import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Mail,
  Sparkles,
  X,
} from 'lucide-react';

export type SetupGuideMode = 'alice' | 'yandex_mail';

interface SetupGuideModalProps {
  isOpen: boolean;
  mode: SetupGuideMode;
  onClose: () => void;
}

interface GuideStep {
  title: string;
  body: string;
  tip?: string;
  linkLabel?: string;
  linkUrl?: string;
}

const ALICE_STEPS: GuideStep[] = [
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

const YANDEX_MAIL_STEPS: GuideStep[] = [
  {
    title: 'Включите почтовые программы в самой Яндекс.Почте',
    body: 'Откройте Яндекс.Почту на компьютере → нажмите значок шестерёнки (Настройки) → «Все настройки» → раздел «Почтовые программы». Поставьте галочку «С сервера imap.yandex.ru по протоколу IMAP» и нажмите «Сохранить изменения».',
    tip: 'Даже для отправки писем по SMTP Яндекс требует включить этот переключатель один раз.',
    linkLabel: 'Настройки Яндекс.Почты',
    linkUrl: 'https://mail.yandex.ru/#setup/client',
  },
  {
    title: 'Создайте 16-значный Пароль приложения (не основной пароль!)',
    body: 'Перейдите в Яндекс ID → раздел «Безопасность» → «Пароли приложений». Выберите тип «Почта», введите название «Заявки_Статус» и нажмите «Создать». Скопируйте выданный одноразовый код из 16 букв/цифр.',
    tip: 'Основной пароль от Яндекса не сработает — нужен именно пароль приложения для Почты.',
    linkLabel: 'Создать пароль приложения',
    linkUrl: 'https://id.yandex.ru/security/app-passwords',
  },
  {
    title: 'URL функции Yandex Cloud уже подключён автоматически',
    body: 'Сервер отправки (бесплатная функция send-yandex-mail в Yandex Cloud на 1 млн вызовов/мес) уже развёрнут и подставляется автоматически для всей компании — вручную искать или менять ссылку не требуется.',
    tip: 'Даже без пароля приложения вы можете отправлять письма через кнопку «Открыть в Яндекс.Почте» — откроется черновик с заполненными Кому, Копией и текстом.',
  },
  {
    title: 'Сохраните и проверьте подключение',
    body: 'Введите свой полный адрес (например name@yandex.ru) и 16-значный пароль приложения, затем нажмите «Сохранить» → «Проверить подключение».',
  },
];

export function SetupGuideModal({ isOpen, mode, onClose }: SetupGuideModalProps) {
  if (!isOpen) return null;

  const isAlice = mode === 'alice';
  const steps = isAlice ? ALICE_STEPS : YANDEX_MAIL_STEPS;

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="ios-modal-top fixed inset-0 z-[60] flex items-end justify-center bg-black/50 sm:items-center sm:p-4 backdrop-blur-md"
    >
      <div className="ios-sheet flex max-h-full sm:max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl">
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
                : 'Пошаговая инструкция: подключение Яндекс.Почты'}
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
          <div className="rounded-2xl border border-[#0062CC]/20 bg-[#0062CC]/[0.06] px-4 py-3 text-[#0F172A] dark:border-[#0A84FF]/30 dark:bg-[#0A84FF]/[0.12] dark:text-[#F5F5F7]">
            <div className="flex items-start gap-2 font-semibold">
              <BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-[#0062CC] dark:text-[#64D2FF]" />
              <span>
                {isAlice
                  ? 'Подключение занимает 3–5 минут и делается один раз для вашего аккаунта.'
                  : 'Отправка идёт строго с вашего ящика @yandex.ru — письма не попадают в спам и видны коллегам.'}
              </span>
            </div>
            <p className="mt-1 text-[13px] leading-relaxed text-[#475569] dark:text-[#D1D1D6]">
              {isAlice
                ? 'Ключи сохраняются в защищённой облачной строке вашего профиля (никто из коллег не имеет к ним доступа и не тратит ваш баланс).'
                : 'Пароль приложения можно в любой момент отозвать в личном кабинете Яндекса. Для каждого сотрудника настройки почты свои.'}
            </p>
          </div>

          <div className="space-y-2.5">
            {steps.map((step, index) => (
              <div
                key={step.title}
                className="ios-card rounded-2xl p-3.5 space-y-2"
              >
                <div className="flex min-w-0 items-start gap-2.5">
                  <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0062CC] text-xs font-bold text-white dark:bg-[#0A84FF]">
                    {index + 1}
                  </span>
                  <h3 className="min-w-0 flex-1 text-sm font-semibold leading-snug text-[#0F172A] dark:text-[#F5F5F7]">
                    {step.title}
                  </h3>
                </div>

                <p className="text-[13px] leading-relaxed text-[#334155] sm:pl-8 dark:text-[#E5E5EA]">
                  {step.body}
                </p>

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
            ))}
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
                    <strong>Ошибка 403:</strong> у сервисного аккаунта не выбрана роль <code className="font-mono">ai.languageModels.user</code> либо ещё не привязан платёжный аккаунт в Yandex Cloud.
                  </li>
                </>
              ) : (
                <>
                  <li>
                    <strong>Не пускает с паролем:</strong> используется основной пароль от Яндекса вместо пароля приложения или не поставлена галочка IMAP в настройках Яндекс.Почты.
                  </li>
                  <li>
                    <strong>Нет ссылки на Cloud Function:</strong> используйте кнопку «Открыть в Яндекс.Почте» — черновик откроется сразу без серверной функции.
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
  );
}
