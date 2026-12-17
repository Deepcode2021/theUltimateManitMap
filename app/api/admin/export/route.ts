import { NextResponse } from "next/server";
import { requireAdminApiAuth } from "@/lib/admin/auth";
import { exportCampusWorkbook } from "@/lib/admin/importer";
import { SupabaseCampusRepo } from "@/lib/admin/supabase-repo";

export async function GET(req: Request) {
  const auth = await requireAdminApiAuth("export_data");
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const format = searchParams.get("format") ?? "xlsx";
    const repo = new SupabaseCampusRepo();
    const snapshot = await repo.fetchFullAdminSnapshot(auth.session.profile);

    if (format === "geojson") {
      const fc = {
        type: "FeatureCollection",
        features: snapshot.outdoorGeometries.map((g) => ({
          type: "Feature",
          id: g.geometry_id,
          properties: {
            geometry_id: g.geometry_id,
            entity_type: g.entity_type,
            entity_id: g.entity_id,
            origin_kind: g.origin_kind,
            osm_id: g.osm_id,
            label: g.label,
            category: g.category,
            publish_status: g.publish_status,
          },
          geometry: g.geometry,
        })),
      };
      return new NextResponse(JSON.stringify(fc, null, 2), {
        status: 200,
        headers: {
          "Content-Type": "application/geo+json",
          "Content-Disposition": 'attachment; filename="manit-campus-geometries.geojson"',
        },
      });
    }

    const buffer = await exportCampusWorkbook(snapshot);
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="manit-campus-export.xlsx"',
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Export failed." },
      { status: 500 }
    );
  }
}
