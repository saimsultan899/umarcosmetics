import { ChartCard } from "@/components/analytics/chart-card";
import { DonutChart, RankBars } from "@/components/analytics/charts";
import { StatCard, StatsGrid } from "@/components/analytics/stat-card";
import {
  FilterMultiSelect,
  ReportFilterActions,
} from "@/components/reports/report-filters";
import { ReportSectionHead } from "@/components/reports/report-section-head";
import { ReportTable } from "@/components/reports/report-table";
import { UrlFilterForm } from "@/components/reports/url-filter-form";
import { PrintButton } from "@/components/ui/print-button";
import { Select } from "@/components/ui/select";
import {
  hasCustomerCropsAccess,
  hasPesticideAccess,
  requireCompanyContext,
} from "@/lib/auth";
import { localDateIso, monthStartLocal } from "@/lib/dates";
import {
  buildAgroAnalyticsReport,
  type AgroReportTab,
} from "@/lib/reports/agro-data";
import { parseReportList } from "@/lib/reports/filter-params";
import { formatCompactPkr } from "@/lib/utils";
import {
  AlertTriangle,
  FlaskConical,
  PackageX,
  Sprout,
  TrendingUp,
} from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function AgroAnalyticsReportPage({
  searchParams,
}: {
  searchParams: Promise<{
    tab?: string;
    from?: string;
    to?: string;
    warehouse?: string;
    ingredient?: string;
    crop?: string;
  }>;
}) {
  const sp = await searchParams;
  const ctx = await requireCompanyContext();
  const { supabase, company, profile, user, offline } = ctx;

  const agroAllowed =
    Boolean(profile?.is_super_admin) ||
    hasPesticideAccess(profile, user) ||
    hasCustomerCropsAccess(profile, user);

  if (!agroAllowed) {
    redirect("/reports/sales");
  }

  let from = sp.from || monthStartLocal();
  let to = sp.to || localDateIso();
  if (from && to && from > to) {
    const swap = from;
    from = to;
    to = swap;
  }

  const tab: AgroReportTab =
    sp.tab === "crops" || sp.tab === "dead_stock" ? sp.tab : "ingredients";

  if (offline) {
    return (
      <div className="panel p-6 text-sm text-[var(--muted)]">
        Agro Analytics requires an online connection to aggregate active
        ingredient, crop segment, and expiry stock metrics.
      </div>
    );
  }

  const warehouseIds = parseReportList(sp.warehouse);
  const selectedIngredients = parseReportList(sp.ingredient);
  const selectedCrops = parseReportList(sp.crop);

  const report = await buildAgroAnalyticsReport(supabase, {
    companyId: company.id,
    from,
    to,
    warehouseIds,
    ingredients: selectedIngredients,
    crops: selectedCrops,
  });

  const totalStockInMix = report.charts.stockHealthMix.reduce(
    (sum, item) => sum + item.value,
    0,
  );

  function tabHref(nextTab: AgroReportTab) {
    const qs = new URLSearchParams();
    qs.set("tab", nextTab);
    qs.set("from", from);
    qs.set("to", to);
    if (sp.warehouse) qs.set("warehouse", sp.warehouse);
    if (sp.ingredient) qs.set("ingredient", sp.ingredient);
    if (sp.crop) qs.set("crop", sp.crop);
    return `/reports/agro?${qs.toString()}`;
  }

  const activeTable =
    tab === "crops"
      ? {
          title: "Sales & Profit by Crop Segment",
          subtitle: `${from} to ${to} — Revenue and estimated gross margin across crop segments`,
          rows: report.cropRows,
          filename: `agro-sales-by-crop-${to}`,
        }
      : tab === "dead_stock"
        ? {
            title: "Slow / Off-Season & Expiring Stock Alert",
            subtitle: `Products with zero sales between ${from} and ${to}, or nearing/past expiry`,
            rows: report.deadStockRows,
            filename: `agro-stock-alerts-${to}`,
          }
        : {
            title: "Sales & Profit by Active Ingredient",
            subtitle: `${from} to ${to} — Multi-ingredient products split proportionally across active ingredients`,
            rows: report.ingredientRows,
            filename: `agro-sales-by-ingredient-${to}`,
          };

  return (
    <div className="animate-rise space-y-6">
      <ReportSectionHead
        size="page"
        title="Agro Analytics"
        subtitle={`Active ingredient performance, crop-segment profitability, and off-season / near-expiry stock intelligence — ${company.name}.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/reports/recovery"
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[var(--border)] bg-white px-3 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-2)]"
            >
              <Sprout className="h-4 w-4 text-emerald-700" />
              Crop Receivables
            </Link>
            <PrintButton label="Print / PDF" />
          </div>
        }
      />

      <StatsGrid>
        <StatCard
          label="Period sales"
          value={report.kpis.totalSales}
          format="money"
          icon={FlaskConical}
          tone="brand"
          hint={`${from} to ${to}`}
        />
        <StatCard
          label="Est. gross profit"
          value={report.kpis.totalProfit}
          format="money"
          icon={TrendingUp}
          tone={report.kpis.totalProfit >= 0 ? "ok" : "danger"}
          hint={`${report.kpis.marginPct.toFixed(1)}% gross margin`}
        />
        <Link href={tabHref("dead_stock")} className="block text-left">
          <StatCard
            label="Expiring / expired stock"
            value={report.kpis.expiringStockValue}
            format="money"
            icon={AlertTriangle}
            tone={report.kpis.expiringSkuCount > 0 ? "danger" : "ok"}
            hint={`${report.kpis.expiringSkuCount} SKU${report.kpis.expiringSkuCount === 1 ? "" : "s"} flagged — click to view`}
          />
        </Link>
        <Link href={tabHref("dead_stock")} className="block text-left">
          <StatCard
            label="Zero-sale / off-season stock"
            value={report.kpis.deadStockValue}
            format="money"
            icon={PackageX}
            tone={report.kpis.deadSkuCount > 0 ? "warn" : "ok"}
            hint={`${report.kpis.deadSkuCount} stocked SKU${report.kpis.deadSkuCount === 1 ? "" : "s"} with 0 sales in period`}
          />
        </Link>
      </StatsGrid>

      <div className="grid gap-4 lg:grid-cols-3">
        <ChartCard
          title="Top active ingredients"
          subtitle="By sales revenue in period"
        >
          <RankBars data={report.charts.topIngredients} />
        </ChartCard>
        <ChartCard
          title="Top crop segments"
          subtitle="By sales revenue in period"
        >
          <RankBars data={report.charts.topCrops} />
        </ChartCard>
        <ChartCard
          title="Stock health & expiry value"
          subtitle="Purchase value of on-hand stock"
        >
          <DonutChart
            data={report.charts.stockHealthMix}
            centerValue={formatCompactPkr(totalStockInMix)}
            centerLabel="Stock value"
          />
        </ChartCard>
      </div>

      <div className="no-print flex flex-wrap gap-2">
        {(
          [
            {
              key: "ingredients" as const,
              label: `By Active Ingredient (${report.ingredientRows.length})`,
            },
            {
              key: "crops" as const,
              label: `By Crop Segment (${report.cropRows.length})`,
            },
            {
              key: "dead_stock" as const,
              label: `Off-Season & Expiring Stock (${report.deadStockRows.length})`,
            },
          ] as const
        ).map((item) => {
          const active = tab === item.key;
          return (
            <Link
              key={item.key}
              href={tabHref(item.key)}
              className={
                active
                  ? "rounded-xl bg-[var(--brand)] px-3.5 py-2 text-xs font-semibold !text-white shadow-sm"
                  : "rounded-xl border border-[var(--border)] bg-white px-3.5 py-2 text-xs font-semibold text-[var(--ink)] hover:border-[var(--brand)] hover:bg-[var(--brand-soft)]"
              }
            >
              {item.label}
            </Link>
          );
        })}
      </div>

      <UrlFilterForm className="panel no-print grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <label className="mb-1.5 block text-xs font-semibold uppercase text-[var(--muted)]">
            Report view
          </label>
          <Select
            name="tab"
            defaultValue={tab}
            options={[
              {
                value: "ingredients",
                label: "Sales & Profit by Active Ingredient",
              },
              { value: "crops", label: "Sales & Profit by Crop Segment" },
              {
                value: "dead_stock",
                label: "Slow / Off-Season & Expiring Stock",
              },
            ]}
          />
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-semibold uppercase text-[var(--muted)]">
            From date
          </label>
          <input
            type="date"
            name="from"
            defaultValue={from}
            className="h-10 w-full rounded-lg border border-[var(--border)] bg-white px-3 text-sm"
          />
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-semibold uppercase text-[var(--muted)]">
            To date
          </label>
          <input
            type="date"
            name="to"
            defaultValue={to}
            className="h-10 w-full rounded-lg border border-[var(--border)] bg-white px-3 text-sm"
          />
        </div>
        <FilterMultiSelect
          name="warehouse"
          label="Company / Brand"
          value={sp.warehouse}
          allLabel="All companies"
          options={report.options.warehouses.map((w) => ({
            value: w.id,
            label: w.name,
          }))}
        />
        <FilterMultiSelect
          name="ingredient"
          label="Active Ingredient"
          value={sp.ingredient}
          allLabel="All ingredients"
          options={report.options.ingredients.map((i) => ({
            value: i,
            label: i,
          }))}
        />
        <FilterMultiSelect
          name="crop"
          label="Crop Segment"
          value={sp.crop}
          allLabel="All crops"
          options={report.options.crops.map((c) => ({ value: c, label: c }))}
        />
        <ReportFilterActions submitLabel="Apply filters" />
      </UrlFilterForm>

      <ReportTable
        title={activeTable.title}
        subtitle={activeTable.subtitle}
        companyName={company.name}
        rows={activeTable.rows}
        filename={activeTable.filename}
      />
    </div>
  );
}
