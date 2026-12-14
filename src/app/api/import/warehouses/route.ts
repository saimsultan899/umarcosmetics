import {
  isImportGateError,
  requireImportApiAccess,
} from "@/lib/import/guard";
import { NextResponse } from "next/server";

type WarehouseImportRowInput = {
  rowNumber: number;
  name?: string;
  code?: string;
  address?: string;
};

type WarehouseImportRowResult = {
  rowNumber: number;
  status: "success" | "error";
  errorMessage?: string;
};

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    companyId?: string;
    rows?: WarehouseImportRowInput[];
  } | null;

  const gate = await requireImportApiAccess(
    body?.companyId || "",
    "edit_products",
  );
  if (isImportGateError(gate)) return gate;

  const { admin, company } = gate;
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

  const { data: existingWarehouses } = await admin
    .from("warehouses")
    .select("name, code")
    .eq("company_id", company.id);

  const existingNames = new Set(
    (existingWarehouses || []).map((w) => String(w.name || "").toLowerCase()),
  );
  const existingCodes = new Set(
    (existingWarehouses || [])
      .filter((w) => w.code)
      .map((w) => String(w.code).toLowerCase()),
  );

  const results: WarehouseImportRowResult[] = [];

  for (const row of rows) {
    const name = String(row.name || "").trim();
    const code = String(row.code || "").trim();
    const address = String(row.address || "").trim();

    if (!name) {
      results.push({
        rowNumber: row.rowNumber,
        status: "error",
        errorMessage: "Company / warehouse name is required",
      });
      continue;
    }

    if (existingNames.has(name.toLowerCase())) {
      results.push({
        rowNumber: row.rowNumber,
        status: "error",
        errorMessage: "Company / warehouse name already exists",
      });
      continue;
    }

    if (code && existingCodes.has(code.toLowerCase())) {
      results.push({
        rowNumber: row.rowNumber,
        status: "error",
        errorMessage: "Company / warehouse code already exists",
      });
      continue;
    }

    const { error: insertError } = await admin.from("warehouses").insert({
      organization_id: company.organization_id,
      company_id: company.id,
      name,
      code: code || null,
      address: address || null,
      is_active: true,
    });

    if (insertError) {
      results.push({
        rowNumber: row.rowNumber,
        status: "error",
        errorMessage: insertError.message,
      });
    } else {
      existingNames.add(name.toLowerCase());
      if (code) existingCodes.add(code.toLowerCase());
      results.push({
        rowNumber: row.rowNumber,
        status: "success",
      });
    }
  }

  return NextResponse.json({ results });
}
