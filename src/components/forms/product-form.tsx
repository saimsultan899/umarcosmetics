"use client";

import { Button } from "@/components/ui/button";
import { useCreateDialogClose } from "@/components/ui/create-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { useBarcodeWedge } from "@/lib/barcode/use-barcode-wedge";
import {
  barcodesForSave,
  readProductBarcodes,
  type ProductBarcodeEntry,
} from "@/lib/barcode/product-barcodes";
import { handleEnterAsNext } from "@/lib/keyboard/enter-nav";
import {
  normalizePurchaseDiscountInput,
  purchaseDiscountPercentText,
} from "@/lib/pricing/discounts";
import { useSingleSubmit } from "@/lib/forms/single-submit";
import { offlineAwareSubmit, allocateNextProductCode } from "@/lib/offline/offline-submit";
import { getCachedRows } from "@/lib/offline/local-db";
import {
  validateProductIdentity,
  type ProductIdentityRow,
} from "@/lib/products/validate-identity";
import { PESTICIDE_GROUPS } from "@/lib/products/pesticide-groups";
import { createClient } from "@/lib/supabase/client";
import type { Product, ProductIngredient, Warehouse } from "@/lib/types/database";
import { AMOUNT_PLACEHOLDER, AMOUNT_STEP } from "@/lib/utils";
import { FlaskConical, Plus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";

const OUTER_UNIT = "Carton";
const BASE_UNIT = "Unit";
const COMMON_CROPS = [
  "Wheat",
  "Rice",
  "Cotton",
  "Maize",
  "Sugarcane",
  "Potato",
  "Vegetables",
  "Fruits",
  "Soybean",
  "Oilseeds",
];
const FORMULATIONS = [
  "EC (Emulsifiable Concentrate)",
  "WP (Wettable Powder)",
  "SC (Suspension Concentrate)",
  "SL (Soluble Liquid)",
  "WG / WDG (Water Dispersible Granule)",
  "SP (Soluble Powder)",
  "GR (Granules)",
  "FS (Flowable Concentrate)",
];

export function ProductForm({
  companyId,
  organizationId,
  warehouses,
  initial,
  pesticideEnabled = false,
  onDone,
}: {
  companyId: string;
  organizationId: string;
  warehouses: Warehouse[];
  initial?: Product | null;
  pesticideEnabled?: boolean;
  onDone?: () => void;
}) {
  const router = useRouter();
  const closeDialog = useCreateDialogClose();
  const [loading, setLoading] = useState(false);
  const singleSubmit = useSingleSubmit();
  const [error, setError] = useState<string | null>(null);
  const [autoCode, setAutoCode] = useState(!initial);
  /** Live warehouse stock (purchases/sales). Not the same as opening_qty. */
  const [onHandQty, setOnHandQty] = useState<number | null>(null);
  const [ingredientsList, setIngredientsList] = useState<string[]>(
    () => initial?.ingredients ?? [],
  );
  const [availableIngredients, setAvailableIngredients] = useState<
    ProductIngredient[]
  >([]);
  const [ingSearch, setIngSearch] = useState("");
  const [newIngAdding, setNewIngAdding] = useState(false);
  const [availableGroups, setAvailableGroups] = useState<string[]>([]);
  const [newGroupAdding, setNewGroupAdding] = useState(false);
  const [availableCrops, setAvailableCrops] = useState<string[]>([]);
  const [newCropAdding, setNewCropAdding] = useState(false);
  const [cropTypesList, setCropTypesList] = useState<string[]>(
    () => initial?.crop_types ?? [],
  );
  const [customCrop, setCustomCrop] = useState("");
  const [targetPestsText, setTargetPestsText] = useState(() =>
    (initial?.target_pests ?? []).join(", "),
  );
  const [formulation, setFormulation] = useState(
    () => initial?.formulation ?? "",
  );
  const [dosePerAcre, setDosePerAcre] = useState(
    () => initial?.dose_per_acre ?? "",
  );
  const [batchNo, setBatchNo] = useState(() => initial?.batch_no ?? "");
  const [expiryDate, setExpiryDate] = useState(
    () => initial?.expiry_date ?? "",
  );
  const [expiryAlertDays, setExpiryAlertDays] = useState(() =>
    String(initial?.expiry_alert_days ?? 30),
  );
  const [isDumped, setIsDumped] = useState(() => Boolean(initial?.is_dumped));
  const [dumpReason, setDumpReason] = useState(() => initial?.dump_reason ?? "");

  useEffect(() => {
    if (!pesticideEnabled || !companyId) return;
    let active = true;
    const supabase = createClient();
    void (async () => {
      try {
        const [ingRes, grpRes, cropRes] = await Promise.all([
          supabase
            .from("product_ingredients")
            .select("*")
            .eq("company_id", companyId)
            .eq("is_active", true)
            .order("name"),
          supabase
            .from("product_groups")
            .select("name")
            .eq("company_id", companyId)
            .eq("is_active", true)
            .order("name"),
          supabase
            .from("product_crops")
            .select("name")
            .eq("company_id", companyId)
            .eq("is_active", true)
            .order("name"),
        ]);
        if (!active) return;
        if (ingRes.data) {
          setAvailableIngredients(ingRes.data as ProductIngredient[]);
        }
        if (grpRes.data) {
          setAvailableGroups(
            (grpRes.data as Array<{ name: string }>).map((g) => g.name),
          );
        }
        if (cropRes.data) {
          setAvailableCrops(
            (cropRes.data as Array<{ name: string }>).map((c) => c.name),
          );
        }
      } catch {
        // Offline or table not ready
      }
    })();
    return () => {
      active = false;
    };
  }, [pesticideEnabled, companyId]);

  function toggleIngredient(name: string) {
    const trimmed = name.trim();
    if (!trimmed) return;
    setIngredientsList((prev) =>
      prev.some((x) => x.toLowerCase() === trimmed.toLowerCase())
        ? prev.filter((x) => x.toLowerCase() !== trimmed.toLowerCase())
        : [...prev, trimmed],
    );
  }

  async function handleQuickAddIngredient() {
    const trimmed = ingSearch.trim();
    if (!trimmed || newIngAdding) return;
    setNewIngAdding(true);
    try {
      const supabase = createClient();
      const { data, error: insErr } = await supabase
        .from("product_ingredients")
        .insert({
          organization_id: organizationId,
          company_id: companyId,
          name: trimmed,
          is_active: true,
        })
        .select("*")
        .single();
      if (!insErr && data) {
        setAvailableIngredients((prev) =>
          [...prev, data as ProductIngredient].sort((a, b) =>
            a.name.localeCompare(b.name),
          ),
        );
      }
      if (
        !ingredientsList.some((x) => x.toLowerCase() === trimmed.toLowerCase())
      ) {
        setIngredientsList((prev) => [...prev, trimmed]);
      }
      setIngSearch("");
    } catch {
      if (
        !ingredientsList.some((x) => x.toLowerCase() === trimmed.toLowerCase())
      ) {
        setIngredientsList((prev) => [...prev, trimmed]);
      }
      setIngSearch("");
    } finally {
      setNewIngAdding(false);
    }
  }

  async function handleQuickAddGroup() {
    const trimmed = form.category_group.trim();
    if (!trimmed || newGroupAdding) return;
    setNewGroupAdding(true);
    try {
      const supabase = createClient();
      const { error: insErr } = await supabase.from("product_groups").insert({
        organization_id: organizationId,
        company_id: companyId,
        name: trimmed,
        is_active: true,
      });
      if (!insErr || insErr.code === "23505") {
        setAvailableGroups((prev) =>
          prev.some((g) => g.toLowerCase() === trimmed.toLowerCase())
            ? prev
            : [...prev, trimmed].sort((a, b) => a.localeCompare(b)),
        );
      }
      set("category_group", trimmed);
    } catch {
      setAvailableGroups((prev) =>
        prev.some((g) => g.toLowerCase() === trimmed.toLowerCase())
          ? prev
          : [...prev, trimmed].sort((a, b) => a.localeCompare(b)),
      );
    } finally {
      setNewGroupAdding(false);
    }
  }

  async function handleDeleteGroup(groupName: string) {
    const trimmed = groupName.trim();
    if (!trimmed) return;
    setAvailableGroups((prev) =>
      prev.filter((g) => g.toLowerCase() !== trimmed.toLowerCase()),
    );
    if (form.category_group.trim().toLowerCase() === trimmed.toLowerCase()) {
      set("category_group", "");
    }
    try {
      const supabase = createClient();
      await supabase
        .from("product_groups")
        .delete()
        .eq("company_id", companyId)
        .ilike("name", trimmed);
    } catch {
      // Ignore network errors on cleanup
    }
  }

  async function handleDeleteCrop(cropName: string) {
    const trimmed = cropName.trim();
    if (!trimmed) return;
    setAvailableCrops((prev) =>
      prev.filter((c) => c.toLowerCase() !== trimmed.toLowerCase()),
    );
    setCropTypesList((prev) =>
      prev.filter((c) => c.toLowerCase() !== trimmed.toLowerCase()),
    );
    try {
      const supabase = createClient();
      await supabase
        .from("product_crops")
        .delete()
        .eq("company_id", companyId)
        .ilike("name", trimmed);
    } catch {
      // Ignore network errors on cleanup
    }
  }

  async function handleQuickAddCrop() {
    const trimmed = customCrop.trim();
    if (!trimmed || newCropAdding) return;
    setNewCropAdding(true);
    try {
      const supabase = createClient();
      const { error: insErr } = await supabase.from("product_crops").insert({
        organization_id: organizationId,
        company_id: companyId,
        name: trimmed,
        is_active: true,
      });
      if (!insErr || insErr.code === "23505") {
        setAvailableCrops((prev) =>
          prev.some((c) => c.toLowerCase() === trimmed.toLowerCase())
            ? prev
            : [...prev, trimmed].sort((a, b) => a.localeCompare(b)),
        );
      }
      if (!cropTypesList.some((c) => c.toLowerCase() === trimmed.toLowerCase())) {
        setCropTypesList((prev) => [...prev, trimmed]);
      }
      setCustomCrop("");
    } catch {
      if (!cropTypesList.some((c) => c.toLowerCase() === trimmed.toLowerCase())) {
        setCropTypesList((prev) => [...prev, trimmed]);
      }
      setCustomCrop("");
    } finally {
      setNewCropAdding(false);
    }
  }

  function toggleCrop(crop: string) {
    const trimmed = crop.trim();
    if (!trimmed) return;
    setCropTypesList((prev) =>
      prev.some((x) => x.toLowerCase() === trimmed.toLowerCase())
        ? prev.filter((x) => x.toLowerCase() !== trimmed.toLowerCase())
        : [...prev, trimmed],
    );
  }
  const [form, setForm] = useState({
    code: initial?.code || "",
    name_en: initial?.name_en || "",
    name_ur: initial?.name_ur || "",
    product_type: initial?.product_type || "",
    manufacturer: initial?.manufacturer || "",
    category_group: initial?.category_group || "",
    default_warehouse_id: initial?.default_warehouse_id || "",
    retail_rate: String(initial?.retail_rate ?? 0),
    purchase_rate: String(initial?.purchase_rate ?? 0),
    opening_qty: String(initial?.opening_qty ?? 0),
    reorder_level: String(initial?.reorder_level ?? 0),
    // Only show a value when a real carton pack is set (>1). 1 means unset.
    packing:
      initial?.packing != null && Number(initial.packing) > 1
        ? String(initial.packing)
        : "",
    /** Supplier/company trade discount in percent (stored as products.scheme, e.g. 5%). */
    purchase_discount: initial?.scheme
      ? purchaseDiscountPercentText(initial.scheme)
      : "",
  });

  useEffect(() => {
    if (!initial?.id || !companyId) {
      setOnHandQty(null);
      return;
    }
    let cancelled = false;
    async function loadOnHand() {
      try {
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          const { offlineStockSnapshot } = await import(
            "@/lib/offline/offline-reports"
          );
          const rows = await offlineStockSnapshot(companyId);
          const sum = rows
            .filter((r) => String(r.product_id) === String(initial!.id))
            .reduce((s, r) => s + Number(r.qty || 0), 0);
          if (!cancelled) setOnHandQty(sum);
          return;
        }
        const supabase = createClient();
        const { data } = await supabase
          .from("stock_balances")
          .select("qty")
          .eq("company_id", companyId)
          .eq("product_id", initial!.id);
        if (cancelled) return;
        const sum = (data || []).reduce(
          (s, r) => s + Number(r.qty || 0),
          0,
        );
        setOnHandQty(sum);
      } catch {
        if (!cancelled) setOnHandQty(null);
      }
    }
    void loadOnHand();
    return () => {
      cancelled = true;
    };
  }, [companyId, initial?.id]);

  const [barcodes, setBarcodes] = useState<ProductBarcodeEntry[]>(() => {
    const rows = readProductBarcodes(initial);
    return rows.length ? rows : [{ barcode: "", label: "" }];
  });

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  // A scan fills the open barcode row, or adds the next flavour / variety.
  useBarcodeWedge((code) => {
    const scanned = code.trim();
    if (!scanned) return;
    setBarcodes((rows) => {
      const exists = rows.some(
        (row) => row.barcode.trim().toLowerCase() === scanned.toLowerCase(),
      );
      if (exists) return rows;
      const next = rows.map((row) => ({ ...row }));
      const empty = next.findIndex((row) => !row.barcode.trim());
      if (empty >= 0) {
        next[empty] = { ...next[empty], barcode: scanned };
        return next;
      }
      return [...next, { barcode: scanned, label: "" }];
    });
    setError(null);
  });

  async function loadCatalog(): Promise<ProductIdentityRow[]> {
    const rows: ProductIdentityRow[] = [];
    const seen = new Set<string>();

    function push(row: ProductIdentityRow) {
      const id = String(row.id || "");
      const key = id || `code:${String(row.code || "").toLowerCase()}`;
      if (seen.has(key)) return;
      seen.add(key);
      rows.push(row);
    }

    let onlineCatalog = false;
    try {
      if (typeof navigator === "undefined" || navigator.onLine) {
        const supabase = createClient();
        const { data, error } = await supabase
          .from("products")
          .select("id, code, name_en, barcode, extra_barcodes, is_active")
          .eq("company_id", companyId)
          .eq("is_active", true)
          .limit(10000);
        if (!error) {
          onlineCatalog = true;
          for (const row of data || []) push(row);
        }
      }
    } catch {
      /* fall through to local cache */
    }

    // A deleted product can still sit in the offline cache. When the server
    // catalog loaded, that copy must not block the barcode.
    if (onlineCatalog) return rows;

    try {
      const { hasLocalSqlite, localListMaster } = await import(
        "@/lib/offline/sqlite-client"
      );
      if (hasLocalSqlite()) {
        const res = await localListMaster("products", companyId, 10000);
        for (const row of res.rows || []) {
          if (row.is_active === false || row.is_active === 0) continue;
          push({
            id: row.id ? String(row.id) : null,
            code: row.code ? String(row.code) : null,
            name_en: row.name_en ? String(row.name_en) : null,
            barcode: row.barcode ? String(row.barcode) : null,
            extra_barcodes: row.extra_barcodes,
            is_active: row.is_active !== false && row.is_active !== 0,
          });
        }
      }
    } catch {
      /* ignore */
    }

    try {
      const cached = await getCachedRows("products", companyId);
      for (const row of cached) {
        if (
          row.is_active === false ||
          row.is_active === 0 ||
          row.is_active === "0" ||
          row.is_active === "false"
        ) {
          continue;
        }
        push({
          id: row.id ? String(row.id) : null,
          code: row.code ? String(row.code) : null,
          name_en: row.name_en ? String(row.name_en) : null,
          barcode: row.barcode ? String(row.barcode) : null,
          extra_barcodes: (row as { extra_barcodes?: unknown }).extra_barcodes,
          is_active: true,
        });
      }
    } catch {
      /* ignore */
    }

    return rows;
  }

  async function checkIdentity(code: string, rows = barcodes) {
    const catalog = await loadCatalog();
    return validateProductIdentity({
      code,
      barcodes: rows.map((row) => row.barcode),
      productId: initial?.id,
      catalog,
    });
  }

  useEffect(() => {
    if (initial) return;
    let cancelled = false;
    (async () => {
      try {
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          const code = await allocateNextProductCode(companyId);
          if (!cancelled) {
            setForm((f) => ({ ...f, code: f.code || code }));
            setAutoCode(true);
          }
          return;
        }
        const supabase = createClient();
        const result = await Promise.race([
          supabase.rpc("peek_next_product_code", { p_company_id: companyId }),
          new Promise<null>((r) => setTimeout(() => r(null), 3000)),
        ]);
        const data =
          result && typeof result === "object" && "data" in result
            ? (result as { data: unknown }).data
            : null;
        if (!cancelled && data) {
          setForm((f) => ({ ...f, code: String(data) }));
          setAutoCode(true);
        } else if (!cancelled) {
          const code = await allocateNextProductCode(companyId);
          if (!cancelled) {
            setForm((f) => ({ ...f, code: f.code || code }));
            setAutoCode(true);
          }
        }
      } catch {
        if (!cancelled) {
          const code = await allocateNextProductCode(companyId);
          if (!cancelled) {
            setForm((f) => ({ ...f, code: f.code || code }));
            setAutoCode(true);
          }
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [companyId, initial]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    await singleSubmit(async () => {
    setLoading(true);
    setError(null);
    const supabase = createClient();

    let code = form.code.trim();
    if (!initial && autoCode && !code) {
      try {
        const { data: allocated } = await supabase.rpc(
          "next_product_code",
          { p_company_id: companyId },
        );
        if (allocated) {
          code = String(allocated);
          setForm((f) => ({ ...f, code }));
        }
      } catch {
        code = await allocateNextProductCode(companyId);
        setForm((f) => ({ ...f, code }));
      }
    }

    if (!code) {
      code = await allocateNextProductCode(companyId);
    }

    const identityError = await checkIdentity(code, barcodes);
    if (identityError) {
      setLoading(false);
      setError(identityError);
      return;
    }

    const openingQty = Number(form.opening_qty || 0);
    if (openingQty !== 0 && !form.default_warehouse_id) {
      setLoading(false);
      setError("Select a company when opening quantity is not zero.");
      return;
    }

    const tradePrice = Number(form.retail_rate || 0);
    // Empty packing = unset. Store 1 so stock math stays 1:1 (no carton conversion).
    const packingRaw = form.packing.trim() ? Number(form.packing) : 1;
    if (form.packing.trim() && (!Number.isFinite(packingRaw) || packingRaw < 1)) {
      setLoading(false);
      setError("Units per carton must be a whole number of 1 or more.");
      return;
    }
    const packing = Math.max(1, Math.floor(packingRaw));

    const normalizedDiscount = normalizePurchaseDiscountInput(form.purchase_discount);
    if (form.purchase_discount.trim() && !normalizedDiscount) {
      setLoading(false);
      setError("Purchase discount must be between 0 and 100%.");
      return;
    }

    const savedBarcodes = barcodesForSave(barcodes);
    const payload: Record<string, unknown> = {
      organization_id: organizationId,
      company_id: companyId,
      code,
      name_en: form.name_en.trim(),
      name_ur: form.name_ur.trim() || null,
      product_type: form.product_type.trim() || null,
      manufacturer: form.manufacturer.trim() || null,
      category_group: form.category_group.trim() || null,
      barcode: savedBarcodes.barcode,
      extra_barcodes: savedBarcodes.extra_barcodes,
      default_warehouse_id: form.default_warehouse_id || null,
      retail_rate: tradePrice,
      purchase_rate: Number(form.purchase_rate || 0),
      wholesale_rate: Number(initial?.wholesale_rate ?? 0),
      sale_rate: tradePrice,
      opening_qty: openingQty,
      opening_rate: Number(initial?.opening_rate ?? 0),
      reorder_level: Math.max(0, Number(form.reorder_level || 0)),
      packing,
      unit_type: packing > 1 ? OUTER_UNIT : BASE_UNIT,
      base_unit: BASE_UNIT,
      scheme: normalizedDiscount,
    };

    if (initial) {
      payload.id = initial.id;
    }

    const parsedPests = targetPestsText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const pesticidePayload = pesticideEnabled
      ? {
          ingredients: ingredientsList,
          crop_types: cropTypesList,
          target_pests: parsedPests,
          formulation: formulation.trim() || null,
          dose_per_acre: dosePerAcre.trim() || null,
          batch_no: batchNo.trim() || null,
          expiry_date: expiryDate || null,
          expiry_alert_days: Math.max(1, Number(expiryAlertDays || 30)),
        }
      : {};

    try {
      const res = await offlineAwareSubmit({
        mutationType: initial ? "product_update" : "product_create",
        companyId,
        organizationId,
        cacheStore: "products",
        cacheRecord: {
          ...payload,
          ...pesticidePayload,
          is_dumped: isDumped,
          dump_reason: isDumped ? dumpReason.trim() || null : null,
          dumped_at: isDumped ? initial?.dumped_at || new Date().toISOString() : null,
        },
        payload,
      });

      if (res.source === "server" && res.id) {
        const dumpPatch = {
          is_dumped: isDumped,
          dump_reason: isDumped ? dumpReason.trim() || null : null,
          dumped_at: isDumped
            ? initial?.dumped_at || new Date().toISOString()
            : null,
        };
        const supabase = createClient();
        const { error: extraErr } = await supabase
          .from("products")
          .update({ ...pesticidePayload, ...dumpPatch })
          .eq("id", res.id);
        if (extraErr) throw extraErr;

        if (pesticideEnabled) {
          const persistTasks: PromiseLike<unknown>[] = [];
          const customGrp = form.category_group.trim();
          if (
            customGrp &&
            ![...PESTICIDE_GROUPS, ...availableGroups].some(
              (g) => g.toLowerCase() === customGrp.toLowerCase(),
            )
          ) {
            persistTasks.push(
              supabase.from("product_groups").insert({
                organization_id: organizationId,
                company_id: companyId,
                name: customGrp,
                is_active: true,
              }),
            );
          }
          for (const crop of cropTypesList) {
            const cTrim = crop.trim();
            if (
              cTrim &&
              ![...COMMON_CROPS, ...availableCrops].some(
                (c) => c.toLowerCase() === cTrim.toLowerCase(),
              )
            ) {
              persistTasks.push(
                supabase.from("product_crops").insert({
                  organization_id: organizationId,
                  company_id: companyId,
                  name: cTrim,
                  is_active: true,
                }),
              );
            }
          }
          if (persistTasks.length > 0) {
            await Promise.allSettled(persistTasks);
          }
        }
      }

      setLoading(false);
      onDone?.();
      closeDialog?.();
      router.refresh();
    } catch (err: unknown) {
      setLoading(false);
      setError(err instanceof Error ? err.message : String(err));
    }
    });
  }

  return (
    <form
      onSubmit={onSubmit}
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
      data-enter-root
      onKeyDown={(e) => handleEnterAsNext(e)}
    >
      <div>
        <Label>Code (auto serial)</Label>
        <Input
          value={form.code}
          onChange={(e) => {
            setAutoCode(false);
            set("code", e.target.value);
            if (error) setError(null);
          }}
          onBlur={async () => {
            if (initial || !form.code.trim()) return;
            const msg = await checkIdentity(form.code, barcodes);
            if (msg) setError(msg);
          }}
          required
          readOnly={!!initial}
          className={initial ? "bg-[var(--surface-2)]" : undefined}
        />
        {!initial ? (
          <p className="mt-1 text-[11px] text-[var(--muted)]">
            {autoCode
              ? "Next serial reserved on save. Edit to override."
              : "Manual code — auto serial off for this entry."}
          </p>
        ) : null}
      </div>
      <div className="sm:col-span-2">
        <Label>Name (English)</Label>
        <Input value={form.name_en} onChange={(e) => set("name_en", e.target.value)} required />
      </div>
      <div className="sm:col-span-2 lg:col-span-3 space-y-2">
        <Label>Barcodes</Label>
        <p className="text-[11px] text-[var(--muted)]">
          Scan one barcode, then add another for a different flavour or variety.
          They stay on this same product and the same stock.
        </p>
        {barcodes.map((row, index) => (
          <div key={index} className="flex flex-wrap items-center gap-2">
            <Input
              className="min-w-[12rem] flex-1"
              value={row.barcode}
              onChange={(e) => {
                const value = e.target.value;
                setBarcodes((rows) =>
                  rows.map((item, i) => (i === index ? { ...item, barcode: value } : item)),
                );
                if (error) setError(null);
              }}
              onBlur={async () => {
                if (!row.barcode.trim()) return;
                const code = form.code.trim() || initial?.code || "";
                if (!code) return;
                const msg = await checkIdentity(code, barcodes);
                if (msg) setError(msg);
              }}
              placeholder={index === 0 ? "Scan or type barcode" : "Scan another barcode"}
              autoComplete="off"
              inputMode="text"
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setBarcodes((rows) => {
                  if (rows.length === 1) return [{ barcode: "", label: "" }];
                  return rows.filter((_, i) => i !== index);
                });
                if (error) setError(null);
              }}
            >
              Remove
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => setBarcodes((rows) => [...rows, { barcode: "", label: "" }])}
        >
          Add another barcode
        </Button>
      </div>
      <div>
        <Label>Urdu name</Label>
        <Input value={form.name_ur} onChange={(e) => set("name_ur", e.target.value)} dir="rtl" />
      </div>
      <div>
        <Label>Type</Label>
        <Input value={form.product_type} onChange={(e) => set("product_type", e.target.value)} placeholder="HAIR COLOUR" />
      </div>
      <div>
        <Label>Manufacturer</Label>
        <Input value={form.manufacturer} onChange={(e) => set("manufacturer", e.target.value)} placeholder="KEUNE" />
      </div>
      {!pesticideEnabled ? (
        <div>
          <Label>Group / Category</Label>
          <Input value={form.category_group} onChange={(e) => set("category_group", e.target.value)} />
        </div>
      ) : null}
      <div>
        <Label>Company</Label>
        <Select
          value={form.default_warehouse_id}
          onChange={(e) => set("default_warehouse_id", e.target.value)}
        >
          <option value="">Select company</option>
          {warehouses.map((w) => (
            <option key={w.id} value={w.id}>{w.name}</option>
          ))}
        </Select>
      </div>
      <div>
        <Label>Trade price</Label>
        <Input
          type="number"
          step={AMOUNT_STEP}
          placeholder={AMOUNT_PLACEHOLDER}
          value={form.retail_rate}
          onChange={(e) => set("retail_rate", e.target.value)}
        />
      </div>
      <div>
        <Label>Purchase rate</Label>
        <Input
          type="number"
          step={AMOUNT_STEP}
          placeholder={AMOUNT_PLACEHOLDER}
          value={form.purchase_rate}
          onChange={(e) => set("purchase_rate", e.target.value)}
        />
      </div>
      {initial?.id ? (
        <div>
          <Label>On hand (live stock)</Label>
          <Input
            readOnly
            disabled
            value={
              onHandQty == null
                ? "…"
                : String(Math.round(onHandQty * 1000) / 1000)
            }
          />
          <p className="mt-1 text-[11px] text-[var(--muted)]">
            Updated by purchase / sale. Not the Opening field below.
          </p>
        </div>
      ) : null}
      <div>
        <Label>Opening qty (base units)</Label>
        <Input
          type="number"
          step="1"
          placeholder=""
          value={form.opening_qty}
          onChange={(e) => set("opening_qty", e.target.value)}
        />
        <p className="mt-1 text-[11px] text-[var(--muted)]">
          Starting stock only. Do not change this to fix purchase qty — use a
          purchase invoice instead.
        </p>
      </div>
      <div>
        <Label>Outer unit type</Label>
        <Input value={OUTER_UNIT} readOnly disabled />
      </div>
      <div>
        <Label>Base unit (stock)</Label>
        <Input value={BASE_UNIT} readOnly disabled />
      </div>
      <div>
        <Label>Units per carton</Label>
        <Input
          type="number"
          min="1"
          step="1"
          placeholder=""
          value={form.packing}
          onChange={(e) => set("packing", e.target.value)}
        />
      </div>
      <div>
        <Label>Purchase discount %</Label>
        <Input
          type="number"
          min="0"
          max="100"
          step={AMOUNT_STEP}
          value={form.purchase_discount}
          onChange={(e) => set("purchase_discount", e.target.value)}
          placeholder={AMOUNT_PLACEHOLDER}
        />
      </div>
      <div>
        <Label>Reorder level (min stock)</Label>
        <Input
          type="number"
          min="0"
          step="1"
          value={form.reorder_level}
          onChange={(e) => set("reorder_level", e.target.value)}
          placeholder="0"
        />
      </div>

      {pesticideEnabled ? (
        <div className="sm:col-span-2 lg:col-span-3 space-y-4 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
          <div className="flex items-center gap-2 border-b border-emerald-200/80 pb-2">
            <FlaskConical className="h-4 w-4 text-emerald-700" />
            <span className="text-xs font-semibold uppercase tracking-wider text-emerald-900">
              Pesticide / Agro Details
            </span>
          </div>

          <div className="space-y-2">
            <Label>Pesticide Group (e.g. Insecticide, Weedicide, Fungicide)</Label>
            <div className="flex flex-wrap gap-1.5">
              {Array.from(
                new Map(
                  [...PESTICIDE_GROUPS, ...availableGroups].map((g) => [
                    g.trim().toLowerCase(),
                    g.trim(),
                  ]),
                ).values(),
              ).map((grp) => {
                const selected =
                  form.category_group.trim().toLowerCase() === grp.toLowerCase();
                const isCustom = !PESTICIDE_GROUPS.some(
                  (g) => g.toLowerCase() === grp.toLowerCase(),
                );
                return (
                  <span
                    key={grp}
                    className={
                      selected
                        ? "inline-flex items-center gap-1 rounded-full bg-sky-700 px-2.5 py-1 text-xs font-medium text-white"
                        : "inline-flex items-center gap-1 rounded-full border border-sky-300 bg-white px-2.5 py-1 text-xs font-medium text-sky-900 hover:bg-sky-50"
                    }
                  >
                    <button
                      type="button"
                      onClick={() => set("category_group", selected ? "" : grp)}
                    >
                      {grp}
                    </button>
                    {isCustom ? (
                      <button
                        type="button"
                        onClick={() => void handleDeleteGroup(grp)}
                        className={
                          selected
                            ? "rounded-full p-0.5 hover:bg-sky-800"
                            : "rounded-full p-0.5 text-sky-600 hover:bg-sky-100 hover:text-rose-600"
                        }
                        title={`Delete custom group ${grp}`}
                        aria-label={`Delete custom group ${grp}`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    ) : null}
                  </span>
                );
              })}
            </div>
            <div className="flex gap-2">
              <Input
                value={form.category_group}
                onChange={(e) => set("category_group", e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    form.category_group.trim() &&
                    ![...PESTICIDE_GROUPS, ...availableGroups].some(
                      (g) =>
                        g.toLowerCase() ===
                        form.category_group.trim().toLowerCase(),
                    )
                  ) {
                    e.preventDefault();
                    void handleQuickAddGroup();
                  }
                }}
                placeholder="Or type custom group..."
              />
              {form.category_group.trim() &&
              ![...PESTICIDE_GROUPS, ...availableGroups].some(
                (g) =>
                  g.toLowerCase() === form.category_group.trim().toLowerCase(),
              ) ? (
                <Button
                  type="button"
                  variant="secondary"
                  loading={newGroupAdding}
                  onClick={() => void handleQuickAddGroup()}
                >
                  <Plus className="mr-1 h-3.5 w-3.5" />
                  Add
                </Button>
              ) : null}
            </div>
          </div>

          <div className="space-y-2">
            <Label>Active Ingredients (Multi-select)</Label>
            {ingredientsList.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {ingredientsList.map((ing) => (
                  <span
                    key={ing}
                    className="inline-flex items-center gap-1 rounded-full bg-emerald-700 px-2.5 py-0.5 text-xs font-medium text-white"
                  >
                    {ing}
                    <button
                      type="button"
                      onClick={() => toggleIngredient(ing)}
                      className="rounded-full p-0.5 hover:bg-emerald-800"
                      aria-label={`Remove ${ing}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            ) : null}

            <div className="flex gap-2">
              <Input
                value={ingSearch}
                onChange={(e) => setIngSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleQuickAddIngredient();
                  }
                }}
                placeholder="Search or type new active ingredient (e.g. Imidacloprid)..."
              />
              {ingSearch.trim() &&
              !availableIngredients.some(
                (i) => i.name.toLowerCase() === ingSearch.trim().toLowerCase(),
              ) ? (
                <Button
                  type="button"
                  variant="secondary"
                  loading={newIngAdding}
                  onClick={() => void handleQuickAddIngredient()}
                >
                  <Plus className="mr-1 h-3.5 w-3.5" />
                  Add
                </Button>
              ) : null}
            </div>

            {availableIngredients.length > 0 ? (
              <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto rounded-lg border border-emerald-200/80 bg-white p-2">
                {availableIngredients
                  .filter((i) => {
                    const q = ingSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      i.name.toLowerCase().includes(q) ||
                      (i.concentration || "").toLowerCase().includes(q)
                    );
                  })
                  .map((i) => {
                    const selected = ingredientsList.some(
                      (x) => x.toLowerCase() === i.name.toLowerCase(),
                    );
                    return (
                      <button
                        key={i.id}
                        type="button"
                        onClick={() => toggleIngredient(i.name)}
                        className={
                          selected
                            ? "rounded-full border border-emerald-700 bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-900"
                            : "rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs text-slate-700 hover:border-emerald-400 hover:bg-emerald-50"
                        }
                      >
                        {selected ? "✓ " : "+ "}
                        {i.name}
                      </button>
                    );
                  })}
              </div>
            ) : (
              <p className="text-xs text-[var(--muted)]">
                No saved ingredients yet. Type an ingredient name and click Add.
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label>Crop Types</Label>
            <div className="flex flex-wrap gap-1.5">
              {Array.from(
                new Map(
                  [...COMMON_CROPS, ...availableCrops, ...cropTypesList].map(
                    (c) => [c.trim().toLowerCase(), c.trim()],
                  ),
                ).values(),
              ).map(
                (crop) => {
                  const selected = cropTypesList.some(
                    (c) => c.toLowerCase() === crop.toLowerCase(),
                  );
                  const isCustom = !COMMON_CROPS.some(
                    (c) => c.toLowerCase() === crop.toLowerCase(),
                  );
                  return (
                    <span
                      key={crop}
                      className={
                        selected
                          ? "inline-flex items-center gap-1 rounded-full border border-amber-700 bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900"
                          : "inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-xs text-slate-700 hover:border-amber-400"
                      }
                    >
                      <button
                        type="button"
                        onClick={() => toggleCrop(crop)}
                      >
                        {selected ? "✓ " : ""}
                        {crop}
                      </button>
                      {isCustom ? (
                        <button
                          type="button"
                          onClick={() => void handleDeleteCrop(crop)}
                          className="rounded-full p-0.5 text-slate-500 hover:bg-amber-200/70 hover:text-rose-600"
                          title={`Delete custom crop ${crop}`}
                          aria-label={`Delete custom crop ${crop}`}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      ) : null}
                    </span>
                  );
                },
              )}
            </div>
            <div className="flex gap-2">
              <Input
                value={customCrop}
                onChange={(e) => setCustomCrop(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && customCrop.trim()) {
                    e.preventDefault();
                    void handleQuickAddCrop();
                  }
                }}
                placeholder="Add custom crop (e.g. Mango, Citrus)..."
              />
              {customCrop.trim() ? (
                <Button
                  type="button"
                  variant="secondary"
                  loading={newCropAdding}
                  onClick={() => void handleQuickAddCrop()}
                >
                  <Plus className="mr-1 h-3.5 w-3.5" />
                  Add
                </Button>
              ) : null}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <Label>Formulation</Label>
              <Select
                value={formulation}
                onChange={(e) => setFormulation(e.target.value)}
              >
                <option value="">Select formulation…</option>
                {FORMULATIONS.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Dose / Acre</Label>
              <Input
                value={dosePerAcre}
                onChange={(e) => setDosePerAcre(e.target.value)}
                placeholder="e.g. 250 ml / acre"
              />
            </div>
            <div>
              <Label>Target Pests (comma-separated)</Label>
              <Input
                value={targetPestsText}
                onChange={(e) => setTargetPestsText(e.target.value)}
                placeholder="e.g. Aphids, Whitefly, Bollworm"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <Label>Batch / Lot #</Label>
              <Input
                value={batchNo}
                onChange={(e) => setBatchNo(e.target.value)}
                placeholder="e.g. B-2026-04"
              />
            </div>
            <div>
              <Label>Expiry Date</Label>
              <Input
                type="date"
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
              />
            </div>
            <div>
              <Label>Near-Expiry Alert (days)</Label>
              <Input
                type="number"
                min="1"
                step="1"
                value={expiryAlertDays}
                onChange={(e) => setExpiryAlertDays(e.target.value)}
                placeholder="30"
              />
            </div>
          </div>
        </div>
      ) : null}

      <div className="sm:col-span-2 lg:col-span-3 rounded-xl border border-amber-200/80 bg-amber-50/40 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-[var(--ink)]">
            <input
              type="checkbox"
              checked={isDumped}
              onChange={(e) => setIsDumped(e.target.checked)}
              className="h-4 w-4 rounded border-[var(--border)] accent-amber-600"
            />
            <span>Dump / Disable from sale (Hold temporarily)</span>
          </label>
          <span className="text-xs text-[var(--muted)]">
            Dumped products stay in stock/catalog but cannot be sold until re-enabled.
          </span>
        </div>
        {isDumped ? (
          <div className="mt-2">
            <Label>Hold / Dump reason (optional)</Label>
            <Input
              value={dumpReason}
              onChange={(e) => setDumpReason(e.target.value)}
              placeholder="e.g. Damaged batch, Quality check, Off-season hold"
            />
          </div>
        ) : null}
      </div>

      {error ? (
        <p className="sm:col-span-2 lg:col-span-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {error}
        </p>
      ) : null}

      <div className="sm:col-span-2 lg:col-span-3">
        <Button type="submit" loading={loading}>
          {loading ? "Saving..." : initial ? "Update product" : "Save product"}
        </Button>
      </div>
    </form>
  );
}
