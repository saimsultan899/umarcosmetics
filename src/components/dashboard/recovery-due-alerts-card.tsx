"use client";

import { ChartCard } from "@/components/analytics/chart-card";
import { formatReportInvNo } from "@/lib/reports/helpers";
import { cn, formatPkr } from "@/lib/utils";
import { AlertTriangle, BellRing, CalendarClock, Phone } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

export type RecoveryDueAlertRow = {
  invoice_id: string;
  invoice_no: string;
  invoice_date: string;
  recovery_due_date: string;
  party_id: string;
  party_code: string;
  party_name: string;
  party_mobile: string | null;
  route: string | null;
  salesman_name: string | null;
  grand_total: number;
  amount_paid: number;
  bill_due: number;
  party_balance: number;
  days_diff: number;
  urgency: "overdue" | "due_today" | "upcoming";
};

function urgencyLabel(row: RecoveryDueAlertRow) {
  if (row.urgency === "overdue") {
    const days = Math.abs(row.days_diff);
    return `${days}d overdue`;
  }
  if (row.urgency === "due_today") {
    return "Due today";
  }
  return row.days_diff === 1 ? "In 1 day" : `In ${row.days_diff} days`;
}

export function RecoveryDueAlertsCard({
  rows,
}: {
  rows: RecoveryDueAlertRow[];
}) {
  const [tab, setTab] = useState<"all" | "overdue" | "due_today" | "upcoming">(
    "all",
  );

  const counts = useMemo(() => {
    let overdue = 0;
    let dueToday = 0;
    let upcoming = 0;
    let overdueAmount = 0;
    let dueTodayAmount = 0;
    let upcomingAmount = 0;
    for (const r of rows) {
      const due = Number(r.bill_due || 0);
      if (r.urgency === "overdue") {
        overdue += 1;
        overdueAmount += due;
      } else if (r.urgency === "due_today") {
        dueToday += 1;
        dueTodayAmount += due;
      } else {
        upcoming += 1;
        upcomingAmount += due;
      }
    }
    return {
      overdue,
      dueToday,
      upcoming,
      overdueAmount,
      dueTodayAmount,
      upcomingAmount,
    };
  }, [rows]);

  const filtered = useMemo(() => {
    if (tab === "all") return rows;
    return rows.filter((r) => r.urgency === tab);
  }, [rows, tab]);

  if (!rows.length) {
    return null;
  }

  return (
    <ChartCard
      title="Customer recovery alerts"
      subtitle={`Overdue (${counts.overdue} · ${formatPkr(counts.overdueAmount)}) · Due today (${counts.dueToday} · ${formatPkr(counts.dueTodayAmount)}) · Upcoming 7d (${counts.upcoming} · ${formatPkr(counts.upcomingAmount)})`}
      action={
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: "all", label: `All (${rows.length})` },
              { key: "overdue", label: `Overdue (${counts.overdue})` },
              { key: "due_today", label: `Today (${counts.dueToday})` },
              { key: "upcoming", label: `Upcoming (${counts.upcoming})` },
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={cn(
                "rounded-full px-2.5 py-1 text-xs font-semibold transition",
                tab === item.key
                  ? item.key === "overdue"
                    ? "bg-rose-600 text-white"
                    : item.key === "due_today"
                      ? "bg-amber-600 text-white"
                      : "bg-[var(--brand)] text-white"
                  : "border border-[var(--border)] bg-white text-[var(--muted)] hover:text-[var(--ink)]",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[780px] text-sm">
          <thead className="border-b border-[var(--border)] text-left text-xs uppercase tracking-wide text-[var(--muted)]">
            <tr>
              <th className="py-2 pr-3">Status</th>
              <th className="py-2 pr-3">Due date</th>
              <th className="py-2 pr-3">Customer</th>
              <th className="py-2 pr-3">Sector / Phone</th>
              <th className="py-2 pr-3">Bill #</th>
              <th className="py-2 pr-3 text-right">Bill due</th>
              <th className="py-2 pr-3 text-right">Party bal.</th>
              <th className="py-2 text-right">Action</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td
                  colSpan={8}
                  className="py-6 text-center text-sm text-[var(--muted)]"
                >
                  No recovery alerts in this category.
                </td>
              </tr>
            ) : (
              filtered.slice(0, 15).map((r) => (
                <tr
                  key={r.invoice_id}
                  className={cn(
                    "border-b border-[var(--border)]/60 last:border-b-0",
                    r.urgency === "overdue"
                      ? "bg-rose-50/45"
                      : r.urgency === "due_today"
                        ? "bg-amber-50/55"
                        : "",
                  )}
                >
                  <td className="py-2.5 pr-3">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold",
                        r.urgency === "overdue"
                          ? "bg-rose-100 text-rose-800"
                          : r.urgency === "due_today"
                            ? "bg-amber-100 text-amber-900"
                            : "bg-sky-100 text-sky-800",
                      )}
                    >
                      {r.urgency === "overdue" ? (
                        <AlertTriangle className="h-3 w-3" />
                      ) : r.urgency === "due_today" ? (
                        <BellRing className="h-3 w-3" />
                      ) : (
                        <CalendarClock className="h-3 w-3" />
                      )}
                      {urgencyLabel(r)}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3 tabular-nums font-medium">
                    {r.recovery_due_date}
                  </td>
                  <td className="py-2.5 pr-3">
                    <Link
                      href={`/reports/accounts?view=ledger&party=${r.party_id}`}
                      className="font-medium text-[var(--ink)] hover:text-[var(--brand)] hover:underline"
                    >
                      {r.party_code ? `${r.party_code} — ` : ""}
                      {r.party_name}
                    </Link>
                    {r.salesman_name ? (
                      <div className="text-[11px] text-[var(--muted)]">
                        Salesman: {r.salesman_name}
                      </div>
                    ) : null}
                  </td>
                  <td className="py-2.5 pr-3 text-xs text-[var(--muted)]">
                    <div>{r.route || "—"}</div>
                    {r.party_mobile ? (
                      <div className="inline-flex items-center gap-1 text-[11px]">
                        <Phone className="h-3 w-3" />
                        {r.party_mobile}
                      </div>
                    ) : null}
                  </td>
                  <td className="py-2.5 pr-3">
                    <Link
                      href={`/sales/invoices/${r.invoice_id}`}
                      className="font-medium text-[var(--brand)] hover:underline"
                    >
                      {formatReportInvNo(r.invoice_no) || r.invoice_no}
                    </Link>
                    <div className="text-[11px] text-[var(--muted)]">
                      {r.invoice_date}
                    </div>
                  </td>
                  <td className="py-2.5 pr-3 text-right font-semibold tabular-nums text-rose-700">
                    {formatPkr(r.bill_due)}
                  </td>
                  <td className="py-2.5 pr-3 text-right tabular-nums text-[var(--ink)]">
                    {formatPkr(r.party_balance)}
                  </td>
                  <td className="py-2.5 text-right">
                    <Link
                      href="/vouchers/cash-receipt"
                      className="inline-flex h-7 items-center rounded-md border border-[var(--border)] bg-white px-2.5 text-xs font-semibold text-[var(--brand)] hover:bg-[var(--brand-soft)]"
                    >
                      Collect
                    </Link>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </ChartCard>
  );
}
