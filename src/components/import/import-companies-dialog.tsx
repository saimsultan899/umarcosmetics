"use client";

import { Button } from "@/components/ui/button";
import { useCreateDialogClose } from "@/components/ui/create-dialog";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { createClient } from "@/lib/supabase/client";
import type { Company, Organization } from "@/lib/types/database";
import { Download, Upload, AlertCircle, CheckCircle2, XCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { FormEvent, useState, useRef } from "react";
import * as XLSX from "xlsx";

type ImportRow = {
  rowNumber: number;
  name: string;
  code: string;
  city: string;
  address: string;
  phone: string;
  ntn: string;
  defaultWarehouse: string;
  status: "pending" | "success" | "error";
  errorMessage?: string;
};

export function ImportCompaniesDialog({
  organizations,
  onDone,
}: {
  organizations: Organization[];
  onDone?: () => void;
}) {
  const router = useRouter();
  const closeDialog = useCreateDialogClose();
  const fileInputRef = useRef<HTMLInputElement>(null);
  
  const [organizationId, setOrganizationId] = useState(
    organizations[0]?.id || "",
  );
  const [file, setFile] = useState<File | null>(null);
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<"upload" | "preview" | "complete">("upload");

  function downloadTemplate() {
    const template = [
      {
        name: "Example Company Name",
        code: "EXMPL",
        city: "Lahore",
        address: "123 Main Street, Block A",
        phone: "0300-1234567",
        ntn: "1234567-8",
        defaultWarehouse: "MAIN",
      },
      {
        name: "Another Company",
        code: "ANOTHR",
        city: "Karachi",
        address: "456 Business Avenue",
        phone: "0321-9876543",
        ntn: "9876543-2",
        defaultWarehouse: "WAREHOUSE1",
      },
    ];

    const ws = XLSX.utils.json_to_sheet(template);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Companies");

    // Set column widths
    ws["!cols"] = [
      { wch: 25 }, // name
      { wch: 10 }, // code
      { wch: 15 }, // city
      { wch: 30 }, // address
      { wch: 15 }, // phone
      { wch: 12 }, // ntn
      { wch: 18 }, // defaultWarehouse
    ];

    XLSX.writeFile(wb, "companies-import-template.xlsx");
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
    if (!file || !organizationId) {
      setError("Please select an organization and upload a file.");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const data = await file.arrayBuffer();
      const workbook = XLSX.read(data, { type: "array" });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const jsonData = XLSX.utils.sheet_to_json<Record<string, any>>(firstSheet);

      if (!jsonData.length) {
        setError("The file is empty. Please upload a file with company data.");
        setLoading(false);
        return;
      }

      // Parse and validate rows
      const parsedRows: ImportRow[] = jsonData.map((row, index) => {
        const name = String(row.name || "").trim();
        const code = String(row.code || "").trim();
        const city = String(row.city || "").trim();
        const address = String(row.address || "").trim();
        const phone = String(row.phone || "").trim();
        const ntn = String(row.ntn || "").trim();
        const defaultWarehouse = String(row.defaultWarehouse || "MAIN").trim();

        let errorMessage: string | undefined;
        if (!name) {
          errorMessage = "Company name is required";
        }

        return {
          rowNumber: index + 2, // +2 because Excel starts at 1 and has header row
          name,
          code,
          city,
          address,
          phone,
          ntn,
          defaultWarehouse,
          status: errorMessage ? "error" : "pending",
          errorMessage,
        };
      });

      // Check for duplicate names within the file
      const nameCount = new Map<string, number>();
      parsedRows.forEach((row) => {
        const lowerName = row.name.toLowerCase();
        nameCount.set(lowerName, (nameCount.get(lowerName) || 0) + 1);
      });

      parsedRows.forEach((row) => {
        if (nameCount.get(row.name.toLowerCase())! > 1 && row.status === "pending") {
          row.status = "error";
          row.errorMessage = "Duplicate company name in file";
        }
      });

      // Check for duplicate codes within the file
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
          row.errorMessage = "Duplicate company code in file";
        }
      });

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

  async function importCompanies() {
    if (!organizationId) {
      setError("Please select an organization.");
      return;
    }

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

    // Check existing companies in database
    const { data: existingCompanies } = await supabase
      .from("companies")
      .select("name, code")
      .eq("organization_id", organizationId);

    const existingNames = new Set(
      (existingCompanies || []).map((c) => c.name.toLowerCase()),
    );
    const existingCodes = new Set(
      (existingCompanies || [])
        .filter((c) => c.code)
        .map((c) => c.code!.toLowerCase()),
    );

    for (const row of validRows) {
      try {
        // Check for duplicates in database
        if (existingNames.has(row.name.toLowerCase())) {
          row.status = "error";
          row.errorMessage = "Company name already exists in database";
          errorCount++;
          continue;
        }

        if (row.code && existingCodes.has(row.code.toLowerCase())) {
          row.status = "error";
          row.errorMessage = "Company code already exists in database";
          errorCount++;
          continue;
        }

        const { error: rpcError } = await supabase.rpc("admin_create_company", {
          p_organization_id: organizationId,
          p_name: row.name,
          p_code: row.code || null,
          p_address: row.address || null,
          p_city: row.city || null,
          p_phone: row.phone || null,
          p_ntn: row.ntn || null,
          p_default_warehouse: row.defaultWarehouse || "MAIN",
          p_attach_caller: false,
        });

        if (rpcError) {
          row.status = "error";
          row.errorMessage = rpcError.message;
          errorCount++;
        } else {
          row.status = "success";
          successCount++;
          // Add to existing sets to prevent duplicates in same batch
          existingNames.add(row.name.toLowerCase());
          if (row.code) {
            existingCodes.add(row.code.toLowerCase());
          }
        }
      } catch (err) {
        row.status = "error";
        row.errorMessage =
          err instanceof Error ? err.message : "Unknown error occurred";
        errorCount++;
      }

      // Update state to show progress
      setRows([...rows]);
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
          <div>
            <Label>Organization</Label>
            <Select
              value={organizationId}
              onChange={(e) => setOrganizationId(e.target.value)}
              required
            >
              <option value="">Select organization</option>
              {organizations.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </Select>
            <p className="mt-1 text-xs text-[var(--muted)]">
              All imported companies will be created under this organization.
            </p>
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
              Accepts CSV or Excel files (.csv, .xlsx, .xls)
            </p>
          </div>

          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="flex items-start gap-3">
              <Download className="h-5 w-5 flex-shrink-0 text-[var(--brand)]" />
              <div>
                <p className="text-sm font-medium">Need a template?</p>
                <p className="mt-1 text-xs text-[var(--muted)]">
                  Download our Excel template with example data and proper column
                  headers.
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

          <div className="rounded-lg border border-blue-200 bg-blue-50 p-4">
            <p className="text-sm font-medium text-blue-900">
              File format:
            </p>
            <div className="mt-2 space-y-2 text-xs text-blue-800">
              <p>
                <strong>Required:</strong> Your file must have a <strong>name</strong> column.
              </p>
              <p>
                <strong>Optional columns</strong> (include only what you need):
              </p>
              <ul className="ml-4 mt-1 space-y-1">
                <li>• <strong>code</strong> — Company code</li>
                <li>• <strong>city</strong> — City</li>
                <li>• <strong>address</strong> — Full address</li>
                <li>• <strong>phone</strong> — Phone number</li>
                <li>• <strong>ntn</strong> — National Tax Number</li>
                <li>• <strong>defaultWarehouse</strong> — Warehouse name (defaults to "MAIN")</li>
              </ul>
              <p className="mt-2 font-medium">
                ✨ You can upload a file with just the <strong>name</strong> column, or include any combination of the optional columns above.
              </p>
            </div>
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
              disabled={!file || !organizationId}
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
                  <th className="border-b border-[var(--border)] px-3 py-2 text-left">
                    Row
                  </th>
                  <th className="border-b border-[var(--border)] px-3 py-2 text-left">
                    Name
                  </th>
                  <th className="border-b border-[var(--border)] px-3 py-2 text-left">
                    Code
                  </th>
                  <th className="border-b border-[var(--border)] px-3 py-2 text-left">
                    City
                  </th>
                  <th className="border-b border-[var(--border)] px-3 py-2 text-left">
                    Status
                  </th>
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
                      {row.code || <span className="text-[var(--muted)]">—</span>}
                    </td>
                    <td className="border-b border-[var(--border)] px-3 py-2">
                      {row.city || <span className="text-[var(--muted)]">—</span>}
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
              onClick={importCompanies}
              loading={importing}
              disabled={pendingCount === 0}
            >
              {importing
                ? `Importing... (${successCount}/${pendingCount})`
                : `Import ${pendingCount} companies`}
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
                  {successCount} {successCount === 1 ? "company" : "companies"}{" "}
                  imported successfully.
                </p>
              </div>
            )}

            {successCount > 0 && errorCount > 0 && (
              <div className="space-y-3">
                <div className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-amber-100">
                  <AlertCircle className="h-8 w-8 text-amber-600" />
                </div>
                <h3 className="text-lg font-semibold text-amber-900">
                  Partial import completed
                </h3>
                <p className="text-sm text-[var(--muted)]">
                  {successCount} {successCount === 1 ? "company" : "companies"}{" "}
                  imported. {errorCount} failed.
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
                  All {errorCount} {errorCount === 1 ? "company" : "companies"}{" "}
                  failed to import.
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
                      Row {row.rowNumber}: {row.name || "(no name)"} —{" "}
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
