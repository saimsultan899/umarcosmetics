import type { AppRole } from "@/lib/types/database";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type ClientListItem = {
  id: string;
  email: string;
  full_name: string | null;
  phone: string | null;
  organization_id: string | null;
  banned: boolean;
  pos_enabled: boolean;
  pesticide_enabled: boolean;
  customer_crops_enabled: boolean;
  import_enabled: boolean;
  carton_trade_format_enabled: boolean;
  created_at: string;
  company_count: number;
  companies: Array<{
    id: string;
    name: string;
    role: AppRole;
    is_active: boolean;
    import_enabled: boolean;
    carton_trade_format_enabled: boolean;
  }>;
};

function isMissingFeatureColumnError(message: string | undefined) {
  const m = (message || "").toLowerCase();
  return (
    (m.includes("pos_enabled") ||
      m.includes("pesticide_enabled") ||
      m.includes("customer_crops_enabled") ||
      m.includes("import_enabled") ||
      m.includes("carton_trade_format_enabled")) &&
    (m.includes("column") || m.includes("schema cache"))
  );
}

export async function listClients(): Promise<ClientListItem[]> {
  const admin = createAdminClient();
  const supabase = await createClient();

  const { data: profiles, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("is_super_admin", false)
    .order("created_at", { ascending: false });

  if (error) throw new Error(error.message);

  const rows = profiles || [];
  if (!rows.length) return [];

  const ids = rows.map((p) => p.id);
  const { data: members } = await supabase
    .from("company_members")
    .select("user_id, role, is_active, companies(*)")
    .in("user_id", ids);

  const byUser = new Map<
    string,
    Array<{
      id: string;
      name: string;
      role: AppRole;
      is_active: boolean;
      import_enabled: boolean;
      carton_trade_format_enabled: boolean;
    }>
  >();

  for (const m of members || []) {
    const company = m.companies as
      | {
          id: string;
          name: string;
          import_enabled?: boolean;
          carton_trade_format_enabled?: boolean;
        }
      | {
          id: string;
          name: string;
          import_enabled?: boolean;
          carton_trade_format_enabled?: boolean;
        }[]
      | null;
    const c = Array.isArray(company) ? company[0] : company;
    if (!c) continue;
    const list = byUser.get(m.user_id) || [];
    list.push({
      id: c.id,
      name: c.name,
      role: m.role as AppRole,
      is_active: Boolean(m.is_active),
      import_enabled: Boolean(c.import_enabled),
      carton_trade_format_enabled: Boolean(c.carton_trade_format_enabled),
    });
    byUser.set(m.user_id, list);
  }

  const authUsers = new Map<
    string,
    {
      email: string;
      banned: boolean;
      pos_enabled: boolean;
      pesticide_enabled: boolean;
      customer_crops_enabled: boolean;
      import_enabled: boolean;
      carton_trade_format_enabled: boolean;
    }
  >();

  // Paginate auth users (admin API)
  let page = 1;
  const perPage = 200;
  for (;;) {
    const { data, error: listError } = await admin.auth.admin.listUsers({
      page,
      perPage,
    });
    if (listError) throw new Error(listError.message);
    for (const u of data.users) {
      const appMeta = (u.app_metadata || {}) as Record<string, unknown>;
      authUsers.set(u.id, {
        email: u.email || "",
        banned: Boolean(u.banned_until),
        pos_enabled: Boolean(appMeta.pos_enabled),
        pesticide_enabled: Boolean(appMeta.pesticide_enabled),
        customer_crops_enabled:
          typeof appMeta.customer_crops_enabled === "boolean"
            ? appMeta.customer_crops_enabled
            : Boolean(appMeta.pesticide_enabled),
        import_enabled: Boolean(appMeta.import_enabled),
        carton_trade_format_enabled: Boolean(
          appMeta.carton_trade_format_enabled,
        ),
      });
    }
    if (data.users.length < perPage) break;
    page += 1;
    if (page > 20) break;
  }

  return rows.map((p) => {
    const auth = authUsers.get(p.id);
    const companies = byUser.get(p.id) || [];
    const rawPos = (p as { pos_enabled?: unknown }).pos_enabled;
    const rawPest = (p as { pesticide_enabled?: unknown }).pesticide_enabled;
    const rawCrops = (p as { customer_crops_enabled?: unknown })
      .customer_crops_enabled;
    const rawImp = (p as { import_enabled?: unknown }).import_enabled;
    const rawCarton = (p as { carton_trade_format_enabled?: unknown })
      .carton_trade_format_enabled;
    const posEnabled =
      typeof rawPos === "boolean" ? rawPos : Boolean(auth?.pos_enabled);
    const pesticideEnabled =
      typeof rawPest === "boolean"
        ? rawPest
        : Boolean(auth?.pesticide_enabled);
    const customerCropsEnabled =
      typeof rawCrops === "boolean"
        ? rawCrops
        : Boolean(auth?.customer_crops_enabled ?? pesticideEnabled);
    const importEnabled =
      typeof rawImp === "boolean" ? rawImp : Boolean(auth?.import_enabled);
    const cartonTradeFormatEnabled =
      typeof rawCarton === "boolean"
        ? rawCarton
        : Boolean(auth?.carton_trade_format_enabled);
    return {
      id: p.id,
      email: auth?.email || "",
      full_name: p.full_name,
      phone: p.phone,
      organization_id: p.organization_id,
      banned: auth?.banned || false,
      pos_enabled: posEnabled,
      pesticide_enabled: pesticideEnabled,
      customer_crops_enabled: customerCropsEnabled,
      import_enabled: importEnabled,
      carton_trade_format_enabled: cartonTradeFormatEnabled,
      created_at: p.created_at,
      company_count: companies.filter((c) => c.is_active).length,
      companies,
    };
  });
}

export async function createClientUser(input: {
  email: string;
  password: string;
  fullName: string;
  phone?: string | null;
  organizationId?: string | null;
  companyIds?: string[];
  role?: AppRole;
  posEnabled?: boolean;
  pesticideEnabled?: boolean;
  customerCropsEnabled?: boolean;
  importEnabled?: boolean;
  cartonTradeFormatEnabled?: boolean;
}) {
  const admin = createAdminClient();
  const email = input.email.trim().toLowerCase();
  const password = input.password;
  const fullName = input.fullName.trim();
  const posEnabled = Boolean(input.posEnabled);
  const pesticideEnabled = Boolean(input.pesticideEnabled);
  const customerCropsEnabled =
    typeof input.customerCropsEnabled === "boolean"
      ? input.customerCropsEnabled
      : pesticideEnabled;
  const importEnabled = Boolean(input.importEnabled);
  const cartonTradeFormatEnabled = Boolean(input.cartonTradeFormatEnabled);

  if (!email || !password || password.length < 8) {
    throw new Error("Email and password (min 8 chars) are required");
  }
  if (!fullName) throw new Error("Full name is required");

  const { data: created, error: createError } =
    await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
      app_metadata: {
        pos_enabled: posEnabled,
        pesticide_enabled: pesticideEnabled,
        customer_crops_enabled: customerCropsEnabled,
        import_enabled: importEnabled,
        carton_trade_format_enabled: cartonTradeFormatEnabled,
      },
    });

  if (createError || !created.user) {
    throw new Error(createError?.message || "Failed to create user");
  }

  const userId = created.user.id;
  const role: AppRole = input.role || "org_admin";

  const baseProfileUpdate = {
    full_name: fullName,
    phone: input.phone?.trim() || null,
    organization_id: input.organizationId || null,
    is_super_admin: false,
  };

  let { error: profileError } = await admin
    .from("profiles")
    .update({
      ...baseProfileUpdate,
      pos_enabled: posEnabled,
      pesticide_enabled: pesticideEnabled,
      customer_crops_enabled: customerCropsEnabled,
      import_enabled: importEnabled,
      carton_trade_format_enabled: cartonTradeFormatEnabled,
    })
    .eq("id", userId);

  if (profileError && isMissingFeatureColumnError(profileError.message)) {
    const retry = await admin
      .from("profiles")
      .update(baseProfileUpdate)
      .eq("id", userId);
    profileError = retry.error;
  }

  if (profileError) {
    // Best-effort cleanup
    await admin.auth.admin.deleteUser(userId);
    throw new Error(profileError.message);
  }

  const companyIds = input.companyIds || [];
  for (const companyId of companyIds) {
    const { error: memError } = await admin.from("company_members").upsert(
      {
        company_id: companyId,
        user_id: userId,
        role,
        is_active: true,
      },
      { onConflict: "company_id,user_id" },
    );
    if (memError) {
      throw new Error(memError.message);
    }
  }

  return {
    id: userId,
    email,
    password,
    full_name: fullName,
  };
}

export async function provisionTenant(input: {
  organizationName: string;
  organizationStatus?: "active" | "suspended";
  companies: Array<{
    name: string;
    code?: string;
    city?: string;
    address?: string;
    phone?: string;
    ntn?: string;
    warehouse?: string;
    importEnabled?: boolean;
    cartonTradeFormatEnabled?: boolean;
  }>;
  client: {
    email: string;
    password: string;
    fullName: string;
    phone?: string;
    posEnabled?: boolean;
    pesticideEnabled?: boolean;
    customerCropsEnabled?: boolean;
    importEnabled?: boolean;
    cartonTradeFormatEnabled?: boolean;
  };
}) {
  const admin = createAdminClient();
  const orgName = input.organizationName.trim();
  if (!orgName) throw new Error("Organization name is required");
  if (!input.companies.length) throw new Error("Add at least one company");

  const { data: org, error: orgError } = await admin
    .from("organizations")
    .insert({
      name: orgName,
      status: input.organizationStatus === "suspended" ? "suspended" : "active",
    })
    .select("*")
    .single();

  if (orgError || !org) throw new Error(orgError?.message || "Org create failed");

  const companyIds: string[] = [];
  const createdCompanies: Array<{ id: string; name: string }> = [];

  for (const c of input.companies) {
    const name = c.name.trim();
    if (!name) throw new Error("Company name is required");

    const baseCompanyInsert = {
      organization_id: org.id,
      name,
      code: c.code?.trim() || null,
      city: c.city?.trim() || null,
      address: c.address?.trim() || null,
      phone: c.phone?.trim() || null,
      ntn: c.ntn?.trim() || null,
      is_active: true,
    };

    let { data: company, error: companyError } = await admin
      .from("companies")
      .insert({
        ...baseCompanyInsert,
        import_enabled: Boolean(c.importEnabled),
        carton_trade_format_enabled: Boolean(c.cartonTradeFormatEnabled),
      })
      .select("*")
      .single();

    if (companyError && isMissingFeatureColumnError(companyError.message)) {
      const retry = await admin
        .from("companies")
        .insert(baseCompanyInsert)
        .select("*")
        .single();
      company = retry.data;
      companyError = retry.error;
    }

    if (companyError || !company) {
      throw new Error(companyError?.message || "Company create failed");
    }

    const wh = (c.warehouse || "MAIN").trim() || "MAIN";
    const code = wh.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12) || "MAIN";
    const { error: whError } = await admin.from("warehouses").insert({
      organization_id: org.id,
      company_id: company.id,
      name: wh,
      code,
    });
    if (whError) throw new Error(whError.message);

    companyIds.push(company.id);
    createdCompanies.push({ id: company.id, name: company.name });
  }

  const client = await createClientUser({
    email: input.client.email,
    password: input.client.password,
    fullName: input.client.fullName,
    phone: input.client.phone,
    organizationId: org.id,
    companyIds,
    role: "org_admin",
    posEnabled: Boolean(input.client.posEnabled),
    pesticideEnabled: Boolean(input.client.pesticideEnabled),
    customerCropsEnabled:
      typeof input.client.customerCropsEnabled === "boolean"
        ? input.client.customerCropsEnabled
        : Boolean(input.client.pesticideEnabled),
    importEnabled: Boolean(input.client.importEnabled),
    cartonTradeFormatEnabled: Boolean(input.client.cartonTradeFormatEnabled),
  });

  return {
    organization: { id: org.id, name: org.name },
    companies: createdCompanies,
    client,
  };
}
