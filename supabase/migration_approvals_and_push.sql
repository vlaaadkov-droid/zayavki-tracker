-- Миграция: согласование заявок между автором и руководителем (Вариант А: доступ только к отправленным заявкам),
-- хранение исходного Excel-файла, внутренние уведомления и подписки Web Push.

-- 1. Ссылка на исходный загруженный Excel-файл в таблице requests
ALTER TABLE public.requests
  ADD COLUMN IF NOT EXISTS excel_file_name TEXT,
  ADD COLUMN IF NOT EXISTS excel_storage_path TEXT;

-- Разрешаем хранение и PDF-счетов, и исходных .xlsx/.xls файлов в приватном бакете invoices
UPDATE storage.buckets
  SET allowed_mime_types = NULL
  WHERE id = 'invoices';

-- 2. Таблица отправленных на согласование заявок
CREATE TABLE IF NOT EXISTS public.request_approvals (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id         UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  request_id       TEXT NOT NULL,
  owner_email      TEXT NOT NULL DEFAULT '',
  approver_id      UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  approver_email   TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'changes_requested')),
  request_comment  TEXT NOT NULL DEFAULT '',
  decision_comment TEXT NOT NULL DEFAULT '',
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at       TIMESTAMPTZ,
  UNIQUE (owner_id, request_id, approver_email)
);

CREATE INDEX IF NOT EXISTS idx_request_approvals_approver
  ON public.request_approvals(approver_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_request_approvals_owner
  ON public.request_approvals(owner_id, request_id);
CREATE INDEX IF NOT EXISTS idx_request_approvals_email
  ON public.request_approvals(lower(approver_email));

ALTER TABLE public.request_approvals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.request_approvals FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.request_approvals TO authenticated;

DROP POLICY IF EXISTS "owners_manage_approvals" ON public.request_approvals;
CREATE POLICY "owners_manage_approvals" ON public.request_approvals
  FOR ALL TO authenticated
  USING (auth.uid() = owner_id)
  WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS "approvers_read_own_approvals" ON public.request_approvals;
CREATE POLICY "approvers_read_own_approvals" ON public.request_approvals
  FOR SELECT TO authenticated
  USING (auth.uid() = approver_id);

-- 3. Внутренние уведомления приложения (колокольчик)
CREATE TABLE IF NOT EXISTS public.app_notifications (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  actor_email      TEXT NOT NULL DEFAULT '',
  type             TEXT NOT NULL,
  request_id       TEXT NOT NULL DEFAULT '',
  request_owner_id UUID,
  title            TEXT NOT NULL,
  body             TEXT NOT NULL DEFAULT '',
  read_at          TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_app_notifications_user_created
  ON public.app_notifications(user_id, created_at DESC);

ALTER TABLE public.app_notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.app_notifications FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.app_notifications TO authenticated;

DROP POLICY IF EXISTS "users_manage_own_notifications" ON public.app_notifications;
CREATE POLICY "users_manage_own_notifications" ON public.app_notifications
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 4. Подписки Web Push на устройства пользователей
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint   TEXT NOT NULL,
  p256dh     TEXT NOT NULL,
  auth       TEXT NOT NULL,
  user_agent TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, endpoint)
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user
  ON public.push_subscriptions(user_id);

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.push_subscriptions FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.push_subscriptions TO authenticated;

DROP POLICY IF EXISTS "users_manage_own_push_subscriptions" ON public.push_subscriptions;
CREATE POLICY "users_manage_own_push_subscriptions" ON public.push_subscriptions
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 5. Функция проверки права просмотра только отправленных на согласование заявок (Вариант А)
CREATE OR REPLACE FUNCTION public.is_assigned_approver(p_owner_id UUID, p_request_id TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.request_approvals ra
    WHERE ra.owner_id = p_owner_id
      AND ra.request_id = p_request_id
      AND ra.approver_id = auth.uid()
  );
$$;

REVOKE ALL ON FUNCTION public.is_assigned_approver(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_assigned_approver(UUID, TEXT) TO authenticated;

-- SELECT-only политики для назначенного согласующего (ключи и настройки автора по-прежнему полностью закрыты)
DROP POLICY IF EXISTS "approvers_read_assigned_requests" ON public.requests;
CREATE POLICY "approvers_read_assigned_requests" ON public.requests
  FOR SELECT TO authenticated
  USING (public.is_assigned_approver(user_id, id));

DROP POLICY IF EXISTS "approvers_read_assigned_items" ON public.request_items;
CREATE POLICY "approvers_read_assigned_items" ON public.request_items
  FOR SELECT TO authenticated
  USING (public.is_assigned_approver(user_id, request_id));

DROP POLICY IF EXISTS "approvers_read_assigned_invoices" ON public.request_invoices;
CREATE POLICY "approvers_read_assigned_invoices" ON public.request_invoices
  FOR SELECT TO authenticated
  USING (public.is_assigned_approver(user_id, request_id));

DROP POLICY IF EXISTS "approvers_read_assigned_files" ON storage.objects;
CREATE POLICY "approvers_read_assigned_files" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'invoices'
    AND CASE
      WHEN (storage.foldername(name))[1] ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      THEN public.is_assigned_approver(
        ((storage.foldername(name))[1])::uuid,
        (storage.foldername(name))[2]
      )
      ELSE FALSE
    END
  );

-- 6. RPC: отправить заявку на согласование руководителю по его email
CREATE OR REPLACE FUNCTION public.send_request_for_approval(
  p_request_id TEXT,
  p_approver_email TEXT,
  p_comment TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_owner_email TEXT := '';
  v_approver_email TEXT := lower(trim(COALESCE(p_approver_email, '')));
  v_approver_id UUID;
  v_req public.requests%ROWTYPE;
  v_approval_id UUID;
  v_notification_id UUID;
  v_comment TEXT := trim(COALESCE(p_comment, ''));
  v_now TIMESTAMPTZ := now();
  v_history JSONB;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Требуется вход в аккаунт';
  END IF;

  IF v_approver_email = '' OR position('@' IN v_approver_email) = 0 THEN
    RAISE EXCEPTION 'Укажите корректный email руководителя';
  END IF;

  SELECT lower(email) INTO v_owner_email
  FROM auth.users
  WHERE id = v_uid;

  IF COALESCE(v_owner_email, '') = v_approver_email THEN
    RAISE EXCEPTION 'Нельзя отправить заявку на согласование самому себе';
  END IF;

  SELECT * INTO v_req
  FROM public.requests
  WHERE user_id = v_uid AND id = p_request_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Заявка не найдена';
  END IF;

  SELECT id INTO v_approver_id
  FROM auth.users
  WHERE lower(email) = v_approver_email
  LIMIT 1;

  v_history := COALESCE(v_req.status_history, '[]'::jsonb);
  IF v_req.status <> 'waiting_approval' THEN
    v_history := v_history || jsonb_build_array(
      jsonb_build_object(
        'status', 'waiting_approval',
        'changedAt', to_char(v_now AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'note', 'Отправлено на согласование (' || v_approver_email || ')'
      )
    );
    UPDATE public.requests
    SET status = 'waiting_approval',
        status_updated_at = v_now,
        status_history = v_history
    WHERE user_id = v_uid AND id = p_request_id;
  END IF;

  INSERT INTO public.request_approvals (
    owner_id,
    request_id,
    owner_email,
    approver_id,
    approver_email,
    status,
    request_comment,
    decision_comment,
    created_at,
    decided_at
  )
  VALUES (
    v_uid,
    p_request_id,
    COALESCE(v_owner_email, ''),
    v_approver_id,
    v_approver_email,
    'pending',
    v_comment,
    '',
    v_now,
    NULL
  )
  ON CONFLICT (owner_id, request_id, approver_email) DO UPDATE
  SET approver_id = EXCLUDED.approver_id,
      owner_email = EXCLUDED.owner_email,
      status = 'pending',
      request_comment = EXCLUDED.request_comment,
      decision_comment = '',
      created_at = v_now,
      decided_at = NULL
  RETURNING id INTO v_approval_id;

  IF v_approver_id IS NOT NULL THEN
    INSERT INTO public.app_notifications (
      user_id,
      actor_email,
      type,
      request_id,
      request_owner_id,
      title,
      body
    )
    VALUES (
      v_approver_id,
      COALESCE(v_owner_email, ''),
      'approval_requested',
      p_request_id,
      v_uid,
      'Заявка на согласование: ' || v_req.title,
      CASE
        WHEN v_comment <> '' THEN 'От ' || COALESCE(v_owner_email, 'сотрудника') || ': ' || v_comment
        ELSE 'От ' || COALESCE(v_owner_email, 'сотрудника') || ' · откройте вкладку «Согласование»'
      END
    )
    RETURNING id INTO v_notification_id;
  END IF;

  RETURN jsonb_build_object(
    'approvalId', v_approval_id,
    'approverId', v_approver_id,
    'approverRegistered', v_approver_id IS NOT NULL,
    'notificationId', v_notification_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.send_request_for_approval(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.send_request_for_approval(TEXT, TEXT, TEXT) TO authenticated;

-- 7. RPC: привязать входящие согласования, отправленные до регистрации руководителя
CREATE OR REPLACE FUNCTION public.claim_pending_approvals()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_email TEXT := '';
  v_rec RECORD;
  v_req_title TEXT;
  v_count INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN
    RETURN 0;
  END IF;

  SELECT lower(email) INTO v_email
  FROM auth.users
  WHERE id = v_uid;

  IF COALESCE(v_email, '') = '' THEN
    RETURN 0;
  END IF;

  FOR v_rec IN
    UPDATE public.request_approvals ra
    SET approver_id = v_uid
    WHERE ra.approver_id IS NULL
      AND lower(ra.approver_email) = v_email
    RETURNING ra.id, ra.owner_id, ra.request_id, ra.owner_email, ra.request_comment
  LOOP
    v_count := v_count + 1;
    SELECT title INTO v_req_title
    FROM public.requests
    WHERE user_id = v_rec.owner_id AND id = v_rec.request_id;

    INSERT INTO public.app_notifications (
      user_id,
      actor_email,
      type,
      request_id,
      request_owner_id,
      title,
      body
    )
    VALUES (
      v_uid,
      COALESCE(v_rec.owner_email, ''),
      'approval_requested',
      v_rec.request_id,
      v_rec.owner_id,
      'Заявка на согласование: ' || COALESCE(v_req_title, v_rec.request_id),
      CASE
        WHEN COALESCE(v_rec.request_comment, '') <> '' THEN
          'От ' || COALESCE(v_rec.owner_email, 'сотрудника') || ': ' || v_rec.request_comment
        ELSE 'От ' || COALESCE(v_rec.owner_email, 'сотрудника') || ' · откройте вкладку «Согласование»'
      END
    );
  END LOOP;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_pending_approvals() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_pending_approvals() TO authenticated;

-- 8. RPC: решение руководителя (Согласовать / На доработку) + ответное уведомление автору
CREATE OR REPLACE FUNCTION public.decide_request_approval(
  p_approval_id UUID,
  p_decision TEXT,
  p_comment TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_approver_email TEXT := '';
  v_approval public.request_approvals%ROWTYPE;
  v_req public.requests%ROWTYPE;
  v_comment TEXT := trim(COALESCE(p_comment, ''));
  v_now TIMESTAMPTZ := now();
  v_history JSONB;
  v_next_status TEXT;
  v_note TEXT;
  v_notif_title TEXT;
  v_notif_body TEXT;
  v_notif_type TEXT;
  v_notification_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Требуется вход в аккаунт';
  END IF;

  IF p_decision NOT IN ('approved', 'changes_requested') THEN
    RAISE EXCEPTION 'Некорректное решение по согласованию';
  END IF;

  SELECT * INTO v_approval
  FROM public.request_approvals
  WHERE id = p_approval_id AND approver_id = v_uid;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Запись согласования не найдена или нет прав доступа';
  END IF;

  SELECT lower(email) INTO v_approver_email
  FROM auth.users
  WHERE id = v_uid;

  SELECT * INTO v_req
  FROM public.requests
  WHERE user_id = v_approval.owner_id AND id = v_approval.request_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Исходная заявка не найдена';
  END IF;

  UPDATE public.request_approvals
  SET status = p_decision,
      decision_comment = v_comment,
      decided_at = v_now
  WHERE id = p_approval_id;

  IF p_decision = 'approved' THEN
    v_next_status := 'in_delivery';
    v_note := 'Согласовано руководителем (' || COALESCE(v_approver_email, v_approval.approver_email) || ')'
      || CASE WHEN v_comment <> '' THEN ': ' || v_comment ELSE '' END;
    v_notif_type := 'approval_approved';
    v_notif_title := 'Заявка согласована: ' || v_req.title;
    v_notif_body := COALESCE(v_approver_email, v_approval.approver_email) || ' согласовал(а) заявку'
      || CASE WHEN v_comment <> '' THEN ' · ' || v_comment ELSE ' — статус переведён в «Согласовано / В пути»' END;
  ELSE
    v_next_status := 'waiting_approval';
    v_note := 'Замечания руководителя (' || COALESCE(v_approver_email, v_approval.approver_email) || ')'
      || CASE WHEN v_comment <> '' THEN ': ' || v_comment ELSE '' END;
    v_notif_type := 'approval_changes_requested';
    v_notif_title := 'Нужна доработка: ' || v_req.title;
    v_notif_body := COALESCE(v_approver_email, v_approval.approver_email) || ' оставил(а) комментарий'
      || CASE WHEN v_comment <> '' THEN ': ' || v_comment ELSE ' по заявке' END;
  END IF;

  v_history := COALESCE(v_req.status_history, '[]'::jsonb) || jsonb_build_array(
    jsonb_build_object(
      'status', v_next_status,
      'changedAt', to_char(v_now AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'note', v_note
    )
  );

  UPDATE public.requests
  SET status = v_next_status,
      status_updated_at = v_now,
      status_history = v_history
  WHERE user_id = v_approval.owner_id AND id = v_approval.request_id;

  INSERT INTO public.app_notifications (
    user_id,
    actor_email,
    type,
    request_id,
    request_owner_id,
    title,
    body
  )
  VALUES (
    v_approval.owner_id,
    COALESCE(v_approver_email, v_approval.approver_email),
    v_notif_type,
    v_approval.request_id,
    v_approval.owner_id,
    v_notif_title,
    v_notif_body
  )
  RETURNING id INTO v_notification_id;

  RETURN jsonb_build_object(
    'approvalId', p_approval_id,
    'ownerId', v_approval.owner_id,
    'notificationId', v_notification_id,
    'requestTitle', v_req.title,
    'decision', p_decision
  );
END;
$$;

REVOKE ALL ON FUNCTION public.decide_request_approval(UUID, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.decide_request_approval(UUID, TEXT, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
