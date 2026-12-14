import {
  isImportGateError,
  requireImportApiAccess,
} from "@/lib/import/guard";
import { NextResponse } from "next/server";

type ProductImportRowInput = {
  rowNumber: number;
  code?: string;
  name?: string;
  manufacturer?: string;
  category?: string;
  barcode?: string;
  warehouseId?: string;
  productId?: string;
  purchaseRate?: string | number;
  retailRate?: string | number;
  wholesaleRate?: string | number;
  saleRate?: string | number;
  packing?: string | number;
  reorderLevel?: string | number;
  openingQty?: string | number;
};

type ProductImportRowResult = {
  rowNumber: number;
  status: "success" | "error";
  code?: string;
  errorMessage?: string;
};

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    companyId?: string;
    mode?: "new" | "update";
    rows?: ProductImportRowInput[];
  } | null;

  const gate = await requireImportApiAccess(
    body?.companyId || "",
    "edit_products",
  );
  if (isImportGateError(gate)) return gate;

  const { supabase, admin, company } = gate;
  const mode = body?.mode === "update" ? "update" : "new";
  const rows = Array.isArray(body?.rows) ? body.rows : [];

  if (!rows.length) {
    return NextResponse.json(
      { error: "No rows provided for import." },
      { status: 400 },
    );
  }
  if (rows.length > 500) {
    return NextResponse.json(
      { error: "Batch too large (max 500 rows per request)." },
      { status: 400 },
    );
  }

  const { data: companyWarehouses } = await admin
    .from("warehouses")
    .select("id")
    .eq("company_id", company.id);
  const validWarehouseIds = new Set(
    (companyWarehouses || []).map((w) => String(w.id)),
  );

  const results: ProductImportRowResult[] = [];

  if (mode === "update") {
    for (const row of rows) {
      const productId = (row.productId || "").trim();
      const warehouseId = (row.warehouseId || "").trim();
      if (!productId || !warehouseId) {
        results.push({
          rowNumber: row.rowNumber,
          status: "error",
          errorMessage: "Missing product ID or warehouse ID",
        });
        continue;
      }
      if (!validWarehouseIds.has(warehouseId)) {
        results.push({
          rowNumber: row.rowNumber,
          status: "error",
          errorMessage: "Selected warehouse does not belong to this company",
        });
        continue;
      }

      const { data: updated, error: updateError } = await admin
        .from("products")
        .update({ default_warehouse_id: warehouseId })
        .eq("id", productId)
        .eq("company_id", company.id)
        .select("id, code")
        .maybeSingle();

      if (updateError || !updated) {
        results.push({
          rowNumber: row.rowNumber,
          status: "error",
          errorMessage: updateError?.message || "Product not found in this company",
        });
      } else {
        results.push({
          rowNumber: row.rowNumber,
          status: "success",
          code: updated.code,
        });
      }
    }

    return NextResponse.json({ results });
  }

  // Insert ("new") mode
  const { data: existingProducts } = await admin
    .from("products")
    .select("code, barcode")
    .eq("company_id", company.id);

  const existingCodes = new Set(
    (existingProducts || []).map((p) => String(p.code || "").toLowerCase()),
  );
  const existingBarcodes = new Set(
    (existingProducts || [])
      .filter((p) => p.barcode)
      .map((p) => String(p.barcode).toLowerCase()),
  );

  let autoCounter = (existingProducts || []).length + 1;

  for (const row of rows) {
    const name = String(row.name || "").trim();
    const warehouseId = String(row.warehouseId || "").trim();
    if (!name) {
      results.push({
        rowNumber: row.rowNumber,
        status: "error",
        errorMessage: "Product name is required",
      });
      continue;
    }
    if (!warehouseId || !validWarehouseIds.has(warehouseId)) {
      results.push({
        rowNumber: row.rowNumber,
        status: "error",
        errorMessage: "Valid warehouse / stock company is required",
      });
      continue;
    }

    let productCode = String(row.code || "").trim();
    if (!productCode) {
      while (
        existingCodes.has(
          `prod${String(autoCounter).padStart(4, "0")}`,
        )
      ) {
        autoCounter += 1;
      }
      productCode = `PROD${String(autoCounter).padStart(4, "0")}`;
      autoCounter += 1;
    }

    if (existingCodes.has(productCode.toLowerCase())) {
      results.push({
        rowNumber: row.rowNumber,
        status: "error",
        errorMessage: "Product code already exists",
      });
      continue;
    }

    const barcode = String(row.barcode || "").trim();
    if (barcode && existingBarcodes.has(barcode.toLowerCase())) {
      results.push({
        rowNumber: row.rowNumber,
        status: "error",
        errorMessage: "Barcode already exists",
      });
      continue;
    }

    const packing = Math.max(1, parseInt(String(row.packing || "1"), 10) || 1);
    const purchaseRate = Number(row.purchaseRate) || 0;
    const retailRate = Number(row.retailRate) || 0;
    const wholesaleRate = Number(row.wholesaleRate) || 0;
    const saleRate = Number(row.saleRate) || 0;
    const reorderLevel = Math.max(0, Number(row.reorderLevel) || 0);
    const openingQty = Number(row.openingQty) || 0;

    // Prefer create_product RPC so opening_qty updates stock_balances properly.
    const rpcPayload = {
      organization_id: company.organization_id,
      company_id: company.id,
      code: productCode,
      name_en: name,
      manufacturer: String(row.manufacturer || "").trim() || null,
      category_group: String(row.category || "").trim() || null,
      barcode: barcode || null,
      default_warehouse_id: warehouseId,
      purchase_rate: purchaseRate,
      retail_rate: retailRate,
      wholesale_rate: wholesaleRate,
      sale_rate: saleRate,
      print_rate: saleRate,
      opening_rate: purchaseRate,
      packing,
      unit_type: packing > 1 ? "Carton" : "Unit",
      base_unit: "Unit",
      reorder_level: reorderLevel,
      opening_qty: openingQty,
      is_active: true,
    };

    const { error: rpcError } = await supabase.rpc("create_product", {
      p_payload: rpcPayload,
    });

    if (rpcError) {
      // If platform super admin is importing into a company without a direct membership row,
      // can_write_company inside create_product still passes for super_admin; otherwise report error cleanly.
      results.push({
        rowNumber: row.rowNumber,
        status: "error",
        errorMessage: rpcError.message,
      });
    } else {
      existingCodes.add(productCode.toLowerCase());
      if (barcode) existingBarcodes.add(barcode.toLowerCase());
      results.push({
        rowNumber: row.rowNumber,
        status: "success",
        code: productCode,
      });
    }
  }

  return NextResponse.json({ results });
}
