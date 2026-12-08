-- =============================================================================
-- Миграция v7: Безопасные ключи доступа (приглашения) в компанию, отзыв и префикс по названию
-- =============================================================================

-- 1. Колонка мягкого отзыва ключей доступа
ALTER TABLE public.organization_invites
  ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ NULL;

-- 2. Хелпер нормализации кода (без пробелов и дефисов, верхний регистр)
CREATE OR REPLACE FUNCTION public.normalize_org_invite_code(p_code TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT regexp_replace(upper(trim(COALESCE(p_code, ''))), '[^A-Z0-9]', '', 'g');
$$;

-- 3. Хелпер формирования латинского префикса из названия компании (напр. «Агрофирма Липецк» -> 'AL')
CREATE OR REPLACE FUNCTION public.build_org_invite_prefix(p_org_name TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_clean TEXT;
  v_words TEXT[];
  v_word TEXT;
  v_translit TEXT;
  v_prefix TEXT := '';
  v_first_translit TEXT := '';
BEGIN
  v_clean := upper(trim(COALESCE(p_org_name, '')));
  -- Убираем кавычки и организационно-правовые формы
  v_clean := regexp_replace(v_clean, '[«»"''`„“]', ' ', 'g');
  v_clean := regexp_replace(v_clean, '(^|\s)(ООО|ОАО|ЗАО|ПАО|АО|ИП|ГК|ТД|НПО|ПК|ФГБУ|МУП|ГУП)(\s|$)', ' ', 'g');
  v_clean := regexp_replace(v_clean, '[^A-ZА-ЯЁ0-9]+', ' ', 'g');
  v_clean := trim(v_clean);

  IF v_clean = '' THEN
    RETURN 'ZVK';
  END IF;

  v_words := regexp_split_to_array(v_clean, '\s+');

  FOREACH v_word IN ARRAY v_words LOOP
    IF length(v_word) = 0 THEN CONTINUE; END IF;
    v_translit := translate(
      v_word,
      'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ',
      'ABVGDEEZIIKLMNOPRSTUFHCCHSSSYEYUA'
    );
    v_translit := regexp_replace(v_translit, '[^A-Z]', '', 'g');
    IF length(v_translit) > 0 THEN
      IF v_first_translit = '' THEN
        v_first_translit := v_translit;
      END IF;
      v_prefix := v_prefix || substr(v_translit, 1, 1);
      EXIT WHEN length(v_prefix) >= 3;
    END IF;
  END LOOP;

  IF length(v_prefix) = 1 AND length(v_first_translit) >= 2 THEN
    v_prefix := substr(v_first_translit, 1, 2);
  END IF;

  IF length(v_prefix) < 2 THEN
    RETURN 'ZVK';
  END IF;

  RETURN substr(v_prefix, 1, 3);
END;
$$;

-- 4. Обновление create_org_invite: префикс компании + 6 символов без 0,O,1,I,L, по умолчанию 7 дней
CREATE OR REPLACE FUNCTION public.create_org_invite(
  p_org_id UUID,
  p_role TEXT,
  p_site_id UUID DEFAULT NULL,
  p_label TEXT DEFAULT '',
  p_max_uses INTEGER DEFAULT 5,
  p_days_valid INTEGER DEFAULT 7
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_org_name TEXT;
  v_prefix TEXT;
  v_alphabet CONSTANT TEXT := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_suffix TEXT;
  v_code TEXT;
  v_attempt INTEGER := 0;
  v_i INTEGER;
  v_rand_idx INTEGER;
  v_invite public.organization_invites%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.is_org_admin(p_org_id) THEN
    RAISE EXCEPTION 'Только администратор компании может выпускать ключи доступа';
  END IF;

  IF p_role NOT IN ('admin', 'director', 'buyer', 'initiator') THEN
    RAISE EXCEPTION 'Некорректная роль сотрудника';
  END IF;

  SELECT name INTO v_org_name FROM public.organizations WHERE id = p_org_id;
  v_prefix := public.build_org_invite_prefix(v_org_name);

  LOOP
    v_attempt := v_attempt + 1;
    v_suffix := '';
    FOR v_i IN 1..6 LOOP
      v_rand_idx := 1 + floor(random() * length(v_alphabet))::INTEGER;
      IF v_rand_idx > length(v_alphabet) THEN v_rand_idx := length(v_alphabet); END IF;
      v_suffix := v_suffix || substr(v_alphabet, v_rand_idx, 1);
    END LOOP;
    v_code := v_prefix || '-' || v_suffix;

    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.organization_invites
      WHERE public.normalize_org_invite_code(code) = public.normalize_org_invite_code(v_code)
    ) OR v_attempt >= 20;
  END LOOP;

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
    now() + make_interval(days => GREATEST(1, COALESCE(p_days_valid, 7))),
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

-- 5. Мягкий отзыв ключа доступа (только админ компании)
CREATE OR REPLACE FUNCTION public.revoke_org_invite(p_invite_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_org_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Требуется вход в аккаунт';
  END IF;

  SELECT org_id INTO v_org_id
  FROM public.organization_invites
  WHERE id = p_invite_id;

  IF v_org_id IS NULL THEN
    RAISE EXCEPTION 'Ключ доступа не найден';
  END IF;

  IF NOT public.is_org_admin(v_org_id) THEN
    RAISE EXCEPTION 'Только администратор компании может отзывать ключи доступа';
  END IF;

  UPDATE public.organization_invites
  SET revoked_at = now()
  WHERE id = p_invite_id
    AND revoked_at IS NULL;
END;
$$;

-- 6. preview_org_invite: строго для authenticated, нормализованный поиск, alreadyMember и revoked_at
CREATE OR REPLACE FUNCTION public.preview_org_invite(p_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_norm TEXT := public.normalize_org_invite_code(p_code);
  v_inv public.organization_invites%ROWTYPE;
  v_org_name TEXT;
  v_site_name TEXT;
  v_already_member BOOLEAN := false;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('valid', false, 'error', 'Требуется вход в аккаунт');
  END IF;

  IF v_norm = '' THEN
    RETURN jsonb_build_object('valid', false, 'error', 'Код доступа не указан');
  END IF;

  SELECT i.* INTO v_inv
  FROM public.organization_invites i
  WHERE public.normalize_org_invite_code(i.code) = v_norm
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('valid', false, 'error', 'Ключ доступа не найден');
  END IF;

  IF v_inv.revoked_at IS NOT NULL THEN
    RETURN jsonb_build_object('valid', false, 'error', 'Ключ доступа отозван администратором');
  END IF;

  IF v_inv.expires_at < now() THEN
    RETURN jsonb_build_object('valid', false, 'error', 'Срок действия ключа доступа истёк');
  END IF;

  IF v_inv.uses_count >= v_inv.max_uses THEN
    RETURN jsonb_build_object('valid', false, 'error', 'Лимит использований ключа доступа исчерпан');
  END IF;

  SELECT name INTO v_org_name FROM public.organizations WHERE id = v_inv.org_id;
  IF v_inv.site_id IS NOT NULL THEN
    SELECT name INTO v_site_name FROM public.organization_sites WHERE id = v_inv.site_id;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.organization_members m
    WHERE m.org_id = v_inv.org_id
      AND m.user_id = v_uid
      AND m.is_active = true
  ) INTO v_already_member;

  RETURN jsonb_build_object(
    'valid', true,
    'orgId', v_inv.org_id,
    'orgName', COALESCE(v_org_name, 'Компания'),
    'role', v_inv.role,
    'siteName', v_site_name,
    'label', v_inv.label,
    'expiresAt', v_inv.expires_at,
    'alreadyMember', v_already_member
  );
END;
$$;

-- 7. accept_org_invite: атомарно, нормализованный поиск, не меняет роль и не тратит uses_count для alreadyMember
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
  v_norm TEXT := public.normalize_org_invite_code(p_code);
  v_inv public.organization_invites%ROWTYPE;
  v_existing public.organization_members%ROWTYPE;
  v_org_name TEXT;
  v_full_name TEXT := trim(COALESCE(p_full_name, ''));
  v_position TEXT := trim(COALESCE(p_position, ''));
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Требуется вход в аккаунт';
  END IF;

  IF v_norm = '' THEN
    RAISE EXCEPTION 'Код доступа не указан';
  END IF;

  SELECT * INTO v_inv
  FROM public.organization_invites
  WHERE public.normalize_org_invite_code(code) = v_norm
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ключ доступа не найден';
  END IF;

  IF v_inv.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'Ключ доступа отозван администратором';
  END IF;

  IF v_inv.expires_at < now() THEN
    RAISE EXCEPTION 'Срок действия ключа доступа истёк';
  END IF;

  SELECT name INTO v_org_name FROM public.organizations WHERE id = v_inv.org_id;

  -- Если пользователь уже активный участник — не перезаписываем роль и не списываем uses_count
  SELECT * INTO v_existing
  FROM public.organization_members
  WHERE org_id = v_inv.org_id
    AND user_id = v_uid
    AND is_active = true
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'orgId', v_inv.org_id,
      'orgName', COALESCE(v_org_name, 'Компания'),
      'role', v_existing.role,
      'alreadyMember', true
    );
  END IF;

  IF v_inv.uses_count >= v_inv.max_uses THEN
    RAISE EXCEPTION 'Лимит использований ключа доступа исчерпан';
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

  RETURN jsonb_build_object(
    'orgId', v_inv.org_id,
    'orgName', COALESCE(v_org_name, 'Компания'),
    'role', v_inv.role,
    'alreadyMember', false
  );
END;
$$;

-- 8. Обновление get_my_organization_context: в списке активных ключей скрываем отозванные/просроченные/исчерпанные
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
    WHERE i.org_id = v_membership.org_id
      AND i.revoked_at IS NULL
      AND i.expires_at > now()
      AND i.uses_count < i.max_uses;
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

-- 9. Права доступа: строго authenticated (закрываем preview_org_invite от anon)
REVOKE ALL ON FUNCTION public.preview_org_invite(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.preview_org_invite(TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.accept_org_invite(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_org_invite(TEXT, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.create_org_invite(UUID, TEXT, UUID, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_org_invite(UUID, TEXT, UUID, TEXT, INTEGER, INTEGER) TO authenticated;

REVOKE ALL ON FUNCTION public.revoke_org_invite(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_org_invite(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.get_my_organization_context(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_organization_context(UUID) TO authenticated;
