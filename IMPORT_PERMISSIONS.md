# Import Feature - Permission System

## Summary
The bulk import feature for Products, Customers, and Warehouses is now controlled by a new permission called **"Bulk import from files"**.

## Permission Details
- **Permission Key**: `bulk_import`
- **Label**: "Bulk import from files"
- **Description**: "Import products, customers, and warehouses from CSV/Excel"

## Access Control

### Regular Users
- Import buttons are **hidden by default** for all regular users
- Only visible when the user has the `bulk_import` permission granted by an admin

### Super Admin
- Super admins **always** have access to all import features
- Super Admin → Companies page always shows import button

### Where It's Applied

1. **Products Page** (`/products`)
   - Import Products button (hidden unless `bulk_import` permission)

2. **Customers / Shops Page** (`/parties?type=customer`)
   - Import from file button (hidden unless `bulk_import` permission)

3. **Companies/Warehouses Page** (`/warehouses`)
   - Import companies button (hidden unless `bulk_import` permission)

## How to Grant Permission

### For Super Admin:
1. Go to Settings → Users
2. Select the user you want to grant import access
3. Check the box for **"Bulk import from files"**
4. Save changes

### For Org Admin / Company Admin:
- They can manage user permissions from Settings → Users
- Select a user and assign the **"Bulk import from files"** permission

## Import Features Available

### 1. Products Import
- **New Mode**: Create new products with auto-code generation
- **Update Mode**: Update existing products (fix warehouse assignments)
- Supports: name, code, company, manufacturer, category, barcode, rates, packing, etc.

### 2. Customers Import  
- **New Mode**: Create new customers with auto-code generation
- **Update Mode**: Update existing customer details
- Supports: name, code, city, sector, phone, mobile, address, contact person, credit limit, etc.

### 3. Warehouses/Companies Import
- **New Mode**: Create new warehouses/brands
- **Update Mode**: Update existing warehouse details
- Supports: name, code, address, default supplier

## Technical Implementation

### Files Modified:
1. `src/lib/access/permissions.ts` - Added `bulk_import` permission
2. `src/app/(app)/products/page.tsx` - Pass `canImport` prop
3. `src/components/products/products-view.tsx` - Conditionally show import button
4. `src/app/(app)/parties/page.tsx` - Pass `canImport` prop
5. `src/components/parties/parties-view.tsx` - Conditionally show import button
6. `src/app/(app)/warehouses/page.tsx` - Pass `canImport` prop
7. `src/components/warehouses/warehouses-view.tsx` - Conditionally show import button

### Permission Check Pattern:
```typescript
const permissions = effectivePermissions(membership, Boolean(profile?.is_super_admin));
const canImport = permissions.includes("bulk_import");
```

## Default Behavior
- **New users**: Do NOT have import access by default
- **Existing role templates**: Import permission is NOT included in any role template
- **Super admin**: Always has import access automatically

This ensures that only authorized users can perform bulk data imports while maintaining security and data integrity.
