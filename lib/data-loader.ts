import fs from "fs";
import path from "path";
import type {
  BuildingRecord,
  CampusDataset,
  DepartmentRecord,
  FacilityRecord,
  FloorRecord,
  HostelRecord,
  OsmBuildingMapSelection,
  OsmMatchRecord,
  OsmPoiClientItem,
  OsmSummary,
  RoomRecord,
} from "./types";
import { isSupabaseConfigured } from "./supabase/config";
import { createSupabaseServerClient } from "./supabase/server";
import type { IndoorGeometryRecord } from "./admin/types";

const PROCESSED_DIR = path.join(process.cwd(), "data", "processed");
const GEOJSON_DIR = path.join(process.cwd(), "public", "geojson");

function readJsonFile<T>(filePath: string): T {
  const raw = fs.readFileSync(filePath, "utf-8");
  return JSON.parse(raw) as T;
}

export function computeGeoJsonCentroid(rawGeom: unknown): [number, number] | null {
  let geom = rawGeom;
  if (typeof geom === "string") {
    try {
      geom = JSON.parse(geom);
    } catch {
      return null;
    }
  }
  if (!geom || typeof geom !== "object") return null;
  const g = geom as { type?: string; coordinates?: unknown };
  if (g.type === "Point" && Array.isArray(g.coordinates) && g.coordinates.length >= 2) {
    return [Number(g.coordinates[0]), Number(g.coordinates[1])];
  }
  let ring: [number, number][] | null = null;
  if (g.type === "Polygon" && Array.isArray(g.coordinates)) {
    const outer = (g.coordinates as unknown[][])[0];
    if (Array.isArray(outer)) ring = outer as [number, number][];
  } else if (g.type === "MultiPolygon" && Array.isArray(g.coordinates)) {
    const firstPoly = (g.coordinates as unknown[][][])[0]?.[0];
    if (Array.isArray(firstPoly)) ring = firstPoly as [number, number][];
  }
  if (!ring || ring.length === 0) return null;
  let sx = 0;
  let sy = 0;
  let count = 0;
  for (const pt of ring) {
    if (Array.isArray(pt) && pt.length >= 2) {
      sx += Number(pt[0]);
      sy += Number(pt[1]);
      count += 1;
    }
  }
  if (count === 0) return null;
  return [Number((sx / count).toFixed(7)), Number((sy / count).toFixed(7))];
}

export interface PublishedOutdoorRowForLabel {
  geometry_id: string;
  entity_type: string;
  entity_id: string | null;
  origin_kind: string;
  osm_id: string | null;
  label: string | null;
  category: string | null;
  geom: unknown;
}

/**
 * Merges live Supabase buildings and published outdoor_geometries into the map's
 * landmark label array so updated or newly published buildings (e.g. Hostel 10)
 * appear with the same clickable white label pills as static OSM buildings.
 */
export function mergePublishedBuildingLandmarks(params: {
  staticNamedBuildings: OsmBuildingMapSelection[];
  staticFeaturesByOsmId?: Map<string, OsmBuildingMapSelection>;
  liveBuildings: BuildingRecord[];
  publishedOutdoorRows: PublishedOutdoorRowForLabel[];
}): OsmBuildingMapSelection[] {
  const {
    staticNamedBuildings,
    staticFeaturesByOsmId = new Map(),
    liveBuildings,
    publishedOutdoorRows,
  } = params;

  const liveById = new Map(liveBuildings.map((b) => [b.building_id, b]));
  const result: OsmBuildingMapSelection[] = staticNamedBuildings.map((lm) => {
    const live = lm.primary_building_id ? liveById.get(lm.primary_building_id) : undefined;
    if (!live) return { ...lm };
    return {
      ...lm,
      name: live.name,
      levels: live.floors_declared ?? lm.levels,
      linked_buildings: [
        {
          building_id: live.building_id,
          name: live.name,
          category: live.category,
          match_status: live.osm_match_status,
          verification_status: live.verification_status,
        },
      ],
    };
  });

  const findExistingIdx = (buildingId: string | null, osmId: string | null) =>
    result.findIndex(
      (x) =>
        (buildingId && x.primary_building_id === buildingId) ||
        (osmId && x.osm_id === osmId)
    );

  // 1. Add / update labels for non-OSM published geometries (e.g. Admin Map Editor updates)
  for (const row of publishedOutdoorRows) {
    if (row.origin_kind === "osm_original") continue;
    const live = row.entity_id ? liveById.get(row.entity_id) : undefined;
    if (row.entity_type !== "building" && !live) continue;
    const displayName = live?.name ?? row.label;
    if (!displayName) continue;
    const centroid = computeGeoJsonCentroid(row.geom) ?? live?.centroid ?? null;
    if (!centroid) continue;

    const existingIdx = findExistingIdx(row.entity_id, row.osm_id);
    const mergedItem: OsmBuildingMapSelection = {
      osm_id: row.osm_id ?? row.geometry_id,
      osm_type: "application",
      name: displayName,
      building: live?.category ?? row.category ?? "yes",
      levels: live?.floors_declared ?? null,
      inside_campus: true,
      match_classification: "matched_manit_building",
      primary_building_id: live?.building_id ?? row.entity_id ?? null,
      linked_buildings: live
        ? [
            {
              building_id: live.building_id,
              name: live.name,
              category: live.category,
              match_status: live.osm_match_status,
              verification_status: live.verification_status,
            },
          ]
        : [],
      centroid,
      tags: { origin_kind: row.origin_kind },
    };

    if (existingIdx >= 0) {
      result[existingIdx] = mergedItem;
    } else {
      result.push(mergedItem);
    }
  }

  // 2. Ensure any live building with a mapped centroid or linked unnamed OSM way also shows a label
  for (const b of liveBuildings) {
    if (findExistingIdx(b.building_id, b.osm_ids[0] ?? null) >= 0) continue;
    const staticOsm = b.osm_ids
      .map((oid) => staticFeaturesByOsmId.get(oid))
      .find(Boolean);
    const centroid = b.centroid ?? staticOsm?.centroid ?? null;
    if (!centroid) continue;

    result.push({
      osm_id: b.osm_ids[0] ?? staticOsm?.osm_id ?? b.building_id,
      osm_type: staticOsm?.osm_type ?? "application",
      name: b.name,
      building: b.category,
      levels: b.floors_declared ?? null,
      inside_campus: true,
      match_classification: "matched_manit_building",
      primary_building_id: b.building_id,
      linked_buildings: [
        {
          building_id: b.building_id,
          name: b.name,
          category: b.category,
          match_status: b.osm_match_status,
          verification_status: b.verification_status,
        },
      ],
      centroid,
      tags: staticOsm?.tags ?? { origin_kind: "supabase_live" },
    });
  }

  return result;
}

export interface PublishedIndoorBundle {
  floorPlanUrls: Record<string, string>;
  floorDimensions: Record<string, { width: number; height: number }>;
  indoorGeometries: IndoorGeometryRecord[];
}

export async function loadCampusAppData(): Promise<{
  dataset: CampusDataset;
  osmMatches: OsmMatchRecord[];
  osmSummary: OsmSummary;
  campusPois: OsmPoiClientItem[];
  namedOsmBuildings: OsmBuildingMapSelection[];
  publishedIndoor: PublishedIndoorBundle;
  dataSourceMode: "supabase_live" | "processed_snapshot";
}> {
  const baseDataset = readJsonFile<CampusDataset>(
    path.join(PROCESSED_DIR, "campus_dataset.json")
  );
  const osmMatches = readJsonFile<OsmMatchRecord[]>(
    path.join(PROCESSED_DIR, "osm_matches.json")
  );
  const osmSummary = readJsonFile<OsmSummary>(
    path.join(PROCESSED_DIR, "osm_summary.json")
  );

  const poisGeojson = readJsonFile<{
    features: Array<{
      properties: OsmPoiClientItem;
      geometry: { coordinates: [number, number] };
    }>;
  }>(path.join(GEOJSON_DIR, "pois.geojson"));

  const campusPois: OsmPoiClientItem[] = poisGeojson.features.map((feat) => ({
    ...feat.properties,
    coordinates: feat.geometry.coordinates,
  }));

  const buildingsGeojson = readJsonFile<{
    features: Array<{
      properties: Omit<OsmBuildingMapSelection, "linked_buildings"> & {
        linked_buildings?: OsmBuildingMapSelection["linked_buildings"] | string;
        has_osm_name?: boolean;
      };
    }>;
  }>(path.join(GEOJSON_DIR, "buildings.geojson"));

  const staticFeatureByOsmId = new Map<string, OsmBuildingMapSelection>();
  for (const f of buildingsGeojson.features) {
    if (f.properties.osm_id) {
      staticFeatureByOsmId.set(f.properties.osm_id, {
        osm_id: f.properties.osm_id,
        osm_type: f.properties.osm_type,
        name: f.properties.name,
        building: f.properties.building,
        levels: f.properties.levels,
        inside_campus: f.properties.inside_campus,
        match_classification: f.properties.match_classification,
        primary_building_id: f.properties.primary_building_id,
        linked_buildings: Array.isArray(f.properties.linked_buildings)
          ? f.properties.linked_buildings
          : [],
        centroid: f.properties.centroid,
        tags: f.properties.tags ?? {},
      });
    }
  }

  const namedOsmBuildings: OsmBuildingMapSelection[] = buildingsGeojson.features
    .filter((f) => f.properties.inside_campus && f.properties.has_osm_name)
    .map((f) => ({
      osm_id: f.properties.osm_id,
      osm_type: f.properties.osm_type,
      name: f.properties.name,
      building: f.properties.building,
      levels: f.properties.levels,
      inside_campus: f.properties.inside_campus,
      match_classification: f.properties.match_classification,
      primary_building_id: f.properties.primary_building_id,
      linked_buildings: Array.isArray(f.properties.linked_buildings)
        ? f.properties.linked_buildings
        : [],
      centroid: f.properties.centroid,
      tags: f.properties.tags ?? {},
    }));

  const emptyIndoor: PublishedIndoorBundle = {
    floorPlanUrls: {},
    floorDimensions: {},
    indoorGeometries: [],
  };

  if (!isSupabaseConfigured()) {
    return {
      dataset: baseDataset,
      osmMatches,
      osmSummary,
      campusPois,
      namedOsmBuildings,
      publishedIndoor: emptyIndoor,
      dataSourceMode: "processed_snapshot",
    };
  }

  try {
    const sb = await createSupabaseServerClient();
    const [bldRes, deptRes, hostelRes, floorRes, roomRes, facRes, indRes, geomRes] =
      await Promise.all([
        sb
          .from("buildings")
          .select("*")
          .eq("publish_status", "PUBLISHED")
          .is("archived_at", null)
          .order("building_id"),
        sb
          .from("departments")
          .select("*")
          .eq("publish_status", "PUBLISHED")
          .is("archived_at", null)
          .order("department_id"),
        sb
          .from("hostels")
          .select("*")
          .eq("publish_status", "PUBLISHED")
          .is("archived_at", null)
          .order("hostel_id"),
        sb
          .from("floors")
          .select("*")
          .eq("publish_status", "PUBLISHED")
          .is("archived_at", null)
          .order("floor_order"),
        sb
          .from("rooms")
          .select("*")
          .eq("publish_status", "PUBLISHED")
          .is("archived_at", null)
          .order("room_id"),
        sb
          .from("facilities")
          .select("*")
          .eq("publish_status", "PUBLISHED")
          .is("archived_at", null)
          .order("poi_id"),
        sb
          .from("indoor_geometries")
          .select("*")
          .eq("publish_status", "PUBLISHED")
          .is("archived_at", null),
        sb
          .from("outdoor_geometries")
          .select("geometry_id, entity_type, entity_id, origin_kind, osm_id, label, category, geom")
          .eq("publish_status", "PUBLISHED")
          .is("archived_at", null),
      ]);

    // If Supabase database hasn't been seeded yet, return static snapshot gracefully
    if (!bldRes.data || bldRes.data.length === 0) {
      return {
        dataset: baseDataset,
        osmMatches,
        osmSummary,
        campusPois,
        namedOsmBuildings,
        publishedIndoor: emptyIndoor,
        dataSourceMode: "processed_snapshot",
      };
    }

    const staticByBld = new Map(baseDataset.buildings.map((b) => [b.building_id, b]));
    const staticHostelById = new Map(baseDataset.hostels.map((h) => [h.hostel_id, h]));

    const departments: DepartmentRecord[] = (deptRes.data ?? []).map((d) => ({
      department_id: d.department_id,
      name: d.name,
      type: d.dept_type ?? "Academic",
      building_id: d.building_id,
      building_raw: d.building_id ?? "UNRESOLVED",
      floor: d.floor_label,
      hod_office_room: d.hod_office_room,
      dept_office_room: d.dept_office_room,
      official_url: d.official_url,
      verification_status: d.verification_status,
      origin: "supabase",
      source_ids: d.source_ids ?? [],
      notes: d.notes,
    }));

    const floors: FloorRecord[] = (floorRes.data ?? []).map((f) => ({
      floor_id: f.floor_id,
      building_id: f.building_id,
      floor_name: f.floor_name,
      floor_number: f.floor_number !== null ? String(f.floor_number) : null,
      verification_status: f.verification_status,
      source_ids: f.source_ids ?? [],
      notes: f.notes,
    }));

    const rooms: RoomRecord[] = (roomRes.data ?? []).map((r) => ({
      room_id: r.room_id,
      building_id: r.building_id,
      building_as_sourced: r.building_id,
      floor: r.floor_id,
      room_number: r.room_number,
      room_name: r.room_name,
      room_type: r.room_type,
      department: r.department_id,
      person: r.person_name,
      evidence: r.evidence,
      verification_status: r.verification_status,
      v01_claimed_confidence: null,
      source_ids: r.source_ids ?? [],
      notes: r.notes,
    }));

    const hostels: HostelRecord[] = (hostelRes.data ?? []).map((h) => ({
      hostel_id: h.hostel_id,
      hostel_number: h.hostel_number,
      official_name: h.official_name,
      gender: h.gender,
      building_id: h.building_id,
      room_data_status: h.room_data_status,
      allocation_historical: h.allocation_historical,
      verification_status: h.verification_status,
      source_ids: h.source_ids ?? [],
      notes: h.notes,
      room_ranges: staticHostelById.get(h.hostel_id)?.room_ranges ?? [],
    }));

    const facilities: FacilityRecord[] = (facRes.data ?? []).map((f) => ({
      poi_id: f.poi_id,
      name: f.name,
      type: f.facility_type,
      building_id: f.building_id,
      building_raw: f.building_id,
      coordinates_status: f.geom ? "PUBLISHED_COORD" : "NOT_FOUND",
      source_ids: f.source_ids ?? [],
      note: f.notes,
    }));

    const floorPlanUrls: Record<string, string> = {};
    const floorDimensions: Record<string, { width: number; height: number }> = {};
    for (const f of floorRes.data ?? []) {
      floorDimensions[f.floor_id] = {
        width: Number(f.local_width ?? 1000),
        height: Number(f.local_height ?? 700),
      };
      if (f.floor_plan_path) {
        const { data: pubUrl } = sb.storage
          .from("campus-assets")
          .getPublicUrl(f.floor_plan_path);
        floorPlanUrls[f.floor_id] = pubUrl.publicUrl;
      }
    }

    const indoorGeometries = (indRes.data ?? []) as IndoorGeometryRecord[];
    const outdoorRows = (geomRes.data ?? []) as PublishedOutdoorRowForLabel[];
    const geomByEntity = new Map<string, [number, number]>();
    const appGeomIdsByEntity = new Map<string, string[]>();
    const priorityRank = (k: string) =>
      k === "published_app" ? 0 : k === "confirmed_manit" ? 1 : k === "proposed_app" ? 2 : 3;
    const sortedOutdoorRows = [...outdoorRows].sort(
      (a, b) => priorityRank(a.origin_kind) - priorityRank(b.origin_kind)
    );
    for (const g of sortedOutdoorRows) {
      if (!g.entity_id) continue;
      if (g.origin_kind !== "osm_original") {
        const list = appGeomIdsByEntity.get(g.entity_id) ?? [];
        list.push(g.geometry_id);
        if (g.osm_id) list.push(g.osm_id);
        appGeomIdsByEntity.set(g.entity_id, list);
      }
      if (!geomByEntity.has(g.entity_id)) {
        const c = computeGeoJsonCentroid(g.geom);
        if (c) geomByEntity.set(g.entity_id, c);
      }
    }

    const buildings: BuildingRecord[] = bldRes.data.map((b) => {
      const prevStatic = staticByBld.get(b.building_id);
      const bFloors = floors.filter((f) => f.building_id === b.building_id);
      const bRooms = rooms.filter((r) => r.building_id === b.building_id);
      const bDepts = departments
        .filter((d) => d.building_id === b.building_id)
        .map((d) => ({ department_id: d.department_id, name: d.name }));
      const hasIndoorGeom = indoorGeometries.some((g) => g.building_id === b.building_id);
      const staticOsm = b.osm_source_id ? staticFeatureByOsmId.get(b.osm_source_id) : undefined;
      const centroid =
        geomByEntity.get(b.building_id) ??
        prevStatic?.centroid ??
        staticOsm?.centroid ??
        null;
      const mergedOsmIds = Array.from(
        new Set([
          ...(b.osm_source_id ? [b.osm_source_id] : prevStatic?.osm_ids ?? []),
          ...(appGeomIdsByEntity.get(b.building_id) ?? []),
        ])
      );

      return {
        building_id: b.building_id,
        name: b.name,
        alternate_names: b.common_name,
        category: b.category,
        hostel_id: hostels.find((h) => h.building_id === b.building_id)?.hostel_id ?? null,
        description: b.description,
        floors_declared: b.floors_declared,
        floors_status: b.floors_status,
        coordinates_status: centroid ? "OSM_CANDIDATE" : "NOT_FOUND",
        centroid,
        candidate_centroids: centroid ? [centroid] : prevStatic?.candidate_centroids ?? [],
        osm_match_status: (b.osm_match_status ?? "unmatched") as BuildingRecord["osm_match_status"],
        osm_ids: mergedOsmIds,
        osm_match_reason:
          b.osm_match_reason ??
          prevStatic?.osm_match_reason ??
          "Managed in campus database.",
        footprint_available: Boolean(centroid || b.osm_source_id),
        mapping_note: b.mapping_note,
        v01_claimed_confidence: prevStatic?.v01_claimed_confidence ?? null,
        verification_status: b.verification_status,
        origin: "supabase",
        source_ids: b.source_ids ?? [],
        notes: b.notes,
        is_provisional: Boolean(b.is_provisional),
        indoor_status: hasIndoorGeom
          ? "partial_room_list_only"
          : prevStatic?.indoor_status ?? (bRooms.length > 0 ? "partial_room_list_only" : "unavailable"),
        indoor_note:
          hasIndoorGeom
            ? "Published floor-local indoor geometries are available in the Indoor Explorer."
            : prevStatic?.indoor_note ??
              "Indoor floor plans and spatial room layouts are unavailable.",
        floors: bFloors,
        rooms: bRooms,
        library_spaces_count:
          b.building_id === "MANIT-B06" ? baseDataset.library_spaces.length : 0,
        departments: bDepts,
      };
    });

    const liveDataset: CampusDataset = {
      ...baseDataset,
      buildings,
      departments,
      hostels,
      floors,
      rooms,
      facilities,
      summary: {
        ...baseDataset.summary,
        buildings_total: buildings.length,
        departments_total: departments.length,
        hostels_total: hostels.length,
        floors_total: floors.length,
        rooms_total: rooms.length,
        facilities_total: facilities.length,
      },
    };

    const mergedNamedBuildings = mergePublishedBuildingLandmarks({
      staticNamedBuildings: namedOsmBuildings,
      staticFeaturesByOsmId: staticFeatureByOsmId,
      liveBuildings: buildings,
      publishedOutdoorRows: outdoorRows,
    });

    return {
      dataset: liveDataset,
      osmMatches,
      osmSummary,
      campusPois,
      namedOsmBuildings: mergedNamedBuildings,
      publishedIndoor: {
        floorPlanUrls,
        floorDimensions,
        indoorGeometries,
      },
      dataSourceMode: "supabase_live",
    };
  } catch {
    return {
      dataset: baseDataset,
      osmMatches,
      osmSummary,
      campusPois,
      namedOsmBuildings,
      publishedIndoor: emptyIndoor,
      dataSourceMode: "processed_snapshot",
    };
  }
}
