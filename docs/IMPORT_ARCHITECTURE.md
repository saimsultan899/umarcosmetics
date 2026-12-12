# Company Import Feature - Technical Architecture

## System Overview

```
┌─────────────────────────────────────────────────────────────┐
│                     User Interface Layer                     │
│  ┌────────────────────────────────────────────────────────┐ │
│  │         CompaniesPanel Component                       │ │
│  │  ┌──────────────────────────────────────────────────┐ │ │
│  │  │  [Import companies] [New company]               │ │ │
│  │  └──────────────────────────────────────────────────┘ │ │
│  └────────────────────────────────────────────────────────┘ │
│                            │                                 │
│                            ▼                                 │
│  ┌────────────────────────────────────────────────────────┐ │
│  │       CreateDialogButton (Enhanced)                    │ │
│  │  - Custom icon support                                 │ │
│  │  - Multiple variants                                   │ │
│  │  - Dialog management                                   │ │
│  └────────────────────────────────────────────────────────┘ │
│                            │                                 │
│                            ▼                                 │
│  ┌────────────────────────────────────────────────────────┐ │
│  │       ImportCompaniesDialog Component                  │ │
│  │  ┌──────────────────────────────────────────────────┐ │ │
│  │  │  Step 1: Upload                                  │ │ │
│  │  │  - Organization selector                         │ │ │
│  │  │  - File upload input                             │ │ │
│  │  │  - Template download                             │ │ │
│  │  │  - Instructions                                  │ │ │
│  │  └──────────────────────────────────────────────────┘ │ │
│  │  ┌──────────────────────────────────────────────────┐ │ │
│  │  │  Step 2: Preview                                 │ │ │
│  │  │  - Validation results table                      │ │ │
│  │  │  - Summary statistics                            │ │ │
│  │  │  - Error details                                 │ │ │
│  │  └──────────────────────────────────────────────────┘ │ │
│  │  ┌──────────────────────────────────────────────────┐ │ │
│  │  │  Step 3: Complete                                │ │ │
│  │  │  - Success/failure summary                       │ │ │
│  │  │  - Error report                                  │ │ │
│  │  │  - Action buttons                                │ │ │
│  │  └──────────────────────────────────────────────────┘ │ │
│  └────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────┘
                            │
                            ▼
┌─────────────────────────────────────────────────────────────┐
│                   Processing Layer                           │
│  ┌────────────────────────────────────────────────────────┐ │
│  │          XLSX Library (xlsx npm package)               │ │
│  │  - File parsing (CSV, XLSX, XLS)                       │ │
│  │  - Array buffer processing                             │ │
│  │  - JSON conversion                                     │ │
│  │  - Template generation                                 │ │
│  └────────────────────────────────────────────────────────┘ │
│                            │                                 │
│                            ▼                                 │
│  ┌────────────────────────────────────────────────────────┐ │
│  │          Validation Engine                             │ │
│  │  Phase 1: File-Level                                   │ │
│  │  - Required field check                                │ │
│  │  - Duplicate detection (in file)                       │ │
│  │  - Format validation                                   │ │
│  │  - Data type coercion                                  │ │
│  │                                                         │ │
│  │  Phase 2: Database-Level                               │ │
│  │  - Existing record check                               │ │
│  │  - Organization scope validation                       │ │
│  │  - Constraint verification                             │ │
│  └────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────┘
                            │
                            ▼
┌─────────────────────────────────────────────────────────────┐
│                      Data Layer                              │
│  ┌────────────────────────────────────────────────────────┐ │
│  │          Supabase Client                               │ │
│  │  - Authentication                                       │ │
│  │  - RPC function calls                                  │ │
│  │  - Row Level Security                                  │ │
│  └────────────────────────────────────────────────────────┘ │
│                            │                                 │
│                            ▼                                 │
│  ┌────────────────────────────────────────────────────────┐ │
│  │          Database RPC Function                         │ │
│  │  admin_create_company(                                 │ │
│  │    p_organization_id,                                  │ │
│  │    p_name,                                             │ │
│  │    p_code,                                             │ │
│  │    p_address,                                          │ │
│  │    p_city,                                             │ │
│  │    p_phone,                                            │ │
│  │    p_ntn,                                              │ │
│  │    p_default_warehouse,                                │ │
│  │    p_attach_caller                                     │ │
│  │  )                                                      │ │
│  └────────────────────────────────────────────────────────┘ │
│                            │                                 │
│                            ▼                                 │
│  ┌────────────────────────────────────────────────────────┐ │
│  │          PostgreSQL Database                           │ │
│  │  Tables:                                                │ │
│  │  - companies                                            │ │
│  │  - warehouses                                           │ │
│  │  - company_members (future)                            │ │
│  │                                                         │ │
│  │  Constraints:                                           │ │
│  │  - Unique (organization_id, name)                      │ │
│  │  - Unique (organization_id, code) where code NOT NULL  │ │
│  └────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────┘
```

## Component Architecture

```
ImportCompaniesDialog
├── State Management
│   ├── organizationId: string
│   ├── file: File | null
│   ├── rows: ImportRow[]
│   ├── step: "upload" | "preview" | "complete"
│   ├── loading: boolean
│   ├── importing: boolean
│   └── error: string | null
│
├── File Operations
│   ├── handleFileChange()
│   ├── parseFile()
│   ├── downloadTemplate()
│   └── resetImport()
│
├── Validation
│   ├── validateRequiredFields()
│   ├── checkFileDuplicates()
│   └── checkDatabaseDuplicates()
│
├── Import Operations
│   ├── importCompanies()
│   └── createSingleCompany()
│
└── UI Rendering
    ├── renderUploadStep()
    ├── renderPreviewStep()
    └── renderCompleteStep()
```

## Data Flow

### Upload Flow
```
1. User selects file
   │
   ▼
2. File validated (type check)
   │
   ▼
3. Set file state
   │
   ▼
4. User clicks "Parse and preview"
   │
   ▼
5. Read file as ArrayBuffer
   │
   ▼
6. XLSX.read() converts to workbook
   │
   ▼
7. Extract first sheet
   │
   ▼
8. Convert sheet to JSON
   │
   ▼
9. Map to ImportRow[]
   │
   ▼
10. Phase 1 validation
    │
    ▼
11. Update rows state
    │
    ▼
12. Navigate to preview step
```

### Preview Flow
```
1. Display validation summary
   │
   ▼
2. Render rows table
   │
   ▼
3. Show error details
   │
   ▼
4. User clicks "Import X companies"
   │
   ▼
5. Filter valid rows
   │
   ▼
6. Query existing companies
   │
   ▼
7. Loop through valid rows
   │
   ├─► Phase 2 validation (database)
   │   │
   │   ├─► Pass: Call admin_create_company RPC
   │   │   │
   │   │   ├─► Success: Mark row as success
   │   │   └─► Error: Mark row as error
   │   │
   │   └─► Fail: Mark row as error
   │
   ▼
8. Update row status after each
   │
   ▼
9. Navigate to complete step
```

### Complete Flow
```
1. Calculate statistics
   │
   ├─► successCount
   ├─► errorCount
   └─► pendingCount
   │
   ▼
2. Render appropriate icon/message
   │
   ├─► All success → ✅ Green
   ├─► Partial → ⚠️ Yellow
   └─► All fail → ❌ Red
   │
   ▼
3. Display error details
   │
   ▼
4. User clicks "Done"
   │
   ▼
5. Refresh page (router.refresh())
   │
   ▼
6. Close dialog
```

## Type Definitions

```typescript
type ImportRow = {
  rowNumber: number;           // Excel row number (2+)
  name: string;                // Company name
  code: string;                // Company code
  city: string;                // City
  address: string;             // Full address
  phone: string;               // Phone number
  ntn: string;                 // Tax number
  defaultWarehouse: string;    // Warehouse name
  status: "pending" | "success" | "error";
  errorMessage?: string;       // Error details
};
```

## Validation Rules

### File-Level (Synchronous)

```typescript
// Rule 1: Required Fields
if (!row.name.trim()) {
  row.status = "error";
  row.errorMessage = "Company name is required";
}

// Rule 2: Duplicate Names in File
const nameCount = countOccurrences(rows, r => r.name.toLowerCase());
if (nameCount[row.name.toLowerCase()] > 1) {
  row.status = "error";
  row.errorMessage = "Duplicate company name in file";
}

// Rule 3: Duplicate Codes in File
const codeCount = countOccurrences(
  rows.filter(r => r.code), 
  r => r.code.toLowerCase()
);
if (row.code && codeCount[row.code.toLowerCase()] > 1) {
  row.status = "error";
  row.errorMessage = "Duplicate company code in file";
}
```

### Database-Level (Asynchronous)

```typescript
// Rule 4: Existing Company Name
const { data: existing } = await supabase
  .from("companies")
  .select("name")
  .eq("organization_id", organizationId)
  .ilike("name", row.name);

if (existing?.length) {
  row.status = "error";
  row.errorMessage = "Company name already exists in database";
}

// Rule 5: Existing Company Code
if (row.code) {
  const { data: existing } = await supabase
    .from("companies")
    .select("code")
    .eq("organization_id", organizationId)
    .ilike("code", row.code);

  if (existing?.length) {
    row.status = "error";
    row.errorMessage = "Company code already exists in database";
  }
}
```

## RPC Function Call

```typescript
const { error } = await supabase.rpc("admin_create_company", {
  p_organization_id: organizationId,
  p_name: row.name,
  p_code: row.code || null,
  p_address: row.address || null,
  p_city: row.city || null,
  p_phone: row.phone || null,
  p_ntn: row.ntn || null,
  p_default_warehouse: row.defaultWarehouse || "MAIN",
  p_attach_caller: false
});
```

## Template Generation

```typescript
function downloadTemplate() {
  // Define sample data
  const template = [
    {
      name: "Example Company Name",
      code: "EXMPL",
      city: "Lahore",
      address: "123 Main Street, Block A",
      phone: "0300-1234567",
      ntn: "1234567-8",
      defaultWarehouse: "MAIN"
    },
    // ... more examples
  ];

  // Convert to worksheet
  const ws = XLSX.utils.json_to_sheet(template);

  // Create workbook
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Companies");

  // Set column widths
  ws["!cols"] = [
    { wch: 25 },  // name
    { wch: 10 },  // code
    { wch: 15 },  // city
    // ... etc
  ];

  // Download
  XLSX.writeFile(wb, "companies-import-template.xlsx");
}
```

## Error Handling Strategy

```typescript
// File Parse Errors
try {
  const data = await file.arrayBuffer();
  const workbook = XLSX.read(data, { type: "array" });
  // ... continue
} catch (err) {
  setError(
    err instanceof Error
      ? `Failed to parse file: ${err.message}`
      : "Failed to parse file. Please check the format."
  );
}

// Import Errors (per row)
try {
  const { error: rpcError } = await supabase.rpc(...);
  if (rpcError) {
    row.status = "error";
    row.errorMessage = rpcError.message;
  } else {
    row.status = "success";
  }
} catch (err) {
  row.status = "error";
  row.errorMessage = 
    err instanceof Error 
      ? err.message 
      : "Unknown error occurred";
}
```

## Performance Optimizations

### Current Implementation
```typescript
// Sequential import (simple, reliable)
for (const row of validRows) {
  await createCompany(row);
  updateProgress();
}
```

### Future Optimization Options
```typescript
// Option 1: Batch RPC (if supported)
await supabase.rpc("admin_create_companies_batch", {
  p_companies: validRows.map(r => ({...}))
});

// Option 2: Parallel with rate limiting
const chunks = chunkArray(validRows, 5);
for (const chunk of chunks) {
  await Promise.all(
    chunk.map(row => createCompany(row))
  );
}

// Option 3: Web Worker for parsing
const worker = new Worker("./file-parser.js");
worker.postMessage({ file, type: "parse" });
```

## Security Considerations

### Access Control
- Only Super Admins can access the import feature
- RLS policies enforce organization_id isolation
- RPC function validates caller permissions

### Data Validation
- All input is sanitized (trim, coerce types)
- SQL injection prevented by parameterized queries
- XSS prevented by React's default escaping
- File size limits (browser enforced)

### Audit Trail
- Each company creation logged by RPC
- Failed attempts captured in error messages
- Import summary available in results

## Integration Points

### Existing System
```
ImportCompaniesDialog
  → Uses: Supabase Client
  → Uses: XLSX library
  → Calls: admin_create_company RPC
  → Updates: companies table
  → Creates: warehouses table records
```

### Future Extensions
```
Similar pattern can be applied to:
  → ImportProductsDialog
  → ImportPartiesDialog
  → ImportWarehousesDialog
  → ImportUsersDialog
```

## Deployment Checklist

- [x] TypeScript compilation successful
- [x] No runtime errors
- [x] Build succeeds
- [x] Dependencies installed (xlsx)
- [x] RPC function exists in database
- [x] RLS policies configured
- [x] Documentation complete
- [x] Sample files provided
- [ ] Manual testing complete
- [ ] User acceptance testing
- [ ] Production deployment

---

**Architecture Version:** 1.0  
**Last Updated:** January 2025  
**Technology Stack:** React 19, Next.js 16, TypeScript 5, Supabase, XLSX
