import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { CampusDataset } from "@/lib/types";
import type {
  AdminProfile,
  DiscoveryCandidateRecord,
  DiscoverySourceRecord,
} from "@/lib/admin/types";
import {
  AdminCampusService,
  buildStateFromProcessedDataset,
  DEFAULT_SYSTEM_SETTINGS,
} from "@/lib/admin/service";
import { hasAdminPermission } from "@/lib/admin/permissions";
import {
  evaluateDiscoveryCandidate,
  exportDiscoveryCsv,
  exportDiscoveryGeoJson,
} from "@/lib/admin/discovery/engine";
import {
  extractGeoJsonBounds,
  resolveDiscoveryContext,
} from "@/lib/admin/discovery/preview";
import {
  DiscoveryCandidateInputSchema,
  DiscoveryDecisionInputSchema,
  DiscoverySourceInputSchema,
} from "@/lib/admin/validation";
import {
  GET as discoveryGetHandler,
  POST as discoveryPostHandler,
} from "@/app/api/admin/discovery/route";
import { GET as discoveryExportGetHandler } from "@/app/api/admin/discovery/export/route";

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
const DISCOVERY_BUNDLE_PATH = path.join(
  process.cwd(),
  "data",
  "processed",
  "discovery_bundle.json"
);
const MIGRATION_006_PATH = path.join(
  process.cwd(),
  "supabase",
  "migrations",
  "006_discovery_pipeline.sql"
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
  display_name: "Campus Reviewer",
  role: "REVIEWER",
  can_publish_directly: true,
  is_active: true,
};

const SAMPLE_OSM_SOURCE: DiscoverySourceRecord = {
  discovery_source_id: "DSC-SRC-OSM-TEST",
  source_kind: "osm_extract",
  title: "OpenStreetMap Campus Extract (Test)",
  organization: "OpenStreetMap contributors",
  source_url: "https://www.openstreetmap.org",
  license_type: "ODbL-1.0",
  attribution_text: "© OpenStreetMap contributors (ODbL 1.0)",
  robots_policy: "API_ODBL",
  last_retrieved_at: "2026-07-26T00:00:00Z",
  retrieval_notes: "Offline test source",
  is_active: true,
};

describe("MANIT Campus Data Discovery Pipeline Acceptance Suite", () => {
  it("enforces OWNER-only approval/reject/merge permissions while keeping RBAC extensible", () => {
    // Permission matrix under default settings
    expect(hasAdminPermission(OWNER, "view_discovery", DEFAULT_SYSTEM_SETTINGS)).toBe(true);
    expect(hasAdminPermission(OWNER, "stage_discovery", DEFAULT_SYSTEM_SETTINGS)).toBe(true);
    expect(hasAdminPermission(OWNER, "approve_discovery", DEFAULT_SYSTEM_SETTINGS)).toBe(true);

    expect(hasAdminPermission(ADMIN, "approve_discovery", DEFAULT_SYSTEM_SETTINGS)).toBe(false);
    expect(hasAdminPermission(REVIEWER, "approve_discovery", DEFAULT_SYSTEM_SETTINGS)).toBe(false);
    expect(hasAdminPermission(EDITOR, "approve_discovery", DEFAULT_SYSTEM_SETTINGS)).toBe(false);
    expect(hasAdminPermission(EDITOR, "stage_discovery", DEFAULT_SYSTEM_SETTINGS)).toBe(true);
    expect(hasAdminPermission(REVIEWER, "stage_discovery", DEFAULT_SYSTEM_SETTINGS)).toBe(false);

    const svc = loadRealService();

    // EDITOR can stage a candidate, but cannot approve, merge, reject, or create new records
    svc.stageDiscoveryBundle(
      EDITOR,
      [SAMPLE_OSM_SOURCE],
      [
        {
          candidate_id: "DSC-CAND-PERM-1",
          discovery_source_id: SAMPLE_OSM_SOURCE.discovery_source_id,
          source_record_key: "node/999001",
          source_url: "https://www.openstreetmap.org/node/999001",
          license_type: "ODbL-1.0",
          attribution_text: "© OpenStreetMap contributors (ODbL 1.0)",
          entity_type: "facility",
          proposed_name: "MANIT Health Wellness Point",
          proposed_category: "Healthcare",
          evidence_summary: "Observed amenity tag in OSM extract.",
          proposed_geom: { type: "Point", coordinates: [77.4061, 23.2131] },
          centroid_lng: 77.4061,
          centroid_lat: 23.2131,
          confidence: "MEDIUM",
          proposed_verification_status: "UNVERIFIED",
        },
      ]
    );

    for (const nonOwner of [ADMIN, EDITOR, REVIEWER]) {
      expect(() =>
        svc.decideDiscoveryCandidate(nonOwner, {
          candidateId: "DSC-CAND-PERM-1",
          action: "CREATE_NEW",
          newRecordId: "POI-WELLNESS-1",
        })
      ).toThrow(/Forbidden|permission|OWNER/i);

      expect(() =>
        svc.decideDiscoveryCandidate(nonOwner, {
          candidateId: "DSC-CAND-PERM-1",
          action: "REJECT",
        })
      ).toThrow(/Forbidden|permission|OWNER/i);
    }

    // OWNER can promote -> creates DRAFT change (never directly published) and audit log
    const res = svc.decideDiscoveryCandidate(OWNER, {
      candidateId: "DSC-CAND-PERM-1",
      action: "CREATE_NEW",
      newRecordId: "POI-WELLNESS-1",
      decisionNote: "Verified by owner from public prospectus.",
    });

    expect(res.candidate.decision_status).toBe("CREATED_NEW");
    expect(res.change?.status).toBe("DRAFT");
    expect(res.change?.entity_id).toBe("POI-WELLNESS-1");
    expect(svc.getSnapshot().auditLogs[0]?.entity_type).toBe("discovery_candidate");
    expect(svc.getSnapshot().auditLogs[0]?.action).toBe("APPROVE");

    // Extensible permission model: when OWNER explicitly flips system_settings flag, ADMIN can approve
    const extendedSvc = loadRealService();
    extendedSvc.updateSystemSettings(OWNER, { allow_admin_discovery_approve: true });
    extendedSvc.stageDiscoveryBundle(
      EDITOR,
      [SAMPLE_OSM_SOURCE],
      [
        {
          candidate_id: "DSC-CAND-PERM-EXT",
          discovery_source_id: SAMPLE_OSM_SOURCE.discovery_source_id,
          source_record_key: "node/999002",
          source_url: "https://www.openstreetmap.org/node/999002",
          license_type: "ODbL-1.0",
          entity_type: "facility",
          proposed_name: "Campus Guest Pavilion",
          evidence_summary: "Delegated approval extensibility check.",
          proposed_geom: { type: "Point", coordinates: [77.4071, 23.2141] },
          centroid_lng: 77.4071,
          centroid_lat: 23.2141,
        },
      ]
    );
    const adminApproved = extendedSvc.decideDiscoveryCandidate(ADMIN, {
      candidateId: "DSC-CAND-PERM-EXT",
      action: "REJECT",
      decisionNote: "Delegated via allow_admin_discovery_approve.",
    });
    expect(adminApproved.candidate.decision_status).toBe("REJECTED");
  });

  it("verifies strict PostgreSQL RLS enforcement in 006_discovery_pipeline.sql", () => {
    const sql = fs.readFileSync(MIGRATION_006_PATH, "utf-8");

    expect(sql).toContain("ALTER TABLE public.discovery_sources ENABLE ROW LEVEL SECURITY;");
    expect(sql).toContain("ALTER TABLE public.discovery_candidates ENABLE ROW LEVEL SECURITY;");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.can_manage_discovery_decisions()");
    expect(sql).toContain("p.role = 'OWNER'");
    expect(sql).toContain("allow_admin_discovery_approve");
    expect(sql).toContain("allow_reviewer_discovery_approve");
    expect(sql).toContain("'false'::jsonb");

    // Staging insert policy blocks pre-approved inserts
    expect(sql).toContain("discovery_candidates_stage_insert");
    expect(sql).toContain("decision_status IN ('NEW', 'NEEDS_REVIEW', 'DUPLICATE')");
    expect(sql).toContain("AND reviewed_by IS NULL");
    expect(sql).toContain("AND promoted_change_id IS NULL");

    // Decision update policy restricts UPDATE to OWNER (unless delegated in settings)
    expect(sql).toContain("discovery_candidates_owner_decide");
    expect(sql).toContain("FOR UPDATE USING (public.can_manage_discovery_decisions())");
    expect(sql).toContain("WITH CHECK (public.can_manage_discovery_decisions())");

    // Zero anonymous/public access
    expect(sql).not.toMatch(/GRANT\s+.*\s+TO\s+anon/i);
    expect(sql).not.toMatch(/USING\s*\(\s*true\s*\)/i);
  });

  it("detects exact-key and nearby spatial+name duplicates cleanly", () => {
    const svc = loadRealService();
    const staged = svc.stageDiscoveryBundle(
      EDITOR,
      [SAMPLE_OSM_SOURCE],
      [
        {
          candidate_id: "DSC-DUP-1",
          discovery_source_id: SAMPLE_OSM_SOURCE.discovery_source_id,
          source_record_key: "node/801",
          source_url: "https://www.openstreetmap.org/node/801",
          license_type: "ODbL-1.0",
          entity_type: "facility",
          proposed_name: "Nescafe Corner",
          proposed_category: "Cafe",
          evidence_summary: "First OSM Nescafe cafe node.",
          proposed_geom: { type: "Point", coordinates: [77.40850, 23.21450] },
          centroid_lng: 77.40850,
          centroid_lat: 23.21450,
        },
        {
          candidate_id: "DSC-DUP-2",
          discovery_source_id: SAMPLE_OSM_SOURCE.discovery_source_id,
          source_record_key: "node/802",
          source_url: "https://www.openstreetmap.org/node/802",
          license_type: "ODbL-1.0",
          entity_type: "facility",
          proposed_name: "Nescafe Corner",
          proposed_category: "Cafe",
          evidence_summary: "Duplicate OSM node ~3m away.",
          proposed_geom: { type: "Point", coordinates: [77.40852, 23.21451] },
          centroid_lng: 77.40852,
          centroid_lat: 23.21451,
        },
      ]
    );

    expect(staged.duplicatesDetected).toBe(1);
    expect(staged.candidates[0]?.decision_status).toBe("NEEDS_REVIEW");
    expect(staged.candidates[1]?.decision_status).toBe("DUPLICATE");
    expect(staged.candidates[1]?.duplicate_of_candidate_id).toBe("DSC-DUP-1");

    // Also inspect real processed bundle generated from map.osm & official sources
    if (fs.existsSync(DISCOVERY_BUNDLE_PATH)) {
      const bundle = JSON.parse(fs.readFileSync(DISCOVERY_BUNDLE_PATH, "utf-8")) as {
        sources: DiscoverySourceRecord[];
        candidates: DiscoveryCandidateRecord[];
      };
      expect(bundle.sources.length).toBeGreaterThanOrEqual(2);
      expect(bundle.candidates.some((c) => c.decision_status === "DUPLICATE")).toBe(true);
      expect(
        bundle.candidates.every(
          (c) =>
            typeof c.source_url === "string" &&
            c.source_url.length > 0 &&
            typeof c.license_type === "string" &&
            c.license_type.length > 0
        )
      ).toBe(true);
    }
  });

  it("identifies conflicts on floor count, existing review_needed OSM match, and hostel metadata", () => {
    const svc = loadRealService();
    const state = svc.getSnapshot();
    const unverifiedBuilding = state.buildings.find(
      (b) => b.verification_status !== "VERIFIED"
    );
    expect(unverifiedBuilding).toBeDefined();
    if (!unverifiedBuilding) return;

    // Give building an explicit declared floor count and review_needed flag in test state
    unverifiedBuilding.floors_declared = "3";
    unverifiedBuilding.osm_match_status = "review_needed";
    unverifiedBuilding.osm_match_reason = "Multiple nearby footprints";

    const hostel = state.hostels[0];
    expect(hostel).toBeDefined();

    const staged = svc.stageDiscoveryBundle(
      EDITOR,
      [SAMPLE_OSM_SOURCE],
      [
        {
          candidate_id: "DSC-CONF-BLD",
          discovery_source_id: SAMPLE_OSM_SOURCE.discovery_source_id,
          source_record_key: `bld/${unverifiedBuilding.building_id}`,
          source_url: "https://www.openstreetmap.org/way/123456",
          license_type: "ODbL-1.0",
          entity_type: "building",
          proposed_name: `${unverifiedBuilding.name} Renamed Alias`,
          proposed_building_id: unverifiedBuilding.building_id,
          proposed_payload: {
            levels: "5",
          },
          evidence_summary: "Building:levels=5 differs from declared 3 floors.",
          confidence: "MEDIUM",
        },
        ...(hostel
          ? [
              {
                candidate_id: "DSC-CONF-HOSTEL",
                discovery_source_id: SAMPLE_OSM_SOURCE.discovery_source_id,
                source_record_key: `hostel/${hostel.hostel_id}`,
                source_url: "https://www.manit.ac.in/hostels",
                license_type: "Public Institutional Reference",
                entity_type: "hostel" as const,
                proposed_name: "Different Hostel Official Name",
                proposed_payload: {
                  hostel_id: hostel.hostel_id,
                  gender: hostel.gender.toLowerCase().includes("boys") ? "Girls" : "Boys",
                },
                evidence_summary: "Hostel gender & title mismatch test.",
              },
            ]
          : []),
      ]
    );

    expect(staged.conflictsDetected).toBeGreaterThanOrEqual(1);
    const bldFlags = staged.candidates[0]?.conflict_flags.map((f) => f.code) ?? [];
    expect(bldFlags).toContain("FLOOR_COUNT_CONFLICT");
    expect(bldFlags).toContain("EXISTING_OSM_MATCH_CONFLICT");
    expect(bldFlags).toContain("NAME_MISMATCH");
    expect(staged.candidates[0]?.decision_status).toBe("NEEDS_REVIEW");

    if (hostel) {
      const hostelCand = staged.candidates[1];
      const hFlags = hostelCand?.conflict_flags.map((f) => f.code) ?? [];
      expect(hFlags).toContain("HOSTEL_GENDER_CONFLICT");
    }
  });

  it("never automatically assigns matched_entity_id by spatial proximity or fuzzy name similarity", () => {
    const svc = loadRealService();
    const state = svc.getSnapshot();

    // Pick a building that actually has outdoor centroid geometry
    const geoRec = state.outdoorGeometries.find(
      (g) => !g.archived_at && g.entity_id && g.geometry
    );
    expect(geoRec).toBeDefined();
    if (!geoRec?.entity_id) return;

    // Extract first coordinate from geoRec to create a candidate ~10 meters away with an unrelated name
    let lng = 77.4085;
    let lat = 23.2145;
    if (geoRec.geometry.type === "Polygon") {
      const pt = (geoRec.geometry.coordinates as number[][][])[0]?.[0];
      if (pt) {
        lng = pt[0] + 0.00005;
        lat = pt[1] + 0.00005;
      }
    }

    const proximityCandidate = evaluateDiscoveryCandidate(
      {
        candidate_id: "DSC-NO-AUTO-PROX",
        discovery_source_id: SAMPLE_OSM_SOURCE.discovery_source_id,
        source_record_key: "node/proximity-check",
        source_url: "https://www.openstreetmap.org/node/999888",
        license_type: "ODbL-1.0",
        entity_type: "building",
        proposed_name: "Unverified Auxiliary Annex Building",
        evidence_summary: "Structure sits very close to an existing building.",
        proposed_geom: { type: "Point", coordinates: [lng, lat] },
        centroid_lng: lng,
        centroid_lat: lat,
      },
      state,
      []
    );

    expect(proximityCandidate.matched_entity_id).toBeNull();
    expect(proximityCandidate.match_method).toBe("proximity_hint_review_only");
    expect(proximityCandidate.decision_status).toBe("NEEDS_REVIEW");
    expect(proximityCandidate.conflict_flags.some((f) => f.code === "PROXIMITY_HINT_NOT_AUTO_ASSIGNED")).toBe(true);

    // Fuzzy name check (without exact match and without coordinates)
    const targetBuilding = state.buildings.find((b) => b.name.split(" ").length >= 2) ?? state.buildings[0];
    const firstWord = targetBuilding.name.split(/\s+/)[0];
    const fuzzyCandidate = evaluateDiscoveryCandidate(
      {
        candidate_id: "DSC-NO-AUTO-FUZZY",
        discovery_source_id: SAMPLE_OSM_SOURCE.discovery_source_id,
        source_record_key: "web/fuzzy-check",
        source_url: "https://www.manit.ac.in",
        license_type: "Public Institutional Reference",
        entity_type: "building",
        proposed_name: `${firstWord} Annex`,
        evidence_summary: "Partial name token overlap test.",
      },
      state,
      []
    );

    expect(fuzzyCandidate.matched_entity_id).toBeNull();
    expect(["fuzzy_hint_review_only", "unmatched"]).toContain(fuzzyCandidate.match_method);
    expect(fuzzyCandidate.decision_status).toBe("NEEDS_REVIEW");
  });

  it("never overwrites existing VERIFIED records and stages safe merges only as DRAFT", () => {
    const svc = loadRealService();
    const state = svc.getSnapshot();

    const verifiedBuilding = state.buildings.find((b) => b.verification_status === "VERIFIED") ?? state.buildings[0];
    verifiedBuilding.verification_status = "VERIFIED";
    const originalSnapshot = JSON.stringify(verifiedBuilding);

    const unverifiedBuilding = state.buildings.find(
      (b) => b.building_id !== verifiedBuilding.building_id && b.verification_status !== "VERIFIED"
    );
    expect(unverifiedBuilding).toBeDefined();
    if (!unverifiedBuilding) return;

    svc.stageDiscoveryBundle(
      EDITOR,
      [SAMPLE_OSM_SOURCE],
      [
        {
          candidate_id: "DSC-PROTECT-VERIF",
          discovery_source_id: SAMPLE_OSM_SOURCE.discovery_source_id,
          source_record_key: `bld/${verifiedBuilding.building_id}`,
          source_url: "https://www.openstreetmap.org/way/77777",
          license_type: "ODbL-1.0",
          entity_type: "building",
          proposed_name: "Attempted Overwrite Name",
          proposed_building_id: verifiedBuilding.building_id,
          evidence_summary: "Candidate pointing at a VERIFIED building.",
        },
        {
          candidate_id: "DSC-MERGE-UNVERIF",
          discovery_source_id: SAMPLE_OSM_SOURCE.discovery_source_id,
          source_record_key: `bld/${unverifiedBuilding.building_id}`,
          source_url: "https://www.openstreetmap.org/way/88888",
          license_type: "ODbL-1.0",
          entity_type: "building",
          proposed_name: `${unverifiedBuilding.name} Discovery Alias`,
          proposed_building_id: unverifiedBuilding.building_id,
          evidence_summary: "Non-destructive draft enrichment for unverified building.",
        },
      ]
    );

    const stagedVerifiedCand = svc
      .getSnapshot()
      .discoveryCandidates?.find((c) => c.candidate_id === "DSC-PROTECT-VERIF");
    expect(
      stagedVerifiedCand?.conflict_flags.some((f) => f.code === "VERIFIED_RECORD_PROTECTED")
    ).toBe(true);

    // Owner cannot force-merge onto a VERIFIED record
    expect(() =>
      svc.decideDiscoveryCandidate(OWNER, {
        candidateId: "DSC-PROTECT-VERIF",
        action: "APPROVE_MERGE",
        targetEntityId: verifiedBuilding.building_id,
      })
    ).toThrow(/VERIFIED/i);

    // Original VERIFIED record must remain untouched
    expect(JSON.stringify(verifiedBuilding)).toBe(originalSnapshot);

    // Unverified record merge enters DRAFT workflow cleanly
    const merged = svc.decideDiscoveryCandidate(OWNER, {
      candidateId: "DSC-MERGE-UNVERIF",
      action: "APPROVE_MERGE",
      targetEntityId: unverifiedBuilding.building_id,
    });
    expect(merged.candidate.decision_status).toBe("MERGED");
    expect(merged.change?.status).toBe("DRAFT");
    expect(merged.change?.entity_id).toBe(unverifiedBuilding.building_id);
  });

  it("exports valid CSV and ODbL-attributed RFC 7946 GeoJSON previews", () => {
    const svc = loadRealService();
    const staged = svc.stageDiscoveryBundle(
      EDITOR,
      [SAMPLE_OSM_SOURCE],
      [
        {
          candidate_id: "DSC-EXP-1",
          discovery_source_id: SAMPLE_OSM_SOURCE.discovery_source_id,
          source_record_key: "node/5551",
          source_url: "https://www.openstreetmap.org/node/5551",
          license_type: "ODbL-1.0",
          attribution_text: "© OpenStreetMap contributors (ODbL 1.0)",
          entity_type: "facility",
          proposed_name: "Sample Pavilion, East Wing",
          evidence_summary: 'Verified quote "East Pavilion" on campus map.',
          proposed_geom: { type: "Point", coordinates: [77.409, 23.215] },
          centroid_lng: 77.409,
          centroid_lat: 23.215,
        },
      ]
    );

    const csv = exportDiscoveryCsv(staged.candidates);
    const lines = csv.split("\n");
    expect(lines.length).toBe(2);
    expect(lines[0]).toContain("candidate_id,discovery_source_id,source_record_key,source_url");
    expect(lines[1]).toContain('"Sample Pavilion, East Wing"');
    expect(lines[1]).toContain('"Verified quote ""East Pavilion"" on campus map."');

    const geojson = exportDiscoveryGeoJson(staged.candidates, [SAMPLE_OSM_SOURCE]);
    expect(geojson.type).toBe("FeatureCollection");
    expect(geojson.attribution).toContain("ODbL");
    expect(geojson.source_count).toBe(1);
    expect(geojson.features).toHaveLength(1);
    expect(geojson.features[0]?.geometry).toEqual({
      type: "Point",
      coordinates: [77.409, 23.215],
    });
    expect(geojson.features[0]?.properties.source_url).toBe(
      "https://www.openstreetmap.org/node/5551"
    );
  });

  it("validates discovery schemas strictly and blocks unauthenticated API access", async () => {
    // Source schema rejects missing license
    expect(() =>
      DiscoverySourceInputSchema.parse({
        discovery_source_id: "SRC-INVALID",
        source_kind: "osm_overpass",
        title: "No License",
      })
    ).toThrow();

    // Candidate schema rejects missing provenance URL and invalid coordinates
    expect(() =>
      DiscoveryCandidateInputSchema.parse({
        candidate_id: "CAND-BAD-1",
        discovery_source_id: "DSC-SRC-OSM-TEST",
        source_url: "",
        license_type: "ODbL-1.0",
        entity_type: "building",
        proposed_name: "Bad Building",
        evidence_summary: "Valid summary",
        centroid_lng: 999,
      })
    ).toThrow();

    // Decision schema rejects invalid action
    expect(() =>
      DiscoveryDecisionInputSchema.parse({
        candidateId: "CAND-1",
        action: "DIRECT_PUBLISH_BYPASS",
      })
    ).toThrow();

    // Unauthenticated API calls must fail closed with 401
    const getRes = await discoveryGetHandler();
    expect(getRes.status).toBe(401);

    const postRes = await discoveryPostHandler(
      new Request("http://localhost:3000/api/admin/discovery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "LOAD_PROCESSED_BUNDLE" }),
      })
    );
    expect(postRes.status).toBe(401);

    const exportRes = await discoveryExportGetHandler(
      new Request("http://localhost:3000/api/admin/discovery/export?format=geojson")
    );
    expect(exportRes.status).toBe(401);
  });

  it("enforces immutable provenance & evidence trigger on discovery_candidates (positive and negative cases)", () => {
    const sql = fs.readFileSync(MIGRATION_006_PATH, "utf-8");

    const protectedFields = [
      "candidate_id",
      "discovery_source_id",
      "source_record_key",
      "source_url",
      "retrieved_at",
      "license_type",
      "attribution_text",
      "entity_type",
      "proposed_name",
      "alternate_names",
      "proposed_category",
      "proposed_building_id",
      "proposed_payload",
      "evidence_summary",
      "raw_excerpt",
      "proposed_geom",
      "centroid_lng",
      "centroid_lat",
      "confidence",
      "proposed_verification_status",
    ] as const;

    // 1. Structural & idempotency check of migration 006 SQL trigger and coordinate constraint
    expect(sql).toContain("centroid_lng IS NOT NULL");
    expect(sql).toContain("centroid_lat IS NOT NULL");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.prevent_discovery_candidate_provenance_mutation()");
    expect(sql).toContain("SET search_path = public, extensions");
    expect(sql).toContain("DROP TRIGGER IF EXISTS trg_discovery_candidates_immutable_provenance ON public.discovery_candidates;");
    expect(sql).toContain("CREATE TRIGGER trg_discovery_candidates_immutable_provenance");
    expect(sql).toContain("BEFORE UPDATE ON public.discovery_candidates");

    const guardedFieldsInSql = Array.from(
      sql.matchAll(/IF\s+NEW\.([a-z_]+)\s+IS\s+DISTINCT\s+FROM\s+OLD\.\1\s+THEN/g),
      (m) => m[1]
    );
    expect(new Set(guardedFieldsInSql)).toEqual(new Set(protectedFields));
    expect(guardedFieldsInSql).toHaveLength(protectedFields.length);

    // 2. Simulate trigger evaluation from the extracted SQL guard list
    const runParsedProvenanceTrigger = (
      oldRow: DiscoveryCandidateRecord,
      newRow: DiscoveryCandidateRecord
    ) => {
      const changed = guardedFieldsInSql.filter((col) => {
        const prevVal = (oldRow as unknown as Record<string, unknown>)[col];
        const nextVal = (newRow as unknown as Record<string, unknown>)[col];
        return JSON.stringify(prevVal ?? null) !== JSON.stringify(nextVal ?? null);
      });
      if (changed.length > 0) {
        throw new Error(
          `Original discovery candidate evidence and provenance fields are immutable after insertion and cannot be modified: ${changed.join(", ")}`
        );
      }
      return newRow;
    };

    const svc = loadRealService();
    const unverifiedBuilding = svc
      .getSnapshot()
      .buildings.find((b) => b.verification_status !== "VERIFIED")!;

    const staged = svc.stageDiscoveryBundle(
      EDITOR,
      [SAMPLE_OSM_SOURCE],
      [
        {
          candidate_id: "DSC-TRG-1",
          discovery_source_id: SAMPLE_OSM_SOURCE.discovery_source_id,
          source_record_key: "way/90123",
          source_url: "https://www.openstreetmap.org/way/90123",
          retrieved_at: "2026-12-16T10:00:00Z",
          license_type: "ODbL-1.0",
          attribution_text: "© OpenStreetMap contributors (ODbL 1.0)",
          entity_type: "building",
          proposed_name: "Original Research Name",
          alternate_names: ["Alt Name 1"],
          proposed_category: "Academic",
          proposed_building_id: unverifiedBuilding.building_id,
          proposed_payload: { levels: "2", osm_id: "way/90123" },
          evidence_summary: "Original unmodified evidence summary.",
          raw_excerpt: null,
          proposed_geom: { type: "Point", coordinates: [77.408, 23.214] },
          centroid_lng: 77.408,
          centroid_lat: 23.214,
          confidence: "MEDIUM",
          proposed_verification_status: "UNVERIFIED",
        },
        {
          candidate_id: "DSC-TRG-2",
          discovery_source_id: SAMPLE_OSM_SOURCE.discovery_source_id,
          source_record_key: "node/90124",
          source_url: "https://www.openstreetmap.org/node/90124",
          license_type: "ODbL-1.0",
          entity_type: "facility",
          proposed_name: "Unlinked Kiosk",
          evidence_summary: "Evidence for CREATE_NEW.",
          proposed_geom: { type: "Point", coordinates: [77.4082, 23.2142] },
          centroid_lng: 77.4082,
          centroid_lat: 23.2142,
        },
        {
          candidate_id: "DSC-TRG-3",
          discovery_source_id: SAMPLE_OSM_SOURCE.discovery_source_id,
          source_record_key: "node/90125",
          source_url: "https://www.openstreetmap.org/node/90125",
          license_type: "ODbL-1.0",
          entity_type: "facility",
          proposed_name: "Noise Entry",
          evidence_summary: "Evidence for REJECT.",
        },
        {
          candidate_id: "DSC-TRG-4",
          discovery_source_id: SAMPLE_OSM_SOURCE.discovery_source_id,
          source_record_key: "node/90126",
          source_url: "https://www.openstreetmap.org/node/90126",
          license_type: "ODbL-1.0",
          entity_type: "facility",
          proposed_name: "Duplicate Entry",
          evidence_summary: "Evidence for MARK_DUPLICATE.",
        },
      ]
    );

    const baseRow = staged.candidates[0]!;

    // Negative cases: changing ANY single protected provenance/evidence field raises
    const negativeMutations: Record<(typeof protectedFields)[number], unknown> = {
      candidate_id: "DSC-TRG-TAMPERED",
      discovery_source_id: "DSC-SRC-TAMPERED",
      source_record_key: null,
      source_url: "https://tampered.example.com",
      retrieved_at: "2026-12-16T12:00:00Z",
      license_type: "CC0",
      attribution_text: null,
      entity_type: "facility",
      proposed_name: "Tampered Name",
      alternate_names: ["Modified Alias"],
      proposed_category: "Hostel",
      proposed_building_id: null,
      proposed_payload: { levels: "99" },
      evidence_summary: "Rewritten evidence",
      raw_excerpt: "Injected excerpt from NULL",
      proposed_geom: { type: "Point", coordinates: [77.409, 23.215] },
      centroid_lng: 77.409,
      centroid_lat: 23.215,
      confidence: "HIGH",
      proposed_verification_status: "VERIFIED",
    };

    for (const field of protectedFields) {
      const tampered: DiscoveryCandidateRecord = {
        ...baseRow,
        [field]: negativeMutations[field],
      } as DiscoveryCandidateRecord;
      expect(() => runParsedProvenanceTrigger(baseRow, tampered)).toThrow(
        new RegExp(`immutable.*${field}`, "i")
      );
    }

    // Positive case 1: updating ONLY decision-related columns succeeds cleanly (including preserved NULLs like raw_excerpt)
    const allowedUpdate: DiscoveryCandidateRecord = {
      ...baseRow,
      decision_status: "MERGED",
      decision_action: "APPROVE_MERGE",
      decision_note: "Owner verified against institutional floor register.",
      duplicate_of_candidate_id: null,
      matched_entity_type: "building",
      matched_entity_id: unverifiedBuilding.building_id,
      match_method: "manual_link",
      promoted_change_id: "00000000-0000-0000-0000-000000000099",
      reviewed_by: OWNER.user_id,
      reviewed_by_email: OWNER.email,
      reviewed_at: "2026-12-16T11:00:00Z",
    };
    expect(() => runParsedProvenanceTrigger(baseRow, allowedUpdate)).not.toThrow();

    // Positive case 2: every OWNER decision workflow preserves all 20 immutable fields
    const before1 = structuredClone(staged.candidates[0]!);
    const mergedRes = svc.decideDiscoveryCandidate(OWNER, {
      candidateId: "DSC-TRG-1",
      action: "APPROVE_MERGE",
      targetEntityId: unverifiedBuilding.building_id,
      decisionNote: "Merge allowed without provenance mutation",
    });
    expect(() => runParsedProvenanceTrigger(before1, mergedRes.candidate)).not.toThrow();

    const before2 = structuredClone(staged.candidates[1]!);
    const createdRes = svc.decideDiscoveryCandidate(OWNER, {
      candidateId: "DSC-TRG-2",
      action: "CREATE_NEW",
      newRecordId: "POI-TRG-KIOSK",
      decisionNote: "Create new allowed without provenance mutation",
    });
    expect(() => runParsedProvenanceTrigger(before2, createdRes.candidate)).not.toThrow();

    const before3 = structuredClone(staged.candidates[2]!);
    const rejectedRes = svc.decideDiscoveryCandidate(OWNER, {
      candidateId: "DSC-TRG-3",
      action: "REJECT",
      decisionNote: "Reject allowed without provenance mutation",
    });
    expect(() => runParsedProvenanceTrigger(before3, rejectedRes.candidate)).not.toThrow();

    const before4 = structuredClone(staged.candidates[3]!);
    const dupRes = svc.decideDiscoveryCandidate(OWNER, {
      candidateId: "DSC-TRG-4",
      action: "MARK_DUPLICATE",
      duplicateOfCandidateId: "DSC-TRG-2",
      decisionNote: "Mark duplicate allowed without provenance mutation",
    });
    expect(() => runParsedProvenanceTrigger(before4, dupRes.candidate)).not.toThrow();
  });

  it("resolves target building spatial location, linked departments/floors, and nearby buildings for visual preview", () => {
    const svc = loadRealService();
    const state = svc.getSnapshot();
    const b08 = state.buildings.find((b) => b.building_id === "MANIT-B08");
    expect(b08).toBeDefined();

    const bundle = JSON.parse(fs.readFileSync(DISCOVERY_BUNDLE_PATH, "utf-8")) as {
      candidates: DiscoveryCandidateRecord[];
    };
    const cseCandidate =
      bundle.candidates.find((c) => c.matched_entity_id === "MANIT-B08") ?? bundle.candidates[0]!;

    const ctx = resolveDiscoveryContext({
      candidate: cseCandidate,
      targetEntityId: "MANIT-B08",
      buildings: state.buildings,
      departments: state.departments,
      hostels: state.hostels,
      facilities: state.facilities,
      floors: state.floors,
      rooms: state.rooms,
      entrances: state.entrances,
      outdoorGeometries: state.outdoorGeometries,
    });

    expect(ctx.targetBuilding?.building_id).toBe("MANIT-B08");
    expect(ctx.candidateCentroid).not.toBeNull();
    expect(ctx.primaryTargetGeometry).not.toBeNull();
    expect(ctx.linkedFloors.length).toBeGreaterThanOrEqual(1);
    expect(ctx.linkedRoomsCount).toBeGreaterThanOrEqual(1);
    expect(ctx.nearbyBuildings.length).toBeGreaterThanOrEqual(1);

    const b07Ctx = resolveDiscoveryContext({
      candidate: null,
      targetEntityId: "MANIT-B07",
      buildings: state.buildings,
      departments: state.departments,
      hostels: state.hostels,
      facilities: state.facilities,
      floors: state.floors,
      rooms: state.rooms,
      entrances: state.entrances,
      outdoorGeometries: state.outdoorGeometries,
    });
    expect(b07Ctx.linkedDepartments.length).toBeGreaterThanOrEqual(1);

    const bounds = extractGeoJsonBounds(
      [ctx.candidateGeometry, ctx.primaryTargetGeometry],
      [ctx.candidateCentroid, ctx.targetCentroid]
    );
    expect(bounds).not.toBeNull();
    expect(bounds![0][0]).toBeLessThanOrEqual(bounds![1][0]);
    expect(bounds![0][1]).toBeLessThanOrEqual(bounds![1][1]);
  });
});
