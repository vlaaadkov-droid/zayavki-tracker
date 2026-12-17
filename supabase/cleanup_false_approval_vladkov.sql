-- Проверка и очистка ошибочной записи согласования от 06.12.2026 (@vladkov)
-- ВНИМАНИЕ: этот скрипт НЕ применяется автоматически.
-- Сначала выполните Шаг 1 в Supabase SQL Editor и убедитесь, что найдена именно ошибочная тестовая строка.

-- Шаг 1. Просмотр ошибочной записи
SELECT
  id,
  request_id,
  status,
  approver_id,
  approver_login,
  decision_comment,
  decided_at,
  created_at
FROM public.request_approvals
WHERE approver_login ILIKE '%vladkov%'
  AND decision_comment ILIKE '%Оплату согласую, запускаем в работу%';

-- Шаг 2. Удаление (раскомментируйте только после проверки Шага 1)
-- DELETE FROM public.request_approvals
-- WHERE approver_login ILIKE '%vladkov%'
--   AND decision_comment ILIKE '%Оплату согласую, запускаем в работу%';
