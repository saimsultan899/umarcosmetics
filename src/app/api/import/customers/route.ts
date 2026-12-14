import {
  isImportGateError,
  requireImportApiAccess,
} from "@/lib/import/guard";
import { NextResponse } from "next/server";

type CustomerImportRowInput = {
  rowNumber: number;
  partyId?: string;
  code?: string;
  name?: string;
  city?: string;
  sector?: string;
  phone?: string;
  mobile?: string;
  address?: string;
  contactPerson?: string;
  openingBalance?: string | number;
  creditLimit?: string | number;
  crops?: string;
};

type CustomerImportRowResult = {
  rowNumber: number;
  status: "success" | "error";
  code?: string;
  errorMessage?: string;
};

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    companyId?: string;
    mode?: "new" | "update";
    rows?: CustomerImportRowInput[];
  } | null;

  const gate = await requireImportApiAccess(
    body?.companyId || "",
    "edit_customers",
  );
  if (isImportGateError(gate)) return gate;

  const { admin, company } = gate;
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

  const results: CustomerImportRowResult[] = [];

  if (mode === "update") {
    for (const row of rows) {
      const partyId = String(row.partyId || "").trim();
      const name = String(row.name || "").trim();
      if (!partyId || !name) {
        results.push({
          rowNumber: row.rowNumber,
          status: "error",
          errorMessage: "Missing customer ID or name",
        });
        continue;
      }

      const updateData: Record<string, unknown> = { name_en: name };
      if (row.city) updateData.city = String(row.city).trim();
      if (row.sector) updateData.route = String(row.sector).trim();
      if (row.phone) updateData.phone = String(row.phone).trim();
      if (row.mobile) updateData.mobile = String(row.mobile).trim();
      if (row.address) updateData.address = String(row.address).trim();
      if (row.contactPerson) {
        updateData.contact_person = String(row.contactPerson).trim();
      }
      if (row.openingBalance !== undefined && row.openingBalance !== "") {
        updateData.opening_balance = Number(row.openingBalance) || 0;
      }
      if (row.creditLimit !== undefined && row.creditLimit !== "") {
        updateData.credit_limit = Number(row.creditLimit) || 0;
      }
      if (row.crops && String(row.crops).trim()) {
        updateData.crop_types = String(row.crops)
          .split(",")
          .map((c) => c.trim())
          .filter(Boolean);
      }

      const { data: updated, error: updateError } = await admin
        .from("parties")
        .update(updateData)
        .eq("id", partyId)
        .eq("company_id", company.id)
        .select("id, party_code")
        .maybeSingle();

      if (updateError || !updated) {
        results.push({
          rowNumber: row.rowNumber,
          status: "error",
          errorMessage:
            updateError?.message || "Customer not found in this company",
        });
      } else {
        results.push({
          rowNumber: row.rowNumber,
          status: "success",
          code: updated.party_code,
        });
      }
    }

    return NextResponse.json({ results });
  }

  // Insert ("new") mode
  const { data: existingParties } = await admin
    .from("parties")
    .select("party_code, party_subtype")
    .eq("company_id", company.id);

  const existingCodes = new Set(
    (existingParties || []).map((p) => String(p.party_code || "").toLowerCase()),
  );
  let autoCounter =
    (existingParties || []).filter((p) => p.party_subtype === "customer")
      .length + 1;

  for (const row of rows) {
    const name = String(row.name || "").trim();
    if (!name) {
      results.push({
        rowNumber: row.rowNumber,
        status: "error",
        errorMessage: "Customer name is required",
      });
      continue;
    }

    let customerCode = String(row.code || "").trim();
    if (!customerCode) {
      while (
        existingCodes.has(`cust${String(autoCounter).padStart(4, "0")}`)
      ) {
        autoCounter += 1;
      }
      customerCode = `CUST${String(autoCounter).padStart(4, "0")}`;
      autoCounter += 1;
    }

    if (existingCodes.has(customerCode.toLowerCase())) {
      results.push({
        rowNumber: row.rowNumber,
        status: "error",
        errorMessage: "Customer code already exists",
      });
      continue;
    }

    const parsedCrops = row.crops
      ? String(row.crops)
          .split(",")
          .map((c) => c.trim())
          .filter(Boolean)
      : [];

    const { error: insertError } = await admin.from("parties").insert({
      organization_id: company.organization_id,
      company_id: company.id,
      party_code: customerCode,
      name_en: name,
      party_type: "PARTY",
      party_subtype: "customer",
      city: String(row.city || "").trim() || null,
      route: String(row.sector || "").trim() || null,
      phone: String(row.phone || "").trim() || null,
      mobile: String(row.mobile || "").trim() || null,
      address: String(row.address || "").trim() || null,
      contact_person: String(row.contactPerson || "").trim() || null,
      opening_balance: Number(row.openingBalance) || 0,
      credit_limit: Number(row.creditLimit) || 0,
      ...(parsedCrops.length ? { crop_types: parsedCrops } : {}),
      is_active: true,
    });

    if (insertError) {
      results.push({
        rowNumber: row.rowNumber,
        status: "error",
        errorMessage: insertError.message,
      });
    } else {
      existingCodes.add(customerCode.toLowerCase());
      results.push({
        rowNumber: row.rowNumber,
        status: "success",
        code: customerCode,
      });
    }
  }

  return NextResponse.json({ results });
}
