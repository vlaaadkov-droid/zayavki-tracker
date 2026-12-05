-- Миграция Этапа 1: командная работа втроём (живые комментарии и лента событий,
-- прямое согласование из карточки заявки, права чтения согласований и удаления файлов коллегами,
-- общий корпоративный каталог позиций и автоуведомления).
-- Скрипт идемпотентный: безопасно выполнять повторно.

-- 1. Таблица комментариев и системной ленты событий заявки
CREATE TABLE IF NOT EXISTS public.request_comments (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_owner_id UUID NOT NULL,
  request_id       TEXT NOT NULL,
  org_id           UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  author_id        UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  author_name      TEXT NOT NULL DEFAULT '',
  author_role      TEXT NOT NULL DEFAULT '',
  kind             TEXT NOT NULL DEFAULT 'comment' CHECK (kind IN ('comment', 'system')),
  body             TEXT NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT request_comments_request_fkey
    FOREIGN KEY (request_owner_id, request_id)
    REFERENCES public.requests(user_id, id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_request_comments_req_created
  ON public.request_comments(request_owner_id, request_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_request_comments_org_id
  ON public.request_comments(org_id);

ALTER TABLE public.request_comments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.request_comments FROM anon;
GRANT SELECT, INSERT, DELETE ON TABLE public.request_comments TO authenticated;

DROP POLICY IF EXISTS "org_members_read_request_comments" ON public.request_comments;
CREATE POLICY "org_members_read_request_comments" ON public.request_comments
  FOR SELECT TO authenticated
  USING (
    request_owner_id = auth.uid()
    OR public.can_read_org_request_by_key(request_owner_id, request_id)
  );

DROP POLICY IF EXISTS "org_members_insert_request_comments" ON public.request_comments;
CREATE POLICY "org_members_insert_request_comments" ON public.request_comments
  FOR INSERT TO authenticated
  WITH CHECK (
    author_id = auth.uid()
    AND (
      request_owner_id = auth.uid()
      OR public.can_edit_org_request_by_key(request_owner_id, request_id)
    )
  );

DROP POLICY IF EXISTS "org_members_delete_request_comments" ON public.request_comments;
CREATE POLICY "org_members_delete_request_comments" ON public.request_comments
  FOR DELETE TO authenticated
  USING (
    author_id = auth.uid()
    OR (org_id IS NOT NULL AND public.is_org_admin(org_id))
  );

-- 2. Коллеги компании видят статус согласования заявок компании
DROP POLICY IF EXISTS "org_members_read_approvals" ON public.request_approvals;
CREATE POLICY "org_members_read_approvals" ON public.request_approvals
  FOR SELECT TO authenticated
  USING (public.can_read_org_request_by_key(owner_id, request_id));

-- 3. Коллеги компании с правом редактирования заявки могут удалять/заменять файлы счёта в Storage
DROP POLICY IF EXISTS "org_members_delete_files" ON storage.objects;
CREATE POLICY "org_members_delete_files" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'invoices'
    AND CASE
      WHEN (storage.foldername(name))[1] ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      THEN public.can_edit_org_request_by_key(
        ((storage.foldername(name))[1])::uuid,
        (storage.foldername(name))[2]
      )
      ELSE FALSE
    END
  );

-- 4. Общий корпоративный каталог позиций (org_id)
ALTER TABLE public.catalog_items
  ADD COLUMN IF NOT EXISTS org_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_catalog_items_org_id
  ON public.catalog_items(org_id);

ALTER TABLE public.catalog_items
  DROP CONSTRAINT IF EXISTS catalog_items_user_dedupe_key;

CREATE UNIQUE INDEX IF NOT EXISTS idx_catalog_items_personal_dedupe
  ON public.catalog_items (user_id, dedupe_key)
  WHERE org_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_catalog_items_org_dedupe
  ON public.catalog_items (org_id, dedupe_key)
  WHERE org_id IS NOT NULL;

DROP POLICY IF EXISTS "org_members_manage_catalog_items" ON public.catalog_items;
CREATE POLICY "org_members_manage_catalog_items" ON public.catalog_items
  FOR ALL TO authenticated
  USING (org_id IS NOT NULL AND public.is_org_member(org_id))
  WITH CHECK (org_id IS NOT NULL AND public.is_org_member(org_id));

-- Переносим личные позиции каталога владельца vlaaadkov@gmail.com (@vladkov) в ООО "Агрофирма Липецк"
DO $$
DECLARE
  v_uid UUID;
  v_org_id UUID;
BEGIN
  SELECT au.id INTO v_uid
  FROM auth.users au
  WHERE lower(au.email) = 'vlaaadkov@gmail.com'
  LIMIT 1;

  IF v_uid IS NULL THEN
    SELECT up.user_id INTO v_uid
    FROM public.user_profiles up
    WHERE lower(up.login_id) = 'vladkov'
    LIMIT 1;
  END IF;

  SELECT o.id INTO v_org_id
  FROM public.organizations o
  WHERE o.name = 'ООО "Агрофирма Липецк"'
     OR lower(o.name) LIKE '%агрофирма%липецк%'
  ORDER BY (o.name = 'ООО "Агрофирма Липецк"') DESC, o.created_at ASC
  LIMIT 1;

  IF v_uid IS NOT NULL AND v_org_id IS NOT NULL THEN
    UPDATE public.catalog_items c
    SET org_id = v_org_id
    WHERE c.user_id = v_uid
      AND c.org_id IS NULL
      AND NOT EXISTS (
        SELECT 1
        FROM public.catalog_items existing
        WHERE existing.org_id = v_org_id
          AND existing.dedupe_key = c.dedupe_key
      );
  END IF;
END $$;

-- 5. RPC: добавление комментария / системной записи в ленту заявки + уведомления коллегам
CREATE OR REPLACE FUNCTION public.add_request_comment(
  p_request_owner_id UUID,
  p_request_id TEXT,
  p_body TEXT,
  p_kind TEXT DEFAULT 'comment'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_body TEXT := trim(COALESCE(p_body, ''));
  v_kind TEXT := CASE WHEN p_kind = 'system' THEN 'system' ELSE 'comment' END;
  v_req public.requests%ROWTYPE;
  v_author_name TEXT := '';
  v_author_role TEXT := '';
  v_comment_row public.request_comments%ROWTYPE;
  v_notif_ids UUID[] := ARRAY[]::UUID[];
  v_notif_id UUID;
  v_recipient_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Требуется вход в аккаунт';
  END IF;

  IF v_body = '' THEN
    RAISE EXCEPTION 'Введите текст комментария';
  END IF;

  SELECT * INTO v_req
  FROM public.requests r
  WHERE r.user_id = p_request_owner_id AND r.id = p_request_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Заявка не найдена';
  END IF;

  IF v_req.user_id <> v_uid
     AND NOT public.can_edit_org_request(v_req.org_id, v_req.user_id, v_req.site_id) THEN
    RAISE EXCEPTION 'Нет прав для комментирования этой заявки';
  END IF;

  IF v_req.org_id IS NOT NULL THEN
    SELECT COALESCE(NULLIF(trim(m.full_name), ''), ''), COALESCE(m.role, '')
    INTO v_author_name, v_author_role
    FROM public.organization_members m
    WHERE m.org_id = v_req.org_id AND m.user_id = v_uid AND m.is_active = true
    LIMIT 1;
  END IF;

  IF COALESCE(v_author_name, '') = '' THEN
    SELECT COALESCE(
      NULLIF('@' || NULLIF(trim(up.login_id), ''), '@'),
      NULLIF(split_part(au.email, '@', 1), ''),
      'Участник'
    )
    INTO v_author_name
    FROM auth.users au
    LEFT JOIN public.user_profiles up ON up.user_id = au.id
    WHERE au.id = v_uid;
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
    COALESCE(v_author_name, 'Участник'),
    COALESCE(v_author_role, ''),
    v_kind,
    v_body
  )
  RETURNING * INTO v_comment_row;

  IF v_kind = 'comment' AND v_req.org_id IS NOT NULL THEN
    FOR v_recipient_id IN
      SELECT DISTINCT recipient_id
      FROM (
        SELECT v_req.user_id AS recipient_id
        UNION ALL
        SELECT v_req.assigned_buyer_id AS recipient_id WHERE v_req.assigned_buyer_id IS NOT NULL
        UNION ALL
        SELECT m.user_id AS recipient_id
        FROM public.organization_members m
        WHERE m.org_id = v_req.org_id
          AND m.is_active = true
          AND m.role IN ('director', 'admin')
      ) recipients
      WHERE recipient_id IS NOT NULL
        AND recipient_id <> v_uid
    LOOP
      INSERT INTO public.app_notifications (
        user_id, actor_email, type, request_id, request_owner_id, title, body
      )
      VALUES (
        v_recipient_id,
        v_author_name,
        'request_comment',
        v_req.id,
        v_req.user_id,
        'Комментарий к заявке: ' || v_req.title,
        v_author_name || ': ' || left(v_body, 180)
      )
      RETURNING id INTO v_notif_id;

      v_notif_ids := array_append(v_notif_ids, v_notif_id);
    END LOOP;
  END IF;

  RETURN jsonb_build_object(
    'comment', jsonb_build_object(
      'id', v_comment_row.id,
      'requestOwnerId', v_comment_row.request_owner_id,
      'requestId', v_comment_row.request_id,
      'orgId', v_comment_row.org_id,
      'authorId', v_comment_row.author_id,
      'authorName', v_comment_row.author_name,
      'authorRole', NULLIF(v_comment_row.author_role, ''),
      'kind', v_comment_row.kind,
      'body', v_comment_row.body,
      'createdAt', v_comment_row.created_at
    ),
    'notificationIds', to_jsonb(v_notif_ids)
  );
END;
$$;

-- 6. RPC: уведомления о ключевых событиях заявки в компании (создана заявка / загружен счёт)
CREATE OR REPLACE FUNCTION public.notify_org_request_event(
  p_request_owner_id UUID,
  p_request_id TEXT,
  p_event_type TEXT,
  p_details TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_event TEXT := trim(COALESCE(p_event_type, ''));
  v_details TEXT := trim(COALESCE(p_details, ''));
  v_req public.requests%ROWTYPE;
  v_actor_name TEXT := '';
  v_actor_role TEXT := '';
  v_notif_ids UUID[] := ARRAY[]::UUID[];
  v_notif_id UUID;
  v_recipient_id UUID;
  v_title TEXT;
  v_body TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Требуется вход в аккаунт';
  END IF;

  IF v_event NOT IN ('request_created', 'invoice_uploaded') THEN
    RAISE EXCEPTION 'Неизвестный тип события';
  END IF;

  SELECT * INTO v_req
  FROM public.requests r
  WHERE r.user_id = p_request_owner_id AND r.id = p_request_id;

  IF NOT FOUND OR v_req.org_id IS NULL THEN
    RETURN jsonb_build_object('notificationIds', '[]'::jsonb);
  END IF;

  IF v_req.user_id <> v_uid
     AND NOT public.can_edit_org_request(v_req.org_id, v_req.user_id, v_req.site_id) THEN
    RAISE EXCEPTION 'Нет прав на заявку';
  END IF;

  SELECT COALESCE(NULLIF(trim(m.full_name), ''), ''), COALESCE(m.role, '')
  INTO v_actor_name, v_actor_role
  FROM public.organization_members m
  WHERE m.org_id = v_req.org_id AND m.user_id = v_uid AND m.is_active = true
  LIMIT 1;

  IF COALESCE(v_actor_name, '') = '' THEN
    SELECT COALESCE(
      NULLIF('@' || NULLIF(trim(up.login_id), ''), '@'),
      NULLIF(split_part(au.email, '@', 1), ''),
      'Коллега'
    )
    INTO v_actor_name
    FROM auth.users au
    LEFT JOIN public.user_profiles up ON up.user_id = au.id
    WHERE au.id = v_uid;
  END IF;

  IF v_event = 'request_created' THEN
    v_title := 'Новая заявка в работу: ' || v_req.title;
    v_body := v_actor_name || ' создал(а) заявку ' || v_req.id
      || CASE WHEN v_details <> '' THEN ' · ' || v_details ELSE '' END;

    INSERT INTO public.request_comments (
      request_owner_id, request_id, org_id, author_id, author_name, author_role, kind, body
    )
    VALUES (
      v_req.user_id,
      v_req.id,
      v_req.org_id,
      v_uid,
      v_actor_name,
      v_actor_role,
      'system',
      'Заявка создана' || CASE WHEN v_details <> '' THEN ': ' || v_details ELSE '' END
    );

    FOR v_recipient_id IN
      SELECT DISTINCT recipient_id
      FROM (
        SELECT v_req.assigned_buyer_id AS recipient_id WHERE v_req.assigned_buyer_id IS NOT NULL
        UNION ALL
        SELECT m.user_id AS recipient_id
        FROM public.organization_members m
        WHERE v_req.assigned_buyer_id IS NULL
          AND m.org_id = v_req.org_id
          AND m.is_active = true
          AND m.role = 'buyer'
      ) t
      WHERE recipient_id IS NOT NULL
        AND recipient_id <> v_uid
    LOOP
      INSERT INTO public.app_notifications (
        user_id, actor_email, type, request_id, request_owner_id, title, body
      )
      VALUES (
        v_recipient_id,
        v_actor_name,
        v_event,
        v_req.id,
        v_req.user_id,
        v_title,
        v_body
      )
      RETURNING id INTO v_notif_id;

      v_notif_ids := array_append(v_notif_ids, v_notif_id);
    END LOOP;
  ELSE
    v_title := 'Загружен счёт: ' || v_req.title;
    v_body := v_actor_name || ' прикрепил(а) счёт'
      || CASE WHEN v_details <> '' THEN ' (' || v_details || ')' ELSE '' END;

    INSERT INTO public.request_comments (
      request_owner_id, request_id, org_id, author_id, author_name, author_role, kind, body
    )
    VALUES (
      v_req.user_id,
      v_req.id,
      v_req.org_id,
      v_uid,
      v_actor_name,
      v_actor_role,
      'system',
      'Прикреплён счёт' || CASE WHEN v_details <> '' THEN ' (' || v_details || ')' ELSE '' END
    );

    FOR v_recipient_id IN
      SELECT DISTINCT recipient_id
      FROM (
        SELECT v_req.user_id AS recipient_id
        UNION ALL
        SELECT m.user_id AS recipient_id
        FROM public.organization_members m
        WHERE m.org_id = v_req.org_id
          AND m.is_active = true
          AND m.role IN ('director', 'admin')
      ) t
      WHERE recipient_id IS NOT NULL
        AND recipient_id <> v_uid
    LOOP
      INSERT INTO public.app_notifications (
        user_id, actor_email, type, request_id, request_owner_id, title, body
      )
      VALUES (
        v_recipient_id,
        v_actor_name,
        v_event,
        v_req.id,
        v_req.user_id,
        v_title,
        v_body
      )
      RETURNING id INTO v_notif_id;

      v_notif_ids := array_append(v_notif_ids, v_notif_id);
    END LOOP;
  END IF;

  RETURN jsonb_build_object('notificationIds', to_jsonb(v_notif_ids));
END;
$$;

-- 7. RPC: прямое согласование или возврат заявки руководителем/админом компании из карточки
CREATE OR REPLACE FUNCTION public.decide_org_request_directly(
  p_request_owner_id UUID,
  p_request_id TEXT,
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
  v_decision TEXT := trim(COALESCE(p_decision, ''));
  v_comment TEXT := trim(COALESCE(p_comment, ''));
  v_now TIMESTAMPTZ := now();
  v_req public.requests%ROWTYPE;
  v_member_role TEXT := '';
  v_member_name TEXT := '';
  v_approver_email TEXT := '';
  v_approver_login TEXT := '';
  v_owner_email TEXT := '';
  v_owner_login TEXT := '';
  v_approver_key TEXT := '';
  v_actor_label TEXT := '';
  v_approval_id UUID;
  v_next_status TEXT;
  v_note TEXT;
  v_history JSONB;
  v_notif_type TEXT;
  v_notif_title TEXT;
  v_notif_body TEXT;
  v_notif_ids UUID[] := ARRAY[]::UUID[];
  v_notif_id UUID;
  v_recipient_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Требуется вход в аккаунт';
  END IF;

  IF v_decision NOT IN ('approved', 'changes_requested') THEN
    RAISE EXCEPTION 'Некорректное решение по согласованию';
  END IF;

  SELECT * INTO v_req
  FROM public.requests r
  WHERE r.user_id = p_request_owner_id AND r.id = p_request_id;

  IF NOT FOUND OR v_req.org_id IS NULL THEN
    RAISE EXCEPTION 'Заявка компании не найдена';
  END IF;

  SELECT COALESCE(m.role, ''), COALESCE(NULLIF(trim(m.full_name), ''), '')
  INTO v_member_role, v_member_name
  FROM public.organization_members m
  WHERE m.org_id = v_req.org_id AND m.user_id = v_uid AND m.is_active = true
  LIMIT 1;

  IF v_member_role NOT IN ('director', 'admin') THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.request_approvals ra
      WHERE ra.owner_id = v_req.user_id
        AND ra.request_id = v_req.id
        AND ra.approver_id = v_uid
    ) THEN
      RAISE EXCEPTION 'Согласовывать заявки может только руководитель или администратор компании';
    END IF;
  END IF;

  SELECT COALESCE(lower(email), '') INTO v_approver_email FROM auth.users WHERE id = v_uid;
  SELECT COALESCE(lower(login_id), '') INTO v_approver_login FROM public.user_profiles WHERE user_id = v_uid;

  SELECT COALESCE(lower(email), '') INTO v_owner_email FROM auth.users WHERE id = v_req.user_id;
  SELECT COALESCE(lower(login_id), '') INTO v_owner_login FROM public.user_profiles WHERE user_id = v_req.user_id;

  v_approver_key := CASE
    WHEN v_approver_login <> '' THEN 'login:' || v_approver_login
    WHEN v_approver_email <> '' THEN 'email:' || v_approver_email
    ELSE 'uid:' || v_uid::text
  END;

  v_actor_label := COALESCE(
    NULLIF(v_member_name, ''),
    CASE WHEN v_approver_login <> '' THEN '@' || v_approver_login ELSE NULL END,
    NULLIF(v_approver_email, ''),
    'Руководитель'
  );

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
    v_req.user_id,
    v_req.id,
    v_owner_email,
    v_owner_login,
    v_uid,
    v_approver_email,
    v_approver_login,
    v_approver_key,
    v_decision,
    '',
    v_comment,
    v_now,
    v_now
  )
  ON CONFLICT (owner_id, request_id, approver_key) DO UPDATE
  SET approver_id = EXCLUDED.approver_id,
      status = EXCLUDED.status,
      decision_comment = EXCLUDED.decision_comment,
      decided_at = v_now
  RETURNING id INTO v_approval_id;

  -- Закрываем возможные прежние pending-записи по этой заявке, чтобы не висели во входящих
  UPDATE public.request_approvals
  SET status = v_decision,
      decision_comment = CASE
        WHEN decision_comment = '' THEN v_comment
        ELSE decision_comment
      END,
      decided_at = v_now
  WHERE owner_id = v_req.user_id
    AND request_id = v_req.id
    AND status = 'pending'
    AND id <> v_approval_id;

  IF v_decision = 'approved' THEN
    v_next_status := 'in_delivery';
    v_note := 'Согласовано (' || v_actor_label || ')'
      || CASE WHEN v_comment <> '' THEN ': ' || v_comment ELSE '' END;
    v_notif_type := 'approval_approved';
    v_notif_title := 'Заявка согласована: ' || v_req.title;
    v_notif_body := v_actor_label || ' согласовал(а) оплату/закупку'
      || CASE WHEN v_comment <> '' THEN ' · ' || v_comment ELSE ' — переведена в статус «Согласовано / В пути»' END;
  ELSE
    v_next_status := 'waiting_approval';
    v_note := 'Возвращено на доработку (' || v_actor_label || ')'
      || CASE WHEN v_comment <> '' THEN ': ' || v_comment ELSE '' END;
    v_notif_type := 'approval_changes_requested';
    v_notif_title := 'Нужна доработка: ' || v_req.title;
    v_notif_body := v_actor_label || ' вернул(а) заявку на доработку'
      || CASE WHEN v_comment <> '' THEN ': ' || v_comment ELSE '' END;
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
  WHERE user_id = v_req.user_id AND id = v_req.id;

  INSERT INTO public.request_comments (
    request_owner_id, request_id, org_id, author_id, author_name, author_role, kind, body
  )
  VALUES (
    v_req.user_id,
    v_req.id,
    v_req.org_id,
    v_uid,
    v_actor_label,
    v_member_role,
    'system',
    v_note
  );

  FOR v_recipient_id IN
    SELECT DISTINCT recipient_id
    FROM (
      SELECT v_req.user_id AS recipient_id
      UNION ALL
      SELECT v_req.assigned_buyer_id AS recipient_id WHERE v_req.assigned_buyer_id IS NOT NULL
      UNION ALL
      SELECT m.user_id AS recipient_id
      FROM public.organization_members m
      WHERE v_req.assigned_buyer_id IS NULL
        AND m.org_id = v_req.org_id
        AND m.is_active = true
        AND m.role = 'buyer'
    ) t
    WHERE recipient_id IS NOT NULL
      AND recipient_id <> v_uid
  LOOP
    INSERT INTO public.app_notifications (
      user_id, actor_email, type, request_id, request_owner_id, title, body
    )
    VALUES (
      v_recipient_id,
      v_actor_label,
      v_notif_type,
      v_req.id,
      v_req.user_id,
      v_notif_title,
      v_notif_body
    )
    RETURNING id INTO v_notif_id;

    v_notif_ids := array_append(v_notif_ids, v_notif_id);
  END LOOP;

  RETURN jsonb_build_object(
    'approvalId', v_approval_id,
    'notificationIds', to_jsonb(v_notif_ids),
    'requestTitle', v_req.title,
    'decision', v_decision
  );
END;
$$;

REVOKE ALL ON FUNCTION public.add_request_comment(UUID, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.notify_org_request_event(UUID, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.decide_org_request_directly(UUID, TEXT, TEXT, TEXT) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.add_request_comment(UUID, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.notify_org_request_event(UUID, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decide_org_request_directly(UUID, TEXT, TEXT, TEXT) TO authenticated;

-- 8. Включаем Supabase Realtime для заявок, счетов и комментариев (если публикация существует)
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.requests;
EXCEPTION
  WHEN duplicate_object OR undefined_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.request_invoices;
EXCEPTION
  WHEN duplicate_object OR undefined_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.request_comments;
EXCEPTION
  WHEN duplicate_object OR undefined_object THEN NULL;
END $$;

NOTIFY pgrst, 'reload schema';
