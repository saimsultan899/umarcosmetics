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
    return NextResponse.json({ error: "Missing company id" }, { status: 400 });
  }

  try {
    const body = (await request.json()) as {
      importEnabled?: boolean;
    };

    if (typeof body.importEnabled !== "boolean") {
      return NextResponse.json(
        { error: "importEnabled boolean is required" },
        { status: 400 },
      );
    }

    const admin = createAdminClient();
    const { error } = await admin
      .from("companies")
      .update({ import_enabled: body.importEnabled })
      .eq("id", id);

    if (error) {
      if (
        error.message.toLowerCase().includes("import_enabled") &&
        (error.message.toLowerCase().includes("column") ||
          error.message.toLowerCase().includes("schema cache"))
      ) {
        return NextResponse.json(
          {
            error:
              "Database migration required: please apply 20261213230000_super_admin_import_permissions.sql in Supabase first.",
          },
          { status: 400 },
        );
      }
      throw new Error(error.message);
    }

    return NextResponse.json({ ok: true, importEnabled: body.importEnabled });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Update failed" },
      { status: 400 },
    );
  }
}
