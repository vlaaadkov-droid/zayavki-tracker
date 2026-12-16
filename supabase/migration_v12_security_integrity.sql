-- =============================================================================
-- Миграция v12: Безопасность БД, серверный пересчёт сумм и сверка бюджетов
-- Полностью идемпотентна; не содержит DROP TABLE или DELETE пользовательских данных.
-- =============================================================================

-- 1. Закрытие анонимного доступа к таблицам/последовательностям и усиление RLS на site_budgets
REVOKE ALL ON TABLE public.site_budgets FROM anon;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;

DROP POLICY IF EXISTS "org_budget_managers_insert" ON public.site_budgets;
CREATE POLICY "org_budget_managers_insert" ON public.site_budgets
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_org_budget_manager(org_id)
    AND EXISTS (
      SELECT 1
      FROM public.organization_sites s
      WHERE s.id = site_budgets.site_id
        AND s.org_id = site_budgets.org_id
    )
  );

DROP POLICY IF EXISTS "org_budget_managers_update" ON public.site_budgets;
CREATE POLICY "org_budget_managers_update" ON public.site_budgets
  FOR UPDATE TO authenticated
  USING (public.is_org_budget_manager(org_id))
  WITH CHECK (
    public.is_org_budget_manager(org_id)
    AND EXISTS (
      SELECT 1
      FROM public.organization_sites s
      WHERE s.id = site_budgets.site_id
        AND s.org_id = site_budgets.org_id
    )
  );

-- 2. Приведение возможных устаревших отрицательных значений к >= 0 и CHECK-ограничения
UPDATE public.request_items
SET
  quantity = GREATEST(0, COALESCE(quantity, 0)),
  price = GREATEST(0, COALESCE(price, 0)),
  received_quantity = LEAST(
    GREATEST(0, COALESCE(quantity, 0)),
    GREATEST(0, COALESCE(received_quantity, 0))
  ),
  sum = ROUND(GREATEST(0, COALESCE(quantity, 0)) * GREATEST(0, COALESCE(price, 0)), 2)
WHERE quantity < 0
   OR price < 0
   OR received_quantity < 0
   OR received_quantity > GREATEST(0, COALESCE(quantity, 0))
   OR sum < 0
   OR sum IS DISTINCT FROM ROUND(GREATEST(0, COALESCE(quantity, 0)) * GREATEST(0, COALESCE(price, 0)), 2);

UPDATE public.request_invoices
SET amount = GREATEST(0, amount)
WHERE amount IS NOT NULL AND amount < 0;

UPDATE public.requests
SET
  total_amount = GREATEST(0, COALESCE(total_amount, 0)),
  invoice_amount = CASE
    WHEN invoice_amount IS NOT NULL AND invoice_amount < 0 THEN 0
    ELSE invoice_amount
  END
WHERE total_amount < 0 OR (invoice_amount IS NOT NULL AND invoice_amount < 0);

UPDATE public.catalog_items
SET
  last_price = GREATEST(0, COALESCE(last_price, 0)),
  previous_price = CASE
    WHEN previous_price IS NOT NULL AND previous_price < 0 THEN 0
    ELSE previous_price
  END,
  total_quantity_ordered = GREATEST(0, COALESCE(total_quantity_ordered, 0))
WHERE last_price < 0
   OR (previous_price IS NOT NULL AND previous_price < 0)
   OR total_quantity_ordered < 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'request_items_non_negative_check'
      AND conrelid = 'public.request_items'::regclass
  ) THEN
    ALTER TABLE public.request_items
      ADD CONSTRAINT request_items_non_negative_check
      CHECK (
        quantity >= 0
        AND received_quantity >= 0
        AND received_quantity <= quantity
        AND price >= 0
        AND sum >= 0
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'request_invoices_amount_non_negative_check'
      AND conrelid = 'public.request_invoices'::regclass
  ) THEN
    ALTER TABLE public.request_invoices
      ADD CONSTRAINT request_invoices_amount_non_negative_check
      CHECK (amount IS NULL OR amount >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'requests_amounts_non_negative_check'
      AND conrelid = 'public.requests'::regclass
  ) THEN
    ALTER TABLE public.requests
      ADD CONSTRAINT requests_amounts_non_negative_check
      CHECK (
        total_amount >= 0
        AND (invoice_amount IS NULL OR invoice_amount >= 0)
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'catalog_items_non_negative_check'
      AND conrelid = 'public.catalog_items'::regclass
  ) THEN
    ALTER TABLE public.catalog_items
      ADD CONSTRAINT catalog_items_non_negative_check
      CHECK (
        last_price >= 0
        AND (previous_price IS NULL OR previous_price >= 0)
        AND total_quantity_ordered >= 0
      );
  END IF;
END $$;

-- 3. Серверный пересчёт сумм позиций и итогов заявок (полное игнорирование сумм с клиента)
CREATE OR REPLACE FUNCTION public.trg_request_items_compute_sum()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.quantity := GREATEST(0, COALESCE(NEW.quantity, 0));
  NEW.price := GREATEST(0, COALESCE(NEW.price, 0));
  NEW.received_quantity := LEAST(NEW.quantity, GREATEST(0, COALESCE(NEW.received_quantity, 0)));
  NEW.sum := ROUND(NEW.quantity * NEW.price, 2);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_request_items_compute_sum ON public.request_items;
CREATE TRIGGER trg_request_items_compute_sum
  BEFORE INSERT OR UPDATE ON public.request_items
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_request_items_compute_sum();

CREATE OR REPLACE FUNCTION public.recalculate_request_totals(
  p_user_id UUID,
  p_request_id TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_total NUMERIC(14, 2) := 0;
  v_invoice_total NUMERIC(14, 2) := NULL;
BEGIN
  IF p_user_id IS NULL OR p_request_id IS NULL THEN
    RETURN;
  END IF;

  SELECT COALESCE(ROUND(SUM(ri.sum), 2), 0)
  INTO v_total
  FROM public.request_items ri
  WHERE ri.user_id = p_user_id
    AND ri.request_id = p_request_id;

  SELECT CASE
    WHEN COUNT(inv.amount) > 0 THEN ROUND(SUM(inv.amount), 2)
    ELSE NULL
  END
  INTO v_invoice_total
  FROM public.request_invoices inv
  WHERE inv.user_id = p_user_id
    AND inv.request_id = p_request_id
    AND inv.amount IS NOT NULL;

  PERFORM set_config('app.recalc_totals', 'on', true);

  UPDATE public.requests r
  SET
    total_amount = COALESCE(v_total, 0),
    invoice_amount = v_invoice_total
  WHERE r.user_id = p_user_id
    AND r.id = p_request_id;
END;
$$;

REVOKE ALL ON FUNCTION public.recalculate_request_totals(UUID, TEXT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.trg_request_items_sync_request_total()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.recalculate_request_totals(
    COALESCE(NEW.user_id, OLD.user_id),
    COALESCE(NEW.request_id, OLD.request_id)
  );
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_request_items_sync_request_total ON public.request_items;
CREATE TRIGGER trg_request_items_sync_request_total
  AFTER INSERT OR UPDATE OR DELETE ON public.request_items
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_request_items_sync_request_total();

CREATE OR REPLACE FUNCTION public.trg_request_invoices_sync_request_total()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.recalculate_request_totals(
    COALESCE(NEW.user_id, OLD.user_id),
    COALESCE(NEW.request_id, OLD.request_id)
  );
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_request_invoices_sync_request_total ON public.request_invoices;
CREATE TRIGGER trg_request_invoices_sync_request_total
  AFTER INSERT OR UPDATE OR DELETE ON public.request_invoices
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_request_invoices_sync_request_total();

CREATE OR REPLACE FUNCTION public.trg_requests_enforce_server_totals()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_total NUMERIC(14, 2) := 0;
  v_invoice_total NUMERIC(14, 2) := NULL;
BEGIN
  IF current_setting('app.recalc_totals', true) = 'on' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.total_amount := 0;
    NEW.invoice_amount := NULL;
    RETURN NEW;
  END IF;

  SELECT COALESCE(ROUND(SUM(ri.sum), 2), 0)
  INTO v_total
  FROM public.request_items ri
  WHERE ri.user_id = NEW.user_id
    AND ri.request_id = NEW.id;

  SELECT CASE
    WHEN COUNT(inv.amount) > 0 THEN ROUND(SUM(inv.amount), 2)
    ELSE NULL
  END
  INTO v_invoice_total
  FROM public.request_invoices inv
  WHERE inv.user_id = NEW.user_id
    AND inv.request_id = NEW.id
    AND inv.amount IS NOT NULL;

  NEW.total_amount := COALESCE(v_total, 0);
  NEW.invoice_amount := v_invoice_total;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_requests_enforce_server_totals ON public.requests;
CREATE TRIGGER trg_requests_enforce_server_totals
  BEFORE INSERT OR UPDATE ON public.requests
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_requests_enforce_server_totals();

-- Синхронизация итоговых сумм по существующим заявкам
DO $$
DECLARE
  v_req RECORD;
BEGIN
  PERFORM set_config('app.recalc_totals', 'on', true);
  FOR v_req IN SELECT user_id, id FROM public.requests LOOP
    PERFORM public.recalculate_request_totals(v_req.user_id, v_req.id);
  END LOOP;
END $$;

-- 4. Серверная RPC-функция для сверки бюджетов и лимитов площадок
CREATE OR REPLACE FUNCTION public.get_org_site_budget_summary(
  p_org_id UUID,
  p_period_month TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_month TEXT := trim(COALESCE(p_period_month, ''));
  v_result JSONB := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Требуется авторизация';
  END IF;

  IF p_org_id IS NULL OR v_month !~ '^\d{4}-(0[1-9]|1[0-2])$' THEN
    RAISE EXCEPTION 'Некорректные параметры периода или компании';
  END IF;

  IF NOT public.can_view_org_budgets(p_org_id) THEN
    RAISE EXCEPTION 'Нет доступа к бюджетам компании';
  END IF;

  WITH site_rows AS (
    SELECT
      s.id AS site_id,
      COALESCE(sb.limit_amount, 0)::NUMERIC(14, 2) AS limit_amount
    FROM public.organization_sites s
    LEFT JOIN public.site_budgets sb
      ON sb.org_id = s.org_id
     AND sb.site_id = s.id
     AND sb.period_month = v_month
    WHERE s.org_id = p_org_id
      AND s.is_archived = false
    ORDER BY s.sort_order ASC, s.name ASC
  ),
  req_agg AS (
    SELECT
      r.site_id,
      COALESCE(ROUND(SUM(
        CASE
          WHEN r.status IN ('in_delivery', 'partial', 'completed')
          THEN GREATEST(0, COALESCE(NULLIF(r.invoice_amount, 0), r.total_amount, 0))
          ELSE 0
        END
      ), 2), 0)::NUMERIC(14, 2) AS fact_amount,
      COALESCE(ROUND(SUM(
        CASE
          WHEN r.status = 'waiting_approval'
          THEN GREATEST(0, COALESCE(NULLIF(r.invoice_amount, 0), r.total_amount, 0))
          ELSE 0
        END
      ), 2), 0)::NUMERIC(14, 2) AS reserve_amount
    FROM public.requests r
    WHERE r.org_id = p_org_id
      AND r.site_id IS NOT NULL
      AND COALESCE(
        NULLIF(trim(r.budget_month), ''),
        to_char(COALESCE(r.status_updated_at, r.created_at) AT TIME ZONE 'UTC', 'YYYY-MM')
      ) = v_month
    GROUP BY r.site_id
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'siteId', sr.site_id,
        'periodMonth', v_month,
        'limitAmount', sr.limit_amount,
        'factAmount', COALESCE(ra.fact_amount, 0),
        'reserveAmount', COALESCE(ra.reserve_amount, 0),
        'totalCommitted', ROUND(COALESCE(ra.fact_amount, 0) + COALESCE(ra.reserve_amount, 0), 2),
        'remainingAmount', GREATEST(0, ROUND(sr.limit_amount - (COALESCE(ra.fact_amount, 0) + COALESCE(ra.reserve_amount, 0)), 2)),
        'overrunAmount', CASE
          WHEN sr.limit_amount > 0
            THEN GREATEST(0, ROUND((COALESCE(ra.fact_amount, 0) + COALESCE(ra.reserve_amount, 0)) - sr.limit_amount, 2))
          ELSE 0
        END
      )
    ),
    '[]'::jsonb
  )
  INTO v_result
  FROM site_rows sr
  LEFT JOIN req_agg ra ON ra.site_id = sr.site_id;

  RETURN COALESCE(v_result, '[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.get_org_site_budget_summary(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_org_site_budget_summary(UUID, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
