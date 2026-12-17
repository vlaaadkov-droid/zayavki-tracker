-- Миграция v15: хранение цены по счёту на уровне позиции (request_items.invoice_price)
-- ВНИМАНИЕ: перед выполнением в Supabase проверьте в SQL Editor.

ALTER TABLE public.request_items
  ADD COLUMN IF NOT EXISTS invoice_price NUMERIC;
