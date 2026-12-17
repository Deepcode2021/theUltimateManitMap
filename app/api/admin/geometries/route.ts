import { NextResponse } from "next/server";
import { requireAdminApiAuth } from "@/lib/admin/auth";
import { SupabaseCampusRepo } from "@/lib/admin/supabase-repo";
import type { GeoJsonGeometry, IndoorGeometryRecord, OutdoorGeometryRecord } from "@/lib/admin/types";

export async function POST(req: Request) {
  const auth = await requireAdminApiAuth("edit_geometry");
  if (!auth.ok) return auth.response;

  try {
    const body = (await req.json()) as {
      scope: "outdoor" | "indoor";
      payload: Record<string, unknown>;
    };

    const repo = new SupabaseCampusRepo();
    if (body.scope === "indoor") {
      const p = body.payload as {
        indoor_geom_id?: string;
        building_id: string;
        floor_id: string;
        room_id?: string | null;
        feature_kind: IndoorGeometryRecord["feature_kind"];
        local_geom: IndoorGeometryRecord["local_geom"];
        label?: string | null;
        mode?: "DRAFT" | "PUBLISH";
      };
      const saved = await repo.saveIndoorGeometry(auth.session.profile, {
        ...p,
        mode: p.mode ?? "DRAFT",
      });
      return NextResponse.json({ ok: true, data: saved });
    }

    const p = body.payload as {
      geometry_id?: string;
      entity_type: OutdoorGeometryRecord["entity_type"];
      entity_id: string | null;
      osm_id?: string | null;
      label: string | null;
      category: string | null;
      source_geometry_id?: string | null;
      geometry: GeoJsonGeometry;
      mode?: "DRAFT" | "SUBMIT_REVIEW" | "PUBLISH";
    };
    const saved = await repo.saveOutdoorGeometry(auth.session.profile, {
      ...p,
      mode: p.mode ?? "DRAFT",
    });
    return NextResponse.json({ ok: true, data: saved });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to save geometry.";
    const status = msg.startsWith("Forbidden") ? 403 : 400;
    return NextResponse.json({ error: msg }, { status });
  }
}

export async function DELETE(req: Request) {
  const auth = await requireAdminApiAuth("archive_restore");
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(req.url);
    const rawBody = await req.json().catch(() => ({}));
    const body = (typeof rawBody === "object" && rawBody !== null ? rawBody : {}) as {
      scope?: "outdoor" | "indoor";
      id?: string;
    };
    const scope = body.scope ?? (url.searchParams.get("scope") as "outdoor" | "indoor" | null);
    const id = body.id ?? url.searchParams.get("id");

    if (!scope || !id) {
      return NextResponse.json(
        { error: "scope ('outdoor' | 'indoor') and id are required." },
        { status: 400 }
      );
    }

    const repo = new SupabaseCampusRepo();
    if (scope === "indoor") {
      const archived = await repo.archiveIndoorGeometry(auth.session.profile, id);
      return NextResponse.json({ ok: true, data: archived });
    }

    const archived = await repo.archiveOutdoorGeometry(auth.session.profile, id);
    return NextResponse.json({ ok: true, data: archived });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to delete geometry.";
    const status =
      msg.startsWith("Forbidden") || msg.includes("Protected") ? 403 : 400;
    return NextResponse.json({ error: msg }, { status });
  }
}
