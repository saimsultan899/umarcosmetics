"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import type { Party } from "@/lib/types/database";
import type { PaymentType } from "@/lib/types/trading";
import { cn, formatPkr } from "@/lib/utils";
import {
  AlertTriangle,
  Banknote,
  CreditCard,
  Loader2,
  Printer,
  RotateCcw,
  User,
  X,
} from "lucide-react";
import type { RefObject } from "react";
import { formatBal, roundMoney, type PosMode } from "./types";

export function PaymentPanel({
  posMode = "sale",
  linkedInvoiceNo,
  returnBillQuery,
  onReturnBillQueryChange,
  onLookupReturnBill,
  lookingUpBill = false,
  onClearLinkedInvoice,
  walkIn,
  onSelectWalkIn,
  partySearch,
  onPartySearchChange,
  partyId,
  onPartyChange,
  filteredCustomerOptions,
  selectedCustomer,
  previousBalance,
  projectedBalance,
  creditLimitExceeded,
  paymentType,
  onPaymentTypeChange,
  effectivePaymentType,
  totals,
  extraDiscount,
  onExtraDiscountChange,
  cashInputRef,
  cashTendered,
  onCashTenderedChange,
  changeDue,
  creditAdded,
  cashShortBy,
  narration,
  onNarrationChange,
  autoPrint,
  onAutoPrintChange,
  error,
  cartEmpty,
  submitting,
  onSubmitSale,
}: {
  posMode?: PosMode;
  linkedInvoiceNo?: string | null;
  returnBillQuery?: string;
  onReturnBillQueryChange?: (q: string) => void;
  onLookupReturnBill?: () => void;
  lookingUpBill?: boolean;
  onClearLinkedInvoice?: () => void;
  walkIn: boolean;
  onSelectWalkIn: (isWalkIn: boolean) => void;
  partySearch: string;
  onPartySearchChange: (q: string) => void;
  partyId: string;
  onPartyChange: (id: string) => void;
  filteredCustomerOptions: Party[];
  selectedCustomer: Party | null;
  previousBalance: number | null;
  projectedBalance: number | null;
  creditLimitExceeded: boolean;
  paymentType: PaymentType;
  onPaymentTypeChange: (type: PaymentType) => void;
  effectivePaymentType: PaymentType;
  totals: {
    subtotal: number;
    tradeDiscount: number;
    afterTrade: number;
    extraDiscount: number;
    billAmount: number;
    totalQty: number;
  };
  extraDiscount: string;
  onExtraDiscountChange: (val: string) => void;
  cashInputRef: RefObject<HTMLInputElement | null>;
  cashTendered: string;
  onCashTenderedChange: (val: string) => void;
  changeDue: number;
  creditAdded: number;
  cashShortBy: number;
  narration: string;
  onNarrationChange: (val: string) => void;
  autoPrint: boolean;
  onAutoPrintChange: (checked: boolean) => void;
  error: string | null;
  cartEmpty: boolean;
  submitting: boolean;
  onSubmitSale: (withPrint: boolean) => void;
}) {
  const isReturn = posMode === "return";
  const payDisabled = cartEmpty || submitting || (!isReturn && cashShortBy > 0.005);

  return (
    <section
      aria-label={isReturn ? "Return refund and checkout" : "Payment and checkout"}
      className={cn(
        "flex h-full min-h-0 flex-col overflow-hidden rounded-xl border bg-white shadow-sm",
        isReturn ? "border-amber-300" : "border-slate-200",
      )}
    >
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
        {isReturn ? (
          <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/70 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-amber-900">
                <RotateCcw className="h-3.5 w-3.5" />
                Return Against Bill (Optional)
              </span>
              {linkedInvoiceNo ? (
                <button
                  type="button"
                  onClick={onClearLinkedInvoice}
                  className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 text-[11px] font-semibold text-amber-900 border border-amber-300 hover:bg-amber-100"
                >
                  Bill #{linkedInvoiceNo}
                  <X className="h-3 w-3" />
                </button>
              ) : null}
            </div>
            {!linkedInvoiceNo ? (
              <div className="flex gap-1.5">
                <Input
                  aria-label="Enter bill number for return"
                  value={returnBillQuery || ""}
                  onChange={(e) => onReturnBillQueryChange?.(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      onLookupReturnBill?.();
                    }
                  }}
                  placeholder="Enter Bill No (e.g. SI-00012)..."
                  className="h-8 rounded-lg bg-white text-xs"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  loading={lookingUpBill}
                  onClick={onLookupReturnBill}
                  className="h-8 shrink-0 text-xs"
                >
                  Load
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}
        {/* 1. Customer Toggle (Walk-in / Account) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <User className="h-3.5 w-3.5" />
              Customer
            </span>
            <div className="flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-medium">
              <button
                type="button"
                aria-label="Bill Walk-in customer"
                onClick={() => onSelectWalkIn(true)}
                className={cn(
                  "rounded-md px-2.5 py-1 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)]",
                  walkIn
                    ? "bg-white font-semibold text-slate-900 shadow-xs"
                    : "text-slate-500 hover:text-slate-800",
                )}
              >
                Walk-in
              </button>
              <button
                type="button"
                aria-label="Bill Account or Credit customer"
                onClick={() => onSelectWalkIn(false)}
                className={cn(
                  "rounded-md px-2.5 py-1 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)]",
                  !walkIn
                    ? "bg-white font-semibold text-slate-900 shadow-xs"
                    : "text-slate-500 hover:text-slate-800",
                )}
              >
                Account
              </button>
            </div>
          </div>

          {!walkIn ? (
            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
              <Input
                aria-label="Filter customers"
                value={partySearch}
                onChange={(e) => onPartySearchChange(e.target.value)}
                placeholder="Search customer name, code, phone..."
                className="h-8 rounded-lg bg-white text-xs"
              />
              <Select
                aria-label="Select customer account"
                value={partyId}
                onChange={(e) => onPartyChange(e.target.value)}
                className="h-9 rounded-lg bg-white text-xs"
              >
                <option value="">Select customer…</option>
                {filteredCustomerOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.party_code ? `${c.party_code} — ` : ""}
                    {c.name_en}
                    {c.route ? ` (${c.route})` : ""}
                  </option>
                ))}
              </Select>

              {selectedCustomer ? (
                <div className="space-y-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Previous Balance</span>
                    <span
                      className={cn(
                        "font-semibold tabular-nums",
                        (previousBalance ?? 0) > 0.005
                          ? "text-amber-700"
                          : "text-emerald-700",
                      )}
                    >
                      {previousBalance === null
                        ? "Loading…"
                        : formatBal(previousBalance)}
                    </span>
                  </div>
                  {Number(selectedCustomer.credit_limit) > 0 ? (
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">Credit Limit</span>
                      <span className="tabular-nums text-slate-700">
                        {formatPkr(Number(selectedCustomer.credit_limit))}
                      </span>
                    </div>
                  ) : null}
                  {projectedBalance !== null ? (
                    <div className="flex items-center justify-between border-t border-slate-200 pt-1">
                      <span className="font-medium text-slate-700">
                        New Balance
                      </span>
                      <span
                        className={cn(
                          "font-bold tabular-nums",
                          creditLimitExceeded ? "text-rose-600" : "text-slate-900",
                        )}
                      >
                        {formatBal(projectedBalance)}
                      </span>
                    </div>
                  ) : null}
                  {creditLimitExceeded ? (
                    <p className="flex items-center gap-1 pt-0.5 text-[11px] font-medium text-rose-600">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      Exceeds credit limit
                    </p>
                  ) : null}
                </div>
              ) : null}

              {!isReturn ? (
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { key: "cash", label: "Paid (Cash)" },
                      { key: "partial", label: "Partial" },
                      { key: "credit", label: "Credit (Due)" },
                    ] as const
                  ).map((mode) => (
                    <button
                      key={mode.key}
                      type="button"
                      aria-label={`Set payment mode to ${mode.label}`}
                      onClick={() => onPaymentTypeChange(mode.key)}
                      className={cn(
                        "rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)]",
                        paymentType === mode.key
                          ? "border-slate-900 bg-slate-900 text-white"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100",
                      )}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* 2. Subtotal / Extra Discount */}
        <div className="space-y-1 border-t border-slate-200 pt-2 text-xs">
          <div className="flex justify-between">
            <span className="text-slate-500">Subtotal</span>
            <span className="font-medium tabular-nums text-slate-900">
              {formatPkr(totals.subtotal)}
            </span>
          </div>
          {totals.tradeDiscount > 0 ? (
            <div className="flex justify-between">
              <span className="text-slate-500">Item discount</span>
              <span className="tabular-nums text-emerald-700">
                -{formatPkr(totals.tradeDiscount)}
              </span>
            </div>
          ) : null}
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-500">Extra discount</span>
            <Input
              type="number"
              min="0"
              step="any"
              aria-label="Extra discount"
              value={extraDiscount}
              onChange={(e) => onExtraDiscountChange(e.target.value)}
              placeholder="0"
              className="h-7 w-24 rounded-lg text-right text-xs tabular-nums"
            />
          </div>
        </div>

        {/* 3. Total Payable / Refund Highlighted Card */}
        <div
          className={cn(
            "rounded-xl border px-3 py-2",
            isReturn
              ? "border-amber-200 bg-amber-50/70"
              : "border-slate-200 bg-slate-50",
          )}
        >
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            {isReturn ? "Total Refund / Credit" : "Total Payable"}
          </p>
          <p
            className={cn(
              "mt-0.5 text-2xl font-bold leading-tight tabular-nums sm:text-[28px]",
              isReturn ? "text-amber-700" : "text-[var(--brand)]",
            )}
          >
            {formatPkr(totals.billAmount)}
          </p>
        </div>

        {/* 4. Cash Received & Change / Short (Sale mode only) */}
        {isReturn ? null : effectivePaymentType !== "credit" ? (
          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <Banknote className="h-4 w-4 text-slate-500" />
                {effectivePaymentType === "partial"
                  ? "Cash Paid Now"
                  : "Cash Received"}
              </span>
              <input
                ref={cashInputRef}
                type="number"
                min="0"
                step="any"
                aria-label="Cash received"
                value={cashTendered}
                onChange={(e) => onCashTenderedChange(e.target.value)}
                placeholder={
                  effectivePaymentType === "partial"
                    ? "0.00"
                    : String(totals.billAmount)
                }
                className="h-8 w-28 rounded-lg border border-slate-200 bg-white px-2 text-right text-sm font-bold tabular-nums text-slate-900 focus:border-[var(--brand)] focus:outline-none focus:ring-2 focus:ring-[var(--brand)]/20"
              />
            </div>

            <div className="grid grid-cols-5 gap-1">
              <button
                type="button"
                aria-label="Set exact bill amount"
                onClick={() => onCashTenderedChange(String(totals.billAmount))}
                className="h-7 rounded-md border border-slate-200 bg-white text-[11px] font-semibold text-slate-700 transition hover:border-slate-400 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)]"
              >
                Exact
              </button>
              {[100, 500, 1000, 5000].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  aria-label={`Add Rs ${amt} to cash received`}
                  onClick={() =>
                    onCashTenderedChange(
                      String(roundMoney((Number(cashTendered) || 0) + amt)),
                    )
                  }
                  className="h-7 rounded-md border border-slate-200 bg-white text-[11px] font-semibold tabular-nums text-slate-700 transition hover:border-slate-400 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)]"
                >
                  +{amt}
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between border-t border-slate-200 pt-1.5 text-xs">
              {cashShortBy > 0.005 ? (
                <>
                  <span className="font-semibold text-rose-600">Short by</span>
                  <span className="text-sm font-bold tabular-nums text-rose-600">
                    {formatPkr(cashShortBy)}
                  </span>
                </>
              ) : effectivePaymentType === "cash" ? (
                <>
                  <span className="font-medium text-slate-500">
                    Change to return
                  </span>
                  <span className="text-sm font-bold tabular-nums text-emerald-700">
                    {formatPkr(changeDue)}
                  </span>
                </>
              ) : (
                <>
                  <span className="font-medium text-slate-500">
                    Remaining Credit
                  </span>
                  <span className="text-sm font-bold tabular-nums text-amber-700">
                    {formatPkr(creditAdded)}
                  </span>
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <span className="flex items-center gap-1.5 font-medium">
              <CreditCard className="h-4 w-4" />
              Full Bill to Customer Credit
            </span>
            <strong className="tabular-nums">
              {formatPkr(totals.billAmount)}
            </strong>
          </div>
        )}

        {/* 5. Remarks */}
        <Input
          aria-label="Remarks or narration"
          value={narration}
          onChange={(e) => onNarrationChange(e.target.value)}
          placeholder="Remarks / narration (optional)"
          className="h-8 rounded-lg text-xs"
        />

        {/* Toggle Switch for Auto-Print */}
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-slate-600">
            Auto-print 80mm slip
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={autoPrint}
            aria-label="Toggle auto-print 80mm thermal slip"
            onClick={() => onAutoPrintChange(!autoPrint)}
            className={cn(
              "relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)]",
              autoPrint ? "bg-[var(--brand)]" : "bg-slate-300",
            )}
          >
            <span
              className={cn(
                "pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition",
                autoPrint ? "translate-x-4" : "translate-x-0",
              )}
            />
          </button>
        </div>

        {error ? (
          <p
            role="alert"
            className="whitespace-pre-line rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
          >
            {error}
          </p>
        ) : null}
      </div>

      {/* 6. Pinned Bottom Actions & Shortcuts Footer */}
      <div className="shrink-0 space-y-1.5 border-t border-slate-200 bg-white p-3">
        <button
          type="button"
          aria-label={isReturn ? "Post return and print slip" : "Pay and print bill"}
          disabled={payDisabled}
          onClick={() => onSubmitSale(true)}
          className={cn(
            "flex h-11 w-full items-center justify-between rounded-xl px-4 text-sm font-bold text-white shadow-sm transition hover:opacity-95 active:scale-[0.99] disabled:pointer-events-none disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2",
            isReturn
              ? "bg-amber-600 focus-visible:ring-amber-600"
              : "bg-[var(--brand)] focus-visible:ring-[var(--brand)]",
          )}
        >
          <span className="flex items-center gap-2">
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Printer className="h-4 w-4" />
            )}
            <span>
              {submitting
                ? isReturn
                  ? "Saving Return..."
                  : "Saving Bill..."
                : isReturn
                  ? "Post Return & Print"
                  : "Pay & Print"}
            </span>
          </span>
          <kbd className="rounded bg-black/20 px-2 py-0.5 font-mono text-[10px] font-semibold text-white/90">
            Ctrl+Enter
          </kbd>
        </button>

        <Button
          type="button"
          variant="secondary"
          aria-label={isReturn ? "Save return without printing" : "Save bill without printing"}
          disabled={payDisabled}
          onClick={() => onSubmitSale(false)}
          className="h-8 w-full rounded-lg text-xs font-semibold"
        >
          {isReturn ? "Save Return Only" : "Save Only"}
        </Button>

        <div className="flex flex-wrap items-center justify-center gap-3 pt-0.5 text-[10px] text-slate-500">
          <span className="inline-flex items-center gap-1">
            <kbd className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
              F2
            </kbd>
            Search
          </span>
          <span className="inline-flex items-center gap-1">
            <kbd className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
              F4
            </kbd>
            Cash
          </span>
          <span className="inline-flex items-center gap-1">
            <kbd className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
              F9
            </kbd>
            Pay &amp; Print
          </span>
        </div>
      </div>
    </section>
  );
}
