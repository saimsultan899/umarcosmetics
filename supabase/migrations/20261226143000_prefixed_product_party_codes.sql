-- Support prefixed sequential codes (e.g. PROD0001..PROD0969 -> PROD0970,
-- CUST0001..CUST0712 -> CUST0713) when products or parties were bulk-imported,
-- while preserving pure-numeric sequences (e.g. 1, 2, 1001) for existing companies.

CREATE OR REPLACE FUNCTION public.peek_next_product_code(p_company_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_num_count bigint;
  v_num_max bigint;
  v_pref_count bigint;
  v_prefix text;
  v_pad int;
  v_pref_max bigint;
  v_series_num bigint;
  v_series_prefix text;
  v_series_pad int;
BEGIN
  IF NOT private.has_company_access(p_company_id) THEN
    RAISE EXCEPTION 'No access';
  END IF;

  SELECT count(*), COALESCE(MAX(code::bigint), 0)
    INTO v_num_count, v_num_max
  FROM public.products
  WHERE company_id = p_company_id
    AND code ~ '^[0-9]+$';

  SELECT
    count(*),
    (regexp_match(code, '^([A-Za-z-]+)([0-9]+)$'))[1],
    MAX(length((regexp_match(code, '^([A-Za-z-]+)([0-9]+)$'))[2])),
    MAX(((regexp_match(code, '^([A-Za-z-]+)([0-9]+)$'))[2])::bigint)
  INTO v_pref_count, v_prefix, v_pad, v_pref_max
  FROM public.products
  WHERE company_id = p_company_id
    AND code ~ '^[A-Za-z-]+[0-9]+$'
  GROUP BY (regexp_match(code, '^([A-Za-z-]+)([0-9]+)$'))[1]
  ORDER BY count(*) DESC, MAX(((regexp_match(code, '^([A-Za-z-]+)([0-9]+)$'))[2])::bigint) DESC
  LIMIT 1;

  SELECT next_number, NULLIF(prefix, ''), COALESCE(padding, 0)
    INTO v_series_num, v_series_prefix, v_series_pad
  FROM public.document_series
  WHERE company_id = p_company_id AND series_type = 'product';

  IF COALESCE(v_pref_count, 0) > COALESCE(v_num_count, 0) AND v_prefix IS NOT NULL THEN
    DECLARE
      v_next bigint := GREATEST(
        COALESCE(v_pref_max, 0) + 1,
        CASE WHEN v_series_prefix = v_prefix THEN COALESCE(v_series_num, 1) ELSE 1 END
      );
      v_width int := GREATEST(COALESCE(v_pad, 4), COALESCE(v_series_pad, 0));
    BEGIN
      RETURN v_prefix || lpad(v_next::text, v_width, '0');
    END;
  END IF;

  RETURN GREATEST(
    COALESCE(v_num_max, 0) + 1,
    CASE WHEN v_series_prefix IS NULL THEN COALESCE(v_series_num, 1) ELSE 1 END
  )::text;
END;
$$;

CREATE OR REPLACE FUNCTION public.next_product_code(p_company_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_num_count bigint;
  v_num_max bigint;
  v_pref_count bigint;
  v_prefix text;
  v_pad int;
  v_pref_max bigint;
  v_next bigint;
BEGIN
  IF NOT private.can_write_company(p_company_id) AND NOT private.is_super_admin() THEN
    RAISE EXCEPTION 'No write access';
  END IF;

  SELECT count(*), COALESCE(MAX(code::bigint), 0)
    INTO v_num_count, v_num_max
  FROM public.products
  WHERE company_id = p_company_id
    AND code ~ '^[0-9]+$';

  SELECT
    count(*),
    (regexp_match(code, '^([A-Za-z-]+)([0-9]+)$'))[1],
    MAX(length((regexp_match(code, '^([A-Za-z-]+)([0-9]+)$'))[2])),
    MAX(((regexp_match(code, '^([A-Za-z-]+)([0-9]+)$'))[2])::bigint)
  INTO v_pref_count, v_prefix, v_pad, v_pref_max
  FROM public.products
  WHERE company_id = p_company_id
    AND code ~ '^[A-Za-z-]+[0-9]+$'
  GROUP BY (regexp_match(code, '^([A-Za-z-]+)([0-9]+)$'))[1]
  ORDER BY count(*) DESC, MAX(((regexp_match(code, '^([A-Za-z-]+)([0-9]+)$'))[2])::bigint) DESC
  LIMIT 1;

  IF COALESCE(v_pref_count, 0) > COALESCE(v_num_count, 0) AND v_prefix IS NOT NULL THEN
    INSERT INTO public.document_series (company_id, series_type, prefix, next_number, padding)
    VALUES (p_company_id, 'product', v_prefix, GREATEST(v_pref_max + 1, 1), GREATEST(COALESCE(v_pad, 4), 4))
    ON CONFLICT (company_id, series_type) DO UPDATE
      SET prefix = EXCLUDED.prefix,
          padding = GREATEST(public.document_series.padding, EXCLUDED.padding),
          next_number = CASE
            WHEN public.document_series.prefix = EXCLUDED.prefix
              THEN GREATEST(public.document_series.next_number, EXCLUDED.next_number)
            ELSE EXCLUDED.next_number
          END;

    UPDATE public.document_series
    SET next_number = next_number + 1
    WHERE company_id = p_company_id AND series_type = 'product'
    RETURNING next_number - 1 INTO v_next;

    IF v_next <= v_pref_max THEN
      v_next := v_pref_max + 1;
      UPDATE public.document_series
      SET next_number = v_next + 1
      WHERE company_id = p_company_id AND series_type = 'product';
    END IF;

    RETURN v_prefix || lpad(v_next::text, GREATEST(COALESCE(v_pad, 4), 4), '0');
  END IF;

  INSERT INTO public.document_series (company_id, series_type, prefix, next_number, padding)
  VALUES (p_company_id, 'product', '', GREATEST(v_num_max + 1, 1), 0)
  ON CONFLICT (company_id, series_type) DO UPDATE
    SET next_number = GREATEST(public.document_series.next_number, EXCLUDED.next_number);

  UPDATE public.document_series
  SET next_number = next_number + 1
  WHERE company_id = p_company_id AND series_type = 'product'
  RETURNING next_number - 1 INTO v_next;

  IF v_next <= v_num_max THEN
    v_next := v_num_max + 1;
    UPDATE public.document_series
    SET next_number = v_next + 1
    WHERE company_id = p_company_id AND series_type = 'product';
  END IF;

  RETURN v_next::text;
END;
$$;

CREATE OR REPLACE FUNCTION public.peek_next_party_code(p_company_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_org uuid;
  v_num_count bigint;
  v_pref_count bigint;
  v_prefix text;
  v_pad int;
  v_pref_max bigint;
  v_series_num bigint;
  v_series_prefix text;
  v_series_pad int;
BEGIN
  IF NOT private.has_company_access(p_company_id) THEN
    RAISE EXCEPTION 'No access';
  END IF;

  SELECT organization_id INTO v_org
  FROM public.companies
  WHERE id = p_company_id;

  SELECT count(*)
    INTO v_num_count
  FROM public.parties p
  JOIN public.companies c ON c.id = p.company_id
  WHERE c.organization_id = v_org
    AND p.party_code ~ '^[0-9]+$';

  SELECT
    count(*),
    (regexp_match(p.party_code, '^([A-Za-z-]+)([0-9]+)$'))[1],
    MAX(length((regexp_match(p.party_code, '^([A-Za-z-]+)([0-9]+)$'))[2])),
    MAX(((regexp_match(p.party_code, '^([A-Za-z-]+)([0-9]+)$'))[2])::bigint)
  INTO v_pref_count, v_prefix, v_pad, v_pref_max
  FROM public.parties p
  JOIN public.companies c ON c.id = p.company_id
  WHERE c.organization_id = v_org
    AND p.party_code ~ '^[A-Za-z-]+[0-9]+$'
    AND upper(p.party_code) <> 'WALKIN'
  GROUP BY (regexp_match(p.party_code, '^([A-Za-z-]+)([0-9]+)$'))[1]
  ORDER BY count(*) DESC, MAX(((regexp_match(p.party_code, '^([A-Za-z-]+)([0-9]+)$'))[2])::bigint) DESC
  LIMIT 1;

  IF COALESCE(v_pref_count, 0) > COALESCE(v_num_count, 0) AND v_prefix IS NOT NULL THEN
    SELECT MAX(ds.next_number), MAX(NULLIF(ds.prefix, '')), MAX(COALESCE(ds.padding, 0))
      INTO v_series_num, v_series_prefix, v_series_pad
    FROM public.document_series ds
    JOIN public.companies c ON c.id = ds.company_id
    WHERE c.organization_id = v_org
      AND ds.series_type = 'party'
      AND ds.prefix = v_prefix;

    RETURN v_prefix || lpad(
      GREATEST(COALESCE(v_pref_max, 0) + 1, COALESCE(v_series_num, 1))::text,
      GREATEST(COALESCE(v_pad, 4), COALESCE(v_series_pad, 0)),
      '0'
    );
  END IF;

  RETURN (private.org_party_code_floor(p_company_id) + 1)::text;
END;
$$;

CREATE OR REPLACE FUNCTION public.next_party_code(p_company_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_org uuid;
  v_next bigint;
  v_num_count bigint;
  v_pref_count bigint;
  v_prefix text;
  v_pad int;
  v_pref_max bigint;
BEGIN
  IF NOT private.can_write_company(p_company_id) AND NOT private.is_super_admin() THEN
    RAISE EXCEPTION 'No write access';
  END IF;

  SELECT organization_id INTO v_org
  FROM public.companies
  WHERE id = p_company_id;
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'Company not found';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('party-code:' || v_org::text));

  SELECT count(*)
    INTO v_num_count
  FROM public.parties p
  JOIN public.companies c ON c.id = p.company_id
  WHERE c.organization_id = v_org
    AND p.party_code ~ '^[0-9]+$';

  SELECT
    count(*),
    (regexp_match(p.party_code, '^([A-Za-z-]+)([0-9]+)$'))[1],
    MAX(length((regexp_match(p.party_code, '^([A-Za-z-]+)([0-9]+)$'))[2])),
    MAX(((regexp_match(p.party_code, '^([A-Za-z-]+)([0-9]+)$'))[2])::bigint)
  INTO v_pref_count, v_prefix, v_pad, v_pref_max
  FROM public.parties p
  JOIN public.companies c ON c.id = p.company_id
  WHERE c.organization_id = v_org
    AND p.party_code ~ '^[A-Za-z-]+[0-9]+$'
    AND upper(p.party_code) <> 'WALKIN'
  GROUP BY (regexp_match(p.party_code, '^([A-Za-z-]+)([0-9]+)$'))[1]
  ORDER BY count(*) DESC, MAX(((regexp_match(p.party_code, '^([A-Za-z-]+)([0-9]+)$'))[2])::bigint) DESC
  LIMIT 1;

  IF COALESCE(v_pref_count, 0) > COALESCE(v_num_count, 0) AND v_prefix IS NOT NULL THEN
    SELECT GREATEST(
      COALESCE(v_pref_max, 0) + 1,
      COALESCE((
        SELECT MAX(ds.next_number)
        FROM public.document_series ds
        JOIN public.companies c ON c.id = ds.company_id
        WHERE c.organization_id = v_org
          AND ds.series_type = 'party'
          AND ds.prefix = v_prefix
      ), 1)
    ) INTO v_next;

    INSERT INTO public.document_series (company_id, series_type, prefix, next_number, padding)
    SELECT c.id, 'party', v_prefix, v_next + 1, GREATEST(COALESCE(v_pad, 4), 4)
    FROM public.companies c
    WHERE c.organization_id = v_org
    ON CONFLICT (company_id, series_type) DO UPDATE
      SET prefix = EXCLUDED.prefix,
          padding = GREATEST(public.document_series.padding, EXCLUDED.padding),
          next_number = CASE
            WHEN public.document_series.prefix = EXCLUDED.prefix
              THEN GREATEST(public.document_series.next_number, EXCLUDED.next_number)
            ELSE EXCLUDED.next_number
          END;

    RETURN v_prefix || lpad(v_next::text, GREATEST(COALESCE(v_pad, 4), 4), '0');
  END IF;

  v_next := private.org_party_code_floor(p_company_id) + 1;

  INSERT INTO public.document_series (company_id, series_type, prefix, next_number, padding)
  SELECT c.id, 'party', '', v_next + 1, 0
  FROM public.companies c
  WHERE c.organization_id = v_org
  ON CONFLICT (company_id, series_type) DO UPDATE
    SET next_number = GREATEST(public.document_series.next_number, EXCLUDED.next_number);

  RETURN v_next::text;
END;
$$;
