-- Pesticide / Agro Dealers:
-- 1. Multi-batch & multi-expiry opening stock table (product_batches)
-- 2. Bulk Opening Stock & Batches RPC (save_opening_stock_batches)
-- 3. Bulk Party Opening Balances RPC (bulk_update_party_opening_balances)

CREATE TABLE IF NOT EXISTS public.product_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  warehouse_id uuid REFERENCES public.warehouses(id) ON DELETE SET NULL,
  batch_no text,
  expiry_date date,
  opening_qty numeric NOT NULL DEFAULT 0,
  qty_on_hand numeric NOT NULL DEFAULT 0,
  source text NOT NULL DEFAULT 'opening',
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS product_batches_company_product_idx
  ON public.product_batches (company_id, product_id, sort_order);

CREATE INDEX IF NOT EXISTS product_batches_company_expiry_idx
  ON public.product_batches (company_id, expiry_date)
  WHERE expiry_date IS NOT NULL;

ALTER TABLE public.product_batches ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS product_batches_select ON public.product_batches;
CREATE POLICY product_batches_select ON public.product_batches
  FOR SELECT TO authenticated
  USING (private.has_company_access(company_id));

DROP POLICY IF EXISTS product_batches_insert ON public.product_batches;
CREATE POLICY product_batches_insert ON public.product_batches
  FOR INSERT TO authenticated
  WITH CHECK (private.can_write_company(company_id));

DROP POLICY IF EXISTS product_batches_update ON public.product_batches;
CREATE POLICY product_batches_update ON public.product_batches
  FOR UPDATE TO authenticated
  USING (private.can_write_company(company_id))
  WITH CHECK (private.can_write_company(company_id));

DROP POLICY IF EXISTS product_batches_delete ON public.product_batches;
CREATE POLICY product_batches_delete ON public.product_batches
  FOR DELETE TO authenticated
  USING (private.can_write_company(company_id));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_batches TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.save_opening_stock_batches(p_payload jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_company_id uuid := (p_payload->>'company_id')::uuid;
  v_item jsonb;
  v_batch jsonb;
  v_prod public.products%rowtype;
  v_wh uuid;
  v_stock_wh uuid;
  v_new_opening numeric;
  v_qty numeric;
  v_delta numeric;
  v_idx int;
  v_batch_no text;
  v_expiry date;
  v_primary_batch text;
  v_primary_expiry date;
  v_updated int := 0;
BEGIN
  IF NOT private.can_write_company(v_company_id) THEN
    RAISE EXCEPTION 'No write access';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(coalesce(p_payload->'items', '[]'::jsonb))
  LOOP
    SELECT * INTO v_prod
    FROM public.products
    WHERE id = (v_item->>'product_id')::uuid
      AND company_id = v_company_id
    FOR UPDATE;

    IF NOT FOUND THEN
      CONTINUE;
    END IF;

    v_wh := coalesce(
      nullif(v_item->>'warehouse_id', '')::uuid,
      v_prod.default_warehouse_id
    );

    v_new_opening := 0;
    FOR v_batch IN SELECT * FROM jsonb_array_elements(coalesce(v_item->'batches', '[]'::jsonb))
    LOOP
      v_qty := greatest(0, coalesce(nullif(v_batch->>'qty', '')::numeric, 0));
      v_new_opening := v_new_opening + v_qty;
    END LOOP;

    IF v_new_opening > 0 AND v_wh IS NULL THEN
      RAISE EXCEPTION 'Select a warehouse / company for product % before saving opening stock.', v_prod.code;
    END IF;

    DELETE FROM public.product_batches
    WHERE company_id = v_company_id
      AND product_id = v_prod.id
      AND source = 'opening';

    v_idx := 0;
    FOR v_batch IN SELECT * FROM jsonb_array_elements(coalesce(v_item->'batches', '[]'::jsonb))
    LOOP
      v_qty := greatest(0, coalesce(nullif(v_batch->>'qty', '')::numeric, 0));
      v_batch_no := nullif(trim(coalesce(v_batch->>'batch_no', '')), '');
      v_expiry := nullif(trim(coalesce(v_batch->>'expiry_date', '')), '')::date;

      IF v_qty > 0 OR v_batch_no IS NOT NULL OR v_expiry IS NOT NULL THEN
        INSERT INTO public.product_batches (
          organization_id,
          company_id,
          product_id,
          warehouse_id,
          batch_no,
          expiry_date,
          opening_qty,
          qty_on_hand,
          source,
          sort_order
        ) VALUES (
          v_prod.organization_id,
          v_company_id,
          v_prod.id,
          v_wh,
          v_batch_no,
          v_expiry,
          v_qty,
          v_qty,
          'opening',
          v_idx
        );
        v_idx := v_idx + 1;
      END IF;
    END LOOP;

    -- Sync primary batch_no & expiry_date on products to nearest expiry batch
    SELECT pb.batch_no, pb.expiry_date
      INTO v_primary_batch, v_primary_expiry
    FROM public.product_batches pb
    WHERE pb.company_id = v_company_id
      AND pb.product_id = v_prod.id
    ORDER BY
      (pb.qty_on_hand > 0) DESC,
      (pb.expiry_date IS NULL) ASC,
      pb.expiry_date ASC,
      pb.sort_order ASC
    LIMIT 1;

    UPDATE public.products SET
      default_warehouse_id = coalesce(v_wh, default_warehouse_id),
      opening_qty = v_new_opening,
      purchase_rate = coalesce(nullif(v_item->>'purchase_rate', '')::numeric, purchase_rate),
      retail_rate = coalesce(nullif(v_item->>'retail_rate', '')::numeric, retail_rate),
      sale_rate = coalesce(nullif(v_item->>'retail_rate', '')::numeric, sale_rate),
      batch_no = v_primary_batch,
      expiry_date = v_primary_expiry,
      updated_at = now()
    WHERE id = v_prod.id;

    v_delta := v_new_opening - coalesce(v_prod.opening_qty, 0);
    IF v_delta <> 0 THEN
      v_stock_wh := coalesce(v_prod.default_warehouse_id, v_wh);
      IF v_stock_wh IS NULL THEN
        RAISE EXCEPTION 'Warehouse is required to adjust opening stock for %.', v_prod.code;
      END IF;
      PERFORM private.apply_stock_delta(
        v_company_id,
        v_stock_wh,
        v_prod.id,
        v_delta,
        'adjustment',
        'products',
        v_prod.id,
        true
      );
    END IF;

    v_updated := v_updated + 1;
  END LOOP;

  RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.bulk_update_party_opening_balances(p_payload jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_company_id uuid := (p_payload->>'company_id')::uuid;
  v_item jsonb;
  v_updated int := 0;
BEGIN
  IF NOT private.can_write_company(v_company_id) THEN
    RAISE EXCEPTION 'No write access';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(coalesce(p_payload->'items', '[]'::jsonb))
  LOOP
    UPDATE public.parties SET
      opening_balance = coalesce(nullif(v_item->>'opening_balance', '')::numeric, 0),
      updated_at = now()
    WHERE id = (v_item->>'party_id')::uuid
      AND company_id = v_company_id;
    IF FOUND THEN
      v_updated := v_updated + 1;
    END IF;
  END LOOP;

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.save_opening_stock_batches(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.bulk_update_party_opening_balances(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_opening_stock_batches(jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bulk_update_party_opening_balances(jsonb) TO authenticated, service_role;
