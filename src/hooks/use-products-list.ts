"use client";

import { useSyncStatus } from "@/components/offline/sync-provider";
import { formatProductBarcodes } from "@/lib/barcode/product-barcodes";
import { getCachedRows } from "@/lib/offline/local-db";
import {
  buildPaginationMeta,
  parsePaginationParams,
} from "@/lib/pagination";
import {
  fetchProductList,
  type ProductListResult,
  type ProductListStats,
} from "@/lib/queries/products";
import { createClient } from "@/lib/supabase/client";
import type { Product, Warehouse } from "@/lib/types/database";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export function useProductsList({
  companyId,
  initialData,
  initialWarehouses,
  initialOffline = false,
}: {
  companyId: string;
  initialData?: ProductListResult | null;
  initialWarehouses?: Warehouse[];
  initialOffline?: boolean;
}) {
  const sync = useSyncStatus();
  const isOnline = sync ? sync.online : !initialOffline;
  const router = useRouter();
  const searchParams = useSearchParams();
  const serverBacked = useRef(Boolean(initialData));

  const [data, setData] = useState<ProductListResult | null>(initialData || null);
  const [warehouses, setWarehouses] = useState<Warehouse[]>(initialWarehouses || []);
  const [loading, setLoading] = useState<boolean>(!initialData);

  // Convert searchParams to Record
  const spRecord = useMemo(() => {
    const rec: Record<string, string | string[] | undefined> = {};
    searchParams.forEach((value, key) => {
      rec[key] = value;
    });
    return rec;
  }, [searchParams]);

  const loadData = useCallback(async () => {
    if (!companyId) return;

    if (!isOnline) {
      setLoading(true);
      try {
        const { hasLocalSqlite, localListMaster } = await import(
          "@/lib/offline/sqlite-client"
        );
        const { offlineStockSnapshot } = await import(
          "@/lib/offline/offline-reports"
        );

        let productRows: Record<string, unknown>[] = [];
        let warehouseRows: Record<string, unknown>[] = [];

        if (hasLocalSqlite()) {
          const [prodRes, whRes] = await Promise.all([
            localListMaster("products", companyId),
            localListMaster("warehouses", companyId),
          ]);
          productRows = prodRes.rows || [];
          warehouseRows = whRes.rows || [];
        }

        if (!productRows.length)
          productRows = await getCachedRows("products", companyId);
        if (!warehouseRows.length)
          warehouseRows = await getCachedRows("warehouses", companyId);

        const stockBalances = await offlineStockSnapshot(companyId);

        const qtyByProduct = new Map<string, number>();
        for (const b of stockBalances) {
          const pid = String(b.product_id || "");
          qtyByProduct.set(pid, (qtyByProduct.get(pid) || 0) + Number(b.qty || 0));
        }

        const allProducts = productRows as unknown as Product[];

        const allWarehouses = warehouseRows as unknown as Warehouse[];
        setWarehouses(allWarehouses);

        const q = (searchParams.get("q") || "").toLowerCase().trim();
        const view = searchParams.get("view") || "all";
        const warehouseId = searchParams.get("warehouse") || "";
        const paginationParams = parsePaginationParams(spRecord);

        const stockValueByCode: Record<string, number> = {};
        const purchaseValueByCode: Record<string, number> = {};
        const lowStockCodes: string[] = [];

        for (const p of allProducts) {
          const qty = qtyByProduct.get(p.id) || 0;
          stockValueByCode[p.code] = qty * Number(p.retail_rate || 0);
          purchaseValueByCode[p.code] = qty * Number(p.purchase_rate || 0);
          if (Number(p.reorder_level || 0) > 0 && qty <= Number(p.reorder_level)) {
            lowStockCodes.push(p.code);
          }
        }

        // Filter
        const filtered = allProducts.filter((p) => {
          if (view === "reorder" && Number(p.reorder_level || 0) <= 0) return false;
          if (view === "expiring" && !p.expiry_date) return false;
          if (warehouseId && p.default_warehouse_id !== warehouseId) return false;
          if (q) {
            const text = `${p.code || ""} ${p.name_en || ""} ${p.name_ur || ""} ${formatProductBarcodes(p)} ${p.product_type || ""} ${p.manufacturer || ""} ${p.category_group || ""} ${(p.ingredients || []).join(" ")} ${(p.crop_types || []).join(" ")} ${(p.target_pests || []).join(" ")} ${p.formulation || ""}`.toLowerCase();
            if (!text.includes(q)) return false;
          }
          return true;
        });

        const lowSet = new Set(lowStockCodes);
        const lowCount = filtered.filter((p) => lowSet.has(p.code)).length;

        const warehouseMap = new Map(allWarehouses.map((w) => [w.id, w.name]));
        const makerCounts = new Map<string, number>();
        for (const p of filtered) {
          const key = warehouseMap.get(p.default_warehouse_id || "") || "Unassigned";
          makerCounts.set(key, (makerCounts.get(key) || 0) + 1);
        }

        const totalStockVal = filtered.reduce(
          (s, p) => s + Number(stockValueByCode[p.code] || 0),
          0,
        );
        const totalPurchaseVal = filtered.reduce(
          (s, p) => s + Number(purchaseValueByCode[p.code] || 0),
          0,
        );

        const topStock = filtered
          .map((p) => ({
            name: `${p.code} — ${p.name_en}`,
            value: Number(stockValueByCode[p.code] || 0),
          }))
          .filter((x) => x.value > 0)
          .sort((a, b) => b.value - a.value)
          .slice(0, 5);

        const health = [
          { name: "Healthy", value: Math.max(filtered.length - lowCount, 0) },
          { name: "Low stock", value: lowCount },
        ].filter((x) => x.value > 0);

        const stats: ProductListStats = {
          total: filtered.length,
          stockValue: totalStockVal,
          purchaseValue: totalPurchaseVal,
          withReorder: filtered.filter((p) => Number(p.reorder_level || 0) > 0).length,
          lowStock: lowStockCodes.length,
          makerBars: [...makerCounts.entries()]
            .map(([name, value]) => ({ name, value }))
            .sort((a, b) => b.value - a.value)
            .slice(0, 6),
          topStock,
          health,
        };

        const pagination = buildPaginationMeta(filtered.length, paginationParams);
        const from = pagination.from ? pagination.from - 1 : 0;
        const paged = filtered.slice(from, pagination.to);

        const stockQtyById: Record<string, number> = {};
        for (const [productId, qty] of qtyByProduct) {
          stockQtyById[productId] = qty;
        }

        setData({
          products: paged,
          pagination,
          stats,
          stockValueByCode,
          stockQtyById,
          lowStockCodes,
        });
      } catch (err) {
        console.error("Failed to load offline products list:", err);
      } finally {
        setLoading(false);
      }
      return;
    }

    // Online
    try {
      setLoading(true);
      const supabase = createClient();
      const [whRes, listRes] = await Promise.all([
        supabase
          .from("warehouses")
          .select("*")
          .eq("company_id", companyId)
          .eq("is_active", true)
          .order("name"),
        fetchProductList(supabase, companyId, spRecord),
      ]);
      setWarehouses((whRes.data as Warehouse[]) || []);
      setData(listRes);
    } catch (err) {
      console.error("Failed to fetch online products list:", err);
    } finally {
      setLoading(false);
    }
  }, [companyId, isOnline, searchParams, spRecord]);

  useEffect(() => {
    // The server page already queried Supabase for this URL. Repeating it
    // here doubled every search, page change, and refresh.
    if (isOnline && initialData) {
      setData(initialData);
      if (initialWarehouses) setWarehouses(initialWarehouses);
      setLoading(false);
      return;
    }
    void loadData();
  }, [loadData, initialData, initialWarehouses, isOnline]);

  const refetch = useCallback(async () => {
    if (isOnline && serverBacked.current) {
      router.refresh();
      return;
    }
    await loadData();
  }, [isOnline, loadData, router]);

  return { data, warehouses, loading, refetch };
}
