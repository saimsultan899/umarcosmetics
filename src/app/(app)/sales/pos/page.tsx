import { PosTerminal } from "@/components/trading/pos-terminal";
import { effectivePermissions } from "@/lib/access/permissions";
import { hasPosAccess, requireCompanyContext } from "@/lib/auth";
import { redirect } from "next/navigation";

export default async function RetailPosPage() {
  const { supabase, company, profile, user, membership, offline } =
    await requireCompanyContext();

  if (!hasPosAccess(profile, user)) {
    redirect(membership?.role === "salesman" ? "/field" : "/dashboard");
  }

  const permissions = effectivePermissions(
    membership,
    Boolean(profile?.is_super_admin),
  );
  if (!permissions.includes("create_invoices")) {
    redirect(membership?.role === "salesman" ? "/field" : "/dashboard");
  }

  let organizationName: string | null = null;
  if (!offline) {
    const { data: orgRow } = await supabase
      .from("organizations")
      .select("name")
      .eq("id", company.organization_id)
      .maybeSingle();
    organizationName = orgRow?.name ?? null;
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      <PosTerminal
        key={company.id}
        company={company}
        organizationName={organizationName}
        preparedBy={company.prepared_by?.trim() || null}
        offline={offline}
      />
    </div>
  );
}
