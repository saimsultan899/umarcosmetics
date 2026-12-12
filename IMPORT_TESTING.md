# Company Import Feature - Testing Guide

## Quick Start Testing

### Prerequisites
1. Start the development server: `npm run dev`
2. Log in as a Super Admin user
3. Navigate to: **Super Admin → Companies**

### Basic Test (5 minutes)

1. **Click "Import companies" button**
   - ✅ Dialog should open with title "Import companies from file"

2. **Download the template**
   - ✅ Click "Download template" button
   - ✅ File `companies-import-template.xlsx` should download
   - ✅ Open it in Excel and verify it has proper headers and 2 example rows

3. **Test the upload**
   - ✅ Select an organization from dropdown
   - ✅ Click "Choose File" and select the template you just downloaded
   - ✅ Click "Parse and preview"

4. **Review the preview**
   - ✅ Should show 2 rows in preview table
   - ✅ Both rows should have green checkmark (Ready status)
   - ✅ Summary should show "Valid: 2, Errors: 0"

5. **Import the companies**
   - ✅ Click "Import 2 companies" button
   - ✅ Progress counter should update
   - ✅ Success screen should appear
   - ✅ Message: "2 companies imported successfully"

6. **Verify the results**
   - ✅ Click "Done"
   - ✅ Companies table should refresh
   - ✅ Both new companies should appear in the list
   - ✅ Each company should have correct name, code, city

## Detailed Test Cases

### Test Case 1: Valid Import (Happy Path)

**File:** Use `docs/sample-company-import.csv`

**Expected Result:**
- ✅ All 5 companies import successfully
- ✅ Each has correct data
- ✅ Each has a default warehouse created

**Steps:**
1. Select organization
2. Upload `sample-company-import.csv`
3. Click "Parse and preview"
4. Verify all 5 show "Ready" status
5. Click "Import 5 companies"
6. Wait for completion
7. Verify success message

### Test Case 2: Missing Required Field

**File:** Create a CSV with empty name

```csv
name,code,city
,TEST1,Lahore
Test Company,TEST2,Karachi
```

**Expected Result:**
- ✅ Row 1: Error "Company name is required"
- ✅ Row 2: Ready status
- ✅ Can import only row 2

### Test Case 3: Duplicate Names in File

**File:** Create CSV with duplicate names

```csv
name,code,city
Duplicate Company,CODE1,Lahore
Duplicate Company,CODE2,Karachi
```

**Expected Result:**
- ✅ Both rows show Error status
- ✅ Error: "Duplicate company name in file"
- ✅ Cannot import any rows

### Test Case 4: Duplicate Codes in File

**File:**

```csv
name,code,city
Company A,SAME,Lahore
Company B,SAME,Karachi
```

**Expected Result:**
- ✅ Both rows show Error status
- ✅ Error: "Duplicate company code in file"

### Test Case 5: Existing Company in Database

**Setup:** First import a company with name "Test Company"

**File:**
```csv
name,code,city
Test Company,NEW,Lahore
```

**Expected Result:**
- ✅ Preview shows Ready
- ✅ During import: Error "Company name already exists in database"
- ✅ Import fails for this row

### Test Case 6: Empty File

**File:** Upload a CSV with only headers, no data rows

**Expected Result:**
- ✅ Error message: "The file is empty. Please upload a file with company data."

### Test Case 7: Invalid File Format

**File:** Upload a text file or image renamed as .csv

**Expected Result:**
- ✅ Error message about parsing failure

### Test Case 8: Large File

**File:** Create CSV with 50+ companies

**Expected Result:**
- ✅ Parses successfully
- ✅ All valid rows show in preview
- ✅ Import takes ~2 minutes
- ✅ All companies created

### Test Case 9: Special Characters

**File:**
```csv
name,code,city,address
"Company with ""quotes""",TEST,"Lāhore","Address with, comma"
```

**Expected Result:**
- ✅ Parses correctly
- ✅ Special characters preserved
- ✅ Imports successfully

### Test Case 10: Mixed Success/Failure

**File:**
```csv
name,code,city
Valid Company 1,CODE1,Lahore
,CODE2,Karachi
Valid Company 2,CODE3,Faisalabad
Duplicate Name,CODE4,Multan
Duplicate Name,CODE5,Rawalpindi
```

**Expected Result:**
- ✅ Preview shows 2 valid, 3 errors
- ✅ Can import 2 valid rows
- ✅ Results show "2 succeeded, 3 failed"
- ✅ Error list shows details for failed rows

## UI/UX Testing

### Visual Elements

- [ ] Dialog opens smoothly
- [ ] All buttons have proper hover states
- [ ] Icons display correctly (Upload, Download, Check, X)
- [ ] Colors match design system
- [ ] Text is readable and properly sized
- [ ] Tables have proper borders and spacing
- [ ] Progress indicators work smoothly
- [ ] Success/error icons display correctly

### Responsive Design

- [ ] Desktop (1920px): Full width dialog
- [ ] Laptop (1366px): Proper spacing
- [ ] Tablet (768px): Buttons stack properly
- [ ] Mobile (375px): Dialog is scrollable

### Loading States

- [ ] "Parsing..." text shows while parsing
- [ ] "Importing..." text shows during import
- [ ] Progress counter updates in real-time
- [ ] Buttons disable during operations
- [ ] Spinner/loading indicator visible

### Error States

- [ ] Red background for error rows in table
- [ ] Error messages are clear and helpful
- [ ] Error icon (X) displays properly
- [ ] Multiple errors display correctly
- [ ] Long error messages don't break layout

## Functional Testing

### Organization Selection

- [ ] Dropdown shows all organizations
- [ ] Required validation works
- [ ] Can't proceed without selection
- [ ] Selected org is used for import

### File Upload

- [ ] Accepts .csv files
- [ ] Accepts .xlsx files
- [ ] Accepts .xls files
- [ ] Rejects other file types
- [ ] File input clears on reset
- [ ] Can upload different file after cancel

### Template Download

- [ ] Downloads immediately on click
- [ ] File name is correct
- [ ] Opens in Excel without errors
- [ ] Contains proper headers
- [ ] Contains 2 example rows
- [ ] Column widths are appropriate

### Preview Table

- [ ] Shows all rows from file
- [ ] Row numbers match Excel (starting at 2)
- [ ] All columns display
- [ ] Empty values show as "—"
- [ ] Validation status is accurate
- [ ] Error messages are specific
- [ ] Table is scrollable if many rows
- [ ] Alternating row colors work

### Import Process

- [ ] Only valid rows are imported
- [ ] Progress updates in real-time
- [ ] Can't close dialog during import
- [ ] Import completes even with some errors
- [ ] Success count is accurate
- [ ] Error count is accurate
- [ ] Database is updated correctly

### Results Screen

- [ ] Success icon for all successful
- [ ] Warning icon for partial success
- [ ] Error icon for all failures
- [ ] Counts are accurate
- [ ] Error details are listed
- [ ] "Done" button closes dialog
- [ ] "Import another file" button resets
- [ ] Page refreshes on "Done"

## Edge Cases

### File Content

- [ ] File with 0 rows (only header)
- [ ] File with 1 row
- [ ] File with 1000+ rows
- [ ] File with extra columns (ignored gracefully)
- [ ] File with missing columns (error)
- [ ] File with wrong column names (error)
- [ ] File with BOM (Byte Order Mark)
- [ ] File with mixed line endings (CRLF vs LF)

### Data Values

- [ ] Very long company names (100+ chars)
- [ ] Very long addresses (500+ chars)
- [ ] Empty optional fields
- [ ] All fields empty except name
- [ ] Unicode characters (Chinese, Arabic, Urdu)
- [ ] Special characters in all fields
- [ ] Numbers in text fields
- [ ] Leading/trailing spaces (should trim)

### Browser Compatibility

- [ ] Chrome/Edge (latest)
- [ ] Firefox (latest)
- [ ] Safari (latest)
- [ ] Mobile browsers

## Performance Testing

### Speed Benchmarks

| Rows | Expected Parse Time | Expected Import Time |
|------|---------------------|----------------------|
| 10   | < 1 second         | < 20 seconds         |
| 50   | < 2 seconds        | < 2 minutes          |
| 100  | < 5 seconds        | < 4 minutes          |
| 500  | < 15 seconds       | < 20 minutes         |

### Memory Usage

- [ ] No memory leaks during large imports
- [ ] Browser doesn't hang
- [ ] Can import multiple times in same session

## Security Testing

### Access Control

- [ ] Only Super Admins see import button
- [ ] Regular users get 403 error if they access directly
- [ ] Org Admins cannot import
- [ ] Company Admins cannot import

### Data Validation

- [ ] SQL injection attempts are blocked
- [ ] XSS attempts are sanitized
- [ ] File path traversal is prevented
- [ ] Malicious file content is rejected

### Organization Isolation

- [ ] Cannot import to other organization
- [ ] Companies are properly scoped
- [ ] No cross-organization data leakage

## Regression Testing

After any changes, verify:

- [ ] Existing companies list still works
- [ ] New company form still works
- [ ] Edit company still works
- [ ] Delete company still works
- [ ] Open company still works
- [ ] Other Super Admin features work

## Bug Testing Scenarios

### Common Bugs to Check

1. **Double-click import button**
   - Should not create duplicates
   - Should disable button during import

2. **Close dialog during import**
   - Should complete import in background
   - Or prevent closing with confirmation

3. **Network error during import**
   - Should show error message
   - Should allow retry
   - Should not corrupt data

4. **Browser back button**
   - Should close dialog
   - Should not break app

5. **File still open in Excel**
   - Should handle gracefully
   - Should show appropriate error

## Automated Testing (Future)

Consider adding:

```typescript
describe('Company Import', () => {
  it('should parse valid CSV file', () => {
    // Test CSV parsing
  });
  
  it('should validate required fields', () => {
    // Test validation
  });
  
  it('should detect duplicates', () => {
    // Test duplicate detection
  });
  
  it('should import valid companies', () => {
    // Test import process
  });
});
```

## Sign-Off Checklist

Before marking as complete:

- [ ] All basic tests pass
- [ ] All detailed test cases pass
- [ ] UI/UX looks professional
- [ ] Performance is acceptable
- [ ] No console errors
- [ ] No TypeScript errors
- [ ] No accessibility issues
- [ ] Documentation is complete
- [ ] Sample files are provided
- [ ] Product owner has approved

## Test Results Template

```
Date: ___________
Tester: ___________
Environment: Dev / Staging / Production

Test Case Results:
✅ TC1: Valid Import - PASS
✅ TC2: Missing Required Field - PASS
✅ TC3: Duplicate Names - PASS
❌ TC4: Duplicate Codes - FAIL (Reason: _______)
...

Issues Found:
1. Issue description
2. Issue description

Overall Status: PASS / FAIL / PARTIAL

Notes:
_______________________
```

---

**Happy Testing!** 🧪

Remember: Good testing finds bugs before users do!

