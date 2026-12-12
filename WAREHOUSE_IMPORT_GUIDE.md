# Warehouse (Companies) Import Feature - Quick Guide

## ✅ CORRECT Feature Location

The import feature is now on the **main dashboard** page that **clients use**:

**Location:** Products & Stock → **Companies**

This is for importing **warehouses/brand companies** like:
- Bilal Trader
- City Girl
- Keune
- Dermacos
- Fauji Cereals

## 🚀 How to Use

### Step 1: Go to Companies Page
1. Log in to your company dashboard
2. Click **Products & Stock** in the sidebar
3. Click **Companies** (this shows warehouses/brands)

### Step 2: Click Import Button
- You'll see two buttons:
  - **"Import companies"** ← Use this for bulk import
  - **"Add company"** ← Use this for single entry

### Step 3: Upload Your File

#### Option A: Use Template (Recommended)
1. Click **"Import companies"**
2. Click **"Download template"**
3. Open in Excel
4. Fill in your warehouse names
5. Upload the file

#### Option B: Create Your Own CSV
Just create a CSV with these columns:

**Minimal (name only):**
```csv
name
Bilal Trader
City Girl
Keune Warehouse
```

**Full (all columns):**
```csv
name,code,address
Bilal Trader,BILAL,Main Market Street
City Girl,CGIRL,Fashion District
Keune Warehouse,KEUNE,Beauty Supplies Area
```

### Step 4: Preview and Import
1. Click **"Parse and preview"**
2. Review the validation results
3. Fix any errors if needed
4. Click **"Import X warehouses"**
5. Done! Your warehouses appear on the page

## 📋 Column Reference

| Column | Required | Example |
|--------|----------|---------|
| **name** | ✅ Yes | "Bilal Trader" |
| code | ❌ No | "BILAL" |
| address | ❌ No | "Main Market Street" |

**Note:** You ONLY need the `name` column. Code and address are optional.

## ✨ Examples

### Example 1: Just Names (Simplest)
```csv
name
Bilal Trader
City Girl
Keune
Dermacos
Fauji Cereals
```
✅ This works perfectly!

### Example 2: Names with Codes
```csv
name,code
Bilal Trader,BILAL
City Girl,CGIRL
Keune,KEUNE
```
✅ Also works!

### Example 3: Complete Info
```csv
name,code,address
Bilal Trader,BILAL,123 Market St
City Girl,CGIRL,456 Fashion Ave
```
✅ Full details!

## 📁 Sample Files

We've created sample files for you:

1. **Full example:** `docs/sample-warehouse-import.csv`
   - Has name, code, address
   - 5 warehouses

2. **Minimal example:** `docs/sample-warehouse-import-minimal.csv`
   - Only names
   - 5 warehouses

## 🎯 Quick Test (2 Minutes)

1. Go to **Products & Stock → Companies**
2. Click **"Import companies"**
3. Upload `docs/sample-warehouse-import-minimal.csv`
4. Click **"Parse and preview"**
5. Click **"Import 5 warehouses"**
6. ✅ Done! You'll see:
   - Bilal Trader
   - City Girl
   - Keune Warehouse
   - Dermacos Store
   - Fauji Cereals

## ❌ Common Mistakes

### Mistake 1: Looking in Wrong Place
❌ **Wrong:** Super Admin → Companies (this is for organization companies)
✅ **Right:** Products & Stock → Companies (this is for warehouses)

### Mistake 2: Expecting Auto-Refresh
After adding manually, you need to **refresh the page (F5)** to see new warehouses.
But with import, it auto-refreshes!

### Mistake 3: Empty Name
```csv
name
,
Bilal Trader
```
❌ This will fail - empty names not allowed

## ✅ What Gets Created

When you import "Bilal Trader":
- ✅ Warehouse created with name "Bilal Trader"
- ✅ Code (if provided)
- ✅ Address (if provided)
- ✅ Automatically set to Active
- ✅ Linked to your current company
- ✅ Ready to use immediately

## 🆘 Troubleshooting

### "No companies yet" after adding
**Solution:** Refresh the page (F5)

### "Warehouse name already exists"
**Solution:** You already have this warehouse. Use a different name or check existing ones.

### "File is empty"
**Solution:** Make sure your CSV has at least one data row (not just headers)

### Template download not working
**Solution:** 
1. Create your own CSV manually
2. Or use the sample files in `docs/` folder

## 📊 What's Different from Super Admin Import?

| Feature | Super Admin Import | Warehouse Import (This One) |
|---------|-------------------|----------------------------|
| **Location** | Super Admin → Companies | Products & Stock → Companies |
| **Purpose** | Create organization workspaces | Create warehouse/brands |
| **Access** | Super Admin only | All company users |
| **What it creates** | Company + Warehouse | Warehouse only |
| **Columns** | 7 columns | 3 columns |
| **Who uses** | Platform owner | Daily users |

## 🎉 You're Ready!

Now you can:
1. ✅ Import multiple warehouses at once
2. ✅ Use just warehouse names (no code/address needed)
3. ✅ Save hours of manual data entry
4. ✅ Import from Excel easily

**Next:** Test it with the sample file!

---

## Quick Reference Card

```
📍 Location: Products & Stock → Companies
📤 Button: "Import companies"
📄 Required: name column only
📁 Sample: docs/sample-warehouse-import-minimal.csv
⏱️ Time: 2 minutes to import 10 warehouses
```

---

**Last Updated:** January 2025  
**Works for:** Regular company users (not just Super Admin)
