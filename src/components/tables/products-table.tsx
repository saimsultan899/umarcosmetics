"use client";

import { ChartCard } from "@/components/analytics/chart-card";
import { DonutChart, RankBars } from "@/components/analytics/charts";
import { StatCard, StatsGrid } from "@/components/analytics/stat-card";
import { ProductForm } from "@/components/forms/product-form";
import {
  TableFilterSelect,
  warehouseOptions,
} from "@/components/tables/table-filter-select";
import { TableScroll } from "@/components/tables/table-scroll";
import { TablePagination } from "@/components/tables/table-pagination";
import { TableToolbar } from "@/components/tables/table-toolbar";
import { DetailField, RowActions } from "@/components/ui/row-actions";
import { useSearchInput, useUrlTableState } from "@/hooks/use-url-table-state";
import type { PaginationMeta } from "@/lib/pagination";
import type { ProductListStats } from "@/lib/queries/products";
import type { Product, ProductBatch, Warehouse } from "@/lib/types/database";
import { formatProductBarcodes } from "@/lib/barcode/product-barcodes";
import { getProductExpiryStatus } from "@/lib/products/expiry-status";
import { PESTICIDE_GROUPS } from "@/lib/products/pesticide-groups";
import { formatProductPurchaseDiscount } from "@/lib/pricing/discounts";
import { formatUomCompact, hasCartonPacking } from "@/lib/pricing/uom";
import { formatNumber, formatPkr } from "@/lib/utils";
import { deleteCachedRow, putCachedRow } from "@/lib/offline/local-db";
import { offlineAwareSubmit } from "@/lib/offline/offline-submit";
import { hasLocalSqlite, localUpsertMaster } from "@/lib/offline/sqlite-client";
import { bumpListStatsRevision } from "@/lib/list-stats-revision";
import { createClient } from "@/lib/supabase/client";
import { AlertTriangle, Package, Tags } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

function productFields(
  p: Product,
  companyName: string,
  onHandQty: number,
  pesticideEnabled = false,
  batches: ProductBatch[] = [],
): DetailField[] {
  const base: DetailField[] = [
    { label: "Code", value: p.code },
    { label: "Name", value: p.name_en },
    { label: "Urdu name", value: p.name_ur || "—" },
    { label: "Type", value: p.product_type || "—" },
    { label: "Company", value: companyName },
    { label: "Barcode", value: formatProductBarcodes(p) || "—" },
    { label: "Retail", value: formatPkr(p.retail_rate) },
    { label: "Purchase", value: formatPkr(p.purchase_rate) },
    { label: "Wholesale", value: formatPkr(p.wholesale_rate) },
    { label: "Sale", value: formatPkr(p.sale_rate) },
    {
      label: "Stock QTY (on hand)",
      value: (() => {
        const qty = Number(onHandQty || 0);
        if (!(qty > 0.0005 || qty < -0.0005)) return "—";
        return `${formatNumber(qty, 0)} · ${formatPkr(
          qty * Number(p.purchase_rate || 0),
        )}`;
      })(),
    },
    { label: "Opening rate", value: formatPkr(p.opening_rate) },
    { label: "Outer unit", value: p.unit_type || "Carton" },
    { label: "Base unit", value: p.base_unit || "Piece" },
    {
      label: "Units / pack",
      value: hasCartonPacking(p.packing)
        ? `${formatNumber(p.packing, 0)} ${p.base_unit || "pcs"} / ${p.unit_type || "pack"}`
        : "—",
    },
    {
      label: "Opening (ctn/pcs)",
      value: formatUomCompact(p.opening_qty, p.packing, {
        unitType: p.unit_type,
        baseUnit: p.base_unit,
      }),
    },
    {
      label: "Purchase discount",
      value: formatProductPurchaseDiscount(p.scheme),
    },
    {
      label: "Reorder level",
      value:
        Number(p.reorder_level || 0) > 0
          ? formatNumber(p.reorder_level, 0)
          : "—",
    },
      { label: "Status", value: p.is_active ? "Active" : "Inactive" },
      {
        label: "Sale hold (Dump)",
        value: p.is_dumped
          ? p.dump_reason
            ? `Dumped — ${p.dump_reason}`
            : "Dumped (cannot sell)"
          : "Open for sale",
      },
  ];
  if (pesticideEnabled) {
    base.push(
      {
        label: "Pesticide Group",
        value: p.category_group || "—",
      },
      {
        label: "Active Ingredients",
        value: p.ingredients?.length ? p.ingredients.join(", ") : "—",
      },
      {
        label: "Crop Types",
        value: p.crop_types?.length ? p.crop_types.join(", ") : "—",
      },
      { label: "Formulation", value: p.formulation || "—" },
      { label: "Dose / Acre", value: p.dose_per_acre || "—" },
      {
        label: "Target Pests",
        value: p.target_pests?.length ? p.target_pests.join(", ") : "—",
      },
      { label: "Batch / Lot #", value: p.batch_no || "—" },
      { label: "Expiry date", value: p.expiry_date || "—" },
      {
        label: "Near-expiry alert",
        value: p.expiry_date
          ? `${p.expiry_alert_days ?? 30} days before expiry`
          : "—",
      },
      ...(batches.length > 0
        ? [
            {
              label: `Batches (${batches.length})`,
              value: batches
                .map(
                  (b) =>
                    `${formatNumber(b.opening_qty, 0)} · ${b.batch_no || "No batch"} · ${b.expiry_date || "No expiry"}`,
                )
                .join(" | "),
            },
          ]
        : []),
    );
  }
  return base;
}

export function ProductsTable({
  products,
  pagination,
  stats,
  warehouses,
  companyId,
  organizationId,
  stockQtyById,
  lowStockCodes,
  canEdit = true,
  canInactivate = false,
  canDelete = false,
  pesticideEnabled = false,
  onChanged,
}: {
  products: Product[];
  pagination: PaginationMeta;
  stats: ProductListStats;
  warehouses: Warehouse[];
  companyId: string;
  organizationId: string;
  stockValueByCode?: Record<string, number>;
  /** Live on-hand qty by product id (from stock_balances). */
  stockQtyById?: Record<string, number>;
  lowStockCodes?: string[];
  initialView?: string;
  canEdit?: boolean;
  canInactivate?: boolean;
  canDelete?: boolean;
  pesticideEnabled?: boolean;
  onChanged?: () => void;
}) {
  const { q, isPending, setPage, setPageSize, setQuery, setFilter, filters } =
    useUrlTableState(["warehouse", "view", "group"]);
  const search = useSearchInput(q, setQuery);
  const lowSet = useMemo(() => new Set(lowStockCodes || []), [lowStockCodes]);
  const warehouseName = useMemo(() => {
    const map = new Map(warehouses.map((w) => [w.id, w.name]));
    return (id: string | null | undefined) =>
      (id && map.get(id)) || "—";
  }, [warehouses]);

  const [batchesByProduct, setBatchesByProduct] = useState<
    Record<string, ProductBatch[]>
  >({});
  const [savedGroups, setSavedGroups] = useState<string[]>([]);

  useEffect(() => {
    if (!pesticideEnabled || !companyId) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    let cancelled = false;
    void (async () => {
      try {
        const supabase = createClient();
        const { data } = await supabase
          .from("product_groups")
          .select("name")
          .eq("company_id", companyId)
          .eq("is_active", true)
          .order("name");
        if (!cancelled && data) {
          setSavedGroups((data as Array<{ name: string }>).map((g) => g.name));
        }
      } catch {
        // Ignore if table not yet migrated
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pesticideEnabled, companyId]);

  useEffect(() => {
    if (!pesticideEnabled || !companyId || !products.length) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    let cancelled = false;
    const ids = products.map((p) => p.id);
    void (async () => {
      try {
        const supabase = createClient();
        const { data } = await supabase
          .from("product_batches")
          .select("*")
          .eq("company_id", companyId)
          .in("product_id", ids)
          .order("expiry_date", { ascending: true, nullsFirst: false })
          .order("sort_order", { ascending: true });
        if (cancelled || !data) return;
        const grouped: Record<string, ProductBatch[]> = {};
        for (const row of data as ProductBatch[]) {
          (grouped[row.product_id] ??= []).push(row);
        }
        setBatchesByProduct(grouped);
      } catch {
        // Ignore if table not yet migrated
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pesticideEnabled, companyId, products]);

  const companyBars = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of products) {
      const name = warehouseName(p.default_warehouse_id);
      counts.set(name, (counts.get(name) || 0) + 1);
    }
    return [...counts.entries()]
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 6);
  }, [products, warehouseName]);

  async function setActive(id: string, isActive: boolean) {
    const product = products.find((p) => p.id === id);
    const payload = product
      ? { ...product, is_active: isActive }
      : { id, is_active: isActive, company_id: companyId };
    try {
      await offlineAwareSubmit({
        mutationType: "product_update",
        companyId,
        organizationId,
        cacheStore: "products",
        cacheRecord: payload,
        payload,
      });
    } catch {
      if (hasLocalSqlite() && product) {
        await localUpsertMaster("products", { ...product, is_active: isActive }).catch(() => {});
      }
      await putCachedRow("products", companyId, payload).catch(() => {});
    }
  }

  async function setDumped(product: Product, nextDumped: boolean) {
    const patch = {
      is_dumped: nextDumped,
      dump_reason: nextDumped ? product.dump_reason || "Disabled from sale" : null,
      dumped_at: nextDumped ? new Date().toISOString() : null,
    };
    try {
      const supabase = createClient();
      const { error } = await supabase
        .from("products")
        .update(patch)
        .eq("id", product.id);
      if (error) throw new Error(error.message);
      await putCachedRow("products", companyId, { ...product, ...patch }).catch(() => {});
      bumpListStatsRevision();
      onChanged?.();
    } catch {
      await putCachedRow("products", companyId, { ...product, ...patch }).catch(() => {});
      onChanged?.();
    }
  }

  async function remove(id: string) {
    const supabase = createClient();
    // Cancelling a sale keeps invoice lines + stock history, so a plain DELETE
    // hits FK errors. delete_product clears cancelled-only links when safe.
    const { error } = await supabase.rpc("delete_product", {
      p_product_id: id,
    });
    if (error) {
      const msg = error.message || "";
      if (/organization admin/i.test(msg)) {
        throw new Error("Only the organization admin can delete products.");
      }
      if (/posted documents/i.test(msg) || error.code === "23503") {
        throw new Error(
          msg.includes("posted documents")
            ? msg
            : "This product is still on a posted bill or stock document. Cancel those bills first, then delete — or mark the product inactive.",
        );
      }
      throw new Error(msg);
    }
    await deleteCachedRow("products", id).catch(() => {});
    bumpListStatsRevision();
    onChanged?.();
  }

  return (
    <div className="space-y-6">
      <StatsGrid>
        <StatCard
          label="SKUs in filter"
          value={stats.total}
          format="number"
          icon={Package}
          hint="Matches current search / chips"
        />
        <StatCard
          label="Retail value"
          value={stats.stockValue}
          format="money"
          icon={Tags}
          tone="ok"
          hint="Filtered stock × retail rate"
        />
        <StatCard
          label="Purchase value"
          value={stats.purchaseValue}
          format="money"
          icon={Tags}
          hint="Filtered stock × purchase rate"
        />
        <StatCard
          label="Low stock SKUs"
          value={stats.lowStock}
          format="number"
          icon={AlertTriangle}
          tone={stats.lowStock > 0 ? "danger" : "ok"}
          hint="Company-wide flagged SKUs"
        />
      </StatsGrid>

      <div className="grid gap-4 lg:grid-cols-3">
        <ChartCard title="Stock health" subtitle="Current page">
          <DonutChart
            data={stats.health}
            centerValue={String(stats.total)}
            centerLabel="SKUs"
          />
        </ChartCard>
        <ChartCard title="By company" subtitle="Current page">
          <RankBars data={companyBars} money={false} />
        </ChartCard>
        <ChartCard title="Highest stock value" subtitle="Current page">
          <RankBars data={stats.topStock} />
        </ChartCard>
      </div>

      <div>
        <TableToolbar
          query={search.query}
          onQueryChange={search.onQueryChange}
          onFocus={search.onFocus}
          onBlur={search.onBlur}
          placeholder="Search code, name, company..."
          resultCount={pagination.total}
          totalCount={pagination.total}
          filters={
            <div className="flex flex-wrap items-center gap-2">
              {warehouses.length ? (
                <TableFilterSelect
                  label="Company"
                  value={filters.warehouse || ""}
                  options={warehouseOptions(warehouses)}
                  loading={isPending}
                  onChange={(value) => setFilter("warehouse", value)}
                />
              ) : null}
              <TableFilterSelect
                label="View"
                value={filters.view || ""}
                options={[
                  { value: "", label: "All products" },
                  { value: "reorder", label: "Low / reorder stock" },
                  { value: "dumped", label: "Dumped (on hold)" },
                  ...(pesticideEnabled
                    ? [{ value: "expiring", label: "Expiring / Expired" }]
                    : []),
                ]}
                loading={isPending}
                onChange={(value) => setFilter("view", value)}
              />
              {pesticideEnabled ? (
                <TableFilterSelect
                  label="Group"
                  value={filters.group || ""}
                  options={[
                    { value: "", label: "All groups" },
                    ...Array.from(
                      new Set([
                        ...PESTICIDE_GROUPS,
                        ...savedGroups,
                        ...products
                          .map((p) => (p.category_group || "").trim())
                          .filter(Boolean),
                        ...(filters.group ? [filters.group] : []),
                      ]),
                    ).map((g) => ({ value: g, label: g })),
                  ]}
                  loading={isPending}
                  onChange={(value) => setFilter("group", value)}
                />
              ) : null}
            </div>
          }
        />

        <div className="table-shell">
          <TableScroll loading={isPending}>
            <table>
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Name</th>
                  <th>Company</th>
                  <th>Retail</th>
                  <th>Purchase</th>
                  <th>Stock QTY</th>
                  <th>Pack</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {products.length ? (
                  products.map((p) => (
                    <tr
                      key={p.id}
                      className={
                        !p.is_active
                          ? "opacity-60"
                          : lowSet.has(p.code)
                            ? "bg-rose-50/40"
                            : undefined
                      }
                    >
                      <td className="font-medium">{p.code}</td>
                      <td>
                        <div className="flex flex-wrap items-center gap-2">
                          <span>{p.name_en}</span>
                          {!p.is_active ? (
                            <span className="rounded-full bg-[var(--surface-2)] px-2 py-0.5 text-[10px] font-semibold uppercase text-[var(--muted)]">
                              Inactive
                            </span>
                          ) : null}
                          {p.is_dumped ? (
                            <span
                              className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-amber-900 ring-1 ring-amber-300"
                              title={p.dump_reason || "Disabled from sale"}
                            >
                              Dumped
                            </span>
                          ) : null}
                          {pesticideEnabled &&
                          (batchesByProduct[p.id]?.length || 0) > 1 ? (
                            <span
                              className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 ring-1 ring-emerald-200"
                              title={(batchesByProduct[p.id] || [])
                                .map(
                                  (b) =>
                                    `${b.opening_qty} · ${b.batch_no || "No batch"} · ${b.expiry_date || "No expiry"}`,
                                )
                                .join("\n")}
                            >
                              {batchesByProduct[p.id].length} batches
                            </span>
                          ) : null}
                          {pesticideEnabled
                            ? (() => {
                                const exp = getProductExpiryStatus(
                                  p.expiry_date,
                                  p.expiry_alert_days,
                                );
                                if (!exp) return null;
                                return (
                                  <span
                                    className={
                                      exp.kind === "expired"
                                        ? "rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-800 ring-1 ring-rose-300"
                                        : "rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 ring-1 ring-amber-300"
                                    }
                                    title={`Batch: ${p.batch_no || "—"} | Expiry: ${p.expiry_date}`}
                                  >
                                    {exp.label}
                                  </span>
                                );
                              })()
                            : null}
                        </div>
                        {pesticideEnabled &&
                        (p.category_group ||
                          (p.ingredients && p.ingredients.length > 0) ||
                          (p.crop_types && p.crop_types.length > 0)) ? (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {p.category_group ? (
                              <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-800 ring-1 ring-sky-200">
                                {p.category_group}
                              </span>
                            ) : null}
                            {(p.ingredients || []).map((ing) => (
                              <span
                                key={ing}
                                className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-800 ring-1 ring-emerald-200"
                              >
                                {ing}
                              </span>
                            ))}
                            {(p.crop_types || []).map((crop) => (
                              <span
                                key={crop}
                                className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-800 ring-1 ring-amber-200"
                              >
                                {crop}
                              </span>
                            ))}
                          </div>
                        ) : null}
                      </td>
                      <td className="text-[var(--muted)]">
                        {warehouseName(p.default_warehouse_id)}
                      </td>
                      <td>{formatPkr(p.retail_rate)}</td>
                      <td>{formatPkr(p.purchase_rate)}</td>
                      <td>
                        {(() => {
                          const onHand = Number(stockQtyById?.[p.id] || 0);
                          if (!(onHand > 0.0005 || onHand < -0.0005)) {
                            return (
                              <span className="text-[var(--muted)]">—</span>
                            );
                          }
                          return (
                            <>
                              <div>{formatNumber(onHand, 0)}</div>
                              <div className="text-[10px] text-[var(--muted)]">
                                {formatPkr(
                                  onHand * Number(p.purchase_rate || 0),
                                )}
                              </div>
                            </>
                          );
                        })()}
                      </td>
                      <td>
                        {hasCartonPacking(p.packing) ? (
                          <>
                            <div>
                              {formatNumber(p.packing, 0)}/
                              {(p.unit_type || "ctn").toLowerCase()}
                            </div>
                            <div className="text-[10px] text-[var(--muted)]">
                              {p.base_unit || "Piece"}
                            </div>
                          </>
                        ) : (
                          <span className="text-[var(--muted)]">—</span>
                        )}
                      </td>
                      <td>
                        <RowActions
                          viewTitle={p.name_en}
                          editTitle={`Edit ${p.name_en}`}
                          deleteTitle={
                            canDelete
                              ? `Delete ${p.name_en}?`
                              : `Mark ${p.name_en} inactive?`
                          }
                          deleteDescription={
                            canDelete
                              ? "Removes the product if it is not on any posted bill. Cancelled sales are OK. If it is still on a posted bill, mark it inactive instead."
                              : "The product stays on old invoices and is hidden from new ones. This does not delete it."
                          }
                          viewFields={productFields(
                            p,
                            warehouseName(p.default_warehouse_id),
                            Number(stockQtyById?.[p.id] || 0),
                            pesticideEnabled,
                            batchesByProduct[p.id] || [],
                          )}
                          allowEdit={canEdit}
                          allowDelete={
                            canDelete || (canInactivate && p.is_active)
                          }
                          onDelete={() =>
                            canDelete ? remove(p.id) : setActive(p.id, false)
                          }
                          editContent={(close) => (
                            <ProductForm
                              companyId={companyId}
                              organizationId={organizationId}
                              warehouses={warehouses}
                              initial={p}
                              pesticideEnabled={pesticideEnabled}
                              onDone={close}
                            />
                          )}
                        />
                        {!p.is_active && canInactivate ? (
                          <button
                            type="button"
                            className="ml-1 text-xs font-medium text-[var(--brand-strong)]"
                            onClick={() => void setActive(p.id, true)}
                          >
                            Restore
                          </button>
                        ) : null}
                        {canEdit || canInactivate ? (
                          <button
                            type="button"
                            className={
                              p.is_dumped
                                ? "ml-1.5 text-xs font-medium text-emerald-700 hover:underline"
                                : "ml-1.5 text-xs font-medium text-amber-700 hover:underline"
                            }
                            onClick={() => void setDumped(p, !p.is_dumped)}
                            title={
                              p.is_dumped
                                ? "Enable product for sale again"
                                : "Dump / hold product from sale temporarily"
                            }
                          >
                            {p.is_dumped ? "Enable sale" : "Dump"}
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td
                      colSpan={8}
                      className="py-8 text-center text-[var(--muted)]"
                    >
                      No products match this filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </TableScroll>
          <TablePagination
            page={pagination.page}
            totalPages={pagination.totalPages}
            pageSize={pagination.pageSize}
            total={pagination.total}
            from={pagination.from}
            to={pagination.to}
            loading={isPending}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </div>
      </div>
    </div>
  );
}
