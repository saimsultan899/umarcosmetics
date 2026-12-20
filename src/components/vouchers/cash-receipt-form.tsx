"use client";

import { PartyCodePicker } from "@/components/forms/party-code-picker";
import { SalesmanSelect } from "@/components/forms/salesman-select";
import { Button } from "@/components/ui/button";
import { useCreateDialogClose } from "@/components/ui/create-dialog";
import { useDialogInvoiceNo } from "@/lib/trading/preview-document-no";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { focusField, handleEnterAsNext } from "@/lib/keyboard/enter-nav";
import { offlineAwareSubmit } from "@/lib/offline/offline-submit";
import { comparePartyArrangement } from "@/lib/parties/arrangement-order";
import {
  fetchLastReceivedBeforeVoucher,
  fetchSectorLastReceived,
} from "@/lib/reports/sector-last-received";
import { createClient } from "@/lib/supabase/client";
import type { SalesmanOption } from "@/lib/queries/salesmen";
import type { Party } from "@/lib/types/database";
import { AMOUNT_PLACEHOLDER, AMOUNT_STEP, formatNumber, formatPkr } from "@/lib/utils";
import {
  findSameDayRecoveries,
  formatRecoveryWhen,
  type SameDayRecovery,
} from "@/lib/vouchers/same-day-recovery";
import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  FormEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";

type ReceiptLine = {
  key: string;
  partyId: string;
  partyCode: string;
  partyName: string;
  amount: number;
  remarks: string;
  owed: number | null;
};

type SheetShop = {
  id: string;
  code: string;
  name: string;
  balance: number | null;
  lastReceived: number | null;
};

type SheetDraft = { amount: string; remarks: string };

function newKey() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function distinctSorted(values: Array<string | null | undefined>) {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const v = (raw || "").trim();
    if (!v) continue;
    const key = v.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(v);
  }
  return out.sort((a, b) => a.localeCompare(b));
}

/** One line per shop — top row + sheet (or duplicate DB lines) must not double-post. */
function mergeReceiptLinesByParty(items: ReceiptLine[]): ReceiptLine[] {
  const map = new Map<string, ReceiptLine>();
  for (const line of items) {
    if (!line.partyId || !(line.amount > 0)) continue;
    const prev = map.get(line.partyId);
    if (!prev) {
      map.set(line.partyId, { ...line });
      continue;
    }
    map.set(line.partyId, {
      ...prev,
      amount: prev.amount + line.amount,
      remarks: line.remarks || prev.remarks,
      owed: line.owed ?? prev.owed,
    });
  }
  return [...map.values()];
}

export type CashReceiptEdit = {
  id: string;
  voucherNo: string;
  date: string;
  /** Used so Last received ignores later same-day receipts while editing. */
  createdAt?: string;
  narration?: string;
  salesmanId?: string | null;
  paymentMethod?: string | null;
  lines: Array<{
    partyId: string;
    partyCode: string;
    partyName: string;
    amount: number;
    remarks: string;
  }>;
};

export function CashReceiptForm({
  companyId,
  organizationId,
  parties,
  salesmen = [],
  allowIncentive = false,
  defaultPaymentMethod = "cash",
  editing,
  onDone,
}: {
  companyId: string;
  organizationId: string;
  parties: Party[];
  salesmen?: SalesmanOption[];
  allowIncentive?: boolean;
  defaultPaymentMethod?: "cash" | "incentive";
  editing?: CashReceiptEdit;
  onDone?: () => void;
}) {
  const router = useRouter();
  const closeDialog = useCreateDialogClose();
  useDialogInvoiceNo(companyId, "cash_receipt", editing?.voucherNo);
  const amountId = useId();
  const remarksId = useId();
  const amountRef = useRef<HTMLInputElement>(null);
  const remarksRef = useRef<HTMLInputElement>(null);

  const [date, setDate] = useState(
    editing?.date || new Date().toISOString().slice(0, 10),
  );
  const [paymentMethod, setPaymentMethod] = useState<"cash" | "incentive">(() =>
    String(editing?.paymentMethod || defaultPaymentMethod).toLowerCase() ===
    "incentive"
      ? "incentive"
      : "cash",
  );
  const isIncentive = paymentMethod === "incentive";
  const showIncentiveToggle =
    allowIncentive ||
    defaultPaymentMethod === "incentive" ||
    String(editing?.paymentMethod || "").toLowerCase() === "incentive";
  const [salesmanId, setSalesmanId] = useState(editing?.salesmanId || "");
  const seedParty = editing?.lines[0]
    ? parties.find((p) => p.id === editing.lines[0].partyId)
    : null;
  const [city, setCity] = useState(() => (seedParty?.city || "").trim());
  const [sector, setSector] = useState(() => (seedParty?.route || "").trim());
  const [shopScope, setShopScope] = useState<"balance" | "all">("all");
  const [partyId, setPartyId] = useState("");
  const [party, setParty] = useState<Party | null>(null);
  const [amount, setAmount] = useState("");
  const [remarks, setRemarks] = useState("");
  const [balance, setBalance] = useState<number | null>(null);
  // Edit puts amounts in the sector sheet below, not the top added list.
  const [lines, setLines] = useState<ReceiptLine[]>([]);
  const [loading, setLoading] = useState(false);
  const savingRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [todayRecoveries, setTodayRecoveries] = useState<SameDayRecovery[]>([]);
  const [sheetRows, setSheetRows] = useState<SheetShop[]>([]);
  const [sheetParties, setSheetParties] = useState<Party[]>([]);
  const [sheetLoading, setSheetLoading] = useState(false);
  const [sheetQuery, setSheetQuery] = useState("");
  const [sheetDrafts, setSheetDrafts] = useState<Record<string, SheetDraft>>(() => {
    const drafts: Record<string, SheetDraft> = {};
    for (const line of editing?.lines || []) {
      if (!line.partyId) continue;
      const prev = drafts[line.partyId];
      const sum =
        (prev ? Number(prev.amount) || 0 : 0) +
        (line.amount > 0 ? line.amount : 0);
      drafts[line.partyId] = {
        amount: sum > 0 ? String(sum) : "",
        remarks: line.remarks || prev?.remarks || "",
      };
    }
    return drafts;
  });

  function withEditingShops(rows: SheetShop[]): SheetShop[] {
    if (!editing?.lines.length) return rows;
    const have = new Set(rows.map((row) => row.id));
    const extra: SheetShop[] = [];
    for (const line of editing.lines) {
      if (!line.partyId || have.has(line.partyId)) continue;
      const party = parties.find((p) => p.id === line.partyId);
      extra.push({
        id: line.partyId,
        code: line.partyCode || party?.party_code || "",
        name: line.partyName || party?.name_en || "",
        balance: null,
        lastReceived: null,
      });
      have.add(line.partyId);
    }
    return extra.length ? [...rows, ...extra] : rows;
  }

  const customers = useMemo(
    () =>
      parties.filter(
        (p) =>
          p.is_active !== false &&
          (p.party_subtype === "customer" || p.party_subtype === "both"),
      ),
    [parties],
  );
  const cityOptions = useMemo(
    () => distinctSorted(customers.map((p) => p.city)),
    [customers],
  );
  const sectorOptions = useMemo(() => {
    const list = city
      ? customers.filter((p) => (p.city || "").trim() === city)
      : customers;
    return distinctSorted(list.map((p) => p.route));
  }, [customers, city]);
  const visibleParties = useMemo(() => {
    return customers.filter((p) => {
      if (city && (p.city || "").trim() !== city) return false;
      if (sector && (p.route || "").trim() !== sector) return false;
      return true;
    });
  }, [customers, city, sector]);
  const locationFilterOn = Boolean(city || sector);
  const balancesKnown = useMemo(
    () => sheetRows.some((row) => row.balance != null),
    [sheetRows],
  );
  const shopsWithBalance = useMemo(() => {
    const ids = new Set<string>();
    if (!balancesKnown) return ids;
    for (const row of sheetRows) {
      if (row.balance != null && Math.abs(row.balance) > 0.005) ids.add(row.id);
    }
    return ids;
  }, [sheetRows, balancesKnown]);
  const pickerParties = useMemo(() => {
    const base = !locationFilterOn
      ? customers
      : sheetParties.length
        ? sheetParties
        : visibleParties;
    if (shopScope !== "balance" || !balancesKnown) return base;
    return base.filter((p) => shopsWithBalance.has(p.id));
  }, [
    locationFilterOn,
    sheetParties,
    visibleParties,
    customers,
    shopScope,
    balancesKnown,
    shopsWithBalance,
  ]);

  function onCityChange(next: string) {
    setCity(next);
    if (sector) {
      const stillThere = customers.some(
        (p) =>
          (!next || (p.city || "").trim() === next) &&
          (p.route || "").trim() === sector,
      );
      if (!stillThere) setSector("");
    }
    if (partyId) {
      const stillVisible = customers.some((p) => {
        if (p.id !== partyId) return false;
        if (next && (p.city || "").trim() !== next) return false;
        if (sector && (p.route || "").trim() !== sector) return false;
        return true;
      });
      if (!stillVisible) {
        setPartyId("");
        setParty(null);
      }
    }
    setSheetQuery("");
  }

  useEffect(() => {
    let cancelled = false;
    if (!locationFilterOn && shopScope !== "balance") {
      if (editing?.lines.length) {
        const onlyEdit = withEditingShops([]);
        setSheetParties(
          onlyEdit
            .map((row) => parties.find((p) => p.id === row.id))
            .filter((p): p is Party => Boolean(p)),
        );
        setSheetRows(onlyEdit);
        setSheetLoading(false);
        return;
      }
      setSheetRows([]);
      setSheetParties([]);
      setSheetLoading(false);
      return;
    }

    const offlineBase: SheetShop[] = withEditingShops(
      [...visibleParties]
        .sort(comparePartyArrangement)
        .map((p) => ({
          id: p.id,
          code: p.party_code,
          name: p.name_en,
          balance: null,
          lastReceived: null,
        })),
    );

    async function loadSheet() {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        if (!cancelled) {
          setSheetParties(visibleParties);
          setSheetRows(offlineBase);
        }
        return;
      }
      setSheetLoading(true);
      try {
        const supabase = createClient();
        let sectorParties = visibleParties;
        if (!sectorParties.length) {
          const { fetchAllPages } = await import("@/lib/supabase/fetch-all-pages");
          sectorParties = await fetchAllPages<Party>((from, to) => {
            let query = supabase
              .from("parties")
              .select("id, party_code, name_en, party_subtype, city, route, sort_order, is_active")
              .eq("company_id", companyId)
              .eq("is_active", true)
              .in("party_subtype", ["customer", "both"]);
            if (city) query = query.eq("city", city);
            if (sector) query = query.eq("route", sector);
            return query
              .order("sort_order", { ascending: true })
              .order("party_code", { ascending: true })
              .range(from, to);
          });
        }

        const { data: balances } = await supabase.rpc("get_recovery_sheet", {
          p_company_id: companyId,
          p_as_of: date,
          p_city: city || null,
          p_route: sector || null,
        });
        const balanceById = new Map<string, number>();
        for (const row of (balances || []) as Array<{
          party_id: string;
          balance: number | string;
        }>) {
          if (row.party_id) {
            balanceById.set(row.party_id, Number(row.balance || 0));
          }
        }

        const shopList = sectorParties.length ? sectorParties : visibleParties;
        const base: SheetShop[] = [...shopList]
          .sort(comparePartyArrangement)
          .map((p) => ({
            id: p.id,
            code: p.party_code,
            name: p.name_en,
            balance: balanceById.has(p.id) ? (balanceById.get(p.id) as number) : null,
            lastReceived: null,
          }));

        const lastById = new Map<string, number>();
        const received = editing
          ? await fetchLastReceivedBeforeVoucher(supabase, companyId, date, {
              voucherId: editing.id,
              at: editing.createdAt || null,
            })
          : await fetchSectorLastReceived(supabase, companyId, date);
        for (const row of received) {
          if (lastById.has(row.partyId)) continue;
          lastById.set(row.partyId, row.amount);
        }

        // While editing, show Previous bal as if this receipt were not posted yet.
        const editAmtByParty = new Map<string, number>();
        if (editing?.lines.length) {
          for (const line of editing.lines) {
            if (!line.partyId) continue;
            editAmtByParty.set(
              line.partyId,
              (editAmtByParty.get(line.partyId) || 0) + Number(line.amount || 0),
            );
          }
        }

        if (!cancelled) {
          setSheetParties(shopList);
          setSheetRows(
            withEditingShops(
              base.map((row) => {
                const editAmt = editAmtByParty.get(row.id) || 0;
                const bal =
                  row.balance != null && editAmt > 0
                    ? row.balance + editAmt
                    : row.balance;
                return {
                  ...row,
                  balance: bal,
                  lastReceived: lastById.get(row.id) ?? null,
                };
              }),
            ),
          );
        }
      } catch {
        if (!cancelled) {
          setSheetParties(visibleParties);
          setSheetRows(offlineBase);
        }
      } finally {
        if (!cancelled) setSheetLoading(false);
      }
    }

    void loadSheet();
    return () => {
      cancelled = true;
    };
  }, [companyId, date, city, sector, locationFilterOn, shopScope, visibleParties, editing, parties]);

  useEffect(() => {
    let cancelled = false;
    async function loadBalance(id: string) {
      if (!id) {
        setBalance(null);
        return;
      }
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setBalance(null);
        return;
      }
      try {
        const supabase = createClient();
        const result = await Promise.race([
          supabase.rpc("get_party_balance", {
            p_company_id: companyId,
            p_party_id: id,
            p_as_of: date,
          }),
          new Promise<null>((r) => setTimeout(() => r(null), 3000)),
        ]);
        const data =
          result && typeof result === "object" && "data" in result
            ? (result as { data: unknown }).data
            : null;
        if (!cancelled) setBalance(data == null ? null : Number(data));
      } catch {
        if (!cancelled) setBalance(null);
      }
    }
    void loadBalance(partyId);
    return () => {
      cancelled = true;
    };
  }, [companyId, partyId, date]);

  useEffect(() => {
    let cancelled = false;
    if (!partyId) {
      setTodayRecoveries([]);
      return;
    }
    void findSameDayRecoveries(companyId, partyId, date).then((rows) => {
      if (!cancelled) setTodayRecoveries(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [companyId, partyId, date]);

  useEffect(() => {
    const t = requestAnimationFrame(() => focusCode());
    return () => cancelAnimationFrame(t);
  }, []);

  function focusCode() {
    requestAnimationFrame(() => {
      const code = document.querySelector<HTMLInputElement>(
        '[data-cash-receipt-entry] input[placeholder="Code"]',
      );
      focusField(code);
    });
  }

  function clearDraft(focusCodeField = true) {
    setPartyId("");
    setParty(null);
    setAmount("");
    setRemarks("");
    setBalance(null);
    if (focusCodeField) focusCode();
  }

  function commitLine() {
    setError(null);
    const amt = Number(amount);
    if (!partyId || !party || !(amt > 0)) {
      setError("Select customer and enter a receipt amount.");
      if (!partyId) focusCode();
      else focusField(amountRef.current);
      return false;
    }
    const alreadyOnSheet = Number(sheetDrafts[partyId]?.amount) > 0;
    const already = lines.some((line) => line.partyId === partyId) || alreadyOnSheet;
    if (todayRecoveries.length > 0 || already) {
      const listed = todayRecoveries
        .map((row) => {
          const when = formatRecoveryWhen(row.at);
          return when ? `${formatPkr(row.amount)} at ${when}` : formatPkr(row.amount);
        })
        .join(", ");
      const text = already
        ? `${party.name_en} is already on this receipt${alreadyOnSheet ? " (Received below)" : " list"}.`
        : `${party.name_en} already has a recovery today${listed ? `: ${listed}` : ""}.`;
      if (!window.confirm(`${text}\n\nAdd ${formatPkr(amt)} more anyway?`)) {
        focusField(amountRef.current);
        return false;
      }
    }
    // Edit mode keeps amounts in the sector sheet — bump Received there.
    if (editing) {
      setSheetDrafts((prev) => {
        const existing = Number(prev[partyId]?.amount) || 0;
        return {
          ...prev,
          [partyId]: {
            amount: String(existing + amt),
            remarks: remarks.trim() || prev[partyId]?.remarks || "",
          },
        };
      });
      setSheetRows((prev) => {
        if (prev.some((row) => row.id === partyId)) return prev;
        return [
          ...prev,
          {
            id: partyId,
            code: party.party_code,
            name: party.name_en,
            balance,
            lastReceived: null,
          },
        ];
      });
      setSheetParties((prev) =>
        prev.some((p) => p.id === partyId) ? prev : [...prev, party],
      );
      clearDraft(true);
      return true;
    }
    setLines((prev) => {
      const idx = prev.findIndex((line) => line.partyId === partyId);
      if (idx >= 0) {
        const next = [...prev];
        const cur = next[idx];
        next[idx] = {
          ...cur,
          amount: cur.amount + amt,
          remarks: remarks.trim() || cur.remarks,
          owed: balance ?? cur.owed,
        };
        return next;
      }
      return [
        ...prev,
        {
          key: newKey(),
          partyId,
          partyCode: party.party_code,
          partyName: party.name_en,
          amount: amt,
          remarks: remarks.trim(),
          owed: balance,
        },
      ];
    });
    clearDraft(true);
    return true;
  }

  function onAmountEnter(e: ReactKeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    e.stopPropagation();
    focusField(remarksRef.current);
  }

  function onRemarksEnter(e: ReactKeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    e.stopPropagation();
    commitLine();
  }

  function onSheetAmountEnter(
    e: ReactKeyboardEvent<HTMLInputElement>,
    index: number,
  ) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    e.stopPropagation();
    const next = e.currentTarget
      .closest("tbody")
      ?.querySelector<HTMLInputElement>(`[data-sheet-amount="${index + 1}"]`);
    if (next) focusField(next);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      active.closest("[data-cash-receipt-sheet]")
    ) {
      return;
    }
    if (savingRef.current) return;
    savingRef.current = true;
    setLoading(true);
    setError(null);
    try {
      await saveReceipt();
    } finally {
      savingRef.current = false;
      setLoading(false);
    }
  }

  async function saveReceipt() {
    const fromSheet: ReceiptLine[] = sheetRows.flatMap((row) => {
      const draft = sheetDrafts[row.id];
      const sheetAmt = Number(draft?.amount);
      if (!(sheetAmt > 0)) return [];
      return [
        {
          key: `sheet-${row.id}`,
          partyId: row.id,
          partyCode: row.code,
          partyName: row.name,
          amount: sheetAmt,
          remarks: (draft?.remarks || "").trim(),
          owed: row.balance,
        },
      ];
    });

    let pending = [...lines, ...fromSheet];
    const amt = Number(amount);
    if (partyId && party && amt > 0) {
      pending = [
        ...pending,
        {
          key: newKey(),
          partyId,
          partyCode: party.party_code,
          partyName: party.name_en,
          amount: amt,
          remarks: remarks.trim(),
          owed: balance,
        },
      ];
    }
    pending = mergeReceiptLinesByParty(pending);

    if (!pending.length) {
      setError("Add at least one customer receipt.");
      focusCode();
      return;
    }

    try {
      const linesPayload = pending.map((line) => ({
        party_id: line.partyId,
        amount: line.amount,
        narration: line.remarks || null,
      }));
      const totalAmount = pending.reduce((sum, line) => sum + line.amount, 0);
      const narration =
        editing?.narration?.trim() ||
        (isIncentive
          ? `Customer incentive${sector || city ? ` ${[sector, city].filter(Boolean).join(" · ")}` : ""}`
          : sector || city
            ? `Recovery ${[sector, city].filter(Boolean).join(" · ")}`
            : null);
      await offlineAwareSubmit({
        mutationType: editing ? "cash_receipt_update" : "cash_receipt",
        companyId,
        organizationId,
        payload: {
          organization_id: organizationId,
          company_id: companyId,
          ...(editing ? { voucher_id: editing.id } : {}),
          voucher_date: date,
          voucher_type: "CR",
          payment_method: paymentMethod,
          skip_recovery_rows: isIncentive,
          total_amount: totalAmount,
          salesman_id: salesmanId || null,
          narration,
          lines: linesPayload,
          voucher_lines: linesPayload,
        },
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : editing
            ? "Could not update the cash receipt."
            : "Could not post the cash receipt.",
      );
      return;
    }

    setLines([]);
    setSheetDrafts({});
    clearDraft(false);
    // Await list refresh before closing so the new row is visible immediately.
    await Promise.resolve(onDone?.());
    closeDialog?.();
    router.refresh();
  }

  const total = lines.reduce((s, l) => s + l.amount, 0);
  const draftAmt = Number(amount) > 0 ? Number(amount) : 0;
  const sheetExtras = sheetRows.reduce(
    (acc, row) => {
      const amt = Number(sheetDrafts[row.id]?.amount);
      if (!(amt > 0)) return acc;
      return { count: acc.count + 1, total: acc.total + amt };
    },
    { count: 0, total: 0 },
  );
  const pendingCount =
    lines.length + (draftAmt > 0 && partyId ? 1 : 0) + sheetExtras.count;
  const grand =
    total + (draftAmt > 0 && partyId ? draftAmt : 0) + sheetExtras.total;
  const sheetTerm = sheetQuery.trim().toLowerCase();
  const shownSheet = sheetRows.filter((row) => {
    if (
      shopScope === "balance" &&
      balancesKnown &&
      (row.balance == null || Math.abs(row.balance) <= 0.005)
    ) {
      return false;
    }
    if (!sheetTerm) return true;
    return (
      row.code.toLowerCase().includes(sheetTerm) ||
      row.name.toLowerCase().includes(sheetTerm)
    );
  });

  return (
    <form
      onSubmit={onSubmit}
      className="space-y-5"
      data-enter-root
      onKeyDown={(e) => handleEnterAsNext(e)}
    >
      {showIncentiveToggle ? (
        <div className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--paper)]/50 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
              Entry mode
            </span>
            <div className="inline-flex rounded-lg border border-[var(--border)] bg-white p-0.5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setPaymentMethod("cash")}
                className={`rounded-md px-3 py-1.5 transition ${
                  !isIncentive
                    ? "bg-[var(--brand)] text-white"
                    : "text-[var(--muted)] hover:text-[var(--ink)]"
                }`}
              >
                Cash Receipt
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod("incentive")}
                className={`rounded-md px-3 py-1.5 transition ${
                  isIncentive
                    ? "bg-violet-600 text-white"
                    : "text-[var(--muted)] hover:text-[var(--ink)]"
                }`}
              >
                Customer Incentive
              </button>
            </div>
          </div>
          {isIncentive ? (
            <p className="text-xs text-violet-800">
              Customer Incentive credits/deducts from the customer&apos;s ledger
              balance without adding money to Cash-in-Hand (Cash Management).
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div>
          <Label>Date</Label>
          <Input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            required
          />
        </div>
        <div>
          <SalesmanSelect
            salesmen={salesmen}
            value={salesmanId}
            onChange={setSalesmanId}
            hideHint
          />
        </div>
        <div>
          <Label>City</Label>
          <Select value={city} onChange={(e) => onCityChange(e.target.value)}>
            <option value="">All cities</option>
            {cityOptions.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <Label>Show</Label>
          <Select
            value={shopScope}
            onChange={(e) =>
              setShopScope(e.target.value === "balance" ? "balance" : "all")
            }
          >
            <option value="balance">With balance</option>
            <option value="all">All</option>
          </Select>
        </div>
        <div>
          <Label>Sector</Label>
          <Select
            value={sector}
            onChange={(e) => {
              const next = e.target.value;
              setSector(next);
              setSheetQuery("");
              if (partyId) {
                const stillVisible = customers.some((p) => {
                  if (p.id !== partyId) return false;
                  if (city && (p.city || "").trim() !== city) return false;
                  if (next && (p.route || "").trim() !== next) return false;
                  return true;
                });
                if (!stillVisible) {
                  setPartyId("");
                  setParty(null);
                }
              }
            }}
          >
            <option value="">All sectors</option>
            {sectorOptions.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <div className="space-y-3" data-enter-own>
        <div className="table-grid">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr>
                <th className="w-[11rem]">Code</th>
                <th>Customer</th>
                <th className="w-28">Amount</th>
                <th>Remarks</th>
                <th className="w-12" />
              </tr>
            </thead>
            <tbody>
              <tr className="bg-[var(--brand-soft)]/25" data-cash-receipt-entry>
                <td colSpan={2}>
                  <PartyCodePicker
                    companyId={companyId}
                    parties={pickerParties}
                    value={partyId}
                    label=""
                    compact
                    filterSubtype={["customer", "both"]}
                    confineToList={locationFilterOn}
                    confineRoute={sector}
                    confineCity={city}
                    maxVisible={80}
                    emptyLabel={
                      shopScope === "balance" &&
                      balancesKnown &&
                      pickerParties.length === 0
                        ? "No shops with a balance"
                        : locationFilterOn && pickerParties.length === 0
                          ? "No shops in this sector"
                          : "Select customer"
                    }
                    onChange={(id, next) => {
                      setPartyId(id);
                      setParty(next);
                      if (next) {
                        const route = (next.route || "").trim();
                        const cityName = (next.city || "").trim();
                        if (route) setSector(route);
                        if (cityName) setCity(cityName);
                      }
                    }}
                    onPartySelected={() => focusField(amountRef.current)}
                  />
                  {partyId && balance != null ? (
                    <p className="mt-1 text-[10px] text-[var(--muted)]">
                      Previous balance:{" "}
                      <span className="font-medium text-[var(--ink)]">
                        {formatPkr(Math.abs(balance))}{" "}
                        {balance > 0.005 ? "Dr" : balance < -0.005 ? "Cr" : "Nil"}
                      </span>
                    </p>
                  ) : null}
                  {!isIncentive && partyId && balance != null && balance <= 0.005 ? (
                    <p className="mt-1 rounded-md bg-rose-50 px-2 py-1 text-[11px] font-medium text-rose-700">
                      No amount due. A receipt cannot be added for this customer.
                    </p>
                  ) : null}
                  {todayRecoveries.length > 0 ? (
                    <p className="mt-1 rounded-md bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-800">
                      Already collected today:{" "}
                      {todayRecoveries
                        .map((row) => {
                          const when = formatRecoveryWhen(row.at);
                          return when
                            ? `${formatPkr(row.amount)} at ${when}`
                            : formatPkr(row.amount);
                        })
                        .join(", ")}
                    </p>
                  ) : null}
                </td>
                <td>
                  <Label htmlFor={amountId} className="sr-only">
                    Amount
                  </Label>
                  <Input
                    ref={amountRef}
                    id={amountId}
                    type="number"
                    min="0"
                    step={AMOUNT_STEP}
                    inputMode="decimal"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    onKeyDown={onAmountEnter}
                    placeholder={AMOUNT_PLACEHOLDER}
                  />
                </td>
                <td>
                  <Label htmlFor={remarksId} className="sr-only">
                    Remarks
                  </Label>
                  <Input
                    ref={remarksRef}
                    id={remarksId}
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    onKeyDown={onRemarksEnter}
                    placeholder="Next / collected note"
                  />
                </td>
                <td>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="px-2"
                    onClick={() => commitLine()}
                    title="Add line (or press Enter on Remarks)"
                    data-enter-skip
                  >
                    Add
                  </Button>
                </td>
              </tr>

              {lines.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="py-6 text-center text-sm text-[var(--muted)]"
                  >
                    Added receipts appear here. Keep using the top row to add
                    more.
                  </td>
                </tr>
              ) : (
                lines.map((line) => (
                  <tr key={line.key} className="border-t border-[var(--border)]">
                    <td className="font-medium tabular-nums">{line.partyCode}</td>
                    <td className="max-w-[16rem] truncate">
                      <div className="truncate">{line.partyName}</div>
                      {line.owed != null ? (
                        <div className="text-[10px] text-[var(--muted)]">
                          Previous balance {formatPkr(Math.abs(line.owed))}{" "}
                          {line.owed > 0.005 ? "Dr" : line.owed < -0.005 ? "Cr" : "Nil"}
                        </div>
                      ) : null}
                    </td>
                    <td className="text-right font-semibold tabular-nums text-emerald-700">
                      {formatPkr(line.amount)}
                    </td>
                    <td className="max-w-[14rem] truncate text-[var(--muted)]">
                      {line.remarks || "—"}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="rounded-lg p-1.5 text-[var(--muted)] hover:bg-rose-50 hover:text-rose-700"
                        aria-label="Remove line"
                        data-enter-skip
                        onClick={() =>
                          setLines((prev) => prev.filter((l) => l.key !== line.key))
                        }
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-sm">
          <span className="font-semibold">
            {pendingCount} customer{pendingCount === 1 ? "" : "s"}
          </span>
          <span className="font-semibold">Total {formatPkr(grand)}</span>
        </div>

        {locationFilterOn || (editing && sheetRows.length > 0) ? (
          <div className="space-y-2">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <p className="text-sm font-semibold">
                  {[sector || "All sectors", city || "All cities"].join(" · ")}
                </p>
                <p className="text-xs text-[var(--muted)]">
                  {sheetLoading
                    ? "Loading shops…"
                    : `${shownSheet.length} shop${shownSheet.length === 1 ? "" : "s"}`}
                  {shopScope === "balance" ? " with a balance" : ""}
                  {sheetTerm && shownSheet.length !== sheetRows.length
                    ? ` of ${sheetRows.length}`
                    : ""}
                  .{editing
                    ? " Change Received below, then save to update this receipt."
                    : " Type the amount on the row. Enter moves to the next shop. Customer search above matches this city/sector."}
                </p>
              </div>
              <Input
                value={sheetQuery}
                onChange={(e) => setSheetQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    e.stopPropagation();
                  }
                }}
                placeholder="Search code or name..."
                className="w-full sm:w-56"
                data-enter-skip
              />
            </div>
            <div className="table-grid table-grid--y-scroll" data-cash-receipt-sheet>
              <table className="w-full min-w-[720px] text-sm">
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th className="w-28">Last received</th>
                    <th className="w-28">Previous bal.</th>
                    <th className="w-28">Received</th>
                    <th>Remarks</th>
                  </tr>
                </thead>
                <tbody>
                  {shownSheet.length === 0 ? (
                    <tr>
                      <td
                        colSpan={5}
                        className="py-6 text-center text-sm text-[var(--muted)]"
                      >
                        {shopScope === "balance" && balancesKnown
                          ? "No shops with a balance in this city and sector."
                          : "No shops in this city and sector."}
                      </td>
                    </tr>
                  ) : (
                    shownSheet.map((row, index) => {
                      const draft = sheetDrafts[row.id] || {
                        amount: "",
                        remarks: "",
                      };
                      const typed = Number(draft.amount);
                      const over =
                        row.balance != null &&
                        typed > 0 &&
                        (row.balance <= 0.005 || typed > row.balance + 0.005);
                      return (
                        <tr key={row.id} className="border-t border-[var(--border)]">
                          <td className="max-w-[18rem]" title={`${row.code} ${row.name}`}>
                            <span className="flex min-w-0 items-center gap-2">
                              {row.code ? (
                                <span className="shrink-0 rounded-md bg-[var(--paper)] px-1.5 py-0.5 font-mono text-[11px] font-semibold tracking-wide">
                                  {row.code}
                                </span>
                              ) : null}
                              <span className="truncate">{row.name}</span>
                            </span>
                          </td>
                          <td className="tabular-nums text-[var(--muted)]">
                            {row.lastReceived != null && row.lastReceived > 0.005
                              ? formatNumber(row.lastReceived, 2)
                              : "-"}
                          </td>
                          <td
                            className={
                              row.balance == null
                                ? "text-[var(--muted)]"
                                : row.balance > 0.005
                                  ? "font-semibold tabular-nums text-rose-700"
                                  : row.balance < -0.005
                                    ? "font-semibold tabular-nums text-emerald-700"
                                    : "tabular-nums text-[var(--muted)]"
                            }
                          >
                            {row.balance == null
                              ? "…"
                              : Math.abs(row.balance) < 0.005
                                ? "Nil"
                                : row.balance > 0
                                  ? `${formatNumber(row.balance, 2)} Dr`
                                  : `${formatNumber(Math.abs(row.balance), 2)} Cr`}
                          </td>
                          <td>
                            <Input
                              type="number"
                              min="0"
                              step={AMOUNT_STEP}
                              inputMode="decimal"
                              value={draft.amount}
                              placeholder={AMOUNT_PLACEHOLDER}
                              data-sheet-amount={index}
                              className={over ? "border-rose-400" : undefined}
                              onKeyDown={(e) => onSheetAmountEnter(e, index)}
                              onChange={(e) =>
                                setSheetDrafts((prev) => ({
                                  ...prev,
                                  [row.id]: {
                                    amount: e.target.value,
                                    remarks: prev[row.id]?.remarks || "",
                                  },
                                }))
                              }
                            />
                          </td>
                          <td>
                            <Input
                              value={draft.remarks}
                              placeholder="Collected note"
                              data-enter-skip
                              onKeyDown={(e) => {
                                if (e.key !== "Enter") return;
                                e.preventDefault();
                                e.stopPropagation();
                                const next = e.currentTarget
                                  .closest("tbody")
                                  ?.querySelector<HTMLInputElement>(
                                    `[data-sheet-amount="${index + 1}"]`,
                                  );
                                if (next) focusField(next);
                              }}
                              onChange={(e) =>
                                setSheetDrafts((prev) => ({
                                  ...prev,
                                  [row.id]: {
                                    amount: prev[row.id]?.amount || "",
                                    remarks: e.target.value,
                                  },
                                }))
                              }
                            />
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <p className="text-xs text-[var(--muted)]">
            Select a city or sector to list those shops here and to limit the
            customer search above to the same shops.
          </p>
        )}
      </div>

      {error ? (
        <p className="whitespace-pre-wrap rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {error}
        </p>
      ) : null}

      <Button type="submit" loading={loading} className="w-full sm:w-auto">
        {loading
          ? editing
            ? "Updating..."
            : "Posting..."
          : editing
            ? pendingCount > 0
              ? `Update ${pendingCount} shop${pendingCount === 1 ? "" : "s"}`
              : isIncentive
                ? "Update customer incentive"
                : "Update cash receipt"
            : pendingCount > 0
              ? isIncentive
                ? `Post ${pendingCount} incentive${pendingCount === 1 ? "" : "s"}`
                : `Post ${pendingCount} receipt${pendingCount === 1 ? "" : "s"}`
              : isIncentive
                ? "Post customer incentive"
                : "Post cash receipt"}
      </Button>
    </form>
  );
}
