"use client";

import { ChartCard } from "@/components/analytics/chart-card";
import { DonutChart, TrendAreaChart } from "@/components/analytics/charts";
import { EditedSaleList } from "@/components/trading/edited-sale-list";
import { StatCard, StatsGrid } from "@/components/analytics/stat-card";
import { ExportButtons } from "@/components/reports/export-buttons";
import { DocumentRowActions } from "@/components/tables/document-row-actions";
import {
  stringOptions,
  TableFilterSelect,
  warehouseOptions,
} from "@/components/tables/table-filter-select";
import { TableScroll } from "@/components/tables/table-scroll";
import { TablePagination } from "@/components/tables/table-pagination";
import { TableToolbar } from "@/components/tables/table-toolbar";
import { Button } from "@/components/ui/button";
import { useSearchInput, useUrlTableState } from "@/hooks/use-url-table-state";
import type {
  DocumentListRow,
  DocumentListSummary,
} from "@/lib/queries/documents";
import {
  documentListConfigs,
  documentListExportRows,
  fetchDocumentsForExport,
} from "@/lib/queries/documents";
import type { PaginationMeta } from "@/lib/pagination";
import type { EditedSaleRef } from "@/lib/trading/edited-sales";
import { createClient } from "@/lib/supabase/client";
import { formatCompactPkr, formatPkr } from "@/lib/utils";
import {
  Banknote,
  CreditCard,
  FileText,
  Printer,
  ShoppingCart,
} from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

export type { DocumentListRow };

export function DocumentListTable({
  title,
  rows,
  pagination,
  summary,
  showPaymentFilter = false,
  showDateFilter = false,
  showPrint = false,
  enableBatchPrint = false,
  batchPrintHref = "/sales/invoices/print",
  warehouses = [],
  sectors = [],
  partyColumnLabel = "Customer",
  showCompanyColumn = true,
  showSectorColumn = false,
  showPurchaseColumns = false,
  enableExport = false,
  exportFilename = "documents",
  exportConfigKey,
  companyId,
  editedSales,
}: {
  title?: string;
  rows: DocumentListRow[];
  pagination: PaginationMeta;
  summary: DocumentListSummary;
  showPaymentFilter?: boolean;
  /** From / To date filters without requiring payment filter (purchases). */
  showDateFilter?: boolean;
  showPrint?: boolean;
  /** Show checkboxes + Print selected (sale invoices). */
  enableBatchPrint?: boolean;
  batchPrintHref?: string;
  warehouses?: Array<{ id: string; name: string }>;
  /** Distinct party sectors for the Sector filter (sale invoices). */
  sectors?: string[];
  partyColumnLabel?: string;
  /**
   * Sale invoices often mix brands on one bill — hide the single Company
   * column there. Filter dropdown can still narrow by warehouse when passed.
   */
  showCompanyColumn?: boolean;
  /** Show Sector column next to Customer (sale invoices). */
  showSectorColumn?: boolean;
  /** Extra purchase columns: company invoice #, gate pass, discounts, etc. */
  showPurchaseColumns?: boolean;
  enableExport?: boolean;
  exportFilename?: string;
  /** Which documentListConfigs key to use when exporting all filtered rows. */
  exportConfigKey?: keyof typeof documentListConfigs;
  companyId?: string;
  /** Sale invoices changed after the first save. Replaces the payment-mix card. */
  editedSales?: EditedSaleRef[];
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const dateFiltersOn = showPaymentFilter || showDateFilter;
  const filterKeys = useMemo(
    () => [
      ...(showPaymentFilter ? ["payment"] : []),
      ...(dateFiltersOn ? ["fromDate", "toDate"] : []),
      ...(warehouses.length ? ["warehouse"] : []),
      ...(showSectorColumn && sectors.length ? ["sector"] : []),
    ],
    [
      showPaymentFilter,
      dateFiltersOn,
      warehouses.length,
      showSectorColumn,
      sectors.length,
    ],
  );
  const { q, isPending, setPage, setPageSize, setQuery, setFilter, filters } =
    useUrlTableState(filterKeys);
  const search = useSearchInput(q, setQuery);
  const payment = (filters.payment || "all") as
    | "all"
    | "cash"
    | "credit"
    | "partial";
  const [selected, setSelected] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    setSelected(new Set());
  }, [
    q,
    filters.payment,
    filters.fromDate,
    filters.toDate,
    filters.warehouse,
    filters.sector,
    pagination.page,
    pagination.pageSize,
  ]);

  const pageIds = useMemo(() => rows.map((r) => r.id), [rows]);
  const allPageSelected =
    pageIds.length > 0 && pageIds.every((id) => selected.has(id));
  const selectedCount = selected.size;
  const colSpan =
    5 +
    (showSectorColumn ? 1 : 0) +
    (showCompanyColumn ? 1 : 0) +
    (showPaymentFilter ? 1 : 0) +
    (showPurchaseColumns ? 5 : 0) +
    (enableBatchPrint ? 1 : 0);

  const [exportRows, setExportRows] = useState<Record<string, unknown>[]>(() =>
    documentListExportRows(rows, {
      partyColumnLabel,
      purchaseRich: showPurchaseColumns,
    }),
  );
  const [exportLoading, setExportLoading] = useState(false);

  const loadExportRows = useCallback(async () => {
    if (!enableExport) return;
    const fallback = documentListExportRows(rows, {
      partyColumnLabel,
      purchaseRich: showPurchaseColumns,
    });
    if (!companyId || !exportConfigKey) {
      setExportRows(fallback);
      return;
    }
    setExportLoading(true);
    try {
      const sp: Record<string, string | string[] | undefined> = {};
      searchParams.forEach((v, k) => {
        sp[k] = v;
      });
      const list = await fetchDocumentsForExport(
        createClient(),
        companyId,
        sp,
        documentListConfigs[exportConfigKey],
        { showPaymentFilter },
      );
      setExportRows(
        documentListExportRows(list, {
          partyColumnLabel,
          purchaseRich: showPurchaseColumns,
        }),
      );
    } catch {
      setExportRows(fallback);
    } finally {
      setExportLoading(false);
    }
  }, [
    enableExport,
    companyId,
    exportConfigKey,
    searchParams,
    showPaymentFilter,
    rows,
    partyColumnLabel,
    showPurchaseColumns,
  ]);

  useEffect(() => {
    setExportRows(
      documentListExportRows(rows, {
        partyColumnLabel,
        purchaseRich: showPurchaseColumns,
      }),
    );
  }, [rows, partyColumnLabel, showPurchaseColumns]);

  useEffect(() => {
    if (!enableExport) return;
    void loadExportRows();
  }, [enableExport, loadExportRows]);

  function toggleOne(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function togglePage() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        for (const id of pageIds) next.delete(id);
      } else {
        for (const id of pageIds) next.add(id);
      }
      return next;
    });
  }

  function printSelected() {
    if (!selectedCount) return;
    const ids = [...selected].join(",");
    router.push(`${batchPrintHref}?ids=${encodeURIComponent(ids)}`);
  }

  return (
    <div className="space-y-6">
      <StatsGrid>
        <StatCard
          label="In filter"
          value={pagination.total}
          format="number"
          icon={FileText}
          hint={title || "Documents matching filter"}
        />
        <StatCard
          label="Filtered total"
          value={summary.totalAmount}
          format="money"
          icon={ShoppingCart}
          hint="Documents matching current filters"
        />
        {showPaymentFilter ? (
          <>
            <button
              type="button"
              className="text-left"
              onClick={() => setFilter("payment", "cash")}
            >
              <StatCard
                label="Cash"
                value={summary.cashTotal}
                format="money"
                icon={Banknote}
                tone={payment === "cash" ? "brand" : "ok"}
                hint="Click to filter table"
              />
            </button>
            <button
              type="button"
              className="text-left"
              onClick={() => setFilter("payment", "credit")}
            >
              <StatCard
                label="Credit / partial"
                value={summary.creditTotal}
                format="money"
                icon={CreditCard}
                tone={payment === "credit" ? "brand" : "warn"}
                hint="Click to filter table"
              />
            </button>
          </>
        ) : (
          <StatCard
            label="Avg document"
            value={
              pagination.total ? summary.totalAmount / pagination.total : 0
            }
            format="money"
            tone="neutral"
            hint="Average of filtered documents"
          />
        )}
      </StatsGrid>

      <div className={editedSales ? "grid gap-4 lg:grid-cols-4" : "grid gap-4 lg:grid-cols-3"}>
        <ChartCard
          className="lg:col-span-2"
          title="Daily total"
          subtitle="Matching filters"
        >
          <TrendAreaChart data={summary.trend} valueLabel="Amount" />
        </ChartCard>
        {showPaymentFilter ? (
          <ChartCard title="Payment mix" subtitle="Matching filters">
            <DonutChart
              data={summary.mix}
              centerValue={formatCompactPkr(summary.totalAmount)}
              centerLabel="Total"
            />
          </ChartCard>
        ) : (
          <ChartCard title="Summary" subtitle="Filtered amount">
            <div className="flex h-full min-h-[220px] flex-col justify-center gap-3">
              <p className="text-sm text-[var(--muted)]">Filtered total</p>
              <p className="font-[family-name:var(--font-display)] text-3xl font-semibold">
                {formatPkr(summary.totalAmount)}
              </p>
              <p className="text-xs text-[var(--muted)]">
                {pagination.total} documents · server-paginated below
              </p>
            </div>
          </ChartCard>
        )}
        {editedSales ? (
          <ChartCard title="Edited bills" subtitle="Newest change first">
            <EditedSaleList rows={editedSales} />
          </ChartCard>
        ) : null}
      </div>

      <div>
        <TableToolbar
          query={search.query}
          onQueryChange={search.onQueryChange}
          onFocus={search.onFocus}
          onBlur={search.onBlur}
          placeholder={
            showSectorColumn
              ? `Search doc #, ${partyColumnLabel.toLowerCase()}, or sector...`
              : `Search doc #, ${partyColumnLabel.toLowerCase()} code or name...`
          }
          resultCount={pagination.total}
          totalCount={pagination.total}
          filters={
            <div className="flex flex-wrap items-center gap-2">
              {showPaymentFilter ? (
                <TableFilterSelect
                  label="Payment"
                  value={payment === "all" ? "" : payment}
                  allLabel="All"
                  options={[
                    { value: "cash", label: "Cash" },
                    { value: "credit", label: "Credit" },
                    { value: "partial", label: "Partial" },
                  ]}
                  loading={isPending}
                  onChange={(value) => setFilter("payment", value)}
                />
              ) : null}
              {dateFiltersOn ? (
                <>
                  <label className="inline-flex items-center gap-1.5">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                      From
                    </span>
                    <input
                      type="date"
                      value={filters.fromDate || ""}
                      onChange={(e) =>
                        setFilter("fromDate", e.target.value || null)
                      }
                      className="h-9 rounded-lg border border-[var(--border)] bg-white px-2 text-sm"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1.5">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                      To
                    </span>
                    <input
                      type="date"
                      value={filters.toDate || ""}
                      onChange={(e) =>
                        setFilter("toDate", e.target.value || null)
                      }
                      className="h-9 rounded-lg border border-[var(--border)] bg-white px-2 text-sm"
                    />
                  </label>
                </>
              ) : null}
              {warehouses.length ? (
                <TableFilterSelect
                  label="Company"
                  value={filters.warehouse || ""}
                  options={warehouseOptions(warehouses)}
                  loading={isPending}
                  onChange={(value) => setFilter("warehouse", value)}
                />
              ) : null}
              {showSectorColumn && sectors.length ? (
                <TableFilterSelect
                  label="Sector"
                  value={filters.sector || ""}
                  options={stringOptions(sectors)}
                  loading={isPending}
                  onChange={(value) => setFilter("sector", value)}
                />
              ) : null}
              {enableBatchPrint ? (
                <Button
                  type="button"
                  size="sm"
                  disabled={!selectedCount}
                  onClick={printSelected}
                  title={
                    selectedCount
                      ? `Print ${selectedCount} selected invoice(s)`
                      : "Select invoices with the checkboxes first"
                  }
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print selected{selectedCount ? ` (${selectedCount})` : ""}
                </Button>
              ) : null}
              {enableExport ? (
                <div className="flex items-center gap-2">
                  {exportLoading ? (
                    <span className="text-[10px] text-[var(--muted)]">
                      Preparing export…
                    </span>
                  ) : null}
                  <ExportButtons
                    rows={exportRows}
                    filename={exportFilename}
                    title={title || "Documents"}
                    printId="document-list-export"
                  />
                </div>
              ) : null}
            </div>
          }
        />

        {enableBatchPrint && selectedCount ? (
          <p className="mb-2 text-xs text-[var(--muted)]">
            {selectedCount} selected on this page · Print opens one job with each
            invoice on its own page.
          </p>
        ) : null}

        <div className="table-shell">
          <TableScroll loading={isPending}>
            <table>
              <thead>
                <tr>
                  {enableBatchPrint ? (
                    <th className="w-10">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-[var(--brand)]"
                        checked={allPageSelected}
                        onChange={togglePage}
                        aria-label="Select all on this page"
                        title="Select all on this page"
                      />
                    </th>
                  ) : null}
                  <th>Doc #</th>
                  <th>Date</th>
                  <th>{partyColumnLabel}</th>
                  {showSectorColumn ? <th>Sector</th> : null}
                  {showCompanyColumn ? <th>Company</th> : null}
                  {showPurchaseColumns ? <th>Company inv #</th> : null}
                  {showPurchaseColumns ? <th>Gate pass</th> : null}
                  {showPurchaseColumns ? <th>Co. inv date</th> : null}
                  {showPurchaseColumns ? <th>Discount</th> : null}
                  {showPurchaseColumns ? <th>Diff</th> : null}
                  {showPaymentFilter ? <th>Payment</th> : null}
                  <th>Total</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.length ? (
                  rows.map((inv) => {
                    const discount =
                      Number(inv.discountTotal || 0) +
                      Number(inv.extraDiscount || 0);
                    const diff = Number(inv.amountDifference || 0);
                    return (
                      <tr
                        key={inv.id}
                        className={
                          enableBatchPrint && selected.has(inv.id)
                            ? "bg-[var(--surface-2)]/70"
                            : undefined
                        }
                      >
                        {enableBatchPrint ? (
                          <td>
                            <input
                              type="checkbox"
                              className="h-4 w-4 accent-[var(--brand)]"
                              checked={selected.has(inv.id)}
                              onChange={() => toggleOne(inv.id)}
                              aria-label={`Select ${inv.docNo}`}
                            />
                          </td>
                        ) : null}
                        <td className="font-medium">
                          {inv.docNo}
                          {inv.syncPending ? (
                            <span
                              className="ml-2 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-800 dark:text-amber-200"
                              title="Saved on this device; waiting to sync"
                            >
                              Pending sync
                            </span>
                          ) : null}
                          {inv.typeBadge ? (
                            <span
                              className="ml-2 inline-flex items-center rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-900 dark:text-amber-200"
                              title="Old/manual sale — no software invoice"
                            >
                              {inv.typeBadge}
                            </span>
                          ) : null}
                          {inv.edited ? (
                            <span
                              className="ml-2 inline-flex items-center rounded-full bg-sky-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-sky-800 dark:text-sky-200"
                              title="Changed after it was first saved"
                            >
                              Edited
                            </span>
                          ) : null}
                          {showPurchaseColumns && inv.narration ? (
                            <p
                              className="mt-0.5 max-w-[14rem] truncate text-[11px] font-normal text-[var(--muted)]"
                              title={inv.narration}
                            >
                              {inv.narration}
                            </p>
                          ) : null}
                        </td>
                        <td>{inv.date}</td>
                        <td>
                          {inv.partyBadge ? (
                            <span className="inline-flex rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-700">
                              {inv.partyBadge}
                            </span>
                          ) : (
                            inv.partyLabel
                          )}
                        </td>
                        {showSectorColumn ? (
                          <td>{inv.sectorLabel || "—"}</td>
                        ) : null}
                        {showCompanyColumn ? (
                          <td>{inv.warehouseLabel || "—"}</td>
                        ) : null}
                        {showPurchaseColumns ? (
                          <td>{inv.supplierBillNo || "—"}</td>
                        ) : null}
                        {showPurchaseColumns ? (
                          <td>{inv.gatePassNo || "—"}</td>
                        ) : null}
                        {showPurchaseColumns ? (
                          <td>{inv.companyInvoiceDate || "—"}</td>
                        ) : null}
                        {showPurchaseColumns ? (
                          <td>{discount > 0.005 ? formatPkr(discount) : "—"}</td>
                        ) : null}
                        {showPurchaseColumns ? (
                          <td>
                            {Math.abs(diff) > 0.005 ? formatPkr(diff) : "—"}
                          </td>
                        ) : null}
                        {showPaymentFilter ? (
                          <td className="text-xs font-semibold uppercase">
                            {inv.paymentType || "—"}
                          </td>
                        ) : null}
                        <td>{formatPkr(inv.total)}</td>
                        <td>
                          <DocumentRowActions
                            title={inv.docNo}
                            href={inv.href}
                            table={inv.table}
                            id={inv.id}
                            linesTable={inv.linesTable}
                            linesFk={inv.linesFk}
                            showPrint={showPrint}
                            fields={[
                              { label: "Doc #", value: inv.docNo },
                              { label: "Date", value: inv.date },
                              {
                                label: partyColumnLabel,
                                value: inv.partyLabel,
                              },
                              ...(showSectorColumn
                                ? [
                                    {
                                      label: "Sector",
                                      value: inv.sectorLabel || "—",
                                    },
                                  ]
                                : []),
                              ...(showCompanyColumn
                                ? [
                                    {
                                      label: "Company",
                                      value: inv.warehouseDetails
                                        ? `${inv.warehouseLabel || "All companies"} (${inv.warehouseDetails})`
                                        : inv.warehouseLabel || "—",
                                    },
                                  ]
                                : []),
                              ...(inv.paymentType
                                ? [
                                    {
                                      label: "Payment",
                                      value: inv.paymentType,
                                    },
                                  ]
                                : []),
                              {
                                label: "Total",
                                value: formatPkr(inv.total),
                              },
                              ...(inv.extraFields || []),
                            ]}
                          />
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td
                      colSpan={colSpan}
                      className="py-8 text-center text-[var(--muted)]"
                    >
                      No documents match this filter.
                    </td>
                  </tr>
                )}
              </tbody>
              {rows.length ? (
                <tfoot>
                  <tr className="border-t-2 border-[var(--border)] bg-[var(--surface-2,var(--bg))] font-semibold">
                    <td colSpan={colSpan - 2}>
                      Total ({pagination.total}{" "}
                      {pagination.total === 1 ? "entry" : "entries"})
                    </td>
                    <td>{formatPkr(summary.totalAmount)}</td>
                    <td />
                  </tr>
                </tfoot>
              ) : null}
            </table>
          </TableScroll>
          <TablePagination
            page={pagination.page}
            totalPages={pagination.totalPages}
            pageSize={pagination.pageSize}
            total={pagination.total}
            from={pagination.from}
            to={pagination.to}
            loading={isPending}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </div>
      </div>

      {enableExport && exportRows.length ? (
        <div
          className="print-sheet hidden print:block"
          data-print-id="document-list-export"
        >
          <h1 className="mb-2 text-lg font-semibold">{title || "Documents"}</h1>
          <p className="mb-3 text-xs text-[var(--muted)]">
            {exportRows.length} row(s) · printed{" "}
            {new Date().toLocaleString()}
          </p>
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr>
                {Object.keys(exportRows[0] || {}).map((key) => (
                  <th
                    key={key}
                    className="border border-[var(--border)] px-1.5 py-1 text-left"
                  >
                    {key}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {exportRows.map((row, idx) => (
                <tr key={idx}>
                  {Object.keys(exportRows[0] || {}).map((key) => (
                    <td
                      key={key}
                      className="border border-[var(--border)] px-1.5 py-1"
                    >
                      {row[key] == null || row[key] === ""
                        ? "—"
                        : String(row[key])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
