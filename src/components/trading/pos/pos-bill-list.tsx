"use client";

import { cn, formatNumber, formatPkr } from "@/lib/utils";
import { Minus, Plus, ShoppingBag, Trash2 } from "lucide-react";
import { roundMoney, type PosCartLine, type PosMode } from "./types";

export function BillLine({
  line,
  index,
  highlighted,
  onUpdate,
  onRemove,
}: {
  line: PosCartLine;
  index: number;
  highlighted: boolean;
  onUpdate: (
    patch: Partial<Pick<PosCartLine, "qty" | "rate" | "discountPct">>,
  ) => void;
  onRemove: () => void;
}) {
  return (
    <div
      className={cn(
        "px-3.5 py-2.5 transition-colors duration-200",
        index % 2 === 1 ? "bg-slate-50/50" : "bg-white",
        highlighted && "bg-emerald-50/90",
      )}
    >
      {/* Top row: Item Name + Line Total */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-slate-900">
            {line.product_name}
          </p>
          {line.maxReturnQty !== undefined ? (
            <p className="text-[11px] text-slate-400">
              max {formatNumber(line.maxReturnQty, 0)}
            </p>
          ) : null}
        </div>
        <span className="shrink-0 text-sm font-bold tabular-nums text-slate-900">
          {formatPkr(line.amount)}
        </span>
      </div>

      {/* Compact bottom row: [– qty +] stepper, × rate, discount chip, delete */}
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label={`Decrease quantity for ${line.product_name}`}
            onClick={() => onUpdate({ qty: roundMoney(line.qty - 1) })}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-100 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)]"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <input
            type="number"
            min="0"
            step="any"
            aria-label={`Quantity for ${line.product_name}`}
            value={line.qty}
            onChange={(e) => onUpdate({ qty: Number(e.target.value) || 0 })}
            className="h-8 w-11 rounded-lg border border-slate-200 bg-white px-1 text-center text-xs font-semibold tabular-nums text-slate-900 focus:border-[var(--brand)] focus:outline-none focus:ring-2 focus:ring-[var(--brand)]/20"
          />
          <button
            type="button"
            aria-label={`Increase quantity for ${line.product_name}`}
            onClick={() => onUpdate({ qty: roundMoney(line.qty + 1) })}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-100 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)]"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-600">
          <label className="inline-flex h-8 items-center gap-1">
            <span className="text-slate-400">×</span>
            <input
              type="number"
              min="0"
              step="any"
              aria-label={`Rate for ${line.product_name}`}
              value={line.rate}
              onChange={(e) => onUpdate({ rate: Number(e.target.value) || 0 })}
              className="h-7 w-16 !rounded-none !border-0 !border-b !border-transparent bg-transparent !px-1 !py-0.5 text-right text-xs font-medium tabular-nums text-slate-800 !shadow-none hover:!border-slate-300 focus:!border-[var(--brand)] focus:outline-none"
            />
          </label>

          <label className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs">
            <span className="text-slate-500">Disc</span>
            <input
              type="number"
              min="0"
              max="100"
              step="any"
              aria-label={`Discount percent for ${line.product_name}`}
              value={line.discountPct || ""}
              placeholder="0"
              onChange={(e) =>
                onUpdate({ discountPct: Number(e.target.value) || 0 })
              }
              className="h-6 w-11 !rounded-none !border-0 !border-b !border-transparent bg-transparent !px-0.5 !py-0 text-right text-xs font-semibold tabular-nums text-slate-800 !shadow-none hover:!border-slate-400 focus:!border-[var(--brand)] focus:outline-none"
            />
            <span className="text-slate-500">%</span>
          </label>

          <button
            type="button"
            aria-label={`Remove ${line.product_name} from bill`}
            onClick={onRemove}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

export function BillList({
  posMode = "sale",
  cart,
  totalQty,
  highlightedId,
  onUpdateLine,
  onRemoveLine,
}: {
  posMode?: PosMode;
  cart: PosCartLine[];
  totalQty: number;
  highlightedId: string | null;
  onUpdateLine: (
    productId: string,
    patch: Partial<Pick<PosCartLine, "qty" | "rate" | "discountPct">>,
  ) => void;
  onRemoveLine: (productId: string) => void;
}) {
  return (
    <section
      aria-label={posMode === "return" ? "Current return" : "Current bill"}
      className={cn(
        "flex h-full min-h-0 flex-col overflow-hidden rounded-xl border bg-white shadow-sm",
        posMode === "return" ? "border-amber-300" : "border-slate-200",
      )}
    >
      {/* Sticky Header */}
      <div className="flex shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4 py-3">
        <div className="flex items-center gap-2">
          <ShoppingBag
            className={cn(
              "h-4 w-4",
              posMode === "return" ? "text-amber-600" : "text-slate-500",
            )}
          />
          <h2 className="text-sm font-semibold text-slate-900">
            {posMode === "return" ? "Sale Return Items" : "Current Bill"}
          </h2>
        </div>
        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-slate-700">
          {cart.length} {cart.length === 1 ? "item" : "items"} ·{" "}
          {formatNumber(totalQty, 0)} qty
        </span>
      </div>

      {/* Scrollable Line Items */}
      <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-slate-200">
        {cart.length ? (
          cart.map((line, index) => (
            <BillLine
              key={line.product_id}
              line={line}
              index={index}
              highlighted={highlightedId === line.product_id}
              onUpdate={(patch) => onUpdateLine(line.product_id, patch)}
              onRemove={() => onRemoveLine(line.product_id)}
            />
          ))
        ) : (
          <div className="flex h-full min-h-[240px] flex-col items-center justify-center p-6 text-center text-slate-400">
            <ShoppingBag className="mb-2.5 h-9 w-9 opacity-45" />
            <p className="text-sm font-medium text-slate-600">
              Scan or search to add items
            </p>
            <p className="mt-1 text-xs">
              Press{" "}
              <kbd className="rounded border border-slate-200 px-1 py-0.5 font-mono text-[10px]">
                F2
              </kbd>{" "}
              to jump to search
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
