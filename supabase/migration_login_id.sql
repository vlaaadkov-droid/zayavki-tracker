-- Миграция: индивидуальный логин (Login ID) при регистрации/в профиле
-- и выбор способа отправки на согласование («По логину» или «По email»).

-- 1. Таблица профилей пользователей (изолирована от user_settings с ключами Алисы AI)
CREATE TABLE IF NOT EXISTS public.user_profiles (
  user_id    UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  login_id   TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT user_profiles_login_id_format CHECK (login_id ~ '^[a-z0-9][a-z0-9._-]{2,31}$')
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_profiles_login_id_lower
  ON public.user_profiles (lower(login_id));

ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.user_profiles FROM anon;
GRANT SELECT, INSERT, UPDATE ON TABLE public.user_profiles TO authenticated;

DROP POLICY IF EXISTS "users_manage_own_profile" ON public.user_profiles;
CREATE POLICY "users_manage_own_profile" ON public.user_profiles
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 2. Триггер автоматического сохранения login_id при регистрации нового пользователя
CREATE OR REPLACE FUNCTION public.handle_new_user_profile()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_login TEXT;
BEGIN
  v_login := lower(trim(ltrim(COALESCE(NEW.raw_user_meta_data->>'login_id', ''), '@')));
  IF v_login ~ '^[a-z0-9][a-z0-9._-]{2,31}$' THEN
    INSERT INTO public.user_profiles (user_id, login_id)
    VALUES (NEW.id, v_login)
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created_profile ON auth.users;
CREATE TRIGGER on_auth_user_created_profile
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user_profile();

-- 3. RPC: проверка доступности логина при регистрации (без раскрытия чужих email/данных)
CREATE OR REPLACE FUNCTION public.check_login_id_available(p_login_id TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_login TEXT := lower(trim(ltrim(COALESCE(p_login_id, ''), '@')));
BEGIN
  IF v_login !~ '^[a-z0-9][a-z0-9._-]{2,31}$' THEN
    RETURN FALSE;
  END IF;

  RETURN NOT EXISTS (
    SELECT 1
    FROM public.user_profiles
    WHERE lower(login_id) = v_login
  );
END;
$$;

REVOKE ALL ON FUNCTION public.check_login_id_available(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_login_id_available(TEXT) TO anon, authenticated;

-- 4. Расширяем таблицу request_approvals для адресации по логину и по email
ALTER TABLE public.request_approvals
  ADD COLUMN IF NOT EXISTS owner_login TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS approver_login TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS approver_key TEXT NOT NULL DEFAULT '';

ALTER TABLE public.request_approvals
  ALTER COLUMN approver_email SET DEFAULT '';

UPDATE public.request_approvals
SET approver_key = 'email:' || lower(approver_email)
WHERE approver_key = '' AND approver_email <> '';

UPDATE public.request_approvals
SET approver_key = 'id:' || id::text
WHERE approver_key = '';

ALTER TABLE public.request_approvals
  DROP CONSTRAINT IF EXISTS request_approvals_owner_id_request_id_approver_email_key;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'request_approvals_owner_req_key_uniq'
      AND conrelid = 'public.request_approvals'::regclass
  ) THEN
    ALTER TABLE public.request_approvals
      ADD CONSTRAINT request_approvals_owner_req_key_uniq
      UNIQUE (owner_id, request_id, approver_key);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_request_approvals_login
  ON public.request_approvals (lower(approver_login));

-- 5. RPC: привязка входящих согласований после входа/регистрации по email и по login_id
CREATE OR REPLACE FUNCTION public.claim_pending_approvals()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_email TEXT := '';
  v_login TEXT := '';
  v_rec RECORD;
  v_req_title TEXT;
  v_sender_label TEXT;
  v_count INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN
    RETURN 0;
  END IF;

  SELECT COALESCE(lower(email), '') INTO v_email
  FROM auth.users
  WHERE id = v_uid;

  SELECT COALESCE(lower(login_id), '') INTO v_login
  FROM public.user_profiles
  WHERE user_id = v_uid;

  IF v_email = '' AND v_login = '' THEN
    RETURN 0;
  END IF;

  FOR v_rec IN
    UPDATE public.request_approvals ra
    SET approver_id = v_uid,
        approver_email = CASE
          WHEN COALESCE(ra.approver_email, '') = '' THEN v_email
          ELSE ra.approver_email
        END,
        approver_login = CASE
          WHEN COALESCE(ra.approver_login, '') = '' THEN v_login
          ELSE ra.approver_login
        END
    WHERE ra.approver_id IS NULL
      AND (
        (v_email <> '' AND COALESCE(ra.approver_email, '') <> '' AND lower(ra.approver_email) = v_email)
        OR (v_login <> '' AND COALESCE(ra.approver_login, '') <> '' AND lower(ra.approver_login) = v_login)
      )
    RETURNING ra.id, ra.owner_id, ra.request_id, ra.owner_email, ra.owner_login, ra.request_comment
  LOOP
    v_count := v_count + 1;
    SELECT title INTO v_req_title
    FROM public.requests
    WHERE user_id = v_rec.owner_id AND id = v_rec.request_id;

    v_sender_label := CASE
      WHEN COALESCE(v_rec.owner_login, '') <> '' THEN '@' || v_rec.owner_login
      ELSE COALESCE(NULLIF(v_rec.owner_email, ''), 'сотрудника')
    END;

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
      v_sender_label,
      'approval_requested',
      v_rec.request_id,
      v_rec.owner_id,
      'Заявка на согласование: ' || COALESCE(v_req_title, v_rec.request_id),
      CASE
        WHEN COALESCE(v_rec.request_comment, '') <> '' THEN
          'От ' || v_sender_label || ': ' || v_rec.request_comment
        ELSE 'От ' || v_sender_label || ' · откройте вкладку «Согласование»'
      END
    );
  END LOOP;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_pending_approvals() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_pending_approvals() TO authenticated;

-- 6. RPC: установка или изменение собственного Login ID (и привязка ожидающих заявок)
CREATE OR REPLACE FUNCTION public.set_my_login_id(p_login_id TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_login TEXT := lower(trim(ltrim(COALESCE(p_login_id, ''), '@')));
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Требуется вход в аккаунт';
  END IF;

  IF v_login !~ '^[a-z0-9][a-z0-9._-]{2,31}$' THEN
    RAISE EXCEPTION 'Логин должен содержать 3–32 символа (латиница a–z, цифры 0–9, точка, _ или -) и начинаться с буквы или цифры';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.user_profiles
    WHERE lower(login_id) = v_login AND user_id <> v_uid
  ) THEN
    RAISE EXCEPTION 'Этот логин уже занят — выберите другой';
  END IF;

  INSERT INTO public.user_profiles (user_id, login_id, updated_at)
  VALUES (v_uid, v_login, now())
  ON CONFLICT (user_id) DO UPDATE
  SET login_id = EXCLUDED.login_id,
      updated_at = now();

  PERFORM public.claim_pending_approvals();

  RETURN v_login;
END;
$$;

REVOKE ALL ON FUNCTION public.set_my_login_id(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_my_login_id(TEXT) TO authenticated;

-- 7. RPC: отправка заявки на согласование по логину ИЛИ по email
DROP FUNCTION IF EXISTS public.send_request_for_approval(TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.send_request_for_approval(TEXT, TEXT, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.send_request_for_approval(
  p_request_id TEXT,
  p_approver_email TEXT,
  p_comment TEXT DEFAULT '',
  p_target_type TEXT DEFAULT 'auto'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_owner_email TEXT := '';
  v_owner_login TEXT := '';
  v_raw_target TEXT := trim(COALESCE(p_approver_email, ''));
  v_mode TEXT := lower(trim(COALESCE(p_target_type, 'auto')));
  v_approver_email TEXT := '';
  v_approver_login TEXT := '';
  v_approver_key TEXT := '';
  v_target_label TEXT := '';
  v_sender_label TEXT := '';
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

  IF v_mode NOT IN ('auto', 'login', 'email') THEN
    v_mode := 'auto';
  END IF;

  IF v_mode = 'auto' THEN
    IF position('@' IN ltrim(v_raw_target, '@')) > 1 THEN
      v_mode := 'email';
    ELSE
      v_mode := 'login';
    END IF;
  END IF;

  SELECT COALESCE(lower(email), '') INTO v_owner_email
  FROM auth.users
  WHERE id = v_uid;

  SELECT COALESCE(lower(login_id), '') INTO v_owner_login
  FROM public.user_profiles
  WHERE user_id = v_uid;

  IF v_mode = 'login' THEN
    v_approver_login := lower(trim(ltrim(v_raw_target, '@')));
    IF v_approver_login !~ '^[a-z0-9][a-z0-9._-]{2,31}$' THEN
      RAISE EXCEPTION 'Укажите корректный логин руководителя (3–32 символа: латиница, цифры, ., _, -)';
    END IF;

    IF v_owner_login <> '' AND v_approver_login = v_owner_login THEN
      RAISE EXCEPTION 'Нельзя отправить заявку на согласование самому себе';
    END IF;

    SELECT user_id INTO v_approver_id
    FROM public.user_profiles
    WHERE lower(login_id) = v_approver_login
    LIMIT 1;

    IF v_approver_id IS NOT NULL THEN
      IF v_approver_id = v_uid THEN
        RAISE EXCEPTION 'Нельзя отправить заявку на согласование самому себе';
      END IF;
      SELECT COALESCE(lower(email), '') INTO v_approver_email
      FROM auth.users
      WHERE id = v_approver_id;
    END IF;

    v_approver_key := 'login:' || v_approver_login;
    v_target_label := '@' || v_approver_login;
  ELSE
    v_approver_email := lower(v_raw_target);
    IF v_approver_email = '' OR position('@' IN v_approver_email) = 0 THEN
      RAISE EXCEPTION 'Укажите корректный email руководителя';
    END IF;

    IF v_owner_email <> '' AND v_approver_email = v_owner_email THEN
      RAISE EXCEPTION 'Нельзя отправить заявку на согласование самому себе';
    END IF;

    SELECT id INTO v_approver_id
    FROM auth.users
    WHERE lower(email) = v_approver_email
    LIMIT 1;

    IF v_approver_id IS NOT NULL THEN
      IF v_approver_id = v_uid THEN
        RAISE EXCEPTION 'Нельзя отправить заявку на согласование самому себе';
      END IF;
      SELECT COALESCE(lower(login_id), '') INTO v_approver_login
      FROM public.user_profiles
      WHERE user_id = v_approver_id;
    END IF;

    v_approver_key := 'email:' || v_approver_email;
    v_target_label := v_approver_email;
  END IF;

  SELECT * INTO v_req
  FROM public.requests
  WHERE user_id = v_uid AND id = p_request_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Заявка не найдена';
  END IF;

  v_history := COALESCE(v_req.status_history, '[]'::jsonb);
  IF v_req.status <> 'waiting_approval' THEN
    v_history := v_history || jsonb_build_array(
      jsonb_build_object(
        'status', 'waiting_approval',
        'changedAt', to_char(v_now AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'note', 'Отправлено на согласование (' || v_target_label || ')'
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
    owner_login,
    approver_id,
    approver_email,
    approver_login,
    approver_key,
    status,
    request_comment,
    decision_comment,
    created_at,
    decided_at
  )
  VALUES (
    v_uid,
    p_request_id,
    v_owner_email,
    v_owner_login,
    v_approver_id,
    v_approver_email,
    v_approver_login,
    v_approver_key,
    'pending',
    v_comment,
    '',
    v_now,
    NULL
  )
  ON CONFLICT (owner_id, request_id, approver_key) DO UPDATE
  SET approver_id = EXCLUDED.approver_id,
      owner_email = EXCLUDED.owner_email,
      owner_login = EXCLUDED.owner_login,
      approver_email = EXCLUDED.approver_email,
      approver_login = EXCLUDED.approver_login,
      status = 'pending',
      request_comment = EXCLUDED.request_comment,
      decision_comment = '',
      created_at = v_now,
      decided_at = NULL
  RETURNING id INTO v_approval_id;

  v_sender_label := CASE
    WHEN v_owner_login <> '' THEN '@' || v_owner_login
    ELSE COALESCE(NULLIF(v_owner_email, ''), 'сотрудника')
  END;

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
      v_sender_label,
      'approval_requested',
      p_request_id,
      v_uid,
      'Заявка на согласование: ' || v_req.title,
      CASE
        WHEN v_comment <> '' THEN 'От ' || v_sender_label || ': ' || v_comment
        ELSE 'От ' || v_sender_label || ' · откройте вкладку «Согласование»'
      END
    )
    RETURNING id INTO v_notification_id;
  END IF;

  RETURN jsonb_build_object(
    'approvalId', v_approval_id,
    'approverId', v_approver_id,
    'approverRegistered', v_approver_id IS NOT NULL,
    'approverLogin', NULLIF(v_approver_login, ''),
    'approverEmail', NULLIF(v_approver_email, ''),
    'notificationId', v_notification_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.send_request_for_approval(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.send_request_for_approval(TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- 8. RPC: решение руководителя с отображением @login (или email) в истории и уведомлении автору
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
  v_approver_login TEXT := '';
  v_actor_label TEXT := '';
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

  SELECT COALESCE(lower(email), '') INTO v_approver_email
  FROM auth.users
  WHERE id = v_uid;

  SELECT COALESCE(lower(login_id), '') INTO v_approver_login
  FROM public.user_profiles
  WHERE user_id = v_uid;

  v_actor_label := CASE
    WHEN v_approver_login <> '' THEN '@' || v_approver_login
    ELSE COALESCE(NULLIF(v_approver_email, ''), NULLIF(v_approval.approver_email, ''), 'руководитель')
  END;

  SELECT * INTO v_req
  FROM public.requests
  WHERE user_id = v_approval.owner_id AND id = v_approval.request_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Исходная заявка не найдена';
  END IF;

  UPDATE public.request_approvals
  SET status = p_decision,
      decision_comment = v_comment,
      decided_at = v_now,
      approver_login = CASE
        WHEN COALESCE(approver_login, '') = '' THEN v_approver_login
        ELSE approver_login
      END
  WHERE id = p_approval_id;

  IF p_decision = 'approved' THEN
    v_next_status := 'in_delivery';
    v_note := 'Согласовано руководителем (' || v_actor_label || ')'
      || CASE WHEN v_comment <> '' THEN ': ' || v_comment ELSE '' END;
    v_notif_type := 'approval_approved';
    v_notif_title := 'Заявка согласована: ' || v_req.title;
    v_notif_body := v_actor_label || ' согласовал(а) заявку'
      || CASE WHEN v_comment <> '' THEN ' · ' || v_comment ELSE ' — статус переведён в «Согласовано / В пути»' END;
  ELSE
    v_next_status := 'waiting_approval';
    v_note := 'Замечания руководителя (' || v_actor_label || ')'
      || CASE WHEN v_comment <> '' THEN ': ' || v_comment ELSE '' END;
    v_notif_type := 'approval_changes_requested';
    v_notif_title := 'Нужна доработка: ' || v_req.title;
    v_notif_body := v_actor_label || ' оставил(а) комментарий'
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
    v_actor_label,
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
