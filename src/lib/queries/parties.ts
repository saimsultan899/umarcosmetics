import { rememberStats } from "@/lib/list-stats-revision";
import {
  buildPaginationMeta,
  parsePaginationParams,
  spString,
  toRange,
  type PaginationMeta,
} from "@/lib/pagination";
import {
  applyPartyQueryFilters,
  matchesPartyLocation,
  parsePartyLocationFilters,
  partyPlace,
  type PartyLocationFilters,
} from "@/lib/queries/party-filters";
import { fetchAllPages } from "@/lib/supabase/fetch-all-pages";
import type { Party, PartyType } from "@/lib/types/database";
import type { SupabaseClient } from "@supabase/supabase-js";

export type PartySubtypeFilter =
  | "all"
  | "customer"
  | "supplier"
  | "both"
  | "other"
  | "credit";

export type PartyViewFilter = "all" | "ledger" | "trading";

const LEDGER_TYPES: PartyType[] = ["ASSETS", "CAPITAL", "EXPENSES", "INCOME"];

export type PartyListStats = {
  total: number;
  customers: number;
  suppliers: number;
  withCreditLimit: number;
  subtypeMix: Array<{ name: string; value: number }>;
  ledgerMix: Array<{ name: string; value: number }>;
  cityBars: Array<{ name: string; value: number }>;
  mode: PartyViewFilter;
};

export type PartyListResult = {
  parties: Party[];
  pagination: PaginationMeta;
  stats: PartyListStats;
  cityOptions: string[];
  sectorOptions: string[];
  headOptions: string[];
  cropOptions?: string[];
};

/** Load every active party (past the default 1000-row API page). */
export async function fetchAllActiveParties(
  supabase: SupabaseClient,
  companyId: string,
  opts?: {
    subtypes?: Array<Party["party_subtype"]>;
    /** Extra columns; default `*`. */
    columns?: string;
    partyType?: Party["party_type"];
  },
): Promise<Party[]> {
  const columns = opts?.columns || "*";
  return fetchAllPages<Party>((from, to) => {
    let query = supabase
      .from("parties")
      .select(columns)
      .eq("company_id", companyId)
      .eq("is_active", true)
      .order("sort_order", { ascending: true })
      .order("party_code", { ascending: true })
      .range(from, to);
    if (opts?.partyType) query = query.eq("party_type", opts.partyType);
    if (opts?.subtypes?.length) {
      query = query.in("party_subtype", opts.subtypes);
    }
    return query;
  });
}

function applyViewFilter(query: any, view: PartyViewFilter) {
  if (view === "ledger") {
    return query.in("party_type", LEDGER_TYPES);
  }
  if (view === "trading") {
    return query.eq("party_type", "PARTY");
  }
  return query;
}

function applySubtypeFilter(query: any, subtype: PartySubtypeFilter) {
  if (subtype === "credit") {
    return query.gt("credit_limit", 0);
  }
  if (subtype === "customer") {
    return query.in("party_subtype", ["customer", "both"]);
  }
  if (subtype === "supplier") {
    return query.in("party_subtype", ["supplier", "both"]);
  }
  if (subtype === "both") {
    return query.eq("party_subtype", "both");
  }
  if (subtype === "other") {
    return query.eq("party_subtype", "other");
  }
  return query;
}

function baseQuery(supabase: SupabaseClient, companyId: string) {
  return supabase
    .from("parties")
    .select("*", { count: "exact" })
    .eq("company_id", companyId);
}

type PartyStatRow = {
  party_type: PartyType | null;
  party_subtype: string | null;
  credit_limit: number | null;
  city: string | null;
  route: string | null;
  head: string | null;
  party_code: string | null;
  name_en: string | null;
  name_ur: string | null;
  mobile: string | null;
  phone: string | null;
  crop_types?: string[] | null;
  harvest_season?: string | null;
};

function matchesPartySearch(row: PartyStatRow, q: string) {
  if (!q) return true;
  const needle = q.toLowerCase();
  return [
    row.party_code,
    row.name_en,
    row.name_ur,
    row.city,
    row.route,
    row.head,
    row.mobile,
    row.phone,
    row.harvest_season,
    ...(row.crop_types || []),
  ].some((value) => (value || "").toLowerCase().includes(needle));
}

function matchesSubtype(row: PartyStatRow, subtype: PartySubtypeFilter) {
  if (subtype === "credit") return Number(row.credit_limit) > 0;
  if (subtype === "customer") {
    return row.party_subtype === "customer" || row.party_subtype === "both";
  }
  if (subtype === "supplier") {
    return row.party_subtype === "supplier" || row.party_subtype === "both";
  }
  if (subtype === "both" || subtype === "other") return row.party_subtype === subtype;
  return true;
}

function matchesPartyView(row: PartyStatRow, view: PartyViewFilter) {
  if (view === "ledger") return LEDGER_TYPES.includes(row.party_type as PartyType);
  if (view === "trading") return row.party_type === "PARTY";
  return true;
}

function aggregateCities(rows: Array<{ city: string | null }>) {
  const cities = new Map<string, number>();
  for (const row of rows) {
    const key = row.city?.trim() || "No city";
    cities.set(key, (cities.get(key) || 0) + 1);
  }
  return [...cities.entries()]
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 6);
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

/** Every party matching the list filters, for PDF and print. */
export async function fetchPartiesForExport(
  supabase: SupabaseClient,
  companyId: string,
  searchParams: Record<string, string | string[] | undefined>,
): Promise<Party[]> {
  const q = spString(searchParams, "q") || "";
  const rawView = spString(searchParams, "view");
  const view: PartyViewFilter =
    rawView === "ledger" || rawView === "trading" ? rawView : "all";
  const subtype = (view === "ledger"
    ? "all"
    : spString(searchParams, "type") || "all") as PartySubtypeFilter;
  const location = parsePartyLocationFilters(searchParams);

  return fetchAllPages<Party>((from, to) => {
    let query = supabase.from("parties").select("*").eq("company_id", companyId);
    query = applyViewFilter(query, view);
    query = applySubtypeFilter(query, subtype);
    query = applyPartyQueryFilters(query, q, location);
    return query
      .order("sort_order", { ascending: true })
      .order("party_code", { ascending: true })
      .range(from, to);
  });
}

type PartyListExtras = Pick<
  PartyListResult,
  "stats" | "cityOptions" | "sectorOptions" | "headOptions" | "cropOptions"
>;

/** Charts and filter lists. Not tied to the current page of rows. */
async function loadPartyListExtras(
  supabase: SupabaseClient,
  companyId: string,
  view: PartyViewFilter,
  subtype: PartySubtypeFilter,
  q: string,
  location: PartyLocationFilters,
): Promise<PartyListExtras> {
  const [activeRows, savedLocations] = await Promise.all([
    fetchAllPages<PartyStatRow>((fromPage, toPage) =>
      supabase
        .from("parties")
        .select(
          "party_type, party_subtype, credit_limit, city, route, head, party_code, name_en, name_ur, mobile, phone, crop_types, harvest_season",
        )
        .eq("company_id", companyId)
        .order("party_code", { ascending: true })
        .range(fromPage, toPage),
    ),
    supabase
      .from("company_locations")
      .select("kind, name")
      .eq("company_id", companyId),
  ]);

  const inView = (row: PartyStatRow, nextView: PartyViewFilter = view) =>
    matchesPartyView(row, nextView) &&
    matchesPartySearch(row, q) &&
    matchesPartyLocation(row, location);
  const filtered = activeRows.filter((row) => inView(row));
  const customers = filtered.filter((row) =>
    row.party_subtype === "customer" || row.party_subtype === "both",
  ).length;
  const suppliers = filtered.filter((row) =>
    row.party_subtype === "supplier" || row.party_subtype === "both",
  ).length;
  const withCreditLimit = filtered.filter(
    (row) => Number(row.credit_limit) > 0,
  ).length;
  const customerOnly = filtered.filter((row) => row.party_subtype === "customer").length;
  const supplierOnly = filtered.filter((row) => row.party_subtype === "supplier").length;
  const bothCount = filtered.filter((row) => row.party_subtype === "both").length;
  const otherCount = filtered.filter((row) => row.party_subtype === "other").length;
  const ledgerRows = activeRows.filter(
    (row) =>
      matchesPartyView(row, "ledger") &&
      matchesPartySearch(row, q) &&
      matchesPartyLocation(row, location),
  );
  const assetsCount = ledgerRows.filter((row) => row.party_type === "ASSETS").length;
  const capitalCount = ledgerRows.filter((row) => row.party_type === "CAPITAL").length;
  const expensesCount = ledgerRows.filter((row) => row.party_type === "EXPENSES").length;
  const incomeCount = ledgerRows.filter((row) => row.party_type === "INCOME").length;
  const cityData = filtered.filter((row) => {
    if (subtype === "credit") return Number(row.credit_limit) > 0;
    if (subtype === "customer") {
      return row.party_subtype === "customer" || row.party_subtype === "both";
    }
    if (subtype === "supplier") {
      return row.party_subtype === "supplier" || row.party_subtype === "both";
    }
    if (subtype === "both" || subtype === "other") return row.party_subtype === subtype;
    return true;
  });

  const subtypeMix = [
    { name: "Customers", value: customerOnly },
    { name: "Vendors", value: supplierOnly },
    { name: "Both", value: bothCount },
    { name: "Other", value: otherCount },
  ].filter((x) => x.value > 0);

  const ledgerMix = [
    { name: "Assets", value: assetsCount },
    { name: "Capital", value: capitalCount },
    { name: "Expenses", value: expensesCount },
    { name: "Income", value: incomeCount },
  ].filter((x) => x.value > 0);

  return {
    stats: {
      total: 0,
      customers,
      suppliers,
      withCreditLimit,
      subtypeMix,
      ledgerMix,
      cityBars: aggregateCities(cityData),
      mode: view,
    },
    cityOptions: distinctSorted([
      ...activeRows.filter((row) => matchesPartyView(row, view) && matchesSubtype(row, subtype)).map((r) => partyPlace(r)),
      ...((savedLocations.data || []) as Array<{ kind: string; name: string }>)
        .filter((r) => r.kind === "city")
        .map((r) => r.name),
    ]),
    sectorOptions: distinctSorted([
      ...activeRows.filter((row) => matchesPartyView(row, view) && matchesSubtype(row, subtype)).map((r) => r.route),
      ...((savedLocations.data || []) as Array<{ kind: string; name: string }>)
        .filter((r) => r.kind === "sector")
        .map((r) => r.name),
    ]),
    headOptions: [],
    cropOptions: distinctSorted(
      activeRows
        .filter((row) => matchesPartyView(row, view) && matchesSubtype(row, subtype))
        .flatMap((r) => r.crop_types || []),
    ),
  };
}

export async function fetchPartyList(
  supabase: SupabaseClient,
  companyId: string,
  searchParams: Record<string, string | string[] | undefined>,
  opts?: { statsRevision?: string },
): Promise<PartyListResult> {
  const paginationParams = parsePaginationParams(searchParams);
  const { from, to } = toRange(paginationParams);
  const q = spString(searchParams, "q") || "";
  const rawView = spString(searchParams, "view");
  const view: PartyViewFilter =
    rawView === "ledger" || rawView === "trading" ? rawView : "all";
  const subtype = (view === "ledger"
    ? "all"
    : spString(searchParams, "type") || "all") as PartySubtypeFilter;
  const location = parsePartyLocationFilters(searchParams);

  let listQuery = baseQuery(supabase, companyId);
  listQuery = applyViewFilter(listQuery, view);
  listQuery = applySubtypeFilter(listQuery, subtype);
  listQuery = applyPartyQueryFilters(listQuery, q, location);

  const summaryKey = JSON.stringify({
    companyId,
    rev: opts?.statsRevision || "",
    view,
    subtype,
    q,
    city: location.city || "",
    sector: location.sector || "",
    head: location.head || "",
    crop: location.crop || "",
    season: location.season || "",
  });

  const [{ data, count, error }, extras] = await Promise.all([
    listQuery
      .order("sort_order", { ascending: true })
      .order("party_code", { ascending: true })
      .range(from, to),
    rememberStats(summaryKey, () =>
      loadPartyListExtras(supabase, companyId, view, subtype, q, location),
    ),
  ]);

  if (error) throw new Error(error.message);

  const total = count ?? 0;
  return {
    parties: (data || []) as Party[],
    pagination: buildPaginationMeta(total, paginationParams),
    stats: { ...extras.stats, total },
    cityOptions: extras.cityOptions,
    sectorOptions: extras.sectorOptions,
    headOptions: extras.headOptions,
    cropOptions: extras.cropOptions || [],
  };
}
