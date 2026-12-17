import { NextResponse } from "next/server";
import { requireAdminApiAuth } from "@/lib/admin/auth";
import { SupabaseCampusRepo } from "@/lib/admin/supabase-repo";
import { AdminCampusService } from "@/lib/admin/service";

export async function GET() {
  const auth = await requireAdminApiAuth("view_admin");
  if (!auth.ok) return auth.response;

  try {
    const repo = new SupabaseCampusRepo();
    const snapshot = await repo.fetchFullAdminSnapshot(auth.session.profile);
    const service = new AdminCampusService(snapshot);
    const metrics = service.getDashboardMetrics();

    return NextResponse.json({
      profile: auth.session.profile,
      metrics,
      snapshot,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load admin overview." },
      { status: 500 }
    );
  }
}
