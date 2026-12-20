"use client";

import { useSyncStatus } from "@/components/offline/sync-provider";
import { useOfflineData } from "@/hooks/use-offline-data";
import { findProductByCodeOrBarcode } from "@/lib/barcode/match-product";
import { productBarcodeValues } from "@/lib/barcode/product-barcodes";
import { useBarcodeWedge } from "@/lib/barcode/use-barcode-wedge";
import { localDateIso } from "@/lib/dates";
import { useSingleSubmit } from "@/lib/forms/single-submit";
import { offlineStockSnapshot } from "@/lib/offline/offline-reports";
import { offlineAwareSubmit } from "@/lib/offline/offline-submit";
import { distributorPhoneLines } from "@/lib/print/distributor-phones";
import {
  holdThermalZeroMargin,
  printThermalSlip,
} from "@/lib/print/thermal-page";
import { formatReportInvNo } from "@/lib/reports/helpers";
import { createClient } from "@/lib/supabase/client";
import {
  useTradingCatalog,
  type TradingCatalog,
} from "@/lib/trading/catalog-client";
import { createSaleClientRequestId } from "@/lib/trading/sale-invoice-submit";
import {
  normalizeSaleStockPolicy,
  reviewSaleStock,
  type SaleStockPolicy,
} from "@/lib/trading/sale-stock-policy";
import type { Company, Party, Product, Warehouse } from "@/lib/types/database";
import { calcLineDiscount, type PaymentType } from "@/lib/types/trading";
import { formatNumber, formatPkr } from "@/lib/utils";
import { CheckCircle2, ExternalLink, Printer, Undo2, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BillList } from "./pos/pos-bill-list";
import { CustomerCreditModal, TodaySalesModal } from "./pos/pos-drawers";
import { ItemGrid } from "./pos/pos-item-grid";
import { PaymentPanel } from "./pos/pos-payment-panel";
import { TopBar } from "./pos/pos-top-bar";
import {
  lineAmount,
  pickProductRate,
  roundMoney,
  type CustomerCreditRow,
  type HeldBill,
  type LastReceipt,
  type PosCartLine,
  type PosMode,
  type PriceMode,
  type TodayInvoiceRow,
  type UndoRemovedLine,
} from "./pos/types";

const THERMAL_DASH = "--------------------------------";
const THERMAL_EQ = "================================";

function heldStorageKey(companyId: string) {
  return `umar.posHeld.${companyId}`;
}

function usePosCatalog(companyId: string, offline: boolean): TradingCatalog & {
  stockRows: Array<{ product_id: string; warehouse_id: string; qty: number }>;
} {
  const onlineCatalog = useTradingCatalog(companyId, {
    enabled: !offline,
    stock: true,
    salesmen: false,
  });

  const { data: offParties, loading: pLoad } = useOfflineData<Party>(
    "parties",
    companyId,
    { skip: !offline },
  );
  const { data: offProducts, loading: prLoad } = useOfflineData<Product>(
    "products",
    companyId,
    { skip: !offline },
  );
  const { data: offWarehouses, loading: wLoad } = useOfflineData<Warehouse>(
    "warehouses",
    companyId,
    { skip: !offline },
  );
  const [offStock, setOffStock] = useState<
    Array<{ product_id: string; warehouse_id: string; qty: number }>
  >([]);

  useEffect(() => {
    if (!offline || !companyId) return;
    let cancelled = false;
    void offlineStockSnapshot(companyId).then((rows) => {
      if (cancelled) return;
      setOffStock(
        rows.map((r) => ({
          product_id: String(r.product_id || ""),
          warehouse_id: String(r.warehouse_id || ""),
          qty: Number(r.qty || 0),
        })),
      );
    });
    return () => {
      cancelled = true;
    };
  }, [offline, companyId]);

  if (!offline) {
    return {
      ...onlineCatalog,
      stockRows: onlineCatalog.stockBalances,
    };
  }

  return {
    parties: offParties.filter((p) => p.is_active !== false),
    products: offProducts.filter((p) => p.is_active !== false),
    warehouses: offWarehouses.filter((w) => w.is_active !== false),
    stockBalances: offStock,
    stockRows: offStock,
    salesmen: [],
    ready: !pLoad && !prLoad && !wLoad,
    error: null,
  };
}

export function PosTerminal({
  company,
  organizationName = null,
  preparedBy = null,
  offline = false,
}: {
  company: Company;
  organizationName?: string | null;
  preparedBy?: string | null;
  offline?: boolean;
}) {
  const companyId = company.id;
  const organizationId = company.organization_id;
  const catalog = usePosCatalog(companyId, offline);
  const singleSubmit = useSingleSubmit();
  const syncStatus = useSyncStatus();
  const isOnline = !offline && (syncStatus?.online ?? true);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const cashInputRef = useRef<HTMLInputElement>(null);
  const receiptRef = useRef<HTMLDivElement>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const undoTimerRef = useRef<number | null>(null);
  const successTimerRef = useRef<number | null>(null);
  const clientRequestIdRef = useRef<string>(createSaleClientRequestId());

  const [posMode, setPosMode] = useState<PosMode>("sale");
  const [linkedInvoiceId, setLinkedInvoiceId] = useState<string | null>(null);
  const [linkedInvoiceNo, setLinkedInvoiceNo] = useState<string | null>(null);
  const [returnBillQuery, setReturnBillQuery] = useState("");
  const [lookingUpBill, setLookingUpBill] = useState(false);

  const [priceMode, setPriceMode] = useState<PriceMode>("retail");
  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [scanStatus, setScanStatus] = useState<string | null>(null);
  const [cart, setCart] = useState<PosCartLine[]>([]);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);

  const [walkIn, setWalkIn] = useState(true);
  const [partySearch, setPartySearch] = useState("");
  const [partyId, setPartyId] = useState("");
  const [previousBalance, setPreviousBalance] = useState<number | null>(null);
  const [paymentType, setPaymentType] = useState<PaymentType>("cash");
  const [warehouseId, setWarehouseId] = useState("");
  const [extraDiscount, setExtraDiscount] = useState("");
  const [cashTendered, setCashTendered] = useState("");
  const [narration, setNarration] = useState("");
  const [autoPrint, setAutoPrint] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastReceipt, setLastReceipt] = useState<LastReceipt | null>(null);
  const [showSuccessToast, setShowSuccessToast] = useState(false);
  const [pendingThermalPrint, setPendingThermalPrint] = useState(false);
  const [undoRemoved, setUndoRemoved] = useState<UndoRemovedLine | null>(null);

  const [heldBills, setHeldBills] = useState<HeldBill[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = localStorage.getItem(heldStorageKey(companyId));
      if (!raw) return [];
      const parsed = JSON.parse(raw) as HeldBill[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const [activeDrawer, setActiveDrawer] = useState<"history" | "credit" | null>(
    null,
  );
  const [todayInvoices, setTodayInvoices] = useState<TodayInvoiceRow[]>([]);
  const [creditRows, setCreditRows] = useState<CustomerCreditRow[]>([]);
  const [drawerLoading, setDrawerLoading] = useState(false);
  const [creditSearch, setCreditSearch] = useState("");

  const [stockPolicy, setStockPolicy] = useState<SaleStockPolicy>(() =>
    normalizeSaleStockPolicy(company.sale_stock_policy),
  );

  const triggerHighlight = useCallback((productId: string) => {
    setHighlightedId(productId);
    if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedId(null);
    }, 200);
  }, []);

  useEffect(() => {
    if (offline) return;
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
  }, [companyId, offline]);

  const fetchTodayInvoicesData = useCallback(async (): Promise<TodayInvoiceRow[]> => {
    const today = localDateIso();
    if (offline) {
      try {
        const { getCachedRows } = await import("@/lib/offline/local-db");
        const rows = await getCachedRows("sale_invoices", companyId);
        return rows
          .filter(
            (r) =>
              String(r.invoice_date || "").slice(0, 10) === today &&
              String(r.status || "posted").toLowerCase() !== "cancelled",
          )
          .map((r) => {
            const parties = r.parties as
              | { name_en?: string; party_code?: string }
              | null
              | undefined;
            return {
              id: String(r.id),
              invoice_no: String(r.invoice_no || r._localId || "Pending"),
              invoice_date: today,
              payment_type: String(r.payment_type || "cash"),
              grand_total: Number(r.grand_total || 0),
              amount_paid: Number(r.amount_paid || 0),
              status: String(r.status || "posted"),
              party_name: String(
                parties?.name_en || r.party_name || "Walk-in Customer",
              ),
              party_code: String(
                parties?.party_code || r.party_code || "WALKIN",
              ),
            };
          });
      } catch {
        return [];
      }
    }

    try {
      const supabase = createClient();
      const { data } = await supabase
        .from("sale_invoices")
        .select(
          "id, invoice_no, invoice_date, payment_type, grand_total, amount_paid, status, parties(name_en, party_code)",
        )
        .eq("company_id", companyId)
        .eq("invoice_date", today)
        .neq("status", "cancelled")
        .order("created_at", { ascending: false })
        .limit(100);

      return (data || []).map((r) => {
        const p = r.parties as
          | { name_en?: string; party_code?: string }
          | { name_en?: string; party_code?: string }[]
          | null;
        const partyObj = Array.isArray(p) ? p[0] : p;
        return {
          id: String(r.id),
          invoice_no: String(r.invoice_no || ""),
          invoice_date: String(r.invoice_date || today),
          payment_type: String(r.payment_type || "cash"),
          grand_total: Number(r.grand_total || 0),
          amount_paid: Number(r.amount_paid || 0),
          status: String(r.status || "posted"),
          party_name: partyObj?.name_en || "Walk-in Customer",
          party_code: partyObj?.party_code || "WALKIN",
        };
      });
    } catch {
      return [];
    }
  }, [companyId, offline]);

  useEffect(() => {
    let cancelled = false;
    void fetchTodayInvoicesData().then((rows) => {
      if (!cancelled) setTodayInvoices(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [fetchTodayInvoicesData]);

  const walkInParty = useMemo(
    () =>
      catalog.parties.find(
        (p) => String(p.party_code || "").toUpperCase() === "WALKIN",
      ) || null,
    [catalog.parties],
  );

  const customers = useMemo(
    () =>
      catalog.parties.filter(
        (p) =>
          (p.party_subtype === "customer" || p.party_subtype === "both") &&
          String(p.party_code || "").toUpperCase() !== "WALKIN",
      ),
    [catalog.parties],
  );

  const loadCreditRecords = useCallback(async () => {
    setDrawerLoading(true);
    try {
      const today = localDateIso();
      if (offline) {
        const { offlineAccountsBalances } = await import(
          "@/lib/offline/offline-reports"
        );
        const rows = await offlineAccountsBalances(companyId);
        const balMap = new Map(
          rows.map((r) => [String(r.party_id), Number(r.balance || 0)]),
        );
        const merged: CustomerCreditRow[] = customers.map((c) => ({
          party_id: c.id,
          party_code: c.party_code,
          name_en: c.name_en,
          route: c.route,
          phone: c.mobile || c.phone,
          credit_limit: Number(c.credit_limit || 0),
          balance: balMap.get(c.id) ?? Number(c.opening_balance || 0),
        }));
        merged.sort((a, b) => b.balance - a.balance);
        setCreditRows(merged);
        return;
      }

      const supabase = createClient();
      const { data: sheet } = await supabase.rpc("get_recovery_sheet", {
        p_company_id: companyId,
        p_as_of: today,
        p_city: null,
        p_route: null,
      });
      const balMap = new Map<string, number>();
      for (const row of (sheet || []) as Array<{
        party_id: string;
        balance: number;
      }>) {
        balMap.set(String(row.party_id), Number(row.balance || 0));
      }
      const merged: CustomerCreditRow[] = customers.map((c) => ({
        party_id: c.id,
        party_code: c.party_code,
        name_en: c.name_en,
        route: c.route,
        phone: c.mobile || c.phone,
        credit_limit: Number(c.credit_limit || 0),
        balance: balMap.get(c.id) ?? 0,
      }));
      merged.sort((a, b) => b.balance - a.balance);
      setCreditRows(merged);
    } catch {
      /* ignore */
    } finally {
      setDrawerLoading(false);
    }
  }, [companyId, customers, offline]);

  useEffect(() => {
    if (walkIn || !partyId) return;
    let cancelled = false;
    const today = localDateIso();
    async function fetchBal() {
      try {
        if (offline) {
          const { offlineAccountsBalances } = await import(
            "@/lib/offline/offline-reports"
          );
          const rows = await offlineAccountsBalances(companyId);
          const row = rows.find((r) => String(r.party_id) === partyId);
          if (!cancelled) setPreviousBalance(row ? Number(row.balance || 0) : 0);
          return;
        }
        const supabase = createClient();
        const { data } = await supabase.rpc("get_party_balance", {
          p_company_id: companyId,
          p_party_id: partyId,
          p_as_of: today,
        });
        if (!cancelled) setPreviousBalance(Number(data || 0));
      } catch {
        if (!cancelled) setPreviousBalance(null);
      }
    }
    void fetchBal();
    return () => {
      cancelled = true;
    };
  }, [companyId, offline, partyId, walkIn]);

  const persistHeld = useCallback(
    (next: HeldBill[]) => {
      setHeldBills(next);
      try {
        localStorage.setItem(heldStorageKey(companyId), JSON.stringify(next));
      } catch {
        /* ignore */
      }
    },
    [companyId],
  );

  useEffect(() => {
    return holdThermalZeroMargin();
  }, []);

  useEffect(() => {
    if (!pendingThermalPrint || !lastReceipt || !receiptRef.current) return;
    const timer = window.setTimeout(() => {
      setPendingThermalPrint(false);
      printThermalSlip(receiptRef.current);
      searchInputRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [pendingThermalPrint, lastReceipt]);

  const filteredCustomerOptions = useMemo(() => {
    const q = partySearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        (c.name_en || "").toLowerCase().includes(q) ||
        (c.party_code || "").toLowerCase().includes(q) ||
        (c.mobile || "").toLowerCase().includes(q) ||
        (c.phone || "").toLowerCase().includes(q),
    );
  }, [customers, partySearch]);

  const selectedCustomer = useMemo(
    () => (walkIn ? null : customers.find((c) => c.id === partyId) || null),
    [customers, partyId, walkIn],
  );

  const stockByProduct = useMemo(() => {
    const map = new Map<string, Array<{ warehouseId: string; qty: number }>>();
    for (const row of catalog.stockRows) {
      const qty = Number(row.qty);
      if (!Number.isFinite(qty)) continue;
      const list = map.get(row.product_id) || [];
      list.push({ warehouseId: row.warehouse_id, qty });
      map.set(row.product_id, list);
    }
    return map;
  }, [catalog.stockRows]);

  const resolvedWarehouse = warehouseId || catalog.warehouses[0]?.id || "";

  const getOnHand = useCallback(
    (product: Product) => {
      const wh = product.default_warehouse_id || resolvedWarehouse;
      return (
        stockByProduct.get(product.id)?.find((e) => e.warehouseId === wh)?.qty ??
        0
      );
    },
    [resolvedWarehouse, stockByProduct],
  );

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of catalog.products) {
      const cat = (p.category_group || p.product_type || "").trim();
      if (cat) set.add(cat);
    }
    return ["ALL", ...Array.from(set).sort((a, b) => a.localeCompare(b))];
  }, [catalog.products]);

  const cartQtyMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const l of cart) {
      map.set(l.product_id, (map.get(l.product_id) || 0) + l.qty);
    }
    return map;
  }, [cart]);

  const addProductToCart = useCallback(
    (product: Product) => {
      if (posMode === "sale" && product.is_dumped) {
        setError(
          product.dump_reason
            ? `${product.name_en} is dumped (${product.dump_reason}) and cannot be sold.`
            : `${product.name_en} is dumped / disabled from sale right now.`,
        );
        return;
      }
      setError(null);
      const rate = pickProductRate(product, priceMode);
      setCart((prev) => {
        const idx = prev.findIndex((item) => item.product_id === product.id);
        if (idx >= 0) {
          const next = [...prev];
          const existing = next[idx];
          const rawQty = roundMoney(existing.qty + 1);
          const nextQty =
            existing.maxReturnQty !== undefined
              ? Math.min(rawQty, existing.maxReturnQty)
              : rawQty;
          next[idx] = {
            ...existing,
            qty: nextQty,
            amount: lineAmount(nextQty, existing.rate, existing.discountPct),
          };
          return next;
        }
        return [
          {
            product_id: product.id,
            product_code: product.code,
            product_name: product.name_en,
            qty: 1,
            rate,
            discountPct: 0,
            amount: lineAmount(1, rate, 0),
          },
          ...prev,
        ];
      });
      triggerHighlight(product.id);
      setScanStatus(`Added ${product.name_en}`);
      window.requestAnimationFrame(() => searchInputRef.current?.focus());
    },
    [posMode, priceMode, triggerHighlight],
  );

  const handleBarcodeScan = useCallback(
    (rawCode: string) => {
      const trimmed = rawCode.trim();
      if (!trimmed) return;
      const match = findProductByCodeOrBarcode(catalog.products, trimmed);
      if (!match) {
        setScanStatus(`Not found: ${trimmed}`);
        return;
      }
      addProductToCart(match);
    },
    [addProductToCart, catalog.products],
  );

  useBarcodeWedge(handleBarcodeScan, catalog.ready);

  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const hits: Array<{ product: Product; matchedIngredient?: string }> = [];
    for (const p of catalog.products) {
      if (p.is_active === false) continue;
      if (posMode === "sale" && p.is_dumped) continue;
      if (selectedCategory !== "ALL") {
        const cat = (p.category_group || p.product_type || "").trim();
        if (cat !== selectedCategory) continue;
      }
      
      let matchedIngredient: string | undefined;
      
      if (q) {
        const code = (p.code || "").toLowerCase();
        const name = (p.name_en || "").toLowerCase();
        const barcodeHit = productBarcodeValues(p).some((b) =>
          b.toLowerCase().includes(q),
        );
        
        // Check ingredients and track which one matched
        const matchedIng = (p.ingredients || []).find((ing) =>
          ing.toLowerCase().includes(q)
        );
        const cropHit = (p.crop_types || []).some((v) => v.toLowerCase().includes(q));
        const pestHit = (p.target_pests || []).some((v) => v.toLowerCase().includes(q));
        const formulationHit = (p.formulation || "").toLowerCase().includes(q);
        
        const agroHit = matchedIng || cropHit || pestHit || formulationHit;
        
        if (!code.includes(q) && !name.includes(q) && !barcodeHit && !agroHit) continue;
        
        // Store matched ingredient to display
        if (matchedIng) {
          matchedIngredient = matchedIng;
        }
      }
      
      hits.push({ product: p, matchedIngredient });
    }
    return hits;
  }, [catalog.products, posMode, searchQuery, selectedCategory]);

  const findExactProduct = useCallback(
    (q: string) => findProductByCodeOrBarcode(catalog.products, q),
    [catalog.products],
  );

  function updateLine(
    productId: string,
    patch: Partial<Pick<PosCartLine, "qty" | "rate" | "discountPct">>,
  ) {
    setCart((prev) =>
      prev
        .map((line) => {
          if (line.product_id !== productId) return line;
          let qty = patch.qty !== undefined ? Math.max(0, patch.qty) : line.qty;
          if (line.maxReturnQty !== undefined) {
            qty = Math.min(qty, line.maxReturnQty);
          }
          const rate =
            patch.rate !== undefined ? Math.max(0, patch.rate) : line.rate;
          const discountPct =
            patch.discountPct !== undefined
              ? Math.min(100, Math.max(0, patch.discountPct))
              : line.discountPct;
          return {
            ...line,
            qty,
            rate,
            discountPct,
            amount: lineAmount(qty, rate, discountPct),
          };
        })
        .filter((line) => line.qty > 0),
    );
    triggerHighlight(productId);
  }

  function removeLine(productId: string) {
    const idx = cart.findIndex((l) => l.product_id === productId);
    if (idx < 0) return;
    const removed = cart[idx];
    setCart((prev) => prev.filter((l) => l.product_id !== productId));
    setUndoRemoved({ line: removed, index: idx });
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    undoTimerRef.current = window.setTimeout(() => {
      setUndoRemoved(null);
    }, 4500);
  }

  function undoLastRemove() {
    if (!undoRemoved) return;
    const { line, index } = undoRemoved;
    setCart((prev) => {
      if (prev.some((l) => l.product_id === line.product_id)) return prev;
      const next = [...prev];
      next.splice(Math.min(index, next.length), 0, line);
      return next;
    });
    triggerHighlight(line.product_id);
    setUndoRemoved(null);
  }

  const loadInvoiceForReturn = useCallback(
    async (idOrQuery: string, byId = false) => {
      const needle = idOrQuery.trim();
      if (!needle) return;
      setLookingUpBill(true);
      setError(null);
      try {
        let invoiceRow: Record<string, unknown> | null = null;
        let priorReturns: Array<Record<string, unknown>> = [];

        if (offline) {
          const { getCachedRows } = await import("@/lib/offline/local-db");
          const [sales, returns] = await Promise.all([
            getCachedRows("sale_invoices", companyId),
            getCachedRows("sale_returns", companyId),
          ]);
          const qLower = needle.toLowerCase();
          invoiceRow =
            sales.find((s) =>
              byId
                ? String(s.id) === needle
                : String(s.invoice_no || "").toLowerCase() === qLower ||
                  String(s.invoice_no || "").toLowerCase().endsWith(qLower),
            ) || null;
          if (invoiceRow) {
            priorReturns = returns.filter(
              (r) =>
                String(r.sale_invoice_id || "") === String(invoiceRow!.id) &&
                String(r.status || "posted").toLowerCase() !== "cancelled",
            );
          }
        } else {
          const supabase = createClient();
          let query = supabase
            .from("sale_invoices")
            .select(
              "id, invoice_no, party_id, warehouse_id, extra_discount, parties(party_code, name_en), sale_invoice_items(product_id, product_code, product_name, qty, bonus_qty, rate, discount)",
            )
            .eq("company_id", companyId)
            .eq("status", "posted");
          query = byId
            ? query.eq("id", needle)
            : query.ilike("invoice_no", `%${needle}`);
          const { data: rows } = await query
            .order("created_at", { ascending: false })
            .limit(1);
          invoiceRow = (rows?.[0] as Record<string, unknown> | undefined) || null;

          if (invoiceRow) {
            const { data: prior } = await supabase
              .from("sale_returns")
              .select(
                "id, sale_return_items(product_id, qty, bonus_qty)",
              )
              .eq("company_id", companyId)
              .eq("status", "posted")
              .eq("sale_invoice_id", String(invoiceRow.id));
            priorReturns = (prior || []) as Array<Record<string, unknown>>;
          }
        }

        if (!invoiceRow) {
          setError(`No posted sale invoice found matching "${needle}".`);
          return;
        }

        const returnedQtyMap = new Map<string, number>();
        for (const ret of priorReturns) {
          const items = (
            Array.isArray(ret.sale_return_items)
              ? ret.sale_return_items
              : ret.items || []
          ) as Array<Record<string, unknown>>;
          for (const item of items) {
            const pid = String(item.product_id || "");
            if (!pid) continue;
            returnedQtyMap.set(
              pid,
              (returnedQtyMap.get(pid) || 0) + Number(item.qty || 0),
            );
          }
        }

        const rawItems = (
          Array.isArray(invoiceRow.sale_invoice_items)
            ? invoiceRow.sale_invoice_items
            : invoiceRow.items || []
        ) as Array<Record<string, unknown>>;

        const grouped = new Map<
          string,
          {
            product_id: string;
            product_code: string;
            product_name: string;
            qty: number;
            rate: number;
            discount: number;
          }
        >();
        for (const item of rawItems) {
          const pid = String(item.product_id || "");
          if (!pid) continue;
          const cur = grouped.get(pid) || {
            product_id: pid,
            product_code: String(item.product_code || ""),
            product_name: String(item.product_name || ""),
            qty: 0,
            rate: Number(item.rate || 0),
            discount: 0,
          };
          cur.qty += Number(item.qty || 0);
          cur.discount += Number(item.discount || 0);
          grouped.set(pid, cur);
        }

        const returnLines: PosCartLine[] = [];
        for (const item of grouped.values()) {
          const alreadyRet = returnedQtyMap.get(item.product_id) || 0;
          const remaining = roundMoney(Math.max(0, item.qty - alreadyRet));
          if (remaining <= 0.0005) continue;
          const gross = item.qty * item.rate;
          const discPct =
            gross > 0 && item.discount > 0
              ? Math.round((item.discount / gross) * 10000) / 100
              : 0;
          returnLines.push({
            product_id: item.product_id,
            product_code: item.product_code,
            product_name: item.product_name,
            qty: remaining,
            rate: item.rate,
            discountPct: discPct,
            amount: lineAmount(remaining, item.rate, discPct),
            maxReturnQty: remaining,
          });
        }

        if (!returnLines.length) {
          setError(
            `All items on bill ${String(invoiceRow.invoice_no || "")} have already been returned.`,
          );
          return;
        }

        const invParty = invoiceRow.parties as
          | { party_code?: string }
          | { party_code?: string }[]
          | null
          | undefined;
        const invPartyObj = Array.isArray(invParty) ? invParty[0] : invParty;
        const isInvWalkIn =
          String(invPartyObj?.party_code || "").toUpperCase() === "WALKIN";

        setPosMode("return");
        setLinkedInvoiceId(String(invoiceRow.id));
        setLinkedInvoiceNo(String(invoiceRow.invoice_no || ""));
        setReturnBillQuery("");
        setWalkIn(isInvWalkIn);
        setPartyId(isInvWalkIn ? "" : String(invoiceRow.party_id || ""));
        if (isInvWalkIn) setPreviousBalance(null);
        setCart(returnLines);
        setExtraDiscount("");
        setActiveDrawer(null);
        setScanStatus(
          `Loaded bill ${String(invoiceRow.invoice_no || "")} for return`,
        );
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to load invoice for return",
        );
      } finally {
        setLookingUpBill(false);
      }
    },
    [companyId, offline],
  );

  function clearBill() {
    setCart([]);
    setLinkedInvoiceId(null);
    setLinkedInvoiceNo(null);
    setReturnBillQuery("");
    setExtraDiscount("");
    setCashTendered("");
    setNarration("");
    setError(null);
    setScanStatus(null);
    setWalkIn(true);
    setPartyId("");
    setPartySearch("");
    setPreviousBalance(null);
    setPaymentType("cash");
    searchInputRef.current?.focus();
  }

  function holdCurrentBill() {
    if (!cart.length) return;
    const label = walkIn
      ? `Walk-in (${cart.length} items)`
      : `${selectedCustomer?.name_en || "Customer"} (${cart.length} items)`;
    const next: HeldBill = {
      id: crypto.randomUUID(),
      savedAt: new Date().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      }),
      label,
      partyId,
      walkIn,
      paymentType: walkIn ? "cash" : paymentType,
      extraDiscount,
      narration,
      lines: cart,
    };
    persistHeld([next, ...heldBills].slice(0, 10));
    clearBill();
  }

  function resumeHeldBill(bill: HeldBill) {
    setCart(bill.lines);
    setWalkIn(bill.walkIn);
    setPartyId(bill.partyId);
    setPaymentType(bill.walkIn ? "cash" : bill.paymentType);
    setExtraDiscount(bill.extraDiscount);
    setNarration(bill.narration);
    persistHeld(heldBills.filter((b) => b.id !== bill.id));
    searchInputRef.current?.focus();
  }

  const totals = useMemo(() => {
    let subtotal = 0;
    let tradeDiscount = 0;
    let totalQty = 0;
    for (const l of cart) {
      const gross = roundMoney(l.qty * l.rate);
      const disc = calcLineDiscount(
        String(l.qty),
        String(l.rate),
        String(l.discountPct),
      );
      subtotal += gross;
      tradeDiscount += disc;
      totalQty += l.qty;
    }
    const afterTrade = Math.max(0, subtotal - tradeDiscount);
    const extra = Math.max(0, Number(extraDiscount) || 0);
    const billAmount = roundMoney(Math.max(0, afterTrade - extra));
    return {
      subtotal: roundMoney(subtotal),
      tradeDiscount: roundMoney(tradeDiscount),
      afterTrade: roundMoney(afterTrade),
      extraDiscount: roundMoney(extra),
      billAmount,
      totalQty: roundMoney(totalQty),
    };
  }, [cart, extraDiscount]);

  const effectivePaymentType: PaymentType = walkIn ? "cash" : paymentType;

  const amountPaidNow =
    effectivePaymentType === "credit"
      ? 0
      : effectivePaymentType === "partial"
        ? roundMoney(
            Math.min(
              totals.billAmount,
              Math.max(0, Number(cashTendered) || 0),
            ),
          )
        : totals.billAmount;

  const cashGiven =
    effectivePaymentType === "cash"
      ? cashTendered.trim() === ""
        ? totals.billAmount
        : Math.max(0, Number(cashTendered) || 0)
      : amountPaidNow;

  const cashShortBy =
    effectivePaymentType === "cash" && cashTendered.trim() !== ""
      ? roundMoney(Math.max(0, totals.billAmount - cashGiven))
      : 0;

  const changeDue =
    effectivePaymentType === "cash"
      ? roundMoney(Math.max(0, cashGiven - totals.billAmount))
      : 0;

  const creditAdded =
    posMode === "return"
      ? 0
      : roundMoney(Math.max(0, totals.billAmount - amountPaidNow));
  const projectedBalance =
    !walkIn && previousBalance !== null
      ? roundMoney(
          posMode === "return"
            ? previousBalance - totals.billAmount
            : previousBalance + creditAdded,
        )
      : null;
  const creditLimitExceeded =
    posMode === "sale" &&
    !walkIn &&
    selectedCustomer &&
    Number(selectedCustomer.credit_limit) > 0 &&
    projectedBalance !== null &&
    projectedBalance > Number(selectedCustomer.credit_limit);

  const todayStats = useMemo(() => {
    let totalSales = 0;
    let cashCollected = 0;
    let creditSales = 0;
    for (const inv of todayInvoices) {
      totalSales += inv.grand_total;
      cashCollected += inv.amount_paid;
      creditSales += Math.max(0, inv.grand_total - inv.amount_paid);
    }
    return {
      count: todayInvoices.length,
      totalSales: roundMoney(totalSales),
      cashCollected: roundMoney(cashCollected),
      creditSales: roundMoney(creditSales),
    };
  }, [todayInvoices]);

  const submitSale = useCallback(
    async (withPrint: boolean) => {
      await singleSubmit(async () => {
        setError(null);
        if (!cart.length) {
          setError("Scan or add at least one product to bill.");
          return;
        }
        if (!resolvedWarehouse) {
          setError("No active warehouse/company found.");
          return;
        }
        if (!walkIn && !partyId) {
          setError("Select a customer or switch back to Walk-in.");
          return;
        }
        if (totals.extraDiscount > totals.afterTrade + 0.005) {
          setError("Extra discount cannot exceed the bill amount.");
          return;
        }

        // ── POS SALE RETURN FLOW ──
        if (posMode === "return") {
          let resolvedReturnParty = walkIn ? walkInParty : selectedCustomer;
          if (walkIn && !resolvedReturnParty && !offline) {
            const supabase = createClient();
            const { data: foundWalkin } = await supabase
              .from("parties")
              .select("*")
              .eq("company_id", companyId)
              .ilike("party_code", "WALKIN")
              .maybeSingle();
            if (foundWalkin) resolvedReturnParty = foundWalkin as Party;
          }
          if (!resolvedReturnParty) {
            setError(
              walkIn
                ? "No Walk-in customer ledger exists yet. Select an Account customer or load an existing bill to return."
                : "Select a customer for this return.",
            );
            return;
          }

          if (linkedInvoiceId) {
            for (const l of cart) {
              if (
                l.maxReturnQty !== undefined &&
                l.qty > l.maxReturnQty + 0.0005
              ) {
                setError(
                  `Return qty for ${l.product_name} exceeds remaining qty on bill (${l.maxReturnQty}).`,
                );
                return;
              }
            }
          }

          setSubmitting(true);
          try {
            const today = localDateIso();
            const stockChanges = cart.map((l) => {
              const p = catalog.products.find((row) => row.id === l.product_id);
              return {
                productId: l.product_id,
                warehouseId: p?.default_warehouse_id || resolvedWarehouse,
                delta: l.qty,
              };
            });

            const res = await offlineAwareSubmit({
              mutationType: "sale_return",
              companyId,
              organizationId,
              stockChanges,
              payload: {
                organization_id: organizationId,
                company_id: companyId,
                return_date: today,
                party_id: resolvedReturnParty.id,
                party_name: resolvedReturnParty.name_en,
                party_code: resolvedReturnParty.party_code,
                parties: {
                  name_en: resolvedReturnParty.name_en,
                  party_code: resolvedReturnParty.party_code,
                  phone: resolvedReturnParty.phone,
                  mobile: resolvedReturnParty.mobile,
                  contact_person: resolvedReturnParty.contact_person,
                },
                warehouse_id: resolvedWarehouse,
                sale_invoice_id: linkedInvoiceId || null,
                subtotal: totals.subtotal,
                discount_total: totals.tradeDiscount,
                extra_discount: totals.extraDiscount,
                grand_total: totals.billAmount,
                narration: narration.trim(),
                items: cart.map((l) => ({
                  product_id: l.product_id,
                  product_code: l.product_code,
                  product_name: l.product_name,
                  qty: l.qty,
                  bonus_qty: 0,
                  rate: l.rate,
                  discount: calcLineDiscount(
                    String(l.qty),
                    String(l.rate),
                    String(l.discountPct),
                  ),
                  amount: l.amount,
                })),
              },
            });

            let docNo = res.id.slice(0, 8);
            if (!offline && res.source === "server") {
              const supabase = createClient();
              const { data: savedRet } = await supabase
                .from("sale_returns")
                .select("return_no")
                .eq("id", res.id)
                .maybeSingle();
              if (savedRet?.return_no) docNo = String(savedRet.return_no);
            }

            const receipt: LastReceipt = {
              kind: "return",
              id: res.id,
              docNo,
              refInvoiceNo: linkedInvoiceNo,
              date: today,
              printedAt: new Date().toISOString(),
              partyName: resolvedReturnParty.name_en || "Walk-in Customer",
              lines: [...cart],
              subtotal: totals.subtotal,
              tradeDiscount: totals.tradeDiscount,
              extraDiscount: totals.extraDiscount,
              billAmount: totals.billAmount,
              cashReceived: walkIn ? totals.billAmount : 0,
              changeDue: 0,
              creditAdded: walkIn ? 0 : totals.billAmount,
              paymentType: "cash",
              narration: narration.trim() || null,
            };

            setLastReceipt(receipt);
            setShowSuccessToast(true);
            if (successTimerRef.current)
              window.clearTimeout(successTimerRef.current);
            successTimerRef.current = window.setTimeout(() => {
              setShowSuccessToast(false);
            }, 8000);

            clearBill();
            setPosMode("sale");
            void fetchTodayInvoicesData().then(setTodayInvoices);
            if (withPrint) {
              setPendingThermalPrint(true);
            }
          } catch (err) {
            setError(
              err instanceof Error ? err.message : "Failed to save return",
            );
          } finally {
            setSubmitting(false);
          }
          return;
        }

        // ── POS SALE FLOW ──
        if (cashShortBy > 0.005) {
          setError(
            "Cash received is less than the bill amount. Switch to Partial if customer is paying part now.",
          );
          return;
        }
        if (effectivePaymentType === "partial") {
          if (amountPaidNow <= 0.005) {
            setError(
              "Enter the partial amount received, or switch to Credit (Due).",
            );
            return;
          }
          if (amountPaidNow >= totals.billAmount - 0.005) {
            setError(
              "Full amount entered — switch payment mode to Paid (Cash).",
            );
            return;
          }
        }

        const needByProduct = new Map<string, number>();
        for (const l of cart) {
          needByProduct.set(
            l.product_id,
            (needByProduct.get(l.product_id) || 0) + l.qty,
          );
        }
        const stockReview = reviewSaleStock(
          [...needByProduct.entries()].map(([productId, need]) => {
            const p = catalog.products.find((row) => row.id === productId);
            const onHand = p ? getOnHand(p) : 0;
            return {
              label: p ? `${p.code} — ${p.name_en}` : "Product",
              need,
              onHand,
            };
          }),
          stockPolicy,
        );
        if (
          stockPolicy === "block" &&
          (stockReview.shorts.length > 0 || stockReview.mistakes.length > 0)
        ) {
          setError(
            `${[...stockReview.mistakes, ...stockReview.shorts].join("\n")}\n\nThis company does not sell more than the stock on hand.`,
          );
          return;
        }
        if (
          stockPolicy === "confirm" &&
          (stockReview.shorts.length > 0 || stockReview.mistakes.length > 0)
        ) {
          const proceed = window.confirm(
            `Out of stock:\n\n${[...stockReview.mistakes, ...stockReview.shorts].join("\n")}\n\nSave this bill anyway?`,
          );
          if (!proceed) return;
        }

        if (creditLimitExceeded && selectedCustomer && projectedBalance !== null) {
          const proceed = window.confirm(
            `Credit limit warning for ${selectedCustomer.name_en}:\nProjected balance: ${formatNumber(projectedBalance, 2)}\nCredit limit: ${formatNumber(Number(selectedCustomer.credit_limit), 2)}\n\nContinue anyway?`,
          );
          if (!proceed) return;
        }

        setSubmitting(true);
        try {
          const today = localDateIso();
          const stockChanges = [...needByProduct.entries()].map(
            ([productId, need]) => {
              const p = catalog.products.find((row) => row.id === productId);
              return {
                productId,
                warehouseId: p?.default_warehouse_id || resolvedWarehouse,
                delta: -need,
              };
            },
          );

          const res = await offlineAwareSubmit({
            mutationType: "sale_invoice",
            companyId,
            organizationId,
            stockChanges,
            payload: {
              client_request_id: clientRequestIdRef.current,
              organization_id: organizationId,
              company_id: companyId,
              invoice_date: today,
              party_id: walkIn ? null : partyId,
              party_name: selectedCustomer?.name_en || "Walk-in Customer",
              party_code: selectedCustomer?.party_code || "WALKIN",
              parties: selectedCustomer
                ? {
                    name_en: selectedCustomer.name_en,
                    party_code: selectedCustomer.party_code,
                    address: selectedCustomer.address,
                    city: selectedCustomer.city,
                    phone: selectedCustomer.phone,
                    mobile: selectedCustomer.mobile,
                    contact_person: selectedCustomer.contact_person,
                    route: selectedCustomer.route,
                    head: selectedCustomer.head,
                  }
                : { name_en: "Walk-in Customer", party_code: "WALKIN" },
              walk_in: walkIn,
              warehouse_id: resolvedWarehouse,
              salesman_id: null,
              route: selectedCustomer?.route || null,
              city: selectedCustomer?.city || null,
              payment_type: effectivePaymentType,
              amount_paid: amountPaidNow,
              subtotal: totals.subtotal,
              discount_total: totals.tradeDiscount,
              extra_discount: totals.extraDiscount,
              grand_total: totals.billAmount,
              narration: narration.trim(),
              items: cart.map((l) => ({
                product_id: l.product_id,
                product_code: l.product_code,
                product_name: l.product_name,
                qty: l.qty,
                bonus_qty: 0,
                rate: l.rate,
                discount: calcLineDiscount(
                  String(l.qty),
                  String(l.rate),
                  String(l.discountPct),
                ),
                scheme: null,
                amount: l.amount,
              })),
            },
          });

          let docNo = res.id.slice(0, 8);
          if (!offline && res.source === "server") {
            const supabase = createClient();
            const { data: savedRow } = await supabase
              .from("sale_invoices")
              .select("invoice_no")
              .eq("id", res.id)
              .maybeSingle();
            if (savedRow?.invoice_no) docNo = String(savedRow.invoice_no);
          }

          const receipt: LastReceipt = {
            kind: "sale",
            id: res.id,
            docNo,
            date: today,
            printedAt: new Date().toISOString(),
            partyName: selectedCustomer?.name_en || "Walk-in Customer",
            lines: [...cart],
            subtotal: totals.subtotal,
            tradeDiscount: totals.tradeDiscount,
            extraDiscount: totals.extraDiscount,
            billAmount: totals.billAmount,
            cashReceived: cashGiven,
            changeDue,
            creditAdded,
            paymentType: effectivePaymentType,
            narration: narration.trim() || null,
          };

          setLastReceipt(receipt);
          setShowSuccessToast(true);
          if (successTimerRef.current) window.clearTimeout(successTimerRef.current);
          successTimerRef.current = window.setTimeout(() => {
            setShowSuccessToast(false);
          }, 8000);

          clientRequestIdRef.current = createSaleClientRequestId();
          clearBill();
          void fetchTodayInvoicesData().then(setTodayInvoices);
          if (withPrint) {
            setPendingThermalPrint(true);
          }
        } catch (err) {
          setError(err instanceof Error ? err.message : "Failed to save bill");
        } finally {
          setSubmitting(false);
        }
      });
    },
    [
      amountPaidNow,
      cart,
      cashGiven,
      cashShortBy,
      catalog.products,
      changeDue,
      companyId,
      creditAdded,
      creditLimitExceeded,
      effectivePaymentType,
      fetchTodayInvoicesData,
      getOnHand,
      linkedInvoiceId,
      linkedInvoiceNo,
      narration,
      offline,
      organizationId,
      partyId,
      posMode,
      projectedBalance,
      resolvedWarehouse,
      selectedCustomer,
      singleSubmit,
      stockPolicy,
      totals,
      walkIn,
      walkInParty,
    ],
  );

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "F9" || ((e.ctrlKey || e.metaKey) && e.key === "Enter")) {
        e.preventDefault();
        void submitSale(autoPrint);
      } else if (e.key === "F2") {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === "F4") {
        e.preventDefault();
        cashInputRef.current?.focus();
      } else if (e.key === "Escape" && activeDrawer) {
        setActiveDrawer(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeDrawer, autoPrint, submitSale]);

  const headerPhones = distributorPhoneLines(company.phone, organizationName);
  const preparedByLabel = String(preparedBy || "").trim();

  const filteredCreditRows = useMemo(() => {
    const q = creditSearch.trim().toLowerCase();
    if (!q) return creditRows;
    return creditRows.filter(
      (r) =>
        r.name_en.toLowerCase().includes(q) ||
        (r.party_code || "").toLowerCase().includes(q) ||
        (r.route || "").toLowerCase().includes(q) ||
        (r.phone || "").toLowerCase().includes(q),
    );
  }, [creditRows, creditSearch]);

  if (!catalog.ready) {
    return (
      <div className="flex h-full min-h-0 items-center justify-center rounded-xl border border-slate-200 bg-white p-8 text-sm text-slate-500">
        Loading POS catalog…
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto font-sans lg:overflow-hidden">
      <TopBar
        posMode={posMode}
        onPosModeChange={(mode) => {
          if (mode === posMode) return;
          setPosMode(mode);
          setLinkedInvoiceId(null);
          setLinkedInvoiceNo(null);
          setReturnBillQuery("");
          setError(null);
          searchInputRef.current?.focus();
        }}
        todayStats={todayStats}
        priceMode={priceMode}
        onPriceModeChange={setPriceMode}
        warehouses={catalog.warehouses}
        resolvedWarehouse={resolvedWarehouse}
        onWarehouseChange={setWarehouseId}
        onOpenHistory={() => {
          setActiveDrawer("history");
          void fetchTodayInvoicesData().then(setTodayInvoices);
        }}
        onOpenCredit={() => {
          setActiveDrawer("credit");
          void loadCreditRecords();
        }}
        canHoldOrClear={cart.length > 0}
        onHoldBill={holdCurrentBill}
        onClearBill={clearBill}
        heldBills={heldBills}
        onResumeHeldBill={resumeHeldBill}
        online={isOnline}
      />

      {/* 3-Column Viewport-Locked POS Workspace (~34% | ~36% | ~30%) */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[34fr_36fr_30fr] lg:overflow-hidden">
        <ItemGrid
          searchInputRef={searchInputRef}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          onExactMatchOrSubmit={findExactProduct}
          scanStatus={scanStatus}
          categories={categories}
          selectedCategory={selectedCategory}
          onSelectCategory={setSelectedCategory}
          products={searchMatches}
          priceMode={priceMode}
          getOnHand={getOnHand}
          cartQtyMap={cartQtyMap}
          onSelectProduct={(p) => {
            addProductToCart(p);
            setSearchQuery("");
          }}
        />

        <BillList
          posMode={posMode}
          cart={cart}
          totalQty={totals.totalQty}
          highlightedId={highlightedId}
          onUpdateLine={updateLine}
          onRemoveLine={removeLine}
        />

        <PaymentPanel
          posMode={posMode}
          linkedInvoiceNo={linkedInvoiceNo}
          returnBillQuery={returnBillQuery}
          onReturnBillQueryChange={setReturnBillQuery}
          onLookupReturnBill={() => void loadInvoiceForReturn(returnBillQuery, false)}
          lookingUpBill={lookingUpBill}
          onClearLinkedInvoice={() => {
            setLinkedInvoiceId(null);
            setLinkedInvoiceNo(null);
            setCart((prev) =>
              prev.map((line) => ({
                ...line,
                maxReturnQty: undefined,
              })),
            );
          }}
          walkIn={walkIn}
          onSelectWalkIn={(isWalkIn) => {
            setWalkIn(isWalkIn);
            if (isWalkIn) {
              setPartyId("");
              setPreviousBalance(null);
              setPaymentType("cash");
            }
          }}
          partySearch={partySearch}
          onPartySearchChange={setPartySearch}
          partyId={partyId}
          onPartyChange={(nextId) => {
            setPartyId(nextId);
            if (!nextId) setPreviousBalance(null);
          }}
          filteredCustomerOptions={filteredCustomerOptions}
          selectedCustomer={selectedCustomer}
          previousBalance={previousBalance}
          projectedBalance={projectedBalance}
          creditLimitExceeded={Boolean(creditLimitExceeded)}
          paymentType={paymentType}
          onPaymentTypeChange={(mode) => {
            setPaymentType(mode);
            if (mode === "credit") setCashTendered("");
          }}
          effectivePaymentType={effectivePaymentType}
          totals={totals}
          extraDiscount={extraDiscount}
          onExtraDiscountChange={setExtraDiscount}
          cashInputRef={cashInputRef}
          cashTendered={cashTendered}
          onCashTenderedChange={setCashTendered}
          changeDue={changeDue}
          creditAdded={creditAdded}
          cashShortBy={cashShortBy}
          narration={narration}
          onNarrationChange={setNarration}
          autoPrint={autoPrint}
          onAutoPrintChange={setAutoPrint}
          error={error}
          cartEmpty={cart.length === 0}
          submitting={submitting}
          onSubmitSale={(withPrint) => void submitSale(withPrint)}
        />
      </div>

      {/* Undo Line Delete Toast */}
      {undoRemoved ? (
        <div
          role="status"
          className="fixed bottom-4 left-4 z-50 flex items-center gap-3 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-xs text-white shadow-lg"
        >
          <span>Removed {undoRemoved.line.product_name}</span>
          <button
            type="button"
            aria-label="Undo remove item"
            onClick={undoLastRemove}
            className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-2.5 py-1 font-semibold text-white hover:bg-white/25"
          >
            <Undo2 className="h-3.5 w-3.5" />
            Undo
          </button>
          <button
            type="button"
            aria-label="Dismiss undo notification"
            onClick={() => setUndoRemoved(null)}
            className="text-slate-400 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      {/* Success Toast with Bill Number + Reprint */}
      {showSuccessToast && lastReceipt ? (
        <div
          role="status"
          className="fixed bottom-4 right-4 z-50 flex flex-wrap items-center gap-3 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-950 shadow-lg"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>
            {lastReceipt.kind === "return" ? "Return" : "Bill"}{" "}
            <strong className="">
              {formatReportInvNo(lastReceipt.docNo) || lastReceipt.docNo}
            </strong>{" "}
            saved ·{" "}
            <strong className="">
              {formatPkr(lastReceipt.billAmount)}
            </strong>
            {lastReceipt.kind === "sale" && lastReceipt.changeDue > 0 ? (
              <>
                {" "}
                · Change:{" "}
                <strong className="">
                  {formatPkr(lastReceipt.changeDue)}
                </strong>
              </>
            ) : null}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label="Reprint 80mm thermal slip"
              onClick={() => printThermalSlip(receiptRef.current)}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 font-semibold text-emerald-900 hover:bg-emerald-100"
            >
              <Printer className="h-3.5 w-3.5" />
              Reprint
            </button>
            <Link
              href={
                lastReceipt.kind === "return"
                  ? `/sales/returns/${lastReceipt.id}`
                  : `/sales/invoices/${lastReceipt.id}`
              }
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 font-semibold text-emerald-900 hover:bg-emerald-100"
            >
              A5 Slip
              <ExternalLink className="h-3 w-3" />
            </Link>
            <button
              type="button"
              aria-label="Dismiss saved bill notification"
              onClick={() => setShowSuccessToast(false)}
              className="p-0.5 text-emerald-700 hover:text-emerald-950"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : null}

      {activeDrawer === "history" ? (
        <TodaySalesModal
          todayStats={todayStats}
          todayInvoices={todayInvoices}
          onReturnInvoice={(invoiceId) => void loadInvoiceForReturn(invoiceId, true)}
          onClose={() => setActiveDrawer(null)}
        />
      ) : null}

      {activeDrawer === "credit" ? (
        <CustomerCreditModal
          creditSearch={creditSearch}
          onCreditSearchChange={setCreditSearch}
          drawerLoading={drawerLoading}
          filteredCreditRows={filteredCreditRows}
          onSelectCustomer={(c) => {
            setWalkIn(false);
            setPartyId(c.party_id);
            setPreviousBalance(c.balance);
            setActiveDrawer(null);
          }}
          onClose={() => setActiveDrawer(null)}
        />
      ) : null}

      {/* Off-screen 80mm thermal receipt */}
      {lastReceipt ? (
        <div
          ref={receiptRef}
          className="print-sheet thermal-80 fixed -left-[9999px] top-0 w-[72mm] pointer-events-none opacity-0"
          data-paper="thermal"
          aria-hidden="true"
        >
          <div className="th-shop">{company.name || "Sale"}</div>
          {headerPhones.length > 0 ? (
            <div className="th-sub">{headerPhones.join("  ")}</div>
          ) : null}
          <div className="th-eq">{THERMAL_EQ}</div>
          <div className="th-center th-strong">
            {lastReceipt.kind === "return"
              ? "SALE RETURN"
              : lastReceipt.paymentType === "cash"
                ? "CASH SALE"
                : lastReceipt.paymentType === "partial"
                  ? "PARTIAL PAYMENT"
                  : "CREDIT SALE"}
          </div>
          <div className="th-center">{lastReceipt.partyName}</div>
          {lastReceipt.kind === "return" && lastReceipt.refInvoiceNo ? (
            <div className="th-center">
              Ref Bill {formatReportInvNo(lastReceipt.refInvoiceNo) || lastReceipt.refInvoiceNo}
            </div>
          ) : null}
          <div className="th-meta">
            <span>
              {lastReceipt.kind === "return" ? "Return" : "Bill"}{" "}
              {formatReportInvNo(lastReceipt.docNo) || lastReceipt.docNo}
            </span>
            <span>{lastReceipt.date}</span>
          </div>
          <div className="th-dash">{THERMAL_DASH}</div>
          <table className="th-table">
            <thead>
              <tr>
                <th>Item</th>
                <th className="num">Qty</th>
                <th className="num">Rate</th>
                <th className="num">Amt</th>
              </tr>
            </thead>
            <tbody>
              {lastReceipt.lines.map((l) => (
                <tr key={l.product_id}>
                  <td>{l.product_name}</td>
                  <td className="num">{formatNumber(l.qty, 2)}</td>
                  <td className="num">{formatNumber(l.rate, 2)}</td>
                  <td className="num">{formatNumber(l.amount, 2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="th-dash">{THERMAL_DASH}</div>
          <div className="th-row">
            <span>Total</span>
            <span>{formatNumber(lastReceipt.subtotal, 2)}</span>
          </div>
          {lastReceipt.tradeDiscount > 0 ? (
            <div className="th-row">
              <span>Trade discount</span>
              <span>{formatNumber(lastReceipt.tradeDiscount, 2)}</span>
            </div>
          ) : null}
          {lastReceipt.extraDiscount > 0 ? (
            <div className="th-row">
              <span>Extra discount</span>
              <span>{formatNumber(lastReceipt.extraDiscount, 2)}</span>
            </div>
          ) : null}
          <div className="th-row th-total">
            <span>
              {lastReceipt.kind === "return" ? "RETURN AMOUNT" : "BILL AMOUNT"}
            </span>
            <span>{formatPkr(lastReceipt.billAmount)}</span>
          </div>
          {lastReceipt.kind === "sale" ? (
            <>
              <div className="th-row">
                <span>Paid</span>
                <span>{formatNumber(lastReceipt.cashReceived, 2)}</span>
              </div>
              {lastReceipt.changeDue > 0 ? (
                <div className="th-row th-strong">
                  <span>Change</span>
                  <span>{formatNumber(lastReceipt.changeDue, 2)}</span>
                </div>
              ) : null}
              {lastReceipt.creditAdded > 0 ? (
                <div className="th-row th-strong">
                  <span>Credit Balance</span>
                  <span>{formatNumber(lastReceipt.creditAdded, 2)}</span>
                </div>
              ) : null}
            </>
          ) : (
            <div className="th-row">
              <span>Credited / Refunded</span>
              <span>{formatNumber(lastReceipt.billAmount, 2)}</span>
            </div>
          )}
          <div className="th-eq">{THERMAL_EQ}</div>
          {lastReceipt.narration ? (
            <div className="th-remarks">Remarks: {lastReceipt.narration}</div>
          ) : null}
          <div className="th-thanks">Thank you</div>
          <div className="th-credit">
            <div className="th-credit-line">
              {preparedByLabel
                ? `Prepared By : ${preparedByLabel}`
                : "Prepared By : —"}
            </div>
            <div className="th-credit-line">Developed by Apex Codester</div>
            <div className="th-credit-phones">0308-4882425, 03006031380</div>
          </div>
          <div className="th-cut-feed" aria-hidden="true" />
        </div>
      ) : null}
    </div>
  );
}
