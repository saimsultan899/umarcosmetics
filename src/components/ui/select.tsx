"use client";

import { cn, fieldControlClass } from "@/lib/utils";
import { focusNextField } from "@/lib/keyboard/enter-nav";
import {
  floatingMenuStyleEqual,
  getFloatingMenuStyle,
} from "@/lib/ui/floating-menu";
import { Check, ChevronsUpDown, Search } from "lucide-react";
import {
  Children,
  forwardRef,
  isValidElement,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

export type SelectOption = {
  value: string;
  label: string;
  disabled?: boolean;
  /** Optional right-side hint (e.g. piece rate on product pickers). */
  meta?: string;
  /** Optional hidden search keywords (e.g. active ingredients, crop types). */
  keywords?: string;
};

type SelectChangeEvent = {
  target: { value: string; name?: string };
};

export type SelectHandle = {
  /** Open dropdown; optional search pre-fills the filter. */
  open: (search?: string) => void;
  close: () => void;
  focus: () => void;
};

const DEFAULT_VISIBLE = 6;

function extractOptions(children: ReactNode): SelectOption[] {
  const opts: SelectOption[] = [];
  Children.forEach(children, (child) => {
    if (
      !isValidElement<{
        value?: string | number;
        children?: ReactNode;
        disabled?: boolean;
      }>(child)
    ) {
      return;
    }
    if (child.type !== "option") return;
    const label =
      typeof child.props.children === "string" ||
      typeof child.props.children === "number"
        ? String(child.props.children)
        : Children.toArray(child.props.children).join("");
    opts.push({
      value: String(child.props.value ?? ""),
      label: label.trim() || String(child.props.value ?? ""),
      disabled: Boolean(child.props.disabled),
    });
  });
  return opts;
}

function matches(option: SelectOption, query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (
    option.label.toLowerCase().includes(q) ||
    option.value.toLowerCase().includes(q) ||
    (option.meta || "").toLowerCase().includes(q) ||
    (option.keywords || "").toLowerCase().includes(q)
  );
}

/** Scroll a child into view inside its overflow parent — never scrolls the page. */
function scrollRowIntoList(list: HTMLElement, row: HTMLElement) {
  const listRect = list.getBoundingClientRect();
  const rowRect = row.getBoundingClientRect();
  if (rowRect.bottom > listRect.bottom) {
    list.scrollTop += rowRect.bottom - listRect.bottom;
  } else if (rowRect.top < listRect.top) {
    list.scrollTop -= listRect.top - rowRect.top;
  }
}

/** Pick keyboard highlight index — skip empty placeholder while searching. */
function pickHighlightIndex(
  keyboardOptions: SelectOption[],
  query: string,
  selectedValue: string,
) {
  const q = query.trim();
  if (q) {
    const match = keyboardOptions.findIndex(
      (o) => o.value !== "" && matches(o, q),
    );
    if (match >= 0) return match;
  }
  if (selectedValue) {
    const current = keyboardOptions.findIndex((o) => o.value === selectedValue);
    if (current >= 0) return current;
  }
  if (keyboardOptions.length > 1 && keyboardOptions[0]?.value === "") return 1;
  return 0;
}

export const Select = forwardRef<
  SelectHandle,
  {
    value?: string;
    defaultValue?: string;
    onChange?: (e: SelectChangeEvent) => void;
    name?: string;
    required?: boolean;
    disabled?: boolean;
    className?: string;
    placeholder?: string;
    options?: SelectOption[];
    children?: ReactNode;
    maxVisible?: number;
    size?: "sm" | "md";
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
    /** Called after a value is committed (keyboard or click). */
    onCommit?: (value: string) => void;
    /** Fired as the dropdown search text changes. */
    onSearch?: (query: string) => void;
  }
>(function Select(
  {
    value,
    defaultValue = "",
    onChange,
    name,
    required,
    disabled,
    className,
    placeholder,
    options: optionsProp,
    children,
    maxVisible = DEFAULT_VISIBLE,
    size = "md",
    open: openProp,
    onOpenChange,
    onCommit,
    onSearch,
  },
  ref,
) {
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const optionsListRef = useRef<HTMLDivElement>(null);
  const menuStyleRef = useRef<React.CSSProperties>({});
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [mounted, setMounted] = useState(false);
  const [uncontrolled, setUncontrolled] = useState(defaultValue);
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties>({});
  const [highlight, setHighlight] = useState(0);
  const highlightRef = useRef(0);
  const keyboardOptionsRef = useRef<SelectOption[]>([]);
  const pendingSearchRef = useRef<string | null>(null);
  /** Arrow-key moves ignore hover until the pointer actually moves again. */
  const pointerNavRef = useRef(true);
  const keyNavAtRef = useRef(0);

  const open = openProp !== undefined ? openProp : uncontrolledOpen;

  useEffect(() => {
    highlightRef.current = highlight;
  }, [highlight]);

  function setOpen(next: boolean) {
    if (openProp === undefined) setUncontrolledOpen(next);
    onOpenChange?.(next);
    if (!next) {
      setQuery("");
      setHighlight(0);
      pendingSearchRef.current = null;
    }
  }

  useEffect(() => {
    const form = rootRef.current?.closest("form");
    if (!form) return;
    function onClear(e: Event) {
      const keep = (e as CustomEvent<{ keep?: string[] }>).detail?.keep || [];
      if (name && keep.includes(name)) return;
      if (value !== undefined) return;
      setUncontrolled("");
      setOpen(false);
    }
    form.addEventListener("report-filters-clear", onClear);
    return () => form.removeEventListener("report-filters-clear", onClear);
  }, [name, value]);

  const selectedValue = value !== undefined ? value : uncontrolled;
  const options = useMemo(
    () => optionsProp ?? extractOptions(children),
    [optionsProp, children],
  );

  const emptyOption = options.find((o) => o.value === "");
  const choosable = useMemo(
    () => options.filter((o) => o.value !== ""),
    [options],
  );

  const selected = options.find((o) => o.value === selectedValue) || null;
  const displayLabel =
    selected?.label ||
    placeholder ||
    emptyOption?.label ||
    "Select...";

  const filtered = useMemo(() => {
    const list = choosable.filter((o) => matches(o, query));
    if (
      selectedValue &&
      !query.trim() &&
      !list.slice(0, maxVisible).some((o) => o.value === selectedValue)
    ) {
      const current = choosable.find((o) => o.value === selectedValue);
      if (current) {
        return [
          current,
          ...list.filter((o) => o.value !== selectedValue),
        ];
      }
    }
    return list;
  }, [choosable, query, selectedValue, maxVisible]);

  const visible = useMemo(
    () => filtered.slice(0, maxVisible),
    [filtered, maxVisible],
  );
  const hiddenCount = Math.max(0, filtered.length - visible.length);

  const keyboardOptions = useMemo(() => {
    const list: SelectOption[] = [];
    if (emptyOption) list.push(emptyOption);
    list.push(...visible);
    return list;
  }, [emptyOption, visible]);

  keyboardOptionsRef.current = keyboardOptions;

  useEffect(() => setMounted(true), []);

  function commit(next: string, opts?: { advance?: boolean }) {
    if (value === undefined) setUncontrolled(next);
    onChange?.({ target: { value: next, name } });
    setOpen(false);
    setQuery("");
    onCommit?.(next);

    const advance = opts?.advance === true;
    // Double rAF: let onChange handlers (e.g. product → qty) move focus first.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const trigger = triggerRef.current;
        if (!trigger) return;
        const active = document.activeElement as HTMLElement | null;
        const focusAlreadyMoved =
          !!active &&
          active !== document.body &&
          active !== trigger &&
          active !== inputRef.current &&
          !rootRef.current?.contains(active) &&
          !document.getElementById(listId)?.contains(active);

        if (focusAlreadyMoved) return;

        if (advance) {
          if (!focusNextField(trigger)) trigger.focus();
          return;
        }
        trigger.focus();
      });
    });
  }

  const commitRef = useRef(commit);
  commitRef.current = commit;

  function moveHighlight(delta: number) {
    const opts = keyboardOptionsRef.current;
    pointerNavRef.current = false;
    keyNavAtRef.current = Date.now();
    setHighlight((h) => {
      const next = Math.max(0, Math.min(h + delta, Math.max(opts.length - 1, 0)));
      highlightRef.current = next;
      return next;
    });
  }

  function highlightFromPointer(index: number) {
    if (!pointerNavRef.current) return;
    if (Date.now() - keyNavAtRef.current < 400) return;
    highlightRef.current = index;
    setHighlight(index);
  }

  function commitHighlighted() {
    const opt = keyboardOptionsRef.current[highlightRef.current];
    if (opt && !opt.disabled) commitRef.current(opt.value, { advance: true });
  }

  function handleMenuKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      e.stopPropagation();
      moveHighlight(1);
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      e.stopPropagation();
      moveHighlight(-1);
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      commitHighlighted();
    }
  }

  useImperativeHandle(ref, () => ({
    open: (search?: string) => {
      if (disabled) return;
      if (search != null) pendingSearchRef.current = search;
      setOpen(true);
    },
    close: () => setOpen(false),
    focus: () => triggerRef.current?.focus(),
  }));

  // Position menu + initial highlight when opening (not on every filter change)
  useEffect(() => {
    if (!open) return;

    function position() {
      const el = rootRef.current;
      if (!el) return;
      const next = getFloatingMenuStyle(el.getBoundingClientRect(), {
        minWidth: 220,
        preferredMaxHeight: 288,
        zIndex: 220,
      });
      if (floatingMenuStyleEqual(menuStyleRef.current, next)) return;
      menuStyleRef.current = next;
      setMenuStyle(next);
    }

    position();

    const initialQuery = pendingSearchRef.current ?? "";
    pendingSearchRef.current = null;
    if (initialQuery) setQuery(initialQuery);

    const opts = keyboardOptionsRef.current;
    const idx = pickHighlightIndex(
      opts,
      initialQuery,
      selectedValue,
    );
    setHighlight(idx);
    highlightRef.current = idx;

    const onPointer = (e: MouseEvent) => {
      const target = e.target as Node;
      if (rootRef.current?.contains(target)) return;
      const menu = document.getElementById(listId);
      if (menu?.contains(target)) return;
      setOpen(false);
    };

    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    window.addEventListener("mousedown", onPointer);
    requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: true });
      inputRef.current?.select();
    });

    return () => {
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
      window.removeEventListener("mousedown", onPointer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, listId]);

  // Jump to the first match only when the search text changes.
  // Remote results (products, customers) update the list a moment later —
  // resetting highlight then snaps Arrow Down back to the top row.
  useEffect(() => {
    if (!open) return;
    const idx = pickHighlightIndex(keyboardOptions, query, selectedValue);
    setHighlight(idx);
    highlightRef.current = idx;
    // keyboardOptions is read for the list that matches this query.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, query, selectedValue]);

  // Keep the current row when late search results change the list length.
  useEffect(() => {
    if (!open) return;
    const max = Math.max(keyboardOptions.length - 1, 0);
    setHighlight((h) => {
      const next = Math.min(h, max);
      highlightRef.current = next;
      return next;
    });
  }, [open, keyboardOptions.length]);

  // Keep highlighted row visible inside the list only (no page scroll)
  useEffect(() => {
    if (!open) return;
    const list = optionsListRef.current;
    const row = list?.querySelector<HTMLElement>(
      `[data-option-idx="${highlight}"]`,
    );
    if (list && row) scrollRowIntoList(list, row);
  }, [highlight, open]);

  const searching = query.trim().length > 0;

  return (
    <div
      ref={rootRef}
      className={cn("relative w-full min-w-0", className)}
      data-enter-field
    >
      {name || required ? (
        <input
          tabIndex={-1}
          aria-hidden
          name={name}
          value={selectedValue}
          required={required}
          onChange={() => undefined}
          className="pointer-events-none absolute h-px w-px opacity-0"
        />
      ) : null}
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-required={required}
        data-enter-field
        onClick={() => {
          if (disabled) return;
          setOpen(!open);
          setQuery("");
        }}
        onKeyDown={(e) => {
          if (disabled) return;
          if (e.key === "ArrowDown" || e.key === " ") {
            e.preventDefault();
            e.stopPropagation();
            setOpen(true);
            setQuery("");
            return;
          }
          if (e.key === "Enter") {
            e.preventDefault();
            e.stopPropagation();
            // Already picked → move to next field; empty → open list
            if (selectedValue) {
              focusNextField(e.currentTarget);
            } else {
              setOpen(true);
              setQuery("");
            }
          }
        }}
        className={cn(
          fieldControlClass,
          "flex w-full min-w-0 items-center justify-between gap-2 overflow-hidden text-left",
          "disabled:cursor-not-allowed disabled:opacity-50",
          size === "sm" ? "h-9 px-2 text-sm" : "h-10 px-3 text-sm",
          !selectedValue && "text-[var(--muted)]",
        )}
      >
        <span className="min-w-0 flex-1 truncate">{displayLabel}</span>
        <ChevronsUpDown className="h-4 w-4 shrink-0 text-[var(--muted)]" />
      </button>

      {open && mounted
        ? createPortal(
            <div
              id={listId}
              role="listbox"
              style={menuStyle}
              className="flex flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-white shadow-[0_18px_50px_rgba(11,25,21,0.18)] ring-1 ring-black/5"
              data-enter-own
              onKeyDown={handleMenuKeyDown}
            >
              <div className="shrink-0 border-b border-[var(--border)] p-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]" />
                  <input
                    ref={inputRef}
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      onSearch?.(e.target.value);
                    }}
                    onKeyDown={handleMenuKeyDown}
                    placeholder="Search code or name..."
                    className={cn(fieldControlClass, "h-9 bg-[var(--surface-2)] py-2 pl-8 pr-3")}
                  />
                </div>
              </div>

              <div
                ref={optionsListRef}
                className="min-h-0 flex-1 overflow-y-auto p-1"
                onMouseMove={() => {
                  pointerNavRef.current = true;
                }}
              >
                {emptyOption ? (
                  <button
                    type="button"
                    role="option"
                    data-option-idx={0}
                    aria-selected={selectedValue === "" && !searching}
                    onMouseEnter={() => highlightFromPointer(0)}
                    onClick={() => commit("")}
                    className={cn(
                      "flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm",
                      highlight === 0
                        ? "bg-[var(--brand)] text-white"
                        : selectedValue === "" && !searching
                          ? "bg-[var(--brand-soft)] text-[var(--brand-strong)]"
                          : "text-[var(--muted)] hover:bg-[var(--surface-2)]",
                    )}
                  >
                    <span className="truncate">{emptyOption.label}</span>
                    {selectedValue === "" && !searching ? (
                      <Check className="h-3.5 w-3.5 shrink-0" />
                    ) : null}
                  </button>
                ) : null}

                {visible.length ? (
                  visible.map((option, i) => {
                    const idx = emptyOption ? i + 1 : i;
                    const active = option.value === selectedValue;
                    const hi = highlight === idx;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        role="option"
                        data-option-idx={idx}
                        aria-selected={active}
                        disabled={option.disabled}
                        onMouseEnter={() => highlightFromPointer(idx)}
                        onClick={() => commit(option.value)}
                        className={cn(
                          "flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm",
                          hi
                            ? "bg-[var(--brand)] text-white"
                            : active && !searching
                              ? "bg-[var(--brand-soft)] text-[var(--brand-strong)]"
                              : "text-[var(--ink)] hover:bg-[var(--surface-2)]",
                          option.disabled && "opacity-50",
                        )}
                      >
                        <span className="min-w-0 flex-1 truncate">
                          {option.label}
                        </span>
                        <span className="flex shrink-0 items-center gap-2">
                          {option.meta ? (
                            <span
                              className={cn(
                                "tabular-nums text-xs font-semibold tracking-tight",
                                hi
                                  ? "text-white/95"
                                  : active && !searching
                                    ? "text-[var(--brand-strong)]"
                                    : "text-[var(--muted)]",
                              )}
                            >
                              {option.meta}
                            </span>
                          ) : null}
                          {active && !searching && !hi ? (
                            <Check className="h-3.5 w-3.5 shrink-0" />
                          ) : null}
                        </span>
                      </button>
                    );
                  })
                ) : (
                  <p className="px-3 py-3 text-sm text-[var(--muted)]">
                    No matches. Try another search.
                  </p>
                )}
              </div>

              {hiddenCount > 0 ? (
                <p className="shrink-0 border-t border-[var(--border)] px-3 py-2 text-[11px] text-[var(--muted)]">
                  Showing {visible.length} of {filtered.length}. Type to narrow
                  results.
                </p>
              ) : choosable.length > maxVisible && !query.trim() ? (
                <p className="shrink-0 border-t border-[var(--border)] px-3 py-2 text-[11px] text-[var(--muted)]">
                  Showing top {maxVisible}. Search to find more.
                </p>
              ) : null}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
});

Select.displayName = "Select";
