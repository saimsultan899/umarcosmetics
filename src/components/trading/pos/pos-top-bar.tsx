"use client";

import type { Warehouse } from "@/lib/types/database";
import { cn, formatPkr } from "@/lib/utils";
import {
  History,
  PauseCircle,
  PlayCircle,
  RotateCcw,
  Users,
  WifiOff,
} from "lucide-react";
import type { HeldBill, PosMode, PriceMode } from "./types";

export function TopBar({
  posMode,
  onPosModeChange,
  todayStats,
  priceMode,
  onPriceModeChange,
  warehouses,
  resolvedWarehouse,
  onWarehouseChange,
  onOpenHistory,
  onOpenCredit,
  canHoldOrClear,
  onHoldBill,
  onClearBill,
  heldBills,
  onResumeHeldBill,
  online,
}: {
  posMode: PosMode;
  onPosModeChange: (mode: PosMode) => void;
  todayStats: {
    count: number;
    totalSales: number;
    cashCollected: number;
    creditSales: number;
  };
  priceMode: PriceMode;
  onPriceModeChange: (mode: PriceMode) => void;
  warehouses: Warehouse[];
  resolvedWarehouse: string;
  onWarehouseChange: (id: string) => void;
  onOpenHistory: () => void;
  onOpenCredit: () => void;
  canHoldOrClear: boolean;
  onHoldBill: () => void;
  onClearBill: () => void;
  heldBills: HeldBill[];
  onResumeHeldBill: (bill: HeldBill) => void;
  online: boolean;
}) {
  return (
    <div className="shrink-0 space-y-2">
      {!online ? (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900"
        >
          <span className="flex items-center gap-2">
            <WifiOff className="h-3.5 w-3.5 shrink-0" />
            Offline mode — bills are saved locally and will sync automatically when connected.
          </span>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-sm">
        {/* Group 1: Mode Switch + Live Stats Chips + Connection Dot */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div
            role="group"
            aria-label="POS transaction mode"
            className="flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-semibold"
          >
            <button
              type="button"
              aria-label="Switch to Sale mode"
              onClick={() => onPosModeChange("sale")}
              className={cn(
                "rounded-md px-2.5 py-1 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)]",
                posMode === "sale"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-500 hover:text-slate-800",
              )}
            >
              Sale
            </button>
            <button
              type="button"
              aria-label="Switch to Return mode"
              onClick={() => onPosModeChange("return")}
              className={cn(
                "rounded-md px-2.5 py-1 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500",
                posMode === "return"
                  ? "bg-amber-600 text-white shadow-xs"
                  : "text-slate-500 hover:text-slate-800",
              )}
            >
              Return
            </button>
          </div>

          <div className="hidden h-4 w-px bg-slate-200 sm:block" />

          <div
            className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1"
            title={online ? "Connected to server" : "Working offline"}
          >
            <span
              className={cn(
                "h-2 w-2 rounded-full",
                online ? "bg-emerald-500" : "bg-amber-500 animate-pulse",
              )}
            />
            <span className="font-medium text-slate-700">
              {online ? "Online" : "Offline"}
            </span>
          </div>

          <div className="hidden h-4 w-px bg-slate-200 sm:block" />

          <div className="flex items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1">
            <span className="text-slate-500">Bills</span>
            <strong className="tabular-nums text-slate-900">
              {todayStats.count}
            </strong>
          </div>
          <div className="flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1 text-emerald-800">
            <span>Cash</span>
            <strong className="tabular-nums">
              {formatPkr(todayStats.cashCollected)}
            </strong>
          </div>
          <div className="flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1 text-amber-800">
            <span>Credit</span>
            <strong className="tabular-nums">
              {formatPkr(todayStats.creditSales)}
            </strong>
          </div>
        </div>

        {/* Group 2: Rate / Warehouse + Quick Modals + Hold / Clear */}
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <select
            aria-label="Rate type"
            value={priceMode}
            onChange={(e) => onPriceModeChange(e.target.value as PriceMode)}
            className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800 focus:border-[var(--brand)] focus:outline-none focus:ring-2 focus:ring-[var(--brand)]/20"
          >
            <option value="retail">Retail Rate</option>
            <option value="sale">Sale Rate</option>
            <option value="wholesale">Wholesale Rate</option>
          </select>

          {warehouses.length > 1 ? (
            <select
              aria-label="Warehouse"
              value={resolvedWarehouse}
              onChange={(e) => onWarehouseChange(e.target.value)}
              className="h-8 max-w-[150px] truncate rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800 focus:border-[var(--brand)] focus:outline-none focus:ring-2 focus:ring-[var(--brand)]/20"
            >
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          ) : null}

          <div className="hidden h-4 w-px bg-slate-200 sm:block" />

          <button
            type="button"
            aria-label="Open Today's Sales"
            onClick={onOpenHistory}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)]"
          >
            <History className="h-3.5 w-3.5 text-slate-500" />
            <span>Today&apos;s Sales</span>
          </button>

          <button
            type="button"
            aria-label="Open Customer Credit Records"
            onClick={onOpenCredit}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)]"
          >
            <Users className="h-3.5 w-3.5 text-slate-500" />
            <span>Customer Credit</span>
          </button>

          <div className="hidden h-4 w-px bg-slate-200 sm:block" />

          <button
            type="button"
            aria-label="Hold current bill"
            disabled={!canHoldOrClear}
            onClick={onHoldBill}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:pointer-events-none disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)]"
          >
            <PauseCircle className="h-3.5 w-3.5" />
            <span>Hold</span>
          </button>

          <button
            type="button"
            aria-label="Clear current bill"
            disabled={!canHoldOrClear}
            onClick={onClearBill}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-rose-200 bg-transparent px-2.5 text-xs font-semibold text-rose-600 transition hover:bg-rose-50 disabled:pointer-events-none disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Clear</span>
          </button>
        </div>
      </div>

      {heldBills.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs shadow-sm">
          <span className="font-semibold text-slate-500">Parked bills:</span>
          {heldBills.map((hb) => (
            <button
              key={hb.id}
              type="button"
              aria-label={`Resume held bill ${hb.label}`}
              onClick={() => onResumeHeldBill(hb)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-medium text-slate-700 transition hover:border-[var(--brand)] hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)]"
            >
              <PlayCircle className="h-3.5 w-3.5 text-[var(--brand)]" />
              {hb.label} · {hb.savedAt}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
