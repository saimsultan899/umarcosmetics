-- Super Admin Bulk Import Access Control (per-user and per-company)
-- 1. profiles.import_enabled (default false) — managed only by platform super admin
-- 2. companies.import_enabled (default false) — managed only by platform super admin
-- 3. Remove tenant-assignable 'bulk_import' from company_members.permissions

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS import_enabled boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.profiles.import_enabled IS
  'Whether this user login is allowed to use bulk CSV/Excel import (Products, Customers, Companies). Managed only by platform super admin.';

ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS import_enabled boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.companies.import_enabled IS
  'Whether bulk CSV/Excel import (Products, Customers, Companies) is enabled for this company. Managed only by platform super admin.';

-- Guard profiles privileged columns (is_super_admin, pos_enabled, pesticide_enabled, import_enabled)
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

  IF NEW.import_enabled IS DISTINCT FROM OLD.import_enabled THEN
    RAISE EXCEPTION 'Only a platform super admin can change Bulk Import access.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_profile_privileged_fields ON public.profiles;
CREATE TRIGGER trg_guard_profile_privileged_fields
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_profile_privileged_fields();

-- Guard companies.import_enabled so tenant org_admins cannot enable import themselves
CREATE OR REPLACE FUNCTION private.guard_company_privileged_fields()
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

  IF TG_OP = 'INSERT' THEN
    NEW.import_enabled := false;
    RETURN NEW;
  END IF;

  IF NEW.import_enabled IS DISTINCT FROM OLD.import_enabled THEN
    RAISE EXCEPTION 'Only a platform super admin can change company Bulk Import access.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_company_privileged_fields ON public.companies;
CREATE TRIGGER trg_guard_company_privileged_fields
  BEFORE INSERT OR UPDATE ON public.companies
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_company_privileged_fields();

-- Clean up any tenant-level bulk_import string stored in company_members.permissions
UPDATE public.company_members
SET permissions = array_remove(permissions, 'bulk_import')
WHERE permissions IS NOT NULL
  AND 'bulk_import' = ANY(permissions);
