-- Per-user Retail POS feature flag managed exclusively by Super Admin.
-- Defaults to false so all existing users and settings remain unchanged.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS pos_enabled boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.profiles.pos_enabled IS
  'Whether this user login can access the Retail POS counter (/sales/pos). Managed by super admin.';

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

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_profile_privileged_fields ON public.profiles;
CREATE TRIGGER trg_guard_profile_privileged_fields
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_profile_privileged_fields();
