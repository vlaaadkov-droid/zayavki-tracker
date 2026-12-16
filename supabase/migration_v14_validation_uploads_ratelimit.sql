-- =============================================================================
-- Миграция v14: Серверная валидация URL/ввода, ограничения Storage и rate limiting
-- Полностью идемпотентна; не содержит DROP TABLE или DELETE пользовательских данных.
-- =============================================================================

-- 1. Жёсткие ограничения приватного бакета invoices (10 МБ и только безопасные MIME-типы)
UPDATE storage.buckets
SET
  public = false,
  file_size_limit = 10485760,
  allowed_mime_types = ARRAY[
    'application/pdf',
    'image/png',
    'image/jpeg',
    'image/webp',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel'
  ]
WHERE id = 'invoices';

-- 2. Серверная валидация URL, аватаров и длины текстовых полей (защита от Stored XSS)
CREATE OR REPLACE FUNCTION public.is_safe_http_url(p_url TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_clean TEXT := trim(COALESCE(p_url, ''));
BEGIN
  IF v_clean = '' THEN
    RETURN TRUE;
  END IF;
  IF length(v_clean) > 2048 THEN
    RETURN FALSE;
  END IF;
  IF v_clean ~ '[\s\r\n\0<>]' THEN
    RETURN FALSE;
  END IF;
  RETURN v_clean ~* '^https?://[a-z0-9]';
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_requests_validate_inputs()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.title := left(trim(COALESCE(NEW.title, 'Без названия')), 300);
  IF NEW.title = '' THEN
    NEW.title := 'Без названия';
  END IF;
  NEW.notes := left(COALESCE(NEW.notes, ''), 20000);

  IF NOT public.is_safe_http_url(NEW.email_url) THEN
    RAISE EXCEPTION 'Недопустимая ссылка в поле email_url (разрешены только http:// и https://)';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_requests_validate_inputs ON public.requests;
CREATE TRIGGER trg_requests_validate_inputs
  BEFORE INSERT OR UPDATE ON public.requests
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_requests_validate_inputs();

CREATE OR REPLACE FUNCTION public.trg_request_items_validate_inputs()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.name := left(trim(COALESCE(NEW.name, 'Позиция')), 500);
  IF NOT public.is_safe_http_url(NEW.link) THEN
    RAISE EXCEPTION 'Недопустимая ссылка в позиции заявки (разрешены только http:// и https://)';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_request_items_validate_inputs ON public.request_items;
CREATE TRIGGER trg_request_items_validate_inputs
  BEFORE INSERT OR UPDATE ON public.request_items
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_request_items_validate_inputs();

CREATE OR REPLACE FUNCTION public.trg_catalog_items_validate_inputs()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.name := left(trim(COALESCE(NEW.name, 'Позиция')), 500);
  IF NOT public.is_safe_http_url(NEW.link) THEN
    RAISE EXCEPTION 'Недопустимая ссылка в каталоге (разрешены только http:// и https://)';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_catalog_items_validate_inputs ON public.catalog_items;
CREATE TRIGGER trg_catalog_items_validate_inputs
  BEFORE INSERT OR UPDATE ON public.catalog_items
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_catalog_items_validate_inputs();

CREATE OR REPLACE FUNCTION public.trg_org_members_validate_avatar()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_avatar TEXT := trim(COALESCE(NEW.avatar_url, ''));
BEGIN
  IF v_avatar = '' THEN
    NEW.avatar_url := '';
    RETURN NEW;
  END IF;

  IF v_avatar ~* '^data:image/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$'
     OR (v_avatar ~* '^https://[a-z0-9]' AND v_avatar !~ '[\s\r\n\0<>]') THEN
    NEW.avatar_url := left(v_avatar, 90000);
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Недопустимый формат аватара (разрешены PNG/JPEG/WEBP или https://)';
END;
$$;

DROP TRIGGER IF EXISTS trg_org_members_validate_avatar ON public.organization_members;
CREATE TRIGGER trg_org_members_validate_avatar
  BEFORE INSERT OR UPDATE ON public.organization_members
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_org_members_validate_avatar();

-- 3. Серверная таблица и хелпер rate limiting на уровне БД (доступ только из SECURITY DEFINER RPC)
CREATE TABLE IF NOT EXISTS public.api_rate_limits (
  user_id      UUID NOT NULL,
  action       TEXT NOT NULL,
  window_start TIMESTAMPTZ NOT NULL,
  hit_count    INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (user_id, action, window_start)
);

ALTER TABLE public.api_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.api_rate_limits FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.check_user_rate_limit(
  p_action TEXT,
  p_max_hits INTEGER DEFAULT 30,
  p_window_seconds INTEGER DEFAULT 60
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_window_sec INTEGER := GREATEST(10, LEAST(3600, COALESCE(p_window_seconds, 60)));
  v_bucket TIMESTAMPTZ;
  v_hits INTEGER;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Требуется авторизация';
  END IF;

  v_bucket := to_timestamp(floor(extract(epoch FROM now()) / v_window_sec) * v_window_sec);

  INSERT INTO public.api_rate_limits (user_id, action, window_start, hit_count)
  VALUES (v_uid, left(trim(COALESCE(p_action, 'default')), 64), v_bucket, 1)
  ON CONFLICT (user_id, action, window_start)
  DO UPDATE SET hit_count = public.api_rate_limits.hit_count + 1
  RETURNING hit_count INTO v_hits;

  IF v_hits > GREATEST(1, COALESCE(p_max_hits, 30)) THEN
    RAISE EXCEPTION 'Слишком много запросов. Повторите попытку позже.';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.check_user_rate_limit(TEXT, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
