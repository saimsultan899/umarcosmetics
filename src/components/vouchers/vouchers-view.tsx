"use client";

import { VouchersTable } from "@/components/tables/vouchers-table";
import { CreateDialogButton, PageHeading } from "@/components/ui/create-dialog";
import { PageSkeleton } from "@/components/ui/page-skeleton";
import { CashReceiptForm } from "@/components/vouchers/cash-receipt-form";
import { CashVoucherForm } from "@/components/vouchers/voucher-lines-form";
import { JournalVoucherForm } from "@/components/vouchers/journal-form";
import { useVoucherList } from "@/hooks/use-voucher-lists";
import { CatalogSlot, useTradingCatalog } from "@/lib/trading/catalog-client";
import type { VoucherListResult } from "@/lib/queries/vouchers";
import type { Company, Party } from "@/lib/types/database";
import Link from "next/link";

type VoucherKind = "CR" | "CP" | "JV";

const VOUCHER_META: Record<
  VoucherKind,
  {
    title: string;
    description: string;
    addLabel: string;
    addTitle: string;
    addDescription: string;
    emptyLabel: string;
    detailBasePath: string;
  }
> = {
  CR: {
    title: "Cash Receipt",
    description:
      "Record money received from customers. Choose a sector to see those shops and each shop's previous balance. Open Recovery history for the full collection list with edit / delete.",
    addLabel: "New receipt",
    addTitle: "New cash receipt",
    addDescription:
      "Receive from a customer the same way as a recovery. Previous balance shows under the shop.",
    emptyLabel: "No cash receipts yet.",
    detailBasePath: "/vouchers/cash-receipt",
  },
  CP: {
    title: "Cash Payment",
    description: "Record money paid to vendors / accounts",
    addLabel: "New payment",
    addTitle: "New cash payment",
    addDescription: "Post money paid against vendors / accounts",
    emptyLabel: "No cash payments yet.",
    detailBasePath: "/vouchers/cash-payment",
  },
  JV: {
    title: "Journal Voucher",
    description: "Transfer amounts between debit and credit accounts",
    addLabel: "New journal",
    addTitle: "New journal voucher",
    addDescription: "Post balanced debit / credit lines",
    emptyLabel: "No journal vouchers yet.",
    detailBasePath: "/vouchers/journal",
  },
};

export function VouchersView({
  company,
  kind,
  initialData,
  initialParties = [],
  initialOffline = false,
  cartonTradeFormat = false,
}: {
  company: Company;
  kind: VoucherKind;
  initialData?: VoucherListResult | null;
  initialParties?: Party[];
  initialOffline?: boolean;
  cartonTradeFormat?: boolean;
}) {
  const allowCustomerIncentive = Boolean(
    cartonTradeFormat || company.carton_trade_format_enabled,
  );
  const { vouchers, pagination, parties, loading, refetch } = useVoucherList({
    companyId: company.id,
    kind,
    initialData,
    initialParties,
    initialOffline,
  });
  const catalog = useTradingCatalog(company.id, {
    enabled: !initialOffline,
    salesmen: kind === "CR",
  });
  const formParties = parties.length ? parties : catalog.parties;

  const meta = VOUCHER_META[kind];
  const sectors =
    kind === "CR"
      ? [
          ...new Set(
            formParties
              .filter(
                (p) =>
                  p.is_active !== false &&
                  (p.party_subtype === "customer" || p.party_subtype === "both"),
              )
              .map((p) => (p.route || "").trim())
              .filter(Boolean),
          ),
        ].sort((a, b) => a.localeCompare(b))
      : [];

  if (loading && !vouchers.length) return <PageSkeleton />;

  return (
    <div className="animate-rise space-y-6">
      <PageHeading
        title={meta.title}
        description={meta.description}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {kind === "CR" ? (
              <Link
                href="/salesman/recoveries"
                className="inline-flex h-10 items-center rounded-lg border border-[var(--border)] bg-white px-3 text-sm font-medium text-[var(--muted)] hover:text-[var(--ink)]"
              >
                Recovery history
              </Link>
            ) : null}
            {kind === "CR" && allowCustomerIncentive ? (
              <CreateDialogButton
                label="Customer incentive"
                title="Record customer incentive"
                description="Credit/deduct incentive from a customer's ledger balance without touching Cash-in-Hand."
                variant="secondary"
                size="xl"
              >
                <CatalogSlot
                  ready={initialOffline || parties.length > 0 || catalog.ready}
                  error={catalog.error}
                >
                  <CashReceiptForm
                    companyId={company.id}
                    organizationId={company.organization_id}
                    parties={formParties}
                    salesmen={catalog.salesmen}
                    allowIncentive
                    defaultPaymentMethod="incentive"
                    onDone={refetch}
                  />
                </CatalogSlot>
              </CreateDialogButton>
            ) : null}
            <CreateDialogButton
              label={meta.addLabel}
              title={meta.addTitle}
              description={meta.addDescription}
              size="xl"
              createKey={
                kind === "CR"
                  ? "cash-receipt"
                  : kind === "CP"
                    ? "cash-payment"
                    : kind === "JV"
                      ? "journal"
                      : undefined
              }
            >
              <CatalogSlot
                ready={initialOffline || parties.length > 0 || catalog.ready}
                error={catalog.error}
              >
                {kind === "JV" ? (
                  <JournalVoucherForm
                    companyId={company.id}
                    organizationId={company.organization_id}
                    parties={formParties}
                    onDone={refetch}
                  />
                ) : kind === "CR" ? (
                  <CashReceiptForm
                    companyId={company.id}
                    organizationId={company.organization_id}
                    parties={formParties}
                    salesmen={catalog.salesmen}
                    allowIncentive={allowCustomerIncentive}
                    onDone={refetch}
                  />
                ) : (
                  <CashVoucherForm
                    kind={kind}
                    companyId={company.id}
                    organizationId={company.organization_id}
                    parties={formParties}
                    onDone={refetch}
                  />
                )}
              </CatalogSlot>
            </CreateDialogButton>
          </div>
        }
      />

      <VouchersTable
        vouchers={vouchers}
        pagination={pagination}
        emptyLabel={meta.emptyLabel}
        detailBasePath={meta.detailBasePath}
        kind={kind}
        showParty={kind === "CR"}
        sectors={sectors}
        salesmen={kind === "CR" ? catalog.salesmen : []}
        parties={kind === "JV" ? formParties : []}
        companyId={company.id}
      />
    </div>
  );
}
