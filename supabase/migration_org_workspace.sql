-- Миграция (Фаза 1): пространство компании по птицеводству, роли (admin, director, buyer, initiator),
-- инвайт-ссылки, объекты/птичники, срочность заявок и закрепление снабженца (Вариант А: строгий доступ цехов).

-- 1. Таблицы компании, площадок (птичников/цехов), участников и приглашений
CREATE TABLE IF NOT EXISTS public.organizations (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name       TEXT NOT NULL,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  settings   JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.organization_sites (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  code        TEXT NOT NULL DEFAULT '',
  is_archived BOOLEAN NOT NULL DEFAULT false,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.organization_members (
  org_id    UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id   UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role      TEXT NOT NULL CHECK (role IN ('admin', 'director', 'buyer', 'initiator')),
  full_name TEXT NOT NULL DEFAULT '',
  position  TEXT NOT NULL DEFAULT '',
  site_id   UUID REFERENCES public.organization_sites(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.organization_invites (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id     UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  code       TEXT NOT NULL UNIQUE,
  role       TEXT NOT NULL CHECK (role IN ('admin', 'director', 'buyer', 'initiator')),
  site_id    UUID REFERENCES public.organization_sites(id) ON DELETE SET NULL,
  label      TEXT NOT NULL DEFAULT '',
  max_uses   INTEGER NOT NULL DEFAULT 5,
  uses_count INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '14 days'),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_org_sites_org ON public.organization_sites(org_id, sort_order, created_at);
CREATE INDEX IF NOT EXISTS idx_org_members_user ON public.organization_members(user_id, is_active);
CREATE INDEX IF NOT EXISTS idx_org_invites_org ON public.organization_invites(org_id, created_at DESC);

-- 2. Расширяем таблицу requests корпоративными полями
ALTER TABLE public.requests
  ADD COLUMN IF NOT EXISTS org_id UUID REFERENCES public.organizations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS site_id UUID REFERENCES public.organization_sites(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS urgency TEXT NOT NULL DEFAULT 'normal',
  ADD COLUMN IF NOT EXISTS assigned_buyer_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS assigned_buyer_name TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS created_by_name TEXT NOT NULL DEFAULT '';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'requests_urgency_check'
      AND conrelid = 'public.requests'::regclass
  ) THEN
    ALTER TABLE public.requests
      ADD CONSTRAINT requests_urgency_check
      CHECK (urgency IN ('emergency', 'urgent', 'normal'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_requests_org_created ON public.requests(org_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_requests_org_site ON public.requests(org_id, site_id);
CREATE INDEX IF NOT EXISTS idx_requests_org_buyer ON public.requests(org_id, assigned_buyer_id);
CREATE INDEX IF NOT EXISTS idx_requests_org_urgency ON public.requests(org_id, urgency);

-- 3. SECURITY DEFINER функции проверки прав без рекурсии RLS (Вариант А)
CREATE OR REPLACE FUNCTION public.is_org_member(p_org_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.organization_members m
    WHERE m.org_id = p_org_id
      AND m.user_id = auth.uid()
      AND m.is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.is_org_admin(p_org_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.organization_members m
    WHERE m.org_id = p_org_id
      AND m.user_id = auth.uid()
      AND m.is_active = true
      AND m.role = 'admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.can_read_org_request(
  p_org_id UUID,
  p_owner_id UUID,
  p_site_id UUID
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

  IF v_role IN ('admin', 'director', 'buyer') THEN
    RETURN TRUE;
  END IF;

  IF p_owner_id = v_uid THEN
    RETURN TRUE;
  END IF;

  IF p_site_id IS NOT NULL AND v_member_site IS NOT NULL AND p_site_id = v_member_site THEN
    RETURN TRUE;
  END IF;

  RETURN FALSE;
END;
$$;

CREATE OR REPLACE FUNCTION public.can_edit_org_request(
  p_org_id UUID,
  p_owner_id UUID,
  p_site_id UUID
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.can_read_org_request(p_org_id, p_owner_id, p_site_id);
$$;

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
BEGIN
  SELECT r.org_id, r.site_id INTO v_org_id, v_site_id
  FROM public.requests r
  WHERE r.user_id = p_owner_id AND r.id = p_request_id
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  RETURN public.can_read_org_request(v_org_id, p_owner_id, v_site_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.can_edit_org_request_by_key(
  p_owner_id UUID,
  p_request_id TEXT
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.can_read_org_request_by_key(p_owner_id, p_request_id);
$$;

REVOKE ALL ON FUNCTION public.is_org_member(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_org_admin(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_read_org_request(UUID, UUID, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_edit_org_request(UUID, UUID, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_read_org_request_by_key(UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_edit_org_request_by_key(UUID, TEXT) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.is_org_member(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_org_admin(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_read_org_request(UUID, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_edit_org_request(UUID, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_read_org_request_by_key(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_edit_org_request_by_key(UUID, TEXT) TO authenticated;

-- 4. Включаем RLS и политики для новых таблиц и расширения заявок
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_sites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_invites ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
  public.organizations,
  public.organization_sites,
  public.organization_members,
  public.organization_invites
FROM anon;

GRANT SELECT, INSERT, UPDATE ON TABLE public.organizations TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.organization_sites TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.organization_members TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.organization_invites TO authenticated;

DROP POLICY IF EXISTS "org_members_read_organization" ON public.organizations;
CREATE POLICY "org_members_read_organization" ON public.organizations
  FOR SELECT TO authenticated
  USING (public.is_org_member(id));

DROP POLICY IF EXISTS "org_admins_update_organization" ON public.organizations;
CREATE POLICY "org_admins_update_organization" ON public.organizations
  FOR UPDATE TO authenticated
  USING (public.is_org_admin(id))
  WITH CHECK (public.is_org_admin(id));

DROP POLICY IF EXISTS "org_members_read_sites" ON public.organization_sites;
CREATE POLICY "org_members_read_sites" ON public.organization_sites
  FOR SELECT TO authenticated
  USING (public.is_org_member(org_id));

DROP POLICY IF EXISTS "org_admins_manage_sites" ON public.organization_sites;
CREATE POLICY "org_admins_manage_sites" ON public.organization_sites
  FOR ALL TO authenticated
  USING (public.is_org_admin(org_id))
  WITH CHECK (public.is_org_admin(org_id));

DROP POLICY IF EXISTS "org_members_read_members" ON public.organization_members;
CREATE POLICY "org_members_read_members" ON public.organization_members
  FOR SELECT TO authenticated
  USING (public.is_org_member(org_id));

DROP POLICY IF EXISTS "org_admins_manage_members" ON public.organization_members;
CREATE POLICY "org_admins_manage_members" ON public.organization_members
  FOR ALL TO authenticated
  USING (public.is_org_admin(org_id))
  WITH CHECK (public.is_org_admin(org_id));

DROP POLICY IF EXISTS "org_admins_manage_invites" ON public.organization_invites;
CREATE POLICY "org_admins_manage_invites" ON public.organization_invites
  FOR ALL TO authenticated
  USING (public.is_org_admin(org_id))
  WITH CHECK (public.is_org_admin(org_id));

DROP POLICY IF EXISTS "org_members_read_requests" ON public.requests;
CREATE POLICY "org_members_read_requests" ON public.requests
  FOR SELECT TO authenticated
  USING (public.can_read_org_request(org_id, user_id, site_id));

DROP POLICY IF EXISTS "org_members_update_requests" ON public.requests;
CREATE POLICY "org_members_update_requests" ON public.requests
  FOR UPDATE TO authenticated
  USING (public.can_edit_org_request(org_id, user_id, site_id))
  WITH CHECK (public.can_edit_org_request(org_id, user_id, site_id));

DROP POLICY IF EXISTS "org_admins_delete_requests" ON public.requests;
CREATE POLICY "org_admins_delete_requests" ON public.requests
  FOR DELETE TO authenticated
  USING (org_id IS NOT NULL AND public.is_org_admin(org_id));

DROP POLICY IF EXISTS "org_members_manage_items" ON public.request_items;
CREATE POLICY "org_members_manage_items" ON public.request_items
  FOR ALL TO authenticated
  USING (public.can_edit_org_request_by_key(user_id, request_id))
  WITH CHECK (public.can_edit_org_request_by_key(user_id, request_id));

DROP POLICY IF EXISTS "org_members_manage_invoices" ON public.request_invoices;
CREATE POLICY "org_members_manage_invoices" ON public.request_invoices
  FOR ALL TO authenticated
  USING (public.can_edit_org_request_by_key(user_id, request_id))
  WITH CHECK (public.can_edit_org_request_by_key(user_id, request_id));

DROP POLICY IF EXISTS "org_members_read_files" ON storage.objects;
CREATE POLICY "org_members_read_files" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'invoices'
    AND CASE
      WHEN (storage.foldername(name))[1] ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      THEN public.can_read_org_request_by_key(
        ((storage.foldername(name))[1])::uuid,
        (storage.foldername(name))[2]
      )
      ELSE FALSE
    END
  );

DROP POLICY IF EXISTS "org_members_write_files" ON storage.objects;
CREATE POLICY "org_members_write_files" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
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

DROP POLICY IF EXISTS "org_members_update_files" ON storage.objects;
CREATE POLICY "org_members_update_files" ON storage.objects
  FOR UPDATE TO authenticated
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

-- 5. RPC: создание компании со стартовым набором цехов/птичников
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
  v_existing_org UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Требуется вход в аккаунт';
  END IF;

  IF char_length(v_name) < 2 THEN
    RAISE EXCEPTION 'Укажите название компании (минимум 2 символа)';
  END IF;

  SELECT org_id INTO v_existing_org
  FROM public.organization_members
  WHERE user_id = v_uid AND is_active = true
  LIMIT 1;

  IF v_existing_org IS NOT NULL THEN
    RAISE EXCEPTION 'Вы уже состоите в компании';
  END IF;

  IF v_full_name = '' THEN
    SELECT COALESCE(NULLIF(trim(up.login_id), ''), NULLIF(split_part(au.email, '@', 1), ''), 'Руководитель')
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

  -- Стартовый набор объектов для птицеводства (админ может менять под свои площадки)
  INSERT INTO public.organization_sites (org_id, name, code, sort_order)
  VALUES
    (v_org_id, 'Птичники (основная площадка)', 'PT-1', 1),
    (v_org_id, 'Инкубаторий', 'INC', 2),
    (v_org_id, 'Кормоцех', 'FEED', 3),
    (v_org_id, 'Убойный цех', 'PROC', 4),
    (v_org_id, 'Ремзона / Котельная', 'ENG', 5);

  RETURN jsonb_build_object('orgId', v_org_id, 'name', v_name);
END;
$$;

-- 6. RPC: получение контекста текущей компании пользователя
CREATE OR REPLACE FUNCTION public.get_my_organization_context()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_membership public.organization_members%ROWTYPE;
  v_org public.organizations%ROWTYPE;
  v_members JSONB := '[]'::jsonb;
  v_sites JSONB := '[]'::jsonb;
  v_invites JSONB := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object(
      'organization', NULL,
      'membership', NULL,
      'members', '[]'::jsonb,
      'sites', '[]'::jsonb,
      'invites', '[]'::jsonb
    );
  END IF;

  SELECT m.* INTO v_membership
  FROM public.organization_members m
  WHERE m.user_id = v_uid AND m.is_active = true
  ORDER BY m.joined_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'organization', NULL,
      'membership', NULL,
      'members', '[]'::jsonb,
      'sites', '[]'::jsonb,
      'invites', '[]'::jsonb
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
    'invites', v_invites
  );
END;
$$;

-- 7. RPC: создание приглашения, предпросмотр до регистрации и принятие инвайта
CREATE OR REPLACE FUNCTION public.create_org_invite(
  p_org_id UUID,
  p_role TEXT,
  p_site_id UUID DEFAULT NULL,
  p_label TEXT DEFAULT '',
  p_max_uses INTEGER DEFAULT 5,
  p_days_valid INTEGER DEFAULT 14
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_code TEXT;
  v_invite public.organization_invites%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.is_org_admin(p_org_id) THEN
    RAISE EXCEPTION 'Только администратор компании может создавать приглашения';
  END IF;

  IF p_role NOT IN ('admin', 'director', 'buyer', 'initiator') THEN
    RAISE EXCEPTION 'Некорректная роль сотрудника';
  END IF;

  v_code := 'PTF-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  INSERT INTO public.organization_invites (
    org_id, code, role, site_id, label, max_uses, expires_at, created_by
  )
  VALUES (
    p_org_id,
    v_code,
    p_role,
    p_site_id,
    trim(COALESCE(p_label, '')),
    GREATEST(1, COALESCE(p_max_uses, 5)),
    now() + make_interval(days => GREATEST(1, COALESCE(p_days_valid, 14))),
    v_uid
  )
  RETURNING * INTO v_invite;

  RETURN jsonb_build_object(
    'id', v_invite.id,
    'orgId', v_invite.org_id,
    'code', v_invite.code,
    'role', v_invite.role,
    'siteId', v_invite.site_id,
    'label', v_invite.label,
    'maxUses', v_invite.max_uses,
    'usesCount', v_invite.uses_count,
    'expiresAt', v_invite.expires_at,
    'createdAt', v_invite.created_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.preview_org_invite(p_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_code TEXT := upper(trim(COALESCE(p_code, '')));
  v_inv public.organization_invites%ROWTYPE;
  v_org_name TEXT;
  v_site_name TEXT;
BEGIN
  IF v_code = '' THEN
    RETURN jsonb_build_object('valid', false, 'error', 'Код приглашения не указан');
  END IF;

  SELECT i.* INTO v_inv
  FROM public.organization_invites i
  WHERE upper(i.code) = v_code
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('valid', false, 'error', 'Приглашение не найдено');
  END IF;

  IF v_inv.expires_at < now() THEN
    RETURN jsonb_build_object('valid', false, 'error', 'Срок действия приглашения истёк');
  END IF;

  IF v_inv.uses_count >= v_inv.max_uses THEN
    RETURN jsonb_build_object('valid', false, 'error', 'Лимит использований приглашения исчерпан');
  END IF;

  SELECT name INTO v_org_name FROM public.organizations WHERE id = v_inv.org_id;
  IF v_inv.site_id IS NOT NULL THEN
    SELECT name INTO v_site_name FROM public.organization_sites WHERE id = v_inv.site_id;
  END IF;

  RETURN jsonb_build_object(
    'valid', true,
    'orgName', COALESCE(v_org_name, 'Компания'),
    'role', v_inv.role,
    'siteName', v_site_name,
    'label', v_inv.label,
    'expiresAt', v_inv.expires_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.accept_org_invite(
  p_code TEXT,
  p_full_name TEXT DEFAULT '',
  p_position TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_code TEXT := upper(trim(COALESCE(p_code, '')));
  v_inv public.organization_invites%ROWTYPE;
  v_org_name TEXT;
  v_full_name TEXT := trim(COALESCE(p_full_name, ''));
  v_position TEXT := trim(COALESCE(p_position, ''));
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Требуется вход в аккаунт';
  END IF;

  SELECT * INTO v_inv
  FROM public.organization_invites
  WHERE upper(code) = v_code
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Приглашение не найдено';
  END IF;

  IF v_inv.expires_at < now() THEN
    RAISE EXCEPTION 'Срок действия приглашения истёк';
  END IF;

  IF v_inv.uses_count >= v_inv.max_uses THEN
    RAISE EXCEPTION 'Лимит использований приглашения исчерпан';
  END IF;

  IF v_full_name = '' THEN
    SELECT COALESCE(
      NULLIF(trim(au.raw_user_meta_data->>'full_name'), ''),
      NULLIF(trim(up.login_id), ''),
      NULLIF(split_part(au.email, '@', 1), ''),
      'Сотрудник'
    )
    INTO v_full_name
    FROM auth.users au
    LEFT JOIN public.user_profiles up ON up.user_id = au.id
    WHERE au.id = v_uid;
  END IF;

  IF v_position = '' THEN
    SELECT COALESCE(NULLIF(trim(au.raw_user_meta_data->>'position'), ''), '')
    INTO v_position
    FROM auth.users au
    WHERE au.id = v_uid;
  END IF;

  INSERT INTO public.organization_members (
    org_id, user_id, role, full_name, position, site_id, is_active
  )
  VALUES (
    v_inv.org_id,
    v_uid,
    v_inv.role,
    COALESCE(v_full_name, ''),
    COALESCE(v_position, ''),
    v_inv.site_id,
    true
  )
  ON CONFLICT (org_id, user_id) DO UPDATE
  SET role = EXCLUDED.role,
      site_id = COALESCE(EXCLUDED.site_id, organization_members.site_id),
      full_name = CASE WHEN EXCLUDED.full_name <> '' THEN EXCLUDED.full_name ELSE organization_members.full_name END,
      position = CASE WHEN EXCLUDED.position <> '' THEN EXCLUDED.position ELSE organization_members.position END,
      is_active = true;

  UPDATE public.organization_invites
  SET uses_count = uses_count + 1
  WHERE id = v_inv.id;

  SELECT name INTO v_org_name FROM public.organizations WHERE id = v_inv.org_id;

  RETURN jsonb_build_object(
    'orgId', v_inv.org_id,
    'orgName', COALESCE(v_org_name, 'Компания'),
    'role', v_inv.role
  );
END;
$$;

-- 8. RPC: управление сотрудником, перенос личных заявок и закрепление снабженца
CREATE OR REPLACE FUNCTION public.update_org_member(
  p_org_id UUID,
  p_user_id UUID,
  p_role TEXT,
  p_site_id UUID DEFAULT NULL,
  p_full_name TEXT DEFAULT NULL,
  p_position TEXT DEFAULT NULL,
  p_is_active BOOLEAN DEFAULT true
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_active_admins INTEGER;
BEGIN
  IF NOT public.is_org_admin(p_org_id) THEN
    RAISE EXCEPTION 'Только администратор компании может менять права сотрудников';
  END IF;

  IF p_role NOT IN ('admin', 'director', 'buyer', 'initiator') THEN
    RAISE EXCEPTION 'Некорректная роль';
  END IF;

  IF p_role <> 'admin' OR NOT COALESCE(p_is_active, true) THEN
    SELECT count(*) INTO v_active_admins
    FROM public.organization_members
    WHERE org_id = p_org_id
      AND role = 'admin'
      AND is_active = true
      AND user_id <> p_user_id;

    IF v_active_admins = 0 THEN
      RAISE EXCEPTION 'В компании должен оставаться хотя бы один активный администратор';
    END IF;
  END IF;

  UPDATE public.organization_members
  SET role = p_role,
      site_id = p_site_id,
      full_name = COALESCE(trim(p_full_name), full_name),
      position = COALESCE(trim(p_position), position),
      is_active = COALESCE(p_is_active, true)
  WHERE org_id = p_org_id AND user_id = p_user_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.migrate_my_requests_to_org(
  p_org_id UUID,
  p_default_site_id UUID DEFAULT NULL
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_count INTEGER := 0;
BEGIN
  IF v_uid IS NULL OR NOT public.is_org_member(p_org_id) THEN
    RAISE EXCEPTION 'Вы не являетесь активным участником этой компании';
  END IF;

  UPDATE public.requests
  SET org_id = p_org_id,
      site_id = COALESCE(site_id, p_default_site_id)
  WHERE user_id = v_uid
    AND org_id IS NULL;

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.assign_request_buyer(
  p_request_owner_id UUID,
  p_request_id TEXT,
  p_buyer_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_req public.requests%ROWTYPE;
  v_buyer_name TEXT := '';
  v_now TIMESTAMPTZ := now();
  v_note TEXT;
  v_history JSONB;
  v_notification_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Требуется вход в аккаунт';
  END IF;

  SELECT * INTO v_req
  FROM public.requests
  WHERE user_id = p_request_owner_id AND id = p_request_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Заявка не найдена';
  END IF;

  IF v_req.org_id IS NULL THEN
    RAISE EXCEPTION 'Закрепление снабженца доступно только для заявок компании';
  END IF;

  IF NOT public.can_edit_org_request(v_req.org_id, v_req.user_id, v_req.site_id) THEN
    RAISE EXCEPTION 'Нет прав для изменения этой заявки';
  END IF;

  IF p_buyer_id IS NOT NULL THEN
    SELECT COALESCE(NULLIF(trim(m.full_name), ''), '@' || NULLIF(trim(up.login_id), ''), split_part(au.email, '@', 1), 'Снабженец')
    INTO v_buyer_name
    FROM public.organization_members m
    LEFT JOIN auth.users au ON au.id = m.user_id
    LEFT JOIN public.user_profiles up ON up.user_id = m.user_id
    WHERE m.org_id = v_req.org_id AND m.user_id = p_buyer_id AND m.is_active = true
    LIMIT 1;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Выбранный сотрудник не найден в компании';
    END IF;
    v_note := 'Назначен ответственный снабженец: ' || v_buyer_name;
  ELSE
    v_buyer_name := '';
    v_note := 'Ответственный снабженец снят с заявки';
  END IF;

  v_history := COALESCE(v_req.status_history, '[]'::jsonb) || jsonb_build_array(
    jsonb_build_object(
      'status', v_req.status,
      'changedAt', to_char(v_now AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'note', v_note
    )
  );

  UPDATE public.requests
  SET assigned_buyer_id = p_buyer_id,
      assigned_buyer_name = v_buyer_name,
      status_history = v_history
  WHERE user_id = p_request_owner_id AND id = p_request_id;

  IF p_buyer_id IS NOT NULL AND p_buyer_id <> v_uid THEN
    INSERT INTO public.app_notifications (
      user_id, actor_email, type, request_id, request_owner_id, title, body
    )
    VALUES (
      p_buyer_id,
      v_buyer_name,
      'buyer_assigned',
      p_request_id,
      p_request_owner_id,
      'Вам передана заявка: ' || v_req.title,
      'Откройте заявку во вкладке «Заявки» для подбора счёта и поставки'
    )
    RETURNING id INTO v_notification_id;
  END IF;

  RETURN jsonb_build_object(
    'assignedBuyerId', p_buyer_id,
    'assignedBuyerName', v_buyer_name,
    'notificationId', v_notification_id
  );
END;
$$;

-- 9. Обновляем send_request_for_approval и decide_request_approval для работы с заявками коллег в компании
DROP FUNCTION IF EXISTS public.send_request_for_approval(TEXT, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.send_request_for_approval(TEXT, TEXT, TEXT, TEXT, UUID);

CREATE OR REPLACE FUNCTION public.send_request_for_approval(
  p_request_id TEXT,
  p_approver_email TEXT,
  p_comment TEXT DEFAULT '',
  p_target_type TEXT DEFAULT 'auto',
  p_request_owner_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_target_owner_id UUID := COALESCE(p_request_owner_id, auth.uid());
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

  SELECT * INTO v_req
  FROM public.requests
  WHERE user_id = v_target_owner_id AND id = p_request_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Заявка не найдена';
  END IF;

  IF v_req.user_id <> v_uid
     AND NOT public.can_edit_org_request(v_req.org_id, v_req.user_id, v_req.site_id) THEN
    RAISE EXCEPTION 'Нет прав для отправки этой заявки на согласование';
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
  WHERE id = v_req.user_id;

  SELECT COALESCE(lower(login_id), '') INTO v_owner_login
  FROM public.user_profiles
  WHERE user_id = v_req.user_id;

  IF v_mode = 'login' THEN
    v_approver_login := lower(trim(ltrim(v_raw_target, '@')));
    IF v_approver_login !~ '^[a-z0-9][a-z0-9._-]{2,31}$' THEN
      RAISE EXCEPTION 'Укажите корректный логин руководителя (3–32 символа: латиница, цифры, ., _, -)';
    END IF;

    SELECT user_id INTO v_approver_id
    FROM public.user_profiles
    WHERE lower(login_id) = v_approver_login
    LIMIT 1;

    IF v_approver_id = v_uid THEN
      RAISE EXCEPTION 'Нельзя отправить заявку на согласование самому себе';
    END IF;

    IF v_approver_id IS NOT NULL THEN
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

    SELECT id INTO v_approver_id
    FROM auth.users
    WHERE lower(email) = v_approver_email
    LIMIT 1;

    IF v_approver_id = v_uid THEN
      RAISE EXCEPTION 'Нельзя отправить заявку на согласование самому себе';
    END IF;

    IF v_approver_id IS NOT NULL THEN
      SELECT COALESCE(lower(login_id), '') INTO v_approver_login
      FROM public.user_profiles
      WHERE user_id = v_approver_id;
    END IF;

    v_approver_key := 'email:' || v_approver_email;
    v_target_label := v_approver_email;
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
    WHERE user_id = v_req.user_id AND id = p_request_id;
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
    v_req.user_id,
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

  SELECT COALESCE(
    NULLIF('@' || NULLIF(trim(up.login_id), ''), '@'),
    NULLIF(lower(au.email), ''),
    'сотрудника'
  )
  INTO v_sender_label
  FROM auth.users au
  LEFT JOIN public.user_profiles up ON up.user_id = au.id
  WHERE au.id = v_uid;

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
      v_req.user_id,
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
    user_id, actor_email, type, request_id, request_owner_id, title, body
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

  -- Если заявкой занимается отдельный снабженец в компании, уведомляем и его
  IF v_req.assigned_buyer_id IS NOT NULL
     AND v_req.assigned_buyer_id <> v_approval.owner_id
     AND v_req.assigned_buyer_id <> v_uid THEN
    INSERT INTO public.app_notifications (
      user_id, actor_email, type, request_id, request_owner_id, title, body
    )
    VALUES (
      v_req.assigned_buyer_id,
      v_actor_label,
      v_notif_type,
      v_approval.request_id,
      v_approval.owner_id,
      v_notif_title,
      v_notif_body
    );
  END IF;

  RETURN jsonb_build_object(
    'approvalId', p_approval_id,
    'ownerId', v_approval.owner_id,
    'notificationId', v_notification_id,
    'requestTitle', v_req.title,
    'decision', p_decision
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_organization(TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_my_organization_context() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_org_invite(UUID, TEXT, UUID, TEXT, INTEGER, INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.preview_org_invite(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.accept_org_invite(TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.update_org_member(UUID, UUID, TEXT, UUID, TEXT, TEXT, BOOLEAN) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.migrate_my_requests_to_org(UUID, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.assign_request_buyer(UUID, TEXT, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.send_request_for_approval(TEXT, TEXT, TEXT, TEXT, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.decide_request_approval(UUID, TEXT, TEXT) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.create_organization(TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_organization_context() TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_org_invite(UUID, TEXT, UUID, TEXT, INTEGER, INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION public.preview_org_invite(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.accept_org_invite(TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_org_member(UUID, UUID, TEXT, UUID, TEXT, TEXT, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.migrate_my_requests_to_org(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.assign_request_buyer(UUID, TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.send_request_for_approval(TEXT, TEXT, TEXT, TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decide_request_approval(UUID, TEXT, TEXT) TO authenticated;
