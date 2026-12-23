import { SectorSheetTable } from "@/components/reports/sector-sheet-table";
import { requireCompanyContext } from "@/lib/auth";
import { fetchRecoverySheet } from "@/lib/queries/recovery-sheet";
import { PrintButton } from "@/components/ui/print-button";

export default async function RouteSheetsPage() {
  const { supabase, company, offline } = await requireCompanyContext();
  if (offline) {
    const { OfflineSectorSheetsPage } = await import(
      "@/components/offline/offline-field-pages"
    );
    return (
      <OfflineSectorSheetsPage
        companyId={company.id}
        companyName={company.name}
      />
    );
  }
  const sheet = await fetchRecoverySheet(supabase, {
    companyId: company.id,
    asOf: new Date().toISOString().slice(0, 10),
  });

  const rows = sheet.filter((r) => Number(r.balance) > 0.005);

  return (
    <div className="animate-rise space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-[family-name:var(--font-display)] text-3xl font-semibold">
            Sector sheets
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Printable dues list for salesman market visits
          </p>
        </div>
        <PrintButton label="Print sector sheet" />
      </div>

      <SectorSheetTable rows={rows} companyName={company.name} />
    </div>
  );
}
