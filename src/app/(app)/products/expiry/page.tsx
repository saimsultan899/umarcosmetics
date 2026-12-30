import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ProductExpiryView,
  type ProductExpiryRow,
} from "@/components/products/product-expiry-view";
import { PageHeading } from "@/components/ui/create-dialog";
import { hasPesticideAccess, requireCompanyContext } from "@/lib/auth";

export default async function ProductExpiryPage() {
  const { supabase, company, profile, user, offline } =
    await requireCompanyContext();

  if (!hasPesticideAccess(profile, user)) {
    redirect("/products");
  }

  if (offline) {
    const { renderOnlineOnlyModule } = await import(
      "@/lib/offline/render-offline-page"
    );
    return renderOnlineOnlyModule(
      "Product Expiry & Batches",
      "Viewing product expiry & batch stock requires an active internet connection.",
    );
  }

  const [productsRes, balancesRes, warehousesRes] = await Promise.all([
    supabase
      .from("products")
      .select(
        "id, code, name_en, default_warehouse_id, category_group, batch_no, expiry_date, expiry_alert_days, purchase_rate, sale_rate, opening_qty",
      )
      .eq("company_id", company.id)
      .eq("is_active", true)
      .order("expiry_date", { ascending: true, nullsFirst: false }),
    supabase
      .from("stock_balances")
      .select("product_id, qty_on_hand")
      .eq("company_id", company.id),
    supabase
      .from("warehouses")
      .select("id, name")
      .eq("company_id", company.id)
      .order("name"),
  ]);

  let batchesData: Array<{
    id: string;
    product_id: string;
    batch_no: string | null;
    expiry_date: string | null;
    qty: number;
    purchase_rate: number | null;
    sale_rate: number | null;
  }> = [];

  try {
    const { data } = await supabase
      .from("product_batches")
      .select("id, product_id, batch_no, expiry_date, qty, purchase_rate, sale_rate")
      .eq("company_id", company.id)
      .order("expiry_date", { ascending: true, nullsFirst: false });
    if (data) batchesData = data as typeof batchesData;
  } catch {
    // Fallback to product-level expiry if product_batches is unavailable
  }

  const warehouseMap = new Map(
    ((warehousesRes.data || []) as Array<{ id: string; name: string }>).map(
      (w) => [w.id, w.name],
    ),
  );
  const stockMap = new Map<string, number>();
  for (const row of (balancesRes.data || []) as Array<{
    product_id: string;
    qty_on_hand: number;
  }>) {
    stockMap.set(
      row.product_id,
      (stockMap.get(row.product_id) || 0) + Number(row.qty_on_hand || 0),
    );
  }

  type ProdRow = {
    id: string;
    code: string;
    name_en: string;
    default_warehouse_id: string | null;
    category_group: string | null;
    batch_no: string | null;
    expiry_date: string | null;
    expiry_alert_days: number | null;
    purchase_rate: number | null;
    sale_rate: number | null;
    opening_qty: number | null;
  };
  const products = (productsRes.data || []) as ProdRow[];
  const productMap = new Map(products.map((p) => [p.id, p]));

  const rows: ProductExpiryRow[] = [];
  const productsWithExpiryBatch = new Set<string>();

  for (const b of batchesData) {
    if (!b.expiry_date) continue;
    const p = productMap.get(b.product_id);
    if (!p) continue;
    productsWithExpiryBatch.add(p.id);
    const onHandQty = stockMap.has(p.id)
      ? (stockMap.get(p.id) ?? 0)
      : Number(p.opening_qty || 0);
    rows.push({
      id: `batch-${b.id}`,
      productId: p.id,
      code: p.code,
      name: p.name_en,
      warehouseId: p.default_warehouse_id,
      warehouseName: p.default_warehouse_id
        ? warehouseMap.get(p.default_warehouse_id) || "—"
        : "—",
      categoryGroup: p.category_group,
      batchNo: b.batch_no || p.batch_no,
      expiryDate: b.expiry_date,
      alertDays: Number(p.expiry_alert_days || 30),
      qty: Number(b.qty || 0),
      onHandQty,
      purchaseRate: Number(b.purchase_rate ?? p.purchase_rate ?? 0),
      saleRate: Number(b.sale_rate ?? p.sale_rate ?? 0),
      source: "batch",
    });
  }

  for (const p of products) {
    if (!p.expiry_date || productsWithExpiryBatch.has(p.id)) continue;
    const onHandQty = stockMap.has(p.id)
      ? (stockMap.get(p.id) ?? 0)
      : Number(p.opening_qty || 0);
    rows.push({
      id: `prod-${p.id}`,
      productId: p.id,
      code: p.code,
      name: p.name_en,
      warehouseId: p.default_warehouse_id,
      warehouseName: p.default_warehouse_id
        ? warehouseMap.get(p.default_warehouse_id) || "—"
        : "—",
      categoryGroup: p.category_group,
      batchNo: p.batch_no,
      expiryDate: p.expiry_date,
      alertDays: Number(p.expiry_alert_days || 30),
      qty: onHandQty,
      onHandQty,
      purchaseRate: Number(p.purchase_rate || 0),
      saleRate: Number(p.sale_rate || 0),
      source: "product",
    });
  }

  rows.sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
  const todayIso = new Date().toISOString().slice(0, 10);

  return (
    <div className="animate-rise space-y-6">
      <PageHeading
        title="Product Expiry & Batches"
        description="Track expired, near-expiry, and upcoming batch stock across your active pesticide catalog."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/products"
              className="inline-flex h-8 items-center rounded-md border border-[var(--border)] bg-white px-3 text-xs font-semibold text-[var(--ink)] hover:border-[var(--brand)] hover:text-[var(--brand-strong)]"
            >
              Back to products
            </Link>
            <Link
              href="/inventory/expiry"
              className="inline-flex h-8 items-center rounded-md border border-[var(--border)] bg-white px-3 text-xs font-semibold text-[var(--ink)] hover:border-[var(--brand)] hover:text-[var(--brand-strong)]"
            >
              Expiry warehouse
            </Link>
          </div>
        }
      />
      <ProductExpiryView
        rows={rows}
        warehouses={(warehousesRes.data || []) as Array<{ id: string; name: string }>}
        todayIso={todayIso}
      />
    </div>
  );
}
