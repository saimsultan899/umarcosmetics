"use client";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { focusField } from "@/lib/keyboard/enter-nav";
import { bumpListStatsRevision } from "@/lib/list-stats-revision";
import { createClient } from "@/lib/supabase/client";
import { fetchAllPages } from "@/lib/supabase/fetch-all-pages";
import type { Product, ProductBatch, Warehouse } from "@/lib/types/database";
import { AMOUNT_PLACEHOLDER, AMOUNT_STEP, formatNumber, formatPkr } from "@/lib/utils";
import { Layers, Plus, Search, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

type BatchDraft = {
  key: string;
  qty: string;
  batch_no: string;
  expiry_date: string;
};

type ProductDraft = {
  product: Product;
  warehouse_id: string;
  purchase_rate: string;
  retail_rate: string;
  batches: BatchDraft[];
  dirty: boolean;
};

function newBatchDraft(qty = "", batch_no = "", expiry_date = ""): BatchDraft {
  return {
    key: crypto.randomUUID(),
    qty,
    batch_no,
    expiry_date,
  };
}

export function BulkOpeningStockButton({
  companyId,
  warehouses,
  onSaved,
}: {
  companyId: string;
  warehouses: Warehouse[];
  onSaved?: () => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={() => setOpen(true)}
      >
        <Layers className="h-4 w-4 text-emerald-700" />
        Opening stock
      </Button>
      <BulkOpeningStockDialog
        open={open}
        onClose={() => setOpen(false)}
        companyId={companyId}
        warehouses={warehouses}
        onSaved={() => {
          setOpen(false);
          onSaved?.();
        }}
      />
    </>
  );
}

export function BulkOpeningStockDialog({
  open,
  onClose,
  companyId,
  warehouses,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  companyId: string;
  warehouses: Warehouse[];
  onSaved?: () => void;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [warehouseFilter, setWarehouseFilter] = useState("");
  const [onlyWithStock, setOnlyWithStock] = useState(false);
  const [drafts, setDrafts] = useState<ProductDraft[]>([]);

  const loadData = useCallback(async () => {
    if (!open || !companyId) return;
    setLoading(true);
    setError(null);
    try {
      const supabase = createClient();
      const [products, batches] = await Promise.all([
        fetchAllPages<Product>((from, to) =>
          supabase
            .from("products")
            .select("*")
            .eq("company_id", companyId)
            .eq("is_active", true)
            .order("code")
            .order("id")
            .range(from, to),
        ),
        fetchAllPages<ProductBatch>((from, to) =>
          supabase
            .from("product_batches")
            .select("*")
            .eq("company_id", companyId)
            .eq("source", "opening")
            .order("sort_order")
            .order("id")
            .range(from, to),
        ).catch(() => [] as ProductBatch[]),
      ]);

      const batchesByProduct = new Map<string, ProductBatch[]>();
      for (const b of batches) {
        const list = batchesByProduct.get(b.product_id) || [];
        list.push(b);
        batchesByProduct.set(b.product_id, list);
      }

      const nextDrafts: ProductDraft[] = products.map((p) => {
        const existing = batchesByProduct.get(p.id) || [];
        let batchDrafts: BatchDraft[];
        if (existing.length > 0) {
          batchDrafts = existing.map((b) =>
            newBatchDraft(
              Number(b.opening_qty || 0) > 0 ? String(b.opening_qty) : "",
              b.batch_no || "",
              b.expiry_date || "",
            ),
          );
        } else {
          batchDrafts = [
            newBatchDraft(
              Number(p.opening_qty || 0) > 0 ? String(p.opening_qty) : "",
              p.batch_no || "",
              p.expiry_date || "",
            ),
          ];
        }
        return {
          product: p,
          warehouse_id: p.default_warehouse_id || warehouses[0]?.id || "",
          purchase_rate: String(p.purchase_rate ?? 0),
          retail_rate: String(p.retail_rate ?? 0),
          batches: batchDrafts,
          dirty: false,
        };
      });

      setDrafts(nextDrafts);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not load products.",
      );
    } finally {
      setLoading(false);
    }
  }, [open, companyId, warehouses]);

  useEffect(() => {
    if (open) void loadData();
  }, [open, loadData]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return drafts.filter((d) => {
      if (warehouseFilter && d.warehouse_id !== warehouseFilter) return false;
      if (onlyWithStock) {
        const sum = d.batches.reduce(
          (s, b) => s + Math.max(0, Number(b.qty || 0)),
          0,
        );
        if (sum <= 0) return false;
      }
      if (!q) return true;
      const hay = [
        d.product.code,
        d.product.name_en,
        d.product.category_group || "",
        ...(d.product.ingredients || []),
        ...d.batches.map((b) => b.batch_no),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [drafts, search, warehouseFilter, onlyWithStock]);

  const totals = useMemo(() => {
    let totalQty = 0;
    let purchaseValue = 0;
    let saleValue = 0;
    let dirtyCount = 0;
    for (const d of drafts) {
      if (d.dirty) dirtyCount += 1;
      const qty = d.batches.reduce(
        (s, b) => s + Math.max(0, Number(b.qty || 0)),
        0,
      );
      totalQty += qty;
      purchaseValue += qty * Math.max(0, Number(d.purchase_rate || 0));
      saleValue += qty * Math.max(0, Number(d.retail_rate || 0));
    }
    return { totalQty, purchaseValue, saleValue, dirtyCount };
  }, [drafts]);

  function updateProductDraft(
    productId: string,
    updater: (prev: ProductDraft) => ProductDraft,
  ) {
    setDrafts((prev) =>
      prev.map((d) =>
        d.product.id === productId ? updater({ ...d, dirty: true }) : d,
      ),
    );
  }

  function addBatchRow(productId: string) {
    updateProductDraft(productId, (d) => ({
      ...d,
      batches: [...d.batches, newBatchDraft()],
    }));
  }

  function removeBatchRow(productId: string, batchKey: string) {
    updateProductDraft(productId, (d) => {
      const remaining = d.batches.filter((b) => b.key !== batchKey);
      return {
        ...d,
        batches: remaining.length ? remaining : [newBatchDraft()],
      };
    });
  }

  function updateBatchField(
    productId: string,
    batchKey: string,
    field: "qty" | "batch_no" | "expiry_date",
    value: string,
  ) {
    updateProductDraft(productId, (d) => ({
      ...d,
      batches: d.batches.map((b) =>
        b.key === batchKey ? { ...b, [field]: value } : b,
      ),
    }));
  }

  async function handleSaveAll() {
    const dirtyItems = drafts.filter((d) => d.dirty);
    if (!dirtyItems.length) {
      onSaved?.();
      return;
    }

    for (const d of dirtyItems) {
      const totalQty = d.batches.reduce(
        (s, b) => s + Math.max(0, Number(b.qty || 0)),
        0,
      );
      if (totalQty > 0 && !d.warehouse_id) {
        setError(
          `Select a company/warehouse for ${d.product.code} — ${d.product.name_en}.`,
        );
        return;
      }
    }

    setSaving(true);
    setError(null);
    try {
      const supabase = createClient();
      const { error: rpcErr } = await supabase.rpc(
        "save_opening_stock_batches",
        {
          p_payload: {
            company_id: companyId,
            items: dirtyItems.map((d) => ({
              product_id: d.product.id,
              warehouse_id: d.warehouse_id || null,
              purchase_rate: Number(d.purchase_rate || 0),
              retail_rate: Number(d.retail_rate || 0),
              batches: d.batches.map((b) => ({
                qty: Number(b.qty || 0),
                batch_no: b.batch_no.trim() || null,
                expiry_date: b.expiry_date || null,
              })),
            })),
          },
        },
      );
      if (rpcErr) throw new Error(rpcErr.message);

      bumpListStatsRevision();
      router.refresh();
      onSaved?.();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not save opening stock.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Opening stock, batches & expiry"
      description="Enter opening stock for all products in one place. Split a product into multiple rows if it has different Batch # or Expiry dates."
      className="max-w-[98vw] sm:max-w-6xl lg:max-w-7xl xl:max-w-[1400px] w-full"
    >
      <div className="space-y-4">
        <div className="grid gap-3 rounded-xl border border-[var(--border)] bg-[var(--paper)]/60 p-3 sm:grid-cols-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
              Products
            </p>
            <p className="text-lg font-semibold tabular-nums text-[var(--ink)]">
              {formatNumber(drafts.length, 0)}
              {totals.dirtyCount > 0 ? (
                <span className="ml-2 text-xs font-medium text-emerald-700">
                  ({totals.dirtyCount} edited)
                </span>
              ) : null}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
              Total opening qty
            </p>
            <p className="text-lg font-semibold tabular-nums text-[var(--ink)]">
              {formatNumber(totals.totalQty, 2)}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
              Stock value (Purchase rate)
            </p>
            <p className="text-lg font-semibold tabular-nums text-emerald-700">
              {formatPkr(totals.purchaseValue)}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
              Stock value (Sale rate)
            </p>
            <p className="text-lg font-semibold tabular-nums text-[var(--ink)]">
              {formatPkr(totals.saleValue)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[14rem] flex-1">
            <Label>Search product or batch</Label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-[var(--muted)]" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Code, name, ingredient, or batch..."
                className="pl-8"
              />
            </div>
          </div>
          <div className="w-52">
            <Label>Company / warehouse</Label>
            <Select
              value={warehouseFilter}
              onChange={(e) => setWarehouseFilter(e.target.value)}
              options={[
                { value: "", label: "All companies" },
                ...warehouses.map((w) => ({ value: w.id, label: w.name })),
              ]}
            />
          </div>
          <label className="flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-[var(--border)] bg-white px-3 text-sm text-[var(--ink)]">
            <input
              type="checkbox"
              checked={onlyWithStock}
              onChange={(e) => setOnlyWithStock(e.target.checked)}
              className="h-4 w-4 accent-[var(--brand)]"
            />
            <span>With opening qty only</span>
          </label>
        </div>

        {error ? (
          <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
            {error}
          </p>
        ) : null}

        <div className="max-h-[58vh] overflow-auto rounded-xl border border-[var(--border)] bg-white">
          <table className="w-full min-w-[980px] border-collapse text-sm">
            <thead className="sticky top-0 z-20 bg-slate-100 text-left text-xs uppercase tracking-wide text-slate-600 shadow-[0_1px_0_0_var(--border)]">
              <tr className="bg-slate-100">
                <th className="bg-slate-100 px-3 py-2.5">Code & Product</th>
                <th className="w-40 bg-slate-100 px-2 py-2.5">Company</th>
                <th className="w-28 bg-slate-100 px-2 py-2.5">Purchase rate</th>
                <th className="w-28 bg-slate-100 px-2 py-2.5">Sale rate</th>
                <th className="bg-slate-100 px-2 py-2.5">
                  Batches (Qty · Batch # · Expiry date)
                </th>
                <th className="w-28 bg-slate-100 px-3 py-2.5 text-right">Stock value</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td
                    colSpan={6}
                    className="py-10 text-center text-sm text-[var(--muted)]"
                  >
                    Loading products and batches…
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="py-10 text-center text-sm text-[var(--muted)]"
                  >
                    No products match the current filter.
                  </td>
                </tr>
              ) : (
                filtered.map((d) => {
                  const rowQty = d.batches.reduce(
                    (s, b) => s + Math.max(0, Number(b.qty || 0)),
                    0,
                  );
                  const rowPurVal =
                    rowQty * Math.max(0, Number(d.purchase_rate || 0));
                  return (
                    <tr
                      key={d.product.id}
                      className={
                        d.dirty
                          ? "border-t border-[var(--border)] bg-emerald-50/35 align-top"
                          : "border-t border-[var(--border)] align-top"
                      }
                    >
                      <td className="px-3 py-2.5">
                        <div className="font-mono text-xs font-semibold text-[var(--muted)]">
                          {d.product.code}
                        </div>
                        <div className="font-medium text-[var(--ink)]">
                          {d.product.name_en}
                        </div>
                        {d.product.category_group ? (
                          <span className="mt-0.5 inline-block rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-800 ring-1 ring-sky-200">
                            {d.product.category_group}
                          </span>
                        ) : null}
                        {d.batches.length > 1 ? (
                          <div className="mt-0.5 text-[11px] font-semibold text-emerald-700">
                            Total: {formatNumber(rowQty, 2)} ({d.batches.length}{" "}
                            batches)
                          </div>
                        ) : null}
                      </td>
                      <td className="px-2 py-2.5">
                        <Select
                          size="sm"
                          value={d.warehouse_id}
                          onChange={(e) =>
                            updateProductDraft(d.product.id, (prev) => ({
                              ...prev,
                              warehouse_id: e.target.value,
                            }))
                          }
                          options={[
                            { value: "", label: "Select" },
                            ...warehouses.map((w) => ({
                              value: w.id,
                              label: w.name,
                            })),
                          ]}
                        />
                      </td>
                      <td className="px-2 py-2.5">
                        <Input
                          type="number"
                          min="0"
                          step={AMOUNT_STEP}
                          placeholder={AMOUNT_PLACEHOLDER}
                          value={d.purchase_rate}
                          onChange={(e) =>
                            updateProductDraft(d.product.id, (prev) => ({
                              ...prev,
                              purchase_rate: e.target.value,
                            }))
                          }
                          className="h-8 px-2 text-sm tabular-nums"
                        />
                      </td>
                      <td className="px-2 py-2.5">
                        <Input
                          type="number"
                          min="0"
                          step={AMOUNT_STEP}
                          placeholder={AMOUNT_PLACEHOLDER}
                          value={d.retail_rate}
                          onChange={(e) =>
                            updateProductDraft(d.product.id, (prev) => ({
                              ...prev,
                              retail_rate: e.target.value,
                            }))
                          }
                          className="h-8 px-2 text-sm tabular-nums"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <div className="space-y-1.5">
                          {d.batches.map((b, bIdx) => (
                            <div
                              key={b.key}
                              className="flex flex-wrap items-center gap-1.5"
                            >
                              <Input
                                type="number"
                                min="0"
                                step="any"
                                placeholder="Qty"
                                value={b.qty}
                                onChange={(e) =>
                                  updateBatchField(
                                    d.product.id,
                                    b.key,
                                    "qty",
                                    e.target.value,
                                  )
                                }
                                onKeyDown={(e) => {
                                  if (e.key !== "Enter") return;
                                  e.preventDefault();
                                  const next = e.currentTarget
                                    .parentElement?.querySelector<HTMLInputElement>(
                                      '[data-batch-no="1"]',
                                    );
                                  if (next) focusField(next);
                                }}
                                className="h-8 w-24 px-2 text-sm tabular-nums"
                                aria-label="Opening quantity"
                              />
                              <Input
                                data-batch-no="1"
                                placeholder="Batch # (opt)"
                                value={b.batch_no}
                                onChange={(e) =>
                                  updateBatchField(
                                    d.product.id,
                                    b.key,
                                    "batch_no",
                                    e.target.value,
                                  )
                                }
                                onKeyDown={(e) => {
                                  if (e.key !== "Enter") return;
                                  e.preventDefault();
                                  const next = e.currentTarget
                                    .parentElement?.querySelector<HTMLInputElement>(
                                      '[data-batch-exp="1"]',
                                    );
                                  if (next) focusField(next);
                                }}
                                className="h-8 w-32 px-2 text-sm"
                                aria-label="Batch number"
                              />
                              <Input
                                data-batch-exp="1"
                                type="date"
                                value={b.expiry_date}
                                onChange={(e) =>
                                  updateBatchField(
                                    d.product.id,
                                    b.key,
                                    "expiry_date",
                                    e.target.value,
                                  )
                                }
                                className="h-8 w-36 px-2 text-sm"
                                aria-label="Expiry date"
                              />
                              {bIdx === d.batches.length - 1 ? (
                                <button
                                  type="button"
                                  onClick={() => addBatchRow(d.product.id)}
                                  className="inline-flex h-8 items-center gap-1 rounded-md border border-[var(--border)] bg-white px-2 text-xs font-medium text-emerald-700 hover:bg-emerald-50"
                                  title="Split into another batch / expiry"
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                  Batch
                                </button>
                              ) : null}
                              {d.batches.length > 1 ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    removeBatchRow(d.product.id, b.key)
                                  }
                                  className="rounded-md p-1.5 text-rose-600 hover:bg-rose-50"
                                  aria-label="Remove batch row"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        <div className="font-medium text-[var(--ink)]">
                          {formatPkr(rowPurVal)}
                        </div>
                        <div className="text-[11px] text-[var(--muted)]">
                          Sale:{" "}
                          {formatPkr(
                            rowQty * Math.max(0, Number(d.retail_rate || 0)),
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-xs text-[var(--muted)]">
            Updating opening stock adjusts live stock by the difference and syncs
            the nearest expiry to the product list.
          </p>
          <div className="flex items-center gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="button"
              loading={saving}
              disabled={loading}
              onClick={() => void handleSaveAll()}
            >
              {saving
                ? "Saving..."
                : totals.dirtyCount > 0
                  ? `Save ${totals.dirtyCount} product${totals.dirtyCount === 1 ? "" : "s"}`
                  : "Save & close"}
            </Button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
