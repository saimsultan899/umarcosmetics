"use client";

import { LocationSelect } from "@/components/forms/location-select";
import { Button } from "@/components/ui/button";
import { useCreateDialogClose } from "@/components/ui/create-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { handleEnterAsNext } from "@/lib/keyboard/enter-nav";
import {
  PARTY_CITIES,
  PARTY_SECTORS,
  headFromCity,
  mergeLocationOptions,
} from "@/lib/locations";
import { useSingleSubmit } from "@/lib/forms/single-submit";
import { offlineAwareSubmit, allocateNextPartyCode } from "@/lib/offline/offline-submit";
import { createClient } from "@/lib/supabase/client";
import type { Party, PartySubtype, PartyType, SaleChannel } from "@/lib/types/database";
import { AMOUNT_PLACEHOLDER, AMOUNT_STEP } from "@/lib/utils";
import { Sprout } from "lucide-react";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useMemo, useState } from "react";

const COMMON_CUSTOMER_CROPS = [
  "Wheat",
  "Cotton",
  "Rice",
  "Maize",
  "Sugarcane",
  "Potato",
  "Vegetables",
  "Fruits",
  "Soybean",
  "Oilseeds",
];

type PartyFormState = {
  party_code: string;
  name_en: string;
  name_ur: string;
  party_type: PartyType;
  party_subtype: PartySubtype;
  city: string;
  head: string;
  route: string;
  address: string;
  mobile: string;
  phone: string;
  contact_person: string;
  ntn: string;
  opening_balance: string;
  credit_limit: string;
  sale_channel: SaleChannel;
};

export function PartyForm({
  companyId,
  organizationId,
  initial,
  onDone,
  cityOptions = [],
  sectorOptions = [],
  defaultSubtype,
  defaultPartyType,
  cropsEnabled = false,
}: {
  companyId: string;
  organizationId: string;
  initial?: Party | null;
  onDone?: () => void;
  cityOptions?: string[];
  sectorOptions?: string[];
  /** Pre-select subtype when adding from Customers / Vendors views. */
  defaultSubtype?: PartySubtype;
  /** Pre-select ledger type when adding from Chart of Accounts. */
  defaultPartyType?: PartyType;
  /** Super Admin flag: show multi-crop, harvest season, and acreage on customer forms. */
  cropsEnabled?: boolean;
}) {
  const router = useRouter();
  const closeDialog = useCreateDialogClose();
  const [loading, setLoading] = useState(false);
  const singleSubmit = useSingleSubmit();
  const [error, setError] = useState<string | null>(null);
  const [autoCode, setAutoCode] = useState(!initial);
  const [cropTypesList, setCropTypesList] = useState<string[]>(
    () => initial?.crop_types ?? [],
  );
  const [knownCompanyCrops, setKnownCompanyCrops] = useState<string[]>([]);
  const [customCrop, setCustomCrop] = useState("");
  const [harvestSeason, setHarvestSeason] = useState(
    () => initial?.harvest_season ?? "",
  );
  const [landAcres, setLandAcres] = useState(() =>
    initial?.land_acres != null ? String(initial.land_acres) : "",
  );

  useEffect(() => {
    if (!cropsEnabled || !companyId) return;
    let active = true;
    const supabase = createClient();
    void (async () => {
      try {
        const [{ data: prodRows }, { data: partyRows }] = await Promise.all([
          supabase
            .from("products")
            .select("crop_types")
            .eq("company_id", companyId)
            .not("crop_types", "eq", "{}")
            .limit(500),
          supabase
            .from("parties")
            .select("crop_types")
            .eq("company_id", companyId)
            .not("crop_types", "eq", "{}")
            .limit(500),
        ]);
        if (!active) return;
        const set = new Set<string>();
        for (const r of [...(prodRows || []), ...(partyRows || [])]) {
          const arr = (r as { crop_types?: string[] | null }).crop_types;
          for (const c of arr || []) {
            const t = String(c || "").trim();
            if (t) set.add(t);
          }
        }
        setKnownCompanyCrops([...set].sort((a, b) => a.localeCompare(b)));
      } catch {
        // Offline or column not yet migrated
      }
    })();
    return () => {
      active = false;
    };
  }, [cropsEnabled, companyId]);

  function toggleCrop(crop: string) {
    const trimmed = crop.trim();
    if (!trimmed) return;
    setCropTypesList((prev) =>
      prev.some((x) => x.toLowerCase() === trimmed.toLowerCase())
        ? prev.filter((x) => x.toLowerCase() !== trimmed.toLowerCase())
        : [...prev, trimmed],
    );
  }

  const [form, setForm] = useState<PartyFormState>({
    party_code: initial?.party_code || "",
    name_en: initial?.name_en || "",
    name_ur: initial?.name_ur || "",
    party_type: initial?.party_type || defaultPartyType || "PARTY",
    party_subtype:
      initial?.party_subtype ||
      (defaultSubtype === "supplier" ||
      defaultSubtype === "customer" ||
      defaultSubtype === "both" ||
      defaultSubtype === "other"
        ? defaultSubtype
        : "customer"),
    city: initial?.city || initial?.head || "",
    head: initial?.head || headFromCity(initial?.city) || "",
    route: initial?.route || "",
    address: initial?.address || "",
    mobile: initial?.mobile || "",
    phone: initial?.phone || "",
    contact_person: initial?.contact_person || "",
    ntn: initial?.ntn || "",
    opening_balance: String(initial?.opening_balance ?? 0),
    credit_limit: String(initial?.credit_limit ?? 0),
    sale_channel: initial?.sale_channel || "retail",
  });

  useEffect(() => {
    if (initial) return;
    let cancelled = false;
    (async () => {
      try {
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          const code = await allocateNextPartyCode(companyId);
          if (!cancelled) {
            setForm((f) => ({ ...f, party_code: f.party_code || code }));
            setAutoCode(true);
          }
          return;
        }
        const supabase = createClient();
        const result = await Promise.race([
          supabase.rpc("peek_next_party_code", { p_company_id: companyId }),
          new Promise<null>((r) => setTimeout(() => r(null), 3000)),
        ]);
        const data =
          result && typeof result === "object" && "data" in result
            ? (result as { data: unknown }).data
            : null;
        if (!cancelled && data) {
          setForm((f) => ({ ...f, party_code: String(data) }));
          setAutoCode(true);
        } else if (!cancelled) {
          const code = await allocateNextPartyCode(companyId);
          if (!cancelled) {
            setForm((f) => ({ ...f, party_code: f.party_code || code }));
            setAutoCode(true);
          }
        }
      } catch {
        if (!cancelled) {
          const code = await allocateNextPartyCode(companyId);
          if (!cancelled) {
            setForm((f) => ({ ...f, party_code: f.party_code || code }));
            setAutoCode(true);
          }
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [companyId, initial]);

  function set<K extends keyof PartyFormState>(key: K, value: PartyFormState[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  const [extraCities, setExtraCities] = useState<string[]>([]);
  const [extraSectors, setExtraSectors] = useState<string[]>([]);

  function setCityHead(value: string) {
    setForm((f) => ({ ...f, city: value, head: headFromCity(value) || "" }));
  }

  const cities = useMemo(
    () =>
      mergeLocationOptions(
        [...cityOptions, ...extraCities],
        cityOptions.length ? [] : PARTY_CITIES,
        form.city || form.head,
      ),
    [cityOptions, extraCities, form.city, form.head],
  );
  const sectors = useMemo(
    () =>
      mergeLocationOptions(
        [...sectorOptions, ...extraSectors],
        sectorOptions.length ? [] : PARTY_SECTORS,
        form.route,
      ),
    [sectorOptions, extraSectors, form.route],
  );

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    await singleSubmit(async () => {
    setLoading(true);
    setError(null);
    const supabase = createClient();

    let partyCode = form.party_code.trim();
    if (!initial && autoCode) {
      try {
        const { data: allocated } = await supabase.rpc(
          "next_party_code",
          { p_company_id: companyId },
        );
        if (allocated) {
          partyCode = String(allocated);
          setForm((f) => ({ ...f, party_code: partyCode }));
        }
      } catch {
        partyCode = await allocateNextPartyCode(companyId);
        setForm((f) => ({ ...f, party_code: partyCode }));
      }
    }

    if (!partyCode) {
      partyCode = await allocateNextPartyCode(companyId);
    }

    const city = form.city.trim() || null;
    const head = headFromCity(city);
    const route = form.route.trim() || null;
    const payload: Record<string, unknown> = {
      organization_id: organizationId,
      company_id: companyId,
      party_code: partyCode,
      name_en: form.name_en.trim(),
      name_ur: form.name_ur.trim() || null,
      party_type: form.party_type,
      party_subtype: form.party_subtype,
      city,
      head,
      route,
      address: form.address.trim() || null,
      mobile: form.mobile.trim() || null,
      phone: form.phone.trim() || null,
      contact_person: form.contact_person.trim() || null,
      ntn: form.ntn.trim() || null,
      opening_balance: Number(form.opening_balance || 0),
      credit_limit: Number(form.credit_limit || 0),
      sale_channel: form.sale_channel,
      is_active: true,
    };

    if (initial) {
      payload.id = initial.id;
    }

    const isCustomerLike =
      form.party_type === "PARTY" &&
      (form.party_subtype === "customer" || form.party_subtype === "both");
    const cropsPayload =
      cropsEnabled && isCustomerLike
        ? {
            crop_types: cropTypesList,
            harvest_season: harvestSeason.trim() || null,
            land_acres:
              landAcres.trim() !== "" && Number(landAcres) > 0
                ? Number(landAcres)
                : null,
          }
        : {};

    try {
      const res = await offlineAwareSubmit({
        mutationType: initial ? "party_update" : "party_create",
        companyId,
        organizationId,
        cacheStore: "parties",
        cacheRecord: { ...payload, ...cropsPayload },
        payload,
      });

      if (
        cropsEnabled &&
        isCustomerLike &&
        res.source === "server" &&
        res.id
      ) {
        const { error: cropErr } = await supabase
          .from("parties")
          .update(cropsPayload)
          .eq("id", res.id);
        if (cropErr) throw cropErr;
      }

      const remember = [
        city ? { kind: "city" as const, name: city } : null,
        head ? { kind: "head" as const, name: head } : null,
        route ? { kind: "sector" as const, name: route } : null,
      ].filter(Boolean) as Array<{ kind: "city" | "head" | "sector"; name: string }>;
      for (const row of remember) {
        try {
          await supabase.from("company_locations").insert({
            organization_id: organizationId,
            company_id: companyId,
            kind: row.kind,
            name: row.name,
          });
        } catch {
          // Non-critical if offline
        }
      }

      setLoading(false);
      onDone?.();
      closeDialog?.();
      router.refresh();
    } catch (err: any) {
      setLoading(false);
      setError(err?.message || String(err));
    }
    });
  }

  const accountKind =
    form.party_subtype === "supplier"
      ? "Vendor"
      : form.party_type !== "PARTY"
        ? "Account"
        : "Customer";

  return (
    <form
      onSubmit={onSubmit}
      className="grid gap-3 sm:grid-cols-2"
      data-enter-root
      onKeyDown={(e) => handleEnterAsNext(e)}
    >
      <div>
        <Label>{accountKind} code (auto serial)</Label>
        <Input
          value={form.party_code}
          onChange={(e) => {
            setAutoCode(false);
            set("party_code", e.target.value);
          }}
          required
          readOnly={!!initial}
          className={initial ? "bg-[var(--surface-2)]" : undefined}
        />
        {!initial ? (
          <p className="mt-1 text-[11px] text-[var(--muted)]">
            {autoCode
              ? "Next serial reserved on save. Edit to override manually."
              : "Manual code — serial auto mode off for this entry."}
          </p>
        ) : null}
      </div>
      <div>
        <Label>{accountKind} name</Label>
        <Input value={form.name_en} onChange={(e) => set("name_en", e.target.value)} required />
      </div>
      <div>
        <Label>Urdu name</Label>
        <Input value={form.name_ur} onChange={(e) => set("name_ur", e.target.value)} dir="rtl" />
      </div>
      <div>
        <Label>Type</Label>
        <Select
          value={form.party_type}
          onChange={(e) => set("party_type", e.target.value as PartyType)}
        >
          {(["PARTY", "ASSETS", "CAPITAL", "EXPENSES", "INCOME"] as PartyType[]).map((t) => (
            <option key={t} value={t}>
              {t === "PARTY" ? "Customer" : t}
            </option>
          ))}
        </Select>
      </div>
      <div>
        <Label>Subtype</Label>
        <Select
          value={form.party_subtype}
          onChange={(e) => set("party_subtype", e.target.value as PartySubtype)}
        >
          <option value="customer">Customer / Shop</option>
          <option value="supplier">Vendor</option>
          <option value="both">Both</option>
          <option value="other">Other</option>
        </Select>
      </div>
      <div>
        <Label>Sale channel</Label>
        <Select
          value={form.sale_channel}
          onChange={(e) => set("sale_channel", e.target.value as SaleChannel)}
        >
          <option value="retail">Retail</option>
          <option value="wholesale">Wholesale</option>
        </Select>
      </div>
      <LocationSelect
        companyId={companyId}
        organizationId={organizationId}
        kind="city"
        label="City / Head"
        value={form.city}
        options={cities}
        placeholder="Select city / head"
        onChange={setCityHead}
        onAdded={(v) => setExtraCities((p) => [...p, v])}
      />
      <LocationSelect
        companyId={companyId}
        organizationId={organizationId}
        kind="sector"
        label="Sector"
        value={form.route}
        options={sectors}
        placeholder="Select sector"
        onChange={(v) => set("route", v)}
        onAdded={(v) => setExtraSectors((p) => [...p, v])}
      />
      <div className="sm:col-span-2">
        <Label>Address</Label>
        <Input value={form.address} onChange={(e) => set("address", e.target.value)} />
      </div>
      <div>
        <Label>Shop number</Label>
        <Input value={form.mobile} onChange={(e) => set("mobile", e.target.value)} />
      </div>
      <div>
        <Label>Owner number</Label>
        <Input value={form.phone} onChange={(e) => set("phone", e.target.value)} />
      </div>
      <div>
        <Label>Contact person</Label>
        <Input value={form.contact_person} onChange={(e) => set("contact_person", e.target.value)} />
      </div>
      <div>
        <Label>NTN</Label>
        <Input value={form.ntn} onChange={(e) => set("ntn", e.target.value)} />
      </div>
      <div>
        <Label>Opening balance</Label>
        <Input
          type="number"
          step={AMOUNT_STEP}
          placeholder={AMOUNT_PLACEHOLDER}
          value={form.opening_balance}
          onChange={(e) => set("opening_balance", e.target.value)}
        />
      </div>
      <div>
        <Label>Credit limit</Label>
        <Input
          type="number"
          step={AMOUNT_STEP}
          placeholder={AMOUNT_PLACEHOLDER}
          value={form.credit_limit}
          onChange={(e) => set("credit_limit", e.target.value)}
        />
      </div>

      {cropsEnabled &&
      form.party_type === "PARTY" &&
      (form.party_subtype === "customer" || form.party_subtype === "both") ? (
        <div className="sm:col-span-2 space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
          <div className="flex items-center gap-2 border-b border-emerald-200/80 pb-2">
            <Sprout className="h-4 w-4 text-emerald-700" />
            <span className="text-xs font-semibold uppercase tracking-wider text-emerald-900">
              Customer Crops &amp; Seasonal Credit
            </span>
          </div>

          <div className="space-y-2">
            <Label>Crops (Select one or multiple)</Label>
            <div className="flex flex-wrap gap-1.5">
              {Array.from(
                new Set([
                  ...COMMON_CUSTOMER_CROPS,
                  ...knownCompanyCrops,
                  ...cropTypesList,
                ]),
              ).map((crop) => {
                const selected = cropTypesList.some(
                  (c) => c.toLowerCase() === crop.toLowerCase(),
                );
                return (
                  <button
                    key={crop}
                    type="button"
                    onClick={() => toggleCrop(crop)}
                    className={
                      selected
                        ? "rounded-full border border-emerald-700 bg-emerald-700 px-2.5 py-0.5 text-xs font-semibold text-white"
                        : "rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-xs text-slate-700 hover:border-emerald-500 hover:bg-emerald-50"
                    }
                  >
                    {selected ? "✓ " : "+ "}
                    {crop}
                  </button>
                );
              })}
            </div>
            <div className="flex gap-2">
              <Input
                value={customCrop}
                onChange={(e) => setCustomCrop(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && customCrop.trim()) {
                    e.preventDefault();
                    e.stopPropagation();
                    toggleCrop(customCrop);
                    setCustomCrop("");
                  }
                }}
                placeholder="Type custom crop (e.g. Mango, Citrus, Chillies)..."
              />
              {customCrop.trim() ? (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    toggleCrop(customCrop);
                    setCustomCrop("");
                  }}
                >
                  Add crop
                </Button>
              ) : null}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>Harvest / Recovery Season</Label>
              <Select
                value={harvestSeason}
                onChange={(e) => setHarvestSeason(e.target.value)}
              >
                <option value="">Any / Not set</option>
                <option value="Kharif">Kharif (Oct – Dec harvest)</option>
                <option value="Rabi">Rabi (Apr – May harvest)</option>
                <option value="Both">Both (Kharif &amp; Rabi)</option>
              </Select>
            </div>
            <div>
              <Label>Land / Acreage (Acres, optional)</Label>
              <Input
                type="number"
                min="0"
                step="0.5"
                value={landAcres}
                onChange={(e) => setLandAcres(e.target.value)}
                placeholder="e.g. 25"
              />
            </div>
          </div>
        </div>
      ) : null}

      {error ? (
        <p className="sm:col-span-2 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {error}
        </p>
      ) : null}

      <div className="sm:col-span-2">
        <Button type="submit" loading={loading}>
          {loading ? "Saving..." : initial ? "Update party" : "Save party"}
        </Button>
      </div>
    </form>
  );
}
