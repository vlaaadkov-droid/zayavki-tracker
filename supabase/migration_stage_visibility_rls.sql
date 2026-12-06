-- Идемпотентная миграция: поэтапная видимость заявок по ролям (RLS) и защита уведомлений от черновиков.
-- Безопасна к повторному применению; не удаляет таблицы или пользовательские данные.

CREATE OR REPLACE FUNCTION public.can_read_org_request_with_status(
  p_org_id UUID,
  p_owner_id UUID,
  p_site_id UUID,
  p_status TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_role TEXT;
  v_member_site UUID;
BEGIN
  IF p_org_id IS NULL OR v_uid IS NULL THEN
    RETURN FALSE;
  END IF;

  SELECT m.role, m.site_id INTO v_role, v_member_site
  FROM public.organization_members m
  WHERE m.org_id = p_org_id
    AND m.user_id = v_uid
    AND m.is_active = true
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  -- Автор заявки всегда видит свою заявку на любом этапе (включая черновик)
  IF p_owner_id = v_uid THEN
    RETURN TRUE;
  END IF;

  -- Черновик не видит никто из коллег, пока автор не отправит заявку
  IF COALESCE(p_status, 'draft') = 'draft' THEN
    RETURN FALSE;
  END IF;

  -- Руководитель видит заявку только начиная с этапа согласования (после подготовки счёта снабженцем)
  IF v_role = 'director' AND p_status = 'waiting_invoice' THEN
    RETURN FALSE;
  END IF;

  IF v_role IN ('admin', 'director', 'buyer') THEN
    RETURN TRUE;
  END IF;

  IF p_site_id IS NOT NULL AND v_member_site IS NOT NULL AND p_site_id = v_member_site THEN
    RETURN TRUE;
  END IF;

  RETURN FALSE;
END;
$$;

REVOKE ALL ON FUNCTION public.can_read_org_request_with_status(UUID, UUID, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_read_org_request_with_status(UUID, UUID, UUID, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.can_read_org_request_by_key(
  p_owner_id UUID,
  p_request_id TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org_id UUID;
  v_site_id UUID;
  v_status TEXT;
BEGIN
  SELECT r.org_id, r.site_id, r.status INTO v_org_id, v_site_id, v_status
  FROM public.requests r
  WHERE r.user_id = p_owner_id AND r.id = p_request_id
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  RETURN public.can_read_org_request_with_status(v_org_id, p_owner_id, v_site_id, v_status);
END;
$$;

DROP POLICY IF EXISTS "org_members_read_requests" ON public.requests;
CREATE POLICY "org_members_read_requests" ON public.requests
  FOR SELECT TO authenticated
  USING (public.can_read_org_request_with_status(org_id, user_id, site_id, status));

DROP POLICY IF EXISTS "org_members_update_requests" ON public.requests;
CREATE POLICY "org_members_update_requests" ON public.requests
  FOR UPDATE TO authenticated
  USING (public.can_read_org_request_with_status(org_id, user_id, site_id, status))
  WITH CHECK (public.can_read_org_request_with_status(org_id, user_id, site_id, status));

-- Обновление функции уведомлений: не рассылать оповещения о черновиках и не беспокоить руководителя на этапе подбора счёта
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

  IF v_event NOT IN (
    'request_created',
    'invoice_uploaded',
    'sent_to_supply',
    'delivery_eta_set',
    'request_completed'
  ) THEN
    RAISE EXCEPTION 'Неизвестный тип события';
  END IF;

  SELECT * INTO v_req
  FROM public.requests r
  WHERE r.user_id = p_request_owner_id AND r.id = p_request_id;

  IF NOT FOUND OR v_req.org_id IS NULL THEN
    RETURN jsonb_build_object('notificationIds', '[]'::jsonb);
  END IF;

  IF v_req.user_id <> v_uid
     AND NOT public.can_read_org_request_with_status(v_req.org_id, v_req.user_id, v_req.site_id, v_req.status) THEN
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

    -- Пока заявка в черновике, снабженцев не уведомляем
    IF COALESCE(v_req.status, 'draft') <> 'draft' THEN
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
    END IF;

  ELSIF v_event = 'invoice_uploaded' THEN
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

    -- Руководитель не получает уведомление о счёте, пока заявка в черновике или у снабженца
    IF COALESCE(v_req.status, 'draft') <> 'draft' THEN
      FOR v_recipient_id IN
        SELECT DISTINCT recipient_id
        FROM (
          SELECT v_req.user_id AS recipient_id
          UNION ALL
          SELECT m.user_id AS recipient_id
          FROM public.organization_members m
          WHERE m.org_id = v_req.org_id
            AND m.is_active = true
            AND (
              m.role = 'admin'
              OR (m.role = 'director' AND v_req.status NOT IN ('draft', 'waiting_invoice'))
            )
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

  ELSIF v_event = 'sent_to_supply' THEN
    v_title := 'Заявка отправлена снабженцу: ' || v_req.title;
    v_body := v_actor_name || ' передал(а) заявку ' || v_req.id || ' в работу'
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
      'Заявка отправлена снабженцу'
        || CASE WHEN v_details <> '' THEN ' (' || v_details || ')' ELSE '' END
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
        UNION ALL
        SELECT m.user_id AS recipient_id
        FROM public.organization_members m
        WHERE m.org_id = v_req.org_id
          AND m.is_active = true
          AND m.role = 'admin'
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

  ELSIF v_event = 'delivery_eta_set' THEN
    v_title := 'Указан срок поставки: ' || v_req.title;
    v_body := v_actor_name || ' указал(а) ориентировочный срок по ' || v_req.id
      || CASE WHEN v_details <> '' THEN ': ' || v_details ELSE '' END;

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
      'Указан срок поставки'
        || CASE WHEN v_details <> '' THEN ': ' || v_details ELSE '' END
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

  ELSE
    v_title := 'Заявка получена и закрыта: ' || v_req.title;
    v_body := v_actor_name || ' подтвердил(а) приёмку товара на склад по заявке ' || v_req.id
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
      'Товар получен на склад, заявка закрыта'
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

REVOKE ALL ON FUNCTION public.notify_org_request_event(UUID, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.notify_org_request_event(UUID, TEXT, TEXT, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
