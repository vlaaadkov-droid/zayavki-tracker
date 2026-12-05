-- Миграция: права владельца приложения (platform_admins), независимые компании (мульти-компании)
-- и ручное добавление площадок только администратором без шаблонных цехов.

-- 1. Таблица владельцев приложения (только владелец может создавать новые компании)
CREATE TABLE IF NOT EXISTS public.platform_admins (
  user_id    UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.platform_admins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.platform_admins FROM anon;
GRANT SELECT ON TABLE public.platform_admins TO authenticated;

DROP POLICY IF EXISTS "users_read_own_platform_admin" ON public.platform_admins;
CREATE POLICY "users_read_own_platform_admin" ON public.platform_admins
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

-- Закрепляем права владельца за аккаунтом vlaaadkov@gmail.com / @vladkov
INSERT INTO public.platform_admins (user_id)
SELECT id
FROM auth.users
WHERE lower(email) = 'vlaaadkov@gmail.com'
ON CONFLICT DO NOTHING;

INSERT INTO public.platform_admins (user_id)
SELECT user_id
FROM public.user_profiles
WHERE lower(login_id) = 'vladkov'
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.platform_admins pa
    WHERE pa.user_id = auth.uid()
  );
$$;

REVOKE ALL ON FUNCTION public.is_platform_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_platform_admin() TO authenticated;

-- 2. Обновляем create_organization:
--    - создавать компании может только platform_admin (владелец приложения);
--    - можно создавать несколько независимых компаний;
--    - шаблонные цеха/птичники больше не создаются (админ сам добавляет площадки).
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
  v_org_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Требуется вход в аккаунт';
  END IF;

  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Создавать компании может только администратор приложения';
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

-- 3. Обновляем get_my_organization_context:
--    возвращает флаг isPlatformAdmin, список всех компаний пользователя (organizations)
--    и полный контекст выбранной (или первой) компании.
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
