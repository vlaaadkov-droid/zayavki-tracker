-- Идемпотентная миграция v3:
-- 1) Строгая уникальность логина на уровне триггера auth.users;
-- 2) Самостоятельное создание до 1 компании на аккаунт и безопасное удаление компании её создателем;
-- 3) Полная цепочка уведомлений и Push-событий + тестовый Push для проверки устройства.

-- ============================================================================
-- 1. Жёсткая проверка уникальности логина при регистрации нового пользователя
-- ============================================================================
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
    IF EXISTS (
      SELECT 1
      FROM public.user_profiles up
      WHERE lower(up.login_id) = v_login
        AND up.user_id <> NEW.id
    ) THEN
      RAISE EXCEPTION 'Этот логин уже занят — выберите другой' USING ERRCODE = '23505';
    END IF;

    INSERT INTO public.user_profiles (user_id, login_id)
    VALUES (NEW.id, v_login)
    ON CONFLICT (user_id) DO UPDATE
      SET login_id = EXCLUDED.login_id,
          updated_at = now();
  END IF;
  RETURN NEW;
END;
$$;

-- ============================================================================
-- 2. Создание до 1 собственной компании (владельцу платформы — без лимита)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.create_organization(
  p_name TEXT,
  p_full_name TEXT DEFAULT '',
  p_position TEXT DEFAULT 'Администратор'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_name TEXT := trim(COALESCE(p_name, ''));
  v_full_name TEXT := trim(COALESCE(p_full_name, ''));
  v_position TEXT := COALESCE(NULLIF(trim(COALESCE(p_position, '')), ''), 'Администратор');
  v_owned_count INTEGER := 0;
  v_org_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Требуется вход в аккаунт';
  END IF;

  IF NOT public.is_platform_admin() THEN
    SELECT count(*)::int INTO v_owned_count
    FROM public.organizations o
    WHERE o.created_by = v_uid;

    IF v_owned_count >= 1 THEN
      RAISE EXCEPTION 'Вы уже создали свою компанию (доступна 1 собственная компания на аккаунт)';
    END IF;
  END IF;

  IF char_length(v_name) < 2 THEN
    RAISE EXCEPTION 'Укажите название компании (минимум 2 символа)';
  END IF;

  IF v_full_name = '' THEN
    SELECT COALESCE(NULLIF(trim(up.login_id), ''), NULLIF(split_part(au.email, '@', 1), ''), 'Администратор')
    INTO v_full_name
    FROM auth.users au
    LEFT JOIN public.user_profiles up ON up.user_id = au.id
    WHERE au.id = v_uid;
  END IF;

  INSERT INTO public.organizations (name, created_by)
  VALUES (v_name, v_uid)
  RETURNING id INTO v_org_id;

  INSERT INTO public.organization_members (org_id, user_id, role, full_name, position, is_active)
  VALUES (v_org_id, v_uid, 'admin', COALESCE(v_full_name, ''), v_position, true);

  RETURN jsonb_build_object('orgId', v_org_id, 'name', v_name);
END;
$$;

REVOKE ALL ON FUNCTION public.create_organization(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_organization(TEXT, TEXT, TEXT) TO authenticated;

-- ============================================================================
-- 3. Удаление компании её создателем (или владельцем приложения)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.delete_organization(
  p_org_id UUID,
  p_confirm_name TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_org public.organizations%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Требуется вход в аккаунт';
  END IF;

  SELECT * INTO v_org
  FROM public.organizations o
  WHERE o.id = p_org_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Компания не найдена';
  END IF;

  IF NOT public.is_platform_admin() AND v_org.created_by IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'Удалить компанию может только её создатель';
  END IF;

  IF lower(trim(COALESCE(p_confirm_name, ''))) <> lower(trim(v_org.name)) THEN
    RAISE EXCEPTION 'Название компании для подтверждения не совпадает';
  END IF;

  DELETE FROM public.app_notifications n
  USING public.requests r
  WHERE r.org_id = p_org_id
    AND n.request_owner_id = r.user_id
    AND n.request_id = r.id;

  DELETE FROM public.request_approvals ra
  USING public.requests r
  WHERE r.org_id = p_org_id
    AND ra.owner_id = r.user_id
    AND ra.request_id = r.id;

  DELETE FROM public.request_comments WHERE org_id = p_org_id;
  DELETE FROM public.catalog_items WHERE org_id = p_org_id;
  DELETE FROM public.requests WHERE org_id = p_org_id;
  DELETE FROM public.organizations WHERE id = p_org_id;

  RETURN jsonb_build_object('deletedOrgId', p_org_id, 'name', v_org.name);
END;
$$;

REVOKE ALL ON FUNCTION public.delete_organization(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_organization(UUID, TEXT) TO authenticated;

-- ============================================================================
-- 4. Обновление get_my_organization_context (лимит создания + флаг canDelete)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_my_organization_context(p_org_id UUID DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_is_platform_admin BOOLEAN := false;
  v_owned_orgs_count INTEGER := 0;
  v_can_create_org BOOLEAN := false;
  v_organizations JSONB := '[]'::jsonb;
  v_membership public.organization_members%ROWTYPE;
  v_org public.organizations%ROWTYPE;
  v_members JSONB := '[]'::jsonb;
  v_sites JSONB := '[]'::jsonb;
  v_invites JSONB := '[]'::jsonb;
  v_personal_requests_count INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object(
      'isPlatformAdmin', false,
      'canCreateOrganization', false,
      'ownedOrganizationsCount', 0,
      'organizations', '[]'::jsonb,
      'organization', NULL,
      'membership', NULL,
      'members', '[]'::jsonb,
      'sites', '[]'::jsonb,
      'invites', '[]'::jsonb,
      'personalRequestsCount', 0
    );
  END IF;

  v_is_platform_admin := public.is_platform_admin();

  SELECT count(*)::int INTO v_owned_orgs_count
  FROM public.organizations o
  WHERE o.created_by = v_uid;

  v_can_create_org := v_is_platform_admin OR (v_owned_orgs_count = 0);

  SELECT count(*)::int INTO v_personal_requests_count
  FROM public.requests r
  WHERE r.user_id = v_uid AND r.org_id IS NULL;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', o.id,
      'name', o.name,
      'role', m.role,
      'siteId', m.site_id,
      'createdAt', o.created_at
    )
    ORDER BY o.created_at ASC
  ), '[]'::jsonb)
  INTO v_organizations
  FROM public.organization_members m
  JOIN public.organizations o ON o.id = m.org_id
  WHERE m.user_id = v_uid AND m.is_active = true;

  IF p_org_id IS NOT NULL THEN
    SELECT m.* INTO v_membership
    FROM public.organization_members m
    WHERE m.user_id = v_uid AND m.org_id = p_org_id AND m.is_active = true
    LIMIT 1;
  END IF;

  IF NOT FOUND OR p_org_id IS NULL THEN
    SELECT m.* INTO v_membership
    FROM public.organization_members m
    JOIN public.organizations o ON o.id = m.org_id
    WHERE m.user_id = v_uid AND m.is_active = true
    ORDER BY o.created_at ASC
    LIMIT 1;
  END IF;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'isPlatformAdmin', v_is_platform_admin,
      'canCreateOrganization', v_can_create_org,
      'ownedOrganizationsCount', v_owned_orgs_count,
      'organizations', v_organizations,
      'organization', NULL,
      'membership', NULL,
      'members', '[]'::jsonb,
      'sites', '[]'::jsonb,
      'invites', '[]'::jsonb,
      'personalRequestsCount', v_personal_requests_count
    );
  END IF;

  SELECT o.* INTO v_org
  FROM public.organizations o
  WHERE o.id = v_membership.org_id;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'orgId', m.org_id,
      'userId', m.user_id,
      'role', m.role,
      'fullName', m.full_name,
      'position', m.position,
      'siteId', m.site_id,
      'isActive', m.is_active,
      'joinedAt', m.joined_at,
      'loginId', COALESCE(up.login_id, ''),
      'email', COALESCE(
        NULLIF(lower(trim(us.yandex_mail_address)), ''),
        lower(au.email),
        ''
      )
    )
    ORDER BY m.is_active DESC, m.joined_at ASC
  ), '[]'::jsonb)
  INTO v_members
  FROM public.organization_members m
  LEFT JOIN auth.users au ON au.id = m.user_id
  LEFT JOIN public.user_profiles up ON up.user_id = m.user_id
  LEFT JOIN public.user_settings us ON us.user_id = m.user_id
  WHERE m.org_id = v_membership.org_id;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', s.id,
      'orgId', s.org_id,
      'name', s.name,
      'code', s.code,
      'isArchived', s.is_archived,
      'sortOrder', s.sort_order,
      'createdAt', s.created_at
    )
    ORDER BY s.is_archived ASC, s.sort_order ASC, s.name ASC
  ), '[]'::jsonb)
  INTO v_sites
  FROM public.organization_sites s
  WHERE s.org_id = v_membership.org_id;

  IF v_membership.role = 'admin' THEN
    SELECT COALESCE(jsonb_agg(
      jsonb_build_object(
        'id', i.id,
        'orgId', i.org_id,
        'code', i.code,
        'role', i.role,
        'siteId', i.site_id,
        'label', i.label,
        'maxUses', i.max_uses,
        'usesCount', i.uses_count,
        'expiresAt', i.expires_at,
        'createdAt', i.created_at
      )
      ORDER BY i.created_at DESC
    ), '[]'::jsonb)
    INTO v_invites
    FROM public.organization_invites i
    WHERE i.org_id = v_membership.org_id;
  END IF;

  RETURN jsonb_build_object(
    'isPlatformAdmin', v_is_platform_admin,
    'canCreateOrganization', v_can_create_org,
    'ownedOrganizationsCount', v_owned_orgs_count,
    'organizations', v_organizations,
    'organization', jsonb_build_object(
      'id', v_org.id,
      'name', v_org.name,
      'settings', v_org.settings,
      'createdBy', v_org.created_by,
      'canDelete', (v_is_platform_admin OR v_org.created_by = v_uid),
      'createdAt', v_org.created_at
    ),
    'membership', jsonb_build_object(
      'orgId', v_membership.org_id,
      'userId', v_membership.user_id,
      'role', v_membership.role,
      'fullName', v_membership.full_name,
      'position', v_membership.position,
      'siteId', v_membership.site_id,
      'isActive', v_membership.is_active,
      'joinedAt', v_membership.joined_at
    ),
    'members', v_members,
    'sites', v_sites,
    'invites', v_invites,
    'personalRequestsCount', v_personal_requests_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_organization_context(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_organization_context(UUID) TO authenticated;

-- ============================================================================
-- 5. Тестовое Push-уведомление самому себе для проверки устройства (iPhone / ПК)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.create_my_test_push_notification()
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_notif_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Требуется вход в аккаунт';
  END IF;

  INSERT INTO public.app_notifications (
    user_id, actor_email, type, request_id, request_owner_id, title, body
  )
  VALUES (
    v_uid,
    'Система',
    'test_push',
    '',
    v_uid,
    'Тест Push-уведомлений',
    'Если вы видите это уведомление — доставка Push на ваше устройство работает.'
  )
  RETURNING id INTO v_notif_id;

  RETURN v_notif_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_my_test_push_notification() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_my_test_push_notification() TO authenticated;

-- ============================================================================
-- 6. Уведомления по всем переходам статусов цепочки ролей
-- ============================================================================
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
    'sent_for_approval',
    'status_approved',
    'status_rejected',
    'status_partial',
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
      v_req.user_id, v_req.id, v_req.org_id, v_uid, v_actor_name, v_actor_role, 'system',
      'Заявка создана' || CASE WHEN v_details <> '' THEN ': ' || v_details ELSE '' END
    );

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
        WHERE recipient_id IS NOT NULL AND recipient_id <> v_uid
      LOOP
        INSERT INTO public.app_notifications (
          user_id, actor_email, type, request_id, request_owner_id, title, body
        )
        VALUES (
          v_recipient_id, v_actor_name, v_event, v_req.id, v_req.user_id, v_title, v_body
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
      v_req.user_id, v_req.id, v_req.org_id, v_uid, v_actor_name, v_actor_role, 'system',
      'Прикреплён счёт' || CASE WHEN v_details <> '' THEN ' (' || v_details || ')' ELSE '' END
    );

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
        WHERE recipient_id IS NOT NULL AND recipient_id <> v_uid
      LOOP
        INSERT INTO public.app_notifications (
          user_id, actor_email, type, request_id, request_owner_id, title, body
        )
        VALUES (
          v_recipient_id, v_actor_name, v_event, v_req.id, v_req.user_id, v_title, v_body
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
      v_req.user_id, v_req.id, v_req.org_id, v_uid, v_actor_name, v_actor_role, 'system',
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
      WHERE recipient_id IS NOT NULL AND recipient_id <> v_uid
    LOOP
      INSERT INTO public.app_notifications (
        user_id, actor_email, type, request_id, request_owner_id, title, body
      )
      VALUES (
        v_recipient_id, v_actor_name, v_event, v_req.id, v_req.user_id, v_title, v_body
      )
      RETURNING id INTO v_notif_id;
      v_notif_ids := array_append(v_notif_ids, v_notif_id);
    END LOOP;

  ELSIF v_event = 'sent_for_approval' THEN
    v_title := 'На согласование: ' || v_req.title;
    v_body := v_actor_name || ' отправил(а) заявку ' || v_req.id || ' на согласование'
      || CASE WHEN v_details <> '' THEN ' (' || v_details || ')' ELSE '' END;

    INSERT INTO public.request_comments (
      request_owner_id, request_id, org_id, author_id, author_name, author_role, kind, body
    )
    VALUES (
      v_req.user_id, v_req.id, v_req.org_id, v_uid, v_actor_name, v_actor_role, 'system',
      'Заявка передана на согласование руководителю'
        || CASE WHEN v_details <> '' THEN ' (' || v_details || ')' ELSE '' END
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
      WHERE recipient_id IS NOT NULL AND recipient_id <> v_uid
    LOOP
      INSERT INTO public.app_notifications (
        user_id, actor_email, type, request_id, request_owner_id, title, body
      )
      VALUES (
        v_recipient_id, v_actor_name, 'approval_requested', v_req.id, v_req.user_id, v_title, v_body
      )
      RETURNING id INTO v_notif_id;
      v_notif_ids := array_append(v_notif_ids, v_notif_id);
    END LOOP;

  ELSIF v_event = 'status_approved' THEN
    v_title := 'Заявка согласована (в поставку): ' || v_req.title;
    v_body := v_actor_name || ' согласовал(а) заявку ' || v_req.id || ' — можно оплачивать и ждать доставку';

    INSERT INTO public.request_comments (
      request_owner_id, request_id, org_id, author_id, author_name, author_role, kind, body
    )
    VALUES (
      v_req.user_id, v_req.id, v_req.org_id, v_uid, v_actor_name, v_actor_role, 'system',
      'Заявка согласована руководителем и переведена в доставку'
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
          AND (
            m.role = 'admin'
            OR (v_req.assigned_buyer_id IS NULL AND m.role = 'buyer')
          )
      ) t
      WHERE recipient_id IS NOT NULL AND recipient_id <> v_uid
    LOOP
      INSERT INTO public.app_notifications (
        user_id, actor_email, type, request_id, request_owner_id, title, body
      )
      VALUES (
        v_recipient_id, v_actor_name, 'approval_approved', v_req.id, v_req.user_id, v_title, v_body
      )
      RETURNING id INTO v_notif_id;
      v_notif_ids := array_append(v_notif_ids, v_notif_id);
    END LOOP;

  ELSIF v_event = 'status_rejected' THEN
    v_title := 'Заявка возвращена / отклонена: ' || v_req.title;
    v_body := v_actor_name || ' изменил(а) статус заявки ' || v_req.id
      || CASE WHEN v_details <> '' THEN ' · ' || v_details ELSE ' — требуется проверка' END;

    INSERT INTO public.request_comments (
      request_owner_id, request_id, org_id, author_id, author_name, author_role, kind, body
    )
    VALUES (
      v_req.user_id, v_req.id, v_req.org_id, v_uid, v_actor_name, v_actor_role, 'system',
      'Заявка возвращена на доработку / отклонена'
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
          AND (
            m.role = 'admin'
            OR (v_req.assigned_buyer_id IS NULL AND m.role = 'buyer')
          )
      ) t
      WHERE recipient_id IS NOT NULL AND recipient_id <> v_uid
    LOOP
      INSERT INTO public.app_notifications (
        user_id, actor_email, type, request_id, request_owner_id, title, body
      )
      VALUES (
        v_recipient_id, v_actor_name, 'approval_changes_requested', v_req.id, v_req.user_id, v_title, v_body
      )
      RETURNING id INTO v_notif_id;
      v_notif_ids := array_append(v_notif_ids, v_notif_id);
    END LOOP;

  ELSIF v_event = 'status_partial' THEN
    v_title := 'Частичный приход на склад: ' || v_req.title;
    v_body := v_actor_name || ' отметил(а) частичную приёмку по заявке ' || v_req.id;

    INSERT INTO public.request_comments (
      request_owner_id, request_id, org_id, author_id, author_name, author_role, kind, body
    )
    VALUES (
      v_req.user_id, v_req.id, v_req.org_id, v_uid, v_actor_name, v_actor_role, 'system',
      'Частичная приёмка товара на склад'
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
          AND (
            m.role IN ('director', 'admin')
            OR (v_req.assigned_buyer_id IS NULL AND m.role = 'buyer')
          )
      ) t
      WHERE recipient_id IS NOT NULL AND recipient_id <> v_uid
    LOOP
      INSERT INTO public.app_notifications (
        user_id, actor_email, type, request_id, request_owner_id, title, body
      )
      VALUES (
        v_recipient_id, v_actor_name, v_event, v_req.id, v_req.user_id, v_title, v_body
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
      v_req.user_id, v_req.id, v_req.org_id, v_uid, v_actor_name, v_actor_role, 'system',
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
      WHERE recipient_id IS NOT NULL AND recipient_id <> v_uid
    LOOP
      INSERT INTO public.app_notifications (
        user_id, actor_email, type, request_id, request_owner_id, title, body
      )
      VALUES (
        v_recipient_id, v_actor_name, v_event, v_req.id, v_req.user_id, v_title, v_body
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
      v_req.user_id, v_req.id, v_req.org_id, v_uid, v_actor_name, v_actor_role, 'system',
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
      WHERE recipient_id IS NOT NULL AND recipient_id <> v_uid
    LOOP
      INSERT INTO public.app_notifications (
        user_id, actor_email, type, request_id, request_owner_id, title, body
      )
      VALUES (
        v_recipient_id, v_actor_name, v_event, v_req.id, v_req.user_id, v_title, v_body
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
