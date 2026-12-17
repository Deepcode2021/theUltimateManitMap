import type {
  AdminProfile,
  DataChangeRecord,
  DiscoveryCandidateRecord,
  DiscoveryConflictFlag,
  DiscoveryDecisionAction,
  DiscoveryDecisionStatus,
  DiscoveryMatchMethod,
  DiscoverySourceRecord,
  GeoJsonGeometry,
  ManagedBuilding,
  ManagedDepartment,
  ManagedFacility,
  ManagedHostel,
  OutdoorGeometryRecord,
} from "../types";
import { assertPermission } from "../permissions";
import { validateOutdoorGeoJson } from "../geometry";
import {
  DiscoveryCandidateInputSchema,
  DiscoveryDecisionInputSchema,
} from "../validation";
import type { CampusStateSnapshot } from "../service";

export function normalizeDiscoveryName(val: string | null | undefined): string {
  if (!val) return "";
  return val
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function tokenJaccard(a: string, b: string): number {
  const ta = new Set(normalizeDiscoveryName(a).split(" ").filter(Boolean));
  const tb = new Set(normalizeDiscoveryName(b).split(" ").filter(Boolean));
  if (ta.size === 0 || tb.size === 0) return 0;
  let inter = 0;
  for (const t of ta) {
    if (tb.has(t)) inter += 1;
  }
  return inter / (ta.size + tb.size - inter);
}

export function haversineMeters(
  a: [number, number],
  b: [number, number]
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLon = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function computeGeometryCentroid(
  geom: GeoJsonGeometry | null | undefined
): [number, number] | null {
  if (!geom) return null;
  if (geom.type === "Point") {
    const c = geom.coordinates as [number, number];
    return Array.isArray(c) && c.length >= 2 ? [Number(c[0]), Number(c[1])] : null;
  }
  const ring =
    geom.type === "Polygon"
      ? (geom.coordinates as number[][][])[0]
      : geom.type === "MultiPolygon"
        ? (geom.coordinates as number[][][][])[0]?.[0]
        : (geom.coordinates as number[][]);
  if (!Array.isArray(ring) || ring.length === 0) return null;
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

function getOutdoorCentroid(
  outdoorGeometries: OutdoorGeometryRecord[],
  entityId: string | null,
  osmId: string | null
): [number, number] | null {
  const rec = outdoorGeometries.find(
    (g) =>
      !g.archived_at &&
      ((entityId && g.entity_id === entityId) || (osmId && g.osm_id === osmId))
  );
  return computeGeometryCentroid(rec?.geometry);
}

/**
 * Matches a raw candidate against existing campus records & staged candidates.
 * Strictly forbids auto-assigning entities on spatial proximity or fuzzy similarity;
 * those are surfaced as review hints only (`matched_entity_id = null`).
 */
export function evaluateDiscoveryCandidate(
  raw: unknown,
  snapshot: CampusStateSnapshot,
  existingCandidates: DiscoveryCandidateRecord[]
): DiscoveryCandidateRecord {
  const parsed = DiscoveryCandidateInputSchema.parse(raw);
  const retrievedAt = parsed.retrieved_at || new Date().toISOString();
  const payload = parsed.proposed_payload ?? {};
  const osmId =
    typeof payload.osm_id === "string" && payload.osm_id.trim()
      ? payload.osm_id.trim()
      : null;
  const explicitTargetId =
    typeof payload.target_id === "string" && payload.target_id.trim()
      ? payload.target_id.trim()
      : parsed.entity_type === "building" &&
          typeof parsed.proposed_building_id === "string" &&
          parsed.proposed_building_id.trim()
        ? parsed.proposed_building_id.trim()
        : parsed.entity_type === "hostel" &&
            typeof payload.hostel_id === "string" &&
            payload.hostel_id.trim()
          ? payload.hostel_id.trim()
          : null;

  const geom = (parsed.proposed_geom ?? null) as GeoJsonGeometry | null;
  const computedCentroid = computeGeometryCentroid(geom);
  const centroidLng = parsed.centroid_lng ?? computedCentroid?.[0] ?? null;
  const centroidLat = parsed.centroid_lat ?? computedCentroid?.[1] ?? null;

  const conflictFlags: DiscoveryConflictFlag[] = [];

  if (geom) {
    const gRes = validateOutdoorGeoJson(geom);
    if (!gRes.valid) {
      conflictFlags.push({
        code: "INVALID_GEOMETRY",
        topic: "Geometry validation",
        existing_value: null,
        candidate_value: geom.type,
        severity: "blocking",
        message: gRes.errors.join("; "),
      });
    }
  }

  // 1. Exact ID / OSM ID / Exact Normalized Name Matching ONLY
  let matchedEntityType: string | null = null;
  let matchedEntityId: string | null = null;
  let matchMethod: DiscoveryMatchMethod = "unmatched";

  const normCandidate = normalizeDiscoveryName(parsed.proposed_name);

  if (explicitTargetId) {
    const b = snapshot.buildings.find((x) => x.building_id === explicitTargetId);
    const d = snapshot.departments.find((x) => x.department_id === explicitTargetId);
    const h = snapshot.hostels.find((x) => x.hostel_id === explicitTargetId);
    const f = snapshot.facilities.find((x) => x.poi_id === explicitTargetId);
    const r = snapshot.rooms.find((x) => x.room_id === explicitTargetId);
    if (b) {
      matchedEntityType = "building";
      matchedEntityId = b.building_id;
      matchMethod = "exact_id";
    } else if (d) {
      matchedEntityType = "department";
      matchedEntityId = d.department_id;
      matchMethod = "exact_id";
    } else if (h) {
      matchedEntityType = "hostel";
      matchedEntityId = h.hostel_id;
      matchMethod = "exact_id";
    } else if (f) {
      matchedEntityType = "facility";
      matchedEntityId = f.poi_id;
      matchMethod = "exact_id";
    } else if (r) {
      matchedEntityType = "room";
      matchedEntityId = r.room_id;
      matchMethod = "exact_id";
    }
  }

  if (!matchedEntityId && osmId) {
    const bByOsm = snapshot.buildings.find((b) => b.osm_source_id === osmId);
    if (bByOsm) {
      matchedEntityType = "building";
      matchedEntityId = bByOsm.building_id;
      matchMethod = "exact_osm_id";
    } else {
      const og = snapshot.outdoorGeometries.find(
        (g) => !g.archived_at && g.osm_id === osmId && g.entity_id
      );
      if (og?.entity_id) {
        matchedEntityType = og.entity_type;
        matchedEntityId = og.entity_id;
        matchMethod = "exact_osm_id";
      }
    }
  }

  if (!matchedEntityId && normCandidate) {
    if (parsed.entity_type === "building" || parsed.entity_type === "building_alias" || parsed.entity_type === "outdoor_geometry") {
      const exactB = snapshot.buildings.find(
        (b) =>
          normalizeDiscoveryName(b.name) === normCandidate ||
          normalizeDiscoveryName(b.common_name) === normCandidate ||
          b.aliases.some((al) => normalizeDiscoveryName(al) === normCandidate)
      );
      if (exactB) {
        matchedEntityType = "building";
        matchedEntityId = exactB.building_id;
        matchMethod = "exact_name";
      }
    } else if (parsed.entity_type === "department") {
      const exactD = snapshot.departments.find(
        (d) => normalizeDiscoveryName(d.name) === normCandidate
      );
      if (exactD) {
        matchedEntityType = "department";
        matchedEntityId = exactD.department_id;
        matchMethod = "exact_name";
      }
    } else if (parsed.entity_type === "hostel") {
      const exactH = snapshot.hostels.find(
        (h) =>
          normalizeDiscoveryName(h.official_name) === normCandidate ||
          normalizeDiscoveryName(`Hostel ${h.hostel_number}`) === normCandidate ||
          normalizeDiscoveryName(`Hostel No. ${h.hostel_number}`) === normCandidate
      );
      if (exactH) {
        matchedEntityType = "hostel";
        matchedEntityId = exactH.hostel_id;
        matchMethod = "exact_name";
      }
    } else if (parsed.entity_type === "facility") {
      const exactF = snapshot.facilities.find(
        (f) => normalizeDiscoveryName(f.name) === normCandidate
      );
      if (exactF) {
        matchedEntityType = "facility";
        matchedEntityId = exactF.poi_id;
        matchMethod = "exact_name";
      }
    }
  }

  // 2. Anti-Guessing Hints (NEVER sets matched_entity_id automatically)
  if (!matchedEntityId) {
    if (centroidLng !== null && centroidLat !== null) {
      let nearestBld: { id: string; name: string; dist: number } | null = null;
      for (const b of snapshot.buildings) {
        const bCentroid = getOutdoorCentroid(
          snapshot.outdoorGeometries,
          b.building_id,
          b.osm_source_id
        );
        if (!bCentroid) continue;
        const dist = haversineMeters([centroidLng, centroidLat], bCentroid);
        if (dist <= 65 && (!nearestBld || dist < nearestBld.dist)) {
          nearestBld = { id: b.building_id, name: b.name, dist };
        }
      }
      if (nearestBld) {
        matchMethod = "proximity_hint_review_only";
        conflictFlags.push({
          code: "PROXIMITY_HINT_NOT_AUTO_ASSIGNED",
          topic: "Spatial proximity hint (manual review required)",
          existing_value: `${nearestBld.id} (${nearestBld.name})`,
          candidate_value: `${Math.round(nearestBld.dist)}m from candidate`,
          severity: "info",
          message: `Nearby existing building ${nearestBld.id} detected (~${Math.round(nearestBld.dist)}m), but not auto-assigned.`,
        });
      }
    }

    if (matchMethod === "unmatched" && normCandidate) {
      const pool: Array<{ id: string; name: string }> =
        parsed.entity_type === "department"
          ? snapshot.departments.map((d) => ({ id: d.department_id, name: d.name }))
          : parsed.entity_type === "facility"
            ? snapshot.facilities.map((f) => ({ id: f.poi_id, name: f.name }))
            : snapshot.buildings.map((b) => ({ id: b.building_id, name: b.name }));
      let bestFuzzy: { id: string; name: string; score: number } | null = null;
      for (const item of pool) {
        const score = tokenJaccard(parsed.proposed_name, item.name);
        if (score >= 0.45 && (!bestFuzzy || score > bestFuzzy.score)) {
          bestFuzzy = { ...item, score };
        }
      }
      if (bestFuzzy) {
        matchMethod = "fuzzy_hint_review_only";
        conflictFlags.push({
          code: "FUZZY_NAME_HINT_NOT_AUTO_ASSIGNED",
          topic: "Name similarity hint (manual review required)",
          existing_value: `${bestFuzzy.id} (${bestFuzzy.name})`,
          candidate_value: parsed.proposed_name,
          severity: "info",
          message: `Token similarity (${bestFuzzy.score.toFixed(2)}) with ${bestFuzzy.id}; manual verification required.`,
        });
      }
    }
  }

  // 3. Conflict Checks Against Matched Existing Record (including VERIFIED protection)
  if (matchedEntityId && matchedEntityType === "building") {
    const existingB = snapshot.buildings.find((b) => b.building_id === matchedEntityId);
    if (existingB) {
      if (existingB.verification_status === "VERIFIED") {
        conflictFlags.push({
          code: "VERIFIED_RECORD_PROTECTED",
          topic: "Existing record is VERIFIED",
          existing_value: existingB.name,
          candidate_value: parsed.proposed_name,
          severity: "blocking",
          message: `Building ${existingB.building_id} is VERIFIED and cannot be automatically overwritten.`,
        });
      }
      if (
        normCandidate &&
        normalizeDiscoveryName(existingB.name) !== normCandidate &&
        !existingB.aliases.some((a) => normalizeDiscoveryName(a) === normCandidate)
      ) {
        conflictFlags.push({
          code: "NAME_MISMATCH",
          topic: "Building name difference",
          existing_value: existingB.name,
          candidate_value: parsed.proposed_name,
          severity: "warning",
          message: `Discovered name "${parsed.proposed_name}" differs from stored "${existingB.name}".`,
        });
      }
      if (existingB.osm_match_status === "review_needed") {
        conflictFlags.push({
          code: "EXISTING_OSM_MATCH_CONFLICT",
          topic: "Existing building flagged review_needed",
          existing_value: existingB.osm_match_reason ?? "review_needed",
          candidate_value: osmId ?? parsed.source_url,
          severity: "warning",
          message: `Target ${existingB.building_id} already has an unresolved OSM match conflict.`,
        });
      }
      const proposedLevels =
        payload.levels !== undefined && payload.levels !== null
          ? String(payload.levels).trim()
          : null;
      if (
        proposedLevels &&
        existingB.floors_declared &&
        !existingB.floors_declared.toLowerCase().includes(proposedLevels.toLowerCase())
      ) {
        conflictFlags.push({
          code: "FLOOR_COUNT_CONFLICT",
          topic: "Declared floor count mismatch",
          existing_value: existingB.floors_declared,
          candidate_value: proposedLevels,
          severity: "warning",
          message: `Discovered levels "${proposedLevels}" differs from declared "${existingB.floors_declared}".`,
        });
      }
    }
  } else if (matchedEntityId && matchedEntityType === "hostel") {
    const existingH = snapshot.hostels.find((h) => h.hostel_id === matchedEntityId);
    if (existingH) {
      if (existingH.verification_status === "VERIFIED") {
        conflictFlags.push({
          code: "VERIFIED_RECORD_PROTECTED",
          topic: "Existing record is VERIFIED",
          existing_value: existingH.official_name ?? existingH.hostel_number,
          candidate_value: parsed.proposed_name,
          severity: "blocking",
          message: `Hostel ${existingH.hostel_id} is VERIFIED and cannot be overwritten.`,
        });
      }
      if (
        existingH.official_name &&
        normalizeDiscoveryName(existingH.official_name) !== normCandidate
      ) {
        conflictFlags.push({
          code: "HOSTEL_NAME_CONFLICT",
          topic: "Hostel official name mismatch",
          existing_value: existingH.official_name,
          candidate_value: parsed.proposed_name,
          severity: "warning",
          message: `Existing official name "${existingH.official_name}" vs discovered "${parsed.proposed_name}".`,
        });
      }
      if (
        typeof payload.gender === "string" &&
        existingH.gender &&
        existingH.gender !== "Unknown" &&
        !existingH.gender.toLowerCase().includes(payload.gender.toLowerCase())
      ) {
        conflictFlags.push({
          code: "HOSTEL_GENDER_CONFLICT",
          topic: "Hostel gender classification mismatch",
          existing_value: existingH.gender,
          candidate_value: payload.gender,
          severity: "warning",
          message: `Stored gender "${existingH.gender}" conflicts with candidate "${payload.gender}".`,
        });
      }
    }
  } else if (matchedEntityId && matchedEntityType === "department") {
    const existingD = snapshot.departments.find((d) => d.department_id === matchedEntityId);
    if (existingD) {
      if (existingD.verification_status === "VERIFIED") {
        conflictFlags.push({
          code: "VERIFIED_RECORD_PROTECTED",
          topic: "Existing record is VERIFIED",
          existing_value: existingD.name,
          candidate_value: parsed.proposed_name,
          severity: "blocking",
          message: `Department ${existingD.department_id} is VERIFIED and cannot be overwritten.`,
        });
      }
      if (
        parsed.proposed_building_id &&
        existingD.building_id &&
        parsed.proposed_building_id !== existingD.building_id
      ) {
        conflictFlags.push({
          code: "DEPT_BUILDING_CONFLICT",
          topic: "Department building assignment conflict",
          existing_value: existingD.building_id,
          candidate_value: parsed.proposed_building_id,
          severity: "warning",
          message: `Department ${existingD.department_id} currently links to ${existingD.building_id}, candidate suggests ${parsed.proposed_building_id}.`,
        });
      }
    }
  } else if (matchedEntityId && matchedEntityType === "facility") {
    const existingF = snapshot.facilities.find((f) => f.poi_id === matchedEntityId);
    if (existingF) {
      if (existingF.verification_status === "VERIFIED") {
        conflictFlags.push({
          code: "VERIFIED_RECORD_PROTECTED",
          topic: "Existing record is VERIFIED",
          existing_value: existingF.name,
          candidate_value: parsed.proposed_name,
          severity: "blocking",
          message: `Facility ${existingF.poi_id} is VERIFIED and cannot be overwritten.`,
        });
      }
      if (
        existingF.coordinates &&
        centroidLng !== null &&
        centroidLat !== null &&
        haversineMeters(existingF.coordinates, [centroidLng, centroidLat]) > 50
      ) {
        const dist = haversineMeters(existingF.coordinates, [centroidLng, centroidLat]);
        conflictFlags.push({
          code: "COORDINATE_OFFSET_CONFLICT",
          topic: "Facility coordinates differ > 50m",
          existing_value: existingF.coordinates.join(","),
          candidate_value: `${centroidLng},${centroidLat} (${Math.round(dist)}m apart)`,
          severity: "warning",
          message: `Candidate point is ${Math.round(dist)}m from stored coordinates on ${existingF.poi_id}.`,
        });
      }
    }
  }

  // 4. Duplicate Detection Against Existing Candidates
  let duplicateOfId: string | null = null;
  for (const prev of existingCandidates) {
    if (prev.candidate_id === parsed.candidate_id) continue;
    if (prev.decision_status === "REJECTED") continue;

    if (
      parsed.source_record_key &&
      prev.source_record_key &&
      prev.discovery_source_id === parsed.discovery_source_id &&
      prev.entity_type === parsed.entity_type &&
      prev.source_record_key === parsed.source_record_key
    ) {
      duplicateOfId = prev.candidate_id;
      break;
    }

    const sameName =
      normCandidate.length > 0 &&
      !normCandidate.startsWith("tagged osm structure") &&
      normalizeDiscoveryName(prev.proposed_name) === normCandidate &&
      prev.entity_type === parsed.entity_type;

    if (sameName) {
      if (
        centroidLng !== null &&
        centroidLat !== null &&
        prev.centroid_lng !== null &&
        prev.centroid_lat !== null
      ) {
        const dist = haversineMeters(
          [centroidLng, centroidLat],
          [prev.centroid_lng, prev.centroid_lat]
        );
        if (dist <= 30) {
          duplicateOfId = prev.candidate_id;
          break;
        }
      } else {
        duplicateOfId = prev.candidate_id;
        break;
      }
    }

    if (
      centroidLng !== null &&
      centroidLat !== null &&
      prev.centroid_lng !== null &&
      prev.centroid_lat !== null &&
      prev.entity_type === parsed.entity_type
    ) {
      const dist = haversineMeters(
        [centroidLng, centroidLat],
        [prev.centroid_lng, prev.centroid_lat]
      );
      if (dist <= 20 && tokenJaccard(parsed.proposed_name, prev.proposed_name) >= 0.75) {
        duplicateOfId = prev.candidate_id;
        break;
      }
    }
  }

  let decisionStatus: DiscoveryDecisionStatus = "NEW";
  if (duplicateOfId) {
    decisionStatus = "DUPLICATE";
  } else if (
    conflictFlags.length > 0 ||
    matchMethod === "proximity_hint_review_only" ||
    matchMethod === "fuzzy_hint_review_only" ||
    !matchedEntityId
  ) {
    decisionStatus = "NEEDS_REVIEW";
  }

  return {
    candidate_id: parsed.candidate_id,
    discovery_source_id: parsed.discovery_source_id,
    source_record_key: parsed.source_record_key ?? null,
    source_url: parsed.source_url,
    retrieved_at: retrievedAt,
    license_type: parsed.license_type,
    attribution_text: parsed.attribution_text ?? null,
    entity_type: parsed.entity_type,
    proposed_name: parsed.proposed_name,
    alternate_names: parsed.alternate_names ?? [],
    proposed_category: parsed.proposed_category ?? null,
    proposed_building_id: parsed.proposed_building_id ?? null,
    proposed_payload: payload,
    evidence_summary: parsed.evidence_summary,
    raw_excerpt: parsed.raw_excerpt ?? null,
    proposed_geom: geom,
    centroid_lng: centroidLng,
    centroid_lat: centroidLat,
    matched_entity_type: matchedEntityType,
    matched_entity_id: matchedEntityId,
    match_method: matchMethod,
    duplicate_of_candidate_id: duplicateOfId,
    conflict_flags: conflictFlags,
    confidence: parsed.confidence,
    proposed_verification_status: parsed.proposed_verification_status,
    decision_status: decisionStatus,
    decision_action: null,
    decision_note: null,
    promoted_change_id: null,
    reviewed_by: null,
    reviewed_by_email: null,
    reviewed_at: null,
  };
}

function escapeCsvCell(val: unknown): string {
  const str = val === null || val === undefined ? "" : String(val);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportDiscoveryCsv(candidates: DiscoveryCandidateRecord[]): string {
  const headers = [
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
    "match_method",
    "matched_entity_type",
    "matched_entity_id",
    "duplicate_of_candidate_id",
    "conflict_count",
    "confidence",
    "proposed_verification_status",
    "decision_status",
    "centroid_lng",
    "centroid_lat",
    "evidence_summary",
  ];

  const rows = candidates.map((c) =>
    [
      c.candidate_id,
      c.discovery_source_id,
      c.source_record_key,
      c.source_url,
      c.retrieved_at,
      c.license_type,
      c.attribution_text,
      c.entity_type,
      c.proposed_name,
      c.alternate_names.join("; "),
      c.proposed_category,
      c.proposed_building_id,
      c.match_method,
      c.matched_entity_type,
      c.matched_entity_id,
      c.duplicate_of_candidate_id,
      c.conflict_flags.length,
      c.confidence,
      c.proposed_verification_status,
      c.decision_status,
      c.centroid_lng,
      c.centroid_lat,
      c.evidence_summary,
    ]
      .map(escapeCsvCell)
      .join(",")
  );

  return [headers.join(","), ...rows].join("\n");
}

export function exportDiscoveryGeoJson(
  candidates: DiscoveryCandidateRecord[],
  sources?: DiscoverySourceRecord[]
) {
  const features = candidates
    .map((c) => {
      const geometry: GeoJsonGeometry | null =
        c.proposed_geom ??
        (c.centroid_lng !== null && c.centroid_lat !== null
          ? { type: "Point", coordinates: [c.centroid_lng, c.centroid_lat] }
          : null);
      if (!geometry) return null;
      return {
        type: "Feature" as const,
        id: c.candidate_id,
        properties: {
          candidate_id: c.candidate_id,
          discovery_source_id: c.discovery_source_id,
          source_record_key: c.source_record_key,
          source_url: c.source_url,
          retrieved_at: c.retrieved_at,
          license_type: c.license_type,
          attribution_text: c.attribution_text,
          entity_type: c.entity_type,
          proposed_name: c.proposed_name,
          proposed_category: c.proposed_category,
          proposed_building_id: c.proposed_building_id,
          match_method: c.match_method,
          matched_entity_id: c.matched_entity_id,
          duplicate_of_candidate_id: c.duplicate_of_candidate_id,
          conflict_count: c.conflict_flags.length,
          decision_status: c.decision_status,
          confidence: c.confidence,
          evidence_summary: c.evidence_summary,
        },
        geometry,
      };
    })
    .filter((f): f is NonNullable<typeof f> => f !== null);

  return {
    type: "FeatureCollection" as const,
    attribution:
      "OpenStreetMap data © OpenStreetMap contributors (ODbL 1.0) & public MANIT Bhopal institutional records.",
    generated_at: new Date().toISOString(),
    source_count: sources?.length ?? 0,
    features,
  };
}

function makeUuid(): string {
  return crypto.randomUUID();
}

function slugId(prefix: string, name: string): string {
  const slug = name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 24);
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${prefix}-${slug || "ITEM"}-${rand}`;
}

/**
 * Applies OWNER decision (Approve/Merge, Create New, Reject, Mark Duplicate) in memory
 * with strict non-overwrite protection for VERIFIED records and DRAFT integration
 * into `data_changes`.
 */
export function applyDiscoveryDecisionInMemory(
  state: CampusStateSnapshot,
  actor: AdminProfile,
  rawDecision: unknown
): {
  candidate: DiscoveryCandidateRecord;
  change: DataChangeRecord | null;
} {
  assertPermission(actor, "approve_discovery", state.settings);
  const input = DiscoveryDecisionInputSchema.parse(rawDecision);
  const candidates = state.discoveryCandidates ?? [];
  const idx = candidates.findIndex((c) => c.candidate_id === input.candidateId);
  if (idx === -1) {
    throw new Error(`Discovery candidate '${input.candidateId}' not found.`);
  }

  const cand = candidates[idx];
  const now = new Date().toISOString();

  if (input.action === "REJECT" || input.action === "MARK_DUPLICATE") {
    const nextStatus: DiscoveryDecisionStatus =
      input.action === "MARK_DUPLICATE" ? "DUPLICATE" : "REJECTED";
    const updated: DiscoveryCandidateRecord = {
      ...cand,
      decision_status: nextStatus,
      decision_action: input.action as DiscoveryDecisionAction,
      decision_note: input.decisionNote ?? cand.decision_note,
      duplicate_of_candidate_id:
        input.action === "MARK_DUPLICATE"
          ? input.duplicateOfCandidateId ?? cand.duplicate_of_candidate_id
          : cand.duplicate_of_candidate_id,
      reviewed_by: actor.user_id,
      reviewed_by_email: actor.email,
      reviewed_at: now,
    };
    candidates[idx] = updated;
    state.discoveryCandidates = candidates;
    state.auditLogs.unshift({
      log_id: makeUuid(),
      actor_id: actor.user_id,
      actor_email: actor.email,
      actor_role: actor.role,
      entity_type: "discovery_candidate",
      entity_id: cand.candidate_id,
      action: input.action === "REJECT" ? "REJECT" : "UPDATE",
      previous_values: { decision_status: cand.decision_status },
      new_values: {
        decision_status: nextStatus,
        decision_note: input.decisionNote ?? null,
      },
      review_status: input.action,
      publish_status: null,
      notes: `Discovery candidate ${nextStatus}`,
      created_at: now,
    });
    return { candidate: updated, change: null };
  }

  if (cand.decision_status === "MERGED" || cand.decision_status === "CREATED_NEW") {
    throw new Error(
      `Discovery candidate '${cand.candidate_id}' has already been promoted (${cand.decision_status}).`
    );
  }

  if (input.action === "APPROVE_MERGE") {
    const targetId = input.targetEntityId || cand.matched_entity_id;
    if (!targetId) {
      throw new Error("targetEntityId is required to merge a discovery candidate.");
    }

    const existingB = state.buildings.find((b) => b.building_id === targetId);
    const existingD = state.departments.find((d) => d.department_id === targetId);
    const existingH = state.hostels.find((h) => h.hostel_id === targetId);
    const existingF = state.facilities.find((f) => f.poi_id === targetId);

    const existingVerif =
      existingB?.verification_status ??
      existingD?.verification_status ??
      existingH?.verification_status ??
      existingF?.verification_status ??
      null;

    if (!existingB && !existingD && !existingH && !existingF) {
      throw new Error(`Target record '${targetId}' not found for merge.`);
    }

    // Rule 8: Never overwrite existing VERIFIED records
    if (existingVerif === "VERIFIED") {
      throw new Error(
        `Protected: cannot overwrite existing VERIFIED record '${targetId}'. Preserve verified data and resolve conflicts manually.`
      );
    }

    let previousData: Record<string, unknown> = {};
    let proposedData: Record<string, unknown> = {};
    let targetType: DataChangeRecord["entity_type"] = "building";

    if (existingB) {
      targetType = "building";
      previousData = { ...existingB };
      const mergedAliases = Array.from(
        new Set([...existingB.aliases, ...cand.alternate_names, cand.proposed_name])
      ).filter((a) => a !== existingB.name);
      proposedData = {
        ...existingB,
        aliases: mergedAliases,
        osm_source_id:
          existingB.osm_source_id ??
          (typeof cand.proposed_payload.osm_id === "string"
            ? cand.proposed_payload.osm_id
            : null),
        notes: [existingB.notes, `[Discovery ${cand.candidate_id}] ${cand.evidence_summary}`]
          .filter(Boolean)
          .join(" | "),
        source_ids: Array.from(new Set([...existingB.source_ids, cand.discovery_source_id])),
      };
    } else if (existingH) {
      targetType = "hostel";
      previousData = { ...existingH };
      proposedData = {
        ...existingH,
        official_name: existingH.official_name ?? cand.proposed_name,
        source_ids: Array.from(new Set([...existingH.source_ids, cand.discovery_source_id])),
        notes: [existingH.notes, `[Discovery ${cand.candidate_id}] ${cand.evidence_summary}`]
          .filter(Boolean)
          .join(" | "),
      };
    } else if (existingD) {
      targetType = "department";
      previousData = { ...existingD };
      proposedData = {
        ...existingD,
        building_id: existingD.building_id ?? cand.proposed_building_id ?? null,
        official_url:
          existingD.official_url ??
          (cand.source_url.startsWith("http") ? cand.source_url : null),
        source_ids: Array.from(new Set([...existingD.source_ids, cand.discovery_source_id])),
        notes: [existingD.notes, `[Discovery ${cand.candidate_id}] ${cand.evidence_summary}`]
          .filter(Boolean)
          .join(" | "),
      };
    } else if (existingF) {
      targetType = "facility";
      previousData = { ...existingF };
      proposedData = {
        ...existingF,
        building_id: existingF.building_id ?? cand.proposed_building_id ?? null,
        coordinates:
          existingF.coordinates ??
          (cand.centroid_lng !== null && cand.centroid_lat !== null
            ? [cand.centroid_lng, cand.centroid_lat]
            : null),
        source_ids: Array.from(new Set([...existingF.source_ids, cand.discovery_source_id])),
        notes: [existingF.notes, `[Discovery ${cand.candidate_id}] ${cand.evidence_summary}`]
          .filter(Boolean)
          .join(" | "),
      };
    }

    const change: DataChangeRecord = {
      change_id: makeUuid(),
      entity_type: targetType,
      entity_id: targetId,
      operation: cand.proposed_geom ? "GEOMETRY_EDIT" : "UPDATE",
      status: "DRAFT",
      summary: `Merge discovery ${cand.candidate_id} (${cand.proposed_name}) into ${targetId}`,
      previous_data: previousData,
      proposed_data: proposedData,
      geometry_geojson: cand.proposed_geom,
      review_comment: input.decisionNote ?? `Source: ${cand.source_url}`,
      submitted_by: actor.user_id,
      submitted_by_email: actor.email,
      reviewed_by: actor.user_id,
      reviewed_by_email: actor.email,
      reviewed_at: now,
      published_by: null,
      published_at: null,
      created_at: now,
      updated_at: now,
    };
    state.changes.unshift(change);

    if (cand.proposed_geom) {
      const gCheck = validateOutdoorGeoJson(cand.proposed_geom);
      if (!gCheck.valid) throw new Error(gCheck.errors.join("; "));
      state.outdoorGeometries.unshift({
        geometry_id: makeUuid(),
        entity_type: cand.entity_type === "entrance" ? "entrance" : "building",
        entity_id: targetId,
        origin_kind: "proposed_app",
        osm_id:
          typeof cand.proposed_payload.osm_id === "string"
            ? cand.proposed_payload.osm_id
            : null,
        osm_type: null,
        osm_tags: {},
        label: cand.proposed_name,
        category: cand.proposed_category,
        is_inside_campus: true,
        source_geometry_id: null,
        geometry: cand.proposed_geom,
        publish_status: "DRAFT",
        archived_at: null,
        updated_at: now,
      });
    }

    const updated: DiscoveryCandidateRecord = {
      ...cand,
      matched_entity_type: targetType,
      matched_entity_id: targetId,
      match_method: cand.match_method === "unmatched" ? "manual_link" : cand.match_method,
      decision_status: "MERGED",
      decision_action: "APPROVE_MERGE",
      decision_note: input.decisionNote ?? cand.decision_note,
      promoted_change_id: change.change_id,
      reviewed_by: actor.user_id,
      reviewed_by_email: actor.email,
      reviewed_at: now,
    };
    candidates[idx] = updated;
    state.discoveryCandidates = candidates;
    state.auditLogs.unshift({
      log_id: makeUuid(),
      actor_id: actor.user_id,
      actor_email: actor.email,
      actor_role: actor.role,
      entity_type: "discovery_candidate",
      entity_id: cand.candidate_id,
      action: "APPROVE",
      previous_values: { decision_status: cand.decision_status },
      new_values: {
        decision_status: "MERGED",
        target_entity_id: targetId,
        promoted_change_id: change.change_id,
      },
      review_status: "APPROVE_MERGE",
      publish_status: "DRAFT",
      notes: `Merged candidate into DRAFT change for ${targetId}`,
      created_at: now,
    });

    return { candidate: updated, change };
  }

  // CREATE_NEW -> Always enters DRAFT workflow, never published directly
  const newId =
    input.newRecordId ||
    slugId(
      cand.entity_type === "facility"
        ? "POI-DSC"
        : cand.entity_type === "entrance"
          ? "ENT-DSC"
          : "MANIT-DSC",
      cand.proposed_name
    );

  let createdType: DataChangeRecord["entity_type"] = "building";
  let proposedData: Record<string, unknown> = {};

  if (cand.entity_type === "facility") {
    createdType = "facility";
    const fac: ManagedFacility = {
      poi_id: newId,
      name: cand.proposed_name,
      facility_type: cand.proposed_category ?? "Facility",
      building_id: cand.proposed_building_id ?? null,
      entrance_id: null,
      coordinates:
        cand.centroid_lng !== null && cand.centroid_lat !== null
          ? [cand.centroid_lng, cand.centroid_lat]
          : null,
      opening_hours:
        typeof cand.proposed_payload.opening_hours === "string"
          ? cand.proposed_payload.opening_hours
          : null,
      verification_status: cand.proposed_verification_status,
      source_ids: [cand.discovery_source_id],
      notes: `[Discovery ${cand.candidate_id}] ${cand.evidence_summary} (${cand.source_url})`,
      publish_status: "DRAFT",
      version_num: 1,
      archived_at: null,
      updated_at: now,
    };
    state.facilities.push(fac);
    proposedData = { ...fac };
  } else if (cand.entity_type === "department") {
    createdType = "department";
    const dept: ManagedDepartment = {
      department_id: newId,
      name: cand.proposed_name,
      dept_type: cand.proposed_category ?? "Academic",
      building_id: cand.proposed_building_id ?? null,
      floor_label: null,
      hod_office_room: null,
      dept_office_room: null,
      official_url: cand.source_url.startsWith("http") ? cand.source_url : null,
      verification_status: cand.proposed_verification_status,
      source_ids: [cand.discovery_source_id],
      notes: `[Discovery ${cand.candidate_id}] ${cand.evidence_summary}`,
      publish_status: "DRAFT",
      version_num: 1,
      archived_at: null,
      updated_at: now,
    };
    state.departments.push(dept);
    proposedData = { ...dept };
  } else if (cand.entity_type === "hostel") {
    createdType = "hostel";
    const hostel: ManagedHostel = {
      hostel_id: newId,
      hostel_number: String(cand.proposed_payload.hostel_number ?? newId),
      official_name: cand.proposed_name,
      gender: String(cand.proposed_payload.gender ?? "Unknown"),
      building_id: cand.proposed_building_id ?? null,
      room_data_status: null,
      allocation_historical: null,
      verification_status: cand.proposed_verification_status,
      source_ids: [cand.discovery_source_id],
      notes: `[Discovery ${cand.candidate_id}] ${cand.evidence_summary}`,
      publish_status: "DRAFT",
      version_num: 1,
      archived_at: null,
      updated_at: now,
    };
    state.hostels.push(hostel);
    proposedData = { ...hostel };
  } else if (cand.entity_type === "entrance") {
    createdType = "entrance";
    if (cand.centroid_lng === null || cand.centroid_lat === null) {
      throw new Error("Entrance candidate requires valid coordinates.");
    }
    state.entrances.push({
      entrance_id: newId,
      building_id: cand.proposed_building_id ?? null,
      floor_id: null,
      name: cand.proposed_name,
      entrance_type: cand.proposed_category ?? "gate",
      is_accessible: false,
      coordinates: [cand.centroid_lng, cand.centroid_lat],
      osm_source_id:
        typeof cand.proposed_payload.osm_id === "string"
          ? cand.proposed_payload.osm_id
          : null,
      verification_status: cand.proposed_verification_status,
      source_ids: [cand.discovery_source_id],
      publish_status: "DRAFT",
      archived_at: null,
    });
    proposedData = {
      entrance_id: newId,
      name: cand.proposed_name,
      coordinates: [cand.centroid_lng, cand.centroid_lat],
    };
  } else {
    createdType = "building";
    const bld: ManagedBuilding = {
      building_id: newId,
      campus_id: "MANIT-001",
      name: cand.proposed_name,
      common_name: cand.alternate_names[0] ?? null,
      aliases: cand.alternate_names,
      category: cand.proposed_category ?? "Other",
      description: cand.evidence_summary,
      floors_declared:
        typeof cand.proposed_payload.levels === "string"
          ? cand.proposed_payload.levels
          : null,
      floors_status: cand.proposed_payload.levels ? "OSM_LEVELS" : "NOT_FOUND",
      verification_status: cand.proposed_verification_status,
      osm_source_id:
        typeof cand.proposed_payload.osm_id === "string"
          ? cand.proposed_payload.osm_id
          : null,
      osm_match_status: cand.proposed_payload.osm_id
        ? "matched_osm_candidate"
        : "unmatched",
      osm_match_reason: `Approved via Discovery candidate ${cand.candidate_id}`,
      mapping_note: `Source URL: ${cand.source_url} (${cand.license_type})`,
      source_ids: [cand.discovery_source_id],
      notes: `[Discovery ${cand.candidate_id}] ${cand.evidence_summary}`,
      is_provisional: true,
      publish_status: "DRAFT",
      version_num: 1,
      archived_at: null,
      updated_at: now,
    };
    state.buildings.push(bld);
    proposedData = { ...bld };
  }

  if (cand.proposed_geom) {
    const gCheck = validateOutdoorGeoJson(cand.proposed_geom);
    if (!gCheck.valid) throw new Error(gCheck.errors.join("; "));
    state.outdoorGeometries.unshift({
      geometry_id: makeUuid(),
      entity_type: createdType === "entrance" ? "entrance" : "building",
      entity_id: newId,
      origin_kind: "proposed_app",
      osm_id:
        typeof cand.proposed_payload.osm_id === "string"
          ? cand.proposed_payload.osm_id
          : null,
      osm_type: null,
      osm_tags: {},
      label: cand.proposed_name,
      category: cand.proposed_category,
      is_inside_campus: true,
      source_geometry_id: null,
      geometry: cand.proposed_geom,
      publish_status: "DRAFT",
      archived_at: null,
      updated_at: now,
    });
  }

  const change: DataChangeRecord = {
    change_id: makeUuid(),
    entity_type: createdType,
    entity_id: newId,
    operation: "CREATE",
    status: "DRAFT",
    summary: `Create ${createdType} ${newId} from discovery ${cand.candidate_id} (${cand.proposed_name})`,
    previous_data: null,
    proposed_data: proposedData,
    geometry_geojson: cand.proposed_geom,
    review_comment: input.decisionNote ?? `Source: ${cand.source_url}`,
    submitted_by: actor.user_id,
    submitted_by_email: actor.email,
    reviewed_by: actor.user_id,
    reviewed_by_email: actor.email,
    reviewed_at: now,
    published_by: null,
    published_at: null,
    created_at: now,
    updated_at: now,
  };
  state.changes.unshift(change);

  const updated: DiscoveryCandidateRecord = {
    ...cand,
    matched_entity_type: createdType,
    matched_entity_id: newId,
    decision_status: "CREATED_NEW",
    decision_action: "CREATE_NEW",
    decision_note: input.decisionNote ?? cand.decision_note,
    promoted_change_id: change.change_id,
    reviewed_by: actor.user_id,
    reviewed_by_email: actor.email,
    reviewed_at: now,
  };
  candidates[idx] = updated;
  state.discoveryCandidates = candidates;
  state.auditLogs.unshift({
    log_id: makeUuid(),
    actor_id: actor.user_id,
    actor_email: actor.email,
    actor_role: actor.role,
    entity_type: "discovery_candidate",
    entity_id: cand.candidate_id,
    action: "APPROVE",
    previous_values: { decision_status: cand.decision_status },
    new_values: {
      decision_status: "CREATED_NEW",
      created_entity_id: newId,
      promoted_change_id: change.change_id,
    },
    review_status: "CREATE_NEW",
    publish_status: "DRAFT",
    notes: `Created DRAFT ${createdType} ${newId} from discovery`,
    created_at: now,
  });

  return { candidate: updated, change };
}
