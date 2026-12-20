"use client";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { bumpListStatsRevision } from "@/lib/list-stats-revision";
import { createClient } from "@/lib/supabase/client";
import { fetchAllPages } from "@/lib/supabase/fetch-all-pages";
import type { Party } from "@/lib/types/database";
import { AMOUNT_PLACEHOLDER, AMOUNT_STEP, cn, formatNumber, formatPkr } from "@/lib/utils";
import { Search, Wallet } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

type BalanceDraft = {
  party: Party;
  amount: string;
  side: "dr" | "cr";
  dirty: boolean;
};

export function BulkOpeningBalancesButton({
  companyId,
  defaultSubtype,
  onSaved,
}: {
  companyId: string;
  defaultSubtype?: "customer" | "supplier";
  onSaved?: () => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={() => setOpen(true)}
      >
        <Wallet className="h-4 w-4 text-emerald-700" />
        Opening balances
      </Button>
      <BulkOpeningBalancesDialog
        open={open}
        onClose={() => setOpen(false)}
        companyId={companyId}
        defaultSubtype={defaultSubtype}
        onSaved={() => {
          setOpen(false);
          onSaved?.();
        }}
      />
    </>
  );
}

export function BulkOpeningBalancesDialog({
  open,
  onClose,
  companyId,
  defaultSubtype,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  companyId: string;
  defaultSubtype?: "customer" | "supplier";
  onSaved?: () => void;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [subtypeFilter, setSubtypeFilter] = useState(defaultSubtype || "");
  const [sectorFilter, setSectorFilter] = useState("");
  const [drafts, setDrafts] = useState<BalanceDraft[]>([]);

  useEffect(() => {
    if (open) setSubtypeFilter(defaultSubtype || "");
  }, [open, defaultSubtype]);

  const loadParties = useCallback(async () => {
    if (!open || !companyId) return;
    setLoading(true);
    setError(null);
    try {
      const supabase = createClient();
      const rows = await fetchAllPages<Party>((from, to) =>
        supabase
          .from("parties")
          .select("*")
          .eq("company_id", companyId)
          .eq("party_type", "PARTY")
          .eq("is_active", true)
          .order("party_code")
          .order("id")
          .range(from, to),
      );

      setDrafts(
        rows.map((p) => {
          const bal = Number(p.opening_balance || 0);
          return {
            party: p,
            amount: Math.abs(bal) > 0.005 ? String(Math.abs(bal)) : "",
            side: bal < 0 ? "cr" : "dr",
            dirty: false,
          };
        }),
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not load customers/vendors.",
      );
    } finally {
      setLoading(false);
    }
  }, [open, companyId]);

  useEffect(() => {
    if (open) void loadParties();
  }, [open, loadParties]);

  const sectorOptions = useMemo(() => {
    const set = new Set<string>();
    for (const d of drafts) {
      const r = (d.party.route || "").trim();
      if (r) set.add(r);
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [drafts]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return drafts.filter((d) => {
      if (subtypeFilter === "customer" && d.party.party_subtype !== "customer" && d.party.party_subtype !== "both") {
        return false;
      }
      if (subtypeFilter === "supplier" && d.party.party_subtype !== "supplier" && d.party.party_subtype !== "both") {
        return false;
      }
      if (sectorFilter && (d.party.route || "").trim() !== sectorFilter) {
        return false;
      }
      if (!q) return true;
      return [
        d.party.party_code,
        d.party.name_en,
        d.party.route || "",
        d.party.city || "",
      ]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [drafts, search, subtypeFilter, sectorFilter]);

  const totals = useMemo(() => {
    let totalDr = 0;
    let totalCr = 0;
    let dirtyCount = 0;
    for (const d of drafts) {
      if (d.dirty) dirtyCount += 1;
      const val = Math.max(0, Number(d.amount || 0));
      if (d.side === "dr") totalDr += val;
      else totalCr += val;
    }
    return { totalDr, totalCr, dirtyCount };
  }, [drafts]);

  function updateDraft(
    partyId: string,
    patch: Partial<Pick<BalanceDraft, "amount" | "side">>,
  ) {
    setDrafts((prev) =>
      prev.map((d) =>
        d.party.id === partyId ? { ...d, ...patch, dirty: true } : d,
      ),
    );
  }

  async function handleSaveAll() {
    const dirtyItems = drafts.filter((d) => d.dirty);
    if (!dirtyItems.length) {
      onSaved?.();
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const supabase = createClient();
      const { error: rpcErr } = await supabase.rpc(
        "bulk_update_party_opening_balances",
        {
          p_payload: {
            company_id: companyId,
            items: dirtyItems.map((d) => {
              const amt = Math.max(0, Number(d.amount || 0));
              const signed = d.side === "cr" ? -amt : amt;
              return {
                party_id: d.party.id,
                opening_balance: signed,
              };
            }),
          },
        },
      );
      if (rpcErr) throw new Error(rpcErr.message);

      bumpListStatsRevision();
      router.refresh();
      onSaved?.();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not save opening balances.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Opening balances (Customers & Suppliers)"
      description="Set or update opening balances for customers and suppliers in one place. Dr = Receivable (they owe you), Cr = Payable / Advance."
      className="max-w-[96vw] sm:max-w-5xl w-full"
    >
      <div className="space-y-4">
        <div className="grid gap-3 rounded-xl border border-[var(--border)] bg-[var(--paper)]/60 p-3 sm:grid-cols-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
              Accounts
            </p>
            <p className="text-lg font-semibold tabular-nums text-[var(--ink)]">
              {formatNumber(drafts.length, 0)}
              {totals.dirtyCount > 0 ? (
                <span className="ml-2 text-xs font-medium text-emerald-700">
                  ({totals.dirtyCount} edited)
                </span>
              ) : null}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
              Total opening Dr (Receivable)
            </p>
            <p className="text-lg font-semibold tabular-nums text-rose-700">
              {formatPkr(totals.totalDr)}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
              Total opening Cr (Payable)
            </p>
            <p className="text-lg font-semibold tabular-nums text-emerald-700">
              {formatPkr(totals.totalCr)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[14rem] flex-1">
            <Label>Search customer / vendor</Label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-[var(--muted)]" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Code, name, city, or sector..."
                className="pl-8"
              />
            </div>
          </div>
          <div className="w-40">
            <Label>Type</Label>
            <Select
              value={subtypeFilter}
              onChange={(e) => setSubtypeFilter(e.target.value)}
              options={[
                { value: "", label: "All parties" },
                { value: "customer", label: "Customers" },
                { value: "supplier", label: "Vendors" },
              ]}
            />
          </div>
          <div className="w-44">
            <Label>Sector</Label>
            <Select
              value={sectorFilter}
              onChange={(e) => setSectorFilter(e.target.value)}
              options={[
                { value: "", label: "All sectors" },
                ...sectorOptions.map((s) => ({ value: s, label: s })),
              ]}
            />
          </div>
        </div>

        {error ? (
          <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
            {error}
          </p>
        ) : null}

        <div className="max-h-[56vh] overflow-auto rounded-xl border border-[var(--border)] bg-white">
          <table className="w-full min-w-[680px] border-collapse text-sm">
            <thead className="sticky top-0 z-20 bg-slate-100 text-left text-xs uppercase tracking-wide text-slate-600 shadow-[0_1px_0_0_var(--border)]">
              <tr className="bg-slate-100">
                <th className="w-28 bg-slate-100 px-3 py-2.5">Code</th>
                <th className="bg-slate-100 px-2 py-2.5">Customer / Vendor</th>
                <th className="w-36 bg-slate-100 px-2 py-2.5">Sector / City</th>
                <th className="w-40 bg-slate-100 px-2 py-2.5">Opening balance</th>
                <th className="w-28 bg-slate-100 px-3 py-2.5">Dr / Cr</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td
                    colSpan={5}
                    className="py-10 text-center text-sm text-[var(--muted)]"
                  >
                    Loading accounts…
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="py-10 text-center text-sm text-[var(--muted)]"
                  >
                    No accounts match the current filter.
                  </td>
                </tr>
              ) : (
                filtered.map((d) => (
                  <tr
                    key={d.party.id}
                    className={
                      d.dirty
                        ? "border-t border-[var(--border)] bg-emerald-50/35"
                        : "border-t border-[var(--border)]"
                    }
                  >
                    <td className="px-3 py-2 font-mono text-xs font-semibold text-[var(--muted)]">
                      {d.party.party_code}
                    </td>
                    <td className="px-2 py-2">
                      <div className="font-medium text-[var(--ink)]">
                        {d.party.name_en}
                      </div>
                      <div className="text-[11px] capitalize text-[var(--muted)]">
                        {d.party.party_subtype}
                      </div>
                    </td>
                    <td className="px-2 py-2 text-xs text-[var(--muted)]">
                      {[d.party.route, d.party.city].filter(Boolean).join(" · ") ||
                        "—"}
                    </td>
                    <td className="px-2 py-2">
                      <Input
                        type="number"
                        min="0"
                        step={AMOUNT_STEP}
                        placeholder={AMOUNT_PLACEHOLDER}
                        value={d.amount}
                        onChange={(e) =>
                          updateDraft(d.party.id, { amount: e.target.value })
                        }
                        className="h-8 px-2 text-right text-sm tabular-nums"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <div className="inline-flex rounded-md border border-[var(--border)] bg-white p-0.5 text-xs font-semibold">
                        <button
                          type="button"
                          onClick={() =>
                            updateDraft(d.party.id, { side: "dr" })
                          }
                          className={cn(
                            "rounded px-2 py-1",
                            d.side === "dr"
                              ? "bg-rose-600 text-white"
                              : "text-[var(--muted)] hover:text-[var(--ink)]",
                          )}
                        >
                          Dr
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateDraft(d.party.id, { side: "cr" })
                          }
                          className={cn(
                            "rounded px-2 py-1",
                            d.side === "cr"
                              ? "bg-emerald-600 text-white"
                              : "text-[var(--muted)] hover:text-[var(--ink)]",
                          )}
                        >
                          Cr
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            loading={saving}
            disabled={loading}
            onClick={() => void handleSaveAll()}
          >
            {saving
              ? "Saving..."
              : totals.dirtyCount > 0
                ? `Save ${totals.dirtyCount} balance${totals.dirtyCount === 1 ? "" : "s"}`
                : "Save & close"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
