import { ChartCard } from "@/components/analytics/chart-card";
import { RankBars, TrendAreaChart } from "@/components/analytics/charts";
import { StatCard, StatsGrid } from "@/components/analytics/stat-card";
import { RecoverySheet } from "@/components/reports/recovery-sheet";
import { FilterMultiSelect, ReportFilterActions } from "@/components/reports/report-filters";
import { UrlFilterForm } from "@/components/reports/url-filter-form";
import { ReportSectionHead } from "@/components/reports/report-section-head";
import { CreateDialogButton } from "@/components/ui/create-dialog";
import { PrintButton } from "@/components/ui/print-button";
import { Select } from "@/components/ui/select";
import { RecoveryForm } from "@/components/vouchers/recovery-form";
import { lastNDates, sumByDay } from "@/lib/analytics/aggregate";
import { hasCustomerCropsAccess, requireCompanyContext } from "@/lib/auth";
import { parseReportList } from "@/lib/reports/filter-params";
import { buildRecoverySheet, parseScopeToken } from "@/lib/reports/recovery-data";
import { LIST_STATS_COOKIE, rememberStats } from "@/lib/list-stats-revision";
import { fetchAllActiveParties } from "@/lib/queries/parties";
import { fetchCompanySalesmen } from "@/lib/queries/salesmen";
import type { Party } from "@/lib/types/database";
import { cookies } from "next/headers";
import { localDateIso, monthStartLocal } from "@/lib/dates";
import { formatPkr } from "@/lib/utils";
import { Layers, Sprout, Store, Wallet } from "lucide-react";
import Link from "next/link";

function today() {
  return localDateIso();
}

function monthStart() {
  return monthStartLocal();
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

export default async function RecoverySheetPage({
  searchParams,
}: {
  searchParams: Promise<{
    from?: string;
    to?: string;
    sector?: string;
    crop?: string;
    season?: string;
    scope?: string;
    party?: string;
    include?: string;
  }>;
}) {
  const sp = await searchParams;
  const ctx = await requireCompanyContext();
  const { company, offline, profile, user } = ctx;
  const cropsEnabled = hasCustomerCropsAccess(profile, user);
  // Normalize if the user typed To before From (or browser swapped them).
  let from = sp.from || monthStart();
  let to = sp.to || today();
  if (from && to && from > to) {
    const swap = from;
    from = to;
    to = swap;
  }

  if (offline) {
    const { OfflineRecoverySheetPage } = await import(
      "@/components/offline/offline-recovery-sheet"
    );
    return (
      <OfflineRecoverySheetPage
        companyId={company.id}
        companyName={company.name}
        organizationId={company.organization_id}
        searchParams={sp}
      />
    );
  }

  const { supabase } = ctx;
  const sectors = parseReportList(sp.sector);
  const partyIds = parseReportList(sp.party);
  const selectedCrops = cropsEnabled ? parseReportList(sp.crop) : [];
  const selectedSeason = cropsEnabled ? (sp.season || "").trim() : "";
  const scopeToken = sp.scope || "all";
  const { scope, brand, warehouseId } = parseScopeToken(scopeToken);
  const include =
    sp.include === "dues" || sp.include === "nonzero" ? sp.include : "all";

  const townLabel =
    sectors.length === 0
      ? "All Towns"
      : sectors.length === 1
        ? sectors[0]
        : `${sectors.length} sectors`;

  const from7 = lastNDates(7)[0];
  const statsRevision = (await cookies()).get(LIST_STATS_COOKIE)?.value || "";
  const [sheet, parties, { data: weekRec }, salesmen] =
    await Promise.all([
      buildRecoverySheet(supabase, {
        companyId: company.id,
        from,
        to,
        sectors,
        crops: selectedCrops,
        season: selectedSeason,
        scope,
        brand,
        warehouseId,
        partyIds,
        include,
      }),
      rememberStats(`recovery-parties:${company.id}:${statsRevision}`, () =>
        fetchAllActiveParties(supabase, company.id, {
          subtypes: ["customer", "both"],
        }),
      ).catch(() => [] as Party[]),
      supabase
        .from("recoveries")
        .select("recovery_date, amount, parties(name_en)")
        .eq("company_id", company.id)
        .gte("recovery_date", from7),
      fetchCompanySalesmen(supabase, company.id),
    ]);

  const sectorOptions = distinctSorted(parties.map((p) => p.route));

  const sectorSet = new Set(sectors.map((s) => s.trim()).filter(Boolean));
  const partyOptions = (parties || [])
    .filter((p) => {
      if (!sectorSet.size) return true;
      return sectorSet.has(String(p.route || "").trim());
    })
    .map((p) => ({
      value: p.id,
      label: `${p.party_code} — ${p.name_en}`,
    }));

  const dueTotal = sheet.grand.dueTotal;
  const dueShops = sheet.flat.filter((r) => Number(r.balance) > 0.005).length;
  const weekCollected = (weekRec || []).reduce(
    (s, r) => s + Number(r.amount || 0),
    0,
  );
  const recoveryTrend = sumByDay(
    (weekRec || []).map((r) => ({
      date: r.recovery_date,
      amount: Number(r.amount || 0),
    })),
    7,
  );
  const topDue = sheet.flat
    .filter((r) => Number(r.balance) > 0.005)
    .slice()
    .sort((a, b) => Number(b.balance) - Number(a.balance))
    .slice(0, 6)
    .map((r) => ({ name: `${r.party_code} ${r.name_en}`, value: Number(r.balance) }));

  const scopeOptions = [
    { value: "all", label: "All customers" },
    ...sheet.warehouseOptions.map((w) => ({
      value: `wh:${w.id}`,
      label: `Company — ${w.name}`,
    })),
    ...sheet.brandOptions.map((b) => ({
      value: `brand:${b}`,
      label: `Brand — ${b}`,
    })),
  ];

  return (
    <div className="animate-rise space-y-6">
      <ReportSectionHead
        size="page"
        title="Customer receivables"
        subtitle={`Shop balances (Dr/Cr) for field collection — ${company.name}. Use View / Edit / Delete on each row. Edit lists every recovery for that shop so a duplicate can be searched and deleted.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <CreateDialogButton
              label="Record recovery"
              title="Record recovery"
              description="Add one or more collections, then post them together"
              size="xl"
              createKey="recovery"
            >
              <RecoveryForm
                companyId={company.id}
                organizationId={company.organization_id}
                parties={(parties || []) as Party[]}
                salesmen={salesmen}
              />
            </CreateDialogButton>
            <a
              href="/salesman/recoveries"
              className="inline-flex h-10 items-center rounded-lg border border-[var(--border)] bg-white px-3 text-sm font-medium text-[var(--muted)] hover:text-[var(--ink)]"
            >
              Recovery history
            </a>
            <PrintButton label="Print / Download PDF" />
          </div>
        }
      />

      <StatsGrid>
        <StatCard
          label="Total due"
          value={dueTotal}
          format="money"
          icon={Wallet}
          tone="warn"
          hint="Outstanding Dr balances in this view"
        />
        <StatCard
          label="Due shops"
          value={dueShops}
          format="number"
          icon={Store}
          hint="Shops with balance to recover"
        />
        <StatCard
          label="Collected (7d)"
          value={weekCollected}
          format="money"
          icon={Wallet}
          tone="ok"
          hint="Cash already recovered this week"
        />
        <StatCard
          label="Sectors"
          value={sheet.sections.length}
          format="number"
          icon={Layers}
          tone="neutral"
          hint="Sector blocks on this sheet"
        />
      </StatsGrid>

      <div className="grid gap-4 lg:grid-cols-3">
        <ChartCard
          className="lg:col-span-2"
          title="Recovery trend"
          subtitle="Daily collections — last 7 days"
        >
          <TrendAreaChart data={recoveryTrend} valueLabel="Collected" />
        </ChartCard>
        <ChartCard title="Biggest dues" subtitle="Start field visits here">
          <RankBars data={topDue} />
        </ChartCard>
      </div>

      <UrlFilterForm className="panel no-print grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <label className="mb-1.5 block text-xs font-semibold uppercase text-[var(--muted)]">
            From date
          </label>
          <input
            type="date"
            name="from"
            defaultValue={from}
            className="h-10 w-full rounded-lg border border-[var(--border)] px-3 text-sm"
          />
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-semibold uppercase text-[var(--muted)]">
            To date
          </label>
          <input
            type="date"
            name="to"
            defaultValue={to}
            className="h-10 w-full rounded-lg border border-[var(--border)] px-3 text-sm"
          />
        </div>
        <FilterMultiSelect
          name="sector"
          label="Sector"
          value={sp.sector}
          allLabel="All sectors"
          options={sectorOptions.map((s) => ({ value: s, label: s }))}
        />
        <FilterMultiSelect
          name="party"
          label="Customer"
          value={sp.party}
          allLabel="All customers"
          options={partyOptions}
        />
        {cropsEnabled ? (
          <>
            <FilterMultiSelect
              name="crop"
              label="Crops"
              value={sp.crop}
              allLabel="All crops"
              options={distinctSorted([
                ...(sheet.cropOptions || []),
                ...parties.flatMap((p) => p.crop_types || []),
              ]).map((c) => ({ value: c, label: c }))}
            />
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase text-[var(--muted)]">
                Harvest season
              </label>
              <Select
                name="season"
                defaultValue={selectedSeason}
                options={[
                  { value: "", label: "All seasons" },
                  { value: "Kharif", label: "Kharif (Oct – Dec)" },
                  { value: "Rabi", label: "Rabi (Apr – May)" },
                ]}
              />
            </div>
          </>
        ) : null}
        <div>
          <label className="mb-1.5 block text-xs font-semibold uppercase text-[var(--muted)]">
            Scope (brand / company)
          </label>
          <Select name="scope" defaultValue={scopeToken} options={scopeOptions} />
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-semibold uppercase text-[var(--muted)]">
            Balance
          </label>
          <Select
            name="include"
            defaultValue={include}
            options={[
              { value: "all", label: "All shops" },
              { value: "nonzero", label: "With balance only (Dr + Cr)" },
              { value: "dues", label: "Due only (Dr)" },
            ]}
          />
        </div>
        <ReportFilterActions submitLabel="Apply filters" />
      </UrlFilterForm>

      {cropsEnabled &&
      sheet.cropDueSummary &&
      sheet.cropDueSummary.length > 0 ? (
        <div className="panel no-print space-y-2.5 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sprout className="h-4 w-4 text-emerald-700" />
              <span className="text-xs font-semibold uppercase tracking-wider text-[var(--ink)]">
                Receivables by Crop (Click to filter)
              </span>
            </div>
            {selectedCrops.length > 0 ? (
              <Link
                href={`/reports/recovery?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}${
                  sp.sector ? `&sector=${encodeURIComponent(sp.sector)}` : ""
                }${sp.include ? `&include=${encodeURIComponent(sp.include)}` : ""}`}
                className="text-xs font-semibold text-[var(--brand)] hover:underline"
              >
                Clear crop filter
              </Link>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            {sheet.cropDueSummary.map((item) => {
              const active = selectedCrops.some(
                (c) => c.toLowerCase() === item.crop.toLowerCase(),
              );
              const nextCrops = active
                ? selectedCrops.filter(
                    (c) => c.toLowerCase() !== item.crop.toLowerCase(),
                  )
                : [...selectedCrops, item.crop];
              const qs = new URLSearchParams();
              qs.set("from", from);
              qs.set("to", to);
              if (sp.sector) qs.set("sector", sp.sector);
              if (sp.party) qs.set("party", sp.party);
              if (sp.scope) qs.set("scope", sp.scope);
              if (sp.include) qs.set("include", sp.include);
              if (selectedSeason) qs.set("season", selectedSeason);
              if (nextCrops.length) qs.set("crop", nextCrops.join(","));
              return (
                <Link
                  key={item.crop}
                  href={`/reports/recovery?${qs.toString()}`}
                  className={
                    active
                      ? "inline-flex items-center gap-2 rounded-xl border border-emerald-700 bg-emerald-700 px-3 py-1.5 text-xs font-semibold !text-white shadow-sm"
                      : "inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/60 px-3 py-1.5 text-xs font-medium text-emerald-950 hover:border-emerald-500 hover:bg-emerald-100/70"
                  }
                >
                  <span>{item.crop}</span>
                  <span
                    className={
                      active
                        ? "rounded-full bg-white/20 px-1.5 py-0.5 text-[11px] tabular-nums"
                        : "rounded-full bg-white px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-rose-700 ring-1 ring-emerald-200"
                    }
                  >
                    {formatPkr(item.dueTotal)}
                  </span>
                  <span
                    className={
                      active
                        ? "text-[10px] text-emerald-100"
                        : "text-[10px] text-[var(--muted)]"
                    }
                  >
                    ({item.shopCount})
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      ) : null}

      <RecoverySheet
        companyName={company.name}
        from={from}
        to={to}
        scopeLabel={sheet.scopeLabel}
        townLabel={townLabel}
        sections={sheet.sections}
        grand={sheet.grand}
        canEdit
        companyId={company.id}
        cropsEnabled={cropsEnabled}
      />
    </div>
  );
}
