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
      cartonTradeFormatEnabled?: boolean;
    };

    const patch: Record<string, unknown> = {};
    if (typeof body.importEnabled === "boolean") {
      patch.import_enabled = body.importEnabled;
    }
    if (typeof body.cartonTradeFormatEnabled === "boolean") {
      patch.carton_trade_format_enabled = body.cartonTradeFormatEnabled;
    }

    if (!Object.keys(patch).length) {
      return NextResponse.json(
        { error: "No company flags provided" },
        { status: 400 },
      );
    }

    const admin = createAdminClient();
    const { error } = await admin.from("companies").update(patch).eq("id", id);

    if (error) {
      const msg = error.message.toLowerCase();
      if (
        (msg.includes("import_enabled") ||
          msg.includes("carton_trade_format_enabled")) &&
        (msg.includes("column") || msg.includes("schema cache"))
      ) {
        return NextResponse.json(
          {
            error:
              "Database migration required: please apply the latest migration in Supabase first.",
          },
          { status: 400 },
        );
      }
      throw new Error(error.message);
    }

    return NextResponse.json({ ok: true, ...patch });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Update failed" },
      { status: 400 },
    );
  }
}
