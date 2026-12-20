import { CancelDocumentButton } from "@/components/trading/cancel-document-button";
import { SaleInvoicePrint } from "@/components/trading/sale-invoice-print";
import { hasCartonTradeFormatAccess, requireCompanyContext } from "@/lib/auth";
import { loadSaleInvoicePrintData } from "@/lib/trading/load-sale-invoice-print";
import { notFound } from "next/navigation";

export default async function SaleInvoiceDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const autoPrint = sp.print === "1" || sp.print === "true";
  const { supabase, company, profile, user, offline } = await requireCompanyContext();
  const cartonTradeFormat = hasCartonTradeFormatAccess(profile, user, company);

  if (offline) {
    const { renderOfflineDocument } = await import(
      "@/lib/offline/render-offline-page"
    );
    return renderOfflineDocument(
      "sale_invoice",
      company,
      id,
      "/sales/invoices",
      autoPrint,
    );
  }

  const { data: orgRow } = await supabase
    .from("organizations")
    .select("name")
    .eq("id", company.organization_id)
    .maybeSingle();

  const invoice = await loadSaleInvoicePrintData(supabase, {
    companyId: company.id,
    companyName: company.name,
    companyPhone: company.phone,
    organizationName: orgRow?.name ?? null,
    invoiceId: id,
    preparedByFallback: company.prepared_by?.trim() || null,
    cartonTradeFormat,
  });

  if (!invoice) notFound();

  return (
    <div className="animate-rise">
      {invoice.status === "posted" ? (
        <CancelDocumentButton
          rpc="cancel_sale_invoice"
          documentId={invoice.id}
          documentNo={invoice.docNo}
        />
      ) : null}
      <SaleInvoicePrint
        companyName={invoice.companyName}
        companyPhone={invoice.companyPhone}
        organizationName={invoice.organizationName}
        docNo={invoice.docNo}
        date={invoice.date}
        recoveryDueDate={invoice.recoveryDueDate}
        printedAt={invoice.printedAt}
        partyCode={invoice.partyCode}
        partyName={invoice.partyName}
        partyOwner={invoice.partyOwner}
        partyPhone={invoice.partyPhone}
        partyMobile={invoice.partyMobile}
        sector={invoice.sector}
        salesmanLabel={invoice.salesmanLabel}
        lines={invoice.lines}
        subtotal={invoice.subtotal}
        tradeDiscount={invoice.tradeDiscount}
        extraDiscount={invoice.extraDiscount}
        dmLessPct={invoice.dmLessPct}
        dmLessAmount={invoice.dmLessAmount}
        freightAmount={invoice.freightAmount}
        cartonTradeFormat={invoice.cartonTradeFormat}
        billAmount={invoice.billAmount}
        paid={invoice.paid}
        paymentType={invoice.paymentType}
        previousPayment={invoice.previousPayment}
        previousBalance={invoice.previousBalance}
        preparedBy={invoice.preparedBy}
        autoPrint={autoPrint}
        isWalkIn={invoice.isWalkIn}
        companyId={invoice.companyId}
        narration={invoice.narration}
      />
    </div>
  );
}
