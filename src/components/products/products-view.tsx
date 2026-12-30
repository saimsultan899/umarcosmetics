"use client";

import { ProductForm } from "@/components/forms/product-form";
import { ImportProductsDialog } from "@/components/import/import-products-dialog";
import { BulkOpeningStockButton } from "@/components/products/bulk-opening-stock-dialog";
import { ShareProductListButton } from "@/components/products/share-product-list-dialog";
import { ProductsTable } from "@/components/tables/products-table";
import {
  CreateDialogButton,
  PageHeading,
} from "@/components/ui/create-dialog";
import { PageSkeleton } from "@/components/ui/page-skeleton";
import { useProductsList } from "@/hooks/use-products-list";
import type { ProductListResult } from "@/lib/queries/products";
import type { Company, Warehouse } from "@/lib/types/database";
import { FlaskConical, Upload } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

export function ProductsView({
  company,
  initialData,
  initialWarehouses,
  initialOffline = false,
  canEdit = false,
  canInactivate = false,
  canDelete = false,
  canImport = false,
  pesticideEnabled = false,
}: {
  company: Company;
  initialData?: ProductListResult | null;
  initialWarehouses?: Warehouse[];
  initialOffline?: boolean;
  canEdit?: boolean;
  canInactivate?: boolean;
  canDelete?: boolean;
  canImport?: boolean;
  pesticideEnabled?: boolean;
}) {
  const searchParams = useSearchParams();
  const view = searchParams.get("view") || undefined;

  const { data, warehouses, loading, refetch } = useProductsList({
    companyId: company.id,
    initialData,
    initialWarehouses,
    initialOffline,
  });

  if (loading && !data) {
    return <PageSkeleton />;
  }

  const currentData = data || {
    products: [],
    pagination: { page: 1, pageSize: 24 as const, total: 0, totalPages: 1, from: 0, to: 0 },
    stats: {
      total: 0,
      stockValue: 0,
      purchaseValue: 0,
      withReorder: 0,
      lowStock: 0,
      makerBars: [],
      topStock: [],
      health: [],
    },
    stockValueByCode: {},
    stockQtyById: {},
    lowStockCodes: [],
  };

  return (
    <div className="animate-rise space-y-6">
      <PageHeading
        title="Products"
        description="Inventory masters with rates, packing, and reorder levels. Expired customer returns are held in Expiry Warehouse, not saleable stock."
        actions={
          <>
            <ShareProductListButton
              company={company}
              warehouses={warehouses}
              offline={initialOffline}
            />
            {pesticideEnabled ? (
              <>
                <Link
                  href="/products/ingredients"
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] bg-white px-3 text-xs font-semibold text-[var(--ink)] hover:border-emerald-600 hover:bg-emerald-50 hover:text-emerald-800"
                >
                  <FlaskConical className="h-3.5 w-3.5 text-emerald-700" />
                  Ingredients
                </Link>
                <Link
                  href="/products/expiry"
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] bg-white px-3 text-xs font-semibold text-[var(--ink)] hover:border-amber-600 hover:bg-amber-50 hover:text-amber-800"
                >
                  Product expiry
                </Link>
              </>
            ) : null}
            <Link
              href="/inventory/expiry"
              className="inline-flex h-8 items-center rounded-md border border-[var(--border)] bg-white px-3 text-xs font-semibold text-[var(--ink)] hover:border-[var(--brand)] hover:bg-[var(--brand-soft)] hover:text-[var(--brand-strong)]"
            >
              Expiry warehouse
            </Link>
            {canEdit ? (
              <>
                {pesticideEnabled && !initialOffline ? (
                  <BulkOpeningStockButton
                    companyId={company.id}
                    warehouses={warehouses}
                    onSaved={refetch}
                  />
                ) : null}
                {canImport ? (
                  <CreateDialogButton
                    label="Import products"
                    title="Import products from file"
                    description="Upload CSV or Excel file to create multiple products at once"
                    variant="secondary"
                    icon={Upload}
                    size="xl"
                  >
                    <ImportProductsDialog
                      companyId={company.id}
                      organizationId={company.organization_id}
                      warehouses={warehouses}
                      onDone={refetch}
                    />
                  </CreateDialogButton>
                ) : null}
                <CreateDialogButton
                  label="Add product"
                  title="Add product"
                  description="Create a catalog item with rates and packing"
                  size="xl"
                >
                  <ProductForm
                    companyId={company.id}
                    organizationId={company.organization_id}
                    warehouses={warehouses}
                    pesticideEnabled={pesticideEnabled}
                    onDone={refetch}
                  />
                </CreateDialogButton>
              </>
            ) : null}
          </>
        }
      />

      <ProductsTable
        products={currentData.products}
        pagination={currentData.pagination}
        stats={currentData.stats}
        warehouses={warehouses}
        companyId={company.id}
        organizationId={company.organization_id}
        stockValueByCode={currentData.stockValueByCode}
        stockQtyById={currentData.stockQtyById}
        lowStockCodes={currentData.lowStockCodes}
        initialView={view}
        canEdit={canEdit}
        canInactivate={canInactivate}
        pesticideEnabled={pesticideEnabled}
        canDelete={canDelete}
        onChanged={refetch}
      />
    </div>
  );
}
