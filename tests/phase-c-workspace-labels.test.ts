import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { CampusDataset } from "@/lib/types";
import type { AdminProfile, ManagedMapLabel } from "@/lib/admin/types";
import {
  AdminCampusService,
  buildStateFromProcessedDataset,
} from "@/lib/admin/service";
import { MapLabelInputSchema } from "@/lib/admin/validation";
import {
  formatMapLabelDisplayText,
  resolveVisibleLabelsForViewport,
} from "@/lib/maps/label-layout";
import {
  GET as getLabelsHandler,
  PATCH as patchLabelsHandler,
  POST as postLabelsHandler,
} from "@/app/api/admin/labels/route";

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

describe("Phase C — Building Workspace & Structured Map Labels", () => {
  it("validates geographic vs floor_local label schemas and visibility rules", () => {
    expect(
      MapLabelInputSchema.safeParse({
        entity_type: "building",
        coordinate_space: "geographic",
        lng: 77.4083,
        lat: 23.2143,
        label_text: "Main Administrative Block",
        label_code: "MANIT-B01",
        show_name: true,
        show_code: true,
        font_size: 13,
      }).success
    ).toBe(true);

    // Rejects missing lng/lat for geographic label
    expect(
      MapLabelInputSchema.safeParse({
        entity_type: "building",
        coordinate_space: "geographic",
        label_text: "Incomplete",
      }).success
    ).toBe(false);

    // Rejects floor_local without floor_id
    expect(
      MapLabelInputSchema.safeParse({
        entity_type: "room",
        coordinate_space: "floor_local",
        local_x: 120,
        local_y: 80,
        label_text: "Lab 101",
      }).success
    ).toBe(false);

    // Rejects both show_name and show_code disabled
    expect(
      MapLabelInputSchema.safeParse({
        entity_type: "custom",
        coordinate_space: "geographic",
        lng: 77.408,
        lat: 23.214,
        label_text: "Hidden",
        show_name: false,
        show_code: false,
      }).success
    ).toBe(false);
  });

  it("formats name/code visibility toggles cleanly and resolves zoom + priority collisions", () => {
    expect(
      formatMapLabelDisplayText({
        label_text: "New Teaching Block",
        label_code: "NTB",
        show_name: true,
        show_code: true,
      })
    ).toBe("NTB · New Teaching Block");

    expect(
      formatMapLabelDisplayText({
        label_text: "New Teaching Block",
        label_code: "NTB",
        show_name: false,
        show_code: true,
      })
    ).toBe("NTB");

    const base = {
      entity_type: "building" as const,
      entity_id: null,
      building_id: null,
      floor_id: null,
      coordinate_space: "geographic" as const,
      local_x: null,
      local_y: null,
      show_name: true,
      show_code: false,
      font_size: 12,
      text_color: "#0f172a",
      bg_color: "#ffffff",
      outline_color: "#cbd5e1",
      min_zoom: 14,
      max_zoom: 22,
      is_visible: true,
      verification_status: "VERIFIED" as const,
      publish_status: "PUBLISHED" as const,
      archived_at: null,
    };

    const labels: ManagedMapLabel[] = [
      {
        ...base,
        label_id: "lbl-low",
        lng: 77.4083,
        lat: 23.2143,
        label_text: "Secondary Office",
        label_code: "SEC",
        priority: 30,
      },
      {
        ...base,
        label_id: "lbl-high",
        lng: 77.40831,
        lat: 23.21431,
        label_text: "Main Building",
        label_code: "MANIT-B01",
        priority: 90,
      },
      {
        ...base,
        label_id: "lbl-high-zoom-only",
        lng: 77.41,
        lat: 23.215,
        label_text: "Micro Detail",
        label_code: null,
        priority: 80,
        min_zoom: 18,
      },
    ];

    const res = resolveVisibleLabelsForViewport({
      labels,
      zoom: 16,
      preventOverlap: true,
      projectLngLat: (lng, lat) => ({ x: (lng - 77.4) * 50000, y: (23.22 - lat) * 50000 }),
    });

    // At z16: high-priority Main Building wins the overlap, Secondary Office collides, Micro Detail hidden by zoom
    expect(res.placed.map((l) => l.label_id)).toEqual(["lbl-high"]);
    expect(res.hiddenByCollision.map((l) => l.label_id)).toEqual(["lbl-low"]);
    expect(res.hiddenByZoomOrToggle.map((l) => l.label_id)).toEqual(["lbl-high-zoom-only"]);

    // With overlap prevention disabled, both appear cleanly
    const noCollisionFilter = resolveVisibleLabelsForViewport({
      labels,
      zoom: 16,
      preventOverlap: false,
      projectLngLat: (lng, lat) => ({ x: (lng - 77.4) * 50000, y: (23.22 - lat) * 50000 }),
    });
    expect(noCollisionFilter.placed.map((l) => l.label_id)).toEqual(["lbl-high", "lbl-low"]);
  });

  it("supports complete map label CRUD, draft isolation, publish versioning, restore & API auth", async () => {
    const svc = loadRealService();

    // Foreign key guard against non-existent building
    expect(() =>
      svc.saveMapLabel(
        ADMIN,
        {
          entity_type: "building",
          building_id: "DOES_NOT_EXIST",
          coordinate_space: "geographic",
          lng: 77.4083,
          lat: 23.2143,
          label_text: "Broken FK Label",
        },
        "DRAFT"
      )
    ).toThrow(/Foreign key error/);

    // Publish building label directly
    const pubLbl = svc.saveMapLabel(
      ADMIN,
      {
        entity_type: "building",
        entity_id: "MANIT-B01",
        building_id: "MANIT-B01",
        coordinate_space: "geographic",
        lng: 77.4083,
        lat: 23.2143,
        label_text: "Main Building",
        label_code: "MANIT-B01",
        show_name: true,
        show_code: true,
        priority: 95,
        verification_status: "VERIFIED",
      },
      "PUBLISH"
    );
    expect(
      svc.getPublicProjection().mapLabels.some((l) => l.label_id === pubLbl.label_id)
    ).toBe(true);

    // Editor saves draft edit on already-published label -> public label stays intact!
    svc.saveMapLabel(
      EDITOR,
      {
        label_id: pubLbl.label_id,
        entity_type: "building",
        entity_id: "MANIT-B01",
        building_id: "MANIT-B01",
        coordinate_space: "geographic",
        lng: 77.4089,
        lat: 23.2149,
        label_text: "Unapproved Draft Rename",
        show_name: true,
        show_code: false,
      },
      "DRAFT"
    );
    const live = svc
      .getPublicProjection()
      .mapLabels.find((l) => l.label_id === pubLbl.label_id)!;
    expect(live.label_text).toBe("Main Building");

    // Archive hides label from public map; restoreVersion brings published version back
    svc.archiveMapLabel(ADMIN, pubLbl.label_id);
    expect(
      svc.getPublicProjection().mapLabels.some((l) => l.label_id === pubLbl.label_id)
    ).toBe(false);

    const ver1 = svc
      .getSnapshot()
      .versions.find(
        (v) => v.entity_type === "map_label" && v.entity_id === pubLbl.label_id
      )!;
    svc.restoreVersion(OWNER, ver1.version_id);
    expect(
      svc.getPublicProjection().mapLabels.find((l) => l.label_id === pubLbl.label_id)?.label_text
    ).toBe("Main Building");

    // Floor-local label for indoor corridor/room preserves building_id & floor_id cleanly
    const floor = svc.getSnapshot().floors.find((f) => !f.archived_at)!;
    const roomLbl = svc.saveMapLabel(
      ADMIN,
      {
        entity_type: "room",
        building_id: floor.building_id,
        floor_id: floor.floor_id,
        coordinate_space: "floor_local",
        local_x: 320,
        local_y: 180,
        label_text: "Seminar Hall A",
        label_code: "SH-A",
        show_name: true,
        show_code: true,
      },
      "PUBLISH"
    );
    expect(roomLbl.coordinate_space).toBe("floor_local");
    expect(roomLbl.floor_id).toBe(floor.floor_id);

    // Unauthenticated requests to /api/admin/labels fail closed with 401
    const rGet = await getLabelsHandler();
    expect(rGet.status).toBe(401);
    const rPost = await postLabelsHandler(
      new Request("http://localhost:3000/api/admin/labels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data: { label_text: "Anon" } }),
      })
    );
    expect(rPost.status).toBe(401);
    const rPatch = await patchLabelsHandler(
      new Request("http://localhost:3000/api/admin/labels", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label_id: pubLbl.label_id, operation: "ARCHIVE" }),
      })
    );
    expect(rPatch.status).toBe(401);
  });

  it("edits building metadata independently without disturbing linked outdoor footprint geometry", () => {
    const svc = loadRealService();
    const geom = svc.saveOutdoorGeometry(ADMIN, {
      entity_type: "building",
      entity_id: "MANIT-B01",
      label: "Main Building Footprint",
      category: "Administrative",
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [77.408, 23.214],
            [77.4084, 23.214],
            [77.4084, 23.2144],
            [77.408, 23.2144],
            [77.408, 23.214],
          ],
        ],
      },
      mode: "PUBLISH",
    });

    const bld = svc.getSnapshot().buildings.find((b) => b.building_id === "MANIT-B01")!;
    svc.saveBuilding(
      ADMIN,
      {
        ...bld,
        description: "Updated architectural description in Phase C Workspace",
        floors_declared: "3",
      },
      "PUBLISH"
    );

    const geomAfter = svc
      .getSnapshot()
      .outdoorGeometries.find((g) => g.geometry_id === geom.geometry_id)!;
    expect(geomAfter.geometry).toEqual(geom.geometry);
    expect(geomAfter.publish_status).toBe("PUBLISHED");
  });
});
