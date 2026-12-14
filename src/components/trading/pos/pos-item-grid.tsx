"use client";

import { getProductExpiryStatus } from "@/lib/products/expiry-status";
import type { Product } from "@/lib/types/database";
import { cn, formatNumber, formatPkr } from "@/lib/utils";
import { Barcode, Search } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { pickProductRate, type PriceMode } from "./types";

export function ItemCard({
  product,
  rate,
  stock,
  inBill,
  onAdd,
  matchedIngredient,
}: {
  product: Product;
  rate: number;
  stock: number;
  inBill: boolean;
  onAdd: () => void;
  matchedIngredient?: string | null;
}) {
  const reorderLevel = Number(product.reorder_level || 5);
  const stockBadgeClass =
    stock <= 0
      ? "bg-rose-50 text-rose-700 border-rose-200"
      : stock <= reorderLevel
        ? "bg-amber-50 text-amber-800 border-amber-200"
        : "bg-emerald-50 text-emerald-700 border-emerald-200";

  return (
    <button
      type="button"
      aria-label={`Add ${product.name_en} (${formatPkr(rate)}) to bill`}
      onClick={onAdd}
      className={cn(
        "group flex w-full items-center justify-between gap-2.5 px-3 py-2 text-left transition-colors duration-100",
        "hover:bg-slate-50 active:bg-slate-100",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--brand)]",
        inBill && "bg-slate-50/90",
      )}
    >
      <div className="flex min-w-0 flex-1 items-baseline gap-1.5">
        {product.code ? (
          <span className="shrink-0 text-[11px] text-slate-400">
            {product.code}
          </span>
        ) : null}
        <p className="truncate text-[13px] font-medium text-slate-900">
          {product.name_en}
        </p>
        {matchedIngredient ? (
          <span className="shrink-0 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
            {matchedIngredient}
          </span>
        ) : product.ingredients && product.ingredients.length > 0 ? (
          <span className="hidden truncate rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 sm:inline">
            {product.ingredients.join(", ")}
          </span>
        ) : null}
        {(() => {
          const exp = getProductExpiryStatus(
            product.expiry_date,
            product.expiry_alert_days,
          );
          if (!exp) return null;
          return (
            <span
              className={
                exp.kind === "expired"
                  ? "shrink-0 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700"
                  : "shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800"
              }
            >
              {exp.label}
            </span>
          );
        })()}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <span
          className={cn(
            "min-w-[34px] rounded-full border px-2 py-0.5 text-center text-[11px] font-semibold tabular-nums",
            stockBadgeClass,
          )}
        >
          {formatNumber(stock, 0)}
        </span>
        <span className="w-20 text-right text-[13px] font-bold tabular-nums text-slate-900">
          {formatPkr(rate)}
        </span>
      </div>
    </button>
  );
}

export function ItemGrid({
  searchInputRef,
  searchQuery,
  onSearchChange,
  onExactMatchOrSubmit,
  scanStatus,
  categories,
  selectedCategory,
  onSelectCategory,
  products,
  priceMode,
  getOnHand,
  cartQtyMap,
  onSelectProduct,
}: {
  searchInputRef: RefObject<HTMLInputElement | null>;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onExactMatchOrSubmit: (query: string) => Product | null;
  scanStatus: string | null;
  categories: string[];
  selectedCategory: string;
  onSelectCategory: (cat: string) => void;
  products: Array<{ product: Product; matchedIngredient?: string }>;
  priceMode: PriceMode;
  getOnHand: (p: Product) => number;
  cartQtyMap: Map<string, number>;
  onSelectProduct: (p: Product) => void;
}) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [visibleCount, setVisibleCount] = useState(100);
  const dropdownListRef = useRef<HTMLDivElement>(null);
  const hasSearch = searchQuery.trim().length > 0;
  const dropdownResults = hasSearch ? products.slice(0, 15) : [];
  const clampedIndex =
    dropdownResults.length > 0
      ? Math.min(activeIndex, dropdownResults.length - 1)
      : 0;

  useEffect(() => {
    if (!hasSearch || !dropdownListRef.current) return;
    const activeEl = dropdownListRef.current.querySelector<HTMLElement>(
      `[data-search-idx="${clampedIndex}"]`,
    );
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [clampedIndex, hasSearch]);

  function pickItem(item: { product: Product; matchedIngredient?: string }) {
    onSelectProduct(item.product);
    setActiveIndex(0);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      if (!dropdownResults.length) return;
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % dropdownResults.length);
      return;
    }
    if (e.key === "ArrowUp") {
      if (!dropdownResults.length) return;
      e.preventDefault();
      setActiveIndex(
        (prev) => (prev - 1 + dropdownResults.length) % dropdownResults.length,
      );
      return;
    }
    if (e.key === "Escape") {
      if (hasSearch) {
        e.preventDefault();
        onSearchChange("");
        setActiveIndex(0);
      }
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      const q = searchQuery.trim();
      if (!q) return;
      const exact = onExactMatchOrSubmit(q);
      if (exact) {
        pickItem({ product: exact });
        return;
      }
      const highlighted = dropdownResults[clampedIndex];
      if (highlighted) {
        pickItem(highlighted);
      }
    }
  }

  return (
    <section
      aria-label="Product catalog"
      className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
    >
      {/* Sticky Search & Category Header */}
      <div className="relative shrink-0 space-y-2.5 border-b border-slate-200 bg-white p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            ref={searchInputRef}
            autoFocus
            type="text"
            role="combobox"
            aria-label="Scan barcode or search items"
            aria-expanded={hasSearch && dropdownResults.length > 0}
            aria-controls="pos-item-search-listbox"
            aria-autocomplete="list"
            value={searchQuery}
            onChange={(e) => {
              onSearchChange(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Scan barcode or search item name / code..."
            className="h-10 w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-24 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[var(--brand)] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[var(--brand)]/20"
          />
          <div className="pointer-events-none absolute right-2.5 top-1/2 flex -translate-y-1/2 items-center gap-1.5">
            <span className="hidden items-center gap-1 text-[11px] font-medium text-slate-400 sm:inline-flex">
              <Barcode className="h-3.5 w-3.5 text-slate-500" />
              {scanStatus ? "Scanned" : "Ready"}
            </span>
            <kbd className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-500">
              F2
            </kbd>
          </div>

          {/* Keyboard-Navigable Search Results Dropdown */}
          {hasSearch ? (
            <div
              ref={dropdownListRef}
              id="pos-item-search-listbox"
              role="listbox"
              aria-label="Search results"
              className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg"
            >
              {dropdownResults.length ? (
                <>
                  {dropdownResults.map((item, idx) => {
                    const isActive = idx === clampedIndex;
                    const p = item.product;
                    const rate = pickProductRate(p, priceMode);
                    const stock = getOnHand(p);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        role="option"
                        aria-selected={isActive}
                        data-search-idx={idx}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => pickItem(item)}
                        className={cn(
                          "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition",
                          isActive
                            ? "bg-slate-900 text-white"
                            : "text-slate-800 hover:bg-slate-100",
                        )}
                      >
                        <div className="flex min-w-0 flex-1 items-baseline gap-1.5">
                          {p.code ? (
                            <span
                              className={cn(
                                "shrink-0 text-[11px]",
                                isActive ? "text-slate-300" : "text-slate-400",
                              )}
                            >
                              {p.code}
                            </span>
                          ) : null}
                          <p className="truncate font-semibold">{p.name_en}</p>
                          {item.matchedIngredient ? (
                            <span className={cn(
                              "shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold",
                              isActive ? "bg-emerald-600 text-white" : "bg-emerald-100 text-emerald-700"
                            )}>
                              {item.matchedIngredient}
                            </span>
                          ) : null}
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <span
                            className={cn(
                              "rounded-full px-2 py-0.5 text-[10px] font-semibold tabular-nums",
                              isActive
                                ? "bg-white/15 text-white"
                                : stock <= 0
                                  ? "bg-rose-50 text-rose-700"
                                  : "bg-emerald-50 text-emerald-700",
                            )}
                          >
                            Qty {formatNumber(stock, 0)}
                          </span>
                          <span className="text-xs font-bold tabular-nums">
                            {formatPkr(rate)}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                  <div className="mt-1 flex items-center justify-between border-t border-slate-100 px-2 pt-1.5 text-[10px] text-slate-400">
                    <span>↑↓ Navigate · Enter Select · Esc Close</span>
                    <span>{products.length} matches</span>
                  </div>
                </>
              ) : (
                <p className="px-3 py-4 text-center text-xs text-slate-500">
                  No matching products for &ldquo;{searchQuery.trim()}&rdquo;
                </p>
              )}
            </div>
          ) : null}
        </div>

        {categories.length > 1 ? (
          <div className="flex gap-1.5 overflow-x-auto pb-0.5">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                aria-label={`Filter by category ${cat === "ALL" ? "All Items" : cat}`}
                onClick={() => onSelectCategory(cat)}
                className={cn(
                  "shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)]",
                  selectedCategory === cat
                    ? "border-slate-900 bg-slate-900 text-white"
                    : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100",
                )}
              >
                {cat === "ALL" ? "All Items" : cat}
              </button>
            ))}
            {products.length > visibleCount ? (
              <button
                type="button"
                onClick={() => setVisibleCount((c) => c + 200)}
                className="w-full bg-slate-50 px-3 py-2.5 text-xs font-semibold text-[var(--brand)] hover:bg-slate-100"
              >
                Show more ({products.length - visibleCount} remaining)
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Scrollable Product List (Line-wise) */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {products.length ? (
          <div className="divide-y divide-slate-100">
            {products.slice(0, visibleCount).map((item) => (
              <ItemCard
                key={item.product.id}
                product={item.product}
                rate={pickProductRate(item.product, priceMode)}
                stock={getOnHand(item.product)}
                inBill={(cartQtyMap.get(item.product.id) || 0) > 0}
                onAdd={() => pickItem(item)}
                matchedIngredient={item.matchedIngredient}
              />
            ))}
            {products.length > visibleCount ? (
              <button
                type="button"
                onClick={() => setVisibleCount((c) => c + 200)}
                className="w-full bg-slate-50 px-3 py-2.5 text-xs font-semibold text-[var(--brand)] hover:bg-slate-100"
              >
                Show more ({products.length - visibleCount} remaining)
              </button>
            ) : null}
          </div>
        ) : (
          <div className="flex h-full min-h-[200px] items-center justify-center text-sm text-slate-500">
            No matching products found.
          </div>
        )}
      </div>
    </section>
  );
}
