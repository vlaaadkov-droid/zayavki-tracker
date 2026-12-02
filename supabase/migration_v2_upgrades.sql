-- Миграция v2: пользовательские имена и SLA, ожидаемая дата доставки,
-- частичный приход по количеству, несколько счетов на заявку,
-- история цен каталога и усиление политики хранения PDF.

-- 1. Настройки рабочего пространства, SLA и Telegram-дайджеста
ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS supply_name TEXT NOT NULL DEFAULT 'Антон',
  ADD COLUMN IF NOT EXISTS supply_greeting TEXT NOT NULL DEFAULT 'Антон',
  ADD COLUMN IF NOT EXISTS director_name TEXT NOT NULL DEFAULT 'Руководитель',
  ADD COLUMN IF NOT EXISTS director_greeting TEXT NOT NULL DEFAULT 'Сергей Александрович',
  ADD COLUMN IF NOT EXISTS sla_waiting_invoice_warn INTEGER NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS sla_waiting_invoice_danger INTEGER NOT NULL DEFAULT 4,
  ADD COLUMN IF NOT EXISTS sla_waiting_approval_warn INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS sla_waiting_approval_danger INTEGER NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS sla_in_delivery_warn INTEGER NOT NULL DEFAULT 7,
  ADD COLUMN IF NOT EXISTS sla_in_delivery_danger INTEGER NOT NULL DEFAULT 14,
  ADD COLUMN IF NOT EXISTS telegram_chat_id TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS telegram_digest_enabled BOOLEAN NOT NULL DEFAULT false;

-- 2. Ожидаемая дата доставки у заявки
ALTER TABLE public.requests
  ADD COLUMN IF NOT EXISTS expected_delivery_date DATE;

-- 3. Частичный приход по количеству у позиций
ALTER TABLE public.request_items
  ADD COLUMN IF NOT EXISTS received_quantity NUMERIC(12, 3) NOT NULL DEFAULT 0;

UPDATE public.request_items
  SET received_quantity = quantity
  WHERE received = true AND received_quantity = 0;

-- 4. История предыдущей цены в каталоге
ALTER TABLE public.catalog_items
  ADD COLUMN IF NOT EXISTS previous_price NUMERIC(14, 2);

-- 5. Таблица нескольких счетов по заявке
CREATE TABLE IF NOT EXISTS public.request_invoices (
  id             TEXT PRIMARY KEY,
  user_id        UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  request_id     TEXT NOT NULL,
  number         TEXT NOT NULL DEFAULT '',
  supplier       TEXT NOT NULL DEFAULT '',
  amount         NUMERIC(14, 2),
  file_name      TEXT,
  storage_path   TEXT,
  payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'approved', 'paid')),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'requests_user_id_pkey'
      AND conrelid = 'public.requests'::regclass
  ) THEN
    IF NOT EXISTS (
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
  ELSE
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'request_invoices_request_id_fkey'
        AND conrelid = 'public.request_invoices'::regclass
    ) THEN
      ALTER TABLE public.request_invoices
        ADD CONSTRAINT request_invoices_request_id_fkey
        FOREIGN KEY (request_id)
        REFERENCES public.requests(id)
        ON DELETE CASCADE;
    END IF;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_request_invoices_user_req
  ON public.request_invoices(user_id, request_id);

ALTER TABLE public.request_invoices ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.request_invoices FROM anon;
GRANT ALL ON TABLE public.request_invoices TO authenticated;

DROP POLICY IF EXISTS "users_manage_own_request_invoices" ON public.request_invoices;
CREATE POLICY "users_manage_own_request_invoices" ON public.request_invoices
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Переносим существующие одиночные счета в таблицу request_invoices
INSERT INTO public.request_invoices (
  id,
  user_id,
  request_id,
  number,
  supplier,
  amount,
  file_name,
  storage_path,
  payment_status,
  created_at
)
SELECT
  'legacy-' || r.user_id::text || '-' || r.id,
  r.user_id,
  r.id,
  COALESCE(r.invoice_number, ''),
  '',
  r.invoice_amount,
  r.invoice_file_name,
  CASE
    WHEN r.invoice_file_name IS NOT NULL
      THEN r.user_id::text || '/' || r.id || '/invoice.pdf'
    ELSE NULL
  END,
  CASE
    WHEN r.status IN ('in_delivery', 'partial', 'completed') THEN 'approved'
    ELSE 'unpaid'
  END,
  r.created_at
FROM public.requests r
WHERE r.user_id IS NOT NULL
  AND (
    r.invoice_number IS NOT NULL
    OR r.invoice_amount IS NOT NULL
    OR r.invoice_file_name IS NOT NULL
  )
ON CONFLICT (id) DO NOTHING;

-- 6. Закрываем потенциальную утечку немигрированных PDF в корне бакета:
-- доступ к файлам разрешён строго внутри папки своего user_id
DROP POLICY IF EXISTS "users_manage_own_invoices" ON storage.objects;
CREATE POLICY "users_manage_own_invoices" ON storage.objects
  FOR ALL TO authenticated
  USING (
    bucket_id = 'invoices'
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'invoices'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

NOTIFY pgrst, 'reload schema';
