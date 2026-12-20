"use client";

import { PartyCodePicker } from "@/components/forms/party-code-picker";
import { SalesmanSelect } from "@/components/forms/salesman-select";
import { LineItemsEditor, summarizeLines, type LineItemsEditorHandle } from "@/components/trading/line-items-editor";
import { Button } from "@/components/ui/button";
import { useCreateDialogClose } from "@/components/ui/create-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { localDateIso } from "@/lib/dates";
import { handleEnterAsNext } from "@/lib/keyboard/enter-nav";
import { offlineAwareSubmit } from "@/lib/offline/offline-submit";
import { createClient } from "@/lib/supabase/client";
import type { Party, Product, Warehouse } from "@/lib/types/database";
import type { SalesmanOption } from "@/lib/queries/salesmen";
import {
  type LineItemDraft,
  type PaymentType,
  calcLineDiscount,
  calcLineToAmount,
} from "@/lib/types/trading";
import { readWalkInSlip } from "@/lib/print/walk-in-slip";
import {
  normalizeSaleStockPolicy,
  reviewSaleStock,
  type SaleStockPolicy,
} from "@/lib/trading/sale-stock-policy";
import { useSingleSubmit } from "@/lib/forms/single-submit";
import { useDialogInvoiceNo } from "@/lib/trading/preview-document-no";
import {
  createSaleClientRequestId,
} from "@/lib/trading/sale-invoice-submit";
import { formatNumber, formatPkr } from "@/lib/utils";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";

const UUID_RE =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

function friendlyStockError(
  message: string,
  products: Product[],
  warehouses: Warehouse[],
) {
  return message.replace(UUID_RE, (id) => {
    const product = products.find((p) => p.id === id);
    if (product) return `${product.code} — ${product.name_en}`;
    const warehouse = warehouses.find((w) => w.id === id);
    if (warehouse) return warehouse.name;
    return id;
  });
}

export type StockBalanceLite = {
  product_id: string;
  warehouse_id: string;
  qty: number;
};

export type SaleInvoiceEdit = {
  id: string;
  invoiceNo: string;
  partyId: string;
  salesmanId: string;
  warehouseId: string;
  invoiceDate: string;
  recoveryDueDate?: string;
  paymentType: PaymentType;
  amountPaid: number;
  walkIn: boolean;
  narration: string;
  extraDiscount: string;
  dmLessPct?: string;
  dmLessAmount?: string;
  freightAmount?: string;
  lines: LineItemDraft[];
  outstanding: number;
};

export function SaleInvoiceForm({
  companyId,
  organizationId,
  parties,
  products,
  warehouses,
  stockBalances = [],
  salesmen = [],
  saleStockPolicy = "confirm",
  cartonTradeFormat = false,
  editing,
  onDone,
}: {
  companyId: string;
  organizationId: string;
  parties: Party[];
  products: Product[];
  warehouses: Warehouse[];
  stockBalances?: StockBalanceLite[];
  salesmen?: SalesmanOption[];
  saleStockPolicy?: SaleStockPolicy;
  cartonTradeFormat?: boolean;
  editing?: SaleInvoiceEdit;
  onDone?: () => void;
}) {
  const router = useRouter();
  const closeDialog = useCreateDialogClose();
  useDialogInvoiceNo(companyId, "sale_invoice", editing?.invoiceNo);
  const linesEditorRef = useRef<LineItemsEditorHandle>(null);
  const clientRequestIdRef = useRef<string | null>(
    editing ? null : createSaleClientRequestId(),
  );
  const [stockPolicy, setStockPolicy] = useState<SaleStockPolicy>(
    normalizeSaleStockPolicy(saleStockPolicy),
  );

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    void supabase
      .from("companies")
      .select("sale_stock_policy")
      .eq("id", companyId)
      .maybeSingle()
      .then(({ data }) => {
        if (!cancelled && data) {
          setStockPolicy(normalizeSaleStockPolicy(data.sale_stock_policy));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [companyId]);
  const customers = useMemo(
    () => parties.filter((p) => p.party_subtype === "customer" || p.party_subtype === "both" || p.party_type === "PARTY"),
    [parties],
  );
  const [sector, setSector] = useState(() => {
    const id = editing?.partyId;
    if (!id) return "";
    const hit = parties.find((p) => p.id === id);
    return (hit?.route || "").trim();
  });
  const sectorOptions = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const p of customers) {
      const v = (p.route || "").trim();
      if (!v) continue;
      const key = v.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(v);
    }
    return out.sort((a, b) => a.localeCompare(b));
  }, [customers]);
  const filteredCustomers = useMemo(() => {
    if (!sector) return customers;
    return customers.filter((p) => (p.route || "").trim() === sector);
  }, [customers, sector]);

  // product_id → warehouses that stock it, highest qty first
  const stockByProduct = useMemo(() => {
    const map = new Map<string, { warehouseId: string; qty: number }[]>();
    for (const row of stockBalances) {
      const qty = Number(row.qty);
      if (!Number.isFinite(qty)) continue;
      const list = map.get(row.product_id) || [];
      list.push({ warehouseId: row.warehouse_id, qty });
      map.set(row.product_id, list);
    }
    for (const list of map.values()) list.sort((a, b) => b.qty - a.qty);
    return map;
  }, [stockBalances]);


  const [partyId, setPartyId] = useState(editing?.partyId || "");
  const [salesmanId, setSalesmanId] = useState(editing?.salesmanId || "");
  const [warehouseId, setWarehouseId] = useState(editing?.warehouseId || "");
  const [invoiceDate, setInvoiceDate] = useState(
    editing?.invoiceDate || localDateIso(),
  );
  const [recoveryDueDate, setRecoveryDueDate] = useState(
    editing?.recoveryDueDate || "",
  );
  const [paymentType, setPaymentType] = useState<PaymentType>(
    editing?.paymentType === "partial" || editing?.paymentType === "cash"
      ? "cash"
      : editing?.paymentType || "credit",
  );
  const [walkInCustomer, setWalkInCustomer] = useState(Boolean(editing?.walkIn));
  const [narration, setNarration] = useState(editing?.narration || "");
  const [extraDiscount, setExtraDiscount] = useState(editing?.extraDiscount || "");
  const [dmLessPct, setDmLessPct] = useState(editing?.dmLessPct || "");
  const [dmLessAmount, setDmLessAmount] = useState(editing?.dmLessAmount || "");
  const [freightAmount, setFreightAmount] = useState(editing?.freightAmount || "");
  const [lines, setLines] = useState<LineItemDraft[]>(editing?.lines || []);
  const [loading, setLoading] = useState(false);
  const singleSubmit = useSingleSubmit();
  const [error, setError] = useState<string | null>(null);
  const [creditWarning, setCreditWarning] = useState<string | null>(null);
  const [previousBalance, setPreviousBalance] = useState<number | null>(null);

  const party = filteredCustomers.find((p) => p.id === partyId)
    || customers.find((p) => p.id === partyId);
  const walkInActive = paymentType === "cash" && walkInCustomer;
  const customerRequired = !walkInActive;

  // Edit open / late party list: fill Sector from the shop when still empty.
  useEffect(() => {
    if (!partyId || sector) return;
    const hit =
      customers.find((p) => p.id === partyId) ||
      parties.find((p) => p.id === partyId);
    const route = (hit?.route || "").trim();
    if (route) setSector(route);
  }, [partyId, sector, customers, parties]);

  useEffect(() => {
    if (!sector || !partyId) return;
    if (!filteredCustomers.some((p) => p.id === partyId)) {
      setPartyId("");
      setPreviousBalance(null);
      setCreditWarning(null);
    }
  }, [sector, filteredCustomers, partyId]);

  useEffect(() => {
    let cancelled = false;
    async function loadPreviousBalance(id: string) {
      if (!id || walkInActive) {
        setPreviousBalance(null);
        return;
      }
      try {
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          const { offlineAccountsBalances } = await import(
            "@/lib/offline/offline-reports"
          );
          const rows = await offlineAccountsBalances(companyId);
          const row = rows.find((r) => String(r.party_id) === id);
          if (!cancelled) {
            setPreviousBalance(row ? Number(row.balance || 0) : 0);
          }
          return;
        }
        const supabase = createClient();
        const result = await Promise.race([
          supabase.rpc("get_party_balance", {
            p_company_id: companyId,
            p_party_id: id,
            p_as_of: invoiceDate || localDateIso(),
          }),
          new Promise<null>((r) => setTimeout(() => r(null), 4000)),
        ]);
        const data =
          result && typeof result === "object" && "data" in result
            ? (result as { data: unknown }).data
            : null;
        if (!cancelled) {
          setPreviousBalance(data == null ? null : Number(data));
        }
      } catch {
        if (!cancelled) setPreviousBalance(null);
      }
    }
    void loadPreviousBalance(partyId);
    return () => {
      cancelled = true;
    };
  }, [companyId, partyId, invoiceDate, walkInActive]);

  async function checkCreditLimit(nextPartyId: string, knownBalance?: number | null) {
    setCreditWarning(null);
    if (!nextPartyId) return;
    const selected = customers.find((p) => p.id === nextPartyId);
    if (!selected || Number(selected.credit_limit) <= 0) return;

    let bal = knownBalance;
    if (bal == null) {
      const supabase = createClient();
      const { data: balance } = await supabase.rpc("get_party_balance", {
        p_company_id: companyId,
        p_party_id: nextPartyId,
        p_as_of: invoiceDate || localDateIso(),
      });
      bal = Number(balance || 0);
    }
    if (bal >= Number(selected.credit_limit)) {
      setCreditWarning(
        `Credit limit reached/exceeded. Balance ${formatNumber(bal)} / Limit ${formatNumber(selected.credit_limit)}`,
      );
    } else if (bal > Number(selected.credit_limit) * 0.85) {
      setCreditWarning(
        `Near credit limit. Balance ${formatNumber(bal)} / Limit ${formatNumber(selected.credit_limit)}`,
      );
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    await singleSubmit(async () => {
    if (loading) return;
    setError(null);

    const flushed = linesEditorRef.current?.flush() || lines;
    const valid = flushed.filter((l) => l.product_id && Number(l.qty) > 0);
    const resolvedWarehouse =
      warehouseId ||
      products.find((p) => p.id === valid[0]?.product_id)?.default_warehouse_id ||
      "";
    if ((customerRequired && !partyId) || !resolvedWarehouse || valid.length === 0) {
      setError(
        customerRequired
          ? "Select customer, add a product line, and ensure company is set."
          : "Add a product line and ensure company is set.",
      );
      return;
    }

    const dumpedLine = valid.find(
      (l) => products.find((p) => p.id === l.product_id)?.is_dumped,
    );
    if (dumpedLine) {
      const p = products.find((x) => x.id === dumpedLine.product_id);
      setError(
        `${p?.name_en || dumpedLine.product_name || "Selected product"} is dumped / disabled from sale and cannot be sold right now.`,
      );
      return;
    }

    const stockAlerts: string[] = [];
    const needByProduct = new Map<string, number>();
    for (const l of valid) {
      const need = Number(l.qty || 0) + Number(l.bonus || 0);
      needByProduct.set(
        l.product_id,
        (needByProduct.get(l.product_id) || 0) + need,
      );
    }
    const restoredByProduct = new Map<string, number>();
    if (editing) {
      for (const line of editing.lines) {
        restoredByProduct.set(
          line.product_id,
          (restoredByProduct.get(line.product_id) || 0) +
            Number(line.qty || 0) +
            Number(line.bonus || 0),
        );
      }
    }
    for (const [productId, need] of needByProduct) {
      const product = products.find((p) => p.id === productId);
      const stockWh = product?.default_warehouse_id || resolvedWarehouse;
      const onHand =
        (stockByProduct
          .get(productId)
          ?.find((e) => e.warehouseId === stockWh)?.qty ?? 0) +
        (restoredByProduct.get(productId) || 0);
      if (need > onHand + 1e-9) {
        const companyName =
          warehouses.find((w) => w.id === stockWh)?.name || "selected company";
        const label = product
          ? `${product.code} — ${product.name_en}`
          : "Product";
        stockAlerts.push(
          `${label} is out of stock in ${companyName} (on hand ${onHand}, selling ${need}).`,
        );
      }
    }
    const stockReview = reviewSaleStock(
      [...needByProduct.entries()].map(([productId, need]) => {
        const product = products.find((p) => p.id === productId);
        const stockWh = product?.default_warehouse_id || resolvedWarehouse;
        const onHand =
          (stockByProduct
            .get(productId)
            ?.find((e) => e.warehouseId === stockWh)?.qty ?? 0) +
          (restoredByProduct.get(productId) || 0);
        const companyName =
          warehouses.find((w) => w.id === stockWh)?.name || "selected company";
        const label = product
          ? `${product.code} — ${product.name_en} (${companyName})`
          : "Product";
        return { label, need, onHand };
      }),
      stockPolicy,
    );
    if (stockPolicy === "block" && (stockReview.shorts.length > 0 || stockReview.mistakes.length > 0)) {
      setError(
        `${[...stockReview.mistakes, ...stockReview.shorts].join("\n")}\n\nThis company does not sell more than the stock on hand.`,
      );
      return;
    }
    if (stockAlerts.length > 0 && stockPolicy === "confirm") {
      const farAbove =
        stockReview.mistakes.length > 0
          ? `\n\nLarge quantity check:\n${stockReview.mistakes.join("\n")}`
          : "";
      const proceed = window.confirm(
        `Out of stock:\n\n${stockAlerts.join("\n")}${farAbove}\n\nSave this sale anyway? Stock will go negative, and the next receipt will clear that deficit.`,
      );
      if (!proceed) return;
    }

    setLoading(true);

    const party = parties.find((p) => p.id === partyId);
    const { subtotal, discount_total, grand_total: linesTotal } = summarizeLines(valid);
    const dmPct = cartonTradeFormat ? Math.max(0, Number(dmLessPct) || 0) : 0;
    const dmAmt = cartonTradeFormat ? Math.max(0, Number(dmLessAmount) || 0) : 0;
    const freight = cartonTradeFormat ? Math.max(0, Number(freightAmount) || 0) : 0;
    const extra = Math.max(0, Number(extraDiscount) || 0);
    if (dmAmt > linesTotal + 0.005) {
      setLoading(false);
      setError("D.M Less cannot exceed the bill amount after T.O and Trade Less.");
      return;
    }
    if (extra > linesTotal - dmAmt + 0.005) {
      setLoading(false);
      setError("Extra discount cannot exceed the bill amount after trade discount.");
      return;
    }
    const grand_total = Math.max(
      0,
      Math.round((linesTotal - dmAmt - extra + freight) * 100) / 100,
    );

    const resolvedPayment: PaymentType = paymentType === "cash" ? "cash" : "credit";
    const amountPaid = resolvedPayment === "cash" ? grand_total : 0;

    if (grand_total - amountPaid > 0.005 && party && Number(party.credit_limit) > 0) {
      // Skip cloud balance check when offline — don't block local save.
      if (typeof navigator === "undefined" || navigator.onLine) {
        try {
          const supabaseCheck = createClient();
          const balanceResult = await Promise.race([
            supabaseCheck.rpc("get_party_balance", {
              p_company_id: companyId,
              p_party_id: partyId,
              p_as_of: invoiceDate,
            }),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
          ]);
          const balance =
            balanceResult && "data" in balanceResult ? balanceResult.data : null;
          const alreadyBooked =
            editing && editing.partyId === partyId ? editing.outstanding : 0;
          const projected =
            Number(balance || 0) - alreadyBooked + grand_total - amountPaid;
          if (projected > Number(party.credit_limit)) {
            const proceed = window.confirm(
              `This sale may exceed credit limit.\nProjected balance: ${formatNumber(projected)}\nLimit: ${formatNumber(party.credit_limit)}\n\nContinue anyway?`,
            );
            if (!proceed) {
              setLoading(false);
              return;
            }
          }
        } catch {
          /* ignore credit check failures; allow save */
        }
      }
    }

    try {
      const oldNeed = new Map<string, number>();
      if (editing) {
        for (const line of editing.lines) {
          oldNeed.set(
            line.product_id,
            (oldNeed.get(line.product_id) || 0) +
              Number(line.qty || 0) +
              Number(line.bonus || 0),
          );
        }
      }
      const stockIds = new Set<string>([
        ...oldNeed.keys(),
        ...valid.map((l) => l.product_id),
      ]);
      const stockChanges = [...stockIds].map((productId) => ({
        productId,
        warehouseId:
          products.find((p) => p.id === productId)?.default_warehouse_id ||
          resolvedWarehouse,
        delta:
          (oldNeed.get(productId) || 0) - (needByProduct.get(productId) || 0),
      }));

      const res = await offlineAwareSubmit({
        mutationType: editing ? "sale_invoice_update" : "sale_invoice",
        companyId,
        organizationId,
        stockChanges,
        payload: {
          ...(editing
            ? { invoice_id: editing.id, invoice_no: editing.invoiceNo }
            : { client_request_id: clientRequestIdRef.current }),
          organization_id: organizationId,
          company_id: companyId,
          invoice_date: invoiceDate,
          recovery_due_date:
            resolvedPayment === "credit" ? recoveryDueDate || null : null,
          party_id: partyId || null,
          party_name: party?.name_en || (walkInActive ? "Walk-in Customer" : null),
          party_code: party?.party_code || (walkInActive ? "WALKIN" : null),
          parties: party
            ? {
                name_en: party.name_en,
                party_code: party.party_code,
                address: party.address,
                city: party.city,
                phone: party.phone,
                mobile: party.mobile,
                contact_person: party.contact_person,
                route: party.route,
                head: party.head,
              }
            : walkInActive
              ? { name_en: "Walk-in Customer", party_code: "WALKIN" }
              : null,
          walk_in: walkInActive,
          warehouse_id: resolvedWarehouse,
          salesman_id: salesmanId || null,
          route: party?.route || null,
          city: party?.city || null,
          payment_type: resolvedPayment,
          amount_paid: amountPaid,
          subtotal,
          discount_total,
          extra_discount: extra,
          dm_less_pct: dmPct,
          dm_less_amount: dmAmt,
          freight_amount: freight,
          grand_total,
          narration,
          items: valid.map((l) => {
            const product = products.find((p) => p.id === l.product_id);
            const toPctVal = cartonTradeFormat
              ? Math.max(0, Number(l.toPct || 0))
              : 0;
            const toAmtVal = cartonTradeFormat
              ? calcLineToAmount(l.qty, l.rate, l.toPct)
              : 0;
            return {
              product_id: l.product_id,
              product_code: l.product_code,
              product_name: l.product_name,
              qty: Number(l.qty),
              bonus_qty: cartonTradeFormat ? 0 : Number(l.bonus || 0),
              rate: Number(l.rate),
              to_pct: toPctVal,
              to_amount: toAmtVal,
              packing_snapshot: product?.packing ?? null,
              discount: calcLineDiscount(
                l.qty,
                l.rate,
                l.discount,
                cartonTradeFormat ? l.toPct : undefined,
              ),
              scheme: cartonTradeFormat
                ? toPctVal > 0
                  ? `TO ${toPctVal}%`
                  : null
                : l.scheme || null,
              amount: l.amount,
            };
          }),
        },
      });

      setLoading(false);
      closeDialog?.();
      onDone?.();
      if (editing) {
        router.refresh();
        return;
      }
      clientRequestIdRef.current = createSaleClientRequestId();
      const printThermal =
        walkInActive && readWalkInSlip(companyId) === "thermal";
      router.push(
        `/sales/invoices/${res.id}${printThermal ? "?print=1" : ""}`,
      );
      router.refresh();
    } catch (err: any) {
      setLoading(false);
      const raw = err?.message || String(err);
      if (
        !editing &&
        raw.toLowerCase().includes("this sale was just saved")
      ) {
        setError(
          `${friendlyStockError(raw, products, warehouses)}\n\nCheck the sale invoice list — the bill may already be posted. Do not enter the same sale again unless it is a different bill.`,
        );
        return;
      }
      setError(friendlyStockError(raw, products, warehouses));
    }
    });
  }

  return (
    <form
      onSubmit={onSubmit}
      className="space-y-3"
      data-enter-root
      onKeyDown={(e) => handleEnterAsNext(e)}
    >
      <div className="grid items-start gap-2 sm:grid-cols-12">
        <div className="sm:col-span-2">
          <Label>Date</Label>
          <Input type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} required />
        </div>
        <div className="sm:col-span-2">
          <Label>Sector</Label>
          <Select
            value={sector}
            onChange={(e) => setSector(e.target.value)}
            options={[
              { value: "", label: "All sectors" },
              ...sectorOptions.map((name) => ({ value: name, label: name })),
            ]}
          />
        </div>
        <div className="sm:col-span-8">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <PartyCodePicker
                companyId={companyId}
                parties={filteredCustomers}
                value={partyId}
                required={customerRequired}
                label="Customer code / shop"
                filterSubtype={["customer", "both"]}
                confineToList={Boolean(sector)}
                emptyLabel={
                  sector
                    ? filteredCustomers.length
                      ? "Select customer"
                      : "No shops in this sector"
                    : "Select customer"
                }
                onChange={(id) => {
                  setPartyId(id);
                  if (id) {
                    setWalkInCustomer(false);
                    const selected =
                      customers.find((p) => p.id === id) ||
                      parties.find((p) => p.id === id);
                    const route = (selected?.route || "").trim();
                    if (route) setSector(route);
                  } else {
                    setPreviousBalance(null);
                  }
                  void checkCreditLimit(id);
                }}
              />
            </div>
            <div className="w-[9.5rem] shrink-0">
              <Label>Prev. balance</Label>
              <div className="flex h-10 items-center rounded-md border border-[var(--border)] bg-[var(--surface-2,#f8f8f8)] px-2 text-sm tabular-nums">
                {partyId && !walkInActive ? (
                  previousBalance != null ? (
                    <span className="font-semibold text-[var(--ink)]">
                      {formatPkr(Math.abs(previousBalance))}{" "}
                      {previousBalance > 0.005
                        ? "Dr"
                        : previousBalance < -0.005
                          ? "Cr"
                          : "Nil"}
                    </span>
                  ) : (
                    <span className="text-[var(--muted)]">…</span>
                  )
                ) : (
                  <span className="text-[var(--muted)]">—</span>
                )}
              </div>
            </div>
          </div>
        </div>

        <div
          className="sm:col-span-3"
          title="Fills automatically when you pick a product."
        >
          <Label>Company</Label>
          <Select
            value={warehouseId}
            onChange={(e) => setWarehouseId(e.target.value)}
            options={[
              { value: "", label: "Auto from product" },
              ...warehouses.map((w) => ({
                value: w.id,
                label: w.name,
              })),
            ]}
          />
        </div>
        <div className="sm:col-span-2">
          <div className="flex flex-col gap-1">
            <Label>Payment</Label>
            <Select
              value={paymentType}
              onChange={(e) => {
                const next = (e.target.value as PaymentType) || "credit";
                setPaymentType(next);
                if (next !== "cash") setWalkInCustomer(false);
                if (next !== "credit") setRecoveryDueDate("");
              }}
            >
              <option value="credit">Credit</option>
              <option value="cash">Paid</option>
            </Select>
            {paymentType === "cash" ? (
              <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--ink)]">
                <input
                  type="checkbox"
                  checked={walkInCustomer}
                  onChange={(e) => {
                    const on = e.target.checked;
                    setWalkInCustomer(on);
                    if (on) {
                      setPartyId("");
                      setCreditWarning(null);
                      setPreviousBalance(null);
                    }
                  }}
                  className="h-3.5 w-3.5 rounded border-[var(--border)] accent-[var(--brand)]"
                />
                <span>Walk-in</span>
              </label>
            ) : null}
          </div>
        </div>
        <div
          className={
            salesmen.length ? "sm:col-span-5" : "sm:col-span-7"
          }
        >
          <Label>Narration</Label>
          <Input
            value={narration}
            onChange={(e) => setNarration(e.target.value)}
            placeholder="Optional notes"
          />
        </div>
        {salesmen.length ? (
          <div className="sm:col-span-2">
            <SalesmanSelect
              salesmen={salesmen}
              value={salesmanId}
              onChange={setSalesmanId}
              hideHint
            />
          </div>
        ) : null}
        {paymentType === "credit" ? (
          <div className="sm:col-span-4">
            <div className="flex items-center justify-between gap-2">
              <Label>Recovery due date</Label>
              <div className="flex items-center gap-1 text-[10px] font-medium">
                {[7, 15, 30].map((days) => (
                  <button
                    key={days}
                    type="button"
                    onClick={() => {
                      const base = new Date(`${invoiceDate || localDateIso()}T00:00:00`);
                      if (!Number.isNaN(base.getTime())) {
                        base.setDate(base.getDate() + days);
                        setRecoveryDueDate(base.toISOString().slice(0, 10));
                      }
                    }}
                    className="rounded border border-[var(--border)] bg-white px-1.5 py-0.5 text-[var(--muted)] hover:border-[var(--brand)] hover:text-[var(--brand)]"
                  >
                    +{days}d
                  </button>
                ))}
                {recoveryDueDate ? (
                  <button
                    type="button"
                    onClick={() => setRecoveryDueDate("")}
                    className="rounded px-1 py-0.5 text-rose-600 hover:bg-rose-50"
                  >
                    Clear
                  </button>
                ) : null}
              </div>
            </div>
            <Input
              type="date"
              value={recoveryDueDate}
              onChange={(e) => setRecoveryDueDate(e.target.value)}
            />
          </div>
        ) : null}
      </div>

      <LineItemsEditor
        ref={linesEditorRef}
        products={products}
        lines={lines}
        onChange={setLines}
        rateField="sale_rate"
        companyId={companyId}
        partyId={partyId}
        enableBonus={!cartonTradeFormat}
        cartonTradeFormat={cartonTradeFormat}
        excludeDumped
        warehouseId={warehouseId}
        warehouses={warehouses}
        stockByProduct={stockByProduct}
        allowOversell={stockPolicy === "confirm"}
        onAutoPickWarehouse={setWarehouseId}
        extraDiscount={extraDiscount}
        onExtraDiscountChange={setExtraDiscount}
        dmLessPct={dmLessPct}
        onDmLessPctChange={setDmLessPct}
        dmLessAmount={dmLessAmount}
        onDmLessAmountChange={setDmLessAmount}
        freightAmount={freightAmount}
        onFreightAmountChange={setFreightAmount}
      />

      {creditWarning ? (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{creditWarning}</p>
      ) : null}

      {error ? (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>
      ) : null}

      <Button type="submit" loading={loading}>
        {loading
          ? editing
            ? "Updating invoice..."
            : "Posting invoice..."
          : editing
            ? "Update sale invoice"
            : "Save & post sale invoice"}
      </Button>
    </form>
  );
}
