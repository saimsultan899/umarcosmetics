import {
  isNextResponse,
  requireSuperAdminApi,
} from "@/lib/super-admin/guard";
import { createAdminClient } from "@/lib/supabase/admin";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Params) {
  const gate = await requireSuperAdminApi();
  if (isNextResponse(gate)) return gate;

  const { id } = await params;
  if (!id) {
    return NextResponse.json({ error: "Missing id" }, { status: 400 });
  }

  try {
    const body = (await request.json()) as {
      fullName?: string;
      phone?: string | null;
      organizationId?: string | null;
      banned?: boolean;
      posEnabled?: boolean;
      pesticideEnabled?: boolean;
      customerCropsEnabled?: boolean;
      importEnabled?: boolean;
      cartonTradeFormatEnabled?: boolean;
    };

    const admin = createAdminClient();

    const profilePatch: Record<string, unknown> = {};
    if (body.fullName !== undefined) profilePatch.full_name = body.fullName.trim();
    if (body.phone !== undefined) profilePatch.phone = body.phone?.trim() || null;
    if (body.organizationId !== undefined) {
      profilePatch.organization_id = body.organizationId;
    }
    if (typeof body.posEnabled === "boolean") {
      profilePatch.pos_enabled = body.posEnabled;
    }
    if (typeof body.pesticideEnabled === "boolean") {
      profilePatch.pesticide_enabled = body.pesticideEnabled;
    }
    if (typeof body.customerCropsEnabled === "boolean") {
      profilePatch.customer_crops_enabled = body.customerCropsEnabled;
    }
    if (typeof body.importEnabled === "boolean") {
      profilePatch.import_enabled = body.importEnabled;
    }
    if (typeof body.cartonTradeFormatEnabled === "boolean") {
      profilePatch.carton_trade_format_enabled = body.cartonTradeFormatEnabled;
    }

    if (Object.keys(profilePatch).length) {
      let { error } = await admin
        .from("profiles")
        .update(profilePatch)
        .eq("id", id)
        .eq("is_super_admin", false);

      if (
        error &&
        ("pos_enabled" in profilePatch ||
          "pesticide_enabled" in profilePatch ||
          "customer_crops_enabled" in profilePatch ||
          "import_enabled" in profilePatch ||
          "carton_trade_format_enabled" in profilePatch) &&
        (error.message.toLowerCase().includes("pos_enabled") ||
          error.message.toLowerCase().includes("pesticide_enabled") ||
          error.message.toLowerCase().includes("customer_crops_enabled") ||
          error.message.toLowerCase().includes("import_enabled") ||
          error.message.toLowerCase().includes("carton_trade_format_enabled"))
      ) {
        const restPatch = { ...profilePatch };
        delete restPatch.pos_enabled;
        delete restPatch.pesticide_enabled;
        delete restPatch.customer_crops_enabled;
        delete restPatch.import_enabled;
        delete restPatch.carton_trade_format_enabled;
        if (Object.keys(restPatch).length) {
          const retry = await admin
            .from("profiles")
            .update(restPatch)
            .eq("id", id)
            .eq("is_super_admin", false);
          error = retry.error;
        } else {
          error = null;
        }
      }

      if (error) throw new Error(error.message);
    }

    if (
      typeof body.banned === "boolean" ||
      typeof body.posEnabled === "boolean" ||
      typeof body.pesticideEnabled === "boolean" ||
      typeof body.customerCropsEnabled === "boolean" ||
      typeof body.importEnabled === "boolean" ||
      typeof body.cartonTradeFormatEnabled === "boolean"
    ) {
      const authUpdate: {
        ban_duration?: string;
        app_metadata?: Record<string, unknown>;
      } = {};

      if (typeof body.banned === "boolean") {
        authUpdate.ban_duration = body.banned ? "876000h" : "none";
      }

      if (
        typeof body.posEnabled === "boolean" ||
        typeof body.pesticideEnabled === "boolean" ||
        typeof body.customerCropsEnabled === "boolean" ||
        typeof body.importEnabled === "boolean" ||
        typeof body.cartonTradeFormatEnabled === "boolean"
      ) {
        const existing = await admin.auth.admin.getUserById(id);
        const prevMeta = (existing.data?.user?.app_metadata || {}) as Record<
          string,
          unknown
        >;
        authUpdate.app_metadata = {
          ...prevMeta,
          ...(typeof body.posEnabled === "boolean"
            ? { pos_enabled: body.posEnabled }
            : {}),
          ...(typeof body.pesticideEnabled === "boolean"
            ? { pesticide_enabled: body.pesticideEnabled }
            : {}),
          ...(typeof body.customerCropsEnabled === "boolean"
            ? { customer_crops_enabled: body.customerCropsEnabled }
            : {}),
          ...(typeof body.importEnabled === "boolean"
            ? { import_enabled: body.importEnabled }
            : {}),
          ...(typeof body.cartonTradeFormatEnabled === "boolean"
            ? { carton_trade_format_enabled: body.cartonTradeFormatEnabled }
            : {}),
        };
      }

      const { error } = await admin.auth.admin.updateUserById(id, authUpdate);
      if (error) throw new Error(error.message);
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Update failed" },
      { status: 400 },
    );
  }
}
