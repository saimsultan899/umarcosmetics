export type PaymentType = "cash" | "credit" | "partial";
export type DocStatus = "draft" | "posted" | "cancelled";

export type LineItemDraft = {
  key: string;
  product_id: string;
  product_code: string;
  product_name: string;
  qty: string;
  /** Free / bonus pieces (item-wise scheme, e.g. 10+1). Not billed. */
  bonus: string;
  rate: string;
  /** Optional Trade Offer (T.O %) applied on gross before compounded Trade Less % (Carton Trade Format). */
  toPct?: string;
  /** Discount percent (0–100) applied to the line's gross (or after T.O % in Carton Trade Format). */
  discount: string;
  scheme: string;
  amount: number;
};

export type SaleInvoice = {
  id: string;
  company_id: string;
  invoice_no: string;
  invoice_date: string;
  party_id: string;
  warehouse_id: string;
  payment_type: PaymentType;
  subtotal: number;
  discount_total: number;
  extra_discount: number;
  dm_less_pct?: number;
  dm_less_amount?: number;
  freight_amount?: number;
  grand_total: number;
  amount_paid: number;
  narration: string | null;
  status: DocStatus;
  route: string | null;
  city: string | null;
  parties?: { name_en: string; party_code: string } | null;
  warehouses?: { name: string } | null;
};

export type PurchaseInvoice = {
  id: string;
  company_id: string;
  invoice_no: string;
  supplier_bill_no: string | null;
  company_invoice_date?: string | null;
  gate_pass_id?: string | null;
  invoice_date: string;
  party_id: string;
  warehouse_id: string;
  subtotal: number;
  discount_total: number;
  grand_total: number;
  narration: string | null;
  status: DocStatus;
  parties?: { name_en: string; party_code: string } | null;
  warehouses?: { name: string } | null;
  gate_passes?: { pass_no: string } | null;
};

export type StockTransfer = {
  id: string;
  company_id: string;
  transfer_no: string;
  transfer_date: string;
  from_warehouse_id: string;
  to_warehouse_id: string;
  narration: string | null;
  status: DocStatus;
  from_warehouse?: { name: string } | null;
  to_warehouse?: { name: string } | null;
};

export type GatePass = {
  id: string;
  company_id: string;
  pass_no: string;
  pass_date: string;
  party_id: string | null;
  warehouse_id: string | null;
  manufacturer: string | null;
  vehicle_no: string | null;
  transporter: string | null;
  po_no: string | null;
  bilty_no: string | null;
  remarks: string | null;
  status: DocStatus;
};

/** Rupee Trade Offer (T.O %) amount on gross (qty × rate), clamped to gross. */
export function calcLineToAmount(qty: string, rate: string, toPct?: string) {
  const gross = Number(qty || 0) * Number(rate || 0);
  const pct = Number(toPct || 0);
  if (!(gross > 0) || !(pct > 0)) return 0;
  return Math.round(Math.min(gross, (gross * pct) / 100) * 100) / 100;
}

/** Rupee Trade Less / Discount % applied AFTER T.O % is deducted (compounded when toPct > 0). */
export function calcCompoundedTradeLess(
  qty: string,
  rate: string,
  toPct: string | undefined,
  discountPct: string,
) {
  const gross = Number(qty || 0) * Number(rate || 0);
  const toAmt = calcLineToAmount(qty, rate, toPct);
  const afterTo = Math.max(0, gross - toAmt);
  const pct = Number(discountPct || 0);
  if (!(afterTo > 0) || !(pct > 0)) return 0;
  return Math.round(Math.min(afterTo, (afterTo * pct) / 100) * 100) / 100;
}

/** Total rupee discount on a line (T.O amount + compounded Trade Less / Discount %), clamped to gross. */
export function calcLineDiscount(
  qty: string,
  rate: string,
  discountPct: string,
  toPct?: string,
) {
  const gross = Number(qty || 0) * Number(rate || 0);
  if (!(gross > 0)) return 0;
  const toAmt = calcLineToAmount(qty, rate, toPct);
  const tradeLess = calcCompoundedTradeLess(qty, rate, toPct, discountPct);
  return Math.round(Math.min(gross, toAmt + tradeLess) * 100) / 100;
}

export function calcLineAmount(
  qty: string,
  rate: string,
  discountPct: string,
  toPct?: string,
) {
  const gross = Number(qty || 0) * Number(rate || 0);
  return Math.max(
    0,
    Math.round((gross - calcLineDiscount(qty, rate, discountPct, toPct)) * 100) /
      100,
  );
}

export function emptyLine(): LineItemDraft {
  return {
    key: crypto.randomUUID(),
    product_id: "",
    product_code: "",
    product_name: "",
    qty: "1",
    bonus: "0",
    rate: "0",
    toPct: "0",
    discount: "0",
    scheme: "",
    amount: 0,
  };
}
