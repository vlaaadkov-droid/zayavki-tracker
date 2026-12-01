-- Идемпотентная миграция на личные аккаунты (Supabase Auth) без потери текущих данных.
-- Сначала выполняется этот скрипт, затем пользователь регистрирует первый аккаунт,
-- после чего выполняется supabase/finalize_multitenant_pk.sql.

ALTER TABLE public.requests
  ADD COLUMN IF NOT EXISTS user_id UUID DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE public.request_items
  ADD COLUMN IF NOT EXISTS user_id UUID DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE public.catalog_items
  ADD COLUMN IF NOT EXISTS user_id UUID DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_requests_user_id ON public.requests(user_id);
CREATE INDEX IF NOT EXISTS idx_request_items_user_id ON public.request_items(user_id);
CREATE INDEX IF NOT EXISTS idx_catalog_items_user_id ON public.catalog_items(user_id);

-- Замена глобальной уникальности dedupe_key в каталоге на уникальность внутри каждого пользователя
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'catalog_items_dedupe_key_key'
      AND conrelid = 'public.catalog_items'::regclass
  ) THEN
    ALTER TABLE public.catalog_items DROP CONSTRAINT catalog_items_dedupe_key_key;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'catalog_items_user_dedupe_key'
      AND conrelid = 'public.catalog_items'::regclass
  ) THEN
    ALTER TABLE public.catalog_items
      ADD CONSTRAINT catalog_items_user_dedupe_key UNIQUE (user_id, dedupe_key);
  END IF;
END $$;

-- Облачные настройки пользователя (синхронизируются между ПК, iPhone и Android)
CREATE TABLE IF NOT EXISTS public.user_settings (
  user_id         UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  theme           TEXT NOT NULL DEFAULT 'dark' CHECK (theme IN ('dark', 'light')),
  ai_provider     TEXT NOT NULL DEFAULT 'gemini' CHECK (ai_provider IN ('gemini', 'alice')),
  gemini_api_key  TEXT NOT NULL DEFAULT '',
  alice_folder_id TEXT NOT NULL DEFAULT '',
  alice_api_key   TEXT NOT NULL DEFAULT '',
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Строгая изоляция строк по пользователю (RLS)
ALTER TABLE public.requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.request_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catalog_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
  public.requests,
  public.request_items,
  public.catalog_items,
  public.user_settings
FROM anon;

GRANT USAGE ON SCHEMA public TO authenticated;
GRANT ALL ON TABLE
  public.requests,
  public.request_items,
  public.catalog_items,
  public.user_settings
TO authenticated;

DROP POLICY IF EXISTS "allow_all_requests" ON public.requests;
DROP POLICY IF EXISTS "users_manage_own_requests" ON public.requests;
CREATE POLICY "users_manage_own_requests" ON public.requests
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "allow_all_request_items" ON public.request_items;
DROP POLICY IF EXISTS "users_manage_own_request_items" ON public.request_items;
CREATE POLICY "users_manage_own_request_items" ON public.request_items
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "allow_all_catalog_items" ON public.catalog_items;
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

-- Безопасная одноразовая функция привязки существующих данных (где user_id IS NULL) к первому вошедшему аккаунту
CREATE OR REPLACE FUNCTION public.claim_legacy_data()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_claimed_requests INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  UPDATE public.requests
  SET user_id = v_uid
  WHERE user_id IS NULL;
  GET DIAGNOSTICS v_claimed_requests = ROW_COUNT;

  UPDATE public.request_items
  SET user_id = v_uid
  WHERE user_id IS NULL;

  UPDATE public.catalog_items
  SET user_id = v_uid
  WHERE user_id IS NULL;

  RETURN v_claimed_requests;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_legacy_data() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_legacy_data() TO authenticated;

-- Переводим бакет PDF-счетов в приватный режим с личными папками по user_id
-- (поддерживает чтение и старых путей вида <requestId>/invoice.pdf для уже перенесённых заявок)
INSERT INTO storage.buckets (id, name, public)
VALUES ('invoices', 'invoices', false)
ON CONFLICT (id) DO UPDATE SET public = false;

DROP POLICY IF EXISTS "allow_all_invoices_storage" ON storage.objects;
DROP POLICY IF EXISTS "users_manage_own_invoices" ON storage.objects;
CREATE POLICY "users_manage_own_invoices" ON storage.objects
  FOR ALL TO authenticated
  USING (
    bucket_id = 'invoices' AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR EXISTS (
        SELECT 1
        FROM public.requests r
        WHERE r.id = (storage.foldername(name))[1]
          AND r.user_id = auth.uid()
      )
    )
  )
  WITH CHECK (
    bucket_id = 'invoices'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

NOTIFY pgrst, 'reload schema';
