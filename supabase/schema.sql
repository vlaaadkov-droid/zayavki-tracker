-- Актуальная многопользовательская схема базы данных (Supabase Auth + RLS + приватные PDF)

-- Таблица заявок на закупку оборудования и материалов
CREATE TABLE IF NOT EXISTS public.requests (
  user_id                UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  id                     TEXT NOT NULL,                             -- Формат REQ-2026-001
  title                  TEXT NOT NULL,                             -- Название заявки / объект
  status                 TEXT NOT NULL DEFAULT 'draft' CHECK (
    status IN (
      'draft',
      'waiting_invoice',
      'waiting_approval',
      'in_delivery',
      'partial',
      'completed',
      'rejected'
    )
  ),
  status_updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),        -- Дата/время последнего изменения статуса (SLA)
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),        -- Дата создания заявки
  expected_delivery_date DATE,                                      -- Ожидаемая дата доставки (перекрывает SLA 7/14 дн.)
  total_amount           NUMERIC(14, 2) NOT NULL DEFAULT 0,         -- Расчётная сумма из позиций / импорта
  invoice_number         TEXT,                                      -- Агрегированный номер(а) счетов
  invoice_amount         NUMERIC(14, 2),                            -- Сумма по всем счетам
  invoice_file_name      TEXT,                                      -- Имя основного прикреплённого PDF
  email_url              TEXT,                                      -- Прямая ссылка на цепочку в Яндекс.Почте
  notes                  TEXT NOT NULL DEFAULT '',                  -- Заметки, комментарии, причина отклонения
  status_history         JSONB NOT NULL DEFAULT '[]'::jsonb,        -- История смен статусов [{ status, changedAt }]
  CONSTRAINT requests_user_id_pkey PRIMARY KEY (user_id, id)
);

-- Таблица позиций заявки
CREATE TABLE IF NOT EXISTS public.request_items (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  request_id        TEXT NOT NULL,
  sort_order        INTEGER NOT NULL DEFAULT 0,                -- Порядок строк как в Excel
  section           TEXT NOT NULL DEFAULT '',                  -- Раздел/подзаголовок из Excel
  name              TEXT NOT NULL,                             -- Наименование оборудования и материалов
  specs             TEXT NOT NULL DEFAULT '',                  -- Технические хар-ки
  model             TEXT NOT NULL DEFAULT '',                  -- Марка / модель
  manufacturer      TEXT NOT NULL DEFAULT '',                  -- Завод изготов.
  unit              TEXT NOT NULL DEFAULT 'шт',                -- Ед. изм.
  quantity          NUMERIC(12, 3) NOT NULL DEFAULT 1,         -- Заказанное кол-во
  received_quantity NUMERIC(12, 3) NOT NULL DEFAULT 0,         -- Фактически полученное кол-во
  article           TEXT NOT NULL DEFAULT '',                  -- Артикул/Примечание
  link              TEXT NOT NULL DEFAULT '',                  -- Реальный URL из cell.l.Target
  price             NUMERIC(14, 2) NOT NULL DEFAULT 0,         -- Цена за ед.
  sum               NUMERIC(14, 2) NOT NULL DEFAULT 0,         -- Сумма
  priority          TEXT NOT NULL DEFAULT 'Обычный',           -- Приоритет
  received          BOOLEAN NOT NULL DEFAULT false,            -- Полностью получено
  CONSTRAINT request_items_user_request_fkey
    FOREIGN KEY (user_id, request_id) REFERENCES public.requests(user_id, id) ON DELETE CASCADE
);

-- Таблица нескольких счетов на одну заявку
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
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT request_invoices_user_request_fkey
    FOREIGN KEY (user_id, request_id) REFERENCES public.requests(user_id, id) ON DELETE CASCADE
);

-- Таблица накопительного каталога позиций
CREATE TABLE IF NOT EXISTS public.catalog_items (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  dedupe_key             TEXT NOT NULL,
  category               TEXT NOT NULL DEFAULT 'Прочее',
  name                   TEXT NOT NULL,
  specs                  TEXT NOT NULL DEFAULT '',
  model                  TEXT NOT NULL DEFAULT '',
  manufacturer           TEXT NOT NULL DEFAULT '',
  unit                   TEXT NOT NULL DEFAULT 'шт',
  article                TEXT NOT NULL DEFAULT '',
  link                   TEXT NOT NULL DEFAULT '',
  last_price             NUMERIC(14, 2) NOT NULL DEFAULT 0,
  previous_price         NUMERIC(14, 2),
  priority               TEXT NOT NULL DEFAULT 'Обычный',
  usage_count            INTEGER NOT NULL DEFAULT 1,
  total_quantity_ordered NUMERIC(14, 3) NOT NULL DEFAULT 0,
  last_ordered_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  favorite               BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT catalog_items_user_dedupe_key UNIQUE (user_id, dedupe_key)
);

-- Таблица облачных настроек, ключей ИИ, имен, SLA и Telegram-дайджеста
CREATE TABLE IF NOT EXISTS public.user_settings (
  user_id                     UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  theme                       TEXT NOT NULL DEFAULT 'dark' CHECK (theme IN ('dark', 'light')),
  ai_provider                 TEXT NOT NULL DEFAULT 'alice' CHECK (ai_provider IN ('alice', 'openrouter', 'gemini')),
  gemini_api_key              TEXT NOT NULL DEFAULT '',
  alice_folder_id             TEXT NOT NULL DEFAULT '',
  alice_api_key               TEXT NOT NULL DEFAULT '',
  openrouter_api_key          TEXT NOT NULL DEFAULT '',
  supply_name                 TEXT NOT NULL DEFAULT 'Антон',
  supply_greeting             TEXT NOT NULL DEFAULT 'Антон',
  director_name               TEXT NOT NULL DEFAULT 'Руководитель',
  director_greeting           TEXT NOT NULL DEFAULT 'Сергей Александрович',
  sla_waiting_invoice_warn    INTEGER NOT NULL DEFAULT 2,
  sla_waiting_invoice_danger  INTEGER NOT NULL DEFAULT 4,
  sla_waiting_approval_warn   INTEGER NOT NULL DEFAULT 1,
  sla_waiting_approval_danger INTEGER NOT NULL DEFAULT 3,
  sla_in_delivery_warn        INTEGER NOT NULL DEFAULT 7,
  sla_in_delivery_danger      INTEGER NOT NULL DEFAULT 14,
  telegram_chat_id            TEXT NOT NULL DEFAULT '',
  telegram_digest_enabled     BOOLEAN NOT NULL DEFAULT false,
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Индексы для быстрой работы и фильтрации
CREATE INDEX IF NOT EXISTS idx_requests_user_id ON public.requests(user_id);
CREATE INDEX IF NOT EXISTS idx_requests_status ON public.requests(status);
CREATE INDEX IF NOT EXISTS idx_requests_created_at ON public.requests(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_request_items_user_id ON public.request_items(user_id);
CREATE INDEX IF NOT EXISTS idx_request_items_request_id ON public.request_items(request_id);
CREATE INDEX IF NOT EXISTS idx_request_items_sort ON public.request_items(request_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_request_invoices_user_req ON public.request_invoices(user_id, request_id);
CREATE INDEX IF NOT EXISTS idx_catalog_items_user_id ON public.catalog_items(user_id);
CREATE INDEX IF NOT EXISTS idx_catalog_category ON public.catalog_items(category);
CREATE INDEX IF NOT EXISTS idx_catalog_usage ON public.catalog_items(usage_count DESC);
CREATE INDEX IF NOT EXISTS idx_catalog_favorite ON public.catalog_items(favorite);

-- Строгий RLS: каждый видит и изменяет только свои данные
ALTER TABLE public.requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.request_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.request_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catalog_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
  public.requests,
  public.request_items,
  public.request_invoices,
  public.catalog_items,
  public.user_settings
FROM anon;

GRANT USAGE ON SCHEMA public TO authenticated;
GRANT ALL ON TABLE
  public.requests,
  public.request_items,
  public.request_invoices,
  public.catalog_items,
  public.user_settings
TO authenticated;

DROP POLICY IF EXISTS "users_manage_own_requests" ON public.requests;
CREATE POLICY "users_manage_own_requests" ON public.requests
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "users_manage_own_request_items" ON public.request_items;
CREATE POLICY "users_manage_own_request_items" ON public.request_items
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "users_manage_own_request_invoices" ON public.request_invoices;
CREATE POLICY "users_manage_own_request_invoices" ON public.request_invoices
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "users_manage_own_catalog_items" ON public.catalog_items;
CREATE POLICY "users_manage_own_catalog_items" ON public.catalog_items
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "users_manage_own_settings" ON public.user_settings;
CREATE POLICY "users_manage_own_settings" ON public.user_settings
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Приватный бакет Supabase Storage для PDF-счетов (личные папки строго по user_id)
INSERT INTO storage.buckets (id, name, public)
VALUES ('invoices', 'invoices', false)
ON CONFLICT (id) DO UPDATE SET public = false;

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
