# Company Import Feature - User Guide

## Overview

The Company Import feature allows Super Admins to bulk import multiple companies from CSV or Excel files. This is especially useful for:

- Initial system setup with multiple companies
- Migrating from legacy systems
- Setting up multiple branch offices at once
- Testing with sample data

## Accessing the Import Feature

1. Log in as a **Super Admin**
2. Navigate to **Super Admin → Companies**
3. Click the **"Import companies"** button (next to "New company")

## File Format Requirements

### Supported File Types

- Excel files (`.xlsx`, `.xls`)
- CSV files (`.csv`)

### Required Columns

The import file must contain the following columns (column names are case-sensitive):

| Column Name | Required | Description | Example |
|-------------|----------|-------------|---------|
| `name` | **Yes** | Company name (must be unique) | "Umar Cosmetic" |
| `code` | No | Short company code | "UMAR" |
| `city` | No | Company city | "Layyah" |
| `address` | No | Full company address | "Lalli Lale Road, Layyah" |
| `phone` | No | Contact phone number | "0300-1234567" |
| `ntn` | No | National Tax Number | "1234567-8" |
| `defaultWarehouse` | No | Default warehouse name (defaults to "MAIN") | "WAREHOUSE1" |

### Sample Template

Download the Excel template directly from the import dialog by clicking **"Download template"**. The template includes:

- Pre-formatted column headers
- Two example rows with sample data
- Proper column widths for easy editing

## Step-by-Step Import Process

### Step 1: Prepare Your File

1. Download the template or create your own file with the required columns
2. Fill in company data:
   - **Required**: Company name for each row
   - **Optional**: All other fields (can be left empty)
3. Save the file as Excel (.xlsx) or CSV

**Tips:**
- Ensure company names are unique within the file
- If using codes, make sure they're also unique
- Remove any duplicate rows
- Use consistent formatting (especially for phone numbers and NTN)

### Step 2: Upload and Preview

1. Select the **Organization** where companies will be created
2. Click **"Choose File"** and select your prepared file
3. Click **"Parse and preview"**

The system will:
- Parse all rows from the file
- Validate each row for required fields
- Check for duplicate names/codes within the file
- Display a preview table with validation status

### Step 3: Review Validation Results

The preview shows:

| Status | Icon | Meaning |
|--------|------|---------|
| ✅ Ready | Green checkmark | Row is valid and ready to import |
| ❌ Error | Red X | Row has validation errors |

**Common validation errors:**
- "Company name is required" - Name field is empty
- "Duplicate company name in file" - Same name appears multiple times
- "Duplicate company code in file" - Same code appears multiple times

**How to fix errors:**
1. Click **"Cancel"** to go back
2. Edit your file to fix the errors
3. Upload again and preview

### Step 4: Import

1. Review the import summary showing valid and error counts
2. Click **"Import X companies"** (where X is the number of valid rows)
3. Wait while the system imports each company

During import:
- The system checks for existing companies in the database
- Each company is created with its default warehouse
- Progress is shown in real-time
- Any errors are captured and displayed

### Step 5: Review Results

After import completes, you'll see:

**All successful:**
- ✅ Green success message
- Count of imported companies
- Click **"Done"** to close

**Partial success:**
- ⚠️ Warning message
- Count of successful and failed imports
- Error details listed below
- Fix the errors and import again if needed

**All failed:**
- ❌ Error message
- List of all errors
- Click **"Import another file"** to try again

## Validation Rules

### During Preview (File-Level Validation)

1. **Required fields**: Company name must not be empty
2. **Duplicate names**: Names must be unique within the file
3. **Duplicate codes**: Codes must be unique within the file (if provided)

### During Import (Database-Level Validation)

1. **Existing names**: Company name must not exist in the selected organization
2. **Existing codes**: Company code must not exist in the selected organization
3. **Organization check**: Selected organization must be active

## Error Handling

### File Parse Errors

**"The file is empty"**
- File has no data rows (only headers or completely empty)
- **Fix**: Add at least one company row

**"Failed to parse file"**
- File format is corrupted or invalid
- **Fix**: Re-save as Excel or CSV, check for special characters

### Import Errors

**"Company name already exists in database"**
- A company with this name already exists in this organization
- **Fix**: Use a different name or check if it's already imported

**"Company code already exists in database"**
- A company with this code already exists in this organization
- **Fix**: Use a different code or leave it empty

**"Select an organization first"**
- No organization selected
- **Fix**: Select an organization from the dropdown

## Best Practices

### Before Import

1. **Clean your data**: Remove duplicates, fix typos, standardize formats
2. **Test with small batch**: Import 2-3 companies first to verify format
3. **Backup**: If migrating from another system, keep original data
4. **Plan codes**: Use consistent naming scheme (e.g., 3-letter codes)

### During Import

1. **Review preview carefully**: Check all rows show "Ready" status
2. **Fix all errors**: Don't proceed with errors unless intentional
3. **Don't refresh page**: Wait for import to complete
4. **Note failures**: Review error messages for failed rows

### After Import

1. **Verify count**: Check the number of companies matches expected
2. **Spot check**: Open a few companies to verify data imported correctly
3. **Check warehouses**: Each company should have its default warehouse
4. **Assign users**: Attach client users to the new companies

## Example Import File

### Excel Example

```
| name              | code   | city      | address                   | phone          | ntn        | defaultWarehouse |
|-------------------|--------|-----------|---------------------------|----------------|------------|------------------|
| Umar Cosmetic     | UMAR   | Layyah    | Lalli Lale Road, Layyah   | 0300-1234567   | 1234567-8  | MAIN            |
| Ishaq Limited     | ISHAQ  | Karachi   | 123 Business Avenue       | 0321-9876543   | 9876543-2  | WAREHOUSE1      |
| City Beauty Shop  | BEAUTY | Lahore    | 456 Mall Road             | 0333-5555555   |            | MAIN            |
```

### CSV Example

```csv
name,code,city,address,phone,ntn,defaultWarehouse
Umar Cosmetic,UMAR,Layyah,"Lalli Lale Road, Layyah",0300-1234567,1234567-8,MAIN
Ishaq Limited,ISHAQ,Karachi,123 Business Avenue,0321-9876543,9876543-2,WAREHOUSE1
City Beauty Shop,BEAUTY,Lahore,456 Mall Road,0333-5555555,,MAIN
```

## Troubleshooting

### Import is slow
- Large files (100+ rows) may take a few minutes
- Each company creates a warehouse and runs database setup
- **Normal**: 1-2 seconds per company

### Some rows failed but others succeeded
- This is normal - import continues even if some rows fail
- Review error messages for failed rows
- Fix and re-import only the failed rows

### "File cannot be read" error
- File may be open in Excel
- **Fix**: Close Excel and try again
- Or save as a new file

### Numbers showing as scientific notation
- Excel sometimes formats large numbers strangely
- **Fix**: Format cells as "Text" before entering data
- Or add an apostrophe before the number: `'1234567890`

## Security & Permissions

- **Only Super Admins** can import companies
- Companies are created under the selected organization
- Each import is logged in the audit trail
- Imported companies are initially active
- Default warehouse is created automatically
- No users are assigned (must be done separately)

## Limitations

- Maximum recommended file size: 500 companies per file
- For larger imports, split into multiple files
- Cannot import organization data (must be created separately)
- Cannot import users during company import
- Cannot import parties, products, or other master data (separate imports)
- Cannot update existing companies (use Edit instead)

## Next Steps After Import

After successfully importing companies:

1. **Assign Users**: Go to **Clients** and attach users to companies
2. **Configure Settings**: Set up company profiles, NTN, logos, etc.
3. **Add Warehouses**: Create additional warehouses if needed
4. **Import Master Data**: Import parties, products (using their respective import features)
5. **Set Permissions**: Configure user roles and permissions
6. **Test Access**: Have users log in and verify they can access their companies

## Support

If you encounter issues:

1. Check this guide for common solutions
2. Review the error messages carefully
3. Verify your file format matches the template
4. Try importing a single test row first
5. Contact your system administrator if problems persist

---

**Last Updated**: January 2025  
**Feature Version**: 1.0  
**Applies To**: Umar Distributor System v0.1.7+
