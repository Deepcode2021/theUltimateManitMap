import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { CampusDataset } from "@/lib/types";
import type { AdminProfile } from "@/lib/admin/types";
import {
  AdminCampusService,
  buildStateFromProcessedDataset,
} from "@/lib/admin/service";
import { hasAdminPermission } from "@/lib/admin/permissions";
import {
  validateFloorLocalGeometry,
  validateOutdoorGeoJson,
} from "@/lib/admin/geometry";
import { validateUploadMetadata } from "@/lib/admin/validation";
import { exportCampusWorkbook, parseImportFile } from "@/lib/admin/importer";
import { NextRequest } from "next/server";
import { middleware, config as middlewareConfig } from "@/middleware";
import { getSupabasePublicConfig, isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { createClient as createBrowserHelper } from "@/utils/supabase/client";
import {
  getEditableTerraDrawSketches,
  isTerraDrawGuidanceFeature,
  safeClearTerraDraw,
  safeRemoveTerraDrawFeatures,
  safeSwitchTerraDrawMode,
} from "@/lib/admin/terra-draw-helpers";
import { mergePublishedBuildingLandmarks } from "@/lib/data-loader";
import { DELETE as deleteGeometryHandler } from "@/app/api/admin/geometries/route";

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
const REAL_XLSX_PATH = path.join(
  process.cwd(),
  "maint ka map docs resources",
  "MANIT_Final_Dataset_v1.xlsx"
);

function loadRealService(): AdminCampusService {
  const dataset = JSON.parse(
    fs.readFileSync(PROCESSED_DATASET_PATH, "utf-8")
  ) as CampusDataset;
  const geo = JSON.parse(
    fs.readFileSync(BUILDINGS_GEOJSON_PATH, "utf-8")
  ) as { features: Parameters<typeof buildStateFromProcessedDataset>[1] };
  const state = buildStateFromProcessedDataset(dataset, geo.features);
  return new AdminCampusService(state);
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

const REVIEWER: AdminProfile = {
  user_id: "user-reviewer-1",
  email: "reviewer@manit.ac.in",
  display_name: "GIS Reviewer",
  role: "REVIEWER",
  can_publish_directly: true,
  is_active: true,
};

const INACTIVE_ADMIN: AdminProfile = {
  user_id: "user-disabled-1",
  email: "disabled@manit.ac.in",
  display_name: "Suspended User",
  role: "ADMIN",
  can_publish_directly: true,
  is_active: false,
};

describe("MANIT Campus Map Admin Editor Acceptance Tests", () => {
  it("blocks unauthenticated visitors from admin routes and admin APIs via middleware", async () => {
    const adminPageReq = new NextRequest("http://localhost:3000/admin/buildings");
    const adminPageRes = await middleware(adminPageReq);
    expect(adminPageRes.status).toBe(307);
    expect(adminPageRes.headers.get("location")).toContain("/admin/login");

    const apiReq = new NextRequest("http://localhost:3000/api/admin/buildings", {
      method: "POST",
    });
    const apiRes = await middleware(apiReq);
    expect(apiRes.status).toBe(401);

    const loginReq = new NextRequest("http://localhost:3000/admin/login");
    const loginRes = await middleware(loginReq);
    expect(loginRes.status).toBe(200);
  });

  it("enforces role permissions for OWNER, ADMIN, EDITOR, REVIEWER, and inactive users", () => {
    expect(hasAdminPermission(OWNER, "manage_users")).toBe(true);
    expect(hasAdminPermission(OWNER, "manage_settings")).toBe(true);
    expect(hasAdminPermission(ADMIN, "manage_users")).toBe(false);
    expect(hasAdminPermission(ADMIN, "publish_direct")).toBe(true);
    expect(hasAdminPermission(EDITOR, "edit_draft")).toBe(true);
    expect(hasAdminPermission(EDITOR, "publish_direct")).toBe(false);
    expect(hasAdminPermission(EDITOR, "archive_restore")).toBe(false);
    expect(hasAdminPermission(REVIEWER, "review_change")).toBe(true);
    expect(hasAdminPermission(REVIEWER, "edit_draft")).toBe(false);
    expect(hasAdminPermission(INACTIVE_ADMIN, "view_admin")).toBe(false);
    expect(hasAdminPermission(null, "view_admin")).toBe(false);
  });

  it("loads real MANIT metrics and protects public projection from unpublished drafts", () => {
    const svc = loadRealService();
    const initialMetrics = svc.getDashboardMetrics();
    expect(initialMetrics.totalBuildings).toBe(47);
    expect(initialMetrics.totalDepartments).toBe(24);
    expect(initialMetrics.totalMappedFloors).toBe(18);

    const pubBefore = svc.getPublicProjection().buildings.length;
    expect(pubBefore).toBe(47);

    // Editor creates a DRAFT building -> must NOT appear in public projection
    const { building, change } = svc.saveBuilding(
      EDITOR,
      {
        building_id: "MANIT-B99",
        name: "Robotics Innovation Lab",
        category: "Research",
        verification_status: "PARTIALLY_VERIFIED",
      },
      "DRAFT"
    );
    expect(building.publish_status).toBe("DRAFT");
    expect(change.status).toBe("DRAFT");
    expect(svc.getPublicProjection().buildings.length).toBe(pubBefore);
    expect(
      svc.getPublicProjection().buildings.some((b) => b.building_id === "MANIT-B99")
    ).toBe(false);

    // Editor cannot publish directly
    expect(() =>
      svc.transitionChange(EDITOR, change.change_id, "PUBLISH")
    ).toThrow(/Forbidden|not permitted|OWNER/i);

    // Workflow: Editor submits -> Reviewer approves -> Owner publishes
    svc.transitionChange(EDITOR, change.change_id, "SUBMIT_REVIEW");
    svc.transitionChange(REVIEWER, change.change_id, "APPROVE", "Verified on site");
    svc.transitionChange(OWNER, change.change_id, "PUBLISH");

    expect(
      svc.getPublicProjection().buildings.some((b) => b.building_id === "MANIT-B99")
    ).toBe(true);
  });

  it("supports editing, dependency-checked archiving, and restoring buildings with audit logs", () => {
    const svc = loadRealService();

    // MANIT-B06 (LRC) has dependent floors/rooms -> archiving must be blocked
    expect(() => svc.archiveBuilding(ADMIN, "MANIT-B06")).toThrow(
      /dependent active records exist/i
    );

    // Create standalone building, publish, archive, then restore
    svc.saveBuilding(
      ADMIN,
      {
        building_id: "MANIT-B98",
        name: "Temporary Pavilion",
        category: "Utility",
      },
      "PUBLISH"
    );
    expect(svc.getPublicProjection().buildings.some((b) => b.building_id === "MANIT-B98")).toBe(
      true
    );

    const archived = svc.archiveBuilding(ADMIN, "MANIT-B98");
    expect(archived.publish_status).toBe("ARCHIVED");
    expect(svc.getPublicProjection().buildings.some((b) => b.building_id === "MANIT-B98")).toBe(
      false
    );

    const restored = svc.restoreBuilding(ADMIN, "MANIT-B98", true);
    expect(restored.publish_status).toBe("PUBLISHED");
    expect(svc.getPublicProjection().buildings.some((b) => b.building_id === "MANIT-B98")).toBe(
      true
    );

    // Audit log captured CREATE/PUBLISH, ARCHIVE, RESTORE
    const logs = svc.getSnapshot().auditLogs;
    expect(logs.some((l) => l.entity_id === "MANIT-B98" && l.action === "ARCHIVE")).toBe(true);
    expect(logs.some((l) => l.entity_id === "MANIT-B98" && l.action === "RESTORE")).toBe(true);
  });

  it("validates geometries, protects immutable osm_original records, and edits app geometries", () => {
    const svc = loadRealService();
    const osmGeom = svc
      .getSnapshot()
      .outdoorGeometries.find((g) => g.origin_kind === "osm_original");
    expect(osmGeom).toBeDefined();

    // Attempting to overwrite original OSM geometry directly must fail
    expect(() =>
      svc.saveOutdoorGeometry(OWNER, {
        geometry_id: osmGeom!.geometry_id,
        entity_type: "building",
        entity_id: "MANIT-B01",
        label: "Overwritten OSM",
        category: "Academic",
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [77.406, 23.216],
              [77.407, 23.216],
              [77.407, 23.217],
              [77.406, 23.217],
              [77.406, 23.216],
            ],
          ],
        },
        mode: "PUBLISH",
      })
    ).toThrow(/original OpenStreetMap geometry cannot be overwritten/i);

    // Self-intersecting polygon must be rejected
    const invalidSelfInt = validateOutdoorGeoJson({
      type: "Polygon",
      coordinates: [
        [
          [77.405, 23.214],
          [77.407, 23.216],
          [77.405, 23.216],
          [77.407, 23.214],
          [77.405, 23.214],
        ],
      ],
    });
    expect(invalidSelfInt.valid).toBe(false);

    // Saving a valid new application-managed polygon draft + publishing works cleanly
    const saved = svc.saveOutdoorGeometry(ADMIN, {
      entity_type: "building",
      entity_id: "MANIT-B07",
      label: "New Teaching Block Verified Footprint",
      category: "Academic",
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [77.408, 23.215],
            [77.4086, 23.215],
            [77.4086, 23.2156],
            [77.408, 23.2156],
            [77.408, 23.215],
          ],
        ],
      },
      mode: "PUBLISH",
    });
    expect(saved.origin_kind).toBe("published_app");
    expect(
      svc
        .getPublicProjection()
        .outdoorGeometries.some((g) => g.geometry_id === saved.geometry_id)
    ).toBe(true);
  });

  it("creates floors, validates room-to-floor relationships, floor-local coords, and upload metadata", () => {
    const svc = loadRealService();

    const floor = svc.saveFloor(
      ADMIN,
      {
        floor_id: "FLR-B07-G",
        building_id: "MANIT-B07",
        floor_name: "Ground Floor",
        floor_number: 0,
        local_width: 1200,
        local_height: 800,
      },
      "PUBLISH"
    );
    expect(floor.building_id).toBe("MANIT-B07");

    // Room referencing wrong building for floor must be blocked
    expect(() =>
      svc.saveRoom(
        ADMIN,
        {
          room_id: "ROOM-BAD-1",
          building_id: "MANIT-B01",
          floor_id: "FLR-B07-G",
          room_number: "G-01",
        },
        "DRAFT"
      )
    ).toThrow(/belongs to building 'MANIT-B07'/i);

    // Valid room succeeds
    const room = svc.saveRoom(
      ADMIN,
      {
        room_id: "ROOM-TC-109",
        building_id: "MANIT-B07",
        floor_id: "FLR-B07-G",
        room_number: "TC-109",
        room_name: "Lecture Hall 109",
        room_type: "Classroom",
      },
      "PUBLISH"
    );
    expect(room.publish_status).toBe("PUBLISHED");

    // Out-of-bounds floor-local coordinates must be rejected
    const outOfBoundsLocal = validateFloorLocalGeometry(
      { kind: "point", points: [[-10, 950]] },
      1200,
      800
    );
    expect(outOfBoundsLocal.valid).toBe(false);

    // Valid indoor polygon succeeds
    const ind = svc.saveIndoorGeometry(ADMIN, {
      building_id: "MANIT-B07",
      floor_id: "FLR-B07-G",
      room_id: "ROOM-TC-109",
      feature_kind: "room_polygon",
      local_geom: {
        kind: "polygon",
        points: [
          [100, 100],
          [260, 100],
          [260, 220],
          [100, 220],
        ],
      },
      label: "TC-109",
      mode: "PUBLISH",
    });
    expect(ind.publish_status).toBe("PUBLISHED");

    // Upload validation tests
    expect(validateUploadMetadata("application/pdf", 204800).valid).toBe(true);
    expect(validateUploadMetadata("image/svg+xml", 10240).valid).toBe(true);
    expect(validateUploadMetadata("application/x-msdownload", 1024).valid).toBe(false);
    expect(validateUploadMetadata("image/png", 20 * 1024 * 1024).valid).toBe(false);
  });

  it("supports version restoration and parses/validates real MANIT XLSX & CSV imports honestly", async () => {
    const svc = loadRealService();

    // Edit & publish twice, then restore v1
    const v1 = svc.saveBuilding(
      OWNER,
      { building_id: "MANIT-B77", name: "Original Pavilion", category: "Utility" },
      "PUBLISH"
    );
    expect(v1.building.version_num).toBe(1);
    const verId = svc
      .getSnapshot()
      .versions.find((v) => v.entity_id === "MANIT-B77" && v.version_number === 1)!.version_id;

    svc.saveBuilding(
      OWNER,
      { building_id: "MANIT-B77", name: "Renamed Pavilion", category: "Utility" },
      "PUBLISH"
    );
    expect(
      svc.getSnapshot().buildings.find((b) => b.building_id === "MANIT-B77")?.name
    ).toBe("Renamed Pavilion");

    svc.restoreVersion(OWNER, verId);
    expect(
      svc.getSnapshot().buildings.find((b) => b.building_id === "MANIT-B77")?.name
    ).toBe("Original Pavilion");

    // Parse real MANIT_Final_Dataset_v1.xlsx against existing state -> detects existing IDs as duplicates (no silent overwrite)
    const realBuf = fs.readFileSync(REAL_XLSX_PATH);
    const realBundle = await parseImportFile({
      buffer: realBuf,
      fileName: "MANIT_Final_Dataset_v1.xlsx",
      existingState: svc.getSnapshot(),
    });
    expect(realBundle.buildings.length).toBe(43);
    expect(realBundle.duplicates.length).toBeGreaterThan(0);

    // Invalid CSV with missing relationship and bad ID reports errors cleanly
    const badCsv = Buffer.from(
      "room_id,building_id,room_number,room_type\nROOM-ERR-1,NON_EXISTENT_BLD,101,Classroom\nBAD ID!,MANIT-B01,,Classroom"
    );
    const badBundle = await parseImportFile({
      buffer: badCsv,
      fileName: "rooms.csv",
      targetHint: "rooms",
      existingState: svc.getSnapshot(),
    });
    expect(badBundle.issues.length).toBeGreaterThan(0);
    expect(badBundle.missingRelationships.length).toBeGreaterThan(0);
    expect(() => svc.commitImportBundle(ADMIN, badBundle)).toThrow(/Import aborted/i);

    // Valid new CSV imports cleanly as DRAFT
    const goodCsv = Buffer.from(
      "building_id,name,category\nMANIT-B88,Solar Microgrid Station,Research"
    );
    const goodBundle = await parseImportFile({
      buffer: goodCsv,
      fileName: "buildings.csv",
      targetHint: "buildings",
      existingState: svc.getSnapshot(),
    });
    const committed = svc.commitImportBundle(ADMIN, goodBundle);
    expect(committed.importedCount).toBe(1);
    expect(
      svc.getSnapshot().buildings.find((b) => b.building_id === "MANIT-B88")?.publish_status
    ).toBe("DRAFT");

    // Export workbook succeeds and produces non-empty XLSX buffer
    const exportedBuf = await exportCampusWorkbook(svc.getSnapshot());
    expect(exportedBuf.byteLength).toBeGreaterThan(2000);
  });

  it("never blocks public map routes, enforces server-only secret isolation, and surfaces clear config errors", async () => {
    // 1. Middleware matcher excludes public routes & passes through public requests
    expect(middlewareConfig.matcher).toEqual(["/admin/:path*", "/api/admin/:path*"]);
    const publicReq = new NextRequest("http://localhost:3000/");
    const publicRes = await middleware(publicReq);
    expect(publicRes.status).toBe(200);

    const publicApiReq = new NextRequest("http://localhost:3000/api/public/campus");
    const publicApiRes = await middleware(publicApiReq);
    expect(publicApiRes.status).toBe(200);

    // 2. Service client throws explicitly if ever invoked in browser context
    const prevWindow = (globalThis as { window?: unknown }).window;
    try {
      (globalThis as { window?: unknown }).window = {};
      expect(() => createSupabaseServiceClient()).toThrow(/never run in browser client code/i);
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
    }

    // 3. Missing env vars produce explicit configuration error rather than silent fallback
    const savedUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const savedPub = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    const savedAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const savedSvc = process.env.SUPABASE_SERVICE_ROLE_KEY;
    try {
      delete process.env.NEXT_PUBLIC_SUPABASE_URL;
      delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
      delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;

      expect(isSupabaseConfigured()).toBe(false);
      expect(() => getSupabasePublicConfig()).toThrow(
        /Supabase public environment variables are not configured/i
      );
      expect(() => createBrowserHelper()).toThrow(
        /Supabase public environment variables are not configured/i
      );
      expect(() => createSupabaseServiceClient()).toThrow(
        /SUPABASE_SERVICE_ROLE_KEY/i
      );
    } finally {
      if (savedUrl !== undefined) process.env.NEXT_PUBLIC_SUPABASE_URL = savedUrl;
      if (savedPub !== undefined) process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = savedPub;
      if (savedAnon !== undefined) process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = savedAnon;
      if (savedSvc !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = savedSvc;
    }
  });

  it("models the four department blocks separately with individual floors and safely tears down Terra Draw selections", () => {
    const svc = loadRealService();
    const snap = svc.getSnapshot();

    const deptBlockIds = [
      "MANIT-B04-CIVIL",
      "MANIT-B04-MECH",
      "MANIT-B04-CHEM",
      "MANIT-B04-ELEC",
    ];
    for (const bid of deptBlockIds) {
      const bld = snap.buildings.find((b) => b.building_id === bid);
      expect(bld).toBeDefined();
      expect(bld?.osm_match_status).toBe("matched_osm_candidate");
      const blockFloors = snap.floors.filter((fl) => fl.building_id === bid);
      expect(blockFloors.map((fl) => fl.floor_name)).toEqual([
        "Ground Floor",
        "First Floor",
        "Second Floor",
      ]);
    }

    expect(snap.departments.find((d) => d.department_id === "DEP-05")?.building_id).toBe(
      "MANIT-B04-CIVIL"
    );
    expect(snap.departments.find((d) => d.department_id === "DEP-13")?.building_id).toBe(
      "MANIT-B04-MECH"
    );
    expect(snap.departments.find((d) => d.department_id === "DEP-03")?.building_id).toBe(
      "MANIT-B04-CHEM"
    );
    expect(snap.departments.find((d) => d.department_id === "DEP-11")?.building_id).toBe(
      "MANIT-B04-CHEM"
    );
    expect(snap.departments.find((d) => d.department_id === "DEP-07")?.building_id).toBe(
      "MANIT-B04-ELEC"
    );

    // Terra Draw safety: deselect -> render -> clear happens in strict order before removal
    const calls: string[] = [];
    let currentMode = "select";
    const features = new Set<string | number>(["feat-123"]);
    const mockDraw = {
      getMode: () => currentMode,
      setMode: (mode: string) => {
        calls.push(`setMode:${mode}`);
        currentMode = mode;
      },
      hasFeature: (id: string | number) => features.has(id),
      deselectFeature: (id: string | number) => {
        calls.push(`deselect:${String(id)}`);
      },
      selectFeature: (id: string | number) => {
        calls.push(`select:${String(id)}`);
      },
      removeFeatures: (ids: (string | number)[]) => {
        calls.push(`remove:${ids.join(",")}`);
        ids.forEach((id) => features.delete(id));
      },
      clear: () => {
        calls.push("clear");
        features.clear();
      },
    };

    safeClearTerraDraw(mockDraw, "feat-123");
    expect(calls).toEqual(["deselect:feat-123", "setMode:render", "clear"]);
    expect(currentMode).toBe("render");
    expect(features.size).toBe(0);

    // Safe mode switching deselects before leaving select mode
    calls.length = 0;
    currentMode = "select";
    features.add("feat-456");
    safeSwitchTerraDrawMode(mockDraw, "polygon", "feat-456");
    expect(calls).toEqual(["deselect:feat-456", "setMode:polygon"]);
  });

  it("prevents Terra Draw delete/clear recursion and deletes individual canvas & saved sketches safely", async () => {
    // 1. Guidance-feature filter & editable sketch extraction
    const mockFeatures = new Map<
      string | number,
      {
        id: string;
        type: string;
        geometry: { type: string; coordinates: unknown };
        properties: Record<string, unknown>;
      }
    >([
      [
        "sketch-1",
        {
          id: "sketch-1",
          type: "Feature",
          geometry: { type: "Point", coordinates: [77.408, 23.214] },
          properties: { mode: "point", selected: true },
        },
      ],
      [
        "sketch-2",
        {
          id: "sketch-2",
          type: "Feature",
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [77.408, 23.214],
                [77.409, 23.214],
                [77.409, 23.215],
                [77.408, 23.214],
              ],
            ],
          },
          properties: { mode: "polygon" },
        },
      ],
      [
        "mid-1",
        {
          id: "mid-1",
          type: "Feature",
          geometry: { type: "Point", coordinates: [77.4085, 23.2145] },
          properties: { mode: "select", midPoint: true },
        },
      ],
    ]);

    expect(isTerraDrawGuidanceFeature(mockFeatures.get("mid-1"))).toBe(true);
    expect(isTerraDrawGuidanceFeature(mockFeatures.get("sketch-1"))).toBe(false);

    let mode = "select";
    let changeHandler: ((ids: (string | number)[], type: string) => void) | null = null;
    let activeId: string | null = "sketch-1";
    let clearCount = 0;
    let changeEventCount = 0;

    const drawWithSyncEvents = {
      getMode: () => mode,
      setMode: (next: string) => {
        mode = next;
      },
      hasFeature: (id: string | number) => mockFeatures.has(id),
      deselectFeature: (id: string | number) => {
        const item = mockFeatures.get(id);
        if (item) item.properties.selected = false;
      },
      selectFeature: (id: string | number) => {
        const item = mockFeatures.get(id);
        if (item) item.properties.selected = true;
      },
      getSnapshot: () => Array.from(mockFeatures.values()),
      getSnapshotFeature: (id: string | number) => mockFeatures.get(id),
      removeFeatures: (ids: (string | number)[]) => {
        ids.forEach((id) => mockFeatures.delete(id));
        changeHandler?.(ids, "delete");
      },
      clear: () => {
        clearCount += 1;
        const deleted = Array.from(mockFeatures.keys());
        mockFeatures.clear();
        // Terra Draw store.clear() unconditionally fires synchronous change('delete') even when empty
        changeHandler?.(deleted, "delete");
      },
    };

    // Simulate non-recursive delete listener (sync state only, NEVER calls draw.clear)
    changeHandler = (ids, type) => {
      changeEventCount += 1;
      expect(changeEventCount).toBeLessThan(5);
      if (type === "delete" && activeId && (ids.map(String).includes(activeId) || !drawWithSyncEvents.hasFeature(activeId))) {
        activeId = null;
      }
    };

    expect(getEditableTerraDrawSketches(drawWithSyncEvents).map((f) => f.id)).toEqual([
      "sketch-1",
      "sketch-2",
    ]);

    // Remove just one sketch -> preserves sketch-2 without calling clear()
    const prevActive = activeId;
    activeId = null;
    safeRemoveTerraDrawFeatures(drawWithSyncEvents, ["sketch-1"], prevActive);
    expect(clearCount).toBe(0);
    expect(getEditableTerraDrawSketches(drawWithSyncEvents).map((f) => f.id)).toEqual(["sketch-2"]);

    // Clearing remaining features with activeId cleared first completes with exactly 1 clear() call (no recursion)
    activeId = "sketch-2";
    const idBeforeClear = activeId;
    activeId = null;
    safeClearTerraDraw(drawWithSyncEvents, idBeforeClear);
    expect(clearCount).toBe(1);
    expect(getEditableTerraDrawSketches(drawWithSyncEvents)).toHaveLength(0);

    // 2. Saved outdoor & indoor sketch archiving (soft delete + OSM protection)
    const svc = loadRealService();
    const savedGeom = svc.saveOutdoorGeometry(ADMIN, {
      entity_type: "poi",
      entity_id: null,
      label: "Random Test Sketch",
      category: "Test",
      geometry: { type: "Point", coordinates: [77.4085, 23.2145] },
      mode: "PUBLISH",
    });
    expect(
      svc.getPublicProjection().outdoorGeometries.some((g) => g.geometry_id === savedGeom.geometry_id)
    ).toBe(true);

    // EDITOR cannot archive persisted DB geometry (matches RLS policy)
    expect(() => svc.archiveOutdoorGeometry(EDITOR, savedGeom.geometry_id)).toThrow(/Forbidden/);

    // ADMIN archives saved sketch -> disappears from public projection and logs audit
    const archivedOutdoor = svc.archiveOutdoorGeometry(ADMIN, savedGeom.geometry_id);
    expect(archivedOutdoor.publish_status).toBe("ARCHIVED");
    expect(archivedOutdoor.archived_at).toBeTruthy();
    expect(
      svc.getPublicProjection().outdoorGeometries.some((g) => g.geometry_id === savedGeom.geometry_id)
    ).toBe(false);

    // OSM original geometry cannot be archived/deleted
    const osmGeom = svc.getSnapshot().outdoorGeometries.find((g) => g.origin_kind === "osm_original");
    expect(osmGeom).toBeDefined();
    if (osmGeom) {
      expect(() => svc.archiveOutdoorGeometry(OWNER, osmGeom.geometry_id)).toThrow(
        /OpenStreetMap|Source protection/i
      );
    }

    // Indoor saved feature archiving works cleanly
    const floor = svc.getSnapshot().floors.find((f) => !f.archived_at)!;
    const savedIndoor = svc.saveIndoorGeometry(ADMIN, {
      building_id: floor.building_id,
      floor_id: floor.floor_id,
      feature_kind: "label",
      local_geom: { kind: "point", points: [[150, 200]] },
      label: "Accidental Indoor Sketch",
      mode: "PUBLISH",
    });
    const archivedIndoor = svc.archiveIndoorGeometry(ADMIN, savedIndoor.indoor_geom_id);
    expect(archivedIndoor.publish_status).toBe("ARCHIVED");
    expect(
      svc.getPublicProjection().indoorGeometries.some((g) => g.indoor_geom_id === savedIndoor.indoor_geom_id)
    ).toBe(false);

    // Unauthenticated DELETE /api/admin/geometries must return 401
    const delRes = await deleteGeometryHandler(
      new Request("http://localhost:3000/api/admin/geometries", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: "outdoor", id: savedGeom.geometry_id }),
      })
    );
    expect(delRes.status).toBe(401);
  });

  it("merges published outdoor geometries (e.g. Hostel 10) into public landmark labels cleanly", () => {
    const dataset = JSON.parse(
      fs.readFileSync(PROCESSED_DATASET_PATH, "utf-8")
    ) as CampusDataset;
    const h10 = dataset.buildings.find((b) => b.building_id === "MANIT-B35");
    expect(h10).toBeDefined();
    if (!h10) return;

    const merged = mergePublishedBuildingLandmarks({
      staticNamedBuildings: [],
      liveBuildings: [
        {
          ...h10,
          centroid: [77.4121, 23.2089],
          osm_ids: ["geom-hostel-10"],
        },
      ],
      publishedOutdoorRows: [
        {
          geometry_id: "geom-hostel-10",
          entity_type: "building",
          entity_id: "MANIT-B35",
          origin_kind: "published_app",
          osm_id: null,
          label: "Hostel 10",
          category: "Hostel",
          geom: {
            type: "Polygon",
            coordinates: [
              [
                [77.412, 23.2088],
                [77.4122, 23.2088],
                [77.4122, 23.209],
                [77.412, 23.209],
                [77.412, 23.2088],
              ],
            ],
          },
        },
      ],
    });

    expect(merged).toHaveLength(1);
    expect(merged[0]?.primary_building_id).toBe("MANIT-B35");
    expect(merged[0]?.name).toBe("Hostel 10");
    expect(merged[0]?.match_classification).toBe("matched_manit_building");
    expect(merged[0]?.linked_buildings[0]?.name).toBe("Hostel 10");
    expect(merged[0]?.centroid[0]).toBeCloseTo(77.41208, 4);
  });
});
