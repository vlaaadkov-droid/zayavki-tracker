-- =============================================================================
-- Миграция v6: новый формат ключей доступа в компанию (ZVK-XXXXXX вместо PTF-XXXXXX)
-- Обратная совместимость: preview_org_invite и accept_org_invite работают по точному code,
-- поэтому все ранее выпущенные ключи PTF-XXXXXX продолжают действовать без изменений.
-- =============================================================================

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
    RAISE EXCEPTION 'Только администратор компании может выпускать ключи доступа';
  END IF;

  IF p_role NOT IN ('admin', 'director', 'buyer', 'initiator') THEN
    RAISE EXCEPTION 'Некорректная роль сотрудника';
  END IF;

  v_code := 'ZVK-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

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
