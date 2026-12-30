"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { StatCard, StatsGrid } from "@/components/analytics/stat-card";
import { getProductExpiryStatus } from "@/lib/products/expiry-status";
import { formatNumber, formatPkr } from "@/lib/utils";
import { AlertTriangle, CalendarClock, CheckCircle2, Package, Search } from "lucide-react";

export type ProductExpiryRow = {
  id: string;
  productId: string;
  code: string;
  name: string;
  warehouseId: string | null;
  warehouseName: string;
  categoryGroup: string | null;
  batchNo: string | null;
  expiryDate: string;
  alertDays: number;
  qty: number;
  onHandQty: number;
  purchaseRate: number;
  saleRate: number;
  source: "batch" | "product";
};

type StatusFilter = "all" | "expired" | "expiring" | "safe";

function computeDaysLeft(expiryDate: string, todayIso: string): number {
  const expMs = Date.parse(`${expiryDate.slice(0, 10)}T00:00:00Z`);
  const nowMs = Date.parse(`${todayIso}T00:00:00Z`);
  if (!Number.isFinite(expMs) || !Number.isFinite(nowMs)) return 0;
  return Math.floor((expMs - nowMs) / 86_400_000);
}

export function ProductExpiryView({
  rows,
  warehouses,
  todayIso,
}: {
  rows: ProductExpiryRow[];
  warehouses: Array<{ id: string; name: string }>;
  todayIso: string;
}) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [warehouseFilter, setWarehouseFilter] = useState("");
  const [query, setQuery] = useState("");

  const enriched = useMemo(() => {
    return rows.map((r) => {
      const daysLeft = computeDaysLeft(r.expiryDate, todayIso);
      const alertStatus = getProductExpiryStatus(r.expiryDate, r.alertDays, todayIso);
      const bucket: Exclude<StatusFilter, "all"> =
        alertStatus?.kind === "expired"
          ? "expired"
          : alertStatus?.kind === "expiring"
            ? "expiring"
            : "safe";
      const stockValue = Math.max(0, r.qty) * Math.max(0, r.purchaseRate);
      return { ...r, daysLeft, bucket, alertStatus, stockValue };
    });
  }, [rows, todayIso]);

  const stats = useMemo(() => {
    let expiredCount = 0;
    let expiredValue = 0;
    let expiringCount = 0;
    let expiringValue = 0;
    let safeCount = 0;
    let totalValue = 0;
    for (const r of enriched) {
      totalValue += r.stockValue;
      if (r.bucket === "expired") {
        expiredCount += 1;
        expiredValue += r.stockValue;
      } else if (r.bucket === "expiring") {
        expiringCount += 1;
        expiringValue += r.stockValue;
      } else {
        safeCount += 1;
      }
    }
    return {
      expiredCount,
      expiredValue,
      expiringCount,
      expiringValue,
      safeCount,
      totalValue,
    };
  }, [enriched]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return enriched.filter((r) => {
      if (statusFilter !== "all" && r.bucket !== statusFilter) return false;
      if (warehouseFilter && r.warehouseId !== warehouseFilter) return false;
      if (!q) return true;
      return (
        r.code.toLowerCase().includes(q) ||
        r.name.toLowerCase().includes(q) ||
        (r.batchNo || "").toLowerCase().includes(q) ||
        (r.categoryGroup || "").toLowerCase().includes(q) ||
        r.warehouseName.toLowerCase().includes(q)
      );
    });
  }, [enriched, statusFilter, warehouseFilter, query]);

  return (
    <div className="space-y-6">
      <StatsGrid>
        <StatCard
          label="Expired stock"
          value={String(stats.expiredCount)}
          hint={`Purchase value: ${formatPkr(stats.expiredValue)}`}
          icon={AlertTriangle}
          tone="danger"
        />
        <StatCard
          label="Expiring soon"
          value={String(stats.expiringCount)}
          hint={`Purchase value: ${formatPkr(stats.expiringValue)}`}
          icon={CalendarClock}
          tone="warn"
        />
        <StatCard
          label="Upcoming / safe"
          value={String(stats.safeCount)}
          hint="Beyond alert window"
          icon={CheckCircle2}
          tone="ok"
        />
        <StatCard
          label="Total expiry stock value"
          value={formatPkr(stats.totalValue)}
          hint={`${enriched.length} batch / product rows`}
          icon={Package}
          tone="brand"
        />
      </StatsGrid>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-white p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: "all", label: `All (${enriched.length})` },
              { key: "expired", label: `Expired (${stats.expiredCount})` },
              { key: "expiring", label: `Expiring soon (${stats.expiringCount})` },
              { key: "safe", label: `Upcoming (${stats.safeCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStatusFilter(tab.key)}
              className={
                statusFilter === tab.key
                  ? "rounded-full bg-[var(--brand)] px-3 py-1 text-xs font-semibold text-white"
                  : "rounded-full border border-[var(--border)] bg-slate-50 px-3 py-1 text-xs font-medium text-[var(--ink)] hover:bg-slate-100"
              }
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--muted)]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search code, product, batch #..."
              className="h-8 w-56 rounded-md border border-[var(--border)] bg-white pl-8 pr-3 text-xs text-[var(--ink)] outline-none focus:border-[var(--brand)]"
            />
          </div>
          <select
            value={warehouseFilter}
            onChange={(e) => setWarehouseFilter(e.target.value)}
            className="h-8 rounded-md border border-[var(--border)] bg-white px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brand)]"
          >
            <option value="">All companies</option>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="table-shell">
        <div className="overflow-x-auto">
          <table>
            <thead>
              <tr>
                <th>Code</th>
                <th>Product</th>
                <th>Company</th>
                <th>Batch #</th>
                <th>Expiry Date</th>
                <th>Status</th>
                <th className="text-right">Qty</th>
                <th className="text-right">Purchase Value</th>
                <th className="text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-sm text-[var(--muted)]">
                    No product expiry records match the current filter. Set expiry dates on products or in Opening Stock.
                  </td>
                </tr>
              ) : (
                filtered.map((r) => (
                  <tr key={r.id}>
                    <td className="font-mono text-xs font-semibold text-[var(--ink)]">
                      {r.code}
                    </td>
                    <td>
                      <div className="font-medium text-[var(--ink)]">{r.name}</div>
                      {r.categoryGroup ? (
                        <span className="mt-0.5 inline-block rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-800">
                          {r.categoryGroup}
                        </span>
                      ) : null}
                    </td>
                    <td className="text-xs text-[var(--muted)]">{r.warehouseName}</td>
                    <td className="font-mono text-xs text-[var(--ink)]">
                      {r.batchNo || "—"}
                    </td>
                    <td className="font-mono text-xs text-[var(--ink)]">
                      {r.expiryDate.slice(0, 10)}
                    </td>
                    <td>
                      {r.bucket === "expired" ? (
                        <span className="inline-flex items-center rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-800">
                          Expired ({Math.abs(r.daysLeft)}d ago)
                        </span>
                      ) : r.bucket === "expiring" ? (
                        <span className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                          {r.daysLeft === 0 ? "Expires today" : `Exp in ${r.daysLeft}d`}
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                          {r.daysLeft}d left
                        </span>
                      )}
                    </td>
                    <td className="text-right tabular-nums text-xs font-semibold text-[var(--ink)]">
                      {formatNumber(r.qty)}
                      {r.source === "batch" && r.onHandQty !== r.qty ? (
                        <div className="text-[10px] font-normal text-[var(--muted)]">
                          Total: {formatNumber(r.onHandQty)}
                        </div>
                      ) : null}
                    </td>
                    <td className="text-right tabular-nums text-xs font-semibold text-[var(--ink)]">
                      {formatPkr(r.stockValue)}
                    </td>
                    <td className="text-right">
                      <Link
                        href={`/products?q=${encodeURIComponent(r.code)}`}
                        className="inline-flex h-7 items-center rounded border border-[var(--border)] bg-white px-2.5 text-[11px] font-semibold text-[var(--ink)] hover:border-[var(--brand)] hover:text-[var(--brand-strong)]"
                      >
                        View
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
