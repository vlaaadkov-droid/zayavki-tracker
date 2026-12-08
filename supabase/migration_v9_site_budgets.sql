-- =============================================================================
-- Миграция v9: Бюджетный контролёр по площадкам (site_budgets + budget_month)
-- =============================================================================

-- 1. Таблица месячных лимитов площадок
CREATE TABLE IF NOT EXISTS public.site_budgets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  site_id UUID NOT NULL REFERENCES public.organization_sites(id) ON DELETE CASCADE,
  period_month TEXT NOT NULL CHECK (period_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  limit_amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (limit_amount >= 0),
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT site_budgets_org_site_month_unique UNIQUE (org_id, site_id, period_month)
);

CREATE INDEX IF NOT EXISTS idx_site_budgets_org_month
  ON public.site_budgets(org_id, period_month);

-- 2. Поле budget_month в таблице заявок
ALTER TABLE public.requests
  ADD COLUMN IF NOT EXISTS budget_month TEXT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'requests_budget_month_check'
      AND conrelid = 'public.requests'::regclass
  ) THEN
    ALTER TABLE public.requests
      ADD CONSTRAINT requests_budget_month_check
      CHECK (budget_month IS NULL OR budget_month ~ '^\d{4}-(0[1-9]|1[0-2])$');
  END IF;
END $$;

-- 3. Хелперы прав: управление (director/admin/owner) и просмотр (с настройкой ролей в settings)
CREATE OR REPLACE FUNCTION public.is_org_budget_manager(p_org_id UUID)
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
      AND m.role IN ('director', 'admin')
  )
  OR EXISTS (
    SELECT 1
    FROM public.organizations o
    WHERE o.id = p_org_id
      AND o.created_by = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.can_view_org_budgets(p_org_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_org_budget_manager(p_org_id)
  OR EXISTS (
    SELECT 1
    FROM public.organization_members m
    JOIN public.organizations o ON o.id = m.org_id
    WHERE m.org_id = p_org_id
      AND m.user_id = auth.uid()
      AND m.is_active = true
      AND COALESCE(o.settings->'budgetViewerRoles', '["initiator"]'::jsonb) ? m.role
  );
$$;

REVOKE ALL ON FUNCTION public.is_org_budget_manager(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_org_budget_manager(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.can_view_org_budgets(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_org_budgets(UUID) TO authenticated;

-- 4. RLS на site_budgets
ALTER TABLE public.site_budgets ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.site_budgets TO authenticated;

DROP POLICY IF EXISTS "org_budget_viewers_select" ON public.site_budgets;
CREATE POLICY "org_budget_viewers_select" ON public.site_budgets
  FOR SELECT TO authenticated
  USING (public.can_view_org_budgets(org_id));

DROP POLICY IF EXISTS "org_budget_managers_insert" ON public.site_budgets;
CREATE POLICY "org_budget_managers_insert" ON public.site_budgets
  FOR INSERT TO authenticated
  WITH CHECK (public.is_org_budget_manager(org_id));

DROP POLICY IF EXISTS "org_budget_managers_update" ON public.site_budgets;
CREATE POLICY "org_budget_managers_update" ON public.site_budgets
  FOR UPDATE TO authenticated
  USING (public.is_org_budget_manager(org_id))
  WITH CHECK (public.is_org_budget_manager(org_id));

DROP POLICY IF EXISTS "org_budget_managers_delete" ON public.site_budgets;
CREATE POLICY "org_budget_managers_delete" ON public.site_budgets
  FOR DELETE TO authenticated
  USING (public.is_org_budget_manager(org_id));
