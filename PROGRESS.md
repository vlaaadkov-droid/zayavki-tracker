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
   - Страница [HomeDashboardView.tsx](file:///f:/VibeCOD/Заявки_Статус/src/components/HomeDashboardView.tsx): приветствие и переключатель фокуса ролей (для `admin`), 4 KPI-карточки, SVG-кольца лимитов площадок, Drag-and-Drop импорт Excel / очередь согласования, «Требует решения прямо сейчас», обсуждения, SVG-графики («План vs Факт» / цехи и «Пульс этапов снабжения»), пустое состояние запуска.
   - Интеграция стартовой вкладки `'home'` в [procurement.ts](file:///f:/VibeCOD/Заявки_Статус/src/types/procurement.ts), [Header.tsx](file:///f:/VibeCOD/Заявки_Статус/src/components/Header.tsx) и [App.tsx](file:///f:/VibeCOD/Заявки_Статус/src/App.tsx).
   - Проверки: `typecheck` (`0`), `vitest` (`26/148`), `vite build`, браузерная проверка на `1440×900` и `430×932` в светлой и тёмной темах (`0` ошибок).

## Следующий шаг
- Готово к следующим доработкам по запросу пользователя (начинать новый чат можно с чтения `GEMINI.md`, `DESIGN.md` и `PROGRESS.md`).
