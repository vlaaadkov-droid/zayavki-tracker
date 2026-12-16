# Прогресс проекта (`PROGRESS.md`)

## Актуальное состояние
- **Ветка:** `main`, актуальная версия (после `0a6e875`).
- **Тесты и сборка:** `npm run typecheck` (`0` ошибок), `npm test` (26 файлов / 149 тестов пройдено), `npm run build` (`dist/` и `dist/sw.js` собраны).
- **Применённые SQL-миграции в Supabase:** `v2`–`v10` (включая `migration_v7_org_invites_hardening.sql`, `migration_v8_universal_smtp.sql`, `migration_v9_site_budgets.sql`, `migration_v10_push_service_role_grants.sql`). Файл `supabase/finalize_multitenant_pk.sql` не запускался (ждёт явного решения).
- **Облачная функция Yandex Cloud (`send-yandex-mail`):** обновлена до версии `d4erckqevuotgc5ugeml` (универсальный SMTP + SSRF-защита + тестовая отправка + проверка `info.accepted` + сохранение копии в папку «Отправленные» через IMAP `APPEND`).

## Последние завершённые этапы
1. **Ключи доступа и перехват приглашений (Пункт 1, коммит `5c56d21`, SQL v7):**
   - Коды доступа с префиксом компании (напр. `AL-7K9M2P`), 7 дней, нормализованный поиск (обратная совместимость с `ZVK-`/`PTF-`), отзыв ключей (`revoke_org_invite`), закрытие `preview_org_invite` от `anon`.
   - Перехват `?invite=...` → `localStorage` (`procurement_pending_invite`) → очистка URL → `InviteConfirmModal` после входа.
   - Умная форма вступления и 3 кнопки копирования (ссылка, код, текст целиком для iPhone PWA) в [CompanyView.tsx](file:///f:/VibeCOD/Заявки_Статус/src/components/CompanyView.tsx).
2. **Универсальный SMTP с SSRF-защитой (Пункт 2, коммит `f1a2540`, SQL v8, деплой Yandex Cloud):**
   - Поддержка Яндекс/Яндекс 360, Mail.ru/VK WorkMail, Gmail, Rambler и произвольного SMTP, автоопределение по домену, `BCC` себе и кнопка «Проверить и отправить тест себе».
   - Строгая SSRF-защита (белый список портов `465/587/2525`, DNS lookup + блокировка локальных/приватных/metadata IP).
3. **Бюджетный контролёр по площадкам (Пункт 3, коммит `ca54f9d`, SQL v9) + обновление шапки (`b759a58`):**
   - Таблица `site_budgets` + `budget_month` в `requests`, RLS с настройкой ролей просмотра (`budgetViewerRoles` в настройках компании).
   - Вкладка **«Бюджеты»** ([SiteBudgetsView.tsx](file:///f:/VibeCOD/Заявки_Статус/src/components/SiteBudgetsView.tsx)) с периодами `1/2/3/6/12` мес., копированием с прошлого месяца, двухцветной шкалой Факт/Резерв, напоминанием о незаданных лимитах и виджетом в карточке согласования ([RequestDetailDrawer.tsx](file:///f:/VibeCOD/Заявки_Статус/src/components/RequestDetailDrawer.tsx)).
   - Укрупнённая шапка ([Header.tsx](file:///f:/VibeCOD/Заявки_Статус/src/components/Header.tsx)) с едиными иконками на всех 5 вкладках.

4. **Основной поставщик, редактирование справочника, дедупликация в письмах и чипсы в счетах:**
   - В [supplierService.ts](file:///f:/VibeCOD/Заявки_Статус/src/services/supplierService.ts) добавлен `updateOrgSupplier`; в [CompanyView.tsx](file:///f:/VibeCOD/Заявки_Статус/src/components/CompanyView.tsx) — отметка «★ Основной» (`primarySupplierId` в `organization.settings`, без SQL-миграций), сортировка и инлайн-редактирование.
   - В [EmailTemplatesModal.tsx](file:///f:/VibeCOD/Заявки_Статус/src/components/EmailTemplatesModal.tsx) — приоритет `buyer` → `primarySupplierId` → `orgSupplyEmail`, дедупликация чипсов с `orgMembers` и автопереключение на запрос КП при выборе неосновного поставщика.
   - В [RequestDetailDrawer.tsx](file:///f:/VibeCOD/Заявки_Статус/src/components/RequestDetailDrawer.tsx) и [App.tsx](file:///f:/VibeCOD/Заявки_Статус/src/App.tsx) — быстрые кликабельные чипсы поставщиков при добавлении/редактировании счёта; в [stage2EmailAndSuppliers.test.ts](file:///f:/VibeCOD/Заявки_Статус/src/__tests__/stage2EmailAndSuppliers.test.ts) добавлен тест `updateOrgSupplier`.
   - Проверки: `typecheck` (`0`), `vitest` (`25/143`), `vite build`, браузерная проверка на `1440×900` и `430×932` в светлой и тёмной темах (`0` ошибок).

5. **Улучшения UX и починка Web Push на iPhone (`b4f3242`, `9a67997`, `4353264`, SQL v10):**
   - Естественная русская и числовая сортировка площадок и цехов в [CompanyView.tsx](file:///f:/VibeCOD/Заявки_Статус/src/components/CompanyView.tsx) и [QuickDraftModal.tsx](file:///f:/VibeCOD/Заявки_Статус/src/components/QuickDraftModal.tsx), уточнена подпись «ФИО и должность».
   - Поля позиций по шаблону (характеристики, артикул, ссылка, цена и сумма) в [QuickDraftModal.tsx](file:///f:/VibeCOD/Заявки_Статус/src/components/QuickDraftModal.tsx).
   - Прямой импорт старых Excel-заявок в каталог без создания заявок ([CatalogView.tsx](file:///f:/VibeCOD/Заявки_Статус/src/components/CatalogView.tsx), [App.tsx](file:///f:/VibeCOD/Заявки_Статус/src/App.tsx)).
   - Починен Web Push на iPhone: обновлена Edge Function [send-push-notification/index.ts](file:///f:/VibeCOD/Заявки_Статус/supabase/functions/send-push-notification/index.ts) (v4, поддержка `sb_secret_` и диагностика HTTP-ответов), применена миграция [migration_v10_push_service_role_grants.sql](file:///f:/VibeCOD/Заявки_Статус/supabase/migration_v10_push_service_role_grants.sql).

6. **Стартовая вкладка «Главная» (Ролевой командный центр — Вариант 5):**
   - Аналитический модуль [homeDashboardStats.ts](file:///f:/VibeCOD/Заявки_Статус/src/utils/homeDashboardStats.ts) и 4 теста в [homeDashboardStats.test.ts](file:///f:/VibeCOD/Заявки_Статус/src/__tests__/homeDashboardStats.test.ts) (Факт/Резерв/Перерасход по площадкам, приоритет `invoiceAmount`, периоды `current_month`/`quarter`/`all_time`, ролевые очереди, План vs Факт и цехи).

7. **Работа над ошибками (Portal/z-index, роль «Поставщик», запоминание роли, BCC-подпись, фильтр поставщиков, редизайн окна писем):**
   - [EmailTemplatesModal.tsx](file:///f:/VibeCOD/Заявки_Статус/src/components/EmailTemplatesModal.tsx): рендер через `createPortal(..., document.body)` с `z-[70]` (поверх `RequestDetailDrawer` с `z-[60]`), широкий двухколоночный редизайн 42/58 (`max-w-[1040px]`, слева: «Кому (Поставщик)», «Копия», вкладки сценариев + `CustomSelect` шаблонов, вложения, «Дублировать письмо мне на почту»; справа: карточка письма с `От`/`Кому`/темой, редактор текста с «Алиса AI» и подписью; снизу: «Скачать Excel», «Скопировать текст», «Яндекс.Почта», «Отмена» и «Отправить письмо» с иконкой самолётика).
   - Глобальное переименование отображаемых строк «Снабженец» → «Поставщик» без изменения системного кода `'buyer'` в БД/RLS.
   - [App.tsx](file:///f:/VibeCOD/Заявки_Статус/src/App.tsx) и [SettingsModal.tsx](file:///f:/VibeCOD/Заявки_Статус/src/components/SettingsModal.tsx): сохранение `adminSessionMode` в `localStorage` (`userId` + `orgId`) без повторного запроса после обновления; переключатель режима оставлен в Настройках (без дублирования в шапке).
   - [RequestDetailDrawer.tsx](file:///f:/VibeCOD/Заявки_Статус/src/components/RequestDetailDrawer.tsx) и [ExcelImportConfirmModal.tsx](file:///f:/VibeCOD/Заявки_Статус/src/components/ExcelImportConfirmModal.tsx): строгий фильтр `m.role === 'buyer' && m.userId !== currentUserId` с подсказкой «В компании пока не добавлены поставщики».
   - [SettingsModal.tsx](file:///f:/VibeCOD/Заявки_Статус/src/components/SettingsModal.tsx): человекочитаемая подпись «Дублировать письмо мне на почту».
8. **Полноширинная шапка, профиль с аватаркой и мини-анкетой, Realtime «В сети» и 2-колоночный редизайн «Компании» (SQL v11):**
   - [Header.tsx](file:///f:/VibeCOD/Заявки_Статус/src/components/Header.tsx): шапка растянута на всю ширину экрана (`w-full`, контент остался `max-w-[1440px]`), добавлен блок профиля справа с круглой аватаркой/инициалами и выпадающим меню («Редактировать профиль», «Настройки», «Выйти»).
   - [ProfileModal.tsx](file:///f:/VibeCOD/Заявки_Статус/src/components/ProfileModal.tsx) и [avatar.ts](file:///f:/VibeCOD/Заявки_Статус/src/utils/avatar.ts): загрузка и сжатие аватарки до `256×256`, мини-анкета (ФИО, должность, телефон, Telegram, дата рождения, график работы, «О себе», личная подпись).
   - [useOrgPresence.ts](file:///f:/VibeCOD/Заявки_Статус/src/hooks/useOrgPresence.ts): реальный онлайн-статус «В сети» через Supabase Realtime Presence.
   - [CompanyView.tsx](file:///f:/VibeCOD/Заявки_Статус/src/components/CompanyView.tsx): 2-колоночный макет — слева дерево «Структура компании» (площадки и вложенные цехи с быстрым добавлением), справа «Участники и приглашения» (активные коды, аватарки, бейдж «В сети», просмотр мини-анкеты коллеги, кнопка «Показать всех участников»), вверху сворачиваемая кнопка «Создать / Вступить».
   - [migration_v11_member_profiles.sql](file:///f:/VibeCOD/Заявки_Статус/supabase/migration_v11_member_profiles.sql): аддитивные колонки профиля в `organization_members` и RPC `get_org_member_profiles` / `update_my_org_profile_extended`.
   - Проверки: `typecheck` (`0`), `vitest` (`26/149`), `vite build` (`dist/` и `dist/sw.js`).
   - Страница [HomeDashboardView.tsx](file:///f:/VibeCOD/Заявки_Статус/src/components/HomeDashboardView.tsx): приветствие и переключатель фокуса ролей (для `admin`), 4 KPI-карточки, SVG-кольца лимитов площадок, Drag-and-Drop импорт Excel / очередь согласования, «Требует решения прямо сейчас», обсуждения, SVG-графики («План vs Факт» / цехи и «Пульс этапов снабжения»), пустое состояние запуска.
   - Интеграция стартовой вкладки `'home'` в [procurement.ts](file:///f:/VibeCOD/Заявки_Статус/src/types/procurement.ts), [Header.tsx](file:///f:/VibeCOD/Заявки_Статус/src/components/Header.tsx) и [App.tsx](file:///f:/VibeCOD/Заявки_Статус/src/App.tsx).
   - Проверки: `typecheck` (`0`), `vitest` (`26/148`), `vite build`, браузерная проверка на `1440×900` и `430×932` в светлой и тёмной темах (`0` ошибок).

7. **Презентация для руководителя и снабженца (PDF 16:9):**
   - Подготовлена 12-слайдовая презентация [Трекер_заявок_презентация.pdf](file:///f:/VibeCOD/Заявки_Статус/Трекер_заявок_презентация.pdf) в тёмной сапфировой теме iOS Liquid Glass (`#070b14`, `#10192b`, `#0A84FF`).
   - В папке `presentation/` созданы демонстрационный набор данных ([demoData.ts](file:///f:/VibeCOD/Заявки_Статус/presentation/demoData.ts)), стенд для съёмки живых экранов ([preview.html](file:///f:/VibeCOD/Заявки_Статус/presentation/preview.html), [preview.tsx](file:///f:/VibeCOD/Заявки_Статус/presentation/preview.tsx)), 5 скриншотов в тёмной теме (`presentation/screenshots/*.png`) и исходник слайдов ([deck.html](file:///f:/VibeCOD/Заявки_Статус/presentation/deck.html)) со встроенным QR-кодом.
   - Освещены: боль/решение, взаимодействие ролей (инженер, снабженец, руководитель), командный центр «Главная» с графиком «План vs Факт» и SVG-кольцами бюджетов, Каталог и прямой импорт старых Excel, встроенная почта с авто-вложением счетов и копией в «Отправленные», контроль перерасхода по площадкам, мобильное PWA с Push и план пилота за 15 минут.
   - Проверки: `typecheck` (`0`), `vitest` (`26/149`), `vite build` (`dist/sw.js`) — OK.

## Следующий шаг
- Готово к следующим доработкам по запросу пользователя (начинать новый чат можно с чтения `GEMINI.md`, `DESIGN.md` и `PROGRESS.md`).
