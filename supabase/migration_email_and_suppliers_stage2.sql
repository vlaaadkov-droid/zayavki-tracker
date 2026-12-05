-- Миграция Этапа 2: справочник поставщиков компании, журнал писем по заявкам,
-- настройки Яндекс.Почты пользователя и RPC логирования отправки писем с уведомлением коллег.
-- Скрипт идемпотентный: безопасно выполнять повторно.

-- 1. Таблица поставщиков и дилеров компании (Агромакс, Топикс, Триол и др.)
CREATE TABLE IF NOT EXISTS public.organization_suppliers (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id       UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  contact_name TEXT NOT NULL DEFAULT '',
  email        TEXT NOT NULL DEFAULT '',
  phone        TEXT NOT NULL DEFAULT '',
  notes        TEXT NOT NULL DEFAULT '',
  created_by   UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_organization_suppliers_org_name
  ON public.organization_suppliers(org_id, name);

ALTER TABLE public.organization_suppliers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.organization_suppliers FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.organization_suppliers TO authenticated;

DROP POLICY IF EXISTS "org_members_manage_suppliers" ON public.organization_suppliers;
CREATE POLICY "org_members_manage_suppliers" ON public.organization_suppliers
  FOR ALL TO authenticated
  USING (public.is_org_member(org_id))
  WITH CHECK (public.is_org_member(org_id));

-- 2. Таблица журнала отправленных писем по каждой заявке
CREATE TABLE IF NOT EXISTS public.request_emails (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_owner_id UUID NOT NULL,
  request_id       TEXT NOT NULL,
  org_id           UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  sender_id        UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sender_name      TEXT NOT NULL DEFAULT '',
  sender_email     TEXT NOT NULL DEFAULT '',
  to_emails        TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  cc_emails        TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  subject          TEXT NOT NULL,
  body             TEXT NOT NULL DEFAULT '',
  attachments      TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  delivery_mode    TEXT NOT NULL DEFAULT 'yandex_compose'
    CHECK (delivery_mode IN ('smtp_auto', 'yandex_compose', 'manual_copy')),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT request_emails_request_fkey
    FOREIGN KEY (request_owner_id, request_id)
    REFERENCES public.requests(user_id, id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_request_emails_req_created
  ON public.request_emails(request_owner_id, request_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_request_emails_org_id
  ON public.request_emails(org_id);

ALTER TABLE public.request_emails ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.request_emails FROM anon;
GRANT SELECT, INSERT ON TABLE public.request_emails TO authenticated;

DROP POLICY IF EXISTS "org_members_read_request_emails" ON public.request_emails;
CREATE POLICY "org_members_read_request_emails" ON public.request_emails
  FOR SELECT TO authenticated
  USING (
    request_owner_id = auth.uid()
    OR public.can_read_org_request_by_key(request_owner_id, request_id)
  );

DROP POLICY IF EXISTS "org_members_insert_request_emails" ON public.request_emails;
CREATE POLICY "org_members_insert_request_emails" ON public.request_emails
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_id = auth.uid()
    AND (
      request_owner_id = auth.uid()
      OR public.can_edit_org_request_by_key(request_owner_id, request_id)
    )
  );

-- 3. Личные настройки Яндекс.Почты пользователя (строго под RLS auth.uid() = user_id)
ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS yandex_mail_address TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS yandex_mail_app_password TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS yandex_mail_function_url TEXT NOT NULL DEFAULT '';

-- 4. RPC: логирование отправленного письма + системная запись в ленту + уведомление получателям-коллегам
CREATE OR REPLACE FUNCTION public.log_request_email(
  p_request_owner_id UUID,
  p_request_id TEXT,
  p_to_emails TEXT[] DEFAULT '{}'::TEXT[],
  p_cc_emails TEXT[] DEFAULT '{}'::TEXT[],
  p_subject TEXT DEFAULT '',
  p_body TEXT DEFAULT '',
  p_attachments TEXT[] DEFAULT '{}'::TEXT[],
  p_delivery_mode TEXT DEFAULT 'yandex_compose',
  p_sender_email TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_req public.requests%ROWTYPE;
  v_sender_name TEXT := '';
  v_sender_email TEXT := lower(trim(COALESCE(p_sender_email, '')));
  v_mode TEXT := CASE
    WHEN p_delivery_mode IN ('smtp_auto', 'yandex_compose', 'manual_copy') THEN p_delivery_mode
    ELSE 'yandex_compose'
  END;
  v_to TEXT[];
  v_cc TEXT[];
  v_attachments TEXT[];
  v_subject TEXT := trim(COALESCE(p_subject, ''));
  v_email_row public.request_emails%ROWTYPE;
  v_summary_parts TEXT[] := ARRAY[]::TEXT[];
  v_notif_ids UUID[] := ARRAY[]::UUID[];
  v_notif_id UUID;
  v_recipient_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Требуется вход в аккаунт';
  END IF;

  SELECT * INTO v_req
  FROM public.requests r
  WHERE r.user_id = p_request_owner_id AND r.id = p_request_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Заявка не найдена';
  END IF;

  IF v_req.user_id <> v_uid
     AND NOT public.can_edit_org_request(v_req.org_id, v_req.user_id, v_req.site_id) THEN
    RAISE EXCEPTION 'Нет прав для отправки письма по этой заявке';
  END IF;

  SELECT COALESCE(array_agg(DISTINCT lower(trim(x))), '{}'::TEXT[])
  INTO v_to
  FROM unnest(COALESCE(p_to_emails, '{}'::TEXT[])) AS x
  WHERE trim(x) <> '';

  SELECT COALESCE(array_agg(DISTINCT lower(trim(x))), '{}'::TEXT[])
  INTO v_cc
  FROM unnest(COALESCE(p_cc_emails, '{}'::TEXT[])) AS x
  WHERE trim(x) <> '';

  SELECT COALESCE(array_agg(trim(x)), '{}'::TEXT[])
  INTO v_attachments
  FROM unnest(COALESCE(p_attachments, '{}'::TEXT[])) AS x
  WHERE trim(x) <> '';

  IF v_req.org_id IS NOT NULL THEN
    SELECT COALESCE(NULLIF(trim(m.full_name), ''), '')
    INTO v_sender_name
    FROM public.organization_members m
    WHERE m.org_id = v_req.org_id AND m.user_id = v_uid AND m.is_active = true
    LIMIT 1;
  END IF;

  SELECT
    COALESCE(
      NULLIF(v_sender_name, ''),
      NULLIF('@' || NULLIF(trim(up.login_id), ''), '@'),
      NULLIF(split_part(au.email, '@', 1), ''),
      'Участник'
    ),
    COALESCE(NULLIF(v_sender_email, ''), lower(COALESCE(au.email, '')))
  INTO v_sender_name, v_sender_email
  FROM auth.users au
  LEFT JOIN public.user_profiles up ON up.user_id = au.id
  WHERE au.id = v_uid;

  IF v_subject = '' THEN
    v_subject := 'Заявка ' || v_req.id || ': ' || v_req.title;
  END IF;

  INSERT INTO public.request_emails (
    request_owner_id,
    request_id,
    org_id,
    sender_id,
    sender_name,
    sender_email,
    to_emails,
    cc_emails,
    subject,
    body,
    attachments,
    delivery_mode
  )
  VALUES (
    v_req.user_id,
    v_req.id,
    v_req.org_id,
    v_uid,
    COALESCE(v_sender_name, 'Участник'),
    COALESCE(v_sender_email, ''),
    v_to,
    v_cc,
    v_subject,
    COALESCE(p_body, ''),
    v_attachments,
    v_mode
  )
  RETURNING * INTO v_email_row;

  IF COALESCE(array_length(v_to, 1), 0) > 0 THEN
    v_summary_parts := array_append(v_summary_parts, 'Кому: ' || array_to_string(v_to, ', '));
  END IF;
  IF COALESCE(array_length(v_cc, 1), 0) > 0 THEN
    v_summary_parts := array_append(v_summary_parts, 'Копия: ' || array_to_string(v_cc, ', '));
  END IF;
  IF COALESCE(array_length(v_attachments, 1), 0) > 0 THEN
    v_summary_parts := array_append(v_summary_parts, 'Файлы: ' || array_to_string(v_attachments, ', '));
  END IF;

  INSERT INTO public.request_comments (
    request_owner_id,
    request_id,
    org_id,
    author_id,
    author_name,
    author_role,
    kind,
    body
  )
  VALUES (
    v_req.user_id,
    v_req.id,
    v_req.org_id,
    v_uid,
    COALESCE(v_sender_name, 'Участник'),
    '',
    'system',
    CASE
      WHEN v_mode = 'smtp_auto' THEN 'Отправлено письмо через Яндекс.Почту'
      WHEN v_mode = 'yandex_compose' THEN 'Подготовлено письмо в Яндекс.Почте'
      ELSE 'Скопирован текст письма'
    END || CASE
      WHEN COALESCE(array_length(v_summary_parts, 1), 0) > 0
      THEN ' (' || array_to_string(v_summary_parts, ' · ') || ')'
      ELSE ''
    END
  );

  IF v_req.org_id IS NOT NULL AND (COALESCE(array_length(v_to, 1), 0) > 0 OR COALESCE(array_length(v_cc, 1), 0) > 0) THEN
    FOR v_recipient_id IN
      SELECT DISTINCT m.user_id
      FROM public.organization_members m
      JOIN auth.users au ON au.id = m.user_id
      WHERE m.org_id = v_req.org_id
        AND m.is_active = true
        AND m.user_id <> v_uid
        AND lower(au.email) = ANY(v_to || v_cc)
    LOOP
      INSERT INTO public.app_notifications (
        user_id, actor_email, type, request_id, request_owner_id, title, body
      )
      VALUES (
        v_recipient_id,
        COALESCE(v_sender_name, 'Коллега'),
        'email_sent',
        v_req.id,
        v_req.user_id,
        'Письмо по заявке: ' || v_req.title,
        COALESCE(v_sender_name, 'Коллега') || ' отправил(а) письмо: «' || left(v_subject, 140) || '»'
      )
      RETURNING id INTO v_notif_id;

      v_notif_ids := array_append(v_notif_ids, v_notif_id);
    END LOOP;
  END IF;

  RETURN jsonb_build_object(
    'emailLog', jsonb_build_object(
      'id', v_email_row.id,
      'requestOwnerId', v_email_row.request_owner_id,
      'requestId', v_email_row.request_id,
      'orgId', v_email_row.org_id,
      'senderId', v_email_row.sender_id,
      'senderName', v_email_row.sender_name,
      'senderEmail', v_email_row.sender_email,
      'toEmails', to_jsonb(v_email_row.to_emails),
      'ccEmails', to_jsonb(v_email_row.cc_emails),
      'subject', v_email_row.subject,
      'body', v_email_row.body,
      'attachments', to_jsonb(v_email_row.attachments),
      'deliveryMode', v_email_row.delivery_mode,
      'createdAt', v_email_row.created_at
    ),
    'notificationIds', to_jsonb(v_notif_ids)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.log_request_email(UUID, TEXT, TEXT[], TEXT[], TEXT, TEXT, TEXT[], TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.log_request_email(UUID, TEXT, TEXT[], TEXT[], TEXT, TEXT, TEXT[], TEXT, TEXT) TO authenticated;

-- 5. Включаем Supabase Realtime для журнала писем и справочника поставщиков
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.request_emails;
EXCEPTION
  WHEN duplicate_object OR undefined_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.organization_suppliers;
EXCEPTION
  WHEN duplicate_object OR undefined_object THEN NULL;
END $$;

NOTIFY pgrst, 'reload schema';
