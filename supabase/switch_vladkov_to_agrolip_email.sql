-- Перевод основного аккаунта @vladkov на корпоративную почту engineer_kipia@agrolip.ru,
-- перенос сохранённых почтовых настроек из тестового @vladkv на @vladkov
-- и обновление RPC get_my_organization_context / log_request_email для приоритета рабочей почты.
-- Скрипт идемпотентный: его безопасно запускать повторно.

DO $$
DECLARE
  v_target_email CONSTANT TEXT := 'engineer_kipia@agrolip.ru';
  v_default_fn_url CONSTANT TEXT := 'https://functions.yandexcloud.net/d4en24eh5fshvhttlvdg';
  v_main_uid UUID;
  v_test_uid UUID;
  v_collision_uid UUID;
  v_main_addr TEXT := '';
  v_main_pass TEXT := '';
  v_main_fn TEXT := '';
  v_test_addr TEXT := '';
  v_test_pass TEXT := '';
  v_test_fn TEXT := '';
BEGIN
  -- 1. Находим основной аккаунт @vladkov
  SELECT up.user_id INTO v_main_uid
  FROM public.user_profiles up
  WHERE lower(up.login_id) = 'vladkov'
  LIMIT 1;

  IF v_main_uid IS NULL THEN
    SELECT au.id INTO v_main_uid
    FROM auth.users au
    WHERE lower(au.email) IN ('vlaaadkov@gmail.com', v_target_email)
    ORDER BY (lower(au.email) = v_target_email) DESC, au.created_at ASC
    LIMIT 1;
  END IF;

  IF v_main_uid IS NULL THEN
    RAISE EXCEPTION 'Основной аккаунт @vladkov (vlaaadkov@gmail.com) не найден';
  END IF;

  -- Проверяем, нет ли ДРУГОГО пользователя в auth.users с engineer_kipia@agrolip.ru
  SELECT au.id INTO v_collision_uid
  FROM auth.users au
  WHERE lower(au.email) = v_target_email
    AND au.id <> v_main_uid
  LIMIT 1;

  IF v_collision_uid IS NOT NULL THEN
    RAISE EXCEPTION 'В auth.users уже существует другой аккаунт (%) с адресом %', v_collision_uid, v_target_email;
  END IF;

  -- 2. Переводим email входа и подтверждение в auth.users и auth.identities (UUID, пароль и права сохраняются)
  UPDATE auth.users
  SET
    email = v_target_email,
    email_change = '',
    email_change_token_new = '',
    email_confirmed_at = COALESCE(email_confirmed_at, now()),
    raw_user_meta_data = COALESCE(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('email', v_target_email),
    updated_at = now()
  WHERE id = v_main_uid;

  UPDATE auth.identities
  SET
    identity_data = COALESCE(identity_data, '{}'::jsonb) || jsonb_build_object('email', v_target_email),
    updated_at = now()
  WHERE user_id = v_main_uid
    AND provider = 'email';

  -- Синхронизируем исторические записи согласований
  UPDATE public.request_approvals
  SET owner_email = v_target_email
  WHERE owner_id = v_main_uid
    AND lower(COALESCE(owner_email, '')) <> v_target_email;

  UPDATE public.request_approvals
  SET approver_email = v_target_email
  WHERE approver_id = v_main_uid
    AND lower(COALESCE(approver_email, '')) <> v_target_email;

  -- 3. Находим тестовый аккаунт @vladkv (redveks@gmail.com) и переносим почтовые настройки
  SELECT up.user_id INTO v_test_uid
  FROM public.user_profiles up
  WHERE lower(up.login_id) = 'vladkv'
  LIMIT 1;

  IF v_test_uid IS NULL THEN
    SELECT au.id INTO v_test_uid
    FROM auth.users au
    WHERE lower(au.email) = 'redveks@gmail.com'
      AND au.id <> v_main_uid
    LIMIT 1;
  END IF;

  SELECT
    COALESCE(us.yandex_mail_address, ''),
    COALESCE(us.yandex_mail_app_password, ''),
    COALESCE(us.yandex_mail_function_url, '')
  INTO v_main_addr, v_main_pass, v_main_fn
  FROM public.user_settings us
  WHERE us.user_id = v_main_uid;

  IF v_test_uid IS NOT NULL THEN
    SELECT
      COALESCE(us.yandex_mail_address, ''),
      COALESCE(us.yandex_mail_app_password, ''),
      COALESCE(us.yandex_mail_function_url, '')
    INTO v_test_addr, v_test_pass, v_test_fn
    FROM public.user_settings us
    WHERE us.user_id = v_test_uid;
  END IF;

  IF v_test_uid IS NOT NULL AND lower(trim(COALESCE(v_test_addr, ''))) = v_target_email THEN
    INSERT INTO public.user_settings (
      user_id,
      yandex_mail_address,
      yandex_mail_app_password,
      yandex_mail_function_url,
      updated_at
    )
    VALUES (
      v_main_uid,
      v_target_email,
      COALESCE(NULLIF(trim(v_test_pass), ''), COALESCE(v_main_pass, '')),
      COALESCE(NULLIF(trim(v_test_fn), ''), NULLIF(trim(v_main_fn), ''), v_default_fn_url),
      now()
    )
    ON CONFLICT (user_id) DO UPDATE
    SET
      yandex_mail_address = EXCLUDED.yandex_mail_address,
      yandex_mail_app_password = COALESCE(
        NULLIF(trim(EXCLUDED.yandex_mail_app_password), ''),
        public.user_settings.yandex_mail_app_password
      ),
      yandex_mail_function_url = EXCLUDED.yandex_mail_function_url,
      updated_at = now();

    IF lower(trim(COALESCE(v_main_addr, ''))) = 'redveks@yandex.ru'
       AND trim(COALESCE(v_main_pass, '')) <> '' THEN
      INSERT INTO public.user_settings (
        user_id,
        yandex_mail_address,
        yandex_mail_app_password,
        yandex_mail_function_url,
        updated_at
      )
      VALUES (
        v_test_uid,
        'redveks@yandex.ru',
        v_main_pass,
        COALESCE(NULLIF(trim(v_main_fn), ''), v_default_fn_url),
        now()
      )
      ON CONFLICT (user_id) DO UPDATE
      SET
        yandex_mail_address = EXCLUDED.yandex_mail_address,
        yandex_mail_app_password = EXCLUDED.yandex_mail_app_password,
        yandex_mail_function_url = EXCLUDED.yandex_mail_function_url,
        updated_at = now();
    ELSE
      UPDATE public.user_settings
      SET
        yandex_mail_address = '',
        yandex_mail_app_password = '',
        updated_at = now()
      WHERE user_id = v_test_uid;
    END IF;
  ELSE
    INSERT INTO public.user_settings (
      user_id,
      yandex_mail_address,
      yandex_mail_function_url,
      updated_at
    )
    VALUES (
      v_main_uid,
      v_target_email,
      COALESCE(NULLIF(trim(v_main_fn), ''), v_default_fn_url),
      now()
    )
    ON CONFLICT (user_id) DO UPDATE
    SET
      yandex_mail_address = EXCLUDED.yandex_mail_address,
      yandex_mail_function_url = COALESCE(
        NULLIF(trim(public.user_settings.yandex_mail_function_url), ''),
        v_default_fn_url
      ),
      updated_at = now();
  END IF;

  -- 4. Гарантируем сохранение прав владельца платформы за @vladkov
  INSERT INTO public.platform_admins (user_id)
  VALUES (v_main_uid)
  ON CONFLICT (user_id) DO NOTHING;
END $$;

-- 5. В списке участников компании показываем рабочую почту из user_settings.yandex_mail_address в приоритете над логином входа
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
    'organizations', v_organizations,
    'organization', jsonb_build_object(
      'id', v_org.id,
      'name', v_org.name,
      'settings', v_org.settings,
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

-- 6. В log_request_email учитываем как email входа, так и рабочую почту из user_settings.yandex_mail_address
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
      LEFT JOIN public.user_settings us ON us.user_id = m.user_id
      WHERE m.org_id = v_req.org_id
        AND m.is_active = true
        AND m.user_id <> v_uid
        AND (
          lower(au.email) = ANY(v_to || v_cc)
          OR (
            NULLIF(lower(trim(us.yandex_mail_address)), '') IS NOT NULL
            AND lower(trim(us.yandex_mail_address)) = ANY(v_to || v_cc)
          )
        )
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

NOTIFY pgrst, 'reload schema';

-- 7. Безопасная проверка итогового состояния аккаунтов @vladkov и @vladkv (без вывода паролей)
SELECT
  up.login_id,
  au.email AS login_email,
  us.yandex_mail_address AS mail_sender,
  (length(trim(COALESCE(us.yandex_mail_app_password, ''))) > 0) AS has_mail_password,
  om.role AS org_role,
  (pa.user_id IS NOT NULL) AS is_platform_admin
FROM public.user_profiles up
JOIN auth.users au ON au.id = up.user_id
LEFT JOIN public.user_settings us ON us.user_id = up.user_id
LEFT JOIN public.organization_members om ON om.user_id = up.user_id AND om.is_active = true
LEFT JOIN public.platform_admins pa ON pa.user_id = up.user_id
WHERE lower(up.login_id) IN ('vladkov', 'vladkv')
ORDER BY up.login_id;
