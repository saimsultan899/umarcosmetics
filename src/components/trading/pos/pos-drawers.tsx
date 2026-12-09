"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatReportInvNo } from "@/lib/reports/helpers";
import { cn, formatNumber, formatPkr } from "@/lib/utils";
import { X } from "lucide-react";
import Link from "next/link";
import {
  formatBal,
  type CustomerCreditRow,
  type TodayInvoiceRow,
} from "./types";

export function TodaySalesModal({
  todayStats,
  todayInvoices,
  onReturnInvoice,
  onClose,
}: {
  todayStats: {
    count: number;
    totalSales: number;
    cashCollected: number;
    creditSales: number;
  };
  todayInvoices: TodayInvoiceRow[];
  onReturnInvoice: (invoiceId: string) => void;
  onClose: () => void;
}) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Today's POS Sales"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Today&apos;s POS &amp; Counter Sales
            </h2>
            <p className="text-xs text-slate-500">
              {todayStats.count} bills · Total {formatPkr(todayStats.totalSales)} (Cash{" "}
              {formatPkr(todayStats.cashCollected)} / Credit{" "}
              {formatPkr(todayStats.creditSales)})
            </p>
          </div>
          <button
            type="button"
            aria-label="Close Today's Sales dialog"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-4">
          {todayInvoices.length ? (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-left text-slate-500">
                  <th className="py-2 pr-2">Bill No</th>
                  <th className="py-2 pr-2">Customer</th>
                  <th className="py-2 pr-2">Mode</th>
                  <th className="py-2 pr-2 text-right">Bill</th>
                  <th className="py-2 pr-2 text-right">Paid</th>
                  <th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {todayInvoices.map((inv) => (
                  <tr key={inv.id} className="text-slate-800">
                    <td className="py-2 pr-2 font-semibold tabular-nums">
                      {formatReportInvNo(inv.invoice_no) || inv.invoice_no}
                    </td>
                    <td className="py-2 pr-2">{inv.party_name}</td>
                    <td className="py-2 pr-2">
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase",
                          inv.payment_type === "cash"
                            ? "bg-emerald-50 text-emerald-700"
                            : inv.payment_type === "partial"
                              ? "bg-sky-50 text-sky-700"
                              : "bg-amber-50 text-amber-800",
                        )}
                      >
                        {inv.payment_type}
                      </span>
                    </td>
                    <td className="py-2 pr-2 text-right font-semibold tabular-nums">
                      {formatPkr(inv.grand_total)}
                    </td>
                    <td className="py-2 pr-2 text-right tabular-nums">
                      {formatPkr(inv.amount_paid)}
                    </td>
                    <td className="py-2 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onReturnInvoice(inv.id)}
                          className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                        >
                          Return
                        </button>
                        <Link
                          href={`/sales/invoices/${inv.id}`}
                          className="font-semibold text-[var(--brand)] hover:underline"
                        >
                          View / Print
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="py-10 text-center text-sm text-slate-500">
              No sales posted today yet.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

export function CustomerCreditModal({
  creditSearch,
  onCreditSearchChange,
  drawerLoading,
  filteredCreditRows,
  onSelectCustomer,
  onClose,
}: {
  creditSearch: string;
  onCreditSearchChange: (val: string) => void;
  drawerLoading: boolean;
  filteredCreditRows: CustomerCreditRow[];
  onSelectCustomer: (row: CustomerCreditRow) => void;
  onClose: () => void;
}) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Customer Credit and Balances"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Customer Credit &amp; Balances
            </h2>
            <p className="text-xs text-slate-500">
              Click any customer to select them for billing in POS.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close Customer Credit dialog"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="border-b border-slate-200 px-4 py-2.5">
          <Input
            aria-label="Search customer credit records"
            value={creditSearch}
            onChange={(e) => onCreditSearchChange(e.target.value)}
            placeholder="Search customer by name, code, route, phone..."
            className="h-9 rounded-lg text-xs"
          />
        </div>
        <div className="flex-1 overflow-y-auto p-4">
          {drawerLoading ? (
            <p className="py-10 text-center text-sm text-slate-500">
              Loading customer balances…
            </p>
          ) : filteredCreditRows.length ? (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-left text-slate-500">
                  <th className="py-2 pr-2">Customer</th>
                  <th className="py-2 pr-2">Route / Phone</th>
                  <th className="py-2 pr-2 text-right">Limit</th>
                  <th className="py-2 pr-2 text-right">Balance</th>
                  <th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredCreditRows.map((c) => (
                  <tr key={c.party_id} className="text-slate-800">
                    <td className="py-2 pr-2">
                      <p className="font-medium">{c.name_en}</p>
                      <p className="text-[10px] text-slate-400">
                        {c.party_code}
                      </p>
                    </td>
                    <td className="py-2 pr-2 text-slate-500">
                      {[c.route, c.phone].filter(Boolean).join(" · ") || "—"}
                    </td>
                    <td className="py-2 pr-2 text-right tabular-nums">
                      {c.credit_limit > 0
                        ? formatNumber(c.credit_limit, 0)
                        : "—"}
                    </td>
                    <td
                      className={cn(
                        "py-2 pr-2 text-right font-semibold tabular-nums",
                        c.balance > 0.005
                          ? "text-amber-700"
                          : c.balance < -0.005
                            ? "text-emerald-700"
                            : "text-slate-400",
                      )}
                    >
                      {formatBal(c.balance)}
                    </td>
                    <td className="py-2 text-right">
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        aria-label={`Select customer ${c.name_en}`}
                        onClick={() => onSelectCustomer(c)}
                      >
                        Select
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="py-10 text-center text-sm text-slate-500">
              No customers found.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
