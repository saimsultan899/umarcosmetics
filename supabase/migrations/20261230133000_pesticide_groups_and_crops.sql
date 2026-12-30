-- Persistent per-company Pesticide Groups and Crop Types
-- Allows custom groups and crop types added in ProductForm to be saved permanently
-- and reused across all future products.

CREATE TABLE IF NOT EXISTS public.product_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  name text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_product_groups_company_name
  ON public.product_groups (company_id, lower(trim(name)));

ALTER TABLE public.product_groups ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "product_groups_select" ON public.product_groups;
CREATE POLICY "product_groups_select" ON public.product_groups
  FOR SELECT TO authenticated
  USING (private.has_company_access(company_id));

DROP POLICY IF EXISTS "product_groups_insert" ON public.product_groups;
CREATE POLICY "product_groups_insert" ON public.product_groups
  FOR INSERT TO authenticated
  WITH CHECK (private.can_write_company(company_id));

DROP POLICY IF EXISTS "product_groups_update" ON public.product_groups;
CREATE POLICY "product_groups_update" ON public.product_groups
  FOR UPDATE TO authenticated
  USING (private.can_write_company(company_id))
  WITH CHECK (private.can_write_company(company_id));

DROP POLICY IF EXISTS "product_groups_delete" ON public.product_groups;
CREATE POLICY "product_groups_delete" ON public.product_groups
  FOR DELETE TO authenticated
  USING (private.can_write_company(company_id));

CREATE TABLE IF NOT EXISTS public.product_crops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  name text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_product_crops_company_name
  ON public.product_crops (company_id, lower(trim(name)));

ALTER TABLE public.product_crops ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "product_crops_select" ON public.product_crops;
CREATE POLICY "product_crops_select" ON public.product_crops
  FOR SELECT TO authenticated
  USING (private.has_company_access(company_id));

DROP POLICY IF EXISTS "product_crops_insert" ON public.product_crops;
CREATE POLICY "product_crops_insert" ON public.product_crops
  FOR INSERT TO authenticated
  WITH CHECK (private.can_write_company(company_id));

DROP POLICY IF EXISTS "product_crops_update" ON public.product_crops;
CREATE POLICY "product_crops_update" ON public.product_crops
  FOR UPDATE TO authenticated
  USING (private.can_write_company(company_id))
  WITH CHECK (private.can_write_company(company_id));

DROP POLICY IF EXISTS "product_crops_delete" ON public.product_crops;
CREATE POLICY "product_crops_delete" ON public.product_crops
  FOR DELETE TO authenticated
  USING (private.can_write_company(company_id));
