import { fetchAllPages } from "@/lib/supabase/fetch-all-pages";
import type { SupabaseClient } from "@supabase/supabase-js";

export type RecoverySheetRow = {
  party_id: string;
  party_code: string;
  name_en: string;
  city: string | null;
  route: string | null;
  balance: number;
  credit_limit: number;
};

/**
 * Fetch the full `get_recovery_sheet` result across PostgREST pages (avoids the
 * 1,000-row API cap for companies with >1,000 customers).
 */
export async function fetchRecoverySheet(
  supabase: SupabaseClient,
  args: {
    companyId: string;
    asOf: string;
    city?: string | null;
    route?: string | null;
  },
): Promise<RecoverySheetRow[]> {
  return fetchAllPages<RecoverySheetRow>((from, to) =>
    supabase
      .rpc("get_recovery_sheet", {
        p_company_id: args.companyId,
        p_as_of: args.asOf,
        p_city: args.city || null,
        p_route: args.route || null,
      })
      .range(from, to),
  );
}
