"use client";

import { useSyncStatus } from "@/components/offline/sync-provider";
import { getCachedRows } from "@/lib/offline/local-db";
import {
  buildPaginationMeta,
  parsePaginationParams,
  parsePageSize,
  type PageSize,
  type PaginationMeta,
} from "@/lib/pagination";
import { fetchExpenseList, type ExpenseRow, type ExpenseListResult } from "@/lib/queries/expenses";
import { fetchVoucherList, type VoucherRow, type VoucherListResult } from "@/lib/queries/vouchers";
import { createClient } from "@/lib/supabase/client";
import type { Party, Warehouse } from "@/lib/types/database";
import type { SalesmanOption } from "@/lib/queries/salesmen";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

// ── shared pagination helper ─────────────────────────────────────────────────

function offlinePaginate<T>(items: T[], spRecord: Record<string, string | string[] | undefined>) {
  const params = parsePaginationParams(spRecord);
  const meta = buildPaginationMeta(items.length, params);
  const from = meta.from ? meta.from - 1 : 0;
  return { paged: items.slice(from, meta.to), pagination: meta };
}

// ── Expenses hook ────────────────────────────────────────────────────────────

export type ExpensesState = ExpenseListResult & {
  salesmen: SalesmanOption[];
  warehouses: Warehouse[];
  vendors: Party[];
  loading: boolean;
};

export function useExpensesList({
  companyId,
  initialData,
  initialSalesmen = [],
  initialWarehouses = [],
  initialVendors = [],
  initialOffline = false,
}: {
  companyId: string;
  initialData?: ExpenseListResult | null;
  initialSalesmen?: SalesmanOption[];
  initialWarehouses?: Warehouse[];
  initialVendors?: Party[];
  initialOffline?: boolean;
}): ExpensesState & { refetch: () => Promise<void> } {
  const sync = useSyncStatus();
  const isOnline = sync ? sync.online : !initialOffline;
  const searchParams = useSearchParams();

  const [data, setData] = useState<ExpenseListResult>(
    initialData || { expenses: [], pagination: { page: 1, pageSize: 24, total: 0, totalPages: 1, from: 0, to: 0 } },
  );
  const [salesmen, setSalesmen] = useState<SalesmanOption[]>(initialSalesmen);
  const [warehouses, setWarehouses] = useState<Warehouse[]>(initialWarehouses);
  const [vendors, setVendors] = useState<Party[]>(initialVendors);
  const [loading, setLoading] = useState(!initialData);
  const router = useRouter();
  const serverBacked = useRef(Boolean(initialData));

  const spRecord = useMemo(() => {
    const rec: Record<string, string | string[] | undefined> = {};
    searchParams.forEach((v, k) => { rec[k] = v; });
    return rec;
  }, [searchParams]);

  const load = useCallback(async () => {
    if (!companyId) return;

    if (!isOnline) {
      setLoading(true);
      try {
        const { hasLocalSqlite, localListMaster, localListByEntity } = await import("@/lib/offline/sqlite-client");

        let expenseRows: Record<string, unknown>[] = [];
        let smRows: Record<string, unknown>[] = [];
        let whRows: Record<string, unknown>[] = [];
        let partyRows: Record<string, unknown>[] = [];

        if (hasLocalSqlite()) {
          const [expRes, smRes, whRes, partyRes] = await Promise.all([
            localListByEntity(companyId, "expense"),
            localListMaster("salesmen", companyId),
            localListMaster("warehouses", companyId),
            localListMaster("parties", companyId),
          ]);
          expenseRows = expRes.rows || [];
          smRows = smRes.rows || [];
          whRows = whRes.rows || [];
          partyRows = partyRes.rows || [];
        }

        if (!expenseRows.length) expenseRows = await getCachedRows("expenses", companyId);
        if (!smRows.length) smRows = await getCachedRows("salesmen", companyId);
        if (!whRows.length) whRows = await getCachedRows("warehouses", companyId);
        if (!partyRows.length) partyRows = await getCachedRows("parties", companyId);

        const sms = smRows.map((s) => ({
          user_id: String(s.id),
          full_name: (s.full_name as string | null) || null,
          phone: (s.phone as string | null) || null,
        }));
        const whs = whRows as unknown as Warehouse[];
        const pts = partyRows as unknown as Party[];
        setSalesmen(sms);
        setWarehouses(whs);
        setVendors(pts.filter((p) => p.party_subtype === "supplier" || p.party_subtype === "both" || p.party_type === "PARTY"));

        const q = (searchParams.get("q") || "").toLowerCase().trim();
        const categoryFilter = searchParams.get("category") || "";
        const salesmanFilter = searchParams.get("salesman") || "";

        const allExpenses: ExpenseRow[] = expenseRows.map((r) => {
          const sm = sms.find((s) => s.user_id === String(r.salesman_id));
          const wh = whs.find((w) => w.id === String(r.warehouse_id));
          const vendor = pts.find((p) => p.id === String(r.vendor_id));
          return {
            id: String(r.id),
            expense_no: String(r.expense_no || r.doc_no || r.id),
            expense_date: String(r.expense_date || r.doc_date || ""),
            category: String(r.category || ""),
            amount: Number(r.amount || 0),
            remarks: r.remarks == null ? null : String(r.remarks),
            salesman_id: r.salesman_id ? String(r.salesman_id) : null,
            salesman_name: sm?.full_name || null,
            warehouse_name: wh?.name || null,
            vendor_name: vendor ? [vendor.party_code, vendor.name_en].filter(Boolean).join(" — ") : null,
          };
        });

        const filtered = allExpenses.filter((e) => {
          if (categoryFilter && e.category !== categoryFilter) return false;
          if (salesmanFilter && e.salesman_id !== salesmanFilter) return false;
          if (q) {
            const text = `${e.expense_no} ${e.category} ${e.remarks || ""} ${e.salesman_name || ""}`.toLowerCase();
            if (!text.includes(q)) return false;
          }
          return true;
        });

        const { paged, pagination } = offlinePaginate(filtered, spRecord);
        setData({ expenses: paged, pagination });
      } catch (err) {
        console.error("Failed to load offline expenses:", err);
      } finally {
        setLoading(false);
      }
      return;
    }

    setLoading(true);
    try {
      const supabase = createClient();
      const { fetchCompanySalesmen } = await import("@/lib/queries/salesmen");
      const [list, sms, whRes, vendorRes] = await Promise.all([
        fetchExpenseList(supabase, companyId, spRecord),
        fetchCompanySalesmen(supabase, companyId),
        supabase.from("warehouses").select("*").eq("company_id", companyId).eq("is_active", true).order("name"),
        (async () => {
          const { fetchAllPages } = await import("@/lib/supabase/fetch-all-pages");
          const rows = await fetchAllPages<Party>((from, to) =>
            supabase
              .from("parties")
              .select(
                "id, party_code, name_en, name_ur, party_subtype, party_type, is_active, route, city",
              )
              .eq("company_id", companyId)
              .eq("is_active", true)
              .or("party_subtype.in.(supplier,both),party_type.eq.PARTY")
              .order("name_en", { ascending: true })
              .order("id", { ascending: true })
              .range(from, to),
          );
          return { data: rows };
        })(),
      ]);
      setData(list);
      setSalesmen(sms);
      setWarehouses((whRes.data as Warehouse[]) || []);
      setVendors((vendorRes.data as Party[]) || []);
    } catch (err) {
      console.error("Failed to fetch online expenses:", err);
    } finally {
      setLoading(false);
    }
  }, [companyId, isOnline, searchParams, spRecord]);

  useEffect(() => {
    if (isOnline && initialData) {
      setData(initialData);
      setSalesmen(initialSalesmen);
      setWarehouses(initialWarehouses);
      setVendors(initialVendors);
      setLoading(false);
      return;
    }
    void load();
  }, [load, initialData, isOnline]);

  const refetch = useCallback(async () => {
    if (isOnline && serverBacked.current) {
      router.refresh();
      return;
    }
    await load();
  }, [isOnline, load, router]);

  return { ...data, salesmen, warehouses, vendors, loading, refetch };
}

// ── Cash vouchers hook (CR / CP / JV) ────────────────────────────────────────

type VoucherKind = "CR" | "CP" | "JV";

const VOUCHER_ENTITY_MAP: Record<VoucherKind, string[]> = {
  CR: ["cash_receipt", "recovery", "recovery_batch", "CR"],
  CP: ["cash_payment", "payment", "CP"],
  JV: ["journal_voucher", "journal", "JV"],
};

export type VoucherListState = VoucherListResult & {
  parties: Party[];
  loading: boolean;
};

export function useVoucherList({
  companyId,
  kind,
  initialData,
  initialParties = [],
  initialOffline = false,
}: {
  companyId: string;
  kind: VoucherKind;
  initialData?: VoucherListResult | null;
  initialParties?: Party[];
  initialOffline?: boolean;
}): VoucherListState & { refetch: () => Promise<void> } {
  const sync = useSyncStatus();
  const isOnline = sync ? sync.online : !initialOffline;
  const searchParams = useSearchParams();

  const [data, setData] = useState<VoucherListResult>(
    initialData || { vouchers: [], pagination: { page: 1, pageSize: 24, total: 0, totalPages: 1, from: 0, to: 0 } },
  );
  const [parties, setParties] = useState<Party[]>(initialParties);
  const [loading, setLoading] = useState(!initialData);
  const router = useRouter();
  const serverBacked = useRef(Boolean(initialData));

  const spRecord = useMemo(() => {
    const rec: Record<string, string | string[] | undefined> = {};
    searchParams.forEach((v, k) => { rec[k] = v; });
    return rec;
  }, [searchParams]);

  const entityTypes = VOUCHER_ENTITY_MAP[kind];

  const load = useCallback(async () => {
    if (!companyId) return;

    if (!isOnline) {
      setLoading(true);
      try {
        const { hasLocalSqlite, localListMaster, localListDocumentsByTypes } = await import(
          "@/lib/offline/sqlite-client"
        );

        let voucherRows: Record<string, unknown>[] = [];
        let partyRows: Record<string, unknown>[] = [];
        let salesmanRows: Record<string, unknown>[] = [];

        if (hasLocalSqlite()) {
          const [vRes, pRes, sRes] = await Promise.all([
            localListDocumentsByTypes(companyId, entityTypes),
            localListMaster("parties", companyId),
            localListMaster("salesmen", companyId),
          ]);
          voucherRows = vRes.rows || [];
          partyRows = pRes.rows || [];
          salesmanRows = sRes.rows || [];
        }

        if (!voucherRows.length) voucherRows = await getCachedRows("vouchers", companyId);
        if (!partyRows.length) partyRows = await getCachedRows("parties", companyId);
        if (!salesmanRows.length) salesmanRows = await getCachedRows("salesmen", companyId);

        const pts = partyRows as unknown as Party[];
        setParties(pts);

        // Filter by voucher type (server uses CR/CP/JV; offline may use cash_receipt etc.)
        const filtered = voucherRows.filter((r) => {
          const t = String(
            r.voucher_type || r.type || r.entity_type || "",
          ).trim();
          if (!t) return false;
          const upper = t.toUpperCase();
          return (
            entityTypes.some((et) => t === et || upper === et.toUpperCase()) ||
            upper === kind
          );
        });

        const q = (searchParams.get("q") || "").toLowerCase().trim();
        const sector = (searchParams.get("sector") || "").trim().toLowerCase();
        const accountId = (searchParams.get("account") || "").trim();
        const salesman = (searchParams.get("salesman") || "").trim();
        let fromDate = (searchParams.get("fromDate") || "").trim().slice(0, 10);
        let toDate = (searchParams.get("toDate") || "").trim().slice(0, 10);
        if (fromDate && toDate && fromDate > toDate) {
          const swap = fromDate;
          fromDate = toDate;
          toDate = swap;
        }
        const partyById = new Map(pts.map((p) => [p.id, p]));
        const salesmanNameById = new Map(
          salesmanRows.map((row) => [
            String(row.id || ""),
            String(row.full_name || row.name || ""),
          ]),
        );

        type OfflineVoucherRow = VoucherRow & {
          createdDate?: string;
          accountIds?: string[];
        };

        const allVouchers: OfflineVoucherRow[] = filtered.map((r) => {
          const rawLines = Array.isArray(r.voucher_lines)
            ? (r.voucher_lines as Array<{
                party_id?: string;
                debit_party_id?: string;
                credit_party_id?: string;
              }>)
            : Array.isArray(r.lines)
              ? (r.lines as Array<{
                  party_id?: string;
                  debit_party_id?: string;
                  credit_party_id?: string;
                }>)
              : [];
          const names: string[] = [];
          const debits: string[] = [];
          const credits: string[] = [];
          const accountIds = new Set<string>();
          const sectors = new Set<string>();
          for (const line of rawLines) {
            if (line.party_id) accountIds.add(String(line.party_id));
            if (line.debit_party_id) accountIds.add(String(line.debit_party_id));
            if (line.credit_party_id) accountIds.add(String(line.credit_party_id));
            const party = line.party_id ? partyById.get(String(line.party_id)) : undefined;
            if (party) {
              const label = [party.party_code, party.name_en].filter(Boolean).join(" — ");
              if (label && !names.includes(label)) names.push(label);
              const route = (party.route || "").trim();
              if (route) sectors.add(route);
            }
            const dp = line.debit_party_id
              ? partyById.get(String(line.debit_party_id))
              : undefined;
            if (dp) {
              const label = [dp.party_code, dp.name_en].filter(Boolean).join(" — ");
              if (label && !debits.includes(label)) debits.push(label);
            }
            const cp = line.credit_party_id
              ? partyById.get(String(line.credit_party_id))
              : undefined;
            if (cp) {
              const label = [cp.party_code, cp.name_en].filter(Boolean).join(" — ");
              if (label && !credits.includes(label)) credits.push(label);
            }
          }
          const sectorList = [...sectors];
          const partyDetail = names.join(", ") || undefined;
          const sectorDetail = sectorList.join(", ") || undefined;
          return {
            id: String(r.id),
            voucher_no: String(r.voucher_no || r.doc_no || r.id),
            voucher_date: String(r.voucher_date || r.doc_date || "").slice(0, 10),
            total_amount: Number(r.total_amount ?? r.amount ?? r.grand_total ?? 0),
            narration: r.narration == null ? null : String(r.narration),
            partyLabel: names.length <= 1 ? names[0] : `${names.length} shops`,
            partyDetail,
            sectorLabel:
              sectorList.length <= 1
                ? sectorList[0]
                : `${sectorList.length} sectors`,
            sectorDetail,
            debitLabel: debits.length <= 1 ? debits[0] : `${debits.length} accounts`,
            debitDetail: debits.join(", ") || undefined,
            creditLabel: credits.length <= 1 ? credits[0] : `${credits.length} accounts`,
            creditDetail: credits.join(", ") || undefined,
            lineCount: rawLines.length,
            accountIds: [...accountIds],
            salesmanId: r.salesman_id ? String(r.salesman_id) : null,
            salesmanName: r.salesman_id
              ? salesmanNameById.get(String(r.salesman_id)) || null
              : null,
            createdDate: String(r.created_at || "").slice(0, 10),
          };
        });

        const filteredVouchers = allVouchers.filter((v) => {
          if (fromDate || toDate) {
            const docDate = v.voucher_date || "";
            const createdDate = v.createdDate || "";
            const inDoc =
              (!fromDate || (docDate && docDate >= fromDate)) &&
              (!toDate || (docDate && docDate <= toDate));
            const inCreated =
              (!fromDate || (createdDate && createdDate >= fromDate)) &&
              (!toDate || (createdDate && createdDate <= toDate));
            if (!inDoc && !inCreated) return false;
          }
          if (sector) {
            const routes = (v.sectorDetail || v.sectorLabel || "")
              .split(",")
              .map((part) => part.trim().toLowerCase());
            if (!routes.includes(sector)) return false;
          }
          if (kind === "CR" && salesman) {
            if (salesman === "unassigned") {
              if (v.salesmanId) return false;
            } else if (v.salesmanId !== salesman) {
              return false;
            }
          }
          if (accountId && !(v.accountIds || []).includes(accountId)) {
            return false;
          }
          if (!q) return true;
          return `${v.voucher_no} ${v.narration || ""} ${v.partyLabel || ""} ${v.partyDetail || ""} ${v.debitLabel || ""} ${v.debitDetail || ""} ${v.creditLabel || ""} ${v.creditDetail || ""} ${v.sectorLabel || ""} ${v.sectorDetail || ""}`
            .toLowerCase()
            .includes(q);
        });

        filteredVouchers.sort((a, b) => {
          const ca = a.createdDate || "";
          const cb = b.createdDate || "";
          if (ca !== cb) return cb.localeCompare(ca);
          const da = String(a.voucher_date || "");
          const db = String(b.voucher_date || "");
          if (da !== db) return db.localeCompare(da);
          return String(b.voucher_no).localeCompare(String(a.voucher_no));
        });

        const { paged, pagination } = offlinePaginate(filteredVouchers, spRecord);
        setData({ vouchers: paged, pagination });
      } catch (err) {
        console.error(`Failed to load offline vouchers (${kind}):`, err);
      } finally {
        setLoading(false);
      }
      return;
    }

    setLoading(true);
    try {
      const supabase = createClient();
      const [list, partyRes] = await Promise.all([
        fetchVoucherList(supabase, companyId, spRecord, kind),
        kind === "CR"
          ? (async () => {
              const { fetchAllPages } = await import("@/lib/supabase/fetch-all-pages");
              const rows = await fetchAllPages<Party>((from, to) =>
                supabase
                  .from("parties")
                  .select(
                    "id, party_code, name_en, name_ur, party_subtype, party_type, is_active, route, city, sort_order",
                  )
                  .eq("company_id", companyId)
                  .eq("is_active", true)
                  .order("name_en", { ascending: true })
                  .order("id", { ascending: true })
                  .range(from, to),
              );
              return { data: rows };
            })()
          : Promise.resolve({ data: null as Party[] | null }),
      ]);
      setData(list);
      if (kind === "CR") {
        setParties((partyRes.data as Party[]) || []);
      }
    } catch (err) {
      console.error(`Failed to fetch online vouchers (${kind}):`, err);
    } finally {
      setLoading(false);
    }
  }, [companyId, isOnline, kind, searchParams, spRecord, entityTypes]);

  useEffect(() => {
    if (isOnline && initialData) {
      setData(initialData);
      if (initialParties.length) setParties(initialParties);
      setLoading(false);
      return;
    }
    void load();
  }, [load, initialData, isOnline]);

  const refetch = useCallback(async () => {
    if (isOnline && serverBacked.current) {
      router.refresh();
      return;
    }
    await load();
  }, [isOnline, load, router]);

  return { ...data, parties, loading, refetch };
}
