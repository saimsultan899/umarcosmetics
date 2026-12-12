"use client";

import { Button } from "@/components/ui/button";
import { useCreateDialogClose } from "@/components/ui/create-dialog";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { createClient } from "@/lib/supabase/client";
import type { Warehouse } from "@/lib/types/database";
import { Download, Upload, CheckCircle2, XCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useRef } from "react";
import * as XLSX from "xlsx";

type ImportRow = {
  rowNumber: number;
  code: string;
  name: string;
  company: string; // Warehouse name from file
  manufacturer: string;
  category: string;
  barcode: string;
  purchaseRate: string;
  retailRate: string;
  wholesaleRate: string;
  saleRate: string;
  packing: string;
  reorderLevel: string;
  openingQty: string;
  status: "pending" | "success" | "error";
  errorMessage?: string;
  warehouseId?: string; // Resolved warehouse ID
  productId?: string; // Existing product ID for update mode
  currentWarehouse?: string; // Current warehouse name for update mode
};

export function ImportProductsDialog({
  companyId,
  organizationId,
  warehouses,
  onDone,
}: {
  companyId: string;
  organizationId: string;
  warehouses: Warehouse[];
  onDone?: () => void;
}) {
  const router = useRouter();
  const closeDialog = useCreateDialogClose();
  const fileInputRef = useRef<HTMLInputElement>(null);
  
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id || "");
  const [applyToAllWarehouses, setApplyToAllWarehouses] = useState(false);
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
        name: "Example Product",
        company: warehouses[0]?.name || "Main Warehouse",
        code: "PROD001",
        manufacturer: "ABC Company",
        category: "Category A",
        barcode: "1234567890123",
        purchaseRate: "100",
        retailRate: "150",
        wholesaleRate: "120",
        saleRate: "130",
        packing: "24",
        reorderLevel: "10",
        openingQty: "0",
      },
      {
        name: "Another Product",
        company: warehouses[1]?.name || warehouses[0]?.name || "Main Warehouse",
        code: "PROD002",
        manufacturer: "XYZ Brand",
        category: "Category B",
        barcode: "9876543210987",
        purchaseRate: "200",
        retailRate: "300",
        wholesaleRate: "240",
        saleRate: "260",
        packing: "12",
        reorderLevel: "5",
        openingQty: "50",
      },
    ];

    const ws = XLSX.utils.json_to_sheet(template);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Products");

    ws["!cols"] = [
      { wch: 25 }, // name
      { wch: 20 }, // company
      { wch: 10 }, // code
      { wch: 20 }, // manufacturer
      { wch: 15 }, // category
      { wch: 15 }, // barcode
      { wch: 12 }, // purchaseRate
      { wch: 12 }, // retailRate
      { wch: 12 }, // wholesaleRate
      { wch: 12 }, // saleRate
      { wch: 10 }, // packing
      { wch: 12 }, // reorderLevel
      { wch: 12 }, // openingQty
    ];

    XLSX.writeFile(wb, "products-import-template.xlsx");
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
        setError("The file is empty. Please upload a file with product data.");
        setLoading(false);
        return;
      }

      // If update mode, fetch existing products first
      let existingProductsMap = new Map<string, { id: string; warehouseId: string; warehouseName: string; name: string }>();
      
      if (importMode === "update") {
        const { data: existingProducts } = await supabase
          .from("products")
          .select(`
            id,
            code,
            name_en,
            default_warehouse_id,
            warehouses:default_warehouse_id (
              id,
              name
            )
          `)
          .eq("company_id", companyId);

        if (existingProducts) {
          existingProducts.forEach((p: any) => {
            const codeKey = `code:${p.code.toLowerCase()}`;
            const nameKey = `name:${p.name_en.toLowerCase()}`;
            const data = {
              id: p.id,
              warehouseId: p.default_warehouse_id,
              warehouseName: p.warehouses?.name || "Unknown",
              name: p.name_en
            };
            existingProductsMap.set(codeKey, data);
            existingProductsMap.set(nameKey, data);
          });
        }
      }

      const parsedRows: ImportRow[] = jsonData.map((row, index) => {
        const name = String(row.name || row.Name || "").trim();
        const company = String(row.company || row.Company || "").trim();
        const code = String(row.code || row.Code || "").trim();
        const manufacturer = String(row.manufacturer || row.Manufacturer || "").trim();
        const category = String(row.category || row.Category || "").trim();
        const barcode = String(row.barcode || row.Barcode || "").trim();
        const purchaseRate = String(row.purchaseRate || row.PurchaseRate || row.purchase_rate || "0").trim();
        const retailRate = String(row.retailRate || row.RetailRate || row.retail_rate || "0").trim();
        const wholesaleRate = String(row.wholesaleRate || row.WholesaleRate || row.wholesale_rate || "0").trim();
        const saleRate = String(row.saleRate || row.SaleRate || row.sale_rate || "0").trim();
        const packing = String(row.packing || row.Packing || "1").trim();
        const reorderLevel = String(row.reorderLevel || row.ReorderLevel || row.reorder_level || "0").trim();
        const openingQty = String(row.openingQty || row.OpeningQty || row.opening_qty || "0").trim();

        let errorMessage: string | undefined;
        let resolvedWarehouseId: string | undefined;
        let productId: string | undefined;
        let currentWarehouse: string | undefined;

        if (!name) {
          errorMessage = "Product name is required";
        } else if (!company) {
          errorMessage = "Company/Warehouse name is required";
        } else {
          // Find warehouse by name
          const foundWarehouse = warehouses.find(
            (w) => w.name.toLowerCase() === company.toLowerCase()
          );
          console.log(`Row ${index + 2}: Product "${name}", Company "${company}", Found warehouse:`, foundWarehouse?.name, foundWarehouse?.id);
          if (!foundWarehouse) {
            errorMessage = `Company/Warehouse "${company}" not found. Available: ${warehouses.map(w => w.name).join(", ")}`;
          } else {
            resolvedWarehouseId = foundWarehouse.id;
            
            // In update mode, check if product exists
            if (importMode === "update") {
              let existing = null;
              
              // Try to find by code first
              if (code) {
                existing = existingProductsMap.get(`code:${code.toLowerCase()}`);
              }
              
              // If not found by code, try by name
              if (!existing && name) {
                existing = existingProductsMap.get(`name:${name.toLowerCase()}`);
              }
              
              if (existing) {
                productId = existing.id;
                currentWarehouse = existing.warehouseName;
                // Check if warehouse needs updating
                if (existing.warehouseId === foundWarehouse.id) {
                  errorMessage = `Already in ${company} - no change needed`;
                }
              } else {
                errorMessage = code 
                  ? `Product "${code}" or "${name}" not found in database`
                  : `Product "${name}" not found in database`;
              }
            }
          }
        }

        return {
          rowNumber: index + 2,
          name,
          company,
          code,
          manufacturer,
          category,
          barcode,
          purchaseRate,
          retailRate,
          wholesaleRate,
          saleRate,
          packing,
          reorderLevel,
          openingQty,
          warehouseId: resolvedWarehouseId,
          productId,
          currentWarehouse,
          status: errorMessage ? "error" : "pending",
          errorMessage,
        };
      });

      // Check for duplicate codes (only for provided codes)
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
          row.errorMessage = "Duplicate product code in file";
        }
      });

      // Check for duplicate barcodes
      const barcodeMap = new Map<string, number>();
      parsedRows.forEach((row) => {
        if (row.barcode) {
          const lowerBarcode = row.barcode.toLowerCase();
          barcodeMap.set(lowerBarcode, (barcodeMap.get(lowerBarcode) || 0) + 1);
        }
      });

      parsedRows.forEach((row) => {
        if (row.barcode && barcodeMap.get(row.barcode.toLowerCase())! > 1 && row.status === "pending") {
          row.status = "error";
          row.errorMessage = "Duplicate barcode in file";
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

  async function importProducts() {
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
      // Update mode - just update warehouse IDs
      for (const row of validRows) {
        try {
          if (!row.productId || !row.warehouseId) {
            row.status = "error";
            row.errorMessage = "Missing product ID or warehouse ID";
            errorCount++;
            continue;
          }

          console.log(`Updating product ${row.code}: ${row.name} to warehouse ${row.company} (${row.warehouseId})`);

          const { error: updateError } = await supabase
            .from("products")
            .update({ default_warehouse_id: row.warehouseId })
            .eq("id", row.productId);

          if (updateError) {
            console.error(`Update error for ${row.name}:`, updateError);
            row.status = "error";
            row.errorMessage = updateError.message;
            errorCount++;
          } else {
            console.log(`Successfully updated ${row.name} from ${row.currentWarehouse} to ${row.company}`);
            row.status = "success";
            successCount++;
          }
        } catch (err) {
          row.status = "error";
          row.errorMessage =
            err instanceof Error ? err.message : "Unknown error occurred";
          errorCount++;
        }

        setRows([...rows]);
      }
    } else {
      // Insert mode - create new products
      // Check existing products
    const { data: existingProducts } = await supabase
      .from("products")
      .select("code, barcode")
      .eq("company_id", companyId);

    const existingCodes = new Set(
      (existingProducts || []).map((p) => p.code.toLowerCase()),
    );
    const existingBarcodes = new Set(
      (existingProducts || [])
        .filter((p) => p.barcode)
        .map((p) => p.barcode!.toLowerCase()),
    );

    for (const row of validRows) {
      try {
        // Auto-generate code if missing
        let productCode = row.code;
        if (!productCode) {
          // Generate code like PROD001, PROD002, etc.
          const { count } = await supabase
            .from("products")
            .select("*", { count: "exact", head: true })
            .eq("company_id", companyId);
          
          const nextNumber = (count || 0) + 1;
          productCode = `PROD${String(nextNumber).padStart(4, "0")}`;
          
          // Check if this generated code exists
          const { data: existing } = await supabase
            .from("products")
            .select("code")
            .eq("company_id", companyId)
            .eq("code", productCode)
            .single();
          
          // If exists, try with timestamp
          if (existing) {
            productCode = `PROD${String(nextNumber).padStart(4, "0")}_${Date.now()}`;
          }
        }

        if (existingCodes.has(productCode.toLowerCase())) {
          row.status = "error";
          row.errorMessage = "Product code already exists";
          errorCount++;
          continue;
        }

        if (row.barcode && existingBarcodes.has(row.barcode.toLowerCase())) {
          row.status = "error";
          row.errorMessage = "Barcode already exists";
          errorCount++;
          continue;
        }

        // Log what we're about to insert for debugging
        console.log(`Importing product: ${row.name}, Company: ${row.company}, Warehouse ID: ${row.warehouseId}`);
        
        const { error: insertError, data: newProduct } = await supabase
          .from("products")
          .insert({
            organization_id: organizationId,
            company_id: companyId,
            code: productCode,
            name_en: row.name,
            manufacturer: row.manufacturer || null,
            category_group: row.category || null,
            barcode: row.barcode || null,
            default_warehouse_id: row.warehouseId!, // Use warehouse from file
            purchase_rate: parseFloat(row.purchaseRate) || 0,
            retail_rate: parseFloat(row.retailRate) || 0,
            wholesale_rate: parseFloat(row.wholesaleRate) || 0,
            sale_rate: parseFloat(row.saleRate) || 0,
            print_rate: parseFloat(row.saleRate) || 0,
            opening_rate: parseFloat(row.purchaseRate) || 0,
            packing: parseInt(row.packing) || 1,
            reorder_level: parseFloat(row.reorderLevel) || 0,
            opening_qty: parseFloat(row.openingQty) || 0,
            is_active: true,
          })
          .select("id, default_warehouse_id")
          .single();

        if (insertError) {
          console.error(`Insert error for ${row.name}:`, insertError);
          row.status = "error";
          row.errorMessage = insertError.message;
          errorCount++;
        } else {
          console.log(`Successfully inserted ${row.name}, saved warehouse ID: ${newProduct?.default_warehouse_id}`);
          row.status = "success";
          row.code = productCode; // Update row with generated code
          
          successCount++;
          existingCodes.add(productCode.toLowerCase());
          if (row.barcode) {
            existingBarcodes.add(row.barcode.toLowerCase());
          }
        }
      } catch (err) {
        row.status = "error";
        row.errorMessage =
          err instanceof Error ? err.message : "Unknown error occurred";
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
                <span className="text-sm">Add new products</span>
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
                <span className="text-sm">Update existing products (fix warehouses)</span>
              </label>
            </div>
            {importMode === "update" && (
              <p className="text-xs text-amber-700 bg-amber-50 rounded px-2 py-1">
                Update mode: File must have <strong>name</strong> (or code) and <strong>company</strong> columns. Will update warehouse assignments for existing products.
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
              {importMode === "update" ? (
                <>• <strong>name</strong> (or code) and <strong>company</strong></>
              ) : (
                <>• <strong>name</strong> and <strong>company</strong></>
              )}
            </p>
            {importMode === "new" && (
              <>
                <p className="mt-2 text-xs font-medium text-blue-900">Optional columns:</p>
                <p className="mt-1 text-xs text-blue-700">
                  code, manufacturer, category, barcode, rates, packing, etc.
                </p>
              </>
            )}
            <details className="mt-2">
              <summary className="cursor-pointer text-xs font-medium text-blue-900">
                Available warehouses ({warehouses.length})
              </summary>
              <div className="mt-2 flex flex-wrap gap-1">
                {warehouses.map((w) => (
                  <span
                    key={w.id}
                    className="rounded bg-blue-100 px-2 py-0.5 text-xs text-blue-800"
                  >
                    {w.name}
                  </span>
                ))}
              </div>
            </details>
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
                  <th className="border-b border-[var(--border)] px-3 py-2 text-left">
                    Row
                  </th>
                  <th className="border-b border-[var(--border)] px-3 py-2 text-left">
                    Name
                  </th>
                  {importMode === "update" && (
                    <th className="border-b border-[var(--border)] px-3 py-2 text-left">
                      Current
                    </th>
                  )}
                  <th className="border-b border-[var(--border)] px-3 py-2 text-left">
                    {importMode === "update" ? "New Company" : "Company"}
                  </th>
                  <th className="border-b border-[var(--border)] px-3 py-2 text-left">
                    Code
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
                    {importMode === "update" && (
                      <td className="border-b border-[var(--border)] px-3 py-2 text-xs text-[var(--muted)]">
                        {row.currentWarehouse || "—"}
                      </td>
                    )}
                    <td className="border-b border-[var(--border)] px-3 py-2">
                      {row.company || <span className="text-[var(--muted)]">—</span>}
                    </td>
                    <td className="border-b border-[var(--border)] px-3 py-2">
                      {row.code || <span className="text-xs text-[var(--muted)]">(auto)</span>}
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
              onClick={importProducts}
              loading={importing}
              disabled={pendingCount === 0}
            >
              {importing
                ? `${importMode === "update" ? "Updating" : "Importing"}... (${successCount}/${pendingCount})`
                : importMode === "update"
                  ? `Update ${pendingCount} products`
                  : `Import ${pendingCount} products`}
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
                  {successCount} {successCount === 1 ? "product" : "products"}{" "}
                  imported successfully.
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
                  {successCount} {successCount === 1 ? "product" : "products"}{" "}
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
                  All {errorCount} {errorCount === 1 ? "product" : "products"}{" "}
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
                      Row {row.rowNumber}: {row.code} - {row.name || "(no name)"} —{" "}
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
