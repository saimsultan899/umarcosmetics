"use client";

import { DetailField, DetailGrid } from "@/components/ui/row-actions";
import { createClient } from "@/lib/supabase/client";
import { formatPkr } from "@/lib/utils";
import { useEffect, useState } from "react";

type JvViewLine = {
  id: string;
  debitLabel: string;
  creditLabel: string;
  narration: string;
  amount: number;
};

type PartyRef = {
  party_code?: string | null;
  name_en?: string | null;
};

function formatPartyRef(raw: PartyRef | PartyRef[] | null | undefined) {
  const p = Array.isArray(raw) ? raw[0] : raw;
  if (!p) return "—";
  return [p.party_code, p.name_en].filter(Boolean).join(" — ") || "—";
}

export function JournalVoucherView({
  voucherId,
  companyId,
  fields,
}: {
  voucherId: string;
  companyId: string;
  fields: DetailField[];
}) {
  const [lines, setLines] = useState<JvViewLine[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const supabase = createClient();
        const { data, error: lineErr } = await supabase
          .from("voucher_lines")
          .select(
            "id, amount, narration, sort_order, debit_party:parties!voucher_lines_debit_party_id_fkey(party_code, name_en), credit_party:parties!voucher_lines_credit_party_id_fkey(party_code, name_en)",
          )
          .eq("voucher_id", voucherId)
          .eq("company_id", companyId)
          .order("sort_order", { ascending: true });
        if (lineErr) throw new Error(lineErr.message);
        if (cancelled) return;
        const mapped: JvViewLine[] = (data || []).map((row) => {
          const r = row as {
            id: string;
            amount: number;
            narration?: string | null;
            debit_party?: PartyRef | PartyRef[] | null;
            credit_party?: PartyRef | PartyRef[] | null;
          };
          return {
            id: String(r.id),
            debitLabel: formatPartyRef(r.debit_party),
            creditLabel: formatPartyRef(r.credit_party),
            narration: String(r.narration || "").trim(),
            amount: Number(r.amount || 0),
          };
        });
        setLines(mapped);
      } catch (err: unknown) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [voucherId, companyId]);

  const total = lines.reduce((sum, l) => sum + l.amount, 0);

  return (
    <div className="space-y-4">
      <DetailGrid fields={fields} />

      <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-white">
        <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
          <span>Journal Entries ({lines.length})</span>
          <span className="tabular-nums text-[var(--ink)]">
            Total {formatPkr(total)}
          </span>
        </div>

        {loading ? (
          <p className="px-3 py-4 text-sm text-[var(--muted)]">
            Loading journal entries...
          </p>
        ) : error ? (
          <p className="px-3 py-4 text-sm text-rose-600">{error}</p>
        ) : lines.length === 0 ? (
          <p className="px-3 py-4 text-sm text-[var(--muted)]">
            No journal lines found.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--border)] bg-slate-50/70 text-left text-[11px] uppercase tracking-wide text-[var(--muted)]">
                  <th className="px-3 py-2">Debit Account</th>
                  <th className="px-3 py-2">Credit Account</th>
                  <th className="px-3 py-2">Narration</th>
                  <th className="px-3 py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((line) => (
                  <tr
                    key={line.id}
                    className="border-t border-[var(--border)]"
                  >
                    <td className="px-3 py-2 font-medium text-[var(--ink)]">
                      {line.debitLabel}
                    </td>
                    <td className="px-3 py-2 font-medium text-[var(--ink)]">
                      {line.creditLabel}
                    </td>
                    <td className="px-3 py-2 text-[var(--muted)]">
                      {line.narration || "—"}
                    </td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums text-[var(--ink)]">
                      {formatPkr(line.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
