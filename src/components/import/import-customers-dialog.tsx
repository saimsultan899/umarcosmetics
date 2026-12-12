"use client";

import { Button } from "@/components/ui/button";
import { useCreateDialogClose } from "@/components/ui/create-dialog";
import { Label } from "@/components/ui/label";
import { createClient } from "@/lib/supabase/client";
import { Download, Upload, CheckCircle2, XCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useRef } from "react";
import * as XLSX from "xlsx";

type ImportRow = {
  rowNumber: number;
  code: string;
  name: string;
  city: string;
  sector: string;
  phone: string;
  mobile: string;
  address: string;
  contactPerson: string;
  openingBalance: string;
  creditLimit: string;
  status: "pending" | "success" | "error";
  errorMessage?: string;
  partyId?: string; // For update mode
  currentName?: string; // For update mode
};

export function ImportCustomersDialog({
  companyId,
  organizationId,
  onDone,
}: {
  companyId: string;
  organizationId: string;
  onDone?: () => void;
}) {
  const router = useRouter();
  const closeDialog = useCreateDialogClose();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [file, setFile] = useState<File | null>(null);
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<"upload" | "preview" | "complete">("upload");
  const [importMode, setImportMode] = useState<"new" | "update">("new");

  function downloadTemplate() {
    const template = [
      {
        name: "ABC Store",
        code: "CUST001",
        city: "Karachi",
        sector: "Saddar",
        phone: "021-1234567",
        mobile: "0300-1234567",
        address: "Shop #12, Main Market",
        contactPerson: "Ahmed Ali",
        openingBalance: "0",
        creditLimit: "50000",
      },
      {
        name: "XYZ Traders",
        code: "CUST002",
        city: "Lahore",
        sector: "Gulberg",
        phone: "042-9876543",
        mobile: "0301-9876543",
        address: "Plaza 5, Commercial Area",
        contactPerson: "Hassan Khan",
        openingBalance: "5000",
        creditLimit: "100000",
      },
    ];

    const ws = XLSX.utils.json_to_sheet(template);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Customers");

    ws["!cols"] = [
      { wch: 25 }, // name
      { wch: 12 }, // code
      { wch: 15 }, // city
      { wch: 15 }, // sector
      { wch: 15 }, // phone
      { wch: 15 }, // mobile
      { wch: 30 }, // address
      { wch: 20 }, // contactPerson
      { wch: 15 }, // openingBalance
      { wch: 15 }, // creditLimit
    ];

    XLSX.writeFile(wb, "customers-import-template.xlsx");
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const selectedFile = e.target.files?.[0];
    if (!selectedFile) return;

    const fileExt = selectedFile.name.split(".").pop()?.toLowerCase();
    if (!["csv", "xlsx", "xls"].includes(fileExt || "")) {
      setError("Please upload a CSV or Excel file (.csv, .xlsx, .xls)");
      return;
    }

    setFile(selectedFile);
    setError(null);
  }

  async function parseFile() {
    if (!file) {
      setError("Please upload a file.");
      return;
    }

    setLoading(true);
    setError(null);

    const supabase = createClient();

    try {
      const data = await file.arrayBuffer();
      const workbook = XLSX.read(data, { type: "array" });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const jsonData = XLSX.utils.sheet_to_json<Record<string, any>>(firstSheet);

      if (!jsonData.length) {
        setError("The file is empty. Please upload a file with customer data.");
        setLoading(false);
        return;
      }

      // If update mode, fetch existing customers first
      let existingCustomersMap = new Map<string, { id: string; name: string; code: string }>();

      if (importMode === "update") {
        const { data: existingCustomers } = await supabase
          .from("parties")
          .select("id, party_code, name_en")
          .eq("company_id", companyId)
          .eq("party_subtype", "customer");

        if (existingCustomers) {
          existingCustomers.forEach((p: any) => {
            const codeKey = `code:${p.party_code.toLowerCase()}`;
            const nameKey = `name:${p.name_en.toLowerCase()}`;
            const data = { id: p.id, name: p.name_en, code: p.party_code };
            existingCustomersMap.set(codeKey, data);
            existingCustomersMap.set(nameKey, data);
          });
        }
      }

      const parsedRows: ImportRow[] = jsonData.map((row, index) => {
        const name = String(row.name || row.Name || "").trim();
        const code = String(row.code || row.Code || "").trim();
        const city = String(row.city || row.City || "").trim();
        const sector = String(row.sector || row.Sector || row.route || row.Route || "").trim();
        const phone = String(row.phone || row.Phone || "").trim();
        const mobile = String(row.mobile || row.Mobile || "").trim();
        const address = String(row.address || row.Address || "").trim();
        const contactPerson = String(row.contactPerson || row.ContactPerson || row.contact_person || "").trim();
        const openingBalance = String(row.openingBalance || row.OpeningBalance || row.opening_balance || "0").trim();
        const creditLimit = String(row.creditLimit || row.CreditLimit || row.credit_limit || "0").trim();

        let errorMessage: string | undefined;
        let partyId: string | undefined;
        let currentName: string | undefined;

        if (!name) {
          errorMessage = "Customer name is required";
        } else if (importMode === "update") {
          // In update mode, try to find existing customer
          let existing = null;

          if (code) {
            existing = existingCustomersMap.get(`code:${code.toLowerCase()}`);
          }

          if (!existing && name) {
            existing = existingCustomersMap.get(`name:${name.toLowerCase()}`);
          }

          if (existing) {
            partyId = existing.id;
            currentName = existing.name;
          } else {
            errorMessage = code
              ? `Customer "${code}" or "${name}" not found in database`
              : `Customer "${name}" not found in database`;
          }
        }

        return {
          rowNumber: index + 2,
          name,
          code,
          city,
          sector,
          phone,
          mobile,
          address,
          contactPerson,
          openingBalance,
          creditLimit,
          partyId,
          currentName,
          status: errorMessage ? "error" : "pending",
          errorMessage,
        };
      });

      // Check for duplicate codes (only for provided codes in new mode)
      if (importMode === "new") {
        const codeMap = new Map<string, number>();
        parsedRows.forEach((row) => {
          if (row.code) {
            const lowerCode = row.code.toLowerCase();
            codeMap.set(lowerCode, (codeMap.get(lowerCode) || 0) + 1);
          }
        });

        parsedRows.forEach((row) => {
          if (row.code && codeMap.get(row.code.toLowerCase())! > 1 && row.status === "pending") {
            row.status = "error";
            row.errorMessage = "Duplicate customer code in file";
          }
        });
      }

      setRows(parsedRows);
      setStep("preview");
    } catch (err) {
      setError(
        err instanceof Error
          ? `Failed to parse file: ${err.message}`
          : "Failed to parse file. Please check the format.",
      );
    } finally {
      setLoading(false);
    }
  }

  async function importCustomers() {
    const validRows = rows.filter((r) => r.status === "pending");
    if (!validRows.length) {
      setError("No valid rows to import.");
      return;
    }

    setImporting(true);
    setError(null);

    const supabase = createClient();
    let successCount = 0;
    let errorCount = 0;

    if (importMode === "update") {
      // Update mode - update existing customers
      for (const row of validRows) {
        try {
          if (!row.partyId) {
            row.status = "error";
            row.errorMessage = "Missing customer ID";
            errorCount++;
            continue;
          }

          const updateData: any = {
            name_en: row.name,
          };

          if (row.city) updateData.city = row.city;
          if (row.sector) updateData.route = row.sector;
          if (row.phone) updateData.phone = row.phone;
          if (row.mobile) updateData.mobile = row.mobile;
          if (row.address) updateData.address = row.address;
          if (row.contactPerson) updateData.contact_person = row.contactPerson;
          if (row.openingBalance) updateData.opening_balance = parseFloat(row.openingBalance) || 0;
          if (row.creditLimit) updateData.credit_limit = parseFloat(row.creditLimit) || 0;

          const { error: updateError } = await supabase
            .from("parties")
            .update(updateData)
            .eq("id", row.partyId);

          if (updateError) {
            row.status = "error";
            row.errorMessage = updateError.message;
            errorCount++;
          } else {
            row.status = "success";
            successCount++;
          }
        } catch (err) {
          row.status = "error";
          row.errorMessage = err instanceof Error ? err.message : "Unknown error occurred";
          errorCount++;
        }

        setRows([...rows]);
      }
    } else {
      // Insert mode - create new customers
      const { data: existingCustomers } = await supabase
        .from("parties")
        .select("party_code")
        .eq("company_id", companyId);

      const existingCodes = new Set(
        (existingCustomers || []).map((p) => p.party_code.toLowerCase()),
      );

      for (const row of validRows) {
        try {
          // Auto-generate code if missing
          let customerCode = row.code;
          if (!customerCode) {
            const { count } = await supabase
              .from("parties")
              .select("*", { count: "exact", head: true })
              .eq("company_id", companyId)
              .eq("party_subtype", "customer");

            const nextNumber = (count || 0) + 1;
            customerCode = `CUST${String(nextNumber).padStart(4, "0")}`;

            const { data: existing } = await supabase
              .from("parties")
              .select("party_code")
              .eq("company_id", companyId)
              .eq("party_code", customerCode)
              .single();

            if (existing) {
              customerCode = `CUST${String(nextNumber).padStart(4, "0")}_${Date.now()}`;
            }
          }

          if (existingCodes.has(customerCode.toLowerCase())) {
            row.status = "error";
            row.errorMessage = "Customer code already exists";
            errorCount++;
            continue;
          }

          const { error: insertError } = await supabase
            .from("parties")
            .insert({
              organization_id: organizationId,
              company_id: companyId,
              party_code: customerCode,
              name_en: row.name,
              party_type: "PARTY",
              party_subtype: "customer",
              city: row.city || null,
              route: row.sector || null,
              phone: row.phone || null,
              mobile: row.mobile || null,
              address: row.address || null,
              contact_person: row.contactPerson || null,
              opening_balance: parseFloat(row.openingBalance) || 0,
              credit_limit: parseFloat(row.creditLimit) || 0,
              is_active: true,
            });

          if (insertError) {
            row.status = "error";
            row.errorMessage = insertError.message;
            errorCount++;
          } else {
            row.status = "success";
            row.code = customerCode;
            successCount++;
            existingCodes.add(customerCode.toLowerCase());
          }
        } catch (err) {
          row.status = "error";
          row.errorMessage = err instanceof Error ? err.message : "Unknown error occurred";
          errorCount++;
        }

        setRows([...rows]);
      }
    }

    setImporting(false);
    setStep("complete");

    if (successCount > 0) {
      router.refresh();
    }
  }

  function resetImport() {
    setFile(null);
    setRows([]);
    setStep("upload");
    setError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  const successCount = rows.filter((r) => r.status === "success").length;
  const errorCount = rows.filter((r) => r.status === "error").length;
  const pendingCount = rows.filter((r) => r.status === "pending").length;

  return (
    <div className="space-y-4">
      {step === "upload" && (
        <>
          <div className="space-y-3">
            <Label>Import mode</Label>
            <div className="flex gap-4">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="importMode"
                  value="new"
                  checked={importMode === "new"}
                  onChange={(e) => setImportMode(e.target.value as "new" | "update")}
                  className="h-4 w-4"
                />
                <span className="text-sm">Add new customers</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="importMode"
                  value="update"
                  checked={importMode === "update"}
                  onChange={(e) => setImportMode(e.target.value as "new" | "update")}
                  className="h-4 w-4"
                />
                <span className="text-sm">Update existing customers</span>
              </label>
            </div>
            {importMode === "update" && (
              <p className="text-xs text-amber-700 bg-amber-50 rounded px-2 py-1">
                Update mode: File must have <strong>name</strong> (or code). Will update customer details.
              </p>
            )}
          </div>

          <div>
            <Label>Upload file</Label>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.xlsx,.xls"
              onChange={handleFileChange}
              className="mt-1 block w-full text-sm text-[var(--ink)]
                file:mr-4 file:rounded-lg file:border-0
                file:bg-[var(--brand)] file:px-4 file:py-2
                file:text-sm file:font-semibold file:text-white
                hover:file:bg-[var(--brand-hover)]"
            />
            <p className="mt-1 text-xs text-[var(--muted)]">
              CSV or Excel (.csv, .xlsx, .xls)
            </p>
          </div>

          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="flex items-start gap-3">
              <Download className="h-5 w-5 flex-shrink-0 text-[var(--brand)]" />
              <div>
                <p className="text-sm font-medium">Need a template?</p>
                <p className="mt-1 text-xs text-[var(--muted)]">
                  Download Excel template with example data
                </p>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={downloadTemplate}
                  className="mt-2"
                >
                  <Download className="h-4 w-4" />
                  Download template
                </Button>
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-blue-200 bg-blue-50 p-3">
            <p className="text-xs font-medium text-blue-900">Required columns:</p>
            <p className="mt-1 text-xs text-blue-800">
              • <strong>name</strong> {importMode === "update" && "(or code)"}
            </p>
            {importMode === "new" && (
              <>
                <p className="mt-2 text-xs font-medium text-blue-900">Optional columns:</p>
                <p className="mt-1 text-xs text-blue-700">
                  code, city, sector, phone, mobile, address, contactPerson, openingBalance, creditLimit
                </p>
              </>
            )}
          </div>

          {error && (
            <div className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {error}
            </div>
          )}

          <div className="flex gap-2">
            <Button
              type="button"
              onClick={parseFile}
              loading={loading}
              disabled={!file}
            >
              <Upload className="h-4 w-4" />
              {loading ? "Parsing..." : "Parse and preview"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                closeDialog?.();
                onDone?.();
              }}
            >
              Cancel
            </Button>
          </div>
        </>
      )}

      {step === "preview" && (
        <>
          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
            <h3 className="font-semibold">Import summary</h3>
            <div className="mt-2 flex gap-6 text-sm">
              <span>
                Total rows: <strong>{rows.length}</strong>
              </span>
              <span className="text-emerald-700">
                Valid: <strong>{pendingCount}</strong>
              </span>
              <span className="text-rose-700">
                Errors: <strong>{errorCount}</strong>
              </span>
            </div>
          </div>

          <div className="max-h-96 overflow-auto rounded-lg border border-[var(--border)]">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-[var(--surface)] text-xs font-semibold uppercase text-[var(--muted)]">
                <tr>
                  <th className="border-b border-[var(--border)] px-3 py-2 text-left">Row</th>
                  <th className="border-b border-[var(--border)] px-3 py-2 text-left">Name</th>
                  <th className="border-b border-[var(--border)] px-3 py-2 text-left">Code</th>
                  <th className="border-b border-[var(--border)] px-3 py-2 text-left">City / Sector</th>
                  <th className="border-b border-[var(--border)] px-3 py-2 text-left">Phone</th>
                  <th className="border-b border-[var(--border)] px-3 py-2 text-left">Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, idx) => (
                  <tr
                    key={idx}
                    className={
                      row.status === "error"
                        ? "bg-rose-50"
                        : idx % 2 === 0
                          ? "bg-white"
                          : "bg-[var(--surface)]"
                    }
                  >
                    <td className="border-b border-[var(--border)] px-3 py-2">
                      {row.rowNumber}
                    </td>
                    <td className="border-b border-[var(--border)] px-3 py-2 font-medium">
                      {row.name || <span className="text-[var(--muted)]">—</span>}
                    </td>
                    <td className="border-b border-[var(--border)] px-3 py-2">
                      {row.code || <span className="text-xs text-[var(--muted)]">(auto)</span>}
                    </td>
                    <td className="border-b border-[var(--border)] px-3 py-2 text-xs">
                      {[row.city, row.sector].filter(Boolean).join(" · ") || "—"}
                    </td>
                    <td className="border-b border-[var(--border)] px-3 py-2 text-xs">
                      {row.mobile || row.phone || "—"}
                    </td>
                    <td className="border-b border-[var(--border)] px-3 py-2">
                      {row.status === "pending" && (
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <CheckCircle2 className="h-4 w-4" />
                          Ready
                        </span>
                      )}
                      {row.status === "error" && (
                        <div>
                          <span className="inline-flex items-center gap-1 text-rose-700">
                            <XCircle className="h-4 w-4" />
                            Error
                          </span>
                          {row.errorMessage && (
                            <p className="mt-1 text-xs text-rose-600">
                              {row.errorMessage}
                            </p>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {error && (
            <div className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {error}
            </div>
          )}

          <div className="flex gap-2">
            <Button
              type="button"
              onClick={importCustomers}
              loading={importing}
              disabled={pendingCount === 0}
            >
              {importing
                ? `${importMode === "update" ? "Updating" : "Importing"}... (${successCount}/${pendingCount})`
                : importMode === "update"
                  ? `Update ${pendingCount} customers`
                  : `Import ${pendingCount} customers`}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={resetImport}
              disabled={importing}
            >
              Cancel
            </Button>
          </div>
        </>
      )}

      {step === "complete" && (
        <>
          <div className="rounded-lg border border-[var(--border)] bg-white p-6 text-center">
            {successCount > 0 && errorCount === 0 && (
              <div className="space-y-3">
                <div className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100">
                  <CheckCircle2 className="h-8 w-8 text-emerald-600" />
                </div>
                <h3 className="text-lg font-semibold text-emerald-900">
                  Import successful!
                </h3>
                <p className="text-sm text-[var(--muted)]">
                  {successCount} {successCount === 1 ? "customer" : "customers"}{" "}
                  {importMode === "update" ? "updated" : "imported"} successfully.
                </p>
              </div>
            )}

            {successCount > 0 && errorCount > 0 && (
              <div className="space-y-3">
                <div className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-amber-100">
                  <CheckCircle2 className="h-8 w-8 text-amber-600" />
                </div>
                <h3 className="text-lg font-semibold text-amber-900">
                  Partial import completed
                </h3>
                <p className="text-sm text-[var(--muted)]">
                  {successCount} {successCount === 1 ? "customer" : "customers"}{" "}
                  {importMode === "update" ? "updated" : "imported"}. {errorCount} failed.
                </p>
              </div>
            )}

            {successCount === 0 && errorCount > 0 && (
              <div className="space-y-3">
                <div className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-rose-100">
                  <XCircle className="h-8 w-8 text-rose-600" />
                </div>
                <h3 className="text-lg font-semibold text-rose-900">
                  Import failed
                </h3>
                <p className="text-sm text-[var(--muted)]">
                  All {errorCount} {errorCount === 1 ? "customer" : "customers"}{" "}
                  failed to {importMode === "update" ? "update" : "import"}.
                </p>
              </div>
            )}
          </div>

          {errorCount > 0 && (
            <div className="max-h-64 overflow-auto rounded-lg border border-rose-200 bg-rose-50 p-4">
              <h4 className="font-semibold text-rose-900">Errors:</h4>
              <ul className="mt-2 space-y-1 text-sm text-rose-800">
                {rows
                  .filter((r) => r.status === "error")
                  .map((row, idx) => (
                    <li key={idx}>
                      Row {row.rowNumber}: {row.code || "(no code)"} - {row.name || "(no name)"} —{" "}
                      {row.errorMessage}
                    </li>
                  ))}
              </ul>
            </div>
          )}

          <div className="flex gap-2">
            <Button
              type="button"
              onClick={() => {
                resetImport();
                onDone?.();
                closeDialog?.();
                router.refresh();
              }}
            >
              Done
            </Button>
            {errorCount > 0 && (
              <Button type="button" variant="ghost" onClick={resetImport}>
                Import another file
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
