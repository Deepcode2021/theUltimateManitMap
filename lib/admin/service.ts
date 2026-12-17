import type { CampusDataset } from "@/lib/types";
import type {
  AdminProfile,
  AdminRole,
  AdminVerificationStatus,
  AuditLogRecord,
  DashboardMetrics,
  DataChangeRecord,
  DiscoveryCandidateRecord,
  DiscoverySourceRecord,
  GeoJsonGeometry,
  GeometryOriginKind,
  IndoorGeometryRecord,
  ManagedBuilding,
  ManagedDepartment,
  ManagedEntrance,
  ManagedFacility,
  ManagedFloor,
  ManagedHostel,
  ManagedMapLabel,
  ManagedRoom,
  OutdoorGeometryRecord,
  PublishStatus,
  RecordVersionRecord,
  SystemSettingsState,
} from "./types";
import { assertPermission } from "./permissions";
import {
  assertOsmOriginalProtected,
  validateFloorLocalGeometry,
  validateOutdoorGeoJson,
} from "./geometry";
import {
  BuildingInputSchema,
  DepartmentInputSchema,
  EntranceInputSchema,
  FacilityInputSchema,
  FloorInputSchema,
  HostelInputSchema,
  MapLabelInputSchema,
  RoomInputSchema,
  DiscoverySourceInputSchema,
  checkBuildingDependencies,
  validateRoomRelationships,
} from "./validation";
import { resolveNextPublishStatus, type WorkflowAction } from "./workflow";
import type { ParsedImportBundle } from "./importer";
import {
  applyDiscoveryDecisionInMemory,
  evaluateDiscoveryCandidate,
} from "./discovery/engine";

export interface CampusStateSnapshot {
  buildings: ManagedBuilding[];
  departments: ManagedDepartment[];
  hostels: ManagedHostel[];
  floors: ManagedFloor[];
  rooms: ManagedRoom[];
  facilities: ManagedFacility[];
  entrances: ManagedEntrance[];
  outdoorGeometries: OutdoorGeometryRecord[];
  indoorGeometries: IndoorGeometryRecord[];
  mapLabels?: ManagedMapLabel[];
  discoverySources?: DiscoverySourceRecord[];
  discoveryCandidates?: DiscoveryCandidateRecord[];
  changes: DataChangeRecord[];
  versions: RecordVersionRecord[];
  auditLogs: AuditLogRecord[];
  settings: SystemSettingsState;
  adminProfiles: AdminProfile[];
}

export const DEFAULT_SYSTEM_SETTINGS: SystemSettingsState = {
  allow_admin_direct_publish: true,
  allow_reviewer_publish: true,
  allow_admin_discovery_approve: false,
  allow_reviewer_discovery_approve: false,
  require_valid_geometry_for_publish: true,
  campus_default_view: {
    center: [77.4083382, 23.2142858],
    zoom: 15.3,
  },
};

function normalizeVerification(v: string | null | undefined): AdminVerificationStatus {
  const up = (v ?? "UNVERIFIED").toUpperCase();
  if (
    up === "VERIFIED" ||
    up === "PARTIALLY_VERIFIED" ||
    up === "UNVERIFIED" ||
    up === "NOT_FOUND" ||
    up === "CONFLICTING"
  ) {
    return up;
  }
  return "UNVERIFIED";
}

/**
 * Seed an in-memory CampusStateSnapshot from the real processed MANIT datasets.
 * Used by acceptance tests and read-only fallback projections (never masks missing Supabase persistence in admin UI).
 */
export function buildStateFromProcessedDataset(
  dataset: CampusDataset,
  osmFeatures?: Array<{
    properties: {
      osm_id: string;
      osm_type: string;
      name?: string | null;
      primary_building_id?: string | null;
      primary_building_name?: string | null;
      primary_category?: string | null;
      inside_campus?: boolean;
      tags?: Record<string, string>;
    };
    geometry: GeoJsonGeometry;
  }>
): CampusStateSnapshot {
  const buildings: ManagedBuilding[] = dataset.buildings.map((b) => ({
    building_id: b.building_id,
    campus_id: "MANIT-001",
    name: b.name,
    common_name: b.alternate_names,
    aliases: b.alternate_names
      ? b.alternate_names
          .split(";")
          .map((s) => s.trim())
          .filter(Boolean)
      : [],
    category: b.category,
    description: b.description,
    floors_declared: b.floors_declared,
    floors_status: b.floors_status,
    verification_status: normalizeVerification(b.verification_status),
    osm_source_id: b.osm_ids[0] ?? null,
    osm_match_status: b.osm_match_status,
    osm_match_reason: b.osm_match_reason,
    mapping_note: b.mapping_note,
    source_ids: b.source_ids,
    notes: b.notes,
    is_provisional: b.is_provisional,
    publish_status: "PUBLISHED",
    version_num: 1,
    archived_at: null,
  }));

  const departments: ManagedDepartment[] = dataset.departments.map((d) => ({
    department_id: d.department_id,
    name: d.name,
    dept_type: d.type,
    building_id: d.building_id,
    floor_label: d.floor,
    hod_office_room: d.hod_office_room,
    dept_office_room: d.dept_office_room,
    official_url: d.official_url,
    verification_status: normalizeVerification(d.verification_status),
    source_ids: d.source_ids,
    notes: d.notes,
    publish_status: "PUBLISHED",
    version_num: 1,
    archived_at: null,
  }));

  const hostels: ManagedHostel[] = dataset.hostels.map((h) => ({
    hostel_id: h.hostel_id,
    hostel_number: h.hostel_number ?? h.hostel_id,
    official_name: h.official_name,
    gender: h.gender ?? "Unknown",
    building_id: h.building_id,
    room_data_status: h.room_data_status,
    allocation_historical: h.allocation_historical,
    verification_status: normalizeVerification(h.verification_status),
    source_ids: h.source_ids,
    notes: h.notes,
    publish_status: "PUBLISHED",
    version_num: 1,
    archived_at: null,
  }));

  const floors: ManagedFloor[] = dataset.floors.map((f, idx) => ({
    floor_id: f.floor_id,
    building_id: f.building_id,
    floor_name: f.floor_name ?? f.floor_id,
    floor_number: f.floor_number ? Number(f.floor_number) || null : null,
    floor_order: idx,
    local_width: 1000,
    local_height: 700,
    floor_plan_path: null,
    floor_plan_mime: null,
    floor_plan_size_bytes: null,
    verification_status: normalizeVerification(f.verification_status),
    source_ids: f.source_ids,
    notes: f.notes,
    publish_status: "PUBLISHED",
    version_num: 1,
    archived_at: null,
  }));

  const rooms: ManagedRoom[] = dataset.rooms
    .filter((r) => Boolean(r.building_id))
    .map((r) => ({
      room_id: r.room_id,
      building_id: r.building_id!,
      floor_id: null,
      department_id: null,
      room_number: r.room_number ?? r.room_id,
      room_name: r.room_name,
      room_type: r.room_type ?? "Room",
      capacity: null,
      person_name: r.person,
      evidence: r.evidence,
      verification_status: normalizeVerification(r.verification_status),
      source_ids: r.source_ids,
      notes: r.notes,
      publish_status: "PUBLISHED",
      version_num: 1,
      archived_at: null,
    }));

  const facilities: ManagedFacility[] = dataset.facilities.map((fac) => ({
    poi_id: fac.poi_id,
    name: fac.name,
    facility_type: fac.type ?? "Facility",
    building_id: fac.building_id,
    entrance_id: null,
    coordinates: null,
    opening_hours: null,
    verification_status: "PARTIALLY_VERIFIED",
    source_ids: fac.source_ids,
    notes: fac.note,
    publish_status: "PUBLISHED",
    version_num: 1,
    archived_at: null,
  }));

  const outdoorGeometries: OutdoorGeometryRecord[] = (osmFeatures ?? [])
    .filter((f) => f.properties.inside_campus)
    .map((f, idx) => ({
      geometry_id: `osm-seed-${idx + 1}`,
      entity_type: "building",
      entity_id: f.properties.primary_building_id ?? null,
      origin_kind: "osm_original",
      osm_id: f.properties.osm_id,
      osm_type: f.properties.osm_type,
      osm_tags: f.properties.tags ?? {},
      label: f.properties.primary_building_name ?? f.properties.name ?? null,
      category: f.properties.primary_category ?? null,
      is_inside_campus: true,
      source_geometry_id: null,
      geometry: f.geometry,
      publish_status: "PUBLISHED",
      archived_at: null,
    }));

  return {
    buildings,
    departments,
    hostels,
    floors,
    rooms,
    facilities,
    entrances: [],
    outdoorGeometries,
    indoorGeometries: [],
    mapLabels: [],
    changes: [],
    versions: [],
    auditLogs: [],
    settings: { ...DEFAULT_SYSTEM_SETTINGS },
    adminProfiles: [],
  };
}

/**
 * Core Admin Domain Service governing RBAC, validation, publishing workflow,
 * dependency checks, version snapshots, audit logging, and OSM source protection.
 */
export class AdminCampusService {
  constructor(private readonly state: CampusStateSnapshot) {}

  getSnapshot(): CampusStateSnapshot {
    return this.state;
  }

  private recordAudit(params: {
    actor: AdminProfile;
    entityType: AuditLogRecord["entity_type"];
    entityId: string;
    action: AuditLogRecord["action"];
    previousValues: Record<string, unknown> | null;
    newValues: Record<string, unknown> | null;
    reviewStatus?: string | null;
    publishStatus?: PublishStatus | null;
    notes?: string | null;
  }) {
    this.state.auditLogs.unshift({
      log_id: `log-${crypto.randomUUID()}`,
      actor_id: params.actor.user_id,
      actor_email: params.actor.email,
      actor_role: params.actor.role,
      entity_type: params.entityType,
      entity_id: params.entityId,
      action: params.action,
      previous_values: params.previousValues,
      new_values: params.newValues,
      review_status: params.reviewStatus ?? null,
      publish_status: params.publishStatus ?? null,
      notes: params.notes ?? null,
      created_at: new Date().toISOString(),
    });
  }

  private recordVersion(params: {
    entityType: RecordVersionRecord["entity_type"];
    entityId: string;
    versionNumber: number;
    snapshot: Record<string, unknown>;
    geometrySnapshot?: GeoJsonGeometry | null;
    changeId?: string | null;
    actor: AdminProfile;
  }) {
    this.state.versions.unshift({
      version_id: `ver-${crypto.randomUUID()}`,
      entity_type: params.entityType,
      entity_id: params.entityId,
      version_number: params.versionNumber,
      snapshot: structuredClone(params.snapshot),
      geometry_snapshot: params.geometrySnapshot
        ? structuredClone(params.geometrySnapshot)
        : null,
      change_id: params.changeId ?? null,
      published_by: params.actor.user_id,
      published_by_email: params.actor.email,
      created_at: new Date().toISOString(),
    });
  }

  getDashboardMetrics(): DashboardMetrics {
    const activeBuildings = this.state.buildings.filter((b) => !b.archived_at);
    const activeDepts = this.state.departments.filter((d) => !d.archived_at);
    const activeHostels = this.state.hostels.filter((h) => !h.archived_at);
    const activeFloors = this.state.floors.filter((f) => !f.archived_at);
    const activeRooms = this.state.rooms.filter((r) => !r.archived_at);
    const activeFacilities = this.state.facilities.filter((f) => !f.archived_at);

    const allRecords = [
      ...activeBuildings,
      ...activeDepts,
      ...activeHostels,
      ...activeFloors,
      ...activeRooms,
      ...activeFacilities,
    ];

    const verifiedRecords = allRecords.filter(
      (r) => r.verification_status === "VERIFIED"
    ).length;
    const partiallyVerifiedRecords = allRecords.filter(
      (r) => r.verification_status === "PARTIALLY_VERIFIED"
    ).length;
    const unverifiedRecords = allRecords.filter(
      (r) => r.verification_status === "UNVERIFIED" || r.verification_status === "NOT_FOUND"
    ).length;

    const withOsm = activeBuildings.filter((b) => Boolean(b.osm_source_id)).length;
    const deptsLinked = activeDepts.filter((d) => Boolean(d.building_id)).length;
    const bldIdsWithFloors = new Set(activeFloors.map((f) => f.building_id));
    const roomsWithFloor = activeRooms.filter((r) => Boolean(r.floor_id)).length;

    const pct = (num: number, den: number) =>
      den === 0 ? 0 : Math.round((num / den) * 100);

    return {
      totalBuildings: activeBuildings.length,
      totalDepartments: activeDepts.length,
      totalHostels: activeHostels.length,
      totalMappedFloors: activeFloors.length,
      totalMappedRooms: activeRooms.length,
      totalFacilities: activeFacilities.length,
      verifiedRecords,
      partiallyVerifiedRecords,
      unverifiedRecords,
      pendingChanges: this.state.changes.filter((c) => c.status === "PENDING_REVIEW").length,
      draftChanges: this.state.changes.filter((c) => c.status === "DRAFT").length,
      completeness: {
        buildingsWithOsmFootprintPct: pct(withOsm, activeBuildings.length),
        departmentsWithBuildingPct: pct(deptsLinked, activeDepts.length),
        buildingsWithFloorsPct: pct(bldIdsWithFloors.size, activeBuildings.length),
        roomsWithFloorPct: pct(roomsWithFloor, activeRooms.length),
      },
      recentActivity: this.state.auditLogs.slice(0, 15),
    };
  }

  /**
   * Public projection: strictly returns PUBLISHED & non-archived records only.
   */
  getPublicProjection() {
    return {
      buildings: this.state.buildings.filter(
        (b) => b.publish_status === "PUBLISHED" && !b.archived_at
      ),
      departments: this.state.departments.filter(
        (d) => d.publish_status === "PUBLISHED" && !d.archived_at
      ),
      hostels: this.state.hostels.filter(
        (h) => h.publish_status === "PUBLISHED" && !h.archived_at
      ),
      floors: this.state.floors.filter(
        (f) => f.publish_status === "PUBLISHED" && !f.archived_at
      ),
      rooms: this.state.rooms.filter(
        (r) => r.publish_status === "PUBLISHED" && !r.archived_at
      ),
      facilities: this.state.facilities.filter(
        (f) => f.publish_status === "PUBLISHED" && !f.archived_at
      ),
      entrances: this.state.entrances.filter(
        (e) => e.publish_status === "PUBLISHED" && !e.archived_at
      ),
      outdoorGeometries: this.state.outdoorGeometries.filter(
        (g) => g.publish_status === "PUBLISHED" && !g.archived_at
      ),
      indoorGeometries: this.state.indoorGeometries.filter(
        (g) => g.publish_status === "PUBLISHED" && !g.archived_at
      ),
      mapLabels: (this.state.mapLabels ?? []).filter(
        (l) => l.publish_status === "PUBLISHED" && !l.archived_at
      ),
    };
  }

  // ---- BUILDING CRUD ----

  saveBuilding(
    actor: AdminProfile,
    rawInput: unknown,
    mode: "DRAFT" | "SUBMIT_REVIEW" | "PUBLISH" = "DRAFT"
  ): { building: ManagedBuilding; change: DataChangeRecord } {
    assertPermission(actor, "edit_draft", this.state.settings);
    if (mode === "PUBLISH") {
      assertPermission(actor, "publish_direct", this.state.settings);
    }

    const parsed = BuildingInputSchema.parse(rawInput);
    const existing = this.state.buildings.find((b) => b.building_id === parsed.building_id);
    const targetStatus: PublishStatus =
      mode === "PUBLISH"
        ? "PUBLISHED"
        : mode === "SUBMIT_REVIEW"
          ? "PENDING_REVIEW"
          : "DRAFT";

    const candidate: ManagedBuilding = {
      building_id: parsed.building_id,
      campus_id: "MANIT-001",
      name: parsed.name,
      common_name: parsed.common_name ?? null,
      aliases: parsed.aliases,
      category: parsed.category,
      description: parsed.description ?? null,
      floors_declared: parsed.floors_declared ?? null,
      floors_status: parsed.floors_status,
      verification_status: parsed.verification_status,
      osm_source_id: parsed.osm_source_id ?? null,
      osm_match_status: parsed.osm_match_status,
      osm_match_reason: parsed.osm_match_reason ?? null,
      mapping_note: parsed.mapping_note ?? null,
      source_ids: parsed.source_ids,
      notes: parsed.notes ?? null,
      is_provisional: parsed.is_provisional,
      publish_status: targetStatus,
      version_num: existing ? existing.version_num + (mode === "PUBLISH" ? 1 : 0) : 1,
      archived_at: existing?.archived_at ?? null,
      updated_at: new Date().toISOString(),
    };

    const now = new Date().toISOString();
    const change: DataChangeRecord = {
      change_id: `chg-${crypto.randomUUID()}`,
      entity_type: "building",
      entity_id: candidate.building_id,
      operation: existing ? "UPDATE" : "CREATE",
      status: targetStatus,
      summary: `${existing ? "Update" : "Create"} building ${candidate.building_id} (${candidate.name})`,
      previous_data: existing ? { ...existing } : null,
      proposed_data: { ...candidate },
      geometry_geojson: null,
      review_comment: null,
      submitted_by: actor.user_id,
      submitted_by_email: actor.email,
      reviewed_by: mode === "PUBLISH" ? actor.user_id : null,
      reviewed_by_email: mode === "PUBLISH" ? actor.email : null,
      reviewed_at: mode === "PUBLISH" ? now : null,
      published_by: mode === "PUBLISH" ? actor.user_id : null,
      published_at: mode === "PUBLISH" ? now : null,
      created_at: now,
      updated_at: now,
    };

    this.state.changes.unshift(change);

    if (!existing) {
      // New record stored with its workflow status (DRAFT/PENDING_REVIEW stays hidden from public until PUBLISHED)
      this.state.buildings.push(candidate);
    } else if (existing.publish_status !== "PUBLISHED" || mode === "PUBLISH") {
      // Update record directly when still unpublished OR when explicitly publishing;
      // If editing an already PUBLISHED record as DRAFT/PENDING_REVIEW, preserve the live published record intact!
      const idx = this.state.buildings.findIndex((b) => b.building_id === candidate.building_id);
      this.state.buildings[idx] = candidate;
    }

    if (mode === "PUBLISH") {
      this.recordVersion({
        entityType: "building",
        entityId: candidate.building_id,
        versionNumber: candidate.version_num,
        snapshot: { ...candidate },
        changeId: change.change_id,
        actor,
      });
    }

    this.recordAudit({
      actor,
      entityType: "building",
      entityId: candidate.building_id,
      action: mode === "PUBLISH" ? "PUBLISH" : existing ? "UPDATE" : "CREATE",
      previousValues: existing ? { ...existing } : null,
      newValues: { ...candidate },
      publishStatus: targetStatus,
    });

    return { building: candidate, change };
  }

  archiveBuilding(actor: AdminProfile, buildingId: string): ManagedBuilding {
    assertPermission(actor, "archive_restore", this.state.settings);
    const idx = this.state.buildings.findIndex((b) => b.building_id === buildingId);
    if (idx === -1) throw new Error(`Building '${buildingId}' not found.`);

    const deps = checkBuildingDependencies(buildingId, this.state);
    if (deps.hasDependencies) {
      throw new Error(
        `Cannot archive building '${buildingId}': dependent active records exist (${deps.summary.join(", ")}). Archive or reassign dependencies first.`
      );
    }

    const prev = { ...this.state.buildings[idx] };
    const updated: ManagedBuilding = {
      ...prev,
      publish_status: "ARCHIVED",
      archived_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    this.state.buildings[idx] = updated;

    this.recordAudit({
      actor,
      entityType: "building",
      entityId: buildingId,
      action: "ARCHIVE",
      previousValues: prev,
      newValues: { ...updated },
      publishStatus: "ARCHIVED",
    });

    return updated;
  }

  restoreBuilding(actor: AdminProfile, buildingId: string, publishNow = false): ManagedBuilding {
    assertPermission(actor, "archive_restore", this.state.settings);
    if (publishNow) assertPermission(actor, "publish_direct", this.state.settings);
    const idx = this.state.buildings.findIndex((b) => b.building_id === buildingId);
    if (idx === -1) throw new Error(`Building '${buildingId}' not found.`);

    const prev = { ...this.state.buildings[idx] };
    const nextStatus = resolveNextPublishStatus(
      prev.publish_status,
      "RESTORE",
      actor,
      this.state.settings
    );
    const finalStatus: PublishStatus = publishNow ? "PUBLISHED" : nextStatus;

    const updated: ManagedBuilding = {
      ...prev,
      archived_at: null,
      publish_status: finalStatus,
      updated_at: new Date().toISOString(),
    };
    this.state.buildings[idx] = updated;

    this.recordAudit({
      actor,
      entityType: "building",
      entityId: buildingId,
      action: "RESTORE",
      previousValues: prev,
      newValues: { ...updated },
      publishStatus: finalStatus,
    });

    return updated;
  }

  // ---- DEPARTMENT / HOSTEL / FACILITY CRUD ----

  saveDepartment(
    actor: AdminProfile,
    rawInput: unknown,
    mode: "DRAFT" | "SUBMIT_REVIEW" | "PUBLISH" = "DRAFT"
  ): ManagedDepartment {
    assertPermission(actor, "edit_draft", this.state.settings);
    if (mode === "PUBLISH") assertPermission(actor, "publish_direct", this.state.settings);

    const parsed = DepartmentInputSchema.parse(rawInput);
    if (parsed.building_id) {
      const bld = this.state.buildings.find(
        (b) => b.building_id === parsed.building_id && !b.archived_at
      );
      if (!bld) {
        throw new Error(`Foreign key error: building '${parsed.building_id}' does not exist.`);
      }
    }

    const idx = this.state.departments.findIndex((d) => d.department_id === parsed.department_id);
    const prev = idx >= 0 ? { ...this.state.departments[idx] } : null;
    const status: PublishStatus =
      mode === "PUBLISH" ? "PUBLISHED" : mode === "SUBMIT_REVIEW" ? "PENDING_REVIEW" : "DRAFT";

    const record: ManagedDepartment = {
      department_id: parsed.department_id,
      name: parsed.name,
      dept_type: parsed.dept_type,
      building_id: parsed.building_id ?? null,
      floor_label: parsed.floor_label ?? null,
      hod_office_room: parsed.hod_office_room ?? null,
      dept_office_room: parsed.dept_office_room ?? null,
      official_url: parsed.official_url || null,
      verification_status: parsed.verification_status,
      source_ids: parsed.source_ids,
      notes: parsed.notes ?? null,
      publish_status: status,
      version_num: prev ? prev.version_num + (mode === "PUBLISH" ? 1 : 0) : 1,
      archived_at: prev?.archived_at ?? null,
      updated_at: new Date().toISOString(),
    };

    if (idx === -1) this.state.departments.push(record);
    else if (prev?.publish_status !== "PUBLISHED" || mode === "PUBLISH") this.state.departments[idx] = record;

    this.state.changes.unshift({
      change_id: `chg-${crypto.randomUUID()}`,
      entity_type: "department",
      entity_id: record.department_id,
      operation: prev ? "UPDATE" : "CREATE",
      status,
      summary: `${prev ? "Update" : "Create"} department ${record.department_id}`,
      previous_data: prev,
      proposed_data: { ...record },
      geometry_geojson: null,
      review_comment: null,
      submitted_by: actor.user_id,
      submitted_by_email: actor.email,
      reviewed_by: null,
      reviewed_by_email: null,
      reviewed_at: null,
      published_by: mode === "PUBLISH" ? actor.user_id : null,
      published_at: mode === "PUBLISH" ? new Date().toISOString() : null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });

    this.recordAudit({
      actor,
      entityType: "department",
      entityId: record.department_id,
      action: mode === "PUBLISH" ? "PUBLISH" : prev ? "UPDATE" : "CREATE",
      previousValues: prev,
      newValues: { ...record },
      publishStatus: status,
    });

    return record;
  }

  saveHostel(
    actor: AdminProfile,
    rawInput: unknown,
    mode: "DRAFT" | "SUBMIT_REVIEW" | "PUBLISH" = "DRAFT"
  ): ManagedHostel {
    assertPermission(actor, "edit_draft", this.state.settings);
    if (mode === "PUBLISH") assertPermission(actor, "publish_direct", this.state.settings);
    const parsed = HostelInputSchema.parse(rawInput);
    const idx = this.state.hostels.findIndex((h) => h.hostel_id === parsed.hostel_id);
    const prev = idx >= 0 ? { ...this.state.hostels[idx] } : null;
    const status: PublishStatus =
      mode === "PUBLISH" ? "PUBLISHED" : mode === "SUBMIT_REVIEW" ? "PENDING_REVIEW" : "DRAFT";

    const record: ManagedHostel = {
      hostel_id: parsed.hostel_id,
      hostel_number: parsed.hostel_number,
      official_name: parsed.official_name ?? null,
      gender: parsed.gender,
      building_id: parsed.building_id ?? null,
      room_data_status: parsed.room_data_status ?? null,
      allocation_historical: parsed.allocation_historical ?? null,
      verification_status: parsed.verification_status,
      source_ids: parsed.source_ids,
      notes: parsed.notes ?? null,
      publish_status: status,
      version_num: prev ? prev.version_num + (mode === "PUBLISH" ? 1 : 0) : 1,
      archived_at: prev?.archived_at ?? null,
      updated_at: new Date().toISOString(),
    };

    if (idx === -1) this.state.hostels.push(record);
    else if (prev?.publish_status !== "PUBLISHED" || mode === "PUBLISH") this.state.hostels[idx] = record;

    this.recordAudit({
      actor,
      entityType: "hostel",
      entityId: record.hostel_id,
      action: mode === "PUBLISH" ? "PUBLISH" : prev ? "UPDATE" : "CREATE",
      previousValues: prev,
      newValues: { ...record },
      publishStatus: status,
    });
    return record;
  }

  saveFacility(
    actor: AdminProfile,
    rawInput: unknown,
    mode: "DRAFT" | "SUBMIT_REVIEW" | "PUBLISH" = "DRAFT"
  ): ManagedFacility {
    assertPermission(actor, "edit_draft", this.state.settings);
    if (mode === "PUBLISH") assertPermission(actor, "publish_direct", this.state.settings);
    const parsed = FacilityInputSchema.parse(rawInput);

    if (parsed.building_id) {
      const bld = this.state.buildings.find(
        (b) => b.building_id === parsed.building_id && !b.archived_at
      );
      if (!bld) throw new Error(`Foreign key error: building '${parsed.building_id}' does not exist.`);
    }

    const idx = this.state.facilities.findIndex((f) => f.poi_id === parsed.poi_id);
    const prev = idx >= 0 ? { ...this.state.facilities[idx] } : null;
    const status: PublishStatus =
      mode === "PUBLISH" ? "PUBLISHED" : mode === "SUBMIT_REVIEW" ? "PENDING_REVIEW" : "DRAFT";

    const record: ManagedFacility = {
      poi_id: parsed.poi_id,
      name: parsed.name,
      facility_type: parsed.facility_type,
      building_id: parsed.building_id ?? null,
      entrance_id: parsed.entrance_id ?? null,
      coordinates: parsed.coordinates ?? null,
      opening_hours: parsed.opening_hours ?? null,
      verification_status: parsed.verification_status,
      source_ids: parsed.source_ids,
      notes: parsed.notes ?? null,
      publish_status: status,
      version_num: prev ? prev.version_num + (mode === "PUBLISH" ? 1 : 0) : 1,
      archived_at: prev?.archived_at ?? null,
      updated_at: new Date().toISOString(),
    };

    if (idx === -1) this.state.facilities.push(record);
    else if (prev?.publish_status !== "PUBLISHED" || mode === "PUBLISH") this.state.facilities[idx] = record;

    this.recordAudit({
      actor,
      entityType: "facility",
      entityId: record.poi_id,
      action: mode === "PUBLISH" ? "PUBLISH" : prev ? "UPDATE" : "CREATE",
      previousValues: prev,
      newValues: { ...record },
      publishStatus: status,
    });
    return record;
  }

  saveEntrance(
    actor: AdminProfile,
    rawInput: unknown,
    mode: "DRAFT" | "SUBMIT_REVIEW" | "PUBLISH" = "DRAFT"
  ): ManagedEntrance {
    assertPermission(actor, "edit_draft", this.state.settings);
    if (mode === "PUBLISH") assertPermission(actor, "publish_direct", this.state.settings);
    const parsed = EntranceInputSchema.parse(rawInput);

    if (parsed.building_id) {
      const bld = this.state.buildings.find(
        (b) => b.building_id === parsed.building_id && !b.archived_at
      );
      if (!bld) {
        throw new Error(`Foreign key error: building '${parsed.building_id}' does not exist.`);
      }
    }

    if (parsed.floor_id) {
      const flr = this.state.floors.find(
        (f) => f.floor_id === parsed.floor_id && !f.archived_at
      );
      if (!flr) {
        throw new Error(`Foreign key error: floor '${parsed.floor_id}' does not exist.`);
      }
    }

    const idx = this.state.entrances.findIndex((e) => e.entrance_id === parsed.entrance_id);
    const prev = idx >= 0 ? { ...this.state.entrances[idx] } : null;
    const status: PublishStatus =
      mode === "PUBLISH" ? "PUBLISHED" : mode === "SUBMIT_REVIEW" ? "PENDING_REVIEW" : "DRAFT";

    const record: ManagedEntrance = {
      entrance_id: parsed.entrance_id,
      building_id: parsed.building_id ?? null,
      floor_id: parsed.floor_id ?? null,
      name: parsed.name,
      entrance_type: parsed.entrance_type,
      is_accessible: parsed.is_accessible,
      coordinates: parsed.coordinates,
      osm_source_id: parsed.osm_source_id ?? null,
      verification_status: parsed.verification_status,
      source_ids: parsed.source_ids,
      publish_status: status,
      archived_at: prev?.archived_at ?? null,
    };

    const now = new Date().toISOString();
    const changeId = `chg-${crypto.randomUUID()}`;
    this.state.changes.unshift({
      change_id: changeId,
      entity_type: "entrance",
      entity_id: record.entrance_id,
      operation: prev ? "UPDATE" : "CREATE",
      status,
      summary: `${prev ? "Update" : "Create"} entrance ${record.entrance_id} (${record.name})`,
      previous_data: prev,
      proposed_data: { ...record },
      geometry_geojson: { type: "Point", coordinates: record.coordinates },
      review_comment: null,
      submitted_by: actor.user_id,
      submitted_by_email: actor.email,
      reviewed_by: mode === "PUBLISH" ? actor.user_id : null,
      reviewed_by_email: mode === "PUBLISH" ? actor.email : null,
      reviewed_at: mode === "PUBLISH" ? now : null,
      published_by: mode === "PUBLISH" ? actor.user_id : null,
      published_at: mode === "PUBLISH" ? now : null,
      created_at: now,
      updated_at: now,
    });

    if (idx === -1) this.state.entrances.push(record);
    else if (prev?.publish_status !== "PUBLISHED" || mode === "PUBLISH") this.state.entrances[idx] = record;

    if (mode === "PUBLISH") {
      const nextVersion =
        Math.max(
          0,
          ...this.state.versions
            .filter((v) => v.entity_type === "entrance" && v.entity_id === record.entrance_id)
            .map((v) => v.version_number)
        ) + 1;
      this.recordVersion({
        entityType: "entrance",
        entityId: record.entrance_id,
        versionNumber: nextVersion,
        snapshot: { ...record },
        geometrySnapshot: { type: "Point", coordinates: record.coordinates },
        changeId,
        actor,
      });
    }

    this.recordAudit({
      actor,
      entityType: "entrance",
      entityId: record.entrance_id,
      action: mode === "PUBLISH" ? "PUBLISH" : prev ? "UPDATE" : "CREATE",
      previousValues: prev,
      newValues: { ...record },
      publishStatus: status,
    });
    return record;
  }

  archiveEntrance(actor: AdminProfile, entranceId: string): ManagedEntrance {
    assertPermission(actor, "archive_restore", this.state.settings);
    const idx = this.state.entrances.findIndex((e) => e.entrance_id === entranceId);
    if (idx === -1) throw new Error(`Entrance '${entranceId}' not found.`);

    const prev = { ...this.state.entrances[idx] };
    const archived: ManagedEntrance = {
      ...prev,
      publish_status: "ARCHIVED",
      archived_at: new Date().toISOString(),
    };
    this.state.entrances[idx] = archived;

    this.recordAudit({
      actor,
      entityType: "entrance",
      entityId: entranceId,
      action: "ARCHIVE",
      previousValues: prev,
      newValues: { ...archived },
      publishStatus: "ARCHIVED",
    });
    return archived;
  }

  restoreEntrance(actor: AdminProfile, entranceId: string): ManagedEntrance {
    assertPermission(actor, "archive_restore", this.state.settings);
    const idx = this.state.entrances.findIndex((e) => e.entrance_id === entranceId);
    if (idx === -1) throw new Error(`Entrance '${entranceId}' not found.`);

    const prev = { ...this.state.entrances[idx] };
    const restored: ManagedEntrance = {
      ...prev,
      publish_status: "DRAFT",
      archived_at: null,
    };
    this.state.entrances[idx] = restored;

    this.recordAudit({
      actor,
      entityType: "entrance",
      entityId: entranceId,
      action: "RESTORE",
      previousValues: prev,
      newValues: { ...restored },
      publishStatus: "DRAFT",
    });
    return restored;
  }

  // ---- FLOOR & ROOM CRUD ----

  saveFloor(
    actor: AdminProfile,
    rawInput: unknown,
    mode: "DRAFT" | "SUBMIT_REVIEW" | "PUBLISH" = "DRAFT"
  ): ManagedFloor {
    assertPermission(actor, "edit_draft", this.state.settings);
    if (mode === "PUBLISH") assertPermission(actor, "publish_direct", this.state.settings);
    const parsed = FloorInputSchema.parse(rawInput);

    const bld = this.state.buildings.find(
      (b) => b.building_id === parsed.building_id && !b.archived_at
    );
    if (!bld) {
      throw new Error(`Floor creation failed: building '${parsed.building_id}' does not exist.`);
    }

    const idx = this.state.floors.findIndex((f) => f.floor_id === parsed.floor_id);
    const prev = idx >= 0 ? { ...this.state.floors[idx] } : null;
    const status: PublishStatus =
      mode === "PUBLISH" ? "PUBLISHED" : mode === "SUBMIT_REVIEW" ? "PENDING_REVIEW" : "DRAFT";

    const record: ManagedFloor = {
      floor_id: parsed.floor_id,
      building_id: parsed.building_id,
      floor_name: parsed.floor_name,
      floor_number: parsed.floor_number ?? null,
      floor_order: parsed.floor_order,
      local_width: parsed.local_width,
      local_height: parsed.local_height,
      floor_plan_path: parsed.floor_plan_path ?? prev?.floor_plan_path ?? null,
      floor_plan_mime: parsed.floor_plan_mime ?? prev?.floor_plan_mime ?? null,
      floor_plan_size_bytes: parsed.floor_plan_size_bytes ?? prev?.floor_plan_size_bytes ?? null,
      verification_status: parsed.verification_status,
      source_ids: parsed.source_ids,
      notes: parsed.notes ?? null,
      publish_status: status,
      version_num: prev ? prev.version_num + (mode === "PUBLISH" ? 1 : 0) : 1,
      archived_at: prev?.archived_at ?? null,
      updated_at: new Date().toISOString(),
    };

    if (idx === -1) this.state.floors.push(record);
    else if (prev?.publish_status !== "PUBLISHED" || mode === "PUBLISH") this.state.floors[idx] = record;

    this.recordAudit({
      actor,
      entityType: "floor",
      entityId: record.floor_id,
      action: mode === "PUBLISH" ? "PUBLISH" : prev ? "UPDATE" : "CREATE",
      previousValues: prev,
      newValues: { ...record },
      publishStatus: status,
    });
    return record;
  }

  saveRoom(
    actor: AdminProfile,
    rawInput: unknown,
    mode: "DRAFT" | "SUBMIT_REVIEW" | "PUBLISH" = "DRAFT"
  ): ManagedRoom {
    assertPermission(actor, "edit_draft", this.state.settings);
    if (mode === "PUBLISH") assertPermission(actor, "publish_direct", this.state.settings);
    const parsed = RoomInputSchema.parse(rawInput);

    const relErrors = validateRoomRelationships(
      {
        building_id: parsed.building_id,
        floor_id: parsed.floor_id ?? null,
        department_id: parsed.department_id ?? null,
      },
      this.state
    );
    if (relErrors.length > 0) {
      throw new Error(relErrors.join(" "));
    }

    const idx = this.state.rooms.findIndex((r) => r.room_id === parsed.room_id);
    const prev = idx >= 0 ? { ...this.state.rooms[idx] } : null;
    const status: PublishStatus =
      mode === "PUBLISH" ? "PUBLISHED" : mode === "SUBMIT_REVIEW" ? "PENDING_REVIEW" : "DRAFT";

    const record: ManagedRoom = {
      room_id: parsed.room_id,
      building_id: parsed.building_id,
      floor_id: parsed.floor_id ?? null,
      department_id: parsed.department_id ?? null,
      room_number: parsed.room_number,
      room_name: parsed.room_name ?? null,
      room_type: parsed.room_type,
      capacity: parsed.capacity ?? null,
      person_name: parsed.person_name ?? null,
      evidence: parsed.evidence ?? null,
      verification_status: parsed.verification_status,
      source_ids: parsed.source_ids,
      notes: parsed.notes ?? null,
      publish_status: status,
      version_num: prev ? prev.version_num + (mode === "PUBLISH" ? 1 : 0) : 1,
      archived_at: prev?.archived_at ?? null,
      updated_at: new Date().toISOString(),
    };

    if (idx === -1) this.state.rooms.push(record);
    else if (prev?.publish_status !== "PUBLISHED" || mode === "PUBLISH") this.state.rooms[idx] = record;

    this.recordAudit({
      actor,
      entityType: "room",
      entityId: record.room_id,
      action: mode === "PUBLISH" ? "PUBLISH" : prev ? "UPDATE" : "CREATE",
      previousValues: prev,
      newValues: { ...record },
      publishStatus: status,
    });
    return record;
  }

  // ---- MAP LABELS & ANNOTATIONS (PHASE C) ----

  saveMapLabel(
    actor: AdminProfile,
    rawInput: unknown,
    mode: "DRAFT" | "SUBMIT_REVIEW" | "PUBLISH" = "DRAFT"
  ): ManagedMapLabel {
    assertPermission(actor, "edit_draft", this.state.settings);
    if (mode === "PUBLISH") assertPermission(actor, "publish_direct", this.state.settings);
    const parsed = MapLabelInputSchema.parse(rawInput);

    if (parsed.building_id) {
      const bld = this.state.buildings.find(
        (b) => b.building_id === parsed.building_id && !b.archived_at
      );
      if (!bld) {
        throw new Error(`Foreign key error: building '${parsed.building_id}' does not exist.`);
      }
    }
    if (parsed.floor_id) {
      const flr = this.state.floors.find(
        (f) => f.floor_id === parsed.floor_id && !f.archived_at
      );
      if (!flr) {
        throw new Error(`Foreign key error: floor '${parsed.floor_id}' does not exist.`);
      }
    }

    if (!this.state.mapLabels) this.state.mapLabels = [];
    const labelId = parsed.label_id ?? crypto.randomUUID();
    const idx = this.state.mapLabels.findIndex((l) => l.label_id === labelId);
    const prev = idx >= 0 ? { ...this.state.mapLabels[idx] } : null;
    const status: PublishStatus =
      mode === "PUBLISH" ? "PUBLISHED" : mode === "SUBMIT_REVIEW" ? "PENDING_REVIEW" : "DRAFT";

    const now = new Date().toISOString();
    const record: ManagedMapLabel = {
      label_id: labelId,
      entity_type: parsed.entity_type,
      entity_id: parsed.entity_id ?? null,
      building_id: parsed.building_id ?? null,
      floor_id: parsed.floor_id ?? null,
      coordinate_space: parsed.coordinate_space,
      lng: parsed.coordinate_space === "geographic" ? (parsed.lng ?? null) : null,
      lat: parsed.coordinate_space === "geographic" ? (parsed.lat ?? null) : null,
      local_x: parsed.coordinate_space === "floor_local" ? (parsed.local_x ?? null) : null,
      local_y: parsed.coordinate_space === "floor_local" ? (parsed.local_y ?? null) : null,
      label_text: parsed.label_text,
      label_code: parsed.label_code ?? null,
      show_name: parsed.show_name,
      show_code: parsed.show_code,
      font_size: parsed.font_size,
      text_color: parsed.text_color,
      bg_color: parsed.bg_color,
      outline_color: parsed.outline_color,
      priority: parsed.priority,
      min_zoom: parsed.min_zoom,
      max_zoom: parsed.max_zoom,
      is_visible: parsed.is_visible,
      verification_status: parsed.verification_status,
      publish_status: status,
      archived_at: null,
      updated_at: now,
    };

    const changeId = `chg-${crypto.randomUUID()}`;
    this.state.changes.unshift({
      change_id: changeId,
      entity_type: "map_label",
      entity_id: record.label_id,
      operation: prev ? "UPDATE" : "CREATE",
      status,
      summary: `${prev ? "Update" : "Create"} label "${record.label_text}" (${record.entity_type})`,
      previous_data: prev,
      proposed_data: { ...record },
      geometry_geojson:
        record.coordinate_space === "geographic" &&
        typeof record.lng === "number" &&
        typeof record.lat === "number"
          ? { type: "Point", coordinates: [record.lng, record.lat] }
          : null,
      review_comment: null,
      submitted_by: actor.user_id,
      submitted_by_email: actor.email,
      reviewed_by: mode === "PUBLISH" ? actor.user_id : null,
      reviewed_by_email: mode === "PUBLISH" ? actor.email : null,
      reviewed_at: mode === "PUBLISH" ? now : null,
      published_by: mode === "PUBLISH" ? actor.user_id : null,
      published_at: mode === "PUBLISH" ? now : null,
      created_at: now,
      updated_at: now,
    });

    if (idx === -1) this.state.mapLabels.push(record);
    else if (prev?.publish_status !== "PUBLISHED" || mode === "PUBLISH") {
      this.state.mapLabels[idx] = record;
    }

    if (mode === "PUBLISH") {
      const nextVersion =
        Math.max(
          0,
          ...this.state.versions
            .filter((v) => v.entity_type === "map_label" && v.entity_id === record.label_id)
            .map((v) => v.version_number)
        ) + 1;
      this.recordVersion({
        entityType: "map_label",
        entityId: record.label_id,
        versionNumber: nextVersion,
        snapshot: { ...record },
        geometrySnapshot:
          record.coordinate_space === "geographic" &&
          typeof record.lng === "number" &&
          typeof record.lat === "number"
            ? { type: "Point", coordinates: [record.lng, record.lat] }
            : null,
        changeId,
        actor,
      });
    }

    this.recordAudit({
      actor,
      entityType: "map_label",
      entityId: record.label_id,
      action: mode === "PUBLISH" ? "PUBLISH" : prev ? "UPDATE" : "CREATE",
      previousValues: prev,
      newValues: { ...record },
      publishStatus: status,
    });
    return record;
  }

  archiveMapLabel(actor: AdminProfile, labelId: string): ManagedMapLabel {
    assertPermission(actor, "archive_restore", this.state.settings);
    const list = this.state.mapLabels ?? [];
    const idx = list.findIndex((l) => l.label_id === labelId);
    if (idx === -1) throw new Error(`Map label '${labelId}' not found.`);

    const prev = { ...list[idx] };
    const archived: ManagedMapLabel = {
      ...prev,
      publish_status: "ARCHIVED",
      archived_at: new Date().toISOString(),
    };
    list[idx] = archived;

    this.recordAudit({
      actor,
      entityType: "map_label",
      entityId: labelId,
      action: "ARCHIVE",
      previousValues: prev,
      newValues: { ...archived },
      publishStatus: "ARCHIVED",
    });
    return archived;
  }

  restoreMapLabel(actor: AdminProfile, labelId: string): ManagedMapLabel {
    assertPermission(actor, "archive_restore", this.state.settings);
    const list = this.state.mapLabels ?? [];
    const idx = list.findIndex((l) => l.label_id === labelId);
    if (idx === -1) throw new Error(`Map label '${labelId}' not found.`);

    const prev = { ...list[idx] };
    const restored: ManagedMapLabel = {
      ...prev,
      publish_status: "DRAFT",
      archived_at: null,
    };
    list[idx] = restored;

    this.recordAudit({
      actor,
      entityType: "map_label",
      entityId: labelId,
      action: "RESTORE",
      previousValues: prev,
      newValues: { ...restored },
      publishStatus: "DRAFT",
    });
    return restored;
  }

  // ---- OUTDOOR & INDOOR GEOMETRY ----

  saveOutdoorGeometry(
    actor: AdminProfile,
    input: {
      geometry_id?: string;
      entity_type: OutdoorGeometryRecord["entity_type"];
      entity_id: string | null;
      origin_kind?: Exclude<GeometryOriginKind, "osm_original">;
      osm_id?: string | null;
      label: string | null;
      category: string | null;
      source_geometry_id?: string | null;
      geometry: GeoJsonGeometry;
      mode?: "DRAFT" | "SUBMIT_REVIEW" | "PUBLISH";
    }
  ): OutdoorGeometryRecord {
    assertPermission(actor, "edit_geometry", this.state.settings);
    const mode = input.mode ?? "DRAFT";
    if (mode === "PUBLISH") {
      assertPermission(actor, "publish_direct", this.state.settings);
    }

    const gCheck = validateOutdoorGeoJson(input.geometry);
    if (!gCheck.valid) {
      throw new Error(`Invalid geometry: ${gCheck.errors.join("; ")}`);
    }

    if (input.geometry_id) {
      const existing = this.state.outdoorGeometries.find(
        (g) => g.geometry_id === input.geometry_id
      );
      if (existing) {
        assertOsmOriginalProtected(existing.origin_kind);
      }
    }

    const status: PublishStatus =
      mode === "PUBLISH" ? "PUBLISHED" : mode === "SUBMIT_REVIEW" ? "PENDING_REVIEW" : "DRAFT";
    const originKind: GeometryOriginKind =
      mode === "PUBLISH"
        ? "published_app"
        : input.origin_kind ?? "proposed_app";

    const record: OutdoorGeometryRecord = {
      geometry_id: input.geometry_id ?? `app-geom-${crypto.randomUUID()}`,
      entity_type: input.entity_type,
      entity_id: input.entity_id,
      origin_kind: originKind,
      osm_id: input.osm_id ?? null,
      osm_type: null,
      osm_tags: {},
      label: input.label,
      category: input.category,
      is_inside_campus: true,
      source_geometry_id: input.source_geometry_id ?? null,
      geometry: input.geometry,
      publish_status: status,
      archived_at: null,
      updated_at: new Date().toISOString(),
    };

    const existingIdx = this.state.outdoorGeometries.findIndex(
      (g) => g.geometry_id === record.geometry_id
    );
    const prev = existingIdx >= 0 ? { ...this.state.outdoorGeometries[existingIdx] } : null;
    if (existingIdx >= 0) this.state.outdoorGeometries[existingIdx] = record;
    else this.state.outdoorGeometries.push(record);

    const now = new Date().toISOString();
    const changeId = `chg-${crypto.randomUUID()}`;
    this.state.changes.unshift({
      change_id: changeId,
      entity_type: "outdoor_geometry",
      entity_id: record.geometry_id,
      operation: "GEOMETRY_EDIT",
      status,
      summary: `Geometry edit (${record.entity_type}${record.label ? `: ${record.label}` : ""})`,
      previous_data: prev,
      proposed_data: { ...record },
      geometry_geojson: record.geometry,
      review_comment: null,
      submitted_by: actor.user_id,
      submitted_by_email: actor.email,
      reviewed_by: mode === "PUBLISH" ? actor.user_id : null,
      reviewed_by_email: mode === "PUBLISH" ? actor.email : null,
      reviewed_at: mode === "PUBLISH" ? now : null,
      published_by: mode === "PUBLISH" ? actor.user_id : null,
      published_at: mode === "PUBLISH" ? now : null,
      created_at: now,
      updated_at: now,
    });

    if (mode === "PUBLISH") {
      const nextVersion =
        Math.max(
          0,
          ...this.state.versions
            .filter(
              (v) => v.entity_type === "outdoor_geometry" && v.entity_id === record.geometry_id
            )
            .map((v) => v.version_number)
        ) + 1;
      this.recordVersion({
        entityType: "outdoor_geometry",
        entityId: record.geometry_id,
        versionNumber: nextVersion,
        snapshot: { ...record },
        geometrySnapshot: record.geometry,
        changeId,
        actor,
      });
    }

    this.recordAudit({
      actor,
      entityType: "outdoor_geometry",
      entityId: record.geometry_id,
      action: mode === "PUBLISH" ? "PUBLISH" : prev ? "UPDATE" : "CREATE",
      previousValues: prev,
      newValues: { ...record },
      publishStatus: status,
    });

    return record;
  }

  archiveOutdoorGeometry(actor: AdminProfile, geometryId: string): OutdoorGeometryRecord {
    assertPermission(actor, "archive_restore", this.state.settings);
    const idx = this.state.outdoorGeometries.findIndex(
      (g) => g.geometry_id === geometryId
    );
    if (idx === -1) throw new Error(`Outdoor geometry '${geometryId}' not found.`);
    const prev = { ...this.state.outdoorGeometries[idx] };
    assertOsmOriginalProtected(prev.origin_kind);

    const updated: OutdoorGeometryRecord = {
      ...prev,
      publish_status: "ARCHIVED",
      archived_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    this.state.outdoorGeometries[idx] = updated;
    this.recordAudit({
      actor,
      entityType: "outdoor_geometry",
      entityId: geometryId,
      action: "ARCHIVE",
      previousValues: { ...prev },
      newValues: { ...updated },
      publishStatus: "ARCHIVED",
      notes: "Soft-archived application-managed geometry sketch.",
    });
    return updated;
  }

  archiveIndoorGeometry(actor: AdminProfile, indoorGeomId: string): IndoorGeometryRecord {
    assertPermission(actor, "archive_restore", this.state.settings);
    const idx = this.state.indoorGeometries.findIndex(
      (g) => g.indoor_geom_id === indoorGeomId
    );
    if (idx === -1) throw new Error(`Indoor geometry '${indoorGeomId}' not found.`);
    const prev = { ...this.state.indoorGeometries[idx] };

    const updated: IndoorGeometryRecord = {
      ...prev,
      publish_status: "ARCHIVED",
      archived_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    this.state.indoorGeometries[idx] = updated;
    this.recordAudit({
      actor,
      entityType: "indoor_geometry",
      entityId: indoorGeomId,
      action: "ARCHIVE",
      previousValues: { ...prev },
      newValues: { ...updated },
      publishStatus: "ARCHIVED",
      notes: "Soft-archived indoor floor feature.",
    });
    return updated;
  }

  saveIndoorGeometry(
    actor: AdminProfile,
    input: {
      indoor_geom_id?: string;
      building_id: string;
      floor_id: string;
      room_id?: string | null;
      feature_kind: IndoorGeometryRecord["feature_kind"];
      local_geom: IndoorGeometryRecord["local_geom"];
      label?: string | null;
      mode?: "DRAFT" | "PUBLISH";
    }
  ): IndoorGeometryRecord {
    assertPermission(actor, "edit_geometry", this.state.settings);
    const mode = input.mode ?? "DRAFT";
    if (mode === "PUBLISH") assertPermission(actor, "publish_direct", this.state.settings);

    const floor = this.state.floors.find(
      (f) => f.floor_id === input.floor_id && !f.archived_at
    );
    if (!floor || floor.building_id !== input.building_id) {
      throw new Error(
        `Indoor geometry failed: floor '${input.floor_id}' does not belong to building '${input.building_id}'.`
      );
    }

    const gCheck = validateFloorLocalGeometry(
      input.local_geom,
      floor.local_width,
      floor.local_height
    );
    if (!gCheck.valid) {
      throw new Error(`Invalid floor-local geometry: ${gCheck.errors.join("; ")}`);
    }

    const status: PublishStatus = mode === "PUBLISH" ? "PUBLISHED" : "DRAFT";
    const record: IndoorGeometryRecord = {
      indoor_geom_id: input.indoor_geom_id ?? `ind-${crypto.randomUUID()}`,
      building_id: input.building_id,
      floor_id: input.floor_id,
      room_id: input.room_id ?? null,
      feature_kind: input.feature_kind,
      local_geom: input.local_geom,
      label: input.label ?? null,
      metadata: {},
      publish_status: status,
      archived_at: null,
      updated_at: new Date().toISOString(),
    };

    const idx = this.state.indoorGeometries.findIndex(
      (g) => g.indoor_geom_id === record.indoor_geom_id
    );
    const prev = idx >= 0 ? { ...this.state.indoorGeometries[idx] } : null;
    if (idx >= 0) this.state.indoorGeometries[idx] = record;
    else this.state.indoorGeometries.push(record);

    this.recordAudit({
      actor,
      entityType: "indoor_geometry",
      entityId: record.indoor_geom_id,
      action: mode === "PUBLISH" ? "PUBLISH" : prev ? "UPDATE" : "CREATE",
      previousValues: prev,
      newValues: { ...record },
      publishStatus: status,
    });
    return record;
  }

  // ---- REVIEW, PUBLISH & VERSION RESTORE ----

  transitionChange(
    actor: AdminProfile,
    changeId: string,
    action: WorkflowAction,
    reviewComment?: string
  ): DataChangeRecord {
    const idx = this.state.changes.findIndex((c) => c.change_id === changeId);
    if (idx === -1) throw new Error(`Change '${changeId}' not found.`);

    const change = this.state.changes[idx];
    const nextStatus = resolveNextPublishStatus(
      change.status,
      action,
      actor,
      this.state.settings
    );

    if (nextStatus === "PUBLISHED" && change.geometry_geojson && this.state.settings.require_valid_geometry_for_publish) {
      const gCheck = validateOutdoorGeoJson(change.geometry_geojson);
      if (!gCheck.valid) {
        throw new Error(`Cannot publish invalid geometry: ${gCheck.errors.join("; ")}`);
      }
    }

    const now = new Date().toISOString();
    const updated: DataChangeRecord = {
      ...change,
      status: nextStatus,
      review_comment: reviewComment ?? change.review_comment,
      reviewed_by:
        action === "APPROVE" || action === "REJECT" ? actor.user_id : change.reviewed_by,
      reviewed_by_email:
        action === "APPROVE" || action === "REJECT" ? actor.email : change.reviewed_by_email,
      reviewed_at: action === "APPROVE" || action === "REJECT" ? now : change.reviewed_at,
      published_by: nextStatus === "PUBLISHED" ? actor.user_id : change.published_by,
      published_at: nextStatus === "PUBLISHED" ? now : change.published_at,
      updated_at: now,
    };

    this.state.changes[idx] = updated;

    // Apply proposed snapshot to live table upon PUBLISH
    if (nextStatus === "PUBLISHED" && change.entity_type === "building") {
      const bData = change.proposed_data as unknown as ManagedBuilding;
      const bIdx = this.state.buildings.findIndex((b) => b.building_id === bData.building_id);
      const nextVersion = bIdx >= 0 ? this.state.buildings[bIdx].version_num + 1 : 1;
      const publishedBld: ManagedBuilding = {
        ...bData,
        publish_status: "PUBLISHED",
        version_num: nextVersion,
        archived_at: null,
        updated_at: now,
      };
      if (bIdx >= 0) this.state.buildings[bIdx] = publishedBld;
      else this.state.buildings.push(publishedBld);

      this.recordVersion({
        entityType: "building",
        entityId: publishedBld.building_id,
        versionNumber: nextVersion,
        snapshot: { ...publishedBld },
        changeId: updated.change_id,
        actor,
      });
    }

    if (nextStatus === "PUBLISHED" && change.entity_type === "outdoor_geometry") {
      const gData = change.proposed_data as unknown as OutdoorGeometryRecord;
      const gIdx = this.state.outdoorGeometries.findIndex(
        (g) => g.geometry_id === gData.geometry_id
      );
      if (gIdx >= 0) {
        assertOsmOriginalProtected(this.state.outdoorGeometries[gIdx].origin_kind);
      }
      const pubGeom: OutdoorGeometryRecord = {
        ...gData,
        geometry: change.geometry_geojson ?? gData.geometry,
        origin_kind: gData.origin_kind === "osm_original" ? "osm_original" : "published_app",
        publish_status: "PUBLISHED",
        archived_at: null,
        updated_at: now,
      };
      if (gIdx >= 0) this.state.outdoorGeometries[gIdx] = pubGeom;
      else this.state.outdoorGeometries.push(pubGeom);

      const nextVersion =
        Math.max(
          0,
          ...this.state.versions
            .filter(
              (v) => v.entity_type === "outdoor_geometry" && v.entity_id === pubGeom.geometry_id
            )
            .map((v) => v.version_number)
        ) + 1;
      this.recordVersion({
        entityType: "outdoor_geometry",
        entityId: pubGeom.geometry_id,
        versionNumber: nextVersion,
        snapshot: { ...pubGeom },
        geometrySnapshot: pubGeom.geometry,
        changeId: updated.change_id,
        actor,
      });
    }

    if (nextStatus === "PUBLISHED" && change.entity_type === "entrance") {
      const eData = change.proposed_data as unknown as ManagedEntrance;
      const eIdx = this.state.entrances.findIndex((e) => e.entrance_id === eData.entrance_id);
      const pubEntrance: ManagedEntrance = {
        ...eData,
        publish_status: "PUBLISHED",
        archived_at: null,
      };
      if (eIdx >= 0) this.state.entrances[eIdx] = pubEntrance;
      else this.state.entrances.push(pubEntrance);

      const nextVersion =
        Math.max(
          0,
          ...this.state.versions
            .filter((v) => v.entity_type === "entrance" && v.entity_id === pubEntrance.entrance_id)
            .map((v) => v.version_number)
        ) + 1;
      this.recordVersion({
        entityType: "entrance",
        entityId: pubEntrance.entrance_id,
        versionNumber: nextVersion,
        snapshot: { ...pubEntrance },
        geometrySnapshot: { type: "Point", coordinates: pubEntrance.coordinates },
        changeId: updated.change_id,
        actor,
      });
    }

    if (nextStatus === "PUBLISHED" && change.entity_type === "map_label") {
      if (!this.state.mapLabels) this.state.mapLabels = [];
      const lData = change.proposed_data as unknown as ManagedMapLabel;
      const lIdx = this.state.mapLabels.findIndex((l) => l.label_id === lData.label_id);
      const pubLabel: ManagedMapLabel = {
        ...lData,
        publish_status: "PUBLISHED",
        archived_at: null,
        updated_at: now,
      };
      if (lIdx >= 0) this.state.mapLabels[lIdx] = pubLabel;
      else this.state.mapLabels.push(pubLabel);

      const nextVersion =
        Math.max(
          0,
          ...this.state.versions
            .filter((v) => v.entity_type === "map_label" && v.entity_id === pubLabel.label_id)
            .map((v) => v.version_number)
        ) + 1;
      this.recordVersion({
        entityType: "map_label",
        entityId: pubLabel.label_id,
        versionNumber: nextVersion,
        snapshot: { ...pubLabel },
        geometrySnapshot:
          pubLabel.coordinate_space === "geographic" &&
          typeof pubLabel.lng === "number" &&
          typeof pubLabel.lat === "number"
            ? { type: "Point", coordinates: [pubLabel.lng, pubLabel.lat] }
            : null,
        changeId: updated.change_id,
        actor,
      });
    }

    this.recordAudit({
      actor,
      entityType: change.entity_type,
      entityId: change.entity_id,
      action:
        action === "APPROVE"
          ? "APPROVE"
          : action === "REJECT"
            ? "REJECT"
            : action === "PUBLISH"
              ? "PUBLISH"
              : action === "SUBMIT_REVIEW"
                ? "SUBMIT_REVIEW"
                : "UPDATE",
      previousValues: { status: change.status },
      newValues: { status: nextStatus, review_comment: reviewComment ?? null },
      reviewStatus: action,
      publishStatus: nextStatus,
    });

    return updated;
  }

  restoreVersion(actor: AdminProfile, versionId: string): RecordVersionRecord {
    assertPermission(actor, "restore_version", this.state.settings);
    const ver = this.state.versions.find((v) => v.version_id === versionId);
    if (!ver) throw new Error(`Version '${versionId}' not found.`);

    if (ver.entity_type === "building") {
      const snap = ver.snapshot as unknown as ManagedBuilding;
      const idx = this.state.buildings.findIndex((b) => b.building_id === snap.building_id);
      const prev = idx >= 0 ? { ...this.state.buildings[idx] } : null;
      const restored: ManagedBuilding = {
        ...snap,
        publish_status: "PUBLISHED",
        version_num: (prev?.version_num ?? snap.version_num) + 1,
        archived_at: null,
        updated_at: new Date().toISOString(),
      };
      if (idx >= 0) this.state.buildings[idx] = restored;
      else this.state.buildings.push(restored);

      this.recordVersion({
        entityType: "building",
        entityId: restored.building_id,
        versionNumber: restored.version_num,
        snapshot: { ...restored },
        actor,
      });

      this.recordAudit({
        actor,
        entityType: "building",
        entityId: restored.building_id,
        action: "RESTORE",
        previousValues: prev,
        newValues: { ...restored, restored_from_version: ver.version_number },
        publishStatus: "PUBLISHED",
      });
    } else if (ver.entity_type === "outdoor_geometry") {
      const snap = ver.snapshot as unknown as OutdoorGeometryRecord;
      const geom = (ver.geometry_snapshot ?? snap.geometry) as GeoJsonGeometry;
      const gCheck = validateOutdoorGeoJson(geom);
      if (!gCheck.valid) {
        throw new Error(`Cannot restore invalid geometry version: ${gCheck.errors.join("; ")}`);
      }
      const idx = this.state.outdoorGeometries.findIndex((g) => g.geometry_id === ver.entity_id);
      const prev = idx >= 0 ? { ...this.state.outdoorGeometries[idx] } : null;
      if (prev) {
        assertOsmOriginalProtected(prev.origin_kind);
      }

      const restored: OutdoorGeometryRecord = {
        ...snap,
        geometry_id: ver.entity_id,
        origin_kind: "published_app",
        geometry: geom,
        publish_status: "PUBLISHED",
        archived_at: null,
        updated_at: new Date().toISOString(),
      };
      if (idx >= 0) this.state.outdoorGeometries[idx] = restored;
      else this.state.outdoorGeometries.push(restored);

      const nextVer =
        Math.max(
          ver.version_number,
          ...this.state.versions
            .filter(
              (v) => v.entity_type === "outdoor_geometry" && v.entity_id === restored.geometry_id
            )
            .map((v) => v.version_number)
        ) + 1;

      this.recordVersion({
        entityType: "outdoor_geometry",
        entityId: restored.geometry_id,
        versionNumber: nextVer,
        snapshot: { ...restored },
        geometrySnapshot: restored.geometry,
        actor,
      });

      this.recordAudit({
        actor,
        entityType: "outdoor_geometry",
        entityId: restored.geometry_id,
        action: "RESTORE",
        previousValues: prev,
        newValues: { ...restored, restored_from_version: ver.version_number },
        publishStatus: "PUBLISHED",
      });
    } else if (ver.entity_type === "entrance") {
      const snap = ver.snapshot as unknown as ManagedEntrance;
      const idx = this.state.entrances.findIndex((e) => e.entrance_id === ver.entity_id);
      const prev = idx >= 0 ? { ...this.state.entrances[idx] } : null;
      const restored: ManagedEntrance = {
        ...snap,
        entrance_id: ver.entity_id,
        publish_status: "PUBLISHED",
        archived_at: null,
      };
      if (idx >= 0) this.state.entrances[idx] = restored;
      else this.state.entrances.push(restored);

      const nextVer =
        Math.max(
          ver.version_number,
          ...this.state.versions
            .filter((v) => v.entity_type === "entrance" && v.entity_id === restored.entrance_id)
            .map((v) => v.version_number)
        ) + 1;

      this.recordVersion({
        entityType: "entrance",
        entityId: restored.entrance_id,
        versionNumber: nextVer,
        snapshot: { ...restored },
        geometrySnapshot: { type: "Point", coordinates: restored.coordinates },
        actor,
      });

      this.recordAudit({
        actor,
        entityType: "entrance",
        entityId: restored.entrance_id,
        action: "RESTORE",
        previousValues: prev,
        newValues: { ...restored, restored_from_version: ver.version_number },
        publishStatus: "PUBLISHED",
      });
    } else if (ver.entity_type === "map_label") {
      if (!this.state.mapLabels) this.state.mapLabels = [];
      const snap = ver.snapshot as unknown as ManagedMapLabel;
      const idx = this.state.mapLabels.findIndex((l) => l.label_id === ver.entity_id);
      const prev = idx >= 0 ? { ...this.state.mapLabels[idx] } : null;
      const restored: ManagedMapLabel = {
        ...snap,
        label_id: ver.entity_id,
        publish_status: "PUBLISHED",
        archived_at: null,
        updated_at: new Date().toISOString(),
      };
      if (idx >= 0) this.state.mapLabels[idx] = restored;
      else this.state.mapLabels.push(restored);

      const nextVer =
        Math.max(
          ver.version_number,
          ...this.state.versions
            .filter((v) => v.entity_type === "map_label" && v.entity_id === restored.label_id)
            .map((v) => v.version_number)
        ) + 1;

      this.recordVersion({
        entityType: "map_label",
        entityId: restored.label_id,
        versionNumber: nextVer,
        snapshot: { ...restored },
        geometrySnapshot:
          restored.coordinate_space === "geographic" &&
          typeof restored.lng === "number" &&
          typeof restored.lat === "number"
            ? { type: "Point", coordinates: [restored.lng, restored.lat] }
            : null,
        actor,
      });

      this.recordAudit({
        actor,
        entityType: "map_label",
        entityId: restored.label_id,
        action: "RESTORE",
        previousValues: prev,
        newValues: { ...restored, restored_from_version: ver.version_number },
        publishStatus: "PUBLISHED",
      });
    }

    return ver;
  }

  // ---- IMPORT EXECUTION ----

  commitImportBundle(
    actor: AdminProfile,
    bundle: ParsedImportBundle
  ): {
    importedCount: number;
    skippedDuplicates: number;
    blockedMissingRefs: number;
  } {
    assertPermission(actor, "import_data", this.state.settings);

    const hasBlockingErrors =
      bundle.issues.some((i) => i.severity === "error") ||
      bundle.missingRelationships.some((m) => m.severity === "error");
    if (hasBlockingErrors) {
      throw new Error(
        "Import aborted: resolve validation and missing relationship errors before saving."
      );
    }

    let importedCount = 0;
    const dupBuildingIds = new Set(
      bundle.duplicates.filter((d) => d.sheet.toLowerCase().includes("building")).map((d) => d.recordId)
    );

    for (const b of bundle.buildings) {
      if (dupBuildingIds.has(b.building_id)) continue;
      this.saveBuilding(actor, b, "DRAFT");
      importedCount += 1;
    }

    const dupDeptIds = new Set(
      bundle.duplicates.filter((d) => d.sheet.toLowerCase().includes("department")).map((d) => d.recordId)
    );
    for (const d of bundle.departments) {
      if (dupDeptIds.has(d.department_id)) continue;
      this.saveDepartment(actor, d, "DRAFT");
      importedCount += 1;
    }

    const dupFloorIds = new Set(
      bundle.duplicates.filter((d) => d.sheet.toLowerCase() === "floors").map((d) => d.recordId)
    );
    for (const f of bundle.floors) {
      if (dupFloorIds.has(f.floor_id)) continue;
      this.saveFloor(actor, f, "DRAFT");
      importedCount += 1;
    }

    const dupRoomIds = new Set(
      bundle.duplicates.filter((d) => d.sheet.toLowerCase().includes("room")).map((d) => d.recordId)
    );
    for (const r of bundle.rooms) {
      if (dupRoomIds.has(r.room_id)) continue;
      this.saveRoom(actor, r, "DRAFT");
      importedCount += 1;
    }

    for (const g of bundle.geometries) {
      this.saveOutdoorGeometry(actor, {
        entity_type: g.entityType,
        entity_id: g.entityId,
        osm_id: g.osmId,
        label: g.label,
        category: "Imported GeoJSON",
        geometry: g.geometry,
        mode: "DRAFT",
      });
      importedCount += 1;
    }

    this.recordAudit({
      actor,
      entityType: "building",
      entityId: bundle.fileName,
      action: "IMPORT",
      previousValues: null,
      newValues: {
        fileName: bundle.fileName,
        format: bundle.format,
        importedCount,
        duplicatesSkipped: bundle.duplicates.length,
      },
      publishStatus: "DRAFT",
    });

    return {
      importedCount,
      skippedDuplicates: bundle.duplicates.length,
      blockedMissingRefs: bundle.missingRelationships.length,
    };
  }

  // ---- OWNER SETTINGS & USER ROLES ----

  updateSystemSettings(
    actor: AdminProfile,
    next: Partial<SystemSettingsState>
  ): SystemSettingsState {
    assertPermission(actor, "manage_settings", this.state.settings);
    const prev = { ...this.state.settings };
    this.state.settings = { ...prev, ...next };
    this.recordAudit({
      actor,
      entityType: "system_settings",
      entityId: "system_settings",
      action: "SETTINGS_CHANGE",
      previousValues: prev,
      newValues: { ...this.state.settings },
    });
    return this.state.settings;
  }

  updateAdminRole(
    actor: AdminProfile,
    targetUserId: string,
    role: AdminRole,
    canPublishDirectly: boolean,
    isActive: boolean
  ): AdminProfile {
    assertPermission(actor, "manage_users", this.state.settings);
    const idx = this.state.adminProfiles.findIndex((p) => p.user_id === targetUserId);
    if (idx === -1) throw new Error(`Admin profile '${targetUserId}' not found.`);
    const prev = { ...this.state.adminProfiles[idx] };
    const updated: AdminProfile = {
      ...prev,
      role,
      can_publish_directly: canPublishDirectly,
      is_active: isActive,
    };
    this.state.adminProfiles[idx] = updated;
    this.recordAudit({
      actor,
      entityType: "admin_profile",
      entityId: targetUserId,
      action: "ROLE_CHANGE",
      previousValues: { ...prev },
      newValues: { ...updated },
    });
    return updated;
  }

  // ---- CAMPUS DATA DISCOVERY STAGING & OWNER APPROVAL ----

  stageDiscoveryBundle(
    actor: AdminProfile,
    sourcesInput: unknown[],
    candidatesInput: unknown[]
  ): {
    sourcesAdded: number;
    candidatesStaged: number;
    duplicatesDetected: number;
    conflictsDetected: number;
    candidates: DiscoveryCandidateRecord[];
  } {
    assertPermission(actor, "stage_discovery", this.state.settings);
    const sources = this.state.discoverySources ?? [];
    const candidates = this.state.discoveryCandidates ?? [];
    let sourcesAdded = 0;

    for (const rawSrc of sourcesInput) {
      const parsed = DiscoverySourceInputSchema.parse(rawSrc);
      const rec: DiscoverySourceRecord = {
        ...parsed,
        organization: parsed.organization ?? null,
        source_url: parsed.source_url ?? null,
        attribution_text: parsed.attribution_text ?? null,
        last_retrieved_at: parsed.last_retrieved_at ?? new Date().toISOString(),
        retrieval_notes: parsed.retrieval_notes ?? null,
      };
      const existingIdx = sources.findIndex(
        (s) => s.discovery_source_id === rec.discovery_source_id
      );
      if (existingIdx >= 0) {
        sources[existingIdx] = rec;
      } else {
        sources.push(rec);
        sourcesAdded += 1;
      }
    }

    let candidatesStaged = 0;
    let duplicatesDetected = 0;
    let conflictsDetected = 0;
    const stagedList: DiscoveryCandidateRecord[] = [];

    for (const rawCand of candidatesInput) {
      const evaluated = evaluateDiscoveryCandidate(rawCand, this.state, candidates);
      const dupIdx = candidates.findIndex(
        (c) => c.candidate_id === evaluated.candidate_id
      );
      if (dupIdx >= 0) {
        candidates[dupIdx] = evaluated;
      } else {
        candidates.push(evaluated);
        candidatesStaged += 1;
      }
      if (evaluated.duplicate_of_candidate_id) duplicatesDetected += 1;
      if (evaluated.conflict_flags.length > 0) conflictsDetected += 1;
      stagedList.push(evaluated);
    }

    this.state.discoverySources = sources;
    this.state.discoveryCandidates = candidates;
    this.recordAudit({
      actor,
      entityType: "discovery_candidate",
      entityId: `batch:${stagedList.length}`,
      action: "IMPORT",
      previousValues: null,
      newValues: { sourcesAdded, candidatesStaged, duplicatesDetected, conflictsDetected },
    });

    return {
      sourcesAdded,
      candidatesStaged,
      duplicatesDetected,
      conflictsDetected,
      candidates: stagedList,
    };
  }

  decideDiscoveryCandidate(
    actor: AdminProfile,
    rawDecision: unknown
  ): {
    candidate: DiscoveryCandidateRecord;
    change: DataChangeRecord | null;
  } {
    return applyDiscoveryDecisionInMemory(this.state, actor, rawDecision);
  }
}
