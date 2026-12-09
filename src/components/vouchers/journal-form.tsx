"use client";

import { PartyCodeCell } from "@/components/forms/party-code-cell";
import { Button } from "@/components/ui/button";
import { useCreateDialogClose } from "@/components/ui/create-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { handleEnterAsNext } from "@/lib/keyboard/enter-nav";
import { useSingleSubmit } from "@/lib/forms/single-submit";
import { offlineAwareSubmit } from "@/lib/offline/offline-submit";
import type { Party } from "@/lib/types/database";
import { AMOUNT_PLACEHOLDER, AMOUNT_STEP, formatPkr } from "@/lib/utils";
import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { FormEvent, useRef, useState } from "react";

type Line = {
  key: string;
  debit_party_id: string;
  credit_party_id: string;
  amount: string;
  narration: string;
};

function emptyLine(): Line {
  return {
    key: crypto.randomUUID(),
    debit_party_id: "",
    credit_party_id: "",
    amount: "",
    narration: "",
  };
}

export type JournalVoucherEdit = {
  id: string;
  voucherNo: string;
  date: string;
  narration: string;
  lines: {
    debit_party_id: string;
    credit_party_id: string;
    amount: string;
    narration: string;
  }[];
};

export function JournalVoucherForm({
  companyId,
  organizationId,
  parties,
  editing,
  onDone,
}: {
  companyId: string;
  organizationId: string;
  parties: Party[];
  editing?: JournalVoucherEdit;
  onDone?: () => void;
}) {
  const router = useRouter();
  const closeDialog = useCreateDialogClose();
  const tbodyRef = useRef<HTMLTableSectionElement>(null);
  const [date, setDate] = useState(
    editing?.date || new Date().toISOString().slice(0, 10),
  );
  const [narration, setNarration] = useState(editing?.narration || "");
  const [lines, setLines] = useState<Line[]>(
    editing?.lines.length
      ? editing.lines.map((line) => ({ key: crypto.randomUUID(), ...line }))
      : [emptyLine()],
  );
  const [loading, setLoading] = useState(false);
  const singleSubmit = useSingleSubmit();
  const [error, setError] = useState<string | null>(null);
  const total = lines.reduce((s, l) => s + Number(l.amount || 0), 0);
  const hasSameAccountLine = lines.some(
    (l) =>
      l.debit_party_id &&
      l.credit_party_id &&
      l.debit_party_id === l.credit_party_id,
  );

  function addLineAndFocus() {
    setLines((prev) => [...prev, emptyLine()]);
    requestAnimationFrame(() => {
      const firstInput = tbodyRef.current?.querySelector<HTMLInputElement>(
        "tr:last-child input",
      );
      firstInput?.focus();
    });
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    await singleSubmit(async () => {
    setError(null);
    const valid = lines.filter(
      (l) =>
        l.debit_party_id &&
        l.credit_party_id &&
        l.debit_party_id !== l.credit_party_id &&
        Number(l.amount) > 0,
    );
    if (valid.length === 0) {
      setError("Add balanced JV lines with debit, credit, and amount.");
      return;
    }

    setLoading(true);
    try {
      const res = await offlineAwareSubmit({
        mutationType: editing ? "journal_voucher_update" : "journal_voucher",
        companyId,
        organizationId,
        payload: {
          ...(editing
            ? { voucher_id: editing.id, voucher_no: editing.voucherNo }
            : {}),
          organization_id: organizationId,
          company_id: companyId,
          voucher_date: date,
          narration,
          lines: valid.map((l) => ({
            debit_party_id: l.debit_party_id,
            credit_party_id: l.credit_party_id,
            amount: Number(l.amount),
            narration: l.narration || null,
          })),
        },
      });

      setLoading(false);
      await Promise.resolve(onDone?.());
      closeDialog?.();
      if (editing || res.source === "offline") {
        router.refresh();
      } else {
        router.push(`/vouchers/journal/${res.id}`);
        router.refresh();
      }
    } catch (err: any) {
      setLoading(false);
      setError(err?.message || String(err));
    }
    });
  }

  return (
    <form
      onSubmit={onSubmit}
      className="space-y-5"
      data-enter-root
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.requestSubmit();
          return;
        }
        handleEnterAsNext(e);
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label>Date</Label>
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </div>
        <div>
          <Label>Narration</Label>
          <Input value={narration} onChange={(e) => setNarration(e.target.value)} />
        </div>
      </div>

      <div className="table-grid">
        <table className="w-full min-w-[900px] text-sm">
          <thead>
            <tr className="bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--muted)]">
              <th className="px-3 py-2">Debit account</th>
              <th className="px-3 py-2">Credit account</th>
              <th className="px-3 py-2 w-32">Amount</th>
              <th className="px-3 py-2">Narration</th>
              <th className="px-3 py-2 w-12" />
            </tr>
          </thead>
          <tbody ref={tbodyRef}>
            {lines.map((line, idx) => (
              <tr key={line.key} className="border-t border-[var(--border)]">
                <td className="px-3 py-2">
                  <PartyCodeCell
                    companyId={companyId}
                    parties={parties}
                    value={line.debit_party_id}
                    onChange={(partyId) =>
                      setLines((prev) =>
                        prev.map((l) =>
                          l.key === line.key
                            ? { ...l, debit_party_id: partyId }
                            : l,
                        ),
                      )
                    }
                  />
                </td>
                <td className="px-3 py-2">
                  <PartyCodeCell
                    companyId={companyId}
                    parties={parties}
                    value={line.credit_party_id}
                    onChange={(partyId) =>
                      setLines((prev) =>
                        prev.map((l) =>
                          l.key === line.key
                            ? { ...l, credit_party_id: partyId }
                            : l,
                        ),
                      )
                    }
                  />
                </td>
                <td className="px-3 py-2">
                  <Input
                    type="number"
                    min="0"
                    step={AMOUNT_STEP}
                    placeholder={AMOUNT_PLACEHOLDER}
                    value={line.amount}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l) =>
                          l.key === line.key ? { ...l, amount: e.target.value } : l,
                        ),
                      )
                    }
                  />
                </td>
                <td className="px-3 py-2">
                  <Input
                    value={line.narration}
                    placeholder={
                      idx === lines.length - 1
                        ? "Narration (Enter for next line)"
                        : ""
                    }
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l) =>
                          l.key === line.key ? { ...l, narration: e.target.value } : l,
                        ),
                      )
                    }
                    onKeyDown={(e) => {
                      if (
                        e.key === "Enter" &&
                        !e.ctrlKey &&
                        !e.metaKey &&
                        !e.altKey &&
                        idx === lines.length - 1 &&
                        line.debit_party_id &&
                        line.credit_party_id &&
                        line.debit_party_id !== line.credit_party_id &&
                        Number(line.amount) > 0
                      ) {
                        e.preventDefault();
                        e.stopPropagation();
                        addLineAndFocus();
                      }
                    }}
                  />
                </td>
                <td className="px-3 py-2">
                  <button
                    type="button"
                    data-enter-skip
                    tabIndex={-1}
                    className="rounded-lg p-2 text-rose-600 hover:bg-rose-50"
                    onClick={() =>
                      setLines((prev) =>
                        prev.length <= 1
                          ? [emptyLine()]
                          : prev.filter((l) => l.key !== line.key),
                      )
                    }
                    aria-label="Remove line"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          data-enter-skip
          tabIndex={-1}
          onClick={addLineAndFocus}
        >
          <Plus className="h-4 w-4" />
          Add line
        </Button>
        <p className="text-sm">
          <span className="font-semibold">
            {
              lines.filter(
                (l) =>
                  l.debit_party_id &&
                  l.credit_party_id &&
                  l.debit_party_id !== l.credit_party_id &&
                  Number(l.amount) > 0,
              ).length
            }{" "}
            lines
          </span>
          <span className="ml-3 font-semibold tabular-nums">
            Total {formatPkr(total)}
          </span>
        </p>
      </div>

      {hasSameAccountLine ? (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
          Debit and credit account cannot be the same on a journal line.
        </p>
      ) : null}

      {error ? (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>
      ) : null}

      <Button type="submit" loading={loading}>
        {loading
          ? editing
            ? "Updating..."
            : "Posting..."
          : editing
            ? "Update journal voucher"
            : "Save journal voucher"}
      </Button>
    </form>
  );
}
