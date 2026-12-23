import { comparePartyArrangement } from "@/lib/parties/arrangement-order";
import { one } from "@/lib/reports/helpers";
import { fetchSectorLastReceived } from "@/lib/reports/sector-last-received";
import { fetchRecoverySheet } from "@/lib/queries/recovery-sheet";
import { fetchAllPages } from "@/lib/supabase/fetch-all-pages";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Customer Receivables — printable field-collection list matching the paper
 * sheet (Acc ID · Customer name · Prev. balance · Last sale ID · Last sale ·
 * Last sale value · Final bal. · Received · Remarks), grouped by Sector.
 *
 * Scope:
 *  - "all"       — every customer shop (incl. Nil balances)
 *  - "warehouse" — shops served from a warehouse within [from, to]
 *  - "brand"     — shops that bought a brand (products.manufacturer) within [from, to]
 *
 * The Balance column is each shop's full running account balance as of `to`
 * (opening balance carried forward + all movement up to `to`). Balances are a
 * single consolidated ledger figure, so the brand/warehouse choice only narrows
 * WHICH shops appear — never the amount.
 */

export type RecoveryScope = "all" | "brand" | "warehouse";
export type RecoveryInclude = "all" | "dues" | "nonzero";

export type RecoverySheetRow = {
  party_id: string;
  party_code: string;
  name_en: string;
  city: string | null;
  route: string | null;
  /** From Arrange shops — keeps receivable rows in the same visit order. */
  sort_order: number;
  balance: number;
  /** Balance before the last unpaid sale (sale after last recovery). */
  prev_balance: number;
  last_sale_id: string | null;
  last_sale_date: string | null;
  last_sale_value: number | null;
  /** Same as balance — shown as FINAL BAL. on the paper sheet. */
  final_balance: number;
  /** parties.head (town / head office label). */
  head: string | null;
  /**
   * Latest receipt that still belongs on the sheet. A one-shop day clears
   * the others only when a later receipt exists after it. A dash means the
   * shop missed that round.
   */
  last_received_amount: number | null;
  /** Id of that recovery — used for view/edit/delete on the sheet. */
  last_received_id: string | null;
  last_received_date: string | null;
  /** Customer crops & seasonal agro credit metadata. */
  crop_types?: string[] | null;
  harvest_season?: string | null;
  land_acres?: number | null;
};

export type RecoverySheetSection = {
  /** Sector (parties.route) label; falls back to "No sector". */
  sector: string;
  rows: RecoverySheetRow[];
  count: number;
  dueTotal: number;
  crTotal: number;
  netTotal: number;
};

export type RecoverySheetResult = {
  sections: RecoverySheetSection[];
  flat: RecoverySheetRow[];
  grand: { count: number; dueTotal: number; crTotal: number; netTotal: number };
  /** Resolved, human-readable label for the active scope (e.g. "Brand — Sweet Face"). */
  scopeLabel: string;
  brandOptions: string[];
  warehouseOptions: { id: string; name: string }[];
  cropOptions?: string[];
  cropDueSummary?: Array<{ crop: string; dueTotal: number; shopCount: number }>;
};

export type RecoverySheetInput = {
  companyId: string;
  from: string;
  to: string;
  /** parties.route filter. Empty = all sectors. */
  sectors?: string[];
  /** Narrow to specific party ids. */
  partyIds?: string[];
  /** Narrow to customers growing any of the selected crops. */
  crops?: string[];
  /** Narrow to customers matching harvest season (Rabi / Kharif / Both). */
  season?: string;
  scope: RecoveryScope;
  /** manufacturer string when scope === "brand". */
  brand?: string;
  /** warehouse id when scope === "warehouse". */
  warehouseId?: string;
  include?: RecoveryInclude;
};

const NO_SECTOR = "No sector";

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

/** Parse a combined scope token from the URL: "all" | "wh:<id>" | "brand:<name>". */
export function parseScopeToken(token: string | undefined): {
  scope: RecoveryScope;
  brand?: string;
  warehouseId?: string;
} {
  if (!token || token === "all") return { scope: "all" };
  const sep = token.indexOf(":");
  if (sep === -1) return { scope: "all" };
  const kind = token.slice(0, sep);
  const value = token.slice(sep + 1);
  if (kind === "wh" && value) return { scope: "warehouse", warehouseId: value };
  if (kind === "brand" && value) return { scope: "brand", brand: value };
  return { scope: "all" };
}

export async function buildRecoverySheet(
  supabase: SupabaseClient,
  input: RecoverySheetInput,
): Promise<RecoverySheetResult> {
  const {
    companyId,
    from,
    to,
    sectors = [],
    crops = [],
    season = "",
    scope,
    brand,
    warehouseId,
    partyIds = [],
    include = "all",
  } = input;

  // Dropdown sources + balances + authoritative shop list + last sales, all in parallel.
  const [manufacturers, warehouses, balanceSheet, partyRows, lastSales, lastRecoveries, lastPayments, saleReturns] =
    await Promise.all([
    supabase
      .from("products")
      .select("manufacturer")
      .eq("company_id", companyId)
      .eq("is_active", true)
      .not("manufacturer", "is", null)
      .limit(20000),
    supabase
      .from("warehouses")
      .select("id, name")
      .eq("company_id", companyId)
      .eq("is_active", true)
      .order("name"),
    fetchRecoverySheet(supabase, {
      companyId,
      asOf: to,
      route: sectors.length === 1 ? sectors[0] : null,
    }).then((data) => ({ data, error: null as { message: string } | null })),
    fetchAllPages<{
      id: string;
      party_code: string | null;
      name_en: string | null;
      city: string | null;
      route: string | null;
      head: string | null;
      sort_order: number | null;
      crop_types?: string[] | null;
      harvest_season?: string | null;
      land_acres?: number | null;
    }>((from, to) => {
      let query = supabase
        .from("parties")
        .select("*")
        .eq("company_id", companyId)
        .eq("is_active", true)
        .in("party_subtype", ["customer", "both"]);
      if (sectors.length) query = query.in("route", sectors);
      if (partyIds.length) query = query.in("id", partyIds);
      // Page past the API max-rows cap (~1000) so every sector shop appears.
      return query
        .order("sort_order", { ascending: true })
        .order("party_code", { ascending: true })
        .range(from, to);
    }).then((data) => ({ data, error: null })),
    fetchLastSalesByParty(supabase, companyId, to),
    fetchSectorLastReceived(supabase, companyId, to).then((rows) => {
      const map = new Map<string, LastRecovery>();
      for (const row of rows) {
        if (map.has(row.partyId)) continue;
        map.set(row.partyId, {
          id: row.recoveryId,
          amount: row.amount,
          recovery_date: row.receivedDate,
          created_at: row.receivedAt,
        });
      }
      return map;
    }),
    fetchLastRecoveriesByParty(supabase, companyId, to),
    fetchSaleReturns(supabase, companyId, to),
  ]);

  if (balanceSheet.error) throw new Error(balanceSheet.error.message);

  const brandOptions = distinctSorted(
    (manufacturers.data || []).map((r) => r.manufacturer),
  );
  const warehouseOptions = (warehouses.data || []).map((w) => ({
    id: w.id as string,
    name: w.name as string,
  }));

  const balanceByParty = new Map<string, number>();
  for (const r of (balanceSheet.data || []) as Array<{
    party_id: string;
    balance: number | string;
  }>) {
    balanceByParty.set(r.party_id, Number(r.balance || 0));
  }

  // Narrow the shop set to those active in the chosen brand / warehouse.
  const activeSet = await resolveActiveParties(supabase, {
    companyId,
    from,
    to,
    scope,
    brand,
    warehouseId,
  });

  let flat: RecoverySheetRow[] = (partyRows.data || []).map((p) => {
    const partyId = p.id as string;
    const balance = balanceByParty.get(partyId) ?? 0;
    const last = lastSales.get(partyId);
    const lastPayment = lastPayments.get(partyId) ?? null;
    const lastReceived = lastRecoveries.get(partyId) ?? null;
    const saleIsOpen = isLastSaleAfterRecovery(last, lastPayment);
    const lastSaleValue = saleIsOpen && last
      ? netLastSaleValue(last, saleReturns.get(partyId) || [])
      : null;

    return {
      party_id: partyId,
      party_code: (p.party_code as string) || "",
      name_en: (p.name_en as string) || "",
      city: (p.city as string | null) ?? null,
      route: (p.route as string | null) ?? null,
      sort_order: Number((p as { sort_order?: number | null }).sort_order ?? 0),
      head: ((p.head as string | null) || "").trim() || null,
      balance,
      prev_balance: saleIsOpen && lastSaleValue != null
        ? balance - lastSaleValue
        : balance,
      last_sale_id: saleIsOpen ? last?.invoice_no ?? null : null,
      last_sale_date: saleIsOpen ? last?.invoice_date ?? null : null,
      last_sale_value: lastSaleValue,
      final_balance: balance,
      last_received_amount: lastReceived?.amount ?? null,
      last_received_id: lastReceived?.id ?? null,
      last_received_date: lastReceived?.recovery_date ?? null,
      crop_types: p.crop_types ?? null,
      harvest_season: p.harvest_season ?? null,
      land_acres: p.land_acres != null ? Number(p.land_acres) : null,
    };
  });

  if (activeSet) flat = flat.filter((r) => activeSet.has(r.party_id));

  // Build crop options & crop-wise due summary BEFORE applying the crop filter
  // so clickable crop summary chips always show all crops in the active scope/sector.
  const cropOptions = distinctSorted(
    flat.flatMap((r) => r.crop_types || []),
  );
  const cropMap = new Map<string, { crop: string; dueTotal: number; shopCount: number }>();
  for (const r of flat) {
    const due = r.balance > 0.005 ? r.balance : 0;
    for (const rawCrop of r.crop_types || []) {
      const c = (rawCrop || "").trim();
      if (!c) continue;
      const key = c.toLowerCase();
      const prev = cropMap.get(key) || { crop: c, dueTotal: 0, shopCount: 0 };
      prev.dueTotal += due;
      prev.shopCount += 1;
      cropMap.set(key, prev);
    }
  }
  const cropDueSummary = [...cropMap.values()].sort(
    (a, b) => b.dueTotal - a.dueTotal || b.shopCount - a.shopCount,
  );

  if (crops.length) {
    const wanted = new Set(crops.map((c) => c.trim().toLowerCase()).filter(Boolean));
    if (wanted.size) {
      flat = flat.filter((r) =>
        (r.crop_types || []).some((c) => wanted.has(String(c || "").trim().toLowerCase())),
      );
    }
  }
  if (season.trim()) {
    const targetSeason = season.trim().toLowerCase();
    flat = flat.filter((r) => {
      const s = (r.harvest_season || "").trim().toLowerCase();
      return s === targetSeason || s === "both";
    });
  }

  if (include === "dues") flat = flat.filter((r) => r.balance > 0.005);
  else if (include === "nonzero")
    flat = flat.filter((r) => Math.abs(r.balance) > 0.005);

  // Keep Arrange shops order after filters (stable within each sector group).
  flat.sort(comparePartyArrangement);

  const sections = groupBySector(flat);
  const grand = sections.reduce(
    (acc, s) => ({
      count: acc.count + s.count,
      dueTotal: acc.dueTotal + s.dueTotal,
      crTotal: acc.crTotal + s.crTotal,
      netTotal: acc.netTotal + s.netTotal,
    }),
    { count: 0, dueTotal: 0, crTotal: 0, netTotal: 0 },
  );

  const selectedParties =
    partyIds.length > 0
      ? (partyRows.data || []).filter((p) =>
          partyIds.includes(p.id as string),
        )
      : [];
  const scopeParts: string[] = [];
  if (scope === "warehouse") {
    scopeParts.push(
      `Company — ${warehouseOptions.find((w) => w.id === warehouseId)?.name || warehouseId || "?"}`,
    );
  } else if (scope === "brand") {
    scopeParts.push(`Brand — ${brand || "?"}`);
  }
  if (sectors.length) {
    scopeParts.push(
      sectors.length === 1
        ? `Sector — ${sectors[0]}`
        : `Sectors — ${sectors.length} selected`,
    );
  }
  if (selectedParties.length === 1) {
    const p = selectedParties[0];
    scopeParts.push(
      `Customer — ${((p.party_code as string) || "").trim()} ${(
        (p.name_en as string) || ""
      ).trim()}`.trim(),
    );
  } else if (selectedParties.length > 1) {
    scopeParts.push(`Customers — ${selectedParties.length} selected`);
  }
  if (crops.length) {
    scopeParts.push(
      crops.length === 1
        ? `Crop — ${crops[0]}`
        : `Crops — ${crops.join(", ")}`,
    );
  }
  if (season.trim()) {
    scopeParts.push(`Season — ${season.trim()}`);
  }
  if (include === "nonzero") scopeParts.push("With ledger balance");
  else if (include === "dues") scopeParts.push("Due only");
  const scopeLabel = scopeParts.length ? scopeParts.join(" · ") : "All customers";

  return {
    sections,
    flat,
    grand,
    scopeLabel,
    brandOptions,
    warehouseOptions,
    cropOptions,
    cropDueSummary,
  };
}

/**
 * Returns the set of party ids with posted sales activity for the chosen
 * brand/warehouse within [from, to], or null when scope === "all".
 */
async function resolveActiveParties(
  supabase: SupabaseClient,
  args: {
    companyId: string;
    from: string;
    to: string;
    scope: RecoveryScope;
    brand?: string;
    warehouseId?: string;
  },
): Promise<Set<string> | null> {
  const { companyId, from, to, scope, brand, warehouseId } = args;

  if (scope === "warehouse") {
    if (!warehouseId) return new Set();
    const { data, error } = await supabase
      .from("sale_invoices")
      .select("party_id")
      .eq("company_id", companyId)
      .eq("status", "posted")
      .eq("warehouse_id", warehouseId)
      .gte("invoice_date", from)
      .lte("invoice_date", to)
      .limit(50000);
    if (error) throw new Error(error.message);
    return new Set(
      (data || [])
        .map((r) => r.party_id as string | null)
        .filter((id): id is string => Boolean(id)),
    );
  }

  if (scope === "brand") {
    if (!brand) return new Set();
    // Products carrying this brand (manufacturer).
    const { data: prods, error: prodErr } = await supabase
      .from("products")
      .select("id")
      .eq("company_id", companyId)
      .eq("manufacturer", brand)
      .limit(20000);
    if (prodErr) throw new Error(prodErr.message);
    const productIds = (prods || []).map((p) => p.id as string);
    if (!productIds.length) return new Set();

    // Sale lines for those products, inner-joined to posted invoices in range.
    const { data: items, error: itemErr } = await supabase
      .from("sale_invoice_items")
      .select(
        "sale_invoices!inner(party_id, invoice_date, status, company_id)",
      )
      .in("product_id", productIds)
      .eq("sale_invoices.company_id", companyId)
      .eq("sale_invoices.status", "posted")
      .gte("sale_invoices.invoice_date", from)
      .lte("sale_invoices.invoice_date", to)
      .limit(100000);
    if (itemErr) throw new Error(itemErr.message);
    const set = new Set<string>();
    for (const it of items || []) {
      const inv = one(
        (
          it as unknown as {
            sale_invoices:
              | { party_id: string | null }
              | { party_id: string | null }[]
              | null;
          }
        ).sale_invoices,
      );
      if (inv?.party_id) set.add(inv.party_id);
    }
    return set;
  }

  return null;
}

async function fetchLastSalesByParty(
  supabase: SupabaseClient,
  companyId: string,
  to: string,
) {
  // Must page — PostgREST silently caps a bare .limit(50000) at ~1000 rows.
  const data = await fetchAllPages<{
    id: string;
    party_id: string | null;
    invoice_no: string;
    invoice_date: string;
    grand_total: number;
    created_at: string;
  }>((from, toIdx) =>
    supabase
      .from("sale_invoices")
      .select("id, party_id, invoice_no, invoice_date, grand_total, created_at")
      .eq("company_id", companyId)
      .eq("status", "posted")
      .lte("invoice_date", to)
      .not("party_id", "is", null)
      .order("invoice_date", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, toIdx),
  );

  const map = new Map<
    string,
    {
      id: string;
      invoice_no: string;
      invoice_date: string;
      grand_total: number;
      created_at: string;
    }
  >();

  for (const row of data) {
    const partyId = row.party_id as string;
    if (!partyId || map.has(partyId)) continue;
    map.set(partyId, {
      id: String(row.id || ""),
      invoice_no: String(row.invoice_no || ""),
      invoice_date: String(row.invoice_date || ""),
      grand_total: Number(row.grand_total || 0),
      created_at: String(row.created_at || ""),
    });
  }

  return map;
}

type OpenReturn = {
  sale_invoice_id: string | null;
  return_date: string;
  created_at: string;
  grand_total: number;
};

async function fetchSaleReturns(
  supabase: SupabaseClient,
  companyId: string,
  to: string,
) {
  const { data, error } = await supabase
    .from("sale_returns")
    .select("party_id, sale_invoice_id, return_date, created_at, grand_total")
    .eq("company_id", companyId)
    .eq("status", "posted")
    .lte("return_date", to)
    .not("party_id", "is", null)
    .limit(20000);

  if (error) throw new Error(error.message);

  const map = new Map<string, OpenReturn[]>();
  for (const row of data || []) {
    const partyId = row.party_id as string;
    if (!partyId) continue;
    const list = map.get(partyId) || [];
    list.push({
      sale_invoice_id: (row.sale_invoice_id as string | null) ?? null,
      return_date: String(row.return_date || ""),
      created_at: String(row.created_at || ""),
      grand_total: Number(row.grand_total || 0),
    });
    map.set(partyId, list);
  }
  return map;
}

function netLastSaleValue(
  sale: {
    id: string;
    invoice_date: string;
    created_at: string;
    grand_total: number;
  },
  returns: OpenReturn[],
) {
  let credit = 0;
  for (const row of returns) {
    const linked = row.sale_invoice_id === sale.id;
    const afterSale =
      !row.sale_invoice_id &&
      happenedAfter(row.return_date, row.created_at, sale.invoice_date, sale.created_at);
    if (linked || afterSale) credit += row.grand_total;
  }
  return Math.max(0, sale.grand_total - credit);
}

type LastRecovery = {
  id: string;
  amount: number;
  recovery_date: string;
  created_at: string;
};

function happenedAfter(
  aDate: string,
  aAt: string,
  bDate: string,
  bAt: string,
) {
  if (aDate > bDate) return true;
  if (aDate < bDate) return false;
  const aTime = new Date(aAt).getTime();
  const bTime = new Date(bAt).getTime();
  if (Number.isNaN(aTime) || Number.isNaN(bTime)) return aAt >= bAt;
  return aTime > bTime;
}

/** Last sale only counts if it is newer than the last recovery (or there is no recovery). */
function isLastSaleAfterRecovery(
  sale:
    | {
        invoice_date: string;
        created_at: string;
      }
    | undefined,
  recovery: LastRecovery | null,
) {
  if (!sale) return false;
  if (!recovery) return true;
  return happenedAfter(
    sale.invoice_date,
    sale.created_at,
    recovery.recovery_date,
    recovery.created_at,
  );
}

async function fetchLastRecoveriesByParty(
  supabase: SupabaseClient,
  companyId: string,
  to: string,
) {
  const map = new Map<string, LastRecovery>();

  // Single DB pass (DISTINCT ON) — avoids PostgREST page gaps and treats
  // max(bill date, PKT save date) as the collection date so wrong bill dates
  // still show under today's as-of filter.
  let data: unknown = null;
  let error: { message: string } | null = null;
  {
    const primary = await supabase.rpc("get_last_received_by_party", {
      p_company_id: companyId,
      p_as_of: to,
      p_from: null,
    });
    if (primary.error) {
      // Older 2-arg signature before from/to overload.
      const fallbackRpc = await supabase.rpc("get_last_received_by_party", {
        p_company_id: companyId,
        p_as_of: to,
      });
      data = fallbackRpc.data;
      error = fallbackRpc.error;
    } else {
      data = primary.data;
    }
  }

  if (error) {
    // Fallback if RPC not yet applied on a local DB.
    type RecoveryRow = {
      id: string;
      party_id: string | null;
      amount: number;
      recovery_date: string;
      created_at: string;
    };
    const rows = await fetchAllPages<RecoveryRow>((from, toIdx) =>
      supabase
        .from("recoveries")
        .select("id, party_id, amount, recovery_date, created_at")
        .eq("company_id", companyId)
        .lte("recovery_date", to)
        .gt("amount", 0)
        .not("party_id", "is", null)
        .order("recovery_date", { ascending: false })
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, toIdx),
    );
    for (const row of rows) {
      const partyId = row.party_id;
      if (!partyId || map.has(partyId)) continue;
      map.set(partyId, {
        id: String(row.id || ""),
        amount: Number(row.amount || 0),
        recovery_date: String(row.recovery_date || ""),
        created_at: String(row.created_at || ""),
      });
    }
    return map;
  }

  for (const row of (data || []) as Array<{
    party_id: string;
    amount: number | string;
    received_date: string;
    received_at: string;
    recovery_id: string | null;
  }>) {
    const partyId = String(row.party_id || "");
    if (!partyId || map.has(partyId)) continue;
    map.set(partyId, {
      id: row.recovery_id ? String(row.recovery_id) : "",
      amount: Number(row.amount || 0),
      recovery_date: String(row.received_date || "").slice(0, 10),
      created_at: String(row.received_at || ""),
    });
  }

  return map;
}

function groupBySector(rows: RecoverySheetRow[]): RecoverySheetSection[] {
  const map = new Map<string, RecoverySheetRow[]>();
  for (const row of rows) {
    const key = (row.route || "").trim() || NO_SECTOR;
    const list = map.get(key);
    if (list) list.push(row);
    else map.set(key, [row]);
  }

  const sections: RecoverySheetSection[] = [...map.entries()].map(
    ([sector, sectorRows]) => {
      let dueTotal = 0;
      let crTotal = 0;
      let netTotal = 0;
      for (const r of sectorRows) {
        netTotal += r.balance;
        if (r.balance > 0.005) dueTotal += r.balance;
        else if (r.balance < -0.005) crTotal += Math.abs(r.balance);
      }
      return {
        sector,
        rows: sectorRows,
        count: sectorRows.length,
        dueTotal,
        crTotal,
        netTotal,
      };
    },
  );

  // Real sectors A→Z, "No sector" always last.
  sections.sort((a, b) => {
    if (a.sector === NO_SECTOR) return 1;
    if (b.sector === NO_SECTOR) return -1;
    return a.sector.localeCompare(b.sector);
  });
  return sections;
}
