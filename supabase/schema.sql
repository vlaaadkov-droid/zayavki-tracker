-- Таблица заявок на закупку оборудования и материалов
CREATE TABLE IF NOT EXISTS public.requests (
  id                TEXT PRIMARY KEY,                          -- Формат REQ-2026-001
  title             TEXT NOT NULL,                             -- Название заявки / объект
  status            TEXT NOT NULL DEFAULT 'draft' CHECK (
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
  status_updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),        -- Дата/время последнего изменения статуса (SLA)
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),        -- Дата создания заявки
  total_amount      NUMERIC(14, 2) NOT NULL DEFAULT 0,         -- Расчётная сумма из позиций / импорта
  invoice_number    TEXT,                                      -- Номер счёта от отдела продаж
  invoice_amount    NUMERIC(14, 2),                            -- Финальная сумма по счёту
  invoice_file_name TEXT,                                      -- Имя прикреплённого файла счёта (PDF)
  email_url         TEXT,                                      -- Прямая ссылка на цепочку в Яндекс.Почте
  notes             TEXT NOT NULL DEFAULT '',                  -- Заметки, комментарии, причина отклонения
  status_history    JSONB NOT NULL DEFAULT '[]'::jsonb         -- История смен статусов [{ status, changedAt }]
);

-- Таблица позиций заявки
CREATE TABLE IF NOT EXISTS public.request_items (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id        TEXT NOT NULL REFERENCES public.requests(id) ON DELETE CASCADE,
  sort_order        INTEGER NOT NULL DEFAULT 0,                -- Порядок строк как в Excel
  section           TEXT NOT NULL DEFAULT '',                  -- Раздел/подзаголовок из Excel (напр. «Электрика», «Крепёж»)
  name              TEXT NOT NULL,                             -- Наименование оборудования и материалов
  specs             TEXT NOT NULL DEFAULT '',                  -- Технические хар-ки
  model             TEXT NOT NULL DEFAULT '',                  -- Марка / модель
  manufacturer      TEXT NOT NULL DEFAULT '',                  -- Завод изготов.
  unit              TEXT NOT NULL DEFAULT 'шт',                -- Ед. изм.
  quantity          NUMERIC(12, 3) NOT NULL DEFAULT 1,         -- Кол-во
  article           TEXT NOT NULL DEFAULT '',                  -- Артикул/Примечание (строка для длинных чисел)
  link              TEXT NOT NULL DEFAULT '',                  -- Реальный URL из cell.l.Target
  price             NUMERIC(14, 2) NOT NULL DEFAULT 0,         -- Цена за ед.
  sum               NUMERIC(14, 2) NOT NULL DEFAULT 0,         -- Сумма
  priority          TEXT NOT NULL DEFAULT 'Обычный',           -- Приоритет («Высокий», «Обычный» и т.д.)
  received          BOOLEAN NOT NULL DEFAULT false             -- Отметка прихода на склад/объект
);

-- Индексы для быстрой работы и фильтрации
CREATE INDEX IF NOT EXISTS idx_requests_status ON public.requests(status);
CREATE INDEX IF NOT EXISTS idx_requests_created_at ON public.requests(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_request_items_request_id ON public.request_items(request_id);
CREATE INDEX IF NOT EXISTS idx_request_items_sort ON public.request_items(request_id, sort_order);

-- Однопользовательский режим без сложной авторизации:
-- включаем RLS с явными открытыми политиками (в новых проектах Supabase RLS форсируется автоматически)
ALTER TABLE public.requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.request_items ENABLE ROW LEVEL SECURITY;

-- Идемпотентная миграция для существующих БД
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS invoice_file_name TEXT;

-- Таблица накопительного каталога позиций (Идея №2)
CREATE TABLE IF NOT EXISTS public.catalog_items (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dedupe_key             TEXT UNIQUE NOT NULL,
  category               TEXT NOT NULL DEFAULT 'Прочее',
  name                   TEXT NOT NULL,
  specs                  TEXT NOT NULL DEFAULT '',
  model                  TEXT NOT NULL DEFAULT '',
  manufacturer           TEXT NOT NULL DEFAULT '',
  unit                   TEXT NOT NULL DEFAULT 'шт',
  article                TEXT NOT NULL DEFAULT '',
  link                   TEXT NOT NULL DEFAULT '',
  last_price             NUMERIC(14, 2) NOT NULL DEFAULT 0,
  priority               TEXT NOT NULL DEFAULT 'Обычный',
  usage_count            INTEGER NOT NULL DEFAULT 1,
  total_quantity_ordered NUMERIC(14, 3) NOT NULL DEFAULT 0,
  last_ordered_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  favorite               BOOLEAN NOT NULL DEFAULT false
);

CREATE INDEX IF NOT EXISTS idx_catalog_category ON public.catalog_items(category);
CREATE INDEX IF NOT EXISTS idx_catalog_usage ON public.catalog_items(usage_count DESC);
CREATE INDEX IF NOT EXISTS idx_catalog_favorite ON public.catalog_items(favorite);

ALTER TABLE public.catalog_items ENABLE ROW LEVEL SECURITY;

-- Явные права доступа для анонимного ключа (Publishable / anon key)
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT ALL ON TABLE public.requests TO anon, authenticated;
GRANT ALL ON TABLE public.request_items TO anon, authenticated;
GRANT ALL ON TABLE public.catalog_items TO anon, authenticated;

DROP POLICY IF EXISTS "allow_all_requests" ON public.requests;
CREATE POLICY "allow_all_requests" ON public.requests
  FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "allow_all_request_items" ON public.request_items;
CREATE POLICY "allow_all_request_items" ON public.request_items
  FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "allow_all_catalog_items" ON public.catalog_items;
CREATE POLICY "allow_all_catalog_items" ON public.catalog_items
  FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

-- Бакет Supabase Storage для облачной синхронизации PDF-счетов между всеми устройствами
INSERT INTO storage.buckets (id, name, public)
VALUES ('invoices', 'invoices', true)
ON CONFLICT (id) DO UPDATE SET public = true;

DROP POLICY IF EXISTS "allow_all_invoices_storage" ON storage.objects;
CREATE POLICY "allow_all_invoices_storage" ON storage.objects
  FOR ALL TO anon, authenticated
  USING (bucket_id = 'invoices')
  WITH CHECK (bucket_id = 'invoices');

NOTIFY pgrst, 'reload schema';
