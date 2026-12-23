"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, type SelectHandle } from "@/components/ui/select";
import { QtyUnitControl } from "@/components/trading/qty-unit-control";
import { focusField } from "@/lib/keyboard/enter-nav";
import { productPieceRateMeta } from "@/lib/product-rate";
import type { Product } from "@/lib/types/database";
import { formatNumber } from "@/lib/utils";
import { Trash2 } from "lucide-react";
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";

export type ProductQtyLine = {
  key: string;
  product_id: string;
  product_code: string;
  product_name: string;
  qty: string;
};

export type ProductQtyLinesEditorHandle = {
  /** Commit the sticky draft row (if any) and return all lines for submit. */
  flush: () => ProductQtyLine[];
};

export function emptyProductQtyLine(): ProductQtyLine {
  return {
    key: crypto.randomUUID(),
    product_id: "",
    product_code: "",
    product_name: "",
    qty: "1",
  };
}

/**
 * Sticky code→product→qty entry for load sheets / transfers / gate passes.
 * Enter advances fields; Enter on qty commits the line and returns to code.
 * Qty supports PCS / CTN toggle when product packing > 1.
 */
export const ProductQtyLinesEditor = forwardRef<
  ProductQtyLinesEditorHandle,
  {
    products: Product[];
    /**
     * Broader pool for code → product resolution when `products` is filtered
     * (e.g. gate-pass brand). Dropdown still uses `products`; exact code match
     * can pull from this list and notify the parent via onResolvedOutsideList.
     */
    codeLookupProducts?: Product[];
    onResolvedOutsideList?: (product: Product) => void;
    lines: ProductQtyLine[];
    onChange: (lines: ProductQtyLine[]) => void;
    autoFocus?: boolean;
  }
>(function ProductQtyLinesEditor(
  {
    products,
    codeLookupProducts,
    onResolvedOutsideList,
    lines,
    onChange,
    autoFocus = true,
  },
  ref,
) {
  const [draft, setDraft] = useState<ProductQtyLine>(emptyProductQtyLine);
  const [hint, setHint] = useState<string | null>(null);
  const [productOpen, setProductOpen] = useState(false);
  const [useLookupOptions, setUseLookupOptions] = useState(false);

  const linesRef = useRef(lines);
  const draftRef = useRef(draft);
  const codeRef = useRef<HTMLInputElement>(null);
  const qtyRef = useRef<HTMLInputElement>(null);
  const productSelectRef = useRef<SelectHandle>(null);

  useEffect(() => {
    linesRef.current = lines;
  }, [lines]);
  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  useEffect(() => {
    if (!autoFocus) return;
    const t = requestAnimationFrame(() => focusField(codeRef.current));
    return () => cancelAnimationFrame(t);
  }, [autoFocus]);

  const lookupPool = codeLookupProducts ?? products;

  const productById = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of lookupPool) map.set(p.id, p);
    for (const p of products) map.set(p.id, p);
    return map;
  }, [products, lookupPool]);

  const productOptions = useMemo(
    () => [
      { value: "", label: "Select product" },
      ...products.map((p) => ({
        value: p.id,
        label: `${p.code} — ${p.name_en}`,
        meta: productPieceRateMeta(p, "sale_rate"),
      })),
    ],
    [products],
  );

  /** Options for the open dropdown when resolving a typed code outside the filter. */
  const lookupOptions = useMemo(
    () => [
      { value: "", label: "Select product" },
      ...lookupPool.map((p) => ({
        value: p.id,
        label: `${p.code} — ${p.name_en}`,
        meta: productPieceRateMeta(p, "sale_rate"),
      })),
    ],
    [lookupPool],
  );

  function patchDraft(patch: Partial<ProductQtyLine>) {
    setDraft((prev) => {
      const next = { ...prev, ...patch };
      draftRef.current = next;
      return next;
    });
  }

  function applyProduct(p: Product | null) {
    if (!p) {
      patchDraft({
        product_id: "",
        product_code: "",
        product_name: "",
      });
      setHint(null);
      return;
    }
    const current = draftRef.current;
    patchDraft({
      product_id: p.id,
      product_code: p.code,
      product_name: p.name_en,
      qty: Number(current.qty) > 0 ? current.qty : "1",
    });
    setHint(null);
  }

  function resolveCode(raw: string): Product | null {
    const trimmed = raw.trim();
    if (!trimmed) {
      applyProduct(null);
      setUseLookupOptions(false);
      return null;
    }
    const inList = products.find(
      (p) => p.code.toLowerCase() === trimmed.toLowerCase(),
    );
    if (inList) {
      applyProduct(inList);
      setUseLookupOptions(false);
      return inList;
    }
    const outside = lookupPool.find(
      (p) => p.code.toLowerCase() === trimmed.toLowerCase(),
    );
    if (outside) {
      applyProduct(outside);
      setUseLookupOptions(false);
      onResolvedOutsideList?.(outside);
      setHint(
        outside.manufacturer
          ? `Found under brand ${outside.manufacturer} — brand filter updated`
          : null,
      );
      return outside;
    }
    patchDraft({ product_code: trimmed });
    setHint("No product for this code");
    setUseLookupOptions(true);
    return null;
  }

  function setCodeValue(value: string) {
    patchDraft({ product_code: value });
    if (!value.trim()) setHint(null);
  }

  function resetDraft() {
    const next = emptyProductQtyLine();
    draftRef.current = next;
    setDraft(next);
    setHint(null);
    setProductOpen(false);
    setUseLookupOptions(false);
  }

  function commitDraft(opts?: { silent?: boolean }) {
    const current = draftRef.current;
    if (!current.product_id || Number(current.qty) <= 0) {
      if (!opts?.silent) {
        setHint("Select a product and enter qty");
        focusField(codeRef.current);
      }
      return false;
    }
    const committed: ProductQtyLine = {
      ...current,
      key: crypto.randomUUID(),
    };
    const next = [...linesRef.current, committed];
    linesRef.current = next;
    onChange(next);
    resetDraft();
    if (!opts?.silent) {
      requestAnimationFrame(() => focusField(codeRef.current));
    }
    return true;
  }

  useImperativeHandle(ref, () => ({
    flush() {
      commitDraft({ silent: true });
      return linesRef.current.filter(
        (l) => l.product_id && Number(l.qty) > 0,
      );
    },
  }));

  function onCodeEnter(e: ReactKeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    e.stopPropagation();
    const found = resolveCode(draftRef.current.product_code);
    if (found) {
      focusField(qtyRef.current);
      return;
    }
    setProductOpen(true);
    productSelectRef.current?.open(draftRef.current.product_code);
  }

  function onProductPicked(productId: string) {
    const p =
      products.find((x) => x.id === productId) ||
      lookupPool.find((x) => x.id === productId) ||
      null;
    applyProduct(p);
    if (p) {
      if (!products.some((x) => x.id === p.id)) {
        onResolvedOutsideList?.(p);
      }
      setUseLookupOptions(false);
      requestAnimationFrame(() => focusField(qtyRef.current));
    }
  }

  function onQtyEnter(e: ReactKeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    e.stopPropagation();
    commitDraft();
  }

  function removeLine(key: string) {
    const next = lines.filter((l) => l.key !== key);
    linesRef.current = next;
    onChange(next);
    requestAnimationFrame(() => focusField(codeRef.current));
  }

  const draftProduct = productById.get(draft.product_id);

  return (
    <div className="space-y-2" data-enter-own>
      <div className="table-grid table-grid--dense">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--muted)]">
              <th className="w-28 min-w-[7rem] px-3 py-2">Code</th>
              <th className="px-3 py-2">Product</th>
              <th className="w-40 px-3 py-2">Qty</th>
              <th className="w-12 px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            <tr className="bg-[var(--brand-soft)]/25">
              <td className="px-3 py-2">
                <Input
                  ref={codeRef}
                  value={draft.product_code}
                  placeholder="Code"
                  autoComplete="off"
                  className="h-8 px-2 text-sm"
                  onChange={(e) => setCodeValue(e.target.value)}
                  onKeyDown={onCodeEnter}
                />
              </td>
              <td className="px-3 py-2">
                <Select
                  ref={productSelectRef}
                  size="sm"
                  value={draft.product_id}
                  options={useLookupOptions ? lookupOptions : productOptions}
                  open={productOpen}
                  onOpenChange={(open) => {
                    setProductOpen(open);
                    if (!open) setUseLookupOptions(false);
                  }}
                  onChange={(e) => onProductPicked(e.target.value)}
                />
                {hint ? (
                  <p className="mt-1 text-[10px] text-rose-700">{hint}</p>
                ) : null}
              </td>
              <td className="px-3 py-2">
                <QtyUnitControl
                  packing={draftProduct?.packing ?? 1}
                  unitType={draftProduct?.unit_type}
                  baseUnit={draftProduct?.base_unit}
                  qty={draft.qty}
                  qtyInputRef={qtyRef}
                  onQtyChange={(qty) => patchDraft({ qty })}
                  onQtyKeyDown={onQtyEnter}
                  compact
                />
              </td>
              <td className="px-3 py-2">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="px-2"
                  onClick={() => commitDraft()}
                >
                  Add
                </Button>
              </td>
            </tr>

            {lines.length === 0 ? (
              <tr>
                <td
                  colSpan={4}
                  className="px-3 py-5 text-center text-sm text-[var(--muted)]"
                >
                  Added products appear here.
                </td>
              </tr>
            ) : (
              lines.map((line) => {
                const p = productById.get(line.product_id);
                return (
                  <tr key={line.key} className="border-t border-[var(--border)]">
                    <td className="px-3 py-2 font-medium">{line.product_code}</td>
                    <td className="px-3 py-2">{line.product_name}</td>
                    <td className="px-3 py-2">
                      <QtyUnitControl
                        packing={p?.packing ?? 1}
                        unitType={p?.unit_type}
                        baseUnit={p?.base_unit}
                        qty={line.qty}
                        onQtyChange={(qty) => {
                          const next = lines.map((l) =>
                            l.key === line.key ? { ...l, qty } : l,
                          );
                          linesRef.current = next;
                          onChange(next);
                        }}
                        onQtyKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            e.stopPropagation();
                            focusField(codeRef.current);
                          }
                        }}
                        compact
                      />
                    </td>
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        className="rounded-lg p-2 text-[var(--muted)] hover:bg-rose-50 hover:text-rose-700"
                        onClick={() => removeLine(line.key)}
                        data-enter-skip
                        aria-label="Remove line"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <p className="text-sm">
        <span className="font-semibold">
          {formatNumber(lines.length, 0)} products
        </span>
        <span className="ml-3 text-[var(--muted)]">
          Total qty{" "}
          {formatNumber(
            lines.reduce((sum, line) => sum + Number(line.qty || 0), 0),
            0,
          )}
        </span>
        {lines.some((line) => {
          const p = productById.get(line.product_id);
          return p && Number(p.packing || 1) > 1;
        }) ? (
          <span className="ml-3 text-[var(--muted)]">
            Total cartons{" "}
            {formatNumber(
              lines.reduce((sum, line) => {
                const p = productById.get(line.product_id);
                const packing = Number(p?.packing || 1);
                return packing > 1 ? sum + Number(line.qty || 0) / packing : sum;
              }, 0),
              2,
            )}
          </span>
        ) : null}
      </p>
    </div>
  );
});
