-- Безопасная идемпотентная миграция: саморедактирование ФИО и должности любым активным сотрудником компании.
-- НЕ содержит DROP/DELETE и разрешает пользователю обновлять только собственные записи (user_id = auth.uid()).

CREATE OR REPLACE FUNCTION public.update_my_org_profile(
  p_full_name TEXT,
  p_position TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_full_name TEXT := trim(COALESCE(p_full_name, ''));
  v_position TEXT := CASE
    WHEN p_position IS NULL THEN NULL
    ELSE left(trim(p_position), 160)
  END;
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
      position = CASE WHEN v_position IS NULL THEN position ELSE v_position END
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

REVOKE ALL ON FUNCTION public.update_my_org_profile(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_my_org_profile(TEXT, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
