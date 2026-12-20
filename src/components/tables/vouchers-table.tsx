"use client";

import { ChartCard } from "@/components/analytics/chart-card";
import { RankBars, TrendAreaChart } from "@/components/analytics/charts";
import { StatCard, StatsGrid } from "@/components/analytics/stat-card";
import { DocumentRowActions } from "@/components/tables/document-row-actions";
import { TableScroll } from "@/components/tables/table-scroll";
import { TablePagination } from "@/components/tables/table-pagination";
import { TableToolbar } from "@/components/tables/table-toolbar";
import { TableFilterSelect, stringOptions } from "@/components/tables/table-filter-select";
import { CashReceiptView } from "@/components/vouchers/cash-receipt-view";
import { JournalVoucherView } from "@/components/vouchers/journal-voucher-view";
import { useSearchInput, useUrlTableState } from "@/hooks/use-url-table-state";
import type { SalesmanOption } from "@/lib/queries/salesmen";
import type { VoucherRow } from "@/lib/queries/vouchers";
import type { PaginationMeta } from "@/lib/pagination";
import type { Party } from "@/lib/types/database";
import { formatPkr } from "@/lib/utils";
import { Banknote, CalendarCheck, FileText, TrendingUp } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";

export function VouchersTable({
  vouchers,
  pagination,
  emptyLabel,
  detailBasePath,
  kind,
  showParty = false,
  sectors = [],
  salesmen = [],
  parties = [],
  companyId,
}: {
  vouchers: VoucherRow[];
  pagination: PaginationMeta;
  emptyLabel: string;
  detailBasePath: string;
  kind?: "CR" | "CP" | "JV";
  /** Customer and sector columns, plus sector filter (cash receipts). */
  showParty?: boolean;
  sectors?: string[];
  salesmen?: SalesmanOption[];
  parties?: Party[];
  companyId?: string;
}) {
  const isJv = kind === "JV";
  const filterKeys = [
    "fromDate",
    "toDate",
    ...(showParty && sectors.length ? ["sector"] : []),
    ...(showParty ? ["salesman"] : []),
    ...(isJv ? ["account"] : []),
  ];
  const { q, filters, isPending, setPage, setPageSize, setQuery, setFilter } =
    useUrlTableState(filterKeys);
  const search = useSearchInput(q, setQuery);
  const colSpan = showParty ? 8 : isJv ? 7 : 5;
  const accountOptions = parties
    .filter((p) => p.is_active !== false)
    .map((p) => ({
      value: p.id,
      label: [p.party_code, p.name_en].filter(Boolean).join(" — "),
    }));
  const salesmanOptions = [
    ...salesmen.map((s) => ({
      value: s.user_id,
      label: s.full_name || "Salesman",
    })),
    { value: "unassigned", label: "Unassigned" },
  ];

  const stats = useMemo(() => {
    const todayIso = new Date().toISOString().slice(0, 10);
    let pageTotal = 0;
    let todayTotal = 0;
    let todayCount = 0;
    const byDate = new Map<string, number>();
    const byAccount = new Map<string, number>();

    for (const v of vouchers) {
      const amt = Number(v.total_amount || 0);
      pageTotal += amt;
      if (v.voucher_date === todayIso) {
        todayTotal += amt;
        todayCount += 1;
      }
      if (v.voucher_date) {
        byDate.set(v.voucher_date, (byDate.get(v.voucher_date) || 0) + amt);
      }
      const acc = isJv
        ? v.debitLabel || v.creditLabel || "Journal"
        : v.partyLabel || v.narration || "Voucher";
      byAccount.set(acc, (byAccount.get(acc) || 0) + amt);
    }

    const trend = [...byDate.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, value]) => ({ name, value }));

    const topAccounts = [...byAccount.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, value]) => ({ name, value }));

    return {
      pageTotal,
      todayTotal,
      todayCount,
      avgAmount: vouchers.length ? pageTotal / vouchers.length : 0,
      trend,
      topAccounts,
    };
  }, [vouchers, isJv]);

  return (
    <div className="space-y-6">
      <StatsGrid>
        <StatCard
          label="Vouchers in filter"
          value={pagination.total}
          format="number"
          icon={FileText}
          hint="Matching current filters"
        />
        <StatCard
          label={
            pagination.total === vouchers.length
              ? "Filtered total"
              : "Current page total"
          }
          value={stats.pageTotal}
          format="money"
          icon={Banknote}
          tone="ok"
          hint={`${vouchers.length} voucher${vouchers.length === 1 ? "" : "s"} shown`}
        />
        <StatCard
          label="Today's total"
          value={stats.todayTotal}
          format="money"
          icon={CalendarCheck}
          hint={`${stats.todayCount} voucher${stats.todayCount === 1 ? "" : "s"} today`}
        />
        <StatCard
          label="Avg voucher"
          value={stats.avgAmount}
          format="money"
          icon={TrendingUp}
          tone="neutral"
          hint="Average on current page"
        />
      </StatsGrid>

      <div className="grid gap-4 lg:grid-cols-3">
        <ChartCard
          className="lg:col-span-2"
          title="Daily total"
          subtitle="Current page"
        >
          <TrendAreaChart data={stats.trend} valueLabel="Amount" />
        </ChartCard>
        <ChartCard
          title={
            isJv
              ? "Top debit accounts"
              : showParty
                ? "Top customers"
                : "Top accounts"
          }
          subtitle="Current page"
        >
          <RankBars data={stats.topAccounts} />
        </ChartCard>
      </div>

      <div>
        <TableToolbar
        query={search.query}
        onQueryChange={search.onQueryChange}
        onFocus={search.onFocus}
        onBlur={search.onBlur}
        placeholder={
          showParty
            ? "Search voucher, customer, sector, or narration..."
            : isJv
              ? "Search voucher #, account, or narration..."
              : "Search vouchers..."
        }
        resultCount={pagination.total}
        totalCount={pagination.total}
        filters={
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                From
              </span>
              <input
                type="date"
                value={filters.fromDate || ""}
                onChange={(e) => setFilter("fromDate", e.target.value || null)}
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
                onChange={(e) => setFilter("toDate", e.target.value || null)}
                className="h-9 rounded-lg border border-[var(--border)] bg-white px-2 text-sm"
              />
            </label>
            {showParty && sectors.length ? (
              <TableFilterSelect
                label="Sector"
                value={filters.sector || ""}
                options={stringOptions(sectors)}
                loading={isPending}
                onChange={(value) => setFilter("sector", value)}
              />
            ) : null}
            {showParty ? (
              <TableFilterSelect
                label="Salesman"
                value={filters.salesman || ""}
                options={salesmanOptions}
                loading={isPending}
                onChange={(value) => setFilter("salesman", value)}
              />
            ) : null}
            {isJv && accountOptions.length ? (
              <TableFilterSelect
                label="Account"
                value={filters.account || ""}
                options={accountOptions}
                loading={isPending}
                onChange={(value) => setFilter("account", value)}
              />
            ) : null}
          </div>
        }
      />
      <div className="table-shell">
        <TableScroll loading={isPending}>
          <table>
            <thead>
              <tr>
                <th>Vr. No</th>
                <th>Date</th>
                {showParty ? <th>Customer</th> : null}
                {showParty ? <th>Sector</th> : null}
                {showParty ? <th>Salesman</th> : null}
                {isJv ? <th>Debit Account</th> : null}
                {isJv ? <th>Credit Account</th> : null}
                <th>Total</th>
                <th>Narration</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {vouchers.length ? (
                vouchers.map((v) => (
                  <tr key={v.id}>
                    <td className="font-medium">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Link
                          href={`${detailBasePath}/${v.id}`}
                          className="text-[var(--brand)] hover:underline"
                        >
                          {v.voucher_no}
                        </Link>
                        {v.paymentMethod === "incentive" ? (
                          <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-semibold text-violet-800">
                            Incentive
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td>{v.voucher_date}</td>
                    {showParty ? (
                      <td
                        className="max-w-[12rem] truncate"
                        title={v.partyDetail || v.partyLabel}
                      >
                        {v.partyLabel || "—"}
                      </td>
                    ) : null}
                    {showParty ? (
                      <td
                        className="max-w-[10rem] truncate"
                        title={v.sectorDetail || v.sectorLabel}
                      >
                        {v.sectorLabel || "—"}
                      </td>
                    ) : null}
                    {showParty ? (
                      <td className="max-w-[10rem] truncate">
                        {v.salesmanName || "Unassigned"}
                      </td>
                    ) : null}
                    {isJv ? (
                      <td
                        className="max-w-[13rem] truncate font-medium"
                        title={v.debitDetail || v.debitLabel}
                      >
                        {v.debitLabel || "—"}
                      </td>
                    ) : null}
                    {isJv ? (
                      <td
                        className="max-w-[13rem] truncate font-medium"
                        title={v.creditDetail || v.creditLabel}
                      >
                        {v.creditLabel || "—"}
                      </td>
                    ) : null}
                    <td className="tabular-nums">{formatPkr(v.total_amount)}</td>
                    <td className="text-[var(--muted)]">{v.narration || "—"}</td>
                    <td>
                      <DocumentRowActions
                        title={`Voucher ${v.voucher_no}`}
                        href={`${detailBasePath}/${v.id}`}
                        table="vouchers"
                        id={v.id}
                        linesTable="voucher_lines"
                        linesFk="voucher_id"
                        fields={[
                          { label: "Voucher #", value: v.voucher_no },
                          { label: "Date", value: v.voucher_date },
                          ...(showParty
                            ? [
                                {
                                  label: "Customer",
                                  value: v.partyDetail || v.partyLabel || "—",
                                },
                                {
                                  label: "Sector",
                                  value: v.sectorDetail || v.sectorLabel || "—",
                                },
                                {
                                  label: "Salesman",
                                  value: v.salesmanName || "Unassigned",
                                },
                              ]
                            : []),
                          ...(isJv
                            ? [
                                {
                                  label: "Debit account(s)",
                                  value: v.debitDetail || v.debitLabel || "—",
                                },
                                {
                                  label: "Credit account(s)",
                                  value: v.creditDetail || v.creditLabel || "—",
                                },
                              ]
                            : []),
                          { label: "Total", value: formatPkr(v.total_amount) },
                          { label: "Narration", value: v.narration || "—" },
                        ]}
                        viewClassName={
                          showParty
                            ? "max-w-[96vw] sm:max-w-4xl lg:max-w-5xl"
                            : isJv
                              ? "max-w-[96vw] sm:max-w-3xl lg:max-w-4xl"
                              : undefined
                        }
                        viewContent={
                          showParty && companyId ? (
                            <CashReceiptView
                              voucherId={v.id}
                              companyId={companyId}
                              fields={[
                                { label: "Voucher #", value: v.voucher_no },
                                { label: "Date", value: v.voucher_date },
                                {
                                  label: "Salesman",
                                  value: v.salesmanName || "Unassigned",
                                },
                                {
                                  label: "Total",
                                  value: formatPkr(v.total_amount),
                                },
                                {
                                  label: "Narration",
                                  value: v.narration || "—",
                                },
                              ]}
                            />
                          ) : isJv && companyId ? (
                            <JournalVoucherView
                              voucherId={v.id}
                              companyId={companyId}
                              fields={[
                                { label: "Voucher #", value: v.voucher_no },
                                { label: "Date", value: v.voucher_date },
                                {
                                  label: "Total",
                                  value: formatPkr(v.total_amount),
                                },
                                {
                                  label: "Narration",
                                  value: v.narration || "—",
                                },
                              ]}
                            />
                          ) : undefined
                        }
                      />
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={colSpan} className="py-8 text-center text-[var(--muted)]">
                    {emptyLabel}
                  </td>
                </tr>
              )}
            </tbody>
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
    </div>
  );
}
