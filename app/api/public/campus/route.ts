import { NextResponse } from "next/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET() {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({
      source: "static_processed",
      type: "FeatureCollection",
      features: [],
      labels: [],
    });
  }

  try {
    const sb = await createSupabaseServerClient();
    const [{ data, error }, { data: bldData }, { data: entData }, lblRes] = await Promise.all([
      sb
        .from("outdoor_geometries")
        .select("geometry_id, entity_type, entity_id, origin_kind, osm_id, label, category, geom")
        .eq("publish_status", "PUBLISHED")
        .is("archived_at", null)
        .neq("origin_kind", "osm_original"),
      sb
        .from("buildings")
        .select("building_id, name, category")
        .eq("publish_status", "PUBLISHED")
        .is("archived_at", null),
      sb
        .from("entrances")
        .select("entrance_id, building_id, floor_id, name, entrance_type, is_accessible, geom")
        .eq("publish_status", "PUBLISHED")
        .is("archived_at", null),
      sb
        .from("map_labels")
        .select(
          "label_id, entity_type, entity_id, building_id, floor_id, coordinate_space, lng, lat, local_x, local_y, label_text, label_code, show_name, show_code, font_size, text_color, bg_color, outline_color, priority, min_zoom, max_zoom, is_visible, verification_status, publish_status"
        )
        .eq("publish_status", "PUBLISHED")
        .is("archived_at", null)
        .eq("is_visible", true),
    ]);

    if (error) {
      return NextResponse.json({
        source: "static_fallback",
        type: "FeatureCollection",
        features: [],
        labels: [],
        notice: `Live Supabase overlay unavailable (${error.message}); displaying static campus layers.`,
      });
    }

    const buildingById = new Map(
      (bldData ?? []).map((b) => [b.building_id as string, b as { building_id: string; name: string; category: string }])
    );

    const geomFeatures = (data ?? []).map((row) => {
      const bld = row.entity_id ? buildingById.get(row.entity_id) : undefined;
      return {
        type: "Feature",
        id: row.geometry_id,
        properties: {
          geometry_id: row.geometry_id,
          entity_type: row.entity_type,
          entity_id: row.entity_id,
          origin_kind: row.origin_kind,
          osm_id: row.osm_id,
          label: row.label ?? bld?.name ?? null,
          building_name: bld?.name ?? null,
          category: bld?.category ?? row.category ?? null,
        },
        geometry: row.geom,
      };
    });

    const entranceFeatures = (entData ?? [])
      .filter((e) => Boolean(e.geom))
      .map((e) => {
        const bld = e.building_id ? buildingById.get(e.building_id) : undefined;
        return {
          type: "Feature",
          id: `ent-${e.entrance_id}`,
          properties: {
            geometry_id: e.entrance_id,
            entrance_id: e.entrance_id,
            entity_type: "entrance",
            entity_id: e.building_id ?? null,
            origin_kind: "published_app",
            osm_id: null,
            label: e.name,
            building_name: bld?.name ?? null,
            category: e.entrance_type ?? "entrance",
            is_accessible: Boolean(e.is_accessible),
          },
          geometry: e.geom,
        };
      });

    const features = [...geomFeatures, ...entranceFeatures];

    return NextResponse.json({
      source: "supabase_published",
      type: "FeatureCollection",
      features,
      labels: lblRes.error ? [] : lblRes.data ?? [],
    });
  } catch (err) {
    return NextResponse.json({
      source: "static_fallback",
      type: "FeatureCollection",
      features: [],
      labels: [],
      notice:
        err instanceof Error
          ? `Live Supabase overlay unavailable (${err.message}); displaying static campus layers.`
          : "Live Supabase overlay unavailable; displaying static campus layers.",
    });
  }
}
