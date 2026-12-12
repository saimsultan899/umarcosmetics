# Company Import - Quick Reference Card

## 🚀 Quick Start (3 Steps)

### 1️⃣ Prepare File
- Download template OR create CSV/Excel with these columns:
  - `name` (required)
  - `code`, `city`, `address`, `phone`, `ntn`, `defaultWarehouse` (optional)

### 2️⃣ Import
- Super Admin → Companies → **Import companies**
- Select organization
- Upload file
- Preview & fix errors

### 3️⃣ Done!
- Companies created with warehouses
- Assign users separately

---

## 📋 Column Reference

| Column | Required | Example |
|--------|----------|---------|
| name | ✅ Yes | "Umar Cosmetic" |
| code | ❌ No | "UMAR" |
| city | ❌ No | "Layyah" |
| address | ❌ No | "Lalli Lale Road" |
| phone | ❌ No | "0300-1234567" |
| ntn | ❌ No | "1234567-8" |
| defaultWarehouse | ❌ No | "MAIN" |

---

## ✅ Validation Rules

**Will PASS:**
- Unique company name ✓
- Unique company code (if provided) ✓
- Required `name` field filled ✓

**Will FAIL:**
- Empty name field ✗
- Duplicate names in file ✗
- Duplicate codes in file ✗
- Company name already exists ✗
- Company code already exists ✗

---

## 🎯 Best Practices

✅ **DO:**
- Test with 2-3 rows first
- Use the template
- Review preview carefully
- Keep names unique
- Use consistent codes (3-5 letters)

❌ **DON'T:**
- Skip the preview step
- Import without checking duplicates
- Use special characters in codes
- Leave name field empty
- Import 100+ rows without testing

---

## 🐛 Common Errors & Fixes

### "Company name is required"
**Fix:** Fill in the name column

### "Duplicate company name in file"
**Fix:** Make all names unique in your file

### "Company name already exists in database"
**Fix:** Use a different name or check if already imported

### "The file is empty"
**Fix:** Add at least one data row (not just headers)

### "Failed to parse file"
**Fix:** Save as proper CSV or Excel format

---

## 📊 Sample Import File

### CSV Format
```csv
name,code,city,address,phone,ntn,defaultWarehouse
Umar Cosmetic,UMAR,Layyah,Lalli Lale Road,0300-1234567,1234567-8,MAIN
Ishaq Limited,ISHAQ,Karachi,Business Avenue,0321-9876543,9876543-2,WAREHOUSE1
```

### Excel Format
| name | code | city | address | phone | ntn | defaultWarehouse |
|------|------|------|---------|-------|-----|------------------|
| Umar Cosmetic | UMAR | Layyah | Lalli Lale Road | 0300-1234567 | 1234567-8 | MAIN |
| Ishaq Limited | ISHAQ | Karachi | Business Avenue | 0321-9876543 | 9876543-2 | WAREHOUSE1 |

---

## ⏱️ Performance

- **Small** (1-10 companies): ~10-20 seconds
- **Medium** (10-50 companies): ~1-2 minutes
- **Large** (50-100 companies): ~3-5 minutes

---

## 🔐 Who Can Import?

- ✅ **Super Admin** - Yes
- ❌ **Organization Admin** - No
- ❌ **Company Admin** - No
- ❌ **Other Roles** - No

---

## 📁 File Types

✅ Supported:
- CSV (`.csv`)
- Excel 2007+ (`.xlsx`)
- Excel 97-2003 (`.xls`)

❌ Not Supported:
- PDF, Word, Text files
- Google Sheets (export as Excel first)

---

## 🎓 Tips & Tricks

1. **Use Excel formulas** to generate codes:
   ```
   =LEFT(A2,3) & ROW()
   ```

2. **Copy from existing spreadsheet:**
   - Just match the column names
   - Remove extra columns
   - Save as CSV or Excel

3. **Test run first:**
   - Import 2 test companies
   - Delete them
   - Then import full list

4. **Incremental import:**
   - Import 10-20 at a time
   - Easier to fix errors
   - Less risky

5. **Keep backup:**
   - Save original file
   - In case you need to retry

---

## 🆘 Need Help?

1. Check the error message
2. Review this guide
3. Try the template
4. Contact your system administrator

---

## 📞 Support Contacts

- **User Guide:** `docs/COMPANY_IMPORT_GUIDE.md`
- **Sample File:** `docs/sample-company-import.csv`
- **Testing Guide:** `IMPORT_TESTING.md`

---

**Version:** 1.0  
**Last Updated:** January 2025

---

## 🎯 Checklist Before Import

- [ ] File has correct columns
- [ ] All names are unique
- [ ] Required fields are filled
- [ ] Organization is selected
- [ ] File format is CSV or Excel
- [ ] Tested with small batch first

---

**Happy Importing!** 🎉
