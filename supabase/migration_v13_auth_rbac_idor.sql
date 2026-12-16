-- =============================================================================
-- Миграция v13: Аутентификация, RBAC и защита от IDOR (горизонтального/межкомпанейского доступа)
-- Полностью идемпотентна; не содержит DROP TABLE или DELETE пользовательских данных.
-- =============================================================================

-- 1. Отзыв устаревшей одноразовой функции claim_legacy_data() (если она присутствует в БД)
DO $$
BEGIN
  IF to_regprocedure('public.claim_legacy_data()') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION public.claim_legacy_data() FROM PUBLIC, anon, authenticated;
  END IF;
END $$;

-- 2. Межкомпанейская защита (Cross-Tenant IDOR): проверка членства и принадлежности площадки компании
CREATE OR REPLACE FUNCTION public.trg_requests_enforce_org_membership()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NOT NULL AND NEW.org_id IS NOT NULL THEN
    IF NOT public.is_org_member(NEW.org_id) THEN
      RAISE EXCEPTION 'Нет доступа к указанной компании';
    END IF;

    IF NEW.site_id IS NOT NULL AND NOT EXISTS (
      SELECT 1
      FROM public.organization_sites s
      WHERE s.id = NEW.site_id
        AND s.org_id = NEW.org_id
    ) THEN
      RAISE EXCEPTION 'Указанная площадка не принадлежит компании';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_requests_enforce_org_membership ON public.requests;
CREATE TRIGGER trg_requests_enforce_org_membership
  BEFORE INSERT OR UPDATE ON public.requests
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_requests_enforce_org_membership();

CREATE OR REPLACE FUNCTION public.trg_catalog_items_enforce_org_membership()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NOT NULL AND NEW.org_id IS NOT NULL THEN
    IF NOT public.is_org_member(NEW.org_id) THEN
      RAISE EXCEPTION 'Нет доступа к каталогу указанной компании';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_catalog_items_enforce_org_membership ON public.catalog_items;
CREATE TRIGGER trg_catalog_items_enforce_org_membership
  BEFORE INSERT OR UPDATE ON public.catalog_items
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_catalog_items_enforce_org_membership();

-- 3. Защита от горизонтального IDOR: изоляция чужих черновиков и ограничение прав редактирования
CREATE OR REPLACE FUNCTION public.can_edit_org_request_by_key(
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
  v_uid UUID := auth.uid();
  v_org_id UUID;
  v_site_id UUID;
  v_status TEXT;
  v_role TEXT;
  v_member_site UUID;
BEGIN
  IF v_uid IS NULL OR p_owner_id IS NULL OR p_request_id IS NULL THEN
    RETURN FALSE;
  END IF;

  SELECT r.org_id, r.site_id, r.status
  INTO v_org_id, v_site_id, v_status
  FROM public.requests r
  WHERE r.user_id = p_owner_id
    AND r.id = p_request_id
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  -- Автор заявки всегда может редактировать свою заявку (включая черновики)
  IF p_owner_id = v_uid THEN
    RETURN TRUE;
  END IF;

  -- Личные заявки (без компании) доступны только владельцу
  IF v_org_id IS NULL THEN
    RETURN FALSE;
  END IF;

  -- Чужой черновик не может редактировать никто, кроме автора
  IF COALESCE(v_status, 'draft') = 'draft' THEN
    RETURN FALSE;
  END IF;

  SELECT m.role, m.site_id
  INTO v_role, v_member_site
  FROM public.organization_members m
  WHERE m.org_id = v_org_id
    AND m.user_id = v_uid
    AND m.is_active = true
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  -- Руководитель не редактирует заявки на этапе подбора счёта снабженцем
  IF v_role = 'director' AND v_status = 'waiting_invoice' THEN
    RETURN FALSE;
  END IF;

  IF v_role IN ('admin', 'director', 'buyer') THEN
    RETURN TRUE;
  END IF;

  -- Инициатор своей площадки может отмечать приход на этапе доставки/частичной приёмки
  IF v_role = 'initiator'
     AND v_site_id IS NOT NULL
     AND v_member_site IS NOT NULL
     AND v_site_id = v_member_site
     AND v_status IN ('in_delivery', 'partial') THEN
    RETURN TRUE;
  END IF;

  RETURN FALSE;
END;
$$;

REVOKE ALL ON FUNCTION public.can_edit_org_request_by_key(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_edit_org_request_by_key(UUID, TEXT) TO authenticated;

DROP POLICY IF EXISTS "org_members_update_requests" ON public.requests;
CREATE POLICY "org_members_update_requests" ON public.requests
  FOR UPDATE TO authenticated
  USING (public.can_edit_org_request_by_key(user_id, id))
  WITH CHECK (public.can_edit_org_request_by_key(user_id, id));

-- 4. Усиление админского RBAC: проверка принадлежности площадки в update_org_member и защита удаления поставщиков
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

  IF p_site_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.organization_sites s
    WHERE s.id = p_site_id
      AND s.org_id = p_org_id
  ) THEN
    RAISE EXCEPTION 'Указанная площадка не принадлежит этой компании';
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

REVOKE ALL ON FUNCTION public.update_org_member(UUID, UUID, TEXT, UUID, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_org_member(UUID, UUID, TEXT, UUID, TEXT, TEXT, BOOLEAN) TO authenticated;

DROP POLICY IF EXISTS "org_members_manage_suppliers" ON public.organization_suppliers;
DROP POLICY IF EXISTS "org_members_select_suppliers" ON public.organization_suppliers;
DROP POLICY IF EXISTS "org_members_insert_suppliers" ON public.organization_suppliers;
DROP POLICY IF EXISTS "org_members_update_suppliers" ON public.organization_suppliers;
DROP POLICY IF EXISTS "org_managers_delete_suppliers" ON public.organization_suppliers;

CREATE POLICY "org_members_select_suppliers" ON public.organization_suppliers
  FOR SELECT TO authenticated
  USING (public.is_org_member(org_id));

CREATE POLICY "org_members_insert_suppliers" ON public.organization_suppliers
  FOR INSERT TO authenticated
  WITH CHECK (public.is_org_member(org_id));

CREATE POLICY "org_members_update_suppliers" ON public.organization_suppliers
  FOR UPDATE TO authenticated
  USING (public.is_org_member(org_id))
  WITH CHECK (public.is_org_member(org_id));

CREATE POLICY "org_managers_delete_suppliers" ON public.organization_suppliers
  FOR DELETE TO authenticated
  USING (
    created_by = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.organization_members m
      WHERE m.org_id = organization_suppliers.org_id
        AND m.user_id = auth.uid()
        AND m.is_active = true
        AND m.role IN ('admin', 'director', 'buyer')
    )
  );

NOTIFY pgrst, 'reload schema';
