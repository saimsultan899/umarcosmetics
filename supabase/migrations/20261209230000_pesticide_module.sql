-- Pesticide / Agro-Chemical module:
-- 1. Per-user Super Admin flag: profiles.pesticide_enabled (default false)
-- 2. product_ingredients master table per company
-- 3. Multi-ingredient, crop_types, target_pests, formulation, dose_per_acre on products

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS pesticide_enabled boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.profiles.pesticide_enabled IS
  'Whether this user login has access to Pesticide / Agro features (ingredients, crop types). Managed by super admin.';

CREATE OR REPLACE FUNCTION private.guard_profile_privileged_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public
SET row_security TO off
AS $$
BEGIN
  IF auth.uid() IS NULL OR private.is_super_admin() THEN
    RETURN NEW;
  END IF;

  IF NEW.is_super_admin IS DISTINCT FROM OLD.is_super_admin THEN
    RAISE EXCEPTION 'Only a platform super admin can change super admin status.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.pos_enabled IS DISTINCT FROM OLD.pos_enabled THEN
    RAISE EXCEPTION 'Only a platform super admin can change POS feature access.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.pesticide_enabled IS DISTINCT FROM OLD.pesticide_enabled THEN
    RAISE EXCEPTION 'Only a platform super admin can change Pesticide feature access.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TABLE IF NOT EXISTS public.product_ingredients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  name text NOT NULL,
  concentration text,
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS product_ingredients_company_name_uidx
  ON public.product_ingredients (company_id, lower(trim(name)));

ALTER TABLE public.product_ingredients ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS product_ingredients_select ON public.product_ingredients;
CREATE POLICY product_ingredients_select ON public.product_ingredients
  FOR SELECT TO authenticated
  USING (private.has_company_access(company_id));

DROP POLICY IF EXISTS product_ingredients_insert ON public.product_ingredients;
CREATE POLICY product_ingredients_insert ON public.product_ingredients
  FOR INSERT TO authenticated
  WITH CHECK (private.can_write_company(company_id));

DROP POLICY IF EXISTS product_ingredients_update ON public.product_ingredients;
CREATE POLICY product_ingredients_update ON public.product_ingredients
  FOR UPDATE TO authenticated
  USING (private.can_write_company(company_id))
  WITH CHECK (private.can_write_company(company_id));

DROP POLICY IF EXISTS product_ingredients_delete ON public.product_ingredients;
CREATE POLICY product_ingredients_delete ON public.product_ingredients
  FOR DELETE TO authenticated
  USING (private.can_write_company(company_id));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_ingredients TO authenticated, service_role;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS ingredients text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS crop_types text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS target_pests text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS formulation text,
  ADD COLUMN IF NOT EXISTS dose_per_acre text,
  ADD COLUMN IF NOT EXISTS batch_no text,
  ADD COLUMN IF NOT EXISTS expiry_date date,
  ADD COLUMN IF NOT EXISTS expiry_alert_days integer NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS pesticide_search_text text NOT NULL DEFAULT '';

CREATE OR REPLACE FUNCTION public.sync_product_pesticide_search_text()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.pesticide_search_text := concat_ws(
    ' ',
    array_to_string(COALESCE(NEW.ingredients, '{}'), ' '),
    array_to_string(COALESCE(NEW.crop_types, '{}'), ' '),
    array_to_string(COALESCE(NEW.target_pests, '{}'), ' '),
    COALESCE(NEW.formulation, ''),
    COALESCE(NEW.batch_no, '')
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_products_pesticide_search_text ON public.products;
CREATE TRIGGER trg_products_pesticide_search_text
  BEFORE INSERT OR UPDATE OF ingredients, crop_types, target_pests, formulation, batch_no
  ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_product_pesticide_search_text();

CREATE INDEX IF NOT EXISTS products_expiry_date_idx
  ON public.products (company_id, expiry_date)
  WHERE expiry_date IS NOT NULL;

CREATE INDEX IF NOT EXISTS products_ingredients_gin_idx
  ON public.products USING gin (ingredients);

CREATE INDEX IF NOT EXISTS products_crop_types_gin_idx
  ON public.products USING gin (crop_types);
