-- Миграция v5 (Этап 3):
-- 1) Таблица цехов внутри площадок (public.org_workshops) + RLS-политики;
-- 2) Колонка workshop_id в public.requests;
-- 3) RPC rename_organization, create_org_workshop, rename_org_workshop, delete_org_workshop;
-- 4) Обновление get_my_organization_context (добавлен список workshops).

-- ============================================================================
-- 1. Таблица цехов (подразделений внутри площадки)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.org_workshops (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id     UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  site_id    UUID NOT NULL REFERENCES public.organization_sites(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_org_workshops_org_site
  ON public.org_workshops(org_id, site_id, sort_order, name);

ALTER TABLE public.org_workshops ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.org_workshops FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.org_workshops TO authenticated;

DROP POLICY IF EXISTS "org_members_read_workshops" ON public.org_workshops;
CREATE POLICY "org_members_read_workshops" ON public.org_workshops
  FOR SELECT TO authenticated
  USING (public.is_org_member(org_id));

DROP POLICY IF EXISTS "org_admins_manage_workshops" ON public.org_workshops;
CREATE POLICY "org_admins_manage_workshops" ON public.org_workshops
  FOR ALL TO authenticated
  USING (public.is_org_admin(org_id))
  WITH CHECK (public.is_org_admin(org_id));

-- ============================================================================
-- 2. Привязка цеха к заявке (не ломает существующую изоляцию initiator по site_id)
-- ============================================================================
ALTER TABLE public.requests
  ADD COLUMN IF NOT EXISTS workshop_id UUID REFERENCES public.org_workshops(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_requests_org_workshop
  ON public.requests(org_id, workshop_id);

-- ============================================================================
-- 3. Переименование компании и обновление общих настроек (owner / admin)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.rename_organization(
  p_org_id UUID,
  p_name TEXT,
  p_settings JSONB DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_name TEXT := trim(COALESCE(p_name, ''));
  v_org public.organizations%ROWTYPE;
  v_next_settings JSONB;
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

  IF NOT public.is_platform_admin()
     AND NOT public.is_org_admin(p_org_id)
     AND v_org.created_by IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'Редактировать компанию может только её владелец или администратор';
  END IF;

  IF char_length(v_name) < 2 THEN
    RAISE EXCEPTION 'Укажите название компании (минимум 2 символа)';
  END IF;

  v_next_settings := CASE
    WHEN p_settings IS NULL THEN COALESCE(v_org.settings, '{}'::jsonb)
    ELSE COALESCE(v_org.settings, '{}'::jsonb) || p_settings
  END;

  UPDATE public.organizations
  SET
    name = v_name,
    settings = v_next_settings
  WHERE id = p_org_id;

  RETURN jsonb_build_object(
    'id', p_org_id,
    'name', v_name,
    'settings', v_next_settings
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rename_organization(UUID, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rename_organization(UUID, TEXT, JSONB) TO authenticated;

-- ============================================================================
-- 4. Управление цехами площадки (создание, переименование, удаление)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.create_org_workshop(
  p_org_id UUID,
  p_site_id UUID,
  p_name TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_name TEXT := trim(COALESCE(p_name, ''));
  v_site public.organization_sites%ROWTYPE;
  v_row public.org_workshops%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Требуется вход в аккаунт';
  END IF;

  IF NOT public.is_platform_admin() AND NOT public.is_org_admin(p_org_id) THEN
    RAISE EXCEPTION 'Добавлять цехи может только администратор компании';
  END IF;

  IF char_length(v_name) < 1 THEN
    RAISE EXCEPTION 'Укажите название цеха';
  END IF;

  SELECT * INTO v_site
  FROM public.organization_sites s
  WHERE s.id = p_site_id AND s.org_id = p_org_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Площадка не найдена в этой компании';
  END IF;

  INSERT INTO public.org_workshops (org_id, site_id, name, sort_order)
  VALUES (p_org_id, p_site_id, v_name, 10)
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'id', v_row.id,
    'orgId', v_row.org_id,
    'siteId', v_row.site_id,
    'name', v_row.name,
    'sortOrder', v_row.sort_order,
    'createdAt', v_row.created_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_org_workshop(UUID, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_org_workshop(UUID, UUID, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.rename_org_workshop(
  p_workshop_id UUID,
  p_name TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_name TEXT := trim(COALESCE(p_name, ''));
  v_row public.org_workshops%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Требуется вход в аккаунт';
  END IF;

  SELECT * INTO v_row
  FROM public.org_workshops w
  WHERE w.id = p_workshop_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Цех не найден';
  END IF;

  IF NOT public.is_platform_admin() AND NOT public.is_org_admin(v_row.org_id) THEN
    RAISE EXCEPTION 'Редактировать цехи может только администратор компании';
  END IF;

  IF char_length(v_name) < 1 THEN
    RAISE EXCEPTION 'Укажите название цеха';
  END IF;

  UPDATE public.org_workshops
  SET name = v_name
  WHERE id = p_workshop_id;

  RETURN jsonb_build_object(
    'id', v_row.id,
    'orgId', v_row.org_id,
    'siteId', v_row.site_id,
    'name', v_name
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rename_org_workshop(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rename_org_workshop(UUID, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.delete_org_workshop(p_workshop_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_row public.org_workshops%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Требуется вход в аккаунт';
  END IF;

  SELECT * INTO v_row
  FROM public.org_workshops w
  WHERE w.id = p_workshop_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Цех не найден';
  END IF;

  IF NOT public.is_platform_admin() AND NOT public.is_org_admin(v_row.org_id) THEN
    RAISE EXCEPTION 'Удалять цехи может только администратор компании';
  END IF;

  UPDATE public.requests
  SET workshop_id = NULL
  WHERE workshop_id = p_workshop_id;

  DELETE FROM public.org_workshops
  WHERE id = p_workshop_id;

  RETURN jsonb_build_object('deletedWorkshopId', p_workshop_id);
END;
$$;

REVOKE ALL ON FUNCTION public.delete_org_workshop(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_org_workshop(UUID) TO authenticated;

-- ============================================================================
-- 5. Обновление get_my_organization_context (добавление списка workshops)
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
  v_workshops JSONB := '[]'::jsonb;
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
      'workshops', '[]'::jsonb,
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
      'workshops', '[]'::jsonb,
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

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', w.id,
      'orgId', w.org_id,
      'siteId', w.site_id,
      'name', w.name,
      'sortOrder', w.sort_order,
      'createdAt', w.created_at
    )
    ORDER BY w.sort_order ASC, w.name ASC
  ), '[]'::jsonb)
  INTO v_workshops
  FROM public.org_workshops w
  WHERE w.org_id = v_membership.org_id;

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
    'workshops', v_workshops,
    'invites', v_invites,
    'personalRequestsCount', v_personal_requests_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_organization_context(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_organization_context(UUID) TO authenticated;
