-- Безопасная идемпотентная миграция v11: аватарка и мини-анкета сотрудников компании.
-- НЕ содержит DROP/DELETE. Разрешает сотруднику обновлять только собственный профиль (user_id = auth.uid()).

ALTER TABLE public.organization_members
  ADD COLUMN IF NOT EXISTS avatar_url TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS phone TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS telegram TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS birthday TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS work_schedule TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS bio TEXT DEFAULT '';

CREATE OR REPLACE FUNCTION public.get_org_member_profiles(
  p_org_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_is_member BOOLEAN := FALSE;
  v_result JSONB;
BEGIN
  IF v_uid IS NULL OR p_org_id IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.organization_members m
    WHERE m.org_id = p_org_id
      AND m.user_id = v_uid
      AND m.is_active = TRUE
  ) INTO v_is_member;

  IF NOT v_is_member THEN
    RETURN '[]'::jsonb;
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'userId', m.user_id,
        'avatarUrl', COALESCE(m.avatar_url, ''),
        'phone', COALESCE(m.phone, ''),
        'telegram', COALESCE(m.telegram, ''),
        'birthday', COALESCE(m.birthday, ''),
        'workSchedule', COALESCE(m.work_schedule, ''),
        'bio', COALESCE(m.bio, '')
      )
    ),
    '[]'::jsonb
  )
  INTO v_result
  FROM public.organization_members m
  WHERE m.org_id = p_org_id;

  RETURN COALESCE(v_result, '[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.get_org_member_profiles(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_org_member_profiles(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.update_my_org_profile_extended(
  p_full_name TEXT,
  p_position TEXT DEFAULT NULL,
  p_avatar_url TEXT DEFAULT NULL,
  p_phone TEXT DEFAULT NULL,
  p_telegram TEXT DEFAULT NULL,
  p_birthday TEXT DEFAULT NULL,
  p_work_schedule TEXT DEFAULT NULL,
  p_bio TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_full_name TEXT := trim(COALESCE(p_full_name, ''));
  v_position TEXT := CASE WHEN p_position IS NULL THEN NULL ELSE left(trim(p_position), 160) END;
  v_avatar TEXT := CASE WHEN p_avatar_url IS NULL THEN NULL ELSE left(trim(p_avatar_url), 90000) END;
  v_phone TEXT := CASE WHEN p_phone IS NULL THEN NULL ELSE left(trim(p_phone), 60) END;
  v_telegram TEXT := CASE WHEN p_telegram IS NULL THEN NULL ELSE left(trim(p_telegram), 80) END;
  v_birthday TEXT := CASE WHEN p_birthday IS NULL THEN NULL ELSE left(trim(p_birthday), 40) END;
  v_schedule TEXT := CASE WHEN p_work_schedule IS NULL THEN NULL ELSE left(trim(p_work_schedule), 120) END;
  v_bio TEXT := CASE WHEN p_bio IS NULL THEN NULL ELSE left(trim(p_bio), 500) END;
  v_updated INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Необходима авторизация';
  END IF;

  IF length(v_full_name) < 2 THEN
    RAISE EXCEPTION 'Укажите имя и фамилию (минимум 2 символа)';
  END IF;

  IF length(v_full_name) > 160 THEN
    v_full_name := left(v_full_name, 160);
  END IF;

  UPDATE public.organization_members
  SET full_name = v_full_name,
      position = COALESCE(v_position, position),
      avatar_url = COALESCE(v_avatar, avatar_url),
      phone = COALESCE(v_phone, phone),
      telegram = COALESCE(v_telegram, telegram),
      birthday = COALESCE(v_birthday, birthday),
      work_schedule = COALESCE(v_schedule, work_schedule),
      bio = COALESCE(v_bio, bio)
  WHERE user_id = v_uid;

  GET DIAGNOSTICS v_updated = ROW_COUNT;

  UPDATE public.requests
  SET assigned_buyer_name = v_full_name
  WHERE assigned_buyer_id = v_uid;

  RETURN jsonb_build_object(
    'full_name', v_full_name,
    'position', COALESCE(v_position, ''),
    'updated_memberships', v_updated
  );
END;
$$;

REVOKE ALL ON FUNCTION public.update_my_org_profile_extended(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_my_org_profile_extended(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
