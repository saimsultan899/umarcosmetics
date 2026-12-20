"use client";

import { PartyCodePicker } from "@/components/forms/party-code-picker";
import { SalesmanSelect } from "@/components/forms/salesman-select";
import { GatePassForm } from "@/components/trading/gate-pass-form";
import { PurchaseInvoiceForm } from "@/components/trading/purchase-invoice-form";
import { ReturnForm } from "@/components/trading/return-form";
import { SaleInvoiceForm } from "@/components/trading/sale-invoice-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CashReceiptForm } from "@/components/vouchers/cash-receipt-form";
import { JournalVoucherForm } from "@/components/vouchers/journal-form";
import { CashVoucherForm } from "@/components/vouchers/voucher-lines-form";
import { handleEnterAsNext } from "@/lib/keyboard/enter-nav";
import { useSingleSubmit } from "@/lib/forms/single-submit";
import { offlineAwareSubmit } from "@/lib/offline/offline-submit";
import { createClient } from "@/lib/supabase/client";
import { useTradingCatalog } from "@/lib/trading/catalog-client";
import type { LineItemDraft, PaymentType } from "@/lib/types/trading";
import { AMOUNT_PLACEHOLDER, AMOUNT_STEP, formatPkr } from "@/lib/utils";
import {
  findSameDayRecoveries,
  formatRecoveryWhen,
  type SameDayRecovery,
} from "@/lib/vouchers/same-day-recovery";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useMemo, useState } from "react";

const WIDE_TABLES = new Set([
  "sale_invoices",
  "purchase_invoices",
  "sale_returns",
  "purchase_returns",
  "gate_passes",
  "vouchers",
]);

export function postedEditIsWide(table: string) {
  return WIDE_TABLES.has(table);
}

function asDate(value: unknown) {
  return String(value || "").slice(0, 10);
}

function discountPercent(qty: number, rate: number, discountAmount: number) {
  const gross = qty * rate;
  if (!(gross > 0) || !(discountAmount > 0)) return "0";
  return String(Math.round((discountAmount / gross) * 10000) / 100);
}

function toLines(
  rows: Array<Record<string, unknown>>,
  withBonus: boolean,
): LineItemDraft[] {
  return [...rows]
    .sort((a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0))
    .map((row) => {
      const qty = Number(row.qty || 0);
      const rate = Number(row.rate || 0);
      const bonus = withBonus ? Number(row.bonus_qty || 0) : 0;
      const toPctNum = Math.max(0, Number(row.to_pct || 0));
      const gross = qty * rate;
      const toAmtNum =
        toPctNum > 0
          ? Number(row.to_amount || 0) > 0
            ? Number(row.to_amount || 0)
            : Math.round(((gross * toPctNum) / 100) * 100) / 100
          : 0;
      const afterTo = Math.max(0, gross - toAmtNum);
      const totalDisc = Number(row.discount || 0);
      const tradeLessAmt = toPctNum > 0 ? Math.max(0, totalDisc - toAmtNum) : totalDisc;
      const discount =
        toPctNum > 0
          ? afterTo > 0 && tradeLessAmt > 0
            ? String(Math.round((tradeLessAmt / afterTo) * 10000) / 100)
            : "0"
          : discountPercent(qty, rate, totalDisc);
      return {
        key: crypto.randomUUID(),
        product_id: String(row.product_id || ""),
        product_code: String(row.product_code || ""),
        product_name: String(row.product_name || ""),
        qty: String(qty),
        bonus: bonus > 0 ? String(bonus) : "0",
        rate: String(rate),
        toPct: toPctNum > 0 ? String(toPctNum) : "0",
        discount,
        scheme: String(row.scheme || ""),
        amount: Number(row.amount || 0),
      };
    });
}

export function PostedDocumentEditor({
  table,
  id,
  onDone,
}: {
  table: string;
  id: string;
  onDone: () => void;
}) {
  const [companyId, setCompanyId] = useState("");
  const [doc, setDoc] = useState<Record<string, unknown> | null>(null);
  const [userCartonTrade, setUserCartonTrade] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setDoc(null);
    setError(null);
    setCompanyId("");
    void (async () => {
      try {
        const [loaded, userFlag] = await Promise.all([
          loadPostedDocument(table, id),
          loadUserCartonTradeFlag(),
        ]);
        if (cancelled) return;
        setCompanyId(String(loaded.company_id || ""));
        setUserCartonTrade(userFlag);
        setDoc(loaded);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Could not open this entry");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [table, id]);

  const catalog = useTradingCatalog(companyId, {
    enabled: Boolean(companyId),
    stock: table === "sale_invoices",
    salesmen:
      table === "sale_invoices" ||
      table === "recoveries" ||
      table === "vouchers",
  });

  if (error) {
    return <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>;
  }
  if (!doc) {
    return <p className="py-8 text-center text-sm text-[var(--muted)]">Opening entry…</p>;
  }

  const organizationId = String(doc.organization_id || "");

  // Brand / company-statement CP vouchers store amount on the header and may
  // have zero voucher_lines. Edit without waiting on the trading catalog.
  if (table === "vouchers" && String(doc.voucher_type || "") === "CP" && doc.warehouse_id) {
    const lines = Array.isArray(doc.voucher_lines)
      ? [...(doc.voucher_lines as Array<Record<string, unknown>>)].sort(
          (a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0),
        )
      : [];
    return (
      <CashVoucherForm
        kind="CP"
        companyId={companyId}
        organizationId={organizationId}
        parties={catalog.ready ? catalog.parties : []}
        editing={{
          id,
          voucherNo: String(doc.voucher_no || ""),
          date: asDate(doc.voucher_date),
          narration: String(doc.narration || ""),
          paymentMethod: String(doc.payment_method || "cash"),
          senderBank: String(doc.sender_bank_name || ""),
          senderAccountName: String(doc.sender_account_name || ""),
          senderAccountNo: String(doc.sender_account_no || ""),
          receiverBank: String(
            doc.receiver_bank_name || doc.bank_name || "",
          ),
          receiverAccountName: String(
            doc.receiver_account_name || doc.bank_account_name || "",
          ),
          receiverAccountNo: String(
            doc.receiver_account_no || doc.bank_account_no || "",
          ),
          warehouseId: String(doc.warehouse_id),
          totalAmount: Number(doc.total_amount || 0),
          lines: lines.map((line) => ({
            party_id: String(line.party_id || ""),
            amount: String(line.amount || ""),
            narration: String(line.narration || ""),
          })),
        }}
        onDone={onDone}
      />
    );
  }

  if (!catalog.ready) {
    return <p className="py-8 text-center text-sm text-[var(--muted)]">Opening entry…</p>;
  }
  if (catalog.error) {
    return (
      <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{catalog.error}</p>
    );
  }

  if (table === "sale_invoices") {
    const items = Array.isArray(doc.sale_invoice_items)
      ? (doc.sale_invoice_items as Array<Record<string, unknown>>)
      : [];
    const party = doc.parties as { party_code?: string } | null;
    const companyMeta = doc.companies as { carton_trade_format_enabled?: boolean } | null;
    const hasCartonFields =
      Number(doc.dm_less_amount || 0) > 0 ||
      Number(doc.freight_amount || 0) > 0 ||
      items.some((it) => Number(it.to_pct || 0) > 0);
    const cartonTradeFormat = Boolean(
      userCartonTrade || companyMeta?.carton_trade_format_enabled || hasCartonFields,
    );
    const payment = String(doc.payment_type || "credit") as PaymentType;
    const grand = Number(doc.grand_total || 0);
    const paid = Number(doc.amount_paid || 0);
    return (
      <SaleInvoiceForm
        companyId={companyId}
        organizationId={organizationId}
        parties={catalog.parties}
        products={catalog.products}
        warehouses={catalog.warehouses}
        stockBalances={catalog.stockBalances}
        salesmen={catalog.salesmen}
        cartonTradeFormat={cartonTradeFormat}
        editing={{
          id,
          invoiceNo: String(doc.invoice_no || ""),
          partyId: String(doc.party_id || ""),
          salesmanId: String(doc.salesman_id || ""),
          warehouseId: String(doc.warehouse_id || ""),
          invoiceDate: asDate(doc.invoice_date),
          recoveryDueDate: doc.recovery_due_date
            ? asDate(doc.recovery_due_date)
            : "",
          paymentType: payment,
          amountPaid: paid,
          walkIn: String(party?.party_code || "").toUpperCase() === "WALKIN",
          narration: String(doc.narration || ""),
          extraDiscount: String(Number(doc.extra_discount || 0) || ""),
          dmLessPct: String(Number(doc.dm_less_pct || 0) || ""),
          dmLessAmount: String(Number(doc.dm_less_amount || 0) || ""),
          freightAmount: String(Number(doc.freight_amount || 0) || ""),
          lines: toLines(items, true),
          outstanding: Math.max(0, grand - paid),
        }}
        onDone={onDone}
      />
    );
  }

  if (table === "purchase_invoices") {
    const items = Array.isArray(doc.purchase_invoice_items)
      ? (doc.purchase_invoice_items as Array<Record<string, unknown>>)
      : [];
    const companyMeta = doc.companies as { carton_trade_format_enabled?: boolean } | null;
    const cartonTradeFormat = Boolean(
      userCartonTrade || companyMeta?.carton_trade_format_enabled,
    );
    return (
      <PurchaseInvoiceForm
        companyId={companyId}
        organizationId={organizationId}
        parties={catalog.parties}
        products={catalog.products}
        warehouses={catalog.warehouses}
        cartonTradeFormat={cartonTradeFormat}
        editing={{
          id,
          invoiceNo: String(doc.invoice_no || ""),
          partyId: String(doc.party_id || ""),
          warehouseId: String(doc.warehouse_id || ""),
          invoiceDate: asDate(doc.invoice_date),
          supplierBillNo: String(doc.supplier_bill_no || ""),
          companyInvoiceDate: doc.company_invoice_date
            ? asDate(doc.company_invoice_date)
            : "",
          gatePassId: String(doc.gate_pass_id || ""),
          narration: String(doc.narration || ""),
          extraDiscount: String(Number(doc.extra_discount || 0) || ""),
          amountDifference: String(Number(doc.amount_difference || 0) || ""),
          lines: toLines(items, false),
        }}
        onDone={onDone}
      />
    );
  }

  if (table === "sale_returns" || table === "purchase_returns") {
    const key = table === "sale_returns" ? "sale_return_items" : "purchase_return_items";
    const items = Array.isArray(doc[key])
      ? (doc[key] as Array<Record<string, unknown>>)
      : [];
    const kind = table === "sale_returns" ? "sale" : "purchase";
    return (
      <ReturnForm
        kind={kind}
        companyId={companyId}
        organizationId={organizationId}
        parties={catalog.parties}
        products={catalog.products}
        warehouses={catalog.warehouses}
        editing={{
          id,
          returnNo: String(doc.return_no || ""),
          partyId: String(doc.party_id || ""),
          warehouseId: String(doc.warehouse_id || ""),
          returnDate: asDate(doc.return_date),
          narration: String(doc.narration || ""),
          extraDiscount: String(Number(doc.extra_discount || 0) || ""),
          invoiceId:
            kind === "sale"
              ? (doc.sale_invoice_id as string | null)
              : (doc.purchase_invoice_id as string | null),
          lines: toLines(items, kind === "sale"),
          grandTotal: Number(doc.grand_total || 0),
        }}
        onDone={onDone}
      />
    );
  }

  if (table === "gate_passes") {
    const items = Array.isArray(doc.gate_pass_items)
      ? [...(doc.gate_pass_items as Array<Record<string, unknown>>)].sort(
          (a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0),
        )
      : [];
    const companyMeta = doc.companies as
      | { name?: string; city?: string | null; ntn?: string | null }
      | null;
    return (
      <GatePassForm
        companyId={companyId}
        organizationId={organizationId}
        companyName={String(companyMeta?.name || "Company")}
        companyCity={companyMeta?.city ?? null}
        companyNtn={companyMeta?.ntn ?? null}
        parties={catalog.parties}
        products={catalog.products}
        warehouses={catalog.warehouses}
        editing={{
          id,
          passNo: String(doc.pass_no || ""),
          partyId: String(doc.party_id || ""),
          warehouseId: String(doc.warehouse_id || ""),
          passDate: asDate(doc.pass_date),
          manufacturer: String(doc.manufacturer || ""),
          vehicleNo: String(doc.vehicle_no || ""),
          transporter: String(doc.transporter || ""),
          poNo: String(doc.po_no || ""),
          biltyNo: String(doc.bilty_no || ""),
          remarks: String(doc.remarks || ""),
          lines: items.map((row) => ({
            key: crypto.randomUUID(),
            product_id: String(row.product_id || ""),
            product_code: String(row.product_code || ""),
            product_name: String(row.product_name || ""),
            qty: String(Number(row.qty || 0) || ""),
          })),
        }}
        onDone={onDone}
      />
    );
  }

  if (table === "vouchers") {
    const kind = String(doc.voucher_type || "");
    const lines = Array.isArray(doc.voucher_lines)
      ? [...(doc.voucher_lines as Array<Record<string, unknown>>)].sort(
          (a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0),
        )
      : [];
    if (kind === "CR") {
      const partyById = new Map(
        catalog.parties.map((p) => [p.id, p] as const),
      );
      // Sum amounts when the same shop appears twice (e.g. top-row add + sheet).
      const mergedLines = new Map<
        string,
        {
          partyId: string;
          partyCode: string;
          partyName: string;
          amount: number;
          remarks: string;
        }
      >();
      for (const line of lines) {
        const partyId = String(line.party_id || "");
        if (!partyId) continue;
        const party = partyById.get(partyId);
        const amount = Number(line.amount || 0);
        const remarks = String(line.narration || "");
        const prev = mergedLines.get(partyId);
        if (!prev) {
          mergedLines.set(partyId, {
            partyId,
            partyCode: party?.party_code || "",
            partyName: party?.name_en || "",
            amount,
            remarks,
          });
        } else {
          mergedLines.set(partyId, {
            ...prev,
            amount: prev.amount + amount,
            remarks: remarks || prev.remarks,
          });
        }
      }
      const companyMeta = doc.companies as { carton_trade_format_enabled?: boolean } | null;
      const allowIncentive = Boolean(
        userCartonTrade ||
          companyMeta?.carton_trade_format_enabled ||
          String(doc.payment_method || "").toLowerCase() === "incentive",
      );
      return (
        <CashReceiptForm
          companyId={companyId}
          organizationId={organizationId}
          parties={catalog.parties}
          salesmen={catalog.salesmen}
          allowIncentive={allowIncentive}
          editing={{
            id,
            voucherNo: String(doc.voucher_no || ""),
            date: asDate(doc.voucher_date),
            createdAt: doc.created_at ? String(doc.created_at) : undefined,
            narration: String(doc.narration || ""),
            salesmanId: doc.salesman_id ? String(doc.salesman_id) : "",
            paymentMethod: doc.payment_method ? String(doc.payment_method) : "cash",
            lines: [...mergedLines.values()],
          }}
          onDone={onDone}
        />
      );
    }
    if (kind === "CP") {
      return (
        <CashVoucherForm
          kind={kind}
          companyId={companyId}
          organizationId={organizationId}
          parties={catalog.parties}
          editing={{
            id,
            voucherNo: String(doc.voucher_no || ""),
            date: asDate(doc.voucher_date),
            narration: String(doc.narration || ""),
            paymentMethod: String(doc.payment_method || "cash"),
            senderBank: String(doc.sender_bank_name || ""),
            senderAccountName: String(doc.sender_account_name || ""),
            senderAccountNo: String(doc.sender_account_no || ""),
            receiverBank: String(
              doc.receiver_bank_name || doc.bank_name || "",
            ),
            receiverAccountName: String(
              doc.receiver_account_name || doc.bank_account_name || "",
            ),
            receiverAccountNo: String(
              doc.receiver_account_no || doc.bank_account_no || "",
            ),
            warehouseId: doc.warehouse_id
              ? String(doc.warehouse_id)
              : null,
            totalAmount: Number(doc.total_amount || 0),
            lines: lines.map((line) => ({
              party_id: String(line.party_id || ""),
              amount: String(line.amount || ""),
              narration: String(line.narration || ""),
            })),
          }}
          onDone={onDone}
        />
      );
    }
    if (kind === "JV") {
      return (
        <JournalVoucherForm
          companyId={companyId}
          organizationId={organizationId}
          parties={catalog.parties}
          editing={{
            id,
            voucherNo: String(doc.voucher_no || ""),
            date: asDate(doc.voucher_date),
            narration: String(doc.narration || ""),
            lines: lines.map((line) => ({
              debit_party_id: String(line.debit_party_id || ""),
              credit_party_id: String(line.credit_party_id || ""),
              amount: String(line.amount || ""),
              narration: String(line.narration || ""),
            })),
          }}
          onDone={onDone}
        />
      );
    }
  }

  if (table === "recoveries") {
    return (
      <RecoveryEditForm
        companyId={companyId}
        organizationId={organizationId}
        parties={catalog.parties}
        salesmen={catalog.salesmen}
        doc={doc}
        onDone={onDone}
      />
    );
  }

  return <p className="text-sm text-[var(--muted)]">This entry cannot be edited here.</p>;
}

function RecoveryEditForm({
  companyId,
  organizationId,
  parties,
  salesmen,
  doc,
  onDone,
}: {
  companyId: string;
  organizationId: string;
  parties: import("@/lib/types/database").Party[];
  salesmen: import("@/lib/queries/salesmen").SalesmanOption[];
  doc: Record<string, unknown>;
  onDone: () => void;
}) {
  const originalPartyId = String(doc.party_id || "");
  const originalAmount = Number(doc.amount || 0);
  const [partyId, setPartyId] = useState(originalPartyId);
  const [date, setDate] = useState(asDate(doc.recovery_date));
  const [amount, setAmount] = useState(
    originalAmount > 0 ? String(originalAmount) : "",
  );
  const [remarks, setRemarks] = useState(String(doc.remarks || ""));
  const [salesmanId, setSalesmanId] = useState(String(doc.salesman_id || ""));
  const [ledgerBalance, setLedgerBalance] = useState<number | null>(null);
  const [todayRecoveries, setTodayRecoveries] = useState<SameDayRecovery[]>([]);
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const singleSubmit = useSingleSubmit();
  const [error, setError] = useState<string | null>(null);

  const party = useMemo(
    () => parties.find((p) => p.id === partyId) || null,
    [parties, partyId],
  );

  // Current ledger already includes this recovery. Add it back so due matches
  // what update_recovery allows after reversing the old credit.
  const dueBalance = useMemo(() => {
    if (ledgerBalance == null) return null;
    if (partyId && partyId === originalPartyId) {
      return ledgerBalance + originalAmount;
    }
    return ledgerBalance;
  }, [ledgerBalance, partyId, originalPartyId, originalAmount]);

  useEffect(() => {
    let cancelled = false;
    async function loadBalance(id: string) {
      if (!id) {
        setLedgerBalance(null);
        return;
      }
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setLedgerBalance(null);
        return;
      }
      try {
        const supabase = createClient();
        const result = await Promise.race([
          supabase.rpc("get_party_balance", {
            p_company_id: companyId,
            p_party_id: id,
            p_as_of: date,
          }),
          new Promise<null>((r) => setTimeout(() => r(null), 3000)),
        ]);
        const data =
          result && typeof result === "object" && "data" in result
            ? (result as { data: unknown }).data
            : null;
        if (!cancelled) setLedgerBalance(data == null ? null : Number(data));
      } catch {
        if (!cancelled) setLedgerBalance(null);
      }
    }
    void loadBalance(partyId);
    return () => {
      cancelled = true;
    };
  }, [companyId, partyId, date]);

  useEffect(() => {
    let cancelled = false;
    if (!partyId) {
      setTodayRecoveries([]);
      return;
    }
    void findSameDayRecoveries(companyId, partyId, date).then((rows) => {
      if (cancelled) return;
      setTodayRecoveries(rows.filter((row) => String(row.id || "") !== String(doc.id)));
    });
    return () => {
      cancelled = true;
    };
  }, [companyId, partyId, date, doc.id]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    await singleSubmit(async () => {
    setError(null);
    const value = Number(amount);
    if (!partyId || !(value > 0)) {
      setError("Select the customer and enter the amount received.");
      return;
    }
    if (todayRecoveries.length) {
      const listed = todayRecoveries
        .map((row) => {
          const when = formatRecoveryWhen(row.at);
          return when ? `${formatPkr(row.amount)} at ${when}` : formatPkr(row.amount);
        })
        .join(", ");
      const shop = party?.name_en || "This customer";
      const ok = window.confirm(
        `${shop} already has another recovery today${listed ? `: ${listed}` : ""}.\n\nUpdate this recovery anyway?`,
      );
      if (!ok) return;
    }

    setLoading(true);
    try {
      await offlineAwareSubmit({
        mutationType: "recovery_update",
        companyId,
        organizationId,
        payload: {
          recovery_id: doc.id,
          organization_id: organizationId,
          company_id: companyId,
          party_id: partyId,
          recovery_date: date,
          amount: value,
          remarks,
          salesman_id: salesmanId || null,
          route: party?.route || null,
          city: party?.city || null,
        },
      });
      setLoading(false);
      onDone();
      router.refresh();
    } catch (err) {
      setLoading(false);
      setError(err instanceof Error ? err.message : "Update failed");
    }
    });
  }

  return (
    <form
      onSubmit={onSubmit}
      className="space-y-4"
      data-enter-root
      onKeyDown={(e) => handleEnterAsNext(e)}
    >
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-sm text-[var(--muted)]">
        Edit like a sale invoice: change customer, date, amount, or salesman. Ledger and
        customer receivable update when you save.
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label>Date</Label>
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </div>
        <div>
          <Label>Amount received</Label>
          <Input
            type="number"
            min="0"
            step={AMOUNT_STEP}
            placeholder={AMOUNT_PLACEHOLDER}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            required
          />
          {dueBalance != null ? (
            <p className="mt-1 text-[11px] text-[var(--muted)]">
              Amount due (after reversing this entry):{" "}
              <span className="font-semibold text-[var(--ink)]">{formatPkr(dueBalance)}</span>
            </p>
          ) : null}
        </div>
        <div className="sm:col-span-2">
          <PartyCodePicker
            companyId={companyId}
            parties={parties}
            value={partyId}
            required
            label="Customer code / shop"
            filterSubtype={["customer", "both"]}
            onChange={setPartyId}
          />
        </div>
        {salesmen.length ? (
          <div>
            <SalesmanSelect
              salesmen={salesmen}
              value={salesmanId}
              onChange={setSalesmanId}
              hideHint
            />
          </div>
        ) : null}
        <div className={salesmen.length ? "" : "sm:col-span-2"}>
          <Label>Remarks</Label>
          <Input value={remarks} onChange={(e) => setRemarks(e.target.value)} />
        </div>
      </div>
      {todayRecoveries.length ? (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          This shop already has {todayRecoveries.length} other recovery
          {todayRecoveries.length === 1 ? "" : "ies"} today.
        </p>
      ) : null}
      {error ? (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button type="submit" loading={loading}>
          {loading ? "Updating..." : "Update recovery"}
        </Button>
      </div>
    </form>
  );
}

async function loadUserCartonTradeFlag(): Promise<boolean> {
  try {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return false;
    if (Boolean((user.app_metadata as Record<string, unknown> | undefined)?.carton_trade_format_enabled)) {
      return true;
    }
    const { data: profile } = await supabase
      .from("profiles")
      .select("carton_trade_format_enabled")
      .eq("id", user.id)
      .maybeSingle();
    return Boolean((profile as { carton_trade_format_enabled?: boolean } | null)?.carton_trade_format_enabled);
  } catch {
    return false;
  }
}

async function loadPostedDocument(table: string, id: string) {
  const supabase = createClient();
  const select =
    table === "sale_invoices"
      ? "*, parties(party_code), companies(carton_trade_format_enabled), sale_invoice_items(*)"
      : table === "purchase_invoices"
        ? "*, companies(carton_trade_format_enabled), purchase_invoice_items(*)"
        : table === "sale_returns"
          ? "*, sale_return_items(*)"
          : table === "purchase_returns"
            ? "*, purchase_return_items(*)"
            : table === "gate_passes"
              ? "*, gate_pass_items(*), companies(name, city, ntn)"
              : table === "vouchers"
                ? "*, companies(carton_trade_format_enabled), voucher_lines(*)"
                : table === "recoveries"
                  ? "*"
                  : "*";
  const { data, error } = await (
    supabase.from(table as "sale_invoices") as unknown as {
      select: (columns: string) => {
        eq: (
          column: string,
          value: string,
        ) => {
          maybeSingle: () => Promise<{
            data: Record<string, unknown> | null;
            error: { message: string } | null;
          }>;
        };
      };
    }
  )
    .select(select)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Entry not found");
  return data;
}
