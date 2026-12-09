"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, type SelectHandle } from "@/components/ui/select";
import { findProductByCodeOrBarcode } from "@/lib/barcode/match-product";
import { productBarcodeValues } from "@/lib/barcode/product-barcodes";
import { getCachedRows } from "@/lib/offline/local-db";
import { isAppOnline } from "@/lib/offline/local-auth";
import { useBarcodeWedge } from "@/lib/barcode/use-barcode-wedge";
import { focusField } from "@/lib/keyboard/enter-nav";
import {
  productPieceRateMeta,
  rateSourceLabel,
  resolveProductRate,
  type RateField,
} from "@/lib/product-rate";
import { saleQtyIsMistake } from "@/lib/trading/sale-stock-policy";
import { getProductExpiryStatus } from "@/lib/products/expiry-status";
import { createClient } from "@/lib/supabase/client";
import type { Product, Warehouse } from "@/lib/types/database";
import {
  calcLineAmount,
  calcLineDiscount,
  emptyLine,
  type LineItemDraft,
} from "@/lib/types/trading";
import { QtyUnitControl } from "@/components/trading/qty-unit-control";
import { ExtraDiscountControl } from "@/components/trading/extra-discount-control";
import {
  formatUomCompact,
  hasCartonPacking,
  perCartonRate,
} from "@/lib/pricing/uom";
import { computeLineScheme, purchaseDiscountPercentText } from "@/lib/pricing/discounts";
import { AMOUNT_PLACEHOLDER, AMOUNT_STEP, formatNumber, formatPkr, cn } from "@/lib/utils";
import { Trash2 } from "lucide-react";
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";

type Draft = LineItemDraft;

function blankDraft(): Draft {
  return emptyLine();
}

export type LineItemsEditorHandle = {
  flush: () => LineItemDraft[];
};

type LineItemsEditorProps = {
  products: Product[];
  lines: LineItemDraft[];
  onChange: (lines: LineItemDraft[]) => void;
  rateField?: RateField;
  companyId?: string;
  partyId?: string;
  /** Focus the sticky code field when the editor mounts / resets. */
  autoFocus?: boolean;
  enableBonus?: boolean;
  warehouseId?: string;
  warehouses?: Warehouse[];
  stockByProduct?: Map<string, { warehouseId: string; qty: number }[]>;
  /** Sale invoices may sell past zero. The line still warns; stock is saved negative. */
  allowOversell?: boolean;
  /** Customer returns put units back. Do not block the line when the shelf is short. */
  receiveStock?: boolean;
  onAutoPickWarehouse?: (warehouseId: string) => void;
  showCompanyPicker?: boolean;
  /** Purchase: only list / scan products belonging to the selected company warehouse. */
  filterByWarehouse?: boolean;
  extraDiscount?: string;
  onExtraDiscountChange?: (value: string) => void;
  /** Purchase: add difference so bill matches company invoice amount. */
  amountDifference?: string;
  onAmountDifferenceChange?: (value: string) => void;
};

export const LineItemsEditor = forwardRef<
  LineItemsEditorHandle,
  LineItemsEditorProps
>(function LineItemsEditor(
  {
    products,
    lines,
    onChange,
    rateField = "sale_rate",
    companyId,
    partyId,
    autoFocus = true,
    /** Distributor→shop item-wise free goods (e.g. 10+1 from product bonus). */
    enableBonus = false,
    /** Currently selected header warehouse (sale invoice). */
    warehouseId,
    warehouses,
    /** product_id → warehouses stocking it, highest qty first. Enables stock hints. */
    stockByProduct,
    allowOversell = false,
    receiveStock = false,
    /** Auto-selects stocked warehouse (sale) or product default warehouse (purchase). */
    onAutoPickWarehouse,
    /** Show company control above product lines (sale invoice). */
    showCompanyPicker = false,
    filterByWarehouse = false,
    /** Optional document-level extra discount (invoice / return footer). */
    extraDiscount,
    onExtraDiscountChange,
    amountDifference,
    onAmountDifferenceChange,
  },
  ref,
) {
  const [draft, setDraft] = useState<Draft>(blankDraft);
  const [hint, setHint] = useState<string | null>(null);
  const [lineHints, setLineHints] = useState<Record<string, string>>({});
  const [productOpen, setProductOpen] = useState(false);
  /** Immediate company id while parent warehouseId catches up after auto-pick. */
  const [pickedWarehouseId, setPickedWarehouseId] = useState<string | null>(
    null,
  );

  const linesRef = useRef(lines);
  const draftRef = useRef(draft);
  const warehouseIdRef = useRef(warehouseId);
  const codeRef = useRef<HTMLInputElement>(null);
  const qtyRef = useRef<HTMLInputElement>(null);
  const schemeRef = useRef<HTMLInputElement>(null);
  const rateRef = useRef<HTMLInputElement>(null);
  const discountRef = useRef<HTMLInputElement>(null);
  const productSelectRef = useRef<SelectHandle>(null);
  /** Bumped when the entry row is cleared so a late rate lookup cannot refill it. */
  const draftEpoch = useRef(0);
  const codeApplyTimer = useRef<number | null>(null);
  const lastCodeKeyAt = useRef(0);
  const codeBurst = useRef(false);
  const scanQueue = useRef(Promise.resolve());

  const effectiveWarehouseId = pickedWarehouseId || warehouseId;

  useEffect(() => {
    linesRef.current = lines;
  }, [lines]);

  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  useEffect(() => {
    warehouseIdRef.current = warehouseId;
    // Parent caught up — drop local override
    if (pickedWarehouseId && pickedWarehouseId === warehouseId) {
      setPickedWarehouseId(null);
    }
  }, [warehouseId, pickedWarehouseId]);

  useEffect(() => {
    if (!filterByWarehouse) return;
    const productId = draftRef.current.product_id;
    if (!productId) return;
    const product = products.find((p) => p.id === productId);
    if (!product) return;
    const allowedWh = pickedWarehouseId || warehouseId;
    if (!allowedWh || product.default_warehouse_id === allowedWh) return;
    draftEpoch.current += 1;
    setDraft(blankDraft());
    setHint(null);
  }, [filterByWarehouse, warehouseId, pickedWarehouseId, products]);

  useEffect(() => {
    if (!autoFocus) return;
    const t = requestAnimationFrame(() => focusField(codeRef.current));
    return () => cancelAnimationFrame(t);
  }, [autoFocus]);

  function pickWarehouse(nextId: string) {
    if (!nextId || nextId === warehouseIdRef.current) return;
    warehouseIdRef.current = nextId;
    setPickedWarehouseId(nextId);
    onAutoPickWarehouse?.(nextId);
  }

  function schemeFields(scheme: string, qty: string, rate: string) {
    if (!enableBonus) return { scheme };
    const result = computeLineScheme(scheme, qty, rate);
    return {
      scheme,
      bonus: String(result.freeQty || 0),
    };
  }

  function patchDraftWithScheme(scheme: string) {
    const current = draftRef.current;
    patchDraft(
      schemeFields(scheme, current.qty, current.rate),
    );
  }

  function patchLineWithScheme(
    key: string,
    scheme: string,
    qty: string,
    rate: string,
  ) {
    patchLine(key, schemeFields(scheme, qty, rate));
  }

  function patchDraft(patch: Partial<Draft>) {
    setDraft((prev) => {
      const merged = { ...prev, ...patch };
      merged.amount = calcLineAmount(merged.qty, merged.rate, merged.discount);
      draftRef.current = merged;
      return merged;
    });
  }

  function patchLine(key: string, patch: Partial<LineItemDraft>) {
    const next = linesRef.current.map((line) => {
      if (line.key !== key) return line;
      const merged = { ...line, ...patch };
      merged.amount = calcLineAmount(merged.qty, merged.rate, merged.discount);
      return merged;
    });
    linesRef.current = next;
    onChange(next);
  }

  async function resolveRate(product: Product) {
    let rate = resolveProductRate(product, rateField);
    let sourceHint = rateSourceLabel(product, rateField, rate);

    if (companyId && partyId && product.id) {
      try {
        const supabase = createClient();
        const { data: lastRate } = await supabase.rpc("get_party_last_rate", {
          p_company_id: companyId,
          p_party_id: partyId,
          p_product_id: product.id,
        });
        if (lastRate != null && Number(lastRate) > 0) {
          rate = Number(lastRate);
          sourceHint = "Auto · Last rate for this party";
        }
      } catch {
        // Keep catalog rate if RPC unavailable offline
      }
    }

    return { rate, hint: sourceHint };
  }

  const warehouseLabel = (id?: string) =>
    warehouses?.find((w) => w.id === id)?.name || "selected warehouse";

  function formatStockQty(qty: number, productId?: string) {
    const p = productId ? productById.get(productId) : undefined;
    if (p && hasCartonPacking(p.packing)) {
      return formatUomCompact(qty, p.packing, {
        unitType: p.unit_type,
        baseUnit: p.base_unit,
      });
    }
    return Number.isInteger(qty)
      ? String(qty)
      : qty.toFixed(2).replace(/\.?0+$/, "");
  }

  type StockNote = { tone: "ok" | "warn" | "bad"; text: string };

  function productCompanyId(productId?: string) {
    if (!productId) return undefined;
    return (
      products.find((p) => p.id === productId)?.default_warehouse_id || undefined
    );
  }

  /** Qty already committed on this invoice for a product (paid + free). */
  function reservedQty(productId: string, exceptKey?: string) {
    return linesRef.current
      .filter((l) => l.product_id === productId && l.key !== exceptKey)
      .reduce(
        (s, l) => s + Number(l.qty || 0) + Number(l.bonus || 0),
        0,
      );
  }

  /** Remaining stock in a company after reserved lines. */
  function availableInCompany(
    productId: string,
    companyId: string | undefined,
    exceptKey?: string,
  ) {
    if (!stockByProduct || !companyId || !productId) return null;
    const onHand =
      stockByProduct
        .get(productId)
        ?.find((e) => e.warehouseId === companyId)?.qty ?? 0;
    const left = onHand - reservedQty(productId, exceptKey);
    return allowOversell ? left : Math.max(0, left);
  }

  function availableInSelectedCompany(productId: string, exceptKey?: string) {
    const companyId = productCompanyId(productId) || effectiveWarehouseId;
    return availableInCompany(productId, companyId, exceptKey);
  }

  /**
   * Stock hint — always for the product's own company when assigned.
   */
  function stockNoteFor(productId: string): StockNote | null {
    if (!productId || !stockByProduct) return null;

    const productWh = productCompanyId(productId);
    const activeWh = productWh || effectiveWarehouseId;
    const entries = stockByProduct.get(productId);

    if (!entries || entries.length === 0) {
      return {
        tone: "bad",
        text: `Out of stock${activeWh ? ` in ${warehouseLabel(activeWh)}` : ""}`,
      };
    }

    const inOwn = activeWh
      ? entries.find((e) => e.warehouseId === activeWh)
      : undefined;
    const ownQty = inOwn?.qty ?? 0;
    const avail = availableInCompany(productId, activeWh);

    if (ownQty > 0) {
      const availText =
        avail != null && avail < ownQty
          ? ` · left ${formatStockQty(avail, productId)}`
          : "";
      return {
        tone: "ok",
        text: `In stock: ${warehouseLabel(activeWh)} · ${formatStockQty(ownQty, productId)}${availText}`,
      };
    }

    return {
      tone: "bad",
      text:
        ownQty < 0
          ? `Out of stock in ${warehouseLabel(activeWh)} · deficit ${formatStockQty(Math.abs(ownQty), productId)}`
          : `Out of stock in ${warehouseLabel(activeWh)}`,
    };
  }

  /** Alert when qty + scheme free exceeds remaining stock in the product's company. */
  function overstockAlert(
    productId: string,
    qty: string,
    bonus: string,
    exceptKey?: string,
  ): string | null {
    if (receiveStock) return null;
    if (!productId || !stockByProduct) return null;
    const productWh = productCompanyId(productId);
    const companyId = productWh || effectiveWarehouseId;
    if (!companyId) return null;
    const avail = availableInCompany(productId, companyId, exceptKey);
    if (avail == null) return null;
    const need = Number(qty || 0) + Number(bonus || 0);
    if (!(need > avail)) return null;
    if (allowOversell) {
      if (saleQtyIsMistake(need, avail)) {
        return `Low stock ${formatStockQty(Math.max(0, avail), productId)} · selling ${formatStockQty(need, productId)} (will go negative)`;
      }
      return `Out of stock ${formatStockQty(avail, productId)} · selling ${formatStockQty(need, productId)} (will go negative)`;
    }
    return `Only ${formatStockQty(avail, productId)} available (need ${formatStockQty(need, productId)})`;
  }

  /** Stop the line only when stock policy blocks a short sale. Large overselles warn, not refuse. */
  function refuseStock(
    productId: string,
    qty: string,
    bonus: string,
    exceptKey?: string,
  ): string | null {
    if (receiveStock || !productId) return null;
    const stockErr = overstockAlert(productId, qty, bonus, exceptKey);
    if (stockErr && !allowOversell) return stockErr;
    return null;
  }

  function rememberWarehouse(catalog: Product) {
    if (onAutoPickWarehouse && catalog.id && catalog.default_warehouse_id) {
      pickWarehouse(catalog.default_warehouse_id);
    } else if (
      onAutoPickWarehouse &&
      catalog.id &&
      !catalog.default_warehouse_id &&
      stockByProduct
    ) {
      const currentWh = warehouseIdRef.current;
      const entries = stockByProduct.get(catalog.id);
      const currentHasStock =
        !!currentWh &&
        !!entries?.some((e) => e.warehouseId === currentWh && e.qty > 0);
      if (entries?.length && !currentHasStock) {
        pickWarehouse(entries[0].warehouseId);
      }
    }
  }

  function cancelScheduledProductApply() {
    if (codeApplyTimer.current != null) {
      window.clearTimeout(codeApplyTimer.current);
      codeApplyTimer.current = null;
    }
  }

  function catalogProduct(p: Product) {
    return (
      products.find((x) => x.id === p.id) ||
      products.find(
        (x) => x.code.toLowerCase() === String(p.code || "").toLowerCase(),
      ) ||
      p
    );
  }

  async function applyProductToDraft(p: Product | null) {
    const epoch = draftEpoch.current;
    if (!p) {
      patchDraft({
        product_id: "",
        product_code: "",
        product_name: "",
        rate: "0",
      });
      setHint(null);
      return;
    }

    const catalog = catalogProduct(p);

    // Always switch Company to the product's assigned company (mixed bills OK).
    rememberWarehouse(catalog);

    const current = draftRef.current;
    const qty = current && Number(current.qty) > 0 ? current.qty : "1";
    const { rate, hint: rateHint } = await resolveRate(catalog);
    if (epoch !== draftEpoch.current) return;

    const purchaseDiscount =
      rateField === "purchase_rate"
        ? purchaseDiscountPercentText(catalog.scheme)
        : "0";
    const scheme = enableBonus ? "" : current?.scheme || "";
    const bonusFields = enableBonus
      ? schemeFields(scheme, qty, String(rate))
      : { bonus: current?.bonus || "0", scheme };

    patchDraft({
      product_id: catalog.id,
      product_code: catalog.code,
      product_name: catalog.name_en,
      qty,
      rate: String(rate),
      discount:
        rateField === "purchase_rate" ? purchaseDiscount : "0",
      ...bonusFields,
    });
    setHint(
      rateField === "purchase_rate" && Number(purchaseDiscount) > 0
        ? `${rateHint} · Purchase discount ${purchaseDiscount}%`
        : bonusFields.scheme && Number(bonusFields.bonus) > 0
          ? `${rateHint} · Scheme ${bonusFields.scheme}`
          : rateHint,
    );
  }

  async function lookupCachedProduct(trimmed: string): Promise<Product | null> {
    if (!companyId) return null;
    const pools: Array<Product | Record<string, unknown>> = [];
    try {
      pools.push(...(await getCachedRows("products", companyId)));
    } catch {
      /* cache missing */
    }
    try {
      const { hasLocalSqlite, localListMaster } = await import(
        "@/lib/offline/sqlite-client"
      );
      if (hasLocalSqlite()) {
        const res = await localListMaster("products", companyId, 20000);
        if (Array.isArray(res.rows)) pools.push(...res.rows);
      }
    } catch {
      /* sqlite missing */
    }
    return findProductByCodeOrBarcode(pools, trimmed);
  }

  async function lookupProduct(raw: string): Promise<Product | null> {
    const trimmed = raw.trim();
    if (!trimmed) return null;

    const local = findProductByCodeOrBarcode(selectableProducts, trimmed);
    if (local) return local;

    // Also check full catalog so we can give a clear "wrong company" hint.
    const anyLocal = findProductByCodeOrBarcode(products, trimmed);
    if (anyLocal && !acceptsProduct(anyLocal)) return anyLocal;

    if (!companyId) return null;

    const online = await isAppOnline();
    // Prefer live catalog over a stale offline cache (deleted/inactive SKUs).
    if (online) {
      try {
        const supabase = createClient();
        // Matches product code or any barcode / flavour barcode on the product.
        const { data } = await supabase.rpc("get_product_by_code", {
          p_company_id: companyId,
          p_code: trimmed,
        });
        const product = Array.isArray(data) ? data[0] : data;
        if (product) return product as Product;
      } catch {
        /* fall through to local cache */
      }
    }

    return lookupCachedProduct(trimmed);
  }

  async function resolveProductCode(raw: string): Promise<Product | null> {
    const trimmed = raw.trim();
    if (!trimmed) {
      await applyProductToDraft(null);
      setHint(null);
      return null;
    }

    if (filterByWarehouse && !effectiveWarehouseId) {
      setHint("Select company first");
      return null;
    }

    const product = await lookupProduct(trimmed);
    if (product && acceptsProduct(product)) {
      await applyProductToDraft(product);
      return product;
    }

    if (product && !acceptsProduct(product)) {
      await applyProductToDraft(null);
      setHint("This product belongs to another company");
      return null;
    }

    setHint(
      companyId
        ? "No product for this code or barcode"
        : "No product for this code",
    );
    return null;
  }

  /** Add 1 piece on the product's existing line, or append a new line at qty 1. */
  function bumpLineQty(line: LineItemDraft, nextQty: string) {
    const stockErr = refuseStock(
      line.product_id,
      nextQty,
      line.bonus || "0",
      line.key,
    );
    if (stockErr) {
      setHint(stockErr);
      return false;
    }
    patchLine(line.key, {
      qty: nextQty,
      ...schemeFields(line.scheme, nextQty, line.rate),
    });
    setHint(null);
    return true;
  }

  function appendScannedLine(
    catalog: Product,
    rate: number,
    rateHint: string,
  ) {
    const qty = "1";
    const discount =
      rateField === "purchase_rate"
        ? purchaseDiscountPercentText(catalog.scheme)
        : "0";
    const bonusFields = enableBonus
      ? schemeFields("", qty, String(rate))
      : { bonus: "0", scheme: "" };
    const stockErr = refuseStock(
      catalog.id,
      qty,
      bonusFields.bonus || "0",
    );
    if (stockErr) {
      setHint(stockErr);
      return false;
    }

    const committed: LineItemDraft = {
      key: crypto.randomUUID(),
      product_id: catalog.id,
      product_code: catalog.code,
      product_name: catalog.name_en,
      qty,
      rate: String(rate),
      discount,
      scheme: bonusFields.scheme || "",
      bonus: bonusFields.bonus || "0",
      amount: calcLineAmount(qty, String(rate), discount),
    };

    if (rateHint) {
      setLineHints((h) => ({ ...h, [committed.key]: rateHint }));
    }
    const next = [...linesRef.current, committed];
    linesRef.current = next;
    onChange(next);
    setHint(null);
    return true;
  }

  async function ingestBarcode(code: string) {
    cancelScheduledProductApply();
    draftEpoch.current += 1;

    const found = await lookupProduct(code);
    if (!found) {
      setHint(
        companyId
          ? "No product for this code or barcode"
          : "No product for this code",
      );
      requestAnimationFrame(() => focusField(codeRef.current));
      return;
    }

    const catalog = catalogProduct(found);
    rememberWarehouse(catalog);

    const existing = [...linesRef.current]
      .reverse()
      .find((line) => line.product_id === catalog.id);

    if (existing) {
      const nextQty = String((Number(existing.qty) || 0) + 1);
      const ok = bumpLineQty(existing, nextQty);
      resetDraft({ keepHint: !ok });
      requestAnimationFrame(() => focusField(codeRef.current));
      return;
    }

    const draft = draftRef.current;
    if (draft.product_id === catalog.id && Number(draft.qty) > 0) {
      commitDraft();
      return;
    }

    const { rate, hint: rateHint } = await resolveRate(catalog);
    const added = appendScannedLine(catalog, rate, rateHint);
    resetDraft({ keepHint: !added });
    requestAnimationFrame(() => focusField(codeRef.current));
  }

  function enqueueScan(code: string) {
    const job = scanQueue.current.then(() => ingestBarcode(code));
    scanQueue.current = job.then(
      () => undefined,
      () => undefined,
    );
  }

  function setCodeValue(value: string) {
    if (
      hint === "No product for this code" ||
      hint === "No product for this code or barcode" ||
      hint === "Select a product and enter qty"
    ) {
      setHint(null);
    }

    // Scanner bursts must not fill the entry row — Enter adds or increments a line.
    if (codeBurst.current) {
      cancelScheduledProductApply();
      patchDraft({ product_code: value });
      return;
    }

    cancelScheduledProductApply();
    const prev = draftRef.current;
    patchDraft({
      product_code: value,
      ...(prev.product_id
        ? { product_id: "", product_name: "", rate: "0" }
        : {}),
    });
  }

  function resetDraft(opts?: { keepHint?: boolean }) {
    cancelScheduledProductApply();
    draftEpoch.current += 1;
    const next = blankDraft();
    draftRef.current = next;
    setDraft(next);
    if (!opts?.keepHint) setHint(null);
    setProductOpen(false);
  }

  /** Search / code entry of a product already on the bill. Scanner does not use this. */
  function confirmRepeatProduct(productId: string) {
    const prior = linesRef.current.find((line) => line.product_id === productId);
    if (!prior) return true;
    const label = prior.product_code
      ? `${prior.product_code} — ${prior.product_name}`
      : prior.product_name || "This product";
    return window.confirm(
      `${label} is already on this bill.\n\nAdd it again as another line?`,
    );
  }

  function commitDraft(opts?: { silent?: boolean }) {
    const current = draftRef.current;
    if (!current.product_id || Number(current.qty) <= 0) {
      if (!opts?.silent) {
        setHint("Select a product and enter qty");
        focusField(codeRef.current);
      }
      return false;
    }

    const stockErr = refuseStock(
      current.product_id,
      current.qty,
      current.bonus || "0",
    );
    if (stockErr) {
      setHint(stockErr);
      if (!opts?.silent) focusField(qtyRef.current);
      return false;
    }

    if (!confirmRepeatProduct(current.product_id)) {
      if (!opts?.silent) focusField(codeRef.current);
      return false;
    }

    const committed: LineItemDraft = {
      ...current,
      key: crypto.randomUUID(),
      amount: calcLineAmount(current.qty, current.rate, current.discount),
    };

    if (hint) {
      setLineHints((h) => ({ ...h, [committed.key]: hint }));
    }

    const next = [...linesRef.current, committed];
    linesRef.current = next;
    onChange(next);
    resetDraft();
    if (!opts?.silent) {
      requestAnimationFrame(() => focusField(codeRef.current));
    }
    return true;
  }

  useImperativeHandle(ref, () => ({
    flush() {
      commitDraft({ silent: true });
      return linesRef.current.filter(
        (l) => l.product_id && Number(l.qty) > 0,
      );
    },
  }));

  useBarcodeWedge((code) => {
    enqueueScan(code);
  });

  function onCodeKeyDown(e: ReactKeyboardEvent<HTMLInputElement>) {
    const now = Date.now();
    const gap = now - lastCodeKeyAt.current;
    codeBurst.current = lastCodeKeyAt.current > 0 && gap <= 60;
    lastCodeKeyAt.current = now;
    void onCodeEnter(e);
  }

  async function onCodeEnter(e: ReactKeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    e.stopPropagation();
    cancelScheduledProductApply();

    const found = await resolveProductCode(draftRef.current.product_code);
    if (found) {
      focusField(qtyRef.current);
      return;
    }
    // Open product dropdown so user can search/select
    setProductOpen(true);
    productSelectRef.current?.open(draftRef.current.product_code);
  }

  async function onProductPicked(productId: string) {
    const p = selectableProducts.find((x) => x.id === productId) || null;
    if (!p) {
      setHint(
        filterByWarehouse && !effectiveWarehouseId
          ? "Select company first"
          : "No product for this company",
      );
      return;
    }
    await applyProductToDraft(p);
    requestAnimationFrame(() => focusField(qtyRef.current));
  }

  function onQtyEnter(e: ReactKeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    e.stopPropagation();
    if (enableBonus) {
      focusField(schemeRef.current);
      return;
    }
    focusField(rateRef.current);
  }

  function onSchemeEnter(e: ReactKeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    e.stopPropagation();
    focusField(rateRef.current);
  }

  function onRateEnter(e: ReactKeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    e.stopPropagation();
    focusField(discountRef.current);
  }

  function onDiscountEnter(e: ReactKeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    e.stopPropagation();
    commitDraft();
  }

  // When party changes, refresh auto rates for already picked products
  const prevParty = useRef(partyId);
  useEffect(() => {
    if (prevParty.current === partyId) return;
    prevParty.current = partyId;
    let cancelled = false;
    async function refresh() {
      const current = linesRef.current;
      for (const line of current) {
        if (!line.product_id) continue;
        const product = products.find((p) => p.id === line.product_id) || null;
        if (!product) continue;
        const { rate, hint: rateHint } = await resolveRate(product);
        if (cancelled) return;
        patchLine(line.key, { rate: String(rate) });
        setLineHints((h) => ({ ...h, [line.key]: rateHint }));
      }
      const d = draftRef.current;
      if (d.product_id) {
        const product = products.find((p) => p.id === d.product_id) || null;
        if (product) {
          const { rate, hint: rateHint } = await resolveRate(product);
          if (cancelled) return;
          patchDraft({ rate: String(rate) });
          setHint(rateHint);
        }
      }
    }
    void refresh();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [partyId]);

  const subtotal = lines.reduce(
    (s, l) => s + Number(l.qty || 0) * Number(l.rate || 0),
    0,
  );
  const discount = lines.reduce(
    (s, l) => s + calcLineDiscount(l.qty, l.rate, l.discount),
    0,
  );
  const grand = lines.reduce((s, l) => s + l.amount, 0);
  const extra = Math.max(0, Number(extraDiscount || 0));
  const difference = Math.max(0, Number(amountDifference || 0));
  const billTotal = Math.max(
    0,
    grand - extra + (onAmountDifferenceChange ? difference : 0),
  );
  const draftAmount = calcLineAmount(draft.qty, draft.rate, draft.discount);

  const [foundProducts, setFoundProducts] = useState<Product[]>([]);
  const productSearchGen = useRef(0);
  const productSearchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const productById = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of [...products, ...foundProducts]) {
      if (p?.id) map.set(p.id, p);
    }
    return map;
  }, [products, foundProducts]);

  const selectableProducts = useMemo(() => {
    const byId = new Map<string, Product>();
    for (const product of [...products, ...foundProducts]) {
      if (!product?.id) continue;
      if (
        filterByWarehouse &&
        effectiveWarehouseId &&
        product.default_warehouse_id !== effectiveWarehouseId
      ) {
        continue;
      }
      byId.set(product.id, product);
    }
    return [...byId.values()];
  }, [products, foundProducts, filterByWarehouse, effectiveWarehouseId]);

  function onProductSearch(raw: string) {
    if (productSearchTimer.current) clearTimeout(productSearchTimer.current);
    const q = raw.trim();
    if (q.length < 2 || !companyId) {
      productSearchGen.current += 1;
      setFoundProducts([]);
      return;
    }
    productSearchTimer.current = setTimeout(() => {
      void searchProducts(q);
    }, 200);
  }

  async function searchProducts(raw: string) {
    const gen = ++productSearchGen.current;
    const term = raw.trim().toLowerCase().replace(/[%_,]/g, " ");
    if (!term || !companyId) return;
    const rows: Product[] = [];

    // The sale screen already holds the company catalog. Use it before
    // asking Supabase again on every keystroke. A code that is not in this
    // list still falls through, and Enter still resolves through get_product_by_code.
    if (products.length) {
      const known: Product[] = [];
      for (const product of products) {
        if (!product?.id || product.is_active === false) continue;
        const code = String(product.code || "").toLowerCase();
        const name = String(product.name_en || "").toLowerCase();
        const barcodeHit = productBarcodeValues(product).some((barcode) =>
          barcode.toLowerCase().includes(term),
        );
        const agroHit = [
          ...(product.ingredients || []),
          ...(product.crop_types || []),
          ...(product.target_pests || []),
          product.formulation || "",
        ].some((v) => v.toLowerCase().includes(term));
        if (!code.includes(term) && !name.includes(term) && !barcodeHit && !agroHit) continue;
        known.push(product);
        if (known.length >= 40) break;
      }
      if (known.length) {
        if (gen === productSearchGen.current) setFoundProducts(known);
        return;
      }
    }

    const online = await isAppOnline().catch(() => false);
    if (online) {
      try {
        const pattern = `%${term}%`;
        const supabase = createClient();
        const { data, error } = await supabase
          .from("products")
          .select("*")
          .eq("company_id", companyId)
          .eq("is_active", true)
          .or(
            `code.ilike."${pattern}",name_en.ilike."${pattern}",barcode.ilike."${pattern}",pesticide_search_text.ilike."${pattern}"`,
          )
          .order("code")
          .limit(40);
        if (!error && data) rows.push(...(data as Product[]));
      } catch {
        // Also check the saved product list.
      }
    }
    const local: Array<Product | Record<string, unknown>> = [];
    try {
      local.push(...(await getCachedRows("products", companyId)));
    } catch {
      /* cache missing */
    }
    try {
      const { hasLocalSqlite, localListMaster } = await import(
        "@/lib/offline/sqlite-client"
      );
      if (hasLocalSqlite()) {
        const res = await localListMaster("products", companyId, 20000);
        if (Array.isArray(res.rows)) local.push(...res.rows);
      }
    } catch {
      /* sqlite missing */
    }
    for (const row of local) {
      const product = row as Product;
      if (!product?.id || rows.some((existing) => existing.id === product.id)) continue;
      const code = String(product.code || "").toLowerCase();
      const name = String(product.name_en || "").toLowerCase();
      const barcode = String(product.barcode || "").toLowerCase();
      const agroHit = [
        ...(product.ingredients || []),
        ...(product.crop_types || []),
        ...(product.target_pests || []),
        product.formulation || "",
      ].some((v) => v.toLowerCase().includes(term));
      if (!code.includes(term) && !name.includes(term) && !barcode.includes(term) && !agroHit) {
        continue;
      }
      rows.push(product);
      if (rows.length >= 40) break;
    }
    if (gen !== productSearchGen.current) return;
    setFoundProducts(rows);
  }

  const productOptions = useMemo(
    () => [
      {
        value: "",
        label:
          filterByWarehouse && !effectiveWarehouseId
            ? "Select company first"
            : filterByWarehouse && selectableProducts.length === 0
              ? "No products for this company"
              : "Select product",
      },
      ...selectableProducts.map((p) => {
        const rateMeta = productPieceRateMeta(p, rateField);
        const ingMeta = p.ingredients?.length ? p.ingredients.join(", ") : "";
        const exp = getProductExpiryStatus(p.expiry_date, p.expiry_alert_days);
        const metaParts = [ingMeta, exp?.label || "", rateMeta].filter(Boolean);
        return {
          value: p.id,
          label: `${p.code} — ${p.name_en}`,
          meta: metaParts.join(" · ") || undefined,
          keywords: [
            ...(p.ingredients || []),
            ...(p.crop_types || []),
            ...(p.target_pests || []),
            p.formulation || "",
            p.batch_no || "",
          ]
            .filter(Boolean)
            .join(" "),
        };
      }),
    ],
    [
      selectableProducts,
      filterByWarehouse,
      effectiveWarehouseId,
      rateField,
    ],
  );

  function acceptsProduct(product: Product | null | undefined) {
    if (!product) return false;
    if (!filterByWarehouse || !effectiveWarehouseId) return true;
    return product.default_warehouse_id === effectiveWarehouseId;
  }

  function removeLine(key: string) {
    setLineHints((h) => {
      const next = { ...h };
      delete next[key];
      return next;
    });
    const next = lines.filter((l) => l.key !== key);
    linesRef.current = next;
    onChange(next);
    requestAnimationFrame(() => focusField(codeRef.current));
  }

  return (
    <div className="space-y-3" data-enter-own>
      {showCompanyPicker && warehouses && warehouses.length > 0 ? (
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[12rem] flex-1 sm:max-w-xs">
            <Label>Company</Label>
            <Select
              value={effectiveWarehouseId || ""}
              onChange={(e) => {
                const next = e.target.value;
                warehouseIdRef.current = next;
                setPickedWarehouseId(null);
                onAutoPickWarehouse?.(next);
              }}
              options={[
                { value: "", label: "Auto from product" },
                ...warehouses.map((w) => ({
                  value: w.id,
                  label: w.name,
                })),
              ]}
            />
            <p className="mt-1 text-[11px] text-[var(--muted)]">
              Fills automatically when you pick a product.
            </p>
          </div>
        </div>
      ) : null}

      <div className="table-grid table-grid--dense">
        <table className="w-full min-w-[780px] text-sm">
          <thead>
            <tr>
              <th className="w-24 min-w-[5.5rem]">Code</th>
              <th className="min-w-[14rem]">Product</th>
              <th className="w-40 min-w-[9rem]">Qty</th>
              {enableBonus ? <th className="w-16 min-w-[3.5rem]">Scheme</th> : null}
              <th className="w-24 min-w-[5.5rem]">Rate</th>
              <th className="w-16 min-w-[3.75rem]">Disc %</th>
              <th className="w-24 min-w-[5.5rem]">Amount</th>
              <th className="w-10 min-w-[2.25rem]" />
            </tr>
          </thead>
          <tbody>
            {/* Sticky quick-entry row */}
            <tr className="bg-[var(--brand-soft)]/25">
              <td className="w-36 min-w-[8.5rem]">
                <Input
                  ref={codeRef}
                  value={draft.product_code}
                  placeholder="Code or scan"
                  autoComplete="off"
                    className="h-8 px-2 text-sm font-medium tabular-nums"
                  onChange={(e) => setCodeValue(e.target.value)}
                  onKeyDown={onCodeKeyDown}
                />
              </td>
              <td>
                <Select
                  ref={productSelectRef}
                  size="sm"
                  value={draft.product_id}
                  options={productOptions}
                  maxVisible={12}
                  open={productOpen}
                  onOpenChange={setProductOpen}
                  onSearch={onProductSearch}
                  onChange={(e) => void onProductPicked(e.target.value)}
                />
                {(() => {
                  const note = stockNoteFor(draft.product_id);
                  const over = overstockAlert(
                    draft.product_id,
                    draft.qty,
                    draft.bonus || "0",
                  );
                  const text = over || (note && note.tone !== "ok" ? note.text : "");
                  if (!text) return null;
                  return (
                    <p className="mt-0.5 text-[10px] text-rose-600">{text}</p>
                  );
                })()}
              </td>
              <td>
                <QtyUnitControl
                  packing={productById.get(draft.product_id)?.packing ?? 1}
                  unitType={productById.get(draft.product_id)?.unit_type}
                  baseUnit={productById.get(draft.product_id)?.base_unit}
                  qty={draft.qty}
                  qtyInputRef={qtyRef}
                  onQtyChange={(qty) => {
                    const stopped = refuseStock(
                      draftRef.current.product_id,
                      qty,
                      draftRef.current.bonus || "0",
                    );
                    if (stopped) {
                      setHint(stopped);
                      return;
                    }
                    patchDraft({
                      qty,
                      ...schemeFields(
                        draftRef.current.scheme,
                        qty,
                        draftRef.current.rate,
                      ),
                    });
                  }}
                  onQtyKeyDown={onQtyEnter}
                  compact
                />
              </td>
              {enableBonus ? (
                <td>
                  <Input
                    ref={schemeRef}
                    value={draft.scheme}
                    placeholder="+1"
                    onChange={(e) => patchDraftWithScheme(e.target.value)}
                    onKeyDown={onSchemeEnter}
                    className="h-8 px-2 text-sm"
                    title={
                      Number(draft.bonus) > 0
                        ? `+${draft.bonus} free`
                        : "Item-wise shop scheme, e.g. +1 or 10+1"
                    }
                  />
                </td>
              ) : null}
              <td>
                <Input
                  ref={rateRef}
                  type="number"
                  min="0"
                  step={AMOUNT_STEP}
                  placeholder={AMOUNT_PLACEHOLDER}
                  value={draft.rate}
                  onChange={(e) => {
                    const rate = e.target.value;
                    patchDraft({
                      rate,
                      ...schemeFields(
                        draftRef.current.scheme,
                        draftRef.current.qty,
                        rate,
                      ),
                    });
                  }}
                  onKeyDown={onRateEnter}
                  className="h-8 px-2 text-sm"
                />
                {hint ? (
                  <p className="mt-1 text-[10px] text-[var(--brand)]">{hint}</p>
                ) : null}
              </td>
              <td>
                <Input
                  ref={discountRef}
                  type="number"
                  min="0"
                  max="100"
                  step={AMOUNT_STEP}
                  placeholder={AMOUNT_PLACEHOLDER}
                  value={draft.discount}
                  onChange={(e) => patchDraft({ discount: e.target.value })}
                  onKeyDown={onDiscountEnter}
                  className="h-8 px-2 text-sm"
                  title={
                    Number(draft.discount) > 0
                      ? formatPkr(
                          calcLineDiscount(draft.qty, draft.rate, draft.discount),
                        )
                      : "Line discount percent"
                  }
                />
              </td>
              <td className="font-medium text-[var(--muted)]">
                {formatPkr(draftAmount)}
              </td>
              <td>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="px-2"
                  onClick={() => commitDraft()}
                  title="Add line (or press Enter on Discount %)"
                >
                  Add
                </Button>
              </td>
            </tr>

            {lines.length === 0 ? (
              <tr>
                <td
                  colSpan={enableBonus ? 8 : 7}
                  className="py-3 text-center text-sm text-[var(--muted)]"
                >
                  Added products appear here. Keep using the top row to add more.
                </td>
              </tr>
            ) : (
              lines.map((line, index) => (
                <tr key={line.key}>
                  <td className="w-24 min-w-[5.5rem]">
                    <Input
                      value={line.product_code}
                      readOnly
                      className="h-8 bg-[var(--surface-2)] px-2 text-sm font-medium tabular-nums"
                      tabIndex={-1}
                    />
                    <span className="sr-only">Line {index + 1}</span>
                  </td>
                  <td>
                    <div
                      className="truncate px-1 text-sm font-medium"
                      title={line.product_name || undefined}
                    >
                      {line.product_name || "—"}
                    </div>
                    {(() => {
                      const note = stockNoteFor(line.product_id);
                      const over = overstockAlert(
                        line.product_id,
                        line.qty,
                        line.bonus || "0",
                        line.key,
                      );
                      const text =
                        over || (note && note.tone !== "ok" ? note.text : "");
                      if (!text) return null;
                      return (
                        <p className="px-1 text-[10px] text-rose-600">{text}</p>
                      );
                    })()}
                  </td>
                  <td>
                    <QtyUnitControl
                      packing={productById.get(line.product_id)?.packing ?? 1}
                      unitType={productById.get(line.product_id)?.unit_type}
                      baseUnit={productById.get(line.product_id)?.base_unit}
                      qty={line.qty}
                      onQtyChange={(qty) => {
                        const stopped = refuseStock(
                          line.product_id,
                          qty,
                          line.bonus || "0",
                          line.key,
                        );
                        if (stopped) {
                          setHint(stopped);
                          return;
                        }
                        patchLine(line.key, {
                          qty,
                          ...schemeFields(line.scheme, qty, line.rate),
                        });
                      }}
                      onQtyKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          e.stopPropagation();
                          const next = enableBonus
                            ? (e.currentTarget
                                .closest("tr")
                                ?.querySelector(
                                  'input[data-line-scheme="1"]',
                                ) as HTMLInputElement | null)
                            : (e.currentTarget
                                .closest("tr")
                                ?.querySelector(
                                  'input[data-line-rate="1"]',
                                ) as HTMLInputElement | null);
                          focusField(next);
                        }
                      }}
                      compact
                    />
                  </td>
                  {enableBonus ? (
                    <td>
                      <Input
                        data-line-scheme="1"
                        value={line.scheme}
                        placeholder="+1"
                        className="h-8 px-2 text-sm"
                        title={
                          Number(line.bonus) > 0
                            ? `+${line.bonus} free`
                            : "Item-wise shop scheme"
                        }
                        onChange={(e) =>
                          patchLineWithScheme(
                            line.key,
                            e.target.value,
                            line.qty,
                            line.rate,
                          )
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            e.stopPropagation();
                            const rateInput = e.currentTarget
                              .closest("tr")
                              ?.querySelector(
                                'input[data-line-rate="1"]',
                              ) as HTMLInputElement | null;
                            focusField(rateInput);
                          }
                        }}
                      />
                    </td>
                  ) : null}
                  <td>
                    <Input
                      data-line-rate="1"
                      type="number"
                      min="0"
                      step={AMOUNT_STEP}
                      placeholder={AMOUNT_PLACEHOLDER}
                      value={line.rate}
                      className="h-8 px-2 text-sm"
                      title={(() => {
                        const p = productById.get(line.product_id);
                        if (!p || !hasCartonPacking(p.packing)) return "Rate";
                        return `${formatPkr(perCartonRate(line.rate, p.packing))}/${(p.unit_type || "Carton").toLowerCase()}`;
                      })()}
                      onChange={(e) =>
                        patchLine(line.key, { rate: e.target.value })
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          e.stopPropagation();
                          const disc = e.currentTarget
                            .closest("tr")
                            ?.querySelector(
                              'input[data-line-discount="1"]',
                            ) as HTMLInputElement | null;
                          focusField(disc);
                        }
                      }}
                    />
                    {lineHints[line.key] ? (
                      <p className="mt-0.5 text-[10px] text-[var(--brand)]">
                        {lineHints[line.key]}
                      </p>
                    ) : null}
                  </td>
                  <td>
                    <Input
                      data-line-discount="1"
                      type="number"
                      min="0"
                      max="100"
                      step={AMOUNT_STEP}
                      placeholder={AMOUNT_PLACEHOLDER}
                      value={line.discount}
                      className="h-8 px-2 text-sm"
                      title={
                        Number(line.discount) > 0
                          ? formatPkr(
                              calcLineDiscount(line.qty, line.rate, line.discount),
                            )
                          : "Line discount percent"
                      }
                      onChange={(e) =>
                        patchLine(line.key, { discount: e.target.value })
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          e.stopPropagation();
                          focusField(codeRef.current);
                        }
                      }}
                    />
                  </td>
                  <td className="font-medium">{formatPkr(line.amount)}</td>
                  <td>
                    <button
                      type="button"
                      className="rounded-lg p-1 text-rose-600 hover:bg-rose-50"
                      onClick={() => removeLine(line.key)}
                      aria-label="Remove line"
                      data-enter-skip
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm">
          <span className="font-semibold">
            {formatNumber(lines.length, 0)} products
          </span>
          <span className="ml-3 text-[var(--muted)]">
            Total qty{" "}
            {formatNumber(
              lines.reduce(
                (sum, line) =>
                  sum + Number(line.qty || 0) + Number(line.bonus || 0),
                0,
              ),
              0,
            )}
          </span>
        </p>
        <div className="rounded-lg border border-[var(--border)] bg-white px-3 py-2 text-sm">
          <div className="flex flex-col gap-2 sm:items-end">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
              <span className="text-[var(--muted)]">
                Subtotal {formatPkr(subtotal)}
              </span>
              <span className="text-[var(--muted)]">
                Trade discount {formatPkr(discount)}
              </span>
            </div>
            {onExtraDiscountChange ? (
              <ExtraDiscountControl
                baseAmount={grand}
                value={extraDiscount ?? ""}
                onChange={onExtraDiscountChange}
              />
            ) : null}
            {onAmountDifferenceChange ? (
              <div className="flex flex-col gap-1 sm:items-end">
                <Label className="text-xs uppercase tracking-wide text-[var(--muted)]">
                  Add difference
                </Label>
                <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                  <Input
                    type="number"
                    min="0"
                    step={AMOUNT_STEP}
                    inputMode="decimal"
                    value={amountDifference ?? ""}
                    onChange={(e) => onAmountDifferenceChange(e.target.value)}
                    placeholder={AMOUNT_PLACEHOLDER}
                    className="h-9 w-28 text-right tabular-nums"
                    aria-label="Add difference amount"
                    title="Difference when company bill is higher than item totals"
                  />
                  <span className="min-w-[5rem] text-right text-[var(--muted)]">
                    {formatPkr(difference)}
                  </span>
                </div>
              </div>
            ) : null}
            <span className="font-semibold">
              Bill amount{" "}
              {formatPkr(
                onExtraDiscountChange || onAmountDifferenceChange
                  ? billTotal
                  : grand,
              )}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
});

export function summarizeLines(lines: LineItemDraft[]) {
  const subtotal = lines.reduce(
    (s, l) => s + Number(l.qty || 0) * Number(l.rate || 0),
    0,
  );
  const discount_total = lines.reduce(
    (s, l) => s + calcLineDiscount(l.qty, l.rate, l.discount),
    0,
  );
  const grand_total = lines.reduce((s, l) => s + l.amount, 0);
  return { subtotal, discount_total, grand_total };
}
