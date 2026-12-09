import type { Product } from "@/lib/types/database";
import { calcLineDiscount, type PaymentType } from "@/lib/types/trading";
import { formatPkr } from "@/lib/utils";

export type PriceMode = "retail" | "sale" | "wholesale";
export type PosMode = "sale" | "return";

export type PosCartLine = {
  product_id: string;
  product_code: string;
  product_name: string;
  qty: number;
  rate: number;
  discountPct: number;
  amount: number;
  maxReturnQty?: number;
};

export type HeldBill = {
  id: string;
  savedAt: string;
  label: string;
  partyId: string;
  walkIn: boolean;
  paymentType: PaymentType;
  extraDiscount: string;
  narration: string;
  lines: PosCartLine[];
};

export type LastReceipt = {
  kind: PosMode;
  id: string;
  docNo: string;
  refInvoiceNo?: string | null;
  date: string;
  printedAt: string;
  partyName: string;
  lines: PosCartLine[];
  subtotal: number;
  tradeDiscount: number;
  extraDiscount: number;
  billAmount: number;
  cashReceived: number;
  changeDue: number;
  creditAdded: number;
  paymentType: PaymentType;
  narration: string | null;
};

export type TodayInvoiceRow = {
  id: string;
  invoice_no: string;
  invoice_date: string;
  payment_type: string;
  grand_total: number;
  amount_paid: number;
  status: string;
  party_name: string;
  party_code: string;
};

export type CustomerCreditRow = {
  party_id: string;
  party_code: string;
  name_en: string;
  route: string | null;
  phone: string | null;
  credit_limit: number;
  balance: number;
};

export type UndoRemovedLine = {
  line: PosCartLine;
  index: number;
};

export function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}

export function lineAmount(qty: number, rate: number, discountPct: number) {
  const gross = qty * rate;
  const disc = calcLineDiscount(String(qty), String(rate), String(discountPct));
  return roundMoney(Math.max(0, gross - disc));
}

export function pickProductRate(product: Product, mode: PriceMode): number {
  const retail = Number(product.retail_rate || 0);
  const sale = Number(product.sale_rate || 0);
  const wholesale = Number(product.wholesale_rate || 0);
  if (mode === "retail") return retail > 0 ? retail : sale > 0 ? sale : wholesale;
  if (mode === "wholesale") return wholesale > 0 ? wholesale : sale > 0 ? sale : retail;
  return sale > 0 ? sale : retail > 0 ? retail : wholesale;
}

export function formatBal(val: number) {
  if (Math.abs(val) < 0.005) return "Rs 0.00";
  return `${formatPkr(Math.abs(val))} ${val >= 0 ? "Dr" : "Cr"}`;
}
