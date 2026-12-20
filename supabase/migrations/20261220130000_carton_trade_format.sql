-- Carton Trade Format (Shehzad Bhai / Exceptional Case — controlled by Super Admin)
-- 1. profiles.carton_trade_format_enabled & companies.carton_trade_format_enabled (default false)
-- 2. Optional columns on sale_invoices (dm_less_pct, dm_less_amount, freight_amount) & sale_invoice_items (to_pct, to_amount, packing_snapshot)

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS carton_trade_format_enabled boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.profiles.carton_trade_format_enabled IS
  'Whether this user login uses the Carton + T.O % + Compounded Trade Less % + D.M Less + Freight invoice format. Managed only by platform super admin.';

ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS carton_trade_format_enabled boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.companies.carton_trade_format_enabled IS
  'Whether this company uses the Carton + T.O % + Compounded Trade Less % + D.M Less + Freight invoice format. Managed only by platform super admin.';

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

  IF NEW.carton_trade_format_enabled IS DISTINCT FROM OLD.carton_trade_format_enabled THEN
    RAISE EXCEPTION 'Only a platform super admin can change Carton Trade Format access.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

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
    NEW.carton_trade_format_enabled := false;
    RETURN NEW;
  END IF;

  IF NEW.import_enabled IS DISTINCT FROM OLD.import_enabled THEN
    RAISE EXCEPTION 'Only a platform super admin can change company Bulk Import access.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.carton_trade_format_enabled IS DISTINCT FROM OLD.carton_trade_format_enabled THEN
    RAISE EXCEPTION 'Only a platform super admin can change company Carton Trade Format access.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

ALTER TABLE public.sale_invoices
  ADD COLUMN IF NOT EXISTS dm_less_pct numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS dm_less_amount numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS freight_amount numeric NOT NULL DEFAULT 0;

ALTER TABLE public.sale_invoice_items
  ADD COLUMN IF NOT EXISTS to_pct numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS to_amount numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS packing_snapshot numeric;

-- 3. Extend create_sale_invoice & update_sale_invoice with optional carton-trade fields (0 / NULL defaults)
CREATE OR REPLACE FUNCTION public.create_sale_invoice(p_payload jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_company_id uuid := (p_payload->>'company_id')::uuid;
  v_org_id uuid := (p_payload->>'organization_id')::uuid;
  v_id uuid;
  v_no text;
  v_item jsonb;
  v_idx int := 0;
  v_total numeric := coalesce((p_payload->>'grand_total')::numeric, 0);
  v_date date := coalesce((p_payload->>'invoice_date')::date, current_date);
  v_party uuid := nullif(p_payload->>'party_id', '')::uuid;
  v_header_wh uuid := (p_payload->>'warehouse_id')::uuid;
  v_qty numeric;
  v_bonus numeric;
  v_need numeric;
  v_on_hand numeric;
  v_product_id uuid;
  v_stock_wh uuid;
  v_name text;
  v_policy text := 'confirm';
  v_payment public.payment_type := coalesce(
    nullif(p_payload->>'payment_type', '')::public.payment_type,
    'credit'::public.payment_type
  );
  v_paid numeric := greatest(0, coalesce((p_payload->>'amount_paid')::numeric, 0));
  v_walkin boolean := coalesce((p_payload->>'walk_in')::boolean, false);
  v_request_id uuid := nullif(p_payload->>'client_request_id', '')::uuid;
  v_confirmed boolean := lower(coalesce(p_payload->>'confirm_duplicate', '')) in ('true', 't', '1');
begin
  if not private.can_write_company(v_company_id) then raise exception 'No write access'; end if;

  select coalesce(c.sale_stock_policy, 'confirm')
    into v_policy
  from public.companies c
  where c.id = v_company_id;

  v_paid := least(v_paid, v_total);

  if v_payment = 'credit' then
    v_paid := 0;
  elsif v_payment in ('cash', 'partial') then
    if v_paid >= v_total - 0.005 then
      v_payment := 'cash';
      v_paid := v_total;
    elsif v_paid > 0.005 then
      v_payment := 'partial';
    else
      raise exception 'Enter the amount received, or save the bill as Credit';
    end if;
  end if;

  if v_walkin then
    if v_payment <> 'cash' or v_paid < v_total - 0.005 then
      raise exception 'Walk-in customer must pay the full bill';
    end if;
  end if;

  if v_party is null then
    if v_walkin and v_payment = 'cash' then
      v_party := private.ensure_walkin_party(v_org_id, v_company_id);
    else
      raise exception 'Select a customer';
    end if;
  end if;

  if v_request_id is not null then
    perform pg_advisory_xact_lock(hashtextextended(v_request_id::text, 0));
    select id into v_id
    from public.sale_invoices
    where company_id = v_company_id
      and client_request_id = v_request_id;
    if found then
      return v_id;
    end if;
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(v_company_id::text || ':' || coalesce(v_party::text, 'none'), 0)
  );

  if not v_confirmed and exists (
    select 1
    from public.sale_invoices
    where company_id = v_company_id
      and party_id = v_party
      and invoice_date = v_date
      and grand_total = v_total
      and status = 'posted'
      and created_at > clock_timestamp() - interval '30 seconds'
  ) then
    raise exception 'This sale was just saved. It was not saved again.';
  end if;

  v_no := public.next_document_no(v_company_id, 'sale_invoice', null);

  insert into public.sale_invoices (
    organization_id, company_id, invoice_no, invoice_date, party_id, warehouse_id,
    salesman_id, route, city, payment_type, subtotal, discount_total, extra_discount,
    dm_less_pct, dm_less_amount, freight_amount,
    grand_total, amount_paid, narration, status, created_by, updated_by, client_request_id
  ) values (
    v_org_id, v_company_id, v_no, v_date, v_party,
    v_header_wh,
    nullif(p_payload->>'salesman_id','')::uuid,
    nullif(p_payload->>'route',''),
    nullif(p_payload->>'city',''),
    v_payment,
    coalesce((p_payload->>'subtotal')::numeric, 0),
    coalesce((p_payload->>'discount_total')::numeric, 0),
    greatest(0, coalesce((p_payload->>'extra_discount')::numeric, 0)),
    greatest(0, coalesce((p_payload->>'dm_less_pct')::numeric, 0)),
    greatest(0, coalesce((p_payload->>'dm_less_amount')::numeric, 0)),
    greatest(0, coalesce((p_payload->>'freight_amount')::numeric, 0)),
    v_total,
    v_paid,
    nullif(p_payload->>'narration',''),
    'posted', auth.uid(), auth.uid(),
    v_request_id
  ) returning id into v_id;

  for v_item in select * from jsonb_array_elements(coalesce(p_payload->'items', '[]'::jsonb))
  loop
    v_qty := coalesce((v_item->>'qty')::numeric, 0);
    v_bonus := greatest(0, coalesce((v_item->>'bonus_qty')::numeric, 0));
    v_need := abs(v_qty) + v_bonus;
    v_product_id := (v_item->>'product_id')::uuid;
    v_name := coalesce(nullif(v_item->>'product_name', ''), nullif(v_item->>'product_code', ''), 'item');

    select coalesce(p.default_warehouse_id, v_header_wh)
      into v_stock_wh
    from public.products p
    where p.id = v_product_id;

    if v_stock_wh is null then
      v_stock_wh := v_header_wh;
    end if;

    v_on_hand := private.shared_stock_on_hand(v_company_id, v_stock_wh, v_product_id);

    if v_policy = 'block' and v_need > v_on_hand + 0.0005 then
      raise exception 'Only % available for %. This company does not sell past stock.', v_on_hand, v_name;
    end if;

    insert into public.sale_invoice_items (
      sale_invoice_id, company_id, product_id, product_code, product_name,
      qty, bonus_qty, rate, discount, scheme, amount,
      to_pct, to_amount, packing_snapshot, sort_order
    ) values (
      v_id, v_company_id,
      v_product_id,
      v_item->>'product_code',
      v_item->>'product_name',
      v_qty,
      v_bonus,
      (v_item->>'rate')::numeric,
      coalesce((v_item->>'discount')::numeric, 0),
      nullif(v_item->>'scheme',''),
      (v_item->>'amount')::numeric,
      greatest(0, coalesce((v_item->>'to_pct')::numeric, 0)),
      greatest(0, coalesce((v_item->>'to_amount')::numeric, 0)),
      nullif(v_item->>'packing_snapshot', '')::numeric,
      v_idx
    );

    perform private.apply_stock_delta(
      v_company_id, v_stock_wh, v_product_id,
      -abs(v_qty + v_bonus), 'sale', 'sale_invoices', v_id, v_policy <> 'block'
    );
    v_idx := v_idx + 1;
  end loop;

  perform private.post_ledger(v_org_id, v_company_id, v_party, v_date, v_total, 0,
    'Sale ' || v_no, 'sale_invoices', v_id, 'SI');

  if v_paid > 0 then
    perform private.post_ledger(v_org_id, v_company_id, v_party, v_date, 0, v_paid,
      'Cash on sale ' || v_no, 'sale_invoices', v_id, 'CR');
  end if;

  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.update_sale_invoice(p_payload jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_id uuid := (p_payload->>'invoice_id')::uuid;
  v_inv public.sale_invoices%rowtype;
  v_item public.sale_invoice_items%rowtype;
  v_line jsonb;
  v_company_id uuid := (p_payload->>'company_id')::uuid;
  v_org_id uuid := (p_payload->>'organization_id')::uuid;
  v_idx int := 0;
  v_total numeric := coalesce((p_payload->>'grand_total')::numeric, 0);
  v_date date := coalesce((p_payload->>'invoice_date')::date, current_date);
  v_party uuid := nullif(p_payload->>'party_id', '')::uuid;
  v_header_wh uuid := (p_payload->>'warehouse_id')::uuid;
  v_qty numeric;
  v_bonus numeric;
  v_need numeric;
  v_on_hand numeric;
  v_product_id uuid;
  v_stock_wh uuid;
  v_name text;
  v_policy text := 'confirm';
  v_payment public.payment_type := coalesce(
    nullif(p_payload->>'payment_type', '')::public.payment_type,
    'credit'::public.payment_type
  );
  v_paid numeric := greatest(0, coalesce((p_payload->>'amount_paid')::numeric, 0));
  v_walkin boolean := coalesce((p_payload->>'walk_in')::boolean, false);
begin
  perform set_config('app.replacing_document_lines', '1', true);
  select * into v_inv from public.sale_invoices where id = v_id for update;
  if not found then raise exception 'Invoice not found'; end if;
  if not private.can_write_company(v_inv.company_id) then raise exception 'No write access'; end if;
  if v_inv.status <> 'posted' then raise exception 'This invoice is already cancelled'; end if;
  if v_company_id is distinct from v_inv.company_id then raise exception 'Company does not match this invoice'; end if;
  if exists (
    select 1 from public.sale_returns r
    where r.sale_invoice_id = v_inv.id and r.status = 'posted'
  ) then
    raise exception 'A sale return is already posted against this invoice';
  end if;

  for v_item in
    select * from public.sale_invoice_items where sale_invoice_id = v_inv.id
  loop
    select coalesce(p.default_warehouse_id, v_inv.warehouse_id)
      into v_stock_wh
    from public.products p
    where p.id = v_item.product_id;
    if v_stock_wh is null then v_stock_wh := v_inv.warehouse_id; end if;
    perform private.apply_stock_delta(
      v_inv.company_id, v_stock_wh, v_item.product_id,
      abs(v_item.qty) + coalesce(v_item.bonus_qty, 0),
      'adjustment', 'sale_invoices', v_inv.id, true
    );
  end loop;

  delete from public.ledger_entries
  where ref_table = 'sale_invoices' and ref_id = v_inv.id;
  delete from public.sale_invoice_items where sale_invoice_id = v_inv.id;

  select coalesce(c.sale_stock_policy, 'confirm') into v_policy
  from public.companies c where c.id = v_company_id;

  v_paid := least(v_paid, v_total);
  if v_payment = 'credit' then
    v_paid := 0;
  elsif v_payment in ('cash', 'partial') then
    if v_paid >= v_total - 0.005 then
      v_payment := 'cash';
      v_paid := v_total;
    elsif v_paid > 0.005 then
      v_payment := 'partial';
    else
      raise exception 'Enter the amount received, or save the bill as Credit';
    end if;
  end if;

  if v_walkin then
    if v_payment <> 'cash' or v_paid < v_total - 0.005 then
      raise exception 'Walk-in customer must pay the full bill';
    end if;
  end if;

  if v_party is null then
    if v_walkin and v_payment = 'cash' then
      v_party := private.ensure_walkin_party(v_org_id, v_company_id);
    else
      raise exception 'Select a customer';
    end if;
  end if;

  update public.sale_invoices set
    invoice_date = v_date,
    party_id = v_party,
    warehouse_id = v_header_wh,
    salesman_id = nullif(p_payload->>'salesman_id','')::uuid,
    route = nullif(p_payload->>'route',''),
    city = nullif(p_payload->>'city',''),
    payment_type = v_payment,
    subtotal = coalesce((p_payload->>'subtotal')::numeric, 0),
    discount_total = coalesce((p_payload->>'discount_total')::numeric, 0),
    extra_discount = greatest(0, coalesce((p_payload->>'extra_discount')::numeric, 0)),
    dm_less_pct = greatest(0, coalesce((p_payload->>'dm_less_pct')::numeric, 0)),
    dm_less_amount = greatest(0, coalesce((p_payload->>'dm_less_amount')::numeric, 0)),
    freight_amount = greatest(0, coalesce((p_payload->>'freight_amount')::numeric, 0)),
    grand_total = v_total,
    amount_paid = v_paid,
    narration = nullif(p_payload->>'narration',''),
    updated_by = auth.uid(),
    updated_at = now()
  where id = v_inv.id;

  for v_line in select * from jsonb_array_elements(coalesce(p_payload->'items', '[]'::jsonb))
  loop
    v_qty := coalesce((v_line->>'qty')::numeric, 0);
    v_bonus := greatest(0, coalesce((v_line->>'bonus_qty')::numeric, 0));
    v_need := abs(v_qty) + v_bonus;
    v_product_id := (v_line->>'product_id')::uuid;
    v_name := coalesce(nullif(v_line->>'product_name', ''), nullif(v_line->>'product_code', ''), 'item');

    select coalesce(p.default_warehouse_id, v_header_wh) into v_stock_wh
    from public.products p where p.id = v_product_id;
    if v_stock_wh is null then v_stock_wh := v_header_wh; end if;

    v_on_hand := private.shared_stock_on_hand(v_company_id, v_stock_wh, v_product_id);

    if v_policy = 'block' and v_need > v_on_hand + 0.0005 then
      raise exception 'Only % available for %. This company does not sell past stock.', v_on_hand, v_name;
    end if;

    insert into public.sale_invoice_items (
      sale_invoice_id, company_id, product_id, product_code, product_name,
      qty, bonus_qty, rate, discount, scheme, amount,
      to_pct, to_amount, packing_snapshot, sort_order
    ) values (
      v_inv.id, v_company_id, v_product_id,
      v_line->>'product_code', v_line->>'product_name',
      v_qty, v_bonus, (v_line->>'rate')::numeric,
      coalesce((v_line->>'discount')::numeric, 0),
      nullif(v_line->>'scheme',''),
      (v_line->>'amount')::numeric,
      greatest(0, coalesce((v_line->>'to_pct')::numeric, 0)),
      greatest(0, coalesce((v_line->>'to_amount')::numeric, 0)),
      nullif(v_line->>'packing_snapshot', '')::numeric,
      v_idx
    );
    perform private.apply_stock_delta(
      v_company_id, v_stock_wh, v_product_id,
      -abs(v_qty + v_bonus), 'sale', 'sale_invoices', v_inv.id, v_policy <> 'block'
    );
    v_idx := v_idx + 1;
  end loop;

  perform private.post_ledger(v_org_id, v_company_id, v_party, v_date, v_total, 0,
    'Sale ' || v_inv.invoice_no, 'sale_invoices', v_inv.id, 'SI');
  if v_paid > 0 then
    perform private.post_ledger(v_org_id, v_company_id, v_party, v_date, 0, v_paid,
      'Cash on sale ' || v_inv.invoice_no, 'sale_invoices', v_inv.id, 'CR');
  end if;

  return v_inv.id;
end;
$function$;

-- 4. Customer Incentive support on CR vouchers (credits customer ledger without touching Cash-in-Hand)
CREATE OR REPLACE FUNCTION public.create_cash_receipt(p_payload jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_company_id UUID := (p_payload->>'company_id')::UUID;
  v_org_id UUID := (p_payload->>'organization_id')::UUID;
  v_salesman_id UUID := NULLIF(p_payload->>'salesman_id', '')::UUID;
  v_method TEXT := lower(trim(COALESCE(NULLIF(p_payload->>'payment_method', ''), 'cash')));
  v_id UUID; v_no TEXT; v_line RECORD; v_idx INT := 0;
  v_total NUMERIC := 0;
  v_date DATE := COALESCE((p_payload->>'voucher_date')::DATE, CURRENT_DATE);
  v_skip_recovery BOOLEAN := lower(COALESCE(p_payload->>'skip_recovery_rows', '')) IN ('true', 't', '1');
  v_party_row public.parties%ROWTYPE;
  v_lines JSONB;
BEGIN
  IF NOT private.can_write_company(v_company_id) THEN RAISE EXCEPTION 'No write access'; END IF;

  IF v_method NOT IN ('cash', 'bank_transfer', 'other', 'incentive') THEN
    RAISE EXCEPTION 'Payment method must be cash, bank transfer, other, or incentive';
  END IF;

  IF v_salesman_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.salesmen s
    WHERE s.id = v_salesman_id AND s.company_id = v_company_id
  ) THEN
    RAISE EXCEPTION 'Salesman does not belong to this company';
  END IF;

  SELECT coalesce(jsonb_agg(to_jsonb(m) ORDER BY m.sort_key), '[]'::jsonb)
  INTO v_lines
  FROM (
    SELECT
      (e.elem->>'party_id')::uuid AS party_id,
      sum(coalesce((e.elem->>'amount')::numeric, 0)) AS amount,
      nullif(
        (array_agg(nullif(e.elem->>'narration', '') ORDER BY e.ord)
          FILTER (WHERE nullif(e.elem->>'narration', '') IS NOT NULL))[1],
        ''
      ) AS narration,
      min(e.ord) AS sort_key
    FROM jsonb_array_elements(coalesce(p_payload->'lines', '[]'::jsonb))
      WITH ORDINALITY AS e(elem, ord)
    WHERE nullif(e.elem->>'party_id', '') IS NOT NULL
      AND coalesce((e.elem->>'amount')::numeric, 0) > 0
    GROUP BY (e.elem->>'party_id')::uuid
  ) m;

  SELECT coalesce(sum((x->>'amount')::numeric), 0)
  INTO v_total
  FROM jsonb_array_elements(v_lines) x;
  IF v_total <= 0 THEN RAISE EXCEPTION 'Receipt total must be greater than zero'; END IF;

  v_no := public.next_document_no(v_company_id, 'cash_receipt', NULL);
  INSERT INTO public.vouchers (
    organization_id, company_id, voucher_type, voucher_no, voucher_date,
    total_amount, narration, status, created_by, salesman_id, payment_method
  ) VALUES (
    v_org_id, v_company_id, 'CR', v_no, v_date, v_total,
    NULLIF(p_payload->>'narration',''), 'posted', auth.uid(), v_salesman_id, v_method
  ) RETURNING id INTO v_id;

  FOR v_line IN
    SELECT
      (x->>'party_id')::uuid AS party_id,
      (x->>'amount')::numeric AS amount,
      nullif(x->>'narration', '') AS narration
    FROM jsonb_array_elements(v_lines) x
  LOOP
    INSERT INTO public.voucher_lines (voucher_id, company_id, party_id, amount, narration, sort_order)
    VALUES (v_id, v_company_id, v_line.party_id, v_line.amount, v_line.narration, v_idx);
    PERFORM private.post_ledger(v_org_id, v_company_id, v_line.party_id, v_date,
      0, v_line.amount,
      COALESCE(
        v_line.narration,
        CASE WHEN v_method = 'incentive' THEN 'Customer incentive ' ELSE 'Cash receipt ' END || v_no
      ),
      'vouchers', v_id, 'CR');

    IF v_method <> 'incentive' AND NOT v_skip_recovery AND v_line.party_id IS NOT NULL AND v_line.amount > 0 THEN
      SELECT * INTO v_party_row FROM public.parties WHERE id = v_line.party_id AND company_id = v_company_id;
      IF FOUND THEN
        INSERT INTO public.recoveries (
          organization_id, company_id, party_id, recovery_date, amount, remarks,
          voucher_id, salesman_id, route, city, created_by
        ) VALUES (
          v_org_id, v_company_id, v_line.party_id, v_date, v_line.amount,
          v_line.narration,
          v_id,
          v_salesman_id,
          v_party_row.route,
          v_party_row.city,
          auth.uid()
        );
      END IF;
    END IF;

    v_idx := v_idx + 1;
  END LOOP;
  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_cash_receipt(p_payload jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_id uuid := (p_payload->>'voucher_id')::uuid;
  v_v public.vouchers%rowtype;
  v_line RECORD;
  v_company_id uuid := (p_payload->>'company_id')::uuid;
  v_org_id uuid := (p_payload->>'organization_id')::uuid;
  v_salesman_id uuid := NULLIF(p_payload->>'salesman_id', '')::uuid;
  v_method text;
  v_date date := coalesce((p_payload->>'voucher_date')::date, current_date);
  v_total numeric := 0;
  v_idx int := 0;
  v_party_row public.parties%rowtype;
  v_lines jsonb;
BEGIN
  PERFORM set_config('app.replacing_document_lines', '1', true);
  PERFORM set_config('app.cancelling_recovery', '1', true);

  SELECT * INTO v_v FROM public.vouchers WHERE id = v_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Voucher not found'; END IF;
  IF NOT private.can_write_company(v_v.company_id) THEN RAISE EXCEPTION 'No write access'; END IF;
  IF v_v.status <> 'posted' THEN RAISE EXCEPTION 'This voucher is already cancelled'; END IF;
  IF v_v.voucher_type <> 'CR' THEN RAISE EXCEPTION 'This is not a cash receipt'; END IF;
  IF v_company_id IS DISTINCT FROM v_v.company_id THEN RAISE EXCEPTION 'Company does not match this voucher'; END IF;

  v_method := lower(trim(coalesce(nullif(p_payload->>'payment_method', ''), v_v.payment_method, 'cash')));
  IF v_method NOT IN ('cash', 'bank_transfer', 'other', 'incentive') THEN
    RAISE EXCEPTION 'Payment method must be cash, bank transfer, other, or incentive';
  END IF;

  IF v_salesman_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.salesmen s
    WHERE s.id = v_salesman_id AND s.company_id = v_company_id
  ) THEN
    RAISE EXCEPTION 'Salesman does not belong to this company';
  END IF;

  SELECT coalesce(jsonb_agg(to_jsonb(m) ORDER BY m.sort_key), '[]'::jsonb)
  INTO v_lines
  FROM (
    SELECT
      (e.elem->>'party_id')::uuid AS party_id,
      sum(coalesce((e.elem->>'amount')::numeric, 0)) AS amount,
      nullif(
        (array_agg(nullif(e.elem->>'narration', '') ORDER BY e.ord)
          FILTER (WHERE nullif(e.elem->>'narration', '') IS NOT NULL))[1],
        ''
      ) AS narration,
      min(e.ord) AS sort_key
    FROM jsonb_array_elements(coalesce(p_payload->'lines', '[]'::jsonb))
      WITH ORDINALITY AS e(elem, ord)
    WHERE nullif(e.elem->>'party_id', '') IS NOT NULL
      AND coalesce((e.elem->>'amount')::numeric, 0) > 0
    GROUP BY (e.elem->>'party_id')::uuid
  ) m;

  SELECT coalesce(sum((x->>'amount')::numeric), 0)
  INTO v_total
  FROM jsonb_array_elements(v_lines) x;
  IF v_total <= 0 THEN RAISE EXCEPTION 'Receipt total must be greater than zero'; END IF;

  DELETE FROM public.recoveries WHERE voucher_id = v_v.id;
  DELETE FROM public.ledger_entries WHERE ref_table = 'vouchers' AND ref_id = v_v.id;
  DELETE FROM public.voucher_lines WHERE voucher_id = v_v.id;

  UPDATE public.vouchers SET
    voucher_date = v_date,
    total_amount = v_total,
    narration = NULLIF(p_payload->>'narration',''),
    salesman_id = v_salesman_id,
    payment_method = v_method,
    updated_at = now()
  WHERE id = v_v.id;

  FOR v_line IN
    SELECT
      (x->>'party_id')::uuid AS party_id,
      (x->>'amount')::numeric AS amount,
      nullif(x->>'narration', '') AS narration
    FROM jsonb_array_elements(v_lines) x
  LOOP
    INSERT INTO public.voucher_lines (voucher_id, company_id, party_id, amount, narration, sort_order)
    VALUES (
      v_v.id, v_company_id, v_line.party_id, v_line.amount,
      v_line.narration, v_idx
    );
    PERFORM private.post_ledger(
      v_org_id, v_company_id, v_line.party_id, v_date,
      0, v_line.amount,
      COALESCE(
        v_line.narration,
        CASE WHEN v_method = 'incentive' THEN 'Customer incentive ' ELSE 'Cash receipt ' END || v_v.voucher_no
      ),
      'vouchers', v_v.id, 'CR'
    );

    IF v_method <> 'incentive' AND v_line.party_id IS NOT NULL AND v_line.amount > 0 THEN
      SELECT * INTO v_party_row FROM public.parties WHERE id = v_line.party_id AND company_id = v_company_id;
      IF FOUND THEN
        INSERT INTO public.recoveries (
          organization_id, company_id, party_id, recovery_date, amount, remarks,
          voucher_id, salesman_id, route, city, created_by
        ) VALUES (
          v_org_id, v_company_id, v_line.party_id, v_date, v_line.amount,
          v_line.narration,
          v_v.id,
          v_salesman_id,
          v_party_row.route,
          v_party_row.city,
          auth.uid()
        );
      END IF;
    END IF;

    v_idx := v_idx + 1;
  END LOOP;
  RETURN v_v.id;
END;
$function$;

CREATE OR REPLACE FUNCTION private.cash_events(
  p_company_id uuid,
  p_as_of date
)
RETURNS TABLE (
  line_date date,
  sort_at timestamptz,
  source text,
  direction text,
  amount numeric,
  title text,
  ref_id uuid,
  movement_id uuid,
  pair_id uuid,
  sector text,
  code text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT
    s.invoice_date,
    s.created_at,
    'sale'::text,
    'in'::text,
    s.amount_paid,
    trim(both ' —' from concat_ws(' — ', nullif(s.invoice_no, ''), nullif(p.name_en, ''))),
    s.id,
    null::uuid,
    null::uuid,
    nullif(btrim(p.route), ''),
    nullif(btrim(p.party_code), '')
  FROM public.sale_invoices s
  LEFT JOIN public.parties p ON p.id = s.party_id
  WHERE s.company_id = p_company_id
    AND s.status = 'posted'
    AND coalesce(s.amount_paid, 0) > 0
    AND s.invoice_date <= p_as_of

  UNION ALL

  SELECT
    coalesce(r.recovery_date, (timezone('Asia/Karachi', r.created_at))::date),
    r.created_at,
    'recovery'::text,
    'in'::text,
    r.amount,
    coalesce(nullif(btrim(p.name_en), ''), 'Recovery'),
    coalesce(r.voucher_id, r.id),
    null::uuid,
    null::uuid,
    nullif(btrim(p.route), ''),
    nullif(btrim(p.party_code), '')
  FROM public.recoveries r
  LEFT JOIN public.parties p ON p.id = r.party_id
  WHERE r.company_id = p_company_id
    AND coalesce(r.amount, 0) > 0
    AND coalesce(r.recovery_date, (timezone('Asia/Karachi', r.created_at))::date) <= p_as_of

  UNION ALL

  SELECT
    coalesce(v.voucher_date, (timezone('Asia/Karachi', v.created_at))::date),
    coalesce(v.created_at, v.voucher_date::timestamptz),
    'cash_receipt'::text,
    'in'::text,
    vl.amount,
    coalesce(nullif(btrim(p.name_en), ''), nullif(btrim(v.narration), ''), v.voucher_no, 'Cash receipt'),
    v.id,
    null::uuid,
    null::uuid,
    nullif(btrim(p.route), ''),
    nullif(btrim(p.party_code), '')
  FROM public.vouchers v
  JOIN public.voucher_lines vl ON vl.voucher_id = v.id
  LEFT JOIN public.parties p ON p.id = vl.party_id
  WHERE v.company_id = p_company_id
    AND v.voucher_type = 'CR'
    AND v.status = 'posted'
    AND coalesce(v.payment_method, 'cash') = 'cash'
    AND coalesce(vl.amount, 0) > 0
    AND coalesce(v.voucher_date, (timezone('Asia/Karachi', v.created_at))::date) <= p_as_of
    AND NOT EXISTS (
      SELECT 1
      FROM public.recoveries r
      WHERE r.voucher_id = v.id
        AND r.party_id = vl.party_id
        AND abs(coalesce(r.amount, 0) - coalesce(vl.amount, 0)) < 0.01
    )

  UNION ALL

  SELECT
    e.expense_date,
    e.created_at,
    'expense'::text,
    'out'::text,
    e.amount,
    btrim(concat_ws(' — ', initcap(replace(e.category::text, '_', ' ')), nullif(btrim(e.remarks), ''))),
    e.id,
    null::uuid,
    null::uuid,
    null::text,
    null::text
  FROM public.expenses e
  WHERE e.company_id = p_company_id
    AND coalesce(e.amount, 0) > 0
    AND e.expense_date <= p_as_of

  UNION ALL

  SELECT
    coalesce(v.voucher_date, (timezone('Asia/Karachi', v.created_at))::date),
    coalesce(v.created_at, v.voucher_date::timestamptz),
    'cash_payment'::text,
    'out'::text,
    coalesce(
      nullif(v.total_amount, 0),
      (SELECT coalesce(sum(vl.amount), 0) FROM public.voucher_lines vl WHERE vl.voucher_id = v.id)
    ),
    coalesce(
      (
        SELECT nullif(btrim(p.name_en), '')
        FROM public.voucher_lines vl
        JOIN public.parties p ON p.id = vl.party_id
        WHERE vl.voucher_id = v.id
        LIMIT 1
      ),
      nullif(btrim(v.narration), ''),
      v.voucher_no,
      'Cash payment'
    ),
    v.id,
    null::uuid,
    null::uuid,
    null::text,
    (
      SELECT nullif(btrim(p.party_code), '')
      FROM public.voucher_lines vl
      JOIN public.parties p ON p.id = vl.party_id
      WHERE vl.voucher_id = v.id
      LIMIT 1
    )
  FROM public.vouchers v
  WHERE v.company_id = p_company_id
    AND v.voucher_type = 'CP'
    AND v.status = 'posted'
    AND v.payment_method = 'cash'
    AND coalesce(v.voucher_date, (timezone('Asia/Karachi', v.created_at))::date) <= p_as_of
    AND coalesce(
      nullif(v.total_amount, 0),
      (SELECT coalesce(sum(vl.amount), 0) FROM public.voucher_lines vl WHERE vl.voucher_id = v.id)
    ) > 0

  UNION ALL

  SELECT
    m.movement_date,
    m.created_at,
    m.kind,
    m.direction,
    m.amount,
    CASE m.kind
      WHEN 'opening' THEN 'Opening cash'
      WHEN 'person_borrow' THEN 'Transferred from ' || coalesce(l.name, 'a person')
      WHEN 'person_repay' THEN 'Returned to ' || coalesce(l.name, 'a person')
      WHEN 'company_borrow' THEN
        CASE WHEN m.direction = 'in'
          THEN 'Transferred from ' || coalesce(c.name, 'a company')
          ELSE 'Transferred to ' || coalesce(c.name, 'a company')
        END
      ELSE
        CASE WHEN m.direction = 'out'
          THEN 'Returned to ' || coalesce(c.name, 'a company')
          ELSE 'Received back from ' || coalesce(c.name, 'a company')
        END
    END,
    m.id,
    m.id,
    m.pair_id,
    null::text,
    null::text
  FROM public.cash_movements m
  LEFT JOIN public.cash_lenders l ON l.id = m.lender_id
  LEFT JOIN public.companies c ON c.id = m.counterparty_company_id
  WHERE m.company_id = p_company_id
    AND m.movement_date <= p_as_of;
$$;
