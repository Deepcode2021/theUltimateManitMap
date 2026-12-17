import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { CampusDataset } from "@/lib/types";
import type { AdminProfile, GeoJsonGeometry } from "@/lib/admin/types";
import {
  AdminCampusService,
  buildStateFromProcessedDataset,
} from "@/lib/admin/service";
import {
  isTerraDrawGuidanceFeature,
  normalizeGeometryForTerraDraw,
} from "@/lib/admin/terra-draw-helpers";
import {
  DEFAULT_SNAP_CONFIG,
  calculatePolygonAreaSqMeters,
  calculatePolylineLengthMeters,
  computeGeometryBbox,
  deleteVertexFromGeometry,
  findClosestSnapHit,
  generateLocalGridGeoJson,
  insertVertexOnEdge,
  measureGeometry,
  mergePolygons,
  projectToLocalMeters,
  rotateGeometryDegrees,
  scaleGeometry,
  snapCoordToLocalGrid,
  splitPolygonByLine,
  translateGeometryMeters,
  unprojectFromLocalMeters,
  updateVertexCoordinate,
  type LngLat,
} from "@/lib/admin/gis/geometry-ops";
import { POST as entitiesPostHandler } from "@/app/api/admin/entities/route";

const PROCESSED_DATASET_PATH = path.join(
  process.cwd(),
  "data",
  "processed",
  "campus_dataset.json"
);
const BUILDINGS_GEOJSON_PATH = path.join(
  process.cwd(),
  "public",
  "geojson",
  "buildings.geojson"
);

function loadRealService(): AdminCampusService {
  const dataset = JSON.parse(
    fs.readFileSync(PROCESSED_DATASET_PATH, "utf-8")
  ) as CampusDataset;
  const geo = JSON.parse(
    fs.readFileSync(BUILDINGS_GEOJSON_PATH, "utf-8")
  ) as { features: Parameters<typeof buildStateFromProcessedDataset>[1] };
  return new AdminCampusService(buildStateFromProcessedDataset(dataset, geo.features));
}

const OWNER: AdminProfile = {
  user_id: "user-owner-1",
  email: "owner@manit.ac.in",
  display_name: "MANIT Owner",
  role: "OWNER",
  can_publish_directly: true,
  is_active: true,
};

const ADMIN: AdminProfile = {
  user_id: "user-admin-1",
  email: "admin@manit.ac.in",
  display_name: "Campus Admin",
  role: "ADMIN",
  can_publish_directly: true,
  is_active: true,
};

const EDITOR: AdminProfile = {
  user_id: "user-editor-1",
  email: "editor@manit.ac.in",
  display_name: "Survey Editor",
  role: "EDITOR",
  can_publish_directly: false,
  is_active: true,
};

function makeSquarePolygon(
  center: LngLat,
  halfWidthMeters: number,
  halfHeightMeters: number
): GeoJsonGeometry {
  const sw = unprojectFromLocalMeters([-halfWidthMeters, -halfHeightMeters], center);
  const se = unprojectFromLocalMeters([halfWidthMeters, -halfHeightMeters], center);
  const ne = unprojectFromLocalMeters([halfWidthMeters, halfHeightMeters], center);
  const nw = unprojectFromLocalMeters([-halfWidthMeters, halfHeightMeters], center);
  return {
    type: "Polygon",
    coordinates: [[sw, se, ne, nw, sw]],
  };
}

describe("Phase B — Advanced Outdoor GIS Editor", () => {
  it("recognizes rectangle and circle Terra Draw sketches as editable geometries", () => {
    expect(
      isTerraDrawGuidanceFeature({ id: "r1", properties: { mode: "rectangle" } })
    ).toBe(false);
    expect(
      isTerraDrawGuidanceFeature({ id: "c1", properties: { mode: "circle" } })
    ).toBe(false);
    expect(
      isTerraDrawGuidanceFeature({ id: "m1", properties: { mode: "select", midPoint: true } })
    ).toBe(true);
  });

  it("inserts, updates, and deletes vertices safely while preserving closed rings", () => {
    const base = makeSquarePolygon([77.4083, 23.2143], 20, 10);

    const withMidpoint = insertVertexOnEdge(base, 0);
    const outerMid = (withMidpoint.coordinates as LngLat[][])[0];
    expect(outerMid).toHaveLength(6);

    const shiftedCoord = unprojectFromLocalMeters([-25, -15], [77.4083, 23.2143]);
    const movedFirst = updateVertexCoordinate(withMidpoint, 0, shiftedCoord);
    const movedOuter = (movedFirst.coordinates as LngLat[][])[0];
    expect(movedOuter[0]).toEqual(shiftedCoord);
    // Closing vertex stays synced with vertex 0
    expect(movedOuter[movedOuter.length - 1]).toEqual(shiftedCoord);

    const deleted = deleteVertexFromGeometry(movedFirst, 1);
    expect((deleted.coordinates as LngLat[][])[0]).toHaveLength(5);

    // Rejects deleting below minimum 3 distinct polygon vertices
    expect(() =>
      deleteVertexFromGeometry(
        {
          type: "Polygon",
          coordinates: [
            [
              [77.408, 23.214],
              [77.4082, 23.214],
              [77.4082, 23.2142],
              [77.408, 23.214],
            ],
          ],
        },
        0
      )
    ).toThrow(/at least 3 distinct vertices/);
  });

  it("measures distances and areas and applies translate/rotate/scale transforms accurately", () => {
    const center: LngLat = [77.4083, 23.2143];
    const rect = makeSquarePolygon(center, 25, 15); // 50m x 30m = 1500 m2

    const metrics = measureGeometry(rect);
    expect(metrics.areaSqMeters).toBeGreaterThan(1480);
    expect(metrics.areaSqMeters).toBeLessThan(1520);
    expect(metrics.perimeterMeters).toBeGreaterThan(158);
    expect(metrics.perimeterMeters).toBeLessThan(162);

    const rotated = rotateGeometryDegrees(rect, 90);
    const rotMetrics = measureGeometry(rotated);
    expect(rotMetrics.areaSqMeters).toBeCloseTo(metrics.areaSqMeters, 0);

    const scaled = scaleGeometry(rect, 2);
    expect(measureGeometry(scaled).areaSqMeters).toBeCloseTo(metrics.areaSqMeters * 4, -1);

    const moved = translateGeometryMeters(rect, 50, 0);
    const dx = projectToLocalMeters(measureGeometry(moved).centroid!, center)[0];
    expect(dx).toBeGreaterThan(48);
    expect(dx).toBeLessThan(52);

    const lineLen = calculatePolylineLengthMeters([
      center,
      unprojectFromLocalMeters([100, 0], center),
    ]);
    expect(lineLen).toBeGreaterThan(99);
    expect(lineLen).toBeLessThan(101);
  });

  it("snaps to vertices before edges, honors layer filters, and generates local metric grids", () => {
    const origin: LngLat = [77.4083, 23.2143];
    const building = makeSquarePolygon(origin, 20, 20);
    const road: GeoJsonGeometry = {
      type: "LineString",
      coordinates: [
        unprojectFromLocalMeters([-40, 30], origin),
        unprojectFromLocalMeters([40, 30], origin),
      ],
    };

    const swCorner = (building.coordinates as LngLat[][])[0][0];
    const nearVertexCursor = unprojectFromLocalMeters([2, 1], swCorner);

    // Near building corner: snaps to exact building vertex
    const hitVertex = findClosestSnapHit(
      nearVertexCursor,
      [
        { id: "bld-1", kind: "building", geometry: building },
        { id: "road-1", kind: "road", geometry: road },
      ],
      { ...DEFAULT_SNAP_CONFIG, toleranceMeters: 6 }
    );
    expect(hitVertex?.kind).toBe("vertex");
    expect(hitVertex?.sourceKind).toBe("building");
    expect(hitVertex?.coordinate).toEqual(swCorner);

    // Near road middle when snapToBuildings=false: snaps to road edge
    const nearRoadCursor = unprojectFromLocalMeters([0, 28], origin);
    const hitEdge = findClosestSnapHit(
      nearRoadCursor,
      [
        { id: "bld-1", kind: "building", geometry: building },
        { id: "road-1", kind: "road", geometry: road },
      ],
      { ...DEFAULT_SNAP_CONFIG, snapToBuildings: false, toleranceMeters: 6 }
    );
    expect(hitEdge?.kind).toBe("edge");
    expect(hitEdge?.sourceKind).toBe("road");

    // Grid snapping + GeoJSON generation (checks distance to nearest 10m grid intersection < 5cm)
    const grid = generateLocalGridGeoJson(origin, 10, 50);
    expect(grid.features.length).toBeGreaterThan(10);
    const gridPt = snapCoordToLocalGrid(unprojectFromLocalMeters([14, 27], origin), 10);
    const [gx, gy] = projectToLocalMeters(gridPt, [77.4083382, 23.2142858]);
    expect(Math.abs(gx - Math.round(gx / 10) * 10)).toBeLessThan(0.05);
    expect(Math.abs(gy - Math.round(gy / 10) * 10)).toBeLessThan(0.05);
  });

  it("splits a polygon safely along a bisecting cut line and merges overlapping or disjoint polygons", () => {
    const center: LngLat = [77.4083, 23.2143];
    const square = makeSquarePolygon(center, 20, 20); // 40m x 40m = 1600 m2
    const origArea = calculatePolygonAreaSqMeters(square.coordinates as LngLat[][]);

    const cutLine: GeoJsonGeometry = {
      type: "LineString",
      coordinates: [
        unprojectFromLocalMeters([-5, -35], center),
        unprojectFromLocalMeters([5, 35], center),
      ],
    };

    const splitRes = splitPolygonByLine(square, cutLine);
    expect(splitRes.ok).toBe(true);
    if (!splitRes.ok) return;

    const areaA = calculatePolygonAreaSqMeters(splitRes.polygons[0].coordinates as LngLat[][]);
    const areaB = calculatePolygonAreaSqMeters(splitRes.polygons[1].coordinates as LngLat[][]);
    expect(areaA + areaB).toBeCloseTo(origArea, 0);

    // Invalid cut line with 0 crossings fails cleanly
    const badCut: GeoJsonGeometry = {
      type: "LineString",
      coordinates: [
        unprojectFromLocalMeters([-60, -60], center),
        unprojectFromLocalMeters([-60, 60], center),
      ],
    };
    const badSplit = splitPolygonByLine(square, badCut);
    expect(badSplit.ok).toBe(false);

    // Merging the 2 adjacent split halves restores 1 single Polygon with original area
    const mergedAdjacent = mergePolygons(splitRes.polygons);
    expect(mergedAdjacent.ok).toBe(true);
    if (!mergedAdjacent.ok) return;
    expect(mergedAdjacent.geometry.type).toBe("Polygon");
    expect(mergedAdjacent.isDisjoint).toBe(false);
    expect(measureGeometry(mergedAdjacent.geometry).areaSqMeters).toBeCloseTo(origArea, 0);

    // Merging 2 overlapping boxes produces 1 unified union Polygon (area < sum)
    const boxLeft = makeSquarePolygon(unprojectFromLocalMeters([-10, 0], center), 20, 15);
    const boxRight = makeSquarePolygon(unprojectFromLocalMeters([10, 0], center), 20, 15);
    const unionRes = mergePolygons([boxLeft, boxRight]);
    expect(unionRes.ok).toBe(true);
    if (unionRes.ok) {
      expect(unionRes.geometry.type).toBe("Polygon");
      // 60m x 30m union = 1800 m2 (each box alone was 40x30 = 1200)
      expect(measureGeometry(unionRes.geometry).areaSqMeters).toBeGreaterThan(1760);
      expect(measureGeometry(unionRes.geometry).areaSqMeters).toBeLessThan(1840);
    }

    // Merging disjoint boxes produces a valid MultiPolygon cleanly
    const islandLeft = makeSquarePolygon(unprojectFromLocalMeters([-60, 0], center), 10, 10);
    const islandRight = makeSquarePolygon(unprojectFromLocalMeters([60, 0], center), 10, 10);
    const disjointRes = mergePolygons([islandLeft, islandRight]);
    expect(disjointRes.ok).toBe(true);
    if (disjointRes.ok) {
      expect(disjointRes.isDisjoint).toBe(true);
      expect(disjointRes.geometry.type).toBe("MultiPolygon");
      expect(computeGeometryBbox([disjointRes.geometry])).toBeTruthy();
    }
  });

  it("records outdoor_geometry versions on publish/transition and restores versions while protecting OSM originals", () => {
    const svc = loadRealService();
    const geomV1 = makeSquarePolygon([77.4085, 23.2145], 15, 10);
    const geomV2 = makeSquarePolygon([77.4085, 23.2145], 22, 12);

    const g1 = svc.saveOutdoorGeometry(ADMIN, {
      entity_type: "building",
      entity_id: "MANIT-B01",
      label: "Extension Wing v1",
      category: "Academic",
      geometry: geomV1,
      mode: "PUBLISH",
    });

    const g2 = svc.saveOutdoorGeometry(ADMIN, {
      geometry_id: g1.geometry_id,
      entity_type: "building",
      entity_id: "MANIT-B01",
      label: "Extension Wing v2",
      category: "Academic",
      geometry: geomV2,
      mode: "PUBLISH",
    });

    const versions = svc
      .getSnapshot()
      .versions.filter(
        (v) => v.entity_type === "outdoor_geometry" && v.entity_id === g2.geometry_id
      );
    expect(versions).toHaveLength(2);
    const v1 = versions.find((v) => v.version_number === 1)!;
    expect(v1.geometry_snapshot).toEqual(geomV1);

    // EDITOR cannot restore versions
    expect(() => svc.restoreVersion(EDITOR, v1.version_id)).toThrow(/Forbidden/);

    // OWNER restores v1 geometry -> active geometry reverts & v3 recorded
    svc.restoreVersion(OWNER, v1.version_id);
    const live = svc
      .getSnapshot()
      .outdoorGeometries.find((g) => g.geometry_id === g1.geometry_id)!;
    expect(live.geometry).toEqual(geomV1);
    expect(live.publish_status).toBe("PUBLISHED");

    const v3 = svc
      .getSnapshot()
      .versions.find(
        (v) =>
          v.entity_type === "outdoor_geometry" &&
          v.entity_id === g1.geometry_id &&
          v.version_number === 3
      );
    expect(v3).toBeDefined();

    // OSM original geometry remains strictly immutable
    const osmOrig = svc
      .getSnapshot()
      .outdoorGeometries.find((g) => g.origin_kind === "osm_original")!;
    expect(() =>
      svc.saveOutdoorGeometry(OWNER, {
        geometry_id: osmOrig.geometry_id,
        entity_type: "building",
        entity_id: osmOrig.entity_id,
        label: "Illegal overwrite",
        category: "Academic",
        geometry: geomV1,
        mode: "PUBLISH",
      })
    ).toThrow(/OpenStreetMap|Source protection/i);
  });

  it("supports complete campus entrance CRUD, draft isolation, publish, archive/restore, version restore & API auth", async () => {
    const svc = loadRealService();

    // Rejects nonexistent foreign keys
    expect(() =>
      svc.saveEntrance(
        ADMIN,
        {
          entrance_id: "MANIT-ENT-BAD",
          building_id: "NON_EXISTENT",
          name: "Bad Door",
          coordinates: [77.4083, 23.2143],
        },
        "DRAFT"
      )
    ).toThrow(/Foreign key error/);

    // Create published entrance -> appears in public projection
    const entPub = svc.saveEntrance(
      ADMIN,
      {
        entrance_id: "MANIT-B01-ENT-01",
        building_id: "MANIT-B01",
        name: "Main Building North Entrance",
        entrance_type: "main",
        is_accessible: true,
        coordinates: [77.4083, 23.2143],
        verification_status: "VERIFIED",
      },
      "PUBLISH"
    );
    expect(
      svc.getPublicProjection().entrances.some((e) => e.entrance_id === entPub.entrance_id)
    ).toBe(true);

    // Draft edit of a published entrance preserves the live published name publicly
    svc.saveEntrance(
      EDITOR,
      {
        entrance_id: "MANIT-B01-ENT-01",
        building_id: "MANIT-B01",
        name: "Unapproved Draft Rename",
        entrance_type: "side",
        is_accessible: false,
        coordinates: [77.4084, 23.2144],
      },
      "DRAFT"
    );
    const liveEnt = svc
      .getPublicProjection()
      .entrances.find((e) => e.entrance_id === "MANIT-B01-ENT-01")!;
    expect(liveEnt.name).toBe("Main Building North Entrance");

    // Archive hides from public projection; restore brings back as DRAFT until published
    const archived = svc.archiveEntrance(ADMIN, "MANIT-B01-ENT-01");
    expect(archived.publish_status).toBe("ARCHIVED");
    expect(
      svc.getPublicProjection().entrances.some((e) => e.entrance_id === "MANIT-B01-ENT-01")
    ).toBe(false);

    const restoredDraft = svc.restoreEntrance(ADMIN, "MANIT-B01-ENT-01");
    expect(restoredDraft.publish_status).toBe("DRAFT");

    const ver1 = svc
      .getSnapshot()
      .versions.find(
        (v) => v.entity_type === "entrance" && v.entity_id === "MANIT-B01-ENT-01"
      )!;
    svc.restoreVersion(OWNER, ver1.version_id);
    expect(
      svc.getPublicProjection().entrances.find((e) => e.entrance_id === "MANIT-B01-ENT-01")?.name
    ).toBe("Main Building North Entrance");

    // Unauthenticated API POST /api/admin/entities (entrance) returns 401
    const unauthRes = await entitiesPostHandler(
      new Request("http://localhost:3000/api/admin/entities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entityType: "entrance",
          data: {
            entrance_id: "MANIT-ENT-99",
            name: "Anon Gate",
            coordinates: [77.4083, 23.2143],
          },
        }),
      })
    );
    expect(unauthRes.status).toBe(401);
  });

  it("normalizes >9-decimal vector tile coordinates and multi-ring polygons for Terra Draw ingestion", () => {
    const vectorTilePoly: GeoJsonGeometry = {
      type: "Polygon",
      coordinates: [
        [
          [77.40368450000002, 23.21760090000003],
          [77.40368450000002, 23.21760090000003], // duplicate vertex
          [77.40359140000001, 23.21748400000004],
          [77.40372700000006, 23.21739280000001],
          [77.40368450000003, 23.21760090000001], // slight float drift on closure
        ],
        [
          [77.40364, 23.2175],
          [77.40366, 23.2175],
          [77.40366, 23.21752],
          [77.40364, 23.2175],
        ],
      ],
    };

    const normalized = normalizeGeometryForTerraDraw(vectorTilePoly);
    expect(normalized.type).toBe("Polygon");
    const rings = normalized.coordinates as LngLat[][];
    expect(rings).toHaveLength(1);
    expect(rings[0]).toHaveLength(4);
    expect(rings[0][0]).toEqual(rings[0][rings[0].length - 1]);
    for (const [lng, lat] of rings[0]) {
      const decLng = String(lng).split(".")[1]?.length ?? 0;
      const decLat = String(lat).split(".")[1]?.length ?? 0;
      expect(decLng).toBeLessThanOrEqual(7);
      expect(decLat).toBeLessThanOrEqual(7);
    }
  });
});
