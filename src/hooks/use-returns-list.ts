"use client";

import { useSyncStatus } from "@/components/offline/sync-provider";
import { getCachedRows } from "@/lib/offline/local-db";
import {
  buildPaginationMeta,
  parsePaginationParams,
} from "@/lib/pagination";
import {
  fetchDocumentList,
  documentListConfigs,
  type DocumentListRow,
  type DocumentListSummary,
} from "@/lib/queries/documents";
import { createClient } from "@/lib/supabase/client";
import {
  pickEditedDocuments,
  wasEdited,
  type EditedSaleRef,
} from "@/lib/trading/edited-sales";
import type { Party, Product, Warehouse } from "@/lib/types/database";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export type ReturnKind = "sale" | "purchase";

type ReturnListResult = {
  rows: DocumentListRow[];
  pagination: ReturnType<typeof buildPaginationMeta>;
  summary: DocumentListSummary;
};

const EMPTY_SUMMARY: DocumentListSummary = {
  totalAmount: 0,
  cashTotal: 0,
  creditTotal: 0,
  trend: [],
  mix: [],
};

const ENTITY_TYPE: Record<ReturnKind, string> = {
  sale: "sale_return",
  purchase: "purchase_return",
};

const HREF_PREFIX: Record<ReturnKind, string> = {
  sale: "/sales/returns",
  purchase: "/purchases/returns",
};

const CACHE_STORE: Record<ReturnKind, "sale_returns" | "purchase_returns"> = {
  sale: "sale_returns",
  purchase: "purchase_returns",
};

export type ReturnsListState = ReturnListResult & {
  parties: Party[];
  products: Product[];
  warehouses: Warehouse[];
  editedSales: EditedSaleRef[];
  loading: boolean;
};

export function useReturnsList({
  companyId,
  kind,
  initialData,
  initialParties = [],
  initialProducts = [],
  initialWarehouses = [],
  initialEdited = [],
  initialOffline = false,
}: {
  companyId: string;
  kind: ReturnKind;
  initialData?: ReturnListResult | null;
  initialParties?: Party[];
  initialProducts?: Product[];
  initialWarehouses?: Warehouse[];
  initialEdited?: EditedSaleRef[];
  initialOffline?: boolean;
}): ReturnsListState & { refetch: () => Promise<void> } {
  const sync = useSyncStatus();
  const isOnline = sync ? sync.online : !initialOffline;
  const searchParams = useSearchParams();

  const [data, setData] = useState<ReturnListResult>(
    initialData || {
      rows: [],
      pagination: { page: 1, pageSize: 24, total: 0, totalPages: 1, from: 0, to: 0 },
      summary: EMPTY_SUMMARY,
    },
  );
  const [parties, setParties] = useState<Party[]>(initialParties);
  const [products, setProducts] = useState<Product[]>(initialProducts);
  const [warehouses, setWarehouses] = useState<Warehouse[]>(initialWarehouses);
  const [editedSales, setEditedSales] = useState<EditedSaleRef[]>(initialEdited);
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
        const { hasLocalSqlite, localListMaster, localListByEntity } = await import(
          "@/lib/offline/sqlite-client"
        );

        let docRows: Record<string, unknown>[] = [];
        let partyRows: Record<string, unknown>[] = [];
        let productRows: Record<string, unknown>[] = [];
        let warehouseRows: Record<string, unknown>[] = [];

        if (hasLocalSqlite()) {
          const [docRes, partyRes, prodRes, whRes] = await Promise.all([
            localListByEntity(companyId, ENTITY_TYPE[kind]),
            localListMaster("parties", companyId),
            localListMaster("products", companyId),
            localListMaster("warehouses", companyId),
          ]);
          docRows = docRes.rows || [];
          partyRows = partyRes.rows || [];
          productRows = prodRes.rows || [];
          warehouseRows = whRes.rows || [];
        }

        if (!docRows.length) docRows = await getCachedRows(CACHE_STORE[kind], companyId);
        if (!partyRows.length) partyRows = await getCachedRows("parties", companyId);
        if (!productRows.length) productRows = await getCachedRows("products", companyId);
        if (!warehouseRows.length) warehouseRows = await getCachedRows("warehouses", companyId);

        const pts = partyRows as unknown as Party[];
        const prods = productRows as unknown as Product[];
        const whs = warehouseRows as unknown as Warehouse[];
        setParties(pts);
        setProducts(prods);
        setWarehouses(whs);

        const q = (searchParams.get("q") || "").toLowerCase().trim();
        const warehouseId = searchParams.get("warehouse") || "";
        const hrefPrefix = HREF_PREFIX[kind];

        const prodById = new Map(prods.map((p) => [p.id, p]));
        const whById = new Map(whs.map((w) => [w.id, w]));

        const allRows: Array<DocumentListRow & { _whIds?: string[] }> = docRows.map((r) => {
          const party = pts.find((p) => p.id === String(r.party_id));
          const wh = whById.get(String(r.warehouse_id));
          let warehouseLabel = wh?.name || String(r.warehouse_name || "—");
          let warehouseDetails: string | undefined;
          const itemWhIds: string[] = [];

          if (kind === "sale") {
            const rawItems = (
              Array.isArray(r.sale_return_items)
                ? r.sale_return_items
                : Array.isArray(r.items)
                  ? r.items
                  : []
            ) as Array<Record<string, unknown>>;
            const distinctWhIds = new Set<string>();
            for (const item of rawItems) {
              const p = prodById.get(String(item.product_id || ""));
              if (p?.default_warehouse_id) {
                distinctWhIds.add(p.default_warehouse_id);
              }
            }
            itemWhIds.push(...distinctWhIds);
            if (distinctWhIds.size > 1) {
              warehouseLabel = "All companies";
              const names = [...distinctWhIds]
                .map((id) => whById.get(id)?.name)
                .filter((n): n is string => Boolean(n))
                .sort((a, b) => a.localeCompare(b));
              if (names.length) warehouseDetails = names.join(", ");
            } else if (distinctWhIds.size === 1) {
              warehouseLabel =
                whById.get([...distinctWhIds][0])?.name || warehouseLabel;
            } else if (warehouseLabel === "—") {
              warehouseLabel = "All companies";
            }
          }

          return {
            id: String(r.id),
            docNo: String(r.return_no || r.doc_no || r.id),
            date: String(r.return_date || r.doc_date || ""),
            partyLabel: party
              ? `${party.party_code} — ${party.name_en}`
              : String(r.party_name || "—"),
            warehouseLabel,
            warehouseDetails,
            paymentType: undefined,
            total: Number(r.grand_total ?? r.amount ?? 0),
            href: `${hrefPrefix}/${r.id}`,
            table: CACHE_STORE[kind],
            linesTable: "",
            linesFk: "",
            edited: wasEdited(r.created_at, r.updated_at),
            _whIds: itemWhIds,
          };
        });

        const filtered = allRows.filter((row) => {
          if (warehouseId) {
            const matchesItem = row._whIds?.includes(warehouseId);
            const wh = whs.find((w) => w.name === row.warehouseLabel);
            if (!matchesItem && (!wh || wh.id !== warehouseId)) return false;
          }
          if (q) {
            const text = `${row.docNo} ${row.partyLabel} ${row.warehouseLabel}`.toLowerCase();
            if (!text.includes(q)) return false;
          }
          return true;
        });

        const paginationParams = parsePaginationParams(spRecord);
        const pagination = buildPaginationMeta(filtered.length, paginationParams);
        const from = pagination.from ? pagination.from - 1 : 0;
        const paged = filtered.slice(from, pagination.to);

        const totalAmount = filtered.reduce((s, r) => s + r.total, 0);

        setEditedSales(
          pickEditedDocuments(
            docRows.map((row) => {
              const party = pts.find((p) => p.id === String(row.party_id));
              return {
                ...row,
                parties: party
                  ? { party_code: party.party_code, name_en: party.name_en }
                  : null,
              };
            }),
            {
              hrefPrefix,
              noField: "return_no",
              dateField: "return_date",
            },
          ),
        );
        setData({
          rows: paged,
          pagination,
          summary: {
            totalAmount,
            cashTotal: 0,
            creditTotal: 0,
            trend: [],
            mix: [],
          },
        });
      } catch (err) {
        console.error(`Failed to load offline ${kind} returns:`, err);
      } finally {
        setLoading(false);
      }
      return;
    }

    // Online — masters stay in the session catalog. Only the list follows the filter.
    setLoading(true);
    try {
      const supabase = createClient();
      const config =
        kind === "sale"
          ? documentListConfigs.saleReturn
          : documentListConfigs.purchaseReturn;
      const editedQuery =
        kind === "sale"
          ? supabase
              .from("sale_returns")
              .select(
                "id, return_no, return_date, grand_total, created_at, updated_at, status, parties(party_code, name_en)",
              )
              .eq("company_id", companyId)
              .order("updated_at", { ascending: false })
              .limit(40)
          : supabase
              .from("purchase_returns")
              .select(
                "id, return_no, return_date, grand_total, created_at, updated_at, status, parties(party_code, name_en)",
              )
              .eq("company_id", companyId)
              .order("updated_at", { ascending: false })
              .limit(40);
      const [list, editedRes] = await Promise.all([
        fetchDocumentList(supabase, companyId, spRecord, config),
        editedQuery,
      ]);
      setEditedSales(
        pickEditedDocuments(editedRes.data || [], {
          hrefPrefix: HREF_PREFIX[kind],
          noField: "return_no",
          dateField: "return_date",
        }),
      );
      setData(list);
    } catch (err) {
      console.error(`Failed to fetch online ${kind} returns:`, err);
    } finally {
      setLoading(false);
    }
  }, [companyId, kind, isOnline, searchParams, spRecord]);

  useEffect(() => {
    if (isOnline && initialData) {
      setData(initialData);
      setEditedSales(initialEdited);
      setParties(initialParties);
      setProducts(initialProducts);
      setWarehouses(initialWarehouses);
      setLoading(false);
      return;
    }
    void load();
  }, [load, initialData, initialEdited, isOnline]);

  const refetch = useCallback(async () => {
    if (isOnline && serverBacked.current) {
      router.refresh();
      return;
    }
    await load();
  }, [isOnline, load, router]);

  return { ...data, parties, products, warehouses, editedSales, loading, refetch };
}
