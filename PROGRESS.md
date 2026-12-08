# Прогресс проекта (`PROGRESS.md`)

## Актуальное состояние
- **Ветка:** `main`, последний коммит кода: `b759a58` (`ui: enlarge header controls and unify tab icons`).
- **Тесты и сборка:** `npm run typecheck` (`0` ошибок), `npm test` (25 файлов / 142 теста пройдено), `npm run build` (`dist/` и `dist/sw.js` собраны).
- **Применённые SQL-миграции в Supabase:** `v2`–`v9` (включая `migration_v7_org_invites_hardening.sql`, `migration_v8_universal_smtp.sql`, `migration_v9_site_budgets.sql`). Файл `supabase/finalize_multitenant_pk.sql` не запускался (ждёт явного решения).
- **Облачная функция Yandex Cloud (`send-yandex-mail`):** обновлена до версии `d4eg9kr86dvc3f33lmle` (универсальный SMTP + SSRF-защита + тестовая отправка).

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

## Следующий шаг
- Готово к следующим доработкам по запросу пользователя (начинать новый чат можно с чтения `GEMINI.md`, `DESIGN.md` и `PROGRESS.md`).
