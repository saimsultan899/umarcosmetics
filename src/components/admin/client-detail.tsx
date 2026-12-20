"use client";

import { CredentialBlock } from "@/components/admin/client-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import type { ClientListItem } from "@/lib/super-admin/clients";
import type { AppRole, Company } from "@/lib/types/database";
import { ROLE_LABELS } from "@/components/settings/users-manager";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";

const ATTACH_ROLES: AppRole[] = [
  "org_admin",
  "company_admin",
  "accountant",
  "inventory",
  "sales_desk",
  "viewer",
];

export function ClientDetailPanel({
  client,
  companies,
}: {
  client: ClientListItem;
  companies: Company[];
}) {
  const router = useRouter();
  const [fullName, setFullName] = useState(client.full_name || "");
  const [phone, setPhone] = useState(client.phone || "");
  const [posEnabled, setPosEnabled] = useState(Boolean(client.pos_enabled));
  const [pesticideEnabled, setPesticideEnabled] = useState(
    Boolean(client.pesticide_enabled),
  );
  const [customerCropsEnabled, setCustomerCropsEnabled] = useState(
    Boolean(client.customer_crops_enabled),
  );
  const [importEnabled, setImportEnabled] = useState(
    Boolean(client.import_enabled),
  );
  const [cartonTradeFormatEnabled, setCartonTradeFormatEnabled] = useState(
    Boolean(client.carton_trade_format_enabled),
  );
  const [companyImportOverrides, setCompanyImportOverrides] = useState<
    Record<string, boolean>
  >({});
  const [companyFormatOverrides, setCompanyFormatOverrides] = useState<
    Record<string, boolean>
  >({});
  const [companyId, setCompanyId] = useState("");
  const [role, setRole] = useState<AppRole>("org_admin");
  const [newPassword, setNewPassword] = useState("");
  const [shownPassword, setShownPassword] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function saveProfile(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/super-admin/clients/${client.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName,
          phone,
          posEnabled,
          pesticideEnabled,
          customerCropsEnabled,
          importEnabled,
          cartonTradeFormatEnabled,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setMessage("Profile saved");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
    } finally {
      setLoading(false);
    }
  }

  async function setBanned(banned: boolean) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/super-admin/clients/${client.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ banned }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setMessage(banned ? "Client disabled" : "Client enabled");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
    } finally {
      setLoading(false);
    }
  }

  async function togglePosAccess(next: boolean) {
    setPosEnabled(next);
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/super-admin/clients/${client.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ posEnabled: next }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setMessage(
        next
          ? "Retail POS feature enabled for this user"
          : "Retail POS feature disabled for this user",
      );
      router.refresh();
    } catch (err) {
      setPosEnabled(!next);
      setError(err instanceof Error ? err.message : "Failed");
    } finally {
      setLoading(false);
    }
  }

  async function togglePesticideAccess(next: boolean) {
    setPesticideEnabled(next);
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/super-admin/clients/${client.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pesticideEnabled: next }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setMessage(
        next
          ? "Pesticide / Agro module enabled for this user"
          : "Pesticide / Agro module disabled for this user",
      );
      router.refresh();
    } catch (err) {
      setPesticideEnabled(!next);
      setError(err instanceof Error ? err.message : "Failed");
    } finally {
      setLoading(false);
    }
  }

  async function toggleCustomerCropsAccess(next: boolean) {
    setCustomerCropsEnabled(next);
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/super-admin/clients/${client.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customerCropsEnabled: next }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setMessage(
        next
          ? "Customer Crops & Crop Receivables enabled for this user"
          : "Customer Crops & Crop Receivables disabled for this user",
      );
      router.refresh();
    } catch (err) {
      setCustomerCropsEnabled(!next);
      setError(err instanceof Error ? err.message : "Failed");
    } finally {
      setLoading(false);
    }
  }

  async function toggleImportAccess(next: boolean) {
    setImportEnabled(next);
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/super-admin/clients/${client.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ importEnabled: next }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setMessage(
        next
          ? "Bulk Import enabled for this user"
          : "Bulk Import disabled for this user",
      );
      router.refresh();
    } catch (err) {
      setImportEnabled(!next);
      setError(err instanceof Error ? err.message : "Failed");
    } finally {
      setLoading(false);
    }
  }

  async function toggleCompanyImportAccess(targetCompanyId: string, next: boolean) {
    setCompanyImportOverrides((prev) => ({ ...prev, [targetCompanyId]: next }));
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/super-admin/companies/${targetCompanyId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ importEnabled: next }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setMessage(
        next
          ? "Bulk Import enabled for company"
          : "Bulk Import disabled for company",
      );
      router.refresh();
    } catch (err) {
      setCompanyImportOverrides((prev) => ({
        ...prev,
        [targetCompanyId]: !next,
      }));
      setError(err instanceof Error ? err.message : "Failed");
    } finally {
      setLoading(false);
    }
  }

  async function toggleCartonTradeFormatAccess(next: boolean) {
    setCartonTradeFormatEnabled(next);
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/super-admin/clients/${client.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cartonTradeFormatEnabled: next }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setMessage(
        next
          ? "Carton Trade Invoice Format enabled for this user"
          : "Carton Trade Invoice Format disabled for this user",
      );
      router.refresh();
    } catch (err) {
      setCartonTradeFormatEnabled(!next);
      setError(err instanceof Error ? err.message : "Failed");
    } finally {
      setLoading(false);
    }
  }

  async function toggleCompanyFormatAccess(targetCompanyId: string, next: boolean) {
    setCompanyFormatOverrides((prev) => ({ ...prev, [targetCompanyId]: next }));
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/super-admin/companies/${targetCompanyId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cartonTradeFormatEnabled: next }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setMessage(
        next
          ? "Carton Trade Invoice Format enabled for company"
          : "Carton Trade Invoice Format disabled for company",
      );
      router.refresh();
    } catch (err) {
      setCompanyFormatOverrides((prev) => ({
        ...prev,
        [targetCompanyId]: !next,
      }));
      setError(err instanceof Error ? err.message : "Failed");
    } finally {
      setLoading(false);
    }
  }

  async function resetPassword(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setShownPassword(null);
    try {
      const res = await fetch(
        `/api/super-admin/clients/${client.id}/reset-password`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ password: newPassword }),
        },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setShownPassword(data.password);
      setNewPassword("");
      setMessage("Password updated");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
    } finally {
      setLoading(false);
    }
  }

  async function attachCompany(e: FormEvent) {
    e.preventDefault();
    if (!companyId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/super-admin/clients/${client.id}/memberships`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "attach",
            companyId,
            role,
          }),
        },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setCompanyId("");
      setMessage("Company access added");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
    } finally {
      setLoading(false);
    }
  }

  async function detachCompany(companyIdToRemove: string) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/super-admin/clients/${client.id}/memberships`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "detach",
            companyId: companyIdToRemove,
            hardDelete: true,
          }),
        },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setMessage("Company access removed");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
    } finally {
      setLoading(false);
    }
  }

  const linkedIds = new Set(client.companies.map((c) => c.id));
  const available = companies.filter((c) => !linkedIds.has(c.id));

  function organizationName(company: Company) {
    const rel = (
      company as Company & {
        organizations?: { name: string } | { name: string }[] | null;
      }
    ).organizations;
    const org = Array.isArray(rel) ? rel[0] : rel;
    return org?.name || "Unknown group";
  }

  const clientOrgIds = new Set(
    companies
      .filter((c) =>
        client.companies.some((linked) => linked.id === c.id && linked.is_active),
      )
      .map((c) => c.organization_id),
  );

  const sameOrgGroups = available.reduce<
    Array<{ organizationId: string; organizationName: string; companies: Company[] }>
  >((acc, company) => {
    if (!clientOrgIds.has(company.organization_id)) return acc;
    let bucket = acc.find((b) => b.organizationId === company.organization_id);
    if (!bucket) {
      bucket = {
        organizationId: company.organization_id,
        organizationName: organizationName(company),
        companies: [],
      };
      acc.push(bucket);
    }
    bucket.companies.push(company);
    return acc;
  }, []);

  async function attachMany(companyIds: string[]) {
    if (!companyIds.length) return;
    setLoading(true);
    setError(null);
    try {
      for (const id of companyIds) {
        const res = await fetch(
          `/api/super-admin/clients/${client.id}/memberships`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "attach",
              companyId: id,
              role,
            }),
          },
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed");
      }
      setMessage(
        `Attached ${companyIds.length} compan${companyIds.length === 1 ? "y" : "ies"} — same login can Switch company without re-entering password`,
      );
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            href="/super-admin/clients"
            className="text-xs font-medium text-[var(--brand)]"
          >
            ← Clients
          </Link>
          <h1 className="mt-1 font-[family-name:var(--font-display)] text-3xl font-semibold">
            {client.full_name || "Client"}
          </h1>
          <p className="mt-1 font-mono text-sm text-[var(--muted)]">
            {client.email}
          </p>
        </div>
        <Button
          type="button"
          variant="secondary"
          loading={loading}
          onClick={() => void setBanned(!client.banned)}
        >
          {client.banned ? "Enable login" : "Disable login"}
        </Button>
      </div>

      {error ? (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {error}
        </p>
      ) : null}
      {message ? (
        <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          {message}
        </p>
      ) : null}

      <form onSubmit={saveProfile} className="panel space-y-3 p-5">
        <h2 className="font-[family-name:var(--font-display)] text-lg font-semibold">
          Profile
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label>Full name</Label>
            <Input
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              required
            />
          </div>
          <div>
            <Label>Phone</Label>
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
        </div>
        <Button type="submit" loading={loading}>
          Save profile
        </Button>
      </form>

      <div className="panel space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-[family-name:var(--font-display)] text-lg font-semibold">
              Feature access
            </h2>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              Optional modules managed only by platform super admin.
            </p>
          </div>
          <span
            className={
              posEnabled
                ? "rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold uppercase text-emerald-700"
                : "rounded-full bg-[var(--surface-2)] px-2.5 py-1 text-xs font-semibold uppercase text-[var(--muted)]"
            }
          >
            {posEnabled ? "POS Enabled" : "POS Disabled"}
          </span>
        </div>

        <label className="flex items-start justify-between gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3.5 text-sm cursor-pointer">
          <div>
            <p className="font-medium text-[var(--ink)]">
              Retail POS counter (Direct paid billing)
            </p>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              Allows this user to open the Retail POS counter screen under Sales
              for barcode / quick item billing, cash change calculation, and
              instant 80mm thermal receipts.
            </p>
          </div>
          <input
            type="checkbox"
            className="mt-1 h-4 w-4 shrink-0 accent-[var(--brand)]"
            checked={posEnabled}
            disabled={loading}
            onChange={(e) => void togglePosAccess(e.target.checked)}
          />
        </label>

        <label className="flex items-start justify-between gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3.5 text-sm cursor-pointer">
          <div>
            <p className="font-medium text-[var(--ink)]">
              Pesticide / Agro module (Ingredients &amp; Crop Types)
            </p>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              Enables the Ingredients master page, multi-ingredient &amp; crop
              type selection on products, formulation/dose per acre, and
              searching products by active ingredient in sales.
            </p>
          </div>
          <input
            type="checkbox"
            className="mt-1 h-4 w-4 shrink-0 accent-[var(--brand)]"
            checked={pesticideEnabled}
            disabled={loading}
            onChange={(e) => void togglePesticideAccess(e.target.checked)}
          />
        </label>

        <label className="flex items-start justify-between gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3.5 text-sm cursor-pointer">
          <div>
            <p className="font-medium text-[var(--ink)]">
              Customer Crops &amp; Crop Receivables
            </p>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              Enables multi-crop, harvest season (Rabi/Kharif), and land acreage
              on Customers, plus Crop filter, search, and crop-wise due summary
              in Customer Receivables.
            </p>
          </div>
          <input
            type="checkbox"
            className="mt-1 h-4 w-4 shrink-0 accent-[var(--brand)]"
            checked={customerCropsEnabled}
            disabled={loading}
            onChange={(e) => void toggleCustomerCropsAccess(e.target.checked)}
          />
        </label>

        <label className="flex items-start justify-between gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3.5 text-sm cursor-pointer">
          <div>
            <p className="font-medium text-[var(--ink)]">
              Bulk Import (Products, Customers &amp; Companies)
            </p>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              Allows this user login to see and execute CSV/Excel bulk imports
              on Products, Customers, and Stock Companies. Hidden and blocked at
              the API level when disabled.
            </p>
          </div>
          <input
            type="checkbox"
            className="mt-1 h-4 w-4 shrink-0 accent-[var(--brand)]"
            checked={importEnabled}
            disabled={loading}
            onChange={(e) => void toggleImportAccess(e.target.checked)}
          />
        </label>

        <label className="flex items-start justify-between gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3.5 text-sm cursor-pointer">
          <div>
            <p className="font-medium text-[var(--ink)]">
              Carton Trade Invoice Format (CTN + T.O % + D.M Less + Freight)
            </p>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              Exceptional format: shows CTN &amp; QTY (PC) together, CTN Amount,
              T.O %, compounded Trade Less %, D.M Less, Freight, and Customer
              Incentive.
            </p>
          </div>
          <input
            type="checkbox"
            className="mt-1 h-4 w-4 shrink-0 accent-[var(--brand)]"
            checked={cartonTradeFormatEnabled}
            disabled={loading}
            onChange={(e) => void toggleCartonTradeFormatAccess(e.target.checked)}
          />
        </label>
      </div>

      <form onSubmit={resetPassword} className="panel space-y-3 p-5">
        <h2 className="font-[family-name:var(--font-display)] text-lg font-semibold">
          Reset password
        </h2>
        <div>
          <Label>New temporary password</Label>
          <Input
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            minLength={8}
            required
          />
        </div>
        <Button type="submit" loading={loading}>
          Set password
        </Button>
        {shownPassword ? (
          <CredentialBlock email={client.email} password={shownPassword} />
        ) : null}
      </form>

      <div className="panel space-y-4 p-5">
        <h2 className="font-[family-name:var(--font-display)] text-lg font-semibold">
          Company access
        </h2>
        <div className="space-y-2">
          {client.companies.length ? (
            client.companies.map((c) => {
              const match = companies.find((row) => row.id === c.id);
              const companyImp =
                companyImportOverrides[c.id] ??
                Boolean(c.import_enabled ?? match?.import_enabled);
              const companyFmt =
                companyFormatOverrides[c.id] ??
                Boolean(
                  c.carton_trade_format_enabled ??
                    match?.carton_trade_format_enabled,
                );
              return (
                <div
                  key={c.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] px-3 py-2 text-sm"
                >
                  <div>
                    <p className="font-medium">{c.name}</p>
                    <p className="text-xs text-[var(--muted)]">
                      {match ? `${organizationName(match)} · ` : ""}
                      {ROLE_LABELS[c.role]} · {c.is_active ? "Active" : "Disabled"}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-2.5 py-1 text-xs font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        className="h-3.5 w-3.5 accent-[var(--brand)]"
                        checked={companyImp}
                        disabled={loading}
                        onChange={(e) =>
                          void toggleCompanyImportAccess(c.id, e.target.checked)
                        }
                      />
                      <span>Company Import</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-2.5 py-1 text-xs font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        className="h-3.5 w-3.5 accent-[var(--brand)]"
                        checked={companyFmt}
                        disabled={loading}
                        onChange={(e) =>
                          void toggleCompanyFormatAccess(c.id, e.target.checked)
                        }
                      />
                      <span>Carton Trade Format</span>
                    </label>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="text-rose-600 hover:text-rose-700"
                      loading={loading}
                      onClick={() => void detachCompany(c.id)}
                    >
                      Remove
                    </Button>
                  </div>
                </div>
              );
            })
          ) : (
            <p className="text-sm text-[var(--muted)]">No companies assigned.</p>
          )}
        </div>

        <form onSubmit={attachCompany} className="grid gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <Label>Add company</Label>
            <Select
              value={companyId}
              onChange={(e) => setCompanyId(e.target.value)}
              required
            >
              <option value="">Select company</option>
              {available.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} — {organizationName(c)}
                </option>
              ))}
            </Select>
            <p className="mt-1 text-[11px] text-[var(--muted)]">
              {available.length
                ? "Search matches the company and its group. Companies already on this login stay off this list."
                : "No other company is left to add. Create one under Companies first."}
            </p>
          </div>
          <div>
            <Label>Role</Label>
            <Select
              value={role}
              onChange={(e) => setRole(e.target.value as AppRole)}
            >
              {ATTACH_ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </Select>
          </div>
          <div className="sm:col-span-3 flex flex-wrap gap-2">
            <Button type="submit" loading={loading} disabled={!companyId}>
              Attach company
            </Button>
            {sameOrgGroups.map((b) => (
              <Button
                key={b.organizationId}
                type="button"
                variant="secondary"
                loading={loading}
                onClick={() => void attachMany(b.companies.map((c) => c.id))}
              >
                Attach {b.companies.length} other {b.organizationName}{" "}
                {b.companies.length === 1 ? "company" : "companies"}
              </Button>
            ))}
          </div>
        </form>
      </div>
    </div>
  );
}
