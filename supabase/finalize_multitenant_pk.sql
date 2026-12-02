-- Финальный шаг многопользовательского режима:
-- Выполняется ПОСЛЕ того как первый аккаунт привязал старые данные через claim_legacy_data()
-- (т.е. в requests, request_items и request_invoices больше нет строк с user_id IS NULL).
-- Позволяет каждому новому пользователю начинать нумерацию заявок с REQ-2026-001 без конфликтов.

ALTER TABLE public.requests
  ALTER COLUMN user_id SET NOT NULL;

ALTER TABLE public.request_items
  ALTER COLUMN user_id SET NOT NULL;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'request_items_request_id_fkey'
      AND conrelid = 'public.request_items'::regclass
  ) THEN
    ALTER TABLE public.request_items DROP CONSTRAINT request_items_request_id_fkey;
  END IF;

  IF to_regclass('public.request_invoices') IS NOT NULL AND EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'request_invoices_request_id_fkey'
      AND conrelid = 'public.request_invoices'::regclass
  ) THEN
    ALTER TABLE public.request_invoices DROP CONSTRAINT request_invoices_request_id_fkey;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'requests_pkey'
      AND conrelid = 'public.requests'::regclass
  ) THEN
    ALTER TABLE public.requests DROP CONSTRAINT requests_pkey;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'requests_user_id_pkey'
      AND conrelid = 'public.requests'::regclass
  ) THEN
    ALTER TABLE public.requests
      ADD CONSTRAINT requests_user_id_pkey PRIMARY KEY (user_id, id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'request_items_user_request_fkey'
      AND conrelid = 'public.request_items'::regclass
  ) THEN
    ALTER TABLE public.request_items
      ADD CONSTRAINT request_items_user_request_fkey
      FOREIGN KEY (user_id, request_id)
      REFERENCES public.requests(user_id, id)
      ON DELETE CASCADE;
  END IF;

  IF to_regclass('public.request_invoices') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'request_invoices_user_request_fkey'
      AND conrelid = 'public.request_invoices'::regclass
  ) THEN
    ALTER TABLE public.request_invoices
      ADD CONSTRAINT request_invoices_user_request_fkey
      FOREIGN KEY (user_id, request_id)
      REFERENCES public.requests(user_id, id)
      ON DELETE CASCADE;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
