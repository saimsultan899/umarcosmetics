# Import Feature — Super Admin Permission System

## Summary
Bulk CSV/Excel import across **Products**, **Customers**, and **Companies** (Stock/Brand Companies) is strictly controlled by the **Platform Super Admin** on a **per-user** and **per-company** basis, and enforced at both the **UI** and **Backend API** layers.

## Default Behavior
- **Hidden & blocked by default (`false`)** for all existing and newly created users and companies.
- **Not self-assignable by tenant admins**: Tenant `org_admin` and `company_admin` users **cannot** enable bulk import from `Settings → Users` or modify `profiles.import_enabled` / `companies.import_enabled` (protected by PostgreSQL triggers `guard_profile_privileged_fields` and `guard_company_privileged_fields`).
- **Platform Super Admin**: Always authorized (`is_super_admin = true`), including Super Admin → Companies bulk company import (`admin_create_company`).

## How Super Admin Manages Import Permissions

1. **Per User (`Super Admin → Clients` & `New Client Setup`)**
   - When creating a client login or provisioning a new tenant, check **"Enable Bulk Import (Products, Customers & Companies)"**.
   - On an existing client (`Super Admin → Clients → Manage`), toggle **"Bulk Import (Products, Customers & Companies)"** under **Feature access**.

2. **Per Company (`Super Admin → Companies` & `Client Detail → Company access`)**
   - In `Super Admin → Companies` (Create or Edit company), toggle **"Enable Bulk Import for this company"**.
   - Or in `Super Admin → Clients → Manage`, toggle **"Company Import"** directly next to any linked company under **Company access**.

## Authorization Rule (Frontend & Backend)
A user can see and execute bulk imports in an active company **only if**:
1. `(profile.is_super_admin || user.import_enabled || company.import_enabled)` is `true`, **AND**
2. The user holds the required entity write permission (`edit_products` for Products & Stock Companies, `edit_customers` for Customers).

## Protected Screens & Backend API Endpoints
| Module | Frontend Screen | Backend API Endpoint | Required Edit Permission |
| --- | --- | --- | --- |
| **Products** | `/products` (`ProductsView`) | `POST /api/import/products` | `edit_products` |
| **Customers** | `/parties?type=customer` (`PartiesView`, `CustomerShopsDashboard`) | `POST /api/import/customers` | `edit_customers` |
| **Companies** (Stock/Brand) | `/warehouses` (`WarehousesView`) | `POST /api/import/warehouses` | `edit_products` |
| **Platform Companies** | `/super-admin/companies` (`CompaniesPanel`) | `admin_create_company` RPC (`is_super_admin()`) | Super Admin only |

## Database Migration
Apply `supabase/migrations/20261213230000_super_admin_import_permissions.sql` in Supabase to add `profiles.import_enabled`, `companies.import_enabled`, and their privilege-guard triggers.
