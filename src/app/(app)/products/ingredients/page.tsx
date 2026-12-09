import { IngredientsManager } from "@/components/products/ingredients-manager";
import { PageHeading } from "@/components/ui/create-dialog";
import { effectivePermissions } from "@/lib/access/permissions";
import { hasPesticideAccess, requireCompanyContext } from "@/lib/auth";
import type { ProductIngredient } from "@/lib/types/database";
import { redirect } from "next/navigation";

export default async function ProductIngredientsPage() {
  const { supabase, company, profile, user, membership, offline } =
    await requireCompanyContext();

  if (!hasPesticideAccess(profile, user)) {
    redirect("/products");
  }

  if (offline) {
    const { renderOnlineOnlyModule } = await import(
      "@/lib/offline/render-offline-page"
    );
    return renderOnlineOnlyModule(
      "Ingredients",
      "Managing active ingredients requires an active internet connection.",
    );
  }

  const permissions = effectivePermissions(
    membership,
    Boolean(profile?.is_super_admin),
  );

  const { data } = await supabase
    .from("product_ingredients")
    .select("*")
    .eq("company_id", company.id)
    .order("name", { ascending: true });

  return (
    <div className="animate-rise space-y-6">
      <PageHeading
        title="Active Ingredients"
        description="Manage pesticide technical / active ingredients and link one or multiple to each product."
      />
      <IngredientsManager
        companyId={company.id}
        organizationId={company.organization_id}
        initialIngredients={(data || []) as ProductIngredient[]}
        canEdit={permissions.includes("edit_products")}
      />
    </div>
  );
}
