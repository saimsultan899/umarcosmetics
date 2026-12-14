import { ProductsView } from "@/components/products/products-view";
import { PageSkeleton } from "@/components/ui/page-skeleton";
import { effectivePermissions } from "@/lib/access/permissions";
import {
  hasImportAccess,
  hasPesticideAccess,
  requireCompanyContext,
} from "@/lib/auth";
import { LIST_STATS_COOKIE } from "@/lib/list-stats-revision";
import { fetchProductList, type ProductListResult } from "@/lib/queries/products";
import type { Warehouse } from "@/lib/types/database";
import { cookies } from "next/headers";
import { Suspense } from "react";

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const statsRevision = (await cookies()).get(LIST_STATS_COOKIE)?.value || "";
  const { supabase, user, company, offline, membership, profile } =
    await requireCompanyContext();
  const pesticideEnabled = hasPesticideAccess(profile, user);
  const permissions = effectivePermissions(
    membership,
    Boolean(profile?.is_super_admin),
  );

  let initialData: ProductListResult | null = null;
  let initialWarehouses: Warehouse[] = [];

  if (!offline) {
    try {
      const [{ data: warehouses }, list] = await Promise.all([
        supabase
          .from("warehouses")
          .select("*")
          .eq("company_id", company.id)
          .eq("is_active", true)
          .order("name"),
        fetchProductList(supabase, company.id, sp, { statsRevision }),
      ]);
      initialWarehouses = (warehouses as Warehouse[]) || [];
      initialData = list;
    } catch {
      initialData = null;
    }
  }

  return (
    <Suspense fallback={<PageSkeleton />}>
      <ProductsView
        company={company}
        initialData={initialData}
        initialWarehouses={initialWarehouses}
        initialOffline={offline}
        canEdit={permissions.includes("edit_products")}
        canInactivate={permissions.includes("inactivate_records")}
        canDelete={
          membership?.role === "org_admin" ||
          Boolean(profile?.is_super_admin)
        }
        canImport={
          hasImportAccess(profile, user, company) &&
          permissions.includes("edit_products")
        }
        pesticideEnabled={pesticideEnabled}
      />
    </Suspense>
  );
}
