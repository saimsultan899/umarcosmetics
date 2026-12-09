"use client";

import { Select, type SelectHandle } from "@/components/ui/select";
import { focusNextField } from "@/lib/keyboard/enter-nav";
import { createClient } from "@/lib/supabase/client";
import { cn, fieldControlClass } from "@/lib/utils";
import type { Party } from "@/lib/types/database";
import { useEffect, useMemo, useRef, useState } from "react";

/** Compact code + select for voucher/journal table rows */
export function PartyCodeCell({
  companyId,
  parties,
  value,
  onChange,
}: {
  companyId: string;
  parties: Party[];
  value: string;
  onChange: (partyId: string) => void;
}) {
  const selected = parties.find((p) => p.id === value) || null;
  const [code, setCode] = useState(selected?.party_code || "");
  const wrapperRef = useRef<HTMLDivElement>(null);
  const selectRef = useRef<SelectHandle>(null);

  const options = useMemo(
    () => [
      { value: "", label: "Select account" },
      ...parties.map((p) => ({
        value: p.id,
        label: `${p.party_code} — ${p.name_en}`,
      })),
    ],
    [parties],
  );

  useEffect(() => {
    setCode(selected?.party_code || "");
  }, [selected?.id, selected?.party_code]);

  async function resolve(raw: string): Promise<boolean> {
    const trimmed = raw.trim();
    if (!trimmed) {
      onChange("");
      return false;
    }
    const local = parties.find(
      (p) => p.party_code.toLowerCase() === trimmed.toLowerCase(),
    );
    if (local) {
      onChange(local.id);
      setCode(local.party_code);
      return true;
    }
    try {
      const supabase = createClient();
      const { data } = await supabase.rpc("get_party_by_code", {
        p_company_id: companyId,
        p_code: trimmed,
      });
      const party = Array.isArray(data) ? data[0] : data;
      if (party) {
        onChange(party.id);
        setCode(party.party_code);
        return true;
      }
    } catch {
      // offline fallback
    }
    return false;
  }

  return (
    <div ref={wrapperRef} className="flex gap-1.5">
      <input
        className={cn(fieldControlClass, "h-9 w-20 shrink-0 px-2")}
        value={code}
        placeholder="Code"
        onChange={(e) => setCode(e.target.value)}
        onBlur={() => void resolve(code)}
        onKeyDown={async (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            e.stopPropagation();
            const inputEl = e.currentTarget;
            if (!code.trim()) {
              selectRef.current?.open();
              return;
            }
            const ok = await resolve(code);
            if (ok) {
              const selectBtn =
                wrapperRef.current?.querySelector<HTMLElement>("button");
              focusNextField(selectBtn || inputEl);
            } else {
              selectRef.current?.open(code);
            }
          }
        }}
      />
      <Select
        ref={selectRef}
        size="sm"
        className="min-w-0 flex-1"
        value={value}
        options={options}
        onChange={(e) => {
          onChange(e.target.value);
          const p = parties.find((x) => x.id === e.target.value);
          setCode(p?.party_code || "");
        }}
      />
    </div>
  );
}
