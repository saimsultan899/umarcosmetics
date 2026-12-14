import {
  effectivePermissions,
  hasPermission,
  type PermissionKey,
} from "@/lib/access/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { readAuthCookieUser } from "@/lib/supabase/session";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

export type ImportApiGate = {
  supabase: SupabaseClient;
  admin: SupabaseClient;
  userId: string;
  isSuperAdmin: boolean;
  company: {
    id: string;
    organization_id: string;
  };
};

export function isImportGateError(
  value: ImportApiGate | NextResponse,
): value is NextResponse {
  return value instanceof NextResponse;
}

/**
 * Backend authorization guard for all bulk import endpoints (Products, Customers, Companies).
 * Enforces:
 * 1. Valid authenticated session
 * 2. Active company & non-suspended organization
 * 3. Active company membership (or platform super admin)
 * 4. Super Admin import flag granted on the user OR on the company (or platform super admin)
 * 5. Entity edit permission ('edit_products' or 'edit_customers')
 */
export async function requireImportApiAccess(
  companyId: string,
  requiredPermission: Extract<PermissionKey, "edit_products" | "edit_customers">,
): Promise<ImportApiGate | NextResponse> {
  const trimmedCompanyId = (companyId || "").trim();
  if (!trimmedCompanyId) {
    return NextResponse.json(
      { error: "Company ID is required." },
      { status: 400 },
    );
  }

  const supabase = await createClient();
  const jar = await cookies();
  const cookieUser = readAuthCookieUser(jar.getAll());
  if (!cookieUser?.id) {
    return NextResponse.json(
      { error: "Unauthorized. Please sign in again." },
      { status: 401 },
    );
  }

  const userId = cookieUser.id;
  const admin = createAdminClient();

  const [{ data: profile, error: profileError }, { data: company, error: companyError }] =
    await Promise.all([
      admin.from("profiles").select("*").eq("id", userId).maybeSingle(),
      admin
        .from("companies")
        .select("*, organizations!companies_organization_id_fkey(status)")
        .eq("id", trimmedCompanyId)
        .maybeSingle(),
    ]);

  if (profileError || !profile) {
    return NextResponse.json(
      { error: "User profile not found." },
      { status: 403 },
    );
  }

  if (companyError || !company) {
    return NextResponse.json(
      { error: "Company not found." },
      { status: 404 },
    );
  }

  const orgRel = Array.isArray(company.organizations)
    ? company.organizations[0]
    : company.organizations;
  if (!company.is_active || orgRel?.status === "suspended") {
    return NextResponse.json(
      { error: "This company is inactive or suspended." },
      { status: 403 },
    );
  }

  const isSuperAdmin = Boolean(profile.is_super_admin);

  const { data: member } = await admin
    .from("company_members")
    .select("role, permissions, is_active")
    .eq("company_id", trimmedCompanyId)
    .eq("user_id", userId)
    .maybeSingle();

  if (!isSuperAdmin && (!member || !member.is_active)) {
    return NextResponse.json(
      { error: "You do not have access to this company." },
      { status: 403 },
    );
  }

  const rawProfileImport = (profile as { import_enabled?: unknown }).import_enabled;
  const userImportEnabled =
    typeof rawProfileImport === "boolean"
      ? rawProfileImport
      : Boolean(cookieUser.importEnabled);
  const companyImportEnabled = Boolean(
    (company as { import_enabled?: unknown }).import_enabled,
  );

  if (!isSuperAdmin && !userImportEnabled && !companyImportEnabled) {
    return NextResponse.json(
      {
        error:
          "Bulk import is disabled for your account and company. Contact Super Admin to enable import access.",
      },
      { status: 403 },
    );
  }

  const permissions = effectivePermissions(
    member
      ? {
          role: member.role,
          permissions: (member.permissions as string[] | null) ?? null,
        }
      : null,
    isSuperAdmin,
  );

  if (!hasPermission(permissions, requiredPermission)) {
    return NextResponse.json(
      { error: "You do not have permission to edit these records." },
      { status: 403 },
    );
  }

  return {
    supabase,
    admin,
    userId,
    isSuperAdmin,
    company: {
      id: String(company.id),
      organization_id: String(company.organization_id),
    },
  };
}
