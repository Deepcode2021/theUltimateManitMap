import { NextResponse } from "next/server";
import { requireAdminApiAuth } from "@/lib/admin/auth";
import {
  exportDiscoveryCsv,
  exportDiscoveryGeoJson,
} from "@/lib/admin/discovery/engine";
import { SupabaseCampusRepo } from "@/lib/admin/supabase-repo";

export async function GET(req: Request) {
  const auth = await requireAdminApiAuth("export_data");
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const format = (searchParams.get("format") ?? "csv").toLowerCase();
    const repo = new SupabaseCampusRepo();
    const { sources, candidates } = await repo.fetchDiscoveryData(auth.session.profile);

    if (format === "geojson") {
      const fc = exportDiscoveryGeoJson(candidates, sources);
      return new NextResponse(JSON.stringify(fc, null, 2), {
        status: 200,
        headers: {
          "Content-Type": "application/geo+json",
          "Content-Disposition": 'attachment; filename="manit-discovery-candidates.geojson"',
        },
      });
    }

    const csvText = exportDiscoveryCsv(candidates);
    return new NextResponse(csvText, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="manit-discovery-candidates.csv"',
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Discovery export failed." },
      { status: 500 }
    );
  }
}
