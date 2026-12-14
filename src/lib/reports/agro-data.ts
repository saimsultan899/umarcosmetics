import { getProductExpiryStatus } from "@/lib/products/expiry-status";
import { fetchAllPages } from "@/lib/supabase/fetch-all-pages";
import type { SupabaseClient } from "@supabase/supabase-js";

const ID_CHUNK = 120;

async function loadInChunks<T>(
  ids: string[],
  load: (chunk: string[]) => Promise<T[]>,
  chunkSize = ID_CHUNK,
): Promise<T[]> {
  if (!ids.length) return [];
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += chunkSize) {
    out.push(...(await load(ids.slice(i, i + chunkSize))));
  }
  return out;
}

function distinctSorted(values: Array<string | null | undefined>) {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const v = (raw || "").trim();
    if (!v) continue;
    const key = v.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(v);
  }
  return out.sort((a, b) => a.localeCompare(b));
}

export type AgroReportTab = "ingredients" | "crops" | "dead_stock";

export type AgroProductRow = {
  id: string;
  code: string;
  name_en: string;
  default_warehouse_id: string | null;
  purchase_rate: number;
  retail_rate: number;
  sale_rate: number;
  is_active: boolean;
  ingredients?: string[] | null;
  crop_types?: string[] | null;
  target_pests?: string[] | null;
  formulation?: string | null;
  batch_no?: string | null;
  expiry_date?: string | null;
  expiry_alert_days?: number | null;
};

type InvoiceHeader = {
  id: string;
  invoice_date: string;
  party_id: string | null;
  warehouse_id: string | null;
  subtotal: number | null;
  extra_discount: number | null;
};

type InvoiceLine = {
  id: string;
  sale_invoice_id: string;
  product_id: string | null;
  qty: number;
  amount: number;
};

export type AgroAnalyticsResult = {
  kpis: {
    totalSales: number;
    totalProfit: number;
    marginPct: number;
    expiringStockValue: number;
    expiringSkuCount: number;
    deadStockValue: number;
    deadSkuCount: number;
  };
  charts: {
    topIngredients: Array<{ name: string; value: number }>;
    topCrops: Array<{ name: string; value: number }>;
    stockHealthMix: Array<{ name: string; value: number }>;
  };
  ingredientRows: Record<string, unknown>[];
  cropRows: Record<string, unknown>[];
  deadStockRows: Record<string, unknown>[];
  options: {
    warehouses: Array<{ id: string; name: string }>;
    ingredients: string[];
    crops: string[];
  };
};

export async function buildAgroAnalyticsReport(
  supabase: SupabaseClient,
  input: {
    companyId: string;
    from: string;
    to: string;
    warehouseIds?: string[];
    ingredients?: string[];
    crops?: string[];
  },
): Promise<AgroAnalyticsResult> {
  const {
    companyId,
    from,
    to,
    warehouseIds = [],
    ingredients = [],
    crops = [],
  } = input;

  const [products, warehousesRes, stockRes, invoices, partyCropsRes] =
    await Promise.all([
      fetchAllPages<AgroProductRow>((fromIdx, toIdx) =>
        supabase
          .from("products")
          .select("*")
          .eq("company_id", companyId)
          .order("code", { ascending: true })
          .range(fromIdx, toIdx),
      ),
      supabase
        .from("warehouses")
        .select("id, name")
        .eq("company_id", companyId)
        .eq("is_active", true)
        .order("name"),
      supabase
        .from("stock_balances")
        .select("product_id, warehouse_id, qty")
        .eq("company_id", companyId)
        .limit(20000),
      fetchAllPages<InvoiceHeader>((fromIdx, toIdx) =>
        supabase
          .from("sale_invoices")
          .select("id, invoice_date, party_id, warehouse_id, subtotal, extra_discount")
          .eq("company_id", companyId)
          .eq("status", "posted")
          .gte("invoice_date", from)
          .lte("invoice_date", to)
          .order("invoice_date", { ascending: true })
          .order("id", { ascending: true })
          .range(fromIdx, toIdx),
      ),
      supabase
        .from("parties")
        .select("id, crop_types")
        .eq("company_id", companyId)
        .in("party_subtype", ["customer", "both"])
        .limit(10000),
    ]);

  const warehouses = (warehousesRes.data || []).map((w) => ({
    id: String(w.id),
    name: String(w.name),
  }));
  const warehouseNameById = new Map(warehouses.map((w) => [w.id, w.name]));

  const partyCropsById = new Map<string, string[]>();
  for (const p of (partyCropsRes.data || []) as Array<{
    id: string;
    crop_types?: string[] | null;
  }>) {
    if (p.crop_types?.length) {
      partyCropsById.set(String(p.id), p.crop_types);
    }
  }

  const allIngredientOptions = distinctSorted(
    products.flatMap((p) => p.ingredients || []),
  );
  const allCropOptions = distinctSorted([
    ...products.flatMap((p) => p.crop_types || []),
    ...[...partyCropsById.values()].flat(),
  ]);

  const whFilter = new Set(warehouseIds.filter(Boolean));
  const ingFilter = new Set(
    ingredients.map((i) => i.trim().toLowerCase()).filter(Boolean),
  );
  const cropFilter = new Set(
    crops.map((c) => c.trim().toLowerCase()).filter(Boolean),
  );

  function productMatchesFilters(p: AgroProductRow, partyId?: string | null) {
    const pWh = p.default_warehouse_id || "";
    if (whFilter.size && !whFilter.has(pWh)) return false;
    if (ingFilter.size) {
      const hit = (p.ingredients || []).some((i) =>
        ingFilter.has(String(i || "").trim().toLowerCase()),
      );
      if (!hit) return false;
    }
    if (cropFilter.size) {
      const prodCropHit = (p.crop_types || []).some((c) =>
        cropFilter.has(String(c || "").trim().toLowerCase()),
      );
      const custCrops = partyId ? partyCropsById.get(partyId) || [] : [];
      const custCropHit = custCrops.some((c) =>
        cropFilter.has(String(c || "").trim().toLowerCase()),
      );
      if (!prodCropHit && !custCropHit) return false;
    }
    return true;
  }

  const productById = new Map(products.map((p) => [p.id, p]));
  const invoiceById = new Map(invoices.map((inv) => [inv.id, inv]));

  const invoiceIds = invoices.map((inv) => inv.id);
  const lines = await loadInChunks(invoiceIds, async (chunk) =>
    fetchAllPages<InvoiceLine>((fromIdx, toIdx) =>
      supabase
        .from("sale_invoice_items")
        .select("id, sale_invoice_id, product_id, qty, amount")
        .in("sale_invoice_id", chunk)
        .order("sale_invoice_id", { ascending: true })
        .order("id", { ascending: true })
        .range(fromIdx, toIdx),
    ),
  );

  // Track period sales totals and per-ingredient / per-crop buckets
  type AggBucket = {
    label: string;
    products: Set<string>;
    bills: Set<string>;
    customers: Set<string>;
    qty: number;
    sales: number;
    cost: number;
  };

  const ingredientBuckets = new Map<string, AggBucket>();
  const cropBuckets = new Map<string, AggBucket>();
  const soldProductIds = new Set<string>();
  const lastSoldByProduct = new Map<string, string>();

  let totalSales = 0;
  let totalCost = 0;

  for (const line of lines) {
    if (!line.product_id) continue;
    const product = productById.get(line.product_id);
    const inv = invoiceById.get(line.sale_invoice_id);
    if (!product || !inv) continue;

    soldProductIds.add(product.id);
    const prevDate = lastSoldByProduct.get(product.id);
    if (!prevDate || inv.invoice_date > prevDate) {
      lastSoldByProduct.set(product.id, inv.invoice_date);
    }

    if (!productMatchesFilters(product, inv.party_id)) continue;

    // Proportional extra discount adjustment on invoice lines
    const sub = Number(inv.subtotal || 0);
    const extra = Number(inv.extra_discount || 0);
    const rawAmt = Number(line.amount || 0);
    const netAmt =
      sub > 0 && extra > 0
        ? Math.max(0, rawAmt - (rawAmt / sub) * extra)
        : rawAmt;
    const qty = Number(line.qty || 0);
    const lineCost = qty * Number(product.purchase_rate || 0);

    totalSales += netAmt;
    totalCost += lineCost;

    const prodIngredients = product.ingredients?.length
      ? product.ingredients
      : ["Unassigned ingredient"];

    // Split multi-ingredient product sales evenly across its active ingredients
    // so ingredient totals reconcile cleanly without double-counting revenue.
    const ingShare = 1 / prodIngredients.length;
    for (const rawIng of prodIngredients) {
      const ingName = (rawIng || "").trim() || "Unassigned ingredient";
      if (
        ingFilter.size &&
        ingName !== "Unassigned ingredient" &&
        !ingFilter.has(ingName.toLowerCase())
      ) {
        continue;
      }
      const key = ingName.toLowerCase();
      const b = ingredientBuckets.get(key) || {
        label: ingName,
        products: new Set<string>(),
        bills: new Set<string>(),
        customers: new Set<string>(),
        qty: 0,
        sales: 0,
        cost: 0,
      };
      b.products.add(product.id);
      b.bills.add(inv.id);
      if (inv.party_id) b.customers.add(inv.party_id);
      b.qty += qty * ingShare;
      b.sales += netAmt * ingShare;
      b.cost += lineCost * ingShare;
      ingredientBuckets.set(key, b);
    }

    // Resolve crops from product.crop_types first, falling back to customer.crop_types
    const rawCrops = product.crop_types?.length
      ? product.crop_types
      : inv.party_id && partyCropsById.get(inv.party_id)?.length
        ? partyCropsById.get(inv.party_id)!
        : ["General / Unassigned crop"];

    const cropShare = 1 / rawCrops.length;
    for (const rawCrop of rawCrops) {
      const cropName = (rawCrop || "").trim() || "General / Unassigned crop";
      if (
        cropFilter.size &&
        cropName !== "General / Unassigned crop" &&
        !cropFilter.has(cropName.toLowerCase())
      ) {
        continue;
      }
      const key = cropName.toLowerCase();
      const b = cropBuckets.get(key) || {
        label: cropName,
        products: new Set<string>(),
        bills: new Set<string>(),
        customers: new Set<string>(),
        qty: 0,
        sales: 0,
        cost: 0,
      };
      b.products.add(product.id);
      b.bills.add(inv.id);
      if (inv.party_id) b.customers.add(inv.party_id);
      b.qty += qty * cropShare;
      b.sales += netAmt * cropShare;
      b.cost += lineCost * cropShare;
      cropBuckets.set(key, b);
    }
  }

  const ingredientRows = [...ingredientBuckets.values()]
    .sort((a, b) => b.sales - a.sales)
    .map((b) => {
      const profit = b.sales - b.cost;
      const margin = b.sales > 0.005 ? (profit / b.sales) * 100 : 0;
      return {
        "Active Ingredient": b.label,
        Products: b.products.size,
        Bills: b.bills.size,
        Customers: b.customers.size,
        "Qty Sold": Number(b.qty.toFixed(2)),
        "Sales Amount": Number(b.sales.toFixed(2)),
        "Est. Cost": Number(b.cost.toFixed(2)),
        "Est. Profit": Number(profit.toFixed(2)),
        "Margin %": `${margin.toFixed(1)}%`,
      };
    });

  const cropRows = [...cropBuckets.values()]
    .sort((a, b) => b.sales - a.sales)
    .map((b) => {
      const profit = b.sales - b.cost;
      const margin = b.sales > 0.005 ? (profit / b.sales) * 100 : 0;
      return {
        "Crop Segment": b.label,
        Products: b.products.size,
        Bills: b.bills.size,
        Customers: b.customers.size,
        "Qty Sold": Number(b.qty.toFixed(2)),
        "Sales Amount": Number(b.sales.toFixed(2)),
        "Est. Cost": Number(b.cost.toFixed(2)),
        "Est. Profit": Number(profit.toFixed(2)),
        "Margin %": `${margin.toFixed(1)}%`,
      };
    });

  // On-hand stock analysis: expiring, expired, and slow/dead off-season stock
  const qtyByProduct = new Map<string, number>();
  for (const row of (stockRes.data || []) as Array<{
    product_id: string;
    warehouse_id: string;
    qty: number;
  }>) {
    if (whFilter.size && !whFilter.has(String(row.warehouse_id || ""))) continue;
    const pid = String(row.product_id || "");
    qtyByProduct.set(pid, (qtyByProduct.get(pid) || 0) + Number(row.qty || 0));
  }

  let expiringStockValue = 0;
  let expiringSkuCount = 0;
  let deadStockValue = 0;
  let deadSkuCount = 0;

  let healthyMovingVal = 0;
  let slowVal = 0;
  let nearExpVal = 0;
  let expiredVal = 0;

  const deadStockCandidates: Array<{
    sortPriority: number;
    stockVal: number;
    row: Record<string, unknown>;
  }> = [];

  for (const p of products) {
    if (!p.is_active) continue;
    if (!productMatchesFilters(p)) continue;

    const onHand = qtyByProduct.get(p.id) || 0;
    const exp = getProductExpiryStatus(p.expiry_date, p.expiry_alert_days);
    if (onHand <= 0.0005 && !exp) continue;

    const stockVal = Math.max(0, onHand) * Number(p.purchase_rate || 0);
    const soldInPeriod = soldProductIds.has(p.id);

    if (exp) {
      expiringStockValue += stockVal;
      expiringSkuCount += 1;
      if (exp.kind === "expired") expiredVal += stockVal;
      else nearExpVal += stockVal;
    } else if (!soldInPeriod && onHand > 0.0005) {
      slowVal += stockVal;
    } else {
      healthyMovingVal += stockVal;
    }

    if (!soldInPeriod && onHand > 0.0005) {
      deadStockValue += stockVal;
      deadSkuCount += 1;
    }

    if (exp || (!soldInPeriod && onHand > 0.0005)) {
      const statusLabel =
        exp?.kind === "expired"
          ? `Expired (${p.expiry_date})`
          : exp?.kind === "expiring"
            ? `${exp.label} (${p.expiry_date})`
            : "Zero sales in period";

      const sortPriority =
        exp?.kind === "expired" ? 1 : exp?.kind === "expiring" ? 2 : 3;

      deadStockCandidates.push({
        sortPriority,
        stockVal,
        row: {
          Code: p.code,
          Product: p.name_en,
          Company:
            (p.default_warehouse_id &&
              warehouseNameById.get(p.default_warehouse_id)) ||
            "—",
          Ingredients: p.ingredients?.length ? p.ingredients.join(", ") : "—",
          Crops: p.crop_types?.length ? p.crop_types.join(", ") : "—",
          "Batch #": p.batch_no || "—",
          "Expiry Date": p.expiry_date || "—",
          "Alert Status": statusLabel,
          "On-Hand Qty": Number(onHand.toFixed(2)),
          "Stock Value": Number(stockVal.toFixed(2)),
          "Last Sold (Period)": lastSoldByProduct.get(p.id) || "No sales",
        },
      });
    }
  }

  deadStockCandidates.sort(
    (a, b) => a.sortPriority - b.sortPriority || b.stockVal - a.stockVal,
  );
  const deadStockRows = deadStockCandidates.map((c) => c.row);

  const totalProfit = totalSales - totalCost;
  const marginPct = totalSales > 0.005 ? (totalProfit / totalSales) * 100 : 0;

  const topIngredients = [...ingredientBuckets.values()]
    .filter((b) => b.label !== "Unassigned ingredient" && b.sales > 0)
    .sort((a, b) => b.sales - a.sales)
    .slice(0, 6)
    .map((b) => ({ name: b.label, value: Number(b.sales.toFixed(2)) }));

  const topCrops = [...cropBuckets.values()]
    .filter((b) => b.label !== "General / Unassigned crop" && b.sales > 0)
    .sort((a, b) => b.sales - a.sales)
    .slice(0, 6)
    .map((b) => ({ name: b.label, value: Number(b.sales.toFixed(2)) }));

  const stockHealthMix = [
    { name: "Active moving", value: Number(healthyMovingVal.toFixed(2)) },
    { name: "Slow / off-season", value: Number(slowVal.toFixed(2)) },
    { name: "Expiring soon", value: Number(nearExpVal.toFixed(2)) },
    { name: "Expired", value: Number(expiredVal.toFixed(2)) },
  ].filter((x) => x.value > 0);

  return {
    kpis: {
      totalSales,
      totalProfit,
      marginPct,
      expiringStockValue,
      expiringSkuCount,
      deadStockValue,
      deadSkuCount,
    },
    charts: {
      topIngredients,
      topCrops,
      stockHealthMix,
    },
    ingredientRows,
    cropRows,
    deadStockRows,
    options: {
      warehouses,
      ingredients: allIngredientOptions,
      crops: allCropOptions,
    },
  };
}
