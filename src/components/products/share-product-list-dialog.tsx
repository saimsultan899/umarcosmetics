"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { useOfflineData } from "@/hooks/use-offline-data";
import { hasCartonPacking } from "@/lib/pricing/uom";
import { useTradingCatalog } from "@/lib/trading/catalog-client";
import type { Company, Party, Product, Warehouse } from "@/lib/types/database";
import { formatNumber, formatPkr } from "@/lib/utils";
import {
  Check,
  Copy,
  FileDown,
  MessageCircle,
  Share2,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import { createPortal } from "react-dom";

type ShareRateField = "sale_rate" | "retail_rate" | "wholesale_rate";

const RATE_LABELS: Record<ShareRateField, string> = {
  sale_rate: "Sale Rate",
  retail_rate: "Retail Rate",
  wholesale_rate: "Wholesale Rate",
};

function cleanWhatsAppPhone(raw: string | null | undefined): string {
  const digits = String(raw || "").replace(/\D+/g, "");
  if (!digits) return "";
  if (digits.startsWith("0") && digits.length === 11) {
    return `92${digits.slice(1)}`;
  }
  return digits;
}

export function ShareProductListButton({
  company,
  warehouses,
  offline = false,
}: {
  company: Company;
  warehouses: Warehouse[];
  offline?: boolean;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={() => setOpen(true)}
      >
        <Share2 className="mr-1.5 h-3.5 w-3.5" />
        Share list
      </Button>
      {open && typeof document !== "undefined"
        ? createPortal(
            <ShareProductListDialog
              company={company}
              warehouses={warehouses}
              offline={offline}
              onClose={() => setOpen(false)}
            />,
            document.body,
          )
        : null}
    </>
  );
}

function ShareProductListDialog({
  company,
  warehouses,
  offline,
  onClose,
}: {
  company: Company;
  warehouses: Warehouse[];
  offline: boolean;
  onClose: () => void;
}) {
  const onlineCatalog = useTradingCatalog(company.id, {
    enabled: !offline,
    stock: false,
    salesmen: false,
  });
  const { data: offProducts, loading: offProdLoad } = useOfflineData<Product>(
    "products",
    company.id,
    { skip: !offline },
  );
  const { data: offParties } = useOfflineData<Party>("parties", company.id, {
    skip: !offline,
  });

  const products = useMemo(
    () =>
      (offline ? offProducts : onlineCatalog.products).filter(
        (p) => p.is_active !== false,
      ),
    [offline, offProducts, onlineCatalog.products],
  );
  const customers = useMemo(
    () =>
      (offline ? offParties : onlineCatalog.parties).filter(
        (p) =>
          p.is_active !== false &&
          (p.party_subtype === "customer" || p.party_subtype === "both") &&
          String(p.party_code || "").toUpperCase() !== "WALKIN",
      ),
    [offline, offParties, onlineCatalog.parties],
  );
  const ready = offline ? !offProdLoad : onlineCatalog.ready;

  const [selectedWarehouseId, setSelectedWarehouseId] = useState("");
  const [rateField, setRateField] = useState<ShareRateField>("sale_rate");
  const [customerId, setCustomerId] = useState("");
  const [search, setSearch] = useState("");
  const [showCode, setShowCode] = useState(false);
  const [showPacking, setShowPacking] = useState(false);
  const [copied, setCopied] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const whNameById = useMemo(
    () => new Map(warehouses.map((w) => [w.id, w.name])),
    [warehouses],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedWarehouseId && p.default_warehouse_id !== selectedWarehouseId) {
        return false;
      }
      const rate = Number(p[rateField] || 0);
      if (!(rate > 0)) return false;
      if (q) {
        const matchName = (p.name_en || "").toLowerCase().includes(q);
        const matchCode = (p.code || "").toLowerCase().includes(q);
        if (!matchName && !matchCode) return false;
      }
      return true;
    });
  }, [products, selectedWarehouseId, rateField, search]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === customerId) || null,
    [customers, customerId],
  );

  const selectedBrandName = selectedWarehouseId
    ? whNameById.get(selectedWarehouseId) || "Selected Company"
    : "All Companies";

  function buildShareText() {
    const lines: string[] = [];
    lines.push(`*${company.name} — Rate List*`);
    if (selectedWarehouseId) lines.push(`Brand: ${selectedBrandName}`);
    if (selectedCustomer) lines.push(`Shop: ${selectedCustomer.name_en}`);
    lines.push(`Date: ${new Date().toISOString().slice(0, 10)}`);
    lines.push("");

    filtered.forEach((p, idx) => {
      const rate = Number(p[rateField] || 0);
      const codePart = showCode && p.code ? `[${p.code}] ` : "";
      const packPart =
        showPacking && hasCartonPacking(p.packing)
          ? ` (${formatNumber(p.packing, 0)} ${p.base_unit || "pcs"}/${p.unit_type || "pack"})`
          : "";
      lines.push(
        `${idx + 1}. ${codePart}${p.name_en}${packPart} — *${formatPkr(rate)}*`,
      );
    });

    if (company.phone) {
      lines.push("");
      lines.push(`Contact: ${company.phone}`);
    }
    return lines.join("\n");
  }

  async function copyText() {
    if (!filtered.length) return;
    await navigator.clipboard.writeText(buildShareText());
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  function openWhatsApp() {
    if (!filtered.length) return;
    const text = buildShareText();
    const phone = cleanWhatsAppPhone(
      selectedCustomer?.mobile || selectedCustomer?.phone,
    );
    const url = phone
      ? `https://wa.me/${phone}?text=${encodeURIComponent(text)}`
      : `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, "_blank", "noopener,noreferrer");
  }

  async function downloadRatePdf() {
    if (!filtered.length) return;
    setExportingPdf(true);
    try {
      const [{ jsPDF }, autoTableMod] = await Promise.all([
        import("jspdf"),
        import("jspdf-autotable"),
      ]);
      const autoTable = autoTableMod.default;
      const doc = new jsPDF({
        orientation: "portrait",
        unit: "mm",
        format: "a4",
      });

      doc.setFontSize(14);
      doc.text(`${company.name} — Rate List`, 14, 14);
      doc.setFontSize(9);
      doc.setTextColor(90);
      const subtitleParts = [
        selectedWarehouseId ? `Company: ${selectedBrandName}` : "All Companies",
        selectedCustomer ? `Customer: ${selectedCustomer.name_en}` : null,
        `Date: ${new Date().toISOString().slice(0, 10)}`,
        company.phone ? `Ph: ${company.phone}` : null,
      ].filter(Boolean);
      doc.text(subtitleParts.join("  ·  "), 14, 20);
      doc.setTextColor(0);

      const head = [
        "Sr.",
        ...(showCode ? ["Code"] : []),
        "Product Name",
        ...(!selectedWarehouseId ? ["Company"] : []),
        ...(showPacking ? ["Packing"] : []),
        RATE_LABELS[rateField],
      ];

      const body = filtered.map((p, idx) => [
        String(idx + 1),
        ...(showCode ? [p.code || "—"] : []),
        p.name_en,
        ...(!selectedWarehouseId
          ? [
              (p.default_warehouse_id &&
                whNameById.get(p.default_warehouse_id)) ||
                "—",
            ]
          : []),
        ...(showPacking
          ? [
              hasCartonPacking(p.packing)
                ? `${formatNumber(p.packing, 0)} ${p.base_unit || "pcs"}/${p.unit_type || "pack"}`
                : "—",
            ]
          : []),
        formatPkr(Number(p[rateField] || 0)),
      ]);

      autoTable(doc, {
        startY: 25,
        head: [head],
        body,
        styles: { fontSize: 8.5, cellPadding: 2 },
        headStyles: {
          fillColor: [214, 90, 66],
          textColor: 255,
          fontStyle: "bold",
        },
        alternateRowStyles: { fillColor: [248, 250, 252] },
        columnStyles: {
          0: { cellWidth: 12, halign: "center" },
          [head.length - 1]: { halign: "right", fontStyle: "bold" },
        },
        margin: { left: 10, right: 10 },
      });

      const slug = selectedBrandName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/(^-|-$)/g, "");
      doc.save(
        `${slug || "rate-list"}-${new Date().toISOString().slice(0, 10)}.pdf`,
      );
    } finally {
      setExportingPdf(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Share customer product rate list"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div className="panel flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3.5">
          <div>
            <h2 className="font-[family-name:var(--font-display)] text-lg font-semibold">
              Share Customer Rate List
            </h2>
            <p className="text-xs text-[var(--muted)]">
              Only shows the selected sale rate — purchase rate, stock qty,
              stock value, and discounts are hidden.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close share dialog"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[var(--muted)] hover:bg-[var(--surface-2)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid gap-3 border-b border-[var(--border)] bg-[var(--surface-2)] px-5 py-3 sm:grid-cols-4">
          <div>
            <Label>Company / Brand</Label>
            <Select
              value={selectedWarehouseId}
              onChange={(e) => setSelectedWarehouseId(e.target.value)}
            >
              <option value="">All companies</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Rate to share</Label>
            <Select
              value={rateField}
              onChange={(e) => setRateField(e.target.value as ShareRateField)}
            >
              <option value="sale_rate">Sale Rate</option>
              <option value="retail_rate">Retail Rate</option>
              <option value="wholesale_rate">Wholesale Rate</option>
            </Select>
          </div>
          <div>
            <Label>Shop / Customer (optional)</Label>
            <Select
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
            >
              <option value="">Any shop / customer</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.party_code ? `${c.party_code} — ` : ""}
                  {c.name_en}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Filter items</Label>
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name or code..."
            />
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs sm:col-span-4">
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showCode}
                onChange={(e) => setShowCode(e.target.checked)}
                className="h-4 w-4 accent-[var(--brand)]"
              />
              Include item code
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showPacking}
                onChange={(e) => setShowPacking(e.target.checked)}
                className="h-4 w-4 accent-[var(--brand)]"
              />
              Include packing
            </label>
            <span className="ml-auto font-medium text-[var(--muted)]">
              {filtered.length} product{filtered.length === 1 ? "" : "s"} ready
            </span>
          </div>
        </div>

        {/* Preview Table (Customer-Safe Only) */}
        <div className="flex-1 overflow-y-auto px-5 py-3">
          {!ready ? (
            <p className="py-10 text-center text-sm text-[var(--muted)]">
              Loading products…
            </p>
          ) : filtered.length ? (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[var(--border)] text-left text-[var(--muted)]">
                  <th className="py-2 pr-2 w-10">Sr.</th>
                  {showCode ? <th className="py-2 pr-2">Code</th> : null}
                  <th className="py-2 pr-2">Product</th>
                  {!selectedWarehouseId ? (
                    <th className="py-2 pr-2">Company</th>
                  ) : null}
                  {showPacking ? <th className="py-2 pr-2">Packing</th> : null}
                  <th className="py-2 text-right">{RATE_LABELS[rateField]}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {filtered.map((p, idx) => (
                  <tr key={p.id}>
                    <td className="py-2 pr-2 text-[var(--muted)]">{idx + 1}</td>
                    {showCode ? (
                      <td className="py-2 pr-2 font-mono text-[var(--muted)]">
                        {p.code || "—"}
                      </td>
                    ) : null}
                    <td className="py-2 pr-2 font-medium">{p.name_en}</td>
                    {!selectedWarehouseId ? (
                      <td className="py-2 pr-2 text-[var(--muted)]">
                        {(p.default_warehouse_id &&
                          whNameById.get(p.default_warehouse_id)) ||
                          "—"}
                      </td>
                    ) : null}
                    {showPacking ? (
                      <td className="py-2 pr-2 text-[var(--muted)]">
                        {hasCartonPacking(p.packing)
                          ? `${formatNumber(p.packing, 0)} ${p.base_unit || "pcs"}/${p.unit_type || "pack"}`
                          : "—"}
                      </td>
                    ) : null}
                    <td className="py-2 text-right font-semibold tabular-nums">
                      {formatPkr(Number(p[rateField] || 0))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="py-10 text-center text-sm text-[var(--muted)]">
              No products with a {RATE_LABELS[rateField].toLowerCase()} match
              your filter.
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border)] bg-[var(--surface-2)] px-5 py-3">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={!filtered.length}
            onClick={() => void copyText()}
          >
            {copied ? (
              <Check className="mr-1.5 h-3.5 w-3.5 text-emerald-600" />
            ) : (
              <Copy className="mr-1.5 h-3.5 w-3.5" />
            )}
            {copied ? "Copied" : "Copy list"}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={!filtered.length}
            onClick={openWhatsApp}
          >
            <MessageCircle className="mr-1.5 h-3.5 w-3.5 text-emerald-600" />
            Send on WhatsApp
          </Button>
          <Button
            type="button"
            size="sm"
            loading={exportingPdf}
            disabled={!filtered.length}
            onClick={() => void downloadRatePdf()}
          >
            <FileDown className="mr-1.5 h-3.5 w-3.5" />
            Download PDF
          </Button>
        </div>
      </div>
    </div>
  );
}
