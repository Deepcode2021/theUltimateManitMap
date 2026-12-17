import type {
  DiscoveryCandidateRecord,
  GeoJsonGeometry,
  ManagedBuilding,
  ManagedDepartment,
  ManagedEntrance,
  ManagedFacility,
  ManagedFloor,
  ManagedHostel,
  ManagedRoom,
  OutdoorGeometryRecord,
} from "../types";
import { computeGeometryCentroid, haversineMeters } from "./engine";

export interface NearbyBuildingSummary {
  building: ManagedBuilding;
  geometry: GeoJsonGeometry | null;
  centroid: [number, number];
  distanceMeters: number;
  departmentNames: string[];
}

export interface DiscoveryTargetContext {
  targetBuilding: ManagedBuilding | null;
  targetEntityKind: "building" | "department" | "hostel" | "facility" | null;
  targetEntityName: string | null;
  targetGeometryRecords: OutdoorGeometryRecord[];
  primaryTargetGeometry: GeoJsonGeometry | null;
  candidateGeometry: GeoJsonGeometry | null;
  candidateCentroid: [number, number] | null;
  targetCentroid: [number, number] | null;
  distanceMeters: number | null;
  linkedDepartments: ManagedDepartment[];
  linkedHostels: ManagedHostel[];
  linkedFacilities: ManagedFacility[];
  linkedFloors: ManagedFloor[];
  linkedRoomsCount: number;
  linkedEntrances: ManagedEntrance[];
  nearbyBuildings: NearbyBuildingSummary[];
}

function collectCoords(node: unknown, out: [number, number][]) {
  if (!Array.isArray(node)) return;
  if (
    node.length >= 2 &&
    typeof node[0] === "number" &&
    typeof node[1] === "number" &&
    Number.isFinite(node[0]) &&
    Number.isFinite(node[1])
  ) {
    out.push([node[0], node[1]]);
    return;
  }
  for (const child of node) {
    collectCoords(child, out);
  }
}

export function extractGeoJsonBounds(
  geometries: Array<GeoJsonGeometry | null | undefined>,
  extraPoints: Array<[number, number] | null | undefined> = []
): [[number, number], [number, number]] | null {
  const pts: [number, number][] = [];
  for (const g of geometries) {
    if (g?.coordinates) {
      collectCoords(g.coordinates, pts);
    }
  }
  for (const p of extraPoints) {
    if (p && Number.isFinite(p[0]) && Number.isFinite(p[1])) {
      pts.push(p);
    }
  }
  if (pts.length === 0) return null;

  let minLng = pts[0][0];
  let maxLng = pts[0][0];
  let minLat = pts[0][1];
  let maxLat = pts[0][1];

  for (const [lng, lat] of pts) {
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }

  return [
    [minLng, minLat],
    [maxLng, maxLat],
  ];
}

function resolveBuildingGeometryRecords(
  building: ManagedBuilding,
  outdoorGeometries: OutdoorGeometryRecord[]
): OutdoorGeometryRecord[] {
  const matches = outdoorGeometries.filter(
    (g) =>
      !g.archived_at &&
      (g.entity_id === building.building_id ||
        (building.osm_source_id && g.osm_id === building.osm_source_id))
  );
  const rank = (kind: OutdoorGeometryRecord["origin_kind"]) => {
    if (kind === "published_app") return 0;
    if (kind === "confirmed_manit") return 1;
    if (kind === "proposed_app") return 2;
    return 3;
  };
  return matches.sort((a, b) => rank(a.origin_kind) - rank(b.origin_kind));
}

export function resolveDiscoveryContext(params: {
  candidate: DiscoveryCandidateRecord | null;
  targetEntityId: string;
  buildings: ManagedBuilding[];
  departments: ManagedDepartment[];
  hostels: ManagedHostel[];
  facilities: ManagedFacility[];
  floors: ManagedFloor[];
  rooms: ManagedRoom[];
  entrances: ManagedEntrance[];
  outdoorGeometries: OutdoorGeometryRecord[];
}): DiscoveryTargetContext {
  const {
    candidate,
    targetEntityId,
    buildings,
    departments,
    hostels,
    facilities,
    floors,
    rooms,
    entrances,
    outdoorGeometries,
  } = params;

  const candidateGeometry: GeoJsonGeometry | null = candidate
    ? candidate.proposed_geom ??
      (candidate.centroid_lng !== null && candidate.centroid_lat !== null
        ? { type: "Point", coordinates: [candidate.centroid_lng, candidate.centroid_lat] }
        : null)
    : null;

  const candidateCentroid: [number, number] | null = candidate
    ? candidate.centroid_lng !== null && candidate.centroid_lat !== null
      ? [candidate.centroid_lng, candidate.centroid_lat]
      : computeGeometryCentroid(candidateGeometry)
    : null;

  let targetBuilding: ManagedBuilding | null = null;
  let targetEntityKind: DiscoveryTargetContext["targetEntityKind"] = null;
  let targetEntityName: string | null = null;
  let directFacilityPoint: [number, number] | null = null;

  if (targetEntityId) {
    const b = buildings.find((x) => x.building_id === targetEntityId);
    if (b) {
      targetBuilding = b;
      targetEntityKind = "building";
      targetEntityName = b.name;
    } else {
      const d = departments.find((x) => x.department_id === targetEntityId);
      if (d) {
        targetEntityKind = "department";
        targetEntityName = d.name;
        if (d.building_id) {
          targetBuilding = buildings.find((x) => x.building_id === d.building_id) ?? null;
        }
      } else {
        const h = hostels.find((x) => x.hostel_id === targetEntityId);
        if (h) {
          targetEntityKind = "hostel";
          targetEntityName = h.official_name ?? `Hostel ${h.hostel_number}`;
          if (h.building_id) {
            targetBuilding = buildings.find((x) => x.building_id === h.building_id) ?? null;
          }
        } else {
          const f = facilities.find((x) => x.poi_id === targetEntityId);
          if (f) {
            targetEntityKind = "facility";
            targetEntityName = f.name;
            directFacilityPoint = f.coordinates;
            if (f.building_id) {
              targetBuilding = buildings.find((x) => x.building_id === f.building_id) ?? null;
            }
          }
        }
      }
    }
  }

  if (!targetBuilding && candidate?.proposed_building_id) {
    targetBuilding =
      buildings.find((x) => x.building_id === candidate.proposed_building_id) ?? null;
  }

  const targetGeometryRecords = targetBuilding
    ? resolveBuildingGeometryRecords(targetBuilding, outdoorGeometries)
    : [];

  const primaryTargetGeometry: GeoJsonGeometry | null =
    targetGeometryRecords[0]?.geometry ??
    (directFacilityPoint ? { type: "Point", coordinates: directFacilityPoint } : null);

  const targetCentroid =
    computeGeometryCentroid(primaryTargetGeometry) ?? directFacilityPoint ?? null;

  const distanceMeters =
    candidateCentroid && targetCentroid
      ? Math.round(haversineMeters(candidateCentroid, targetCentroid))
      : null;

  const bId = targetBuilding?.building_id ?? null;
  const linkedDepartments = bId
    ? departments.filter((d) => !d.archived_at && d.building_id === bId)
    : [];
  const linkedHostels = bId
    ? hostels.filter((h) => !h.archived_at && h.building_id === bId)
    : [];
  const linkedFacilities = bId
    ? facilities.filter((f) => !f.archived_at && f.building_id === bId)
    : [];
  const linkedFloors = bId
    ? floors
        .filter((f) => !f.archived_at && f.building_id === bId)
        .sort((a, b) => a.floor_order - b.floor_order)
    : [];
  const linkedRoomsCount = bId
    ? rooms.filter((r) => !r.archived_at && r.building_id === bId).length
    : 0;
  const linkedEntrances = bId
    ? entrances.filter((e) => !e.archived_at && e.building_id === bId)
    : [];

  const nearbyBuildings: NearbyBuildingSummary[] = [];
  if (candidateCentroid) {
    for (const b of buildings) {
      if (b.archived_at) continue;
      const bGeoms = resolveBuildingGeometryRecords(b, outdoorGeometries);
      const bGeom = bGeoms[0]?.geometry ?? null;
      const bCent = computeGeometryCentroid(bGeom);
      if (!bCent) continue;
      const dist = Math.round(haversineMeters(candidateCentroid, bCent));
      nearbyBuildings.push({
        building: b,
        geometry: bGeom,
        centroid: bCent,
        distanceMeters: dist,
        departmentNames: departments
          .filter((d) => !d.archived_at && d.building_id === b.building_id)
          .map((d) => d.name),
      });
    }
    nearbyBuildings.sort((a, b) => a.distanceMeters - b.distanceMeters);
  }

  return {
    targetBuilding,
    targetEntityKind,
    targetEntityName,
    targetGeometryRecords,
    primaryTargetGeometry,
    candidateGeometry,
    candidateCentroid,
    targetCentroid,
    distanceMeters,
    linkedDepartments,
    linkedHostels,
    linkedFacilities,
    linkedFloors,
    linkedRoomsCount,
    linkedEntrances,
    nearbyBuildings: nearbyBuildings.slice(0, 5),
  };
}
