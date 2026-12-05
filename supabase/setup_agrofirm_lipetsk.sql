-- Настройка компании ООО "Агрофирма Липецк", площадок (включая "Птицефабрика Новое-Дубовое"),
-- перенос всех личных заявок пользователя vlaaadkov@gmail.com (@vladkov) в компанию,
-- а также обновление RPC get_my_organization_context с серверным подсчётом personalRequestsCount.
-- Скрипт полностью идемпотентный: его безопасно выполнять повторно.

DROP FUNCTION IF EXISTS public.get_my_organization_context();
DROP FUNCTION IF EXISTS public.get_my_organization_context(UUID);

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
      'email', COALESCE(lower(au.email), '')
    )
    ORDER BY m.is_active DESC, m.joined_at ASC
  ), '[]'::jsonb)
  INTO v_members
  FROM public.organization_members m
  LEFT JOIN auth.users au ON au.id = m.user_id
  LEFT JOIN public.user_profiles up ON up.user_id = m.user_id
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

DO $$
DECLARE
  v_uid UUID;
  v_full_name TEXT;
  v_position TEXT;
  v_org_id UUID;
  v_site_id UUID;
  v_target_org_name CONSTANT TEXT := 'ООО "Агрофирма Липецк"';
BEGIN
  SELECT au.id
  INTO v_uid
  FROM auth.users au
  WHERE lower(au.email) = 'vlaaadkov@gmail.com'
  LIMIT 1;

  IF v_uid IS NULL THEN
    SELECT up.user_id
    INTO v_uid
    FROM public.user_profiles up
    WHERE lower(up.login_id) = 'vladkov'
    LIMIT 1;
  END IF;

  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Пользователь vlaaadkov@gmail.com (@vladkov) не найден в auth.users';
  END IF;

  INSERT INTO public.platform_admins (user_id)
  VALUES (v_uid)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT o.id
  INTO v_org_id
  FROM public.organizations o
  WHERE o.name = v_target_org_name
     OR lower(o.name) LIKE '%агрофирма%липецк%'
  ORDER BY (o.name = v_target_org_name) DESC, o.created_at ASC
  LIMIT 1;

  IF v_org_id IS NULL THEN
    INSERT INTO public.organizations (name, created_by)
    VALUES (v_target_org_name, v_uid)
    RETURNING id INTO v_org_id;
  ELSE
    UPDATE public.organizations
    SET name = v_target_org_name
    WHERE id = v_org_id AND name IS DISTINCT FROM v_target_org_name;
  END IF;

  SELECT
    COALESCE(NULLIF(trim(au.raw_user_meta_data ->> 'full_name'), ''), NULLIF(trim(up.login_id), ''), 'Влад'),
    COALESCE(NULLIF(trim(au.raw_user_meta_data ->> 'position'), ''), 'Администратор')
  INTO v_full_name, v_position
  FROM auth.users au
  LEFT JOIN public.user_profiles up ON up.user_id = au.id
  WHERE au.id = v_uid;

  INSERT INTO public.organization_members (org_id, user_id, role, full_name, position, is_active)
  VALUES (v_org_id, v_uid, 'admin', v_full_name, v_position, true)
  ON CONFLICT (org_id, user_id) DO UPDATE
  SET role = 'admin',
      is_active = true;

  -- Площадка 1: Птицефабрика Гнилуша
  SELECT s.id INTO v_site_id
  FROM public.organization_sites s
  WHERE s.org_id = v_org_id
    AND (s.name = 'Птицефабрика Гнилуша' OR s.name ILIKE '%Гнилуш%')
  ORDER BY (s.name = 'Птицефабрика Гнилуша') DESC, s.created_at ASC
  LIMIT 1;

  IF v_site_id IS NULL THEN
    INSERT INTO public.organization_sites (org_id, name, code, sort_order, is_archived)
    VALUES (v_org_id, 'Птицефабрика Гнилуша', 'GN', 1, false);
  ELSE
    UPDATE public.organization_sites
    SET name = 'Птицефабрика Гнилуша',
        code = COALESCE(NULLIF(code, ''), 'GN'),
        sort_order = 1,
        is_archived = false
    WHERE id = v_site_id;
  END IF;

  -- Площадка 2: Птицефабрика Новое-Дубовое
  v_site_id := NULL;
  SELECT s.id INTO v_site_id
  FROM public.organization_sites s
  WHERE s.org_id = v_org_id
    AND (s.name = 'Птицефабрика Новое-Дубовое' OR s.name ILIKE '%Дубов%')
  ORDER BY (s.name = 'Птицефабрика Новое-Дубовое') DESC, s.created_at ASC
  LIMIT 1;

  IF v_site_id IS NULL THEN
    INSERT INTO public.organization_sites (org_id, name, code, sort_order, is_archived)
    VALUES (v_org_id, 'Птицефабрика Новое-Дубовое', 'ND', 2, false);
  ELSE
    UPDATE public.organization_sites
    SET name = 'Птицефабрика Новое-Дубовое',
        code = COALESCE(NULLIF(code, ''), 'ND'),
        sort_order = 2,
        is_archived = false
    WHERE id = v_site_id;
  END IF;

  -- Площадка 3: Птицефабрика Верхняя-Казачье
  v_site_id := NULL;
  SELECT s.id INTO v_site_id
  FROM public.organization_sites s
  WHERE s.org_id = v_org_id
    AND (s.name = 'Птицефабрика Верхняя-Казачье' OR s.name ILIKE '%Казач%')
  ORDER BY (s.name = 'Птицефабрика Верхняя-Казачье') DESC, s.created_at ASC
  LIMIT 1;

  IF v_site_id IS NULL THEN
    INSERT INTO public.organization_sites (org_id, name, code, sort_order, is_archived)
    VALUES (v_org_id, 'Птицефабрика Верхняя-Казачье', 'VK', 3, false);
  ELSE
    UPDATE public.organization_sites
    SET name = 'Птицефабрика Верхняя-Казачье',
        code = COALESCE(NULLIF(code, ''), 'VK'),
        sort_order = 3,
        is_archived = false
    WHERE id = v_site_id;
  END IF;

  -- Перенос всех личных заявок владельца в компанию ООО "Агрофирма Липецк"
  UPDATE public.requests
  SET org_id = v_org_id
  WHERE user_id = v_uid
    AND org_id IS NULL;
END $$;

SELECT
  o.name AS org_name,
  (
    SELECT array_agg(s.name ORDER BY s.sort_order ASC, s.name ASC)
    FROM public.organization_sites s
    WHERE s.org_id = o.id AND s.is_archived = false
  ) AS sites,
  (
    SELECT count(*)::int
    FROM public.requests r
    WHERE r.org_id = o.id
  ) AS org_requests_count,
  (
    SELECT count(*)::int
    FROM public.requests r
    JOIN auth.users au ON au.id = r.user_id
    LEFT JOIN public.user_profiles up ON up.user_id = au.id
    WHERE (lower(au.email) = 'vlaaadkov@gmail.com' OR lower(up.login_id) = 'vladkov')
      AND r.org_id IS NULL
  ) AS remaining_personal_requests_count
FROM public.organizations o
WHERE o.name = 'ООО "Агрофирма Липецк"'
ORDER BY o.created_at ASC
LIMIT 1;
