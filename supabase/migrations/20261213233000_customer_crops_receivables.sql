-- Customer Crops & Crop Receivables (Pesticide / Agro feature controlled by Super Admin)
-- 1. profiles.customer_crops_enabled (default false, backfilled true where pesticide_enabled is true)
-- 2. parties.crop_types (text[]), parties.harvest_season (text), parties.land_acres (numeric), parties.crops_search_text (text)

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS customer_crops_enabled boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.profiles.customer_crops_enabled IS
  'Whether this user login has Customer Crops & Crop Receivables filtering enabled. Managed only by platform super admin.';

UPDATE public.profiles
SET customer_crops_enabled = true
WHERE pesticide_enabled = true
  AND customer_crops_enabled = false;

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

  IF NEW.customer_crops_enabled IS DISTINCT FROM OLD.customer_crops_enabled THEN
    RAISE EXCEPTION 'Only a platform super admin can change Customer Crops feature access.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

ALTER TABLE public.parties
  ADD COLUMN IF NOT EXISTS crop_types text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS harvest_season text,
  ADD COLUMN IF NOT EXISTS land_acres numeric,
  ADD COLUMN IF NOT EXISTS crops_search_text text NOT NULL DEFAULT '';

CREATE OR REPLACE FUNCTION public.sync_party_crops_search_text()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.crops_search_text := concat_ws(
    ' ',
    array_to_string(COALESCE(NEW.crop_types, '{}'), ' '),
    COALESCE(NEW.harvest_season, '')
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_parties_crops_search_text ON public.parties;
CREATE TRIGGER trg_parties_crops_search_text
  BEFORE INSERT OR UPDATE OF crop_types, harvest_season
  ON public.parties
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_party_crops_search_text();

CREATE INDEX IF NOT EXISTS parties_crop_types_gin_idx
  ON public.parties USING gin (crop_types);
