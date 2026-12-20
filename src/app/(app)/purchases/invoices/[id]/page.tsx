import { CancelDocumentButton } from "@/components/trading/cancel-document-button";
import { PrintDocument } from "@/components/trading/print-document";
import { requireCompanyContext } from "@/lib/auth";
import { amountInWordsPkr, formatNumber, formatPkr } from "@/lib/utils";
import { notFound } from "next/navigation";

export default async function PurchaseInvoiceDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const autoPrint = sp.print === "1" || sp.print === "true";
  const { supabase, company, offline } = await requireCompanyContext();

  if (offline) {
    const { renderOfflineDocument } = await import(
      "@/lib/offline/render-offline-page"
    );
    return renderOfflineDocument(
      "purchase_invoice",
      company,
      id,
      "/purchases/invoices",
      autoPrint,
    );
  }

  const { data: invoice } = await supabase
    .from("purchase_invoices")
    .select(
      "*, parties(name_en, party_code, address, city, phone, mobile), warehouses(name), gate_passes(pass_no)",
    )
    .eq("id", id)
    .eq("company_id", company.id)
    .maybeSingle();

  if (!invoice) notFound();

  const { data: items } = await supabase
    .from("purchase_invoice_items")
    .select("*, products(packing, unit_type, base_unit)")
    .eq("purchase_invoice_id", id)
    .order("sort_order");

  const party = Array.isArray(invoice.parties) ? invoice.parties[0] : invoice.parties;
  const warehouse = Array.isArray(invoice.warehouses)
    ? invoice.warehouses[0]
    : invoice.warehouses;
  const gatePass = Array.isArray(invoice.gate_passes)
    ? invoice.gate_passes[0]
    : invoice.gate_passes;

  const extraDiscount = Number(invoice.extra_discount || 0);
  const amountDifference = Number(
    (invoice as { amount_difference?: number | null }).amount_difference || 0,
  );
  const printLines = (items || []).map((i) => {
    const product = Array.isArray(i.products) ? i.products[0] : i.products;
    const packing = Number(product?.packing || 1);
    return {
      product_code: i.product_code,
      product_name: i.product_name,
      qty: Number(i.qty),
      rate: Number(i.rate),
      discount: Number(i.discount || 0),
      amount: Number(i.amount),
      packing,
      unit_type: product?.unit_type || "Carton",
      base_unit: product?.base_unit || "Unit",
    };
  });
  const totalQty = printLines.reduce((s, l) => s + Number(l.qty || 0), 0);
  const hasCartons = printLines.some((l) => Number(l.packing || 0) > 1);
  const totalCartons = printLines.reduce(
    (s, l) => (Number(l.packing || 0) > 1 ? s + l.qty / Number(l.packing) : s),
    0,
  );
  const { data: orgRow } = await supabase
    .from("organizations")
    .select("name")
    .eq("id", company.organization_id)
    .maybeSingle();

  return (
    <div className="animate-rise">
      {invoice.status === "posted" ? (
        <CancelDocumentButton
          rpc="cancel_purchase_invoice"
          documentId={invoice.id}
          documentNo={invoice.invoice_no}
        />
      ) : null}
      <PrintDocument
        companyName={company.name}
        companyNtn={company.ntn}
        companyPhone={company.phone}
        organizationName={orgRow?.name ?? null}
        title="Purchase Invoice"
        docNo={invoice.invoice_no}
        date={invoice.invoice_date}
        printedAt={invoice.created_at}
        backHref="/purchases/invoices"
        partyName={party?.name_en}
        partyCode={party?.party_code}
        partyAddress={party?.address || null}
        partyCity={party?.city || null}
        partyPhone={party?.phone}
        partyMobile={party?.mobile}
        warehouseName={warehouse?.name}
        extraMeta={[
          ...(gatePass?.pass_no
            ? [{ label: "Gate pass", value: String(gatePass.pass_no) }]
            : []),
          ...(invoice.supplier_bill_no
            ? [{ label: "Company invoice #", value: String(invoice.supplier_bill_no) }]
            : []),
          ...(invoice.company_invoice_date
            ? [
                {
                  label: "Company invoice date",
                  value: String(invoice.company_invoice_date).slice(0, 10),
                },
              ]
            : []),
        ]}
        lines={printLines}
        totals={[
          { label: "Total qty", value: formatNumber(totalQty, 2) },
          ...(hasCartons
            ? [{ label: "Total cartons", value: formatNumber(totalCartons, 2) }]
            : []),
          { label: "Subtotal", value: formatPkr(invoice.subtotal) },
          { label: "Trade discount", value: formatPkr(invoice.discount_total) },
          { label: "Extra discount", value: formatPkr(extraDiscount) },
          ...(amountDifference > 0.005
            ? [{ label: "Add difference", value: formatPkr(amountDifference) }]
            : []),
          {
            label: "Grand total",
            value: formatPkr(invoice.grand_total),
            strong: true,
          },
        ]}
        amountInWords={amountInWordsPkr(invoice.grand_total)}
        signatures={["Prepared by", "Authorized by"]}
        showLineSummary={false}
        autoPrint={autoPrint}
      />
    </div>
  );
}
