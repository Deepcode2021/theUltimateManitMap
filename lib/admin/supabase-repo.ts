import { createSupabaseServerClient, createSupabaseServiceClient } from "@/lib/supabase/server";
import type {
  AdminProfile,
  AdminRole,
  AuditLogRecord,
  DataChangeRecord,
  DiscoveryCandidateRecord,
  DiscoveryConflictFlag,
  DiscoverySourceRecord,
  GeoJsonGeometry,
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
import {
  DEFAULT_SYSTEM_SETTINGS,
  type CampusStateSnapshot,
} from "./service";
import { assertPermission } from "./permissions";
import {
  assertOsmOriginalProtected,
  validateFloorLocalGeometry,
  validateOutdoorGeoJson,
} from "./geometry";
import {
  DiscoverySourceInputSchema,
  BuildingInputSchema,
  DepartmentInputSchema,
  EntranceInputSchema,
  FacilityInputSchema,
  FloorInputSchema,
  HostelInputSchema,
  MapLabelInputSchema,
  RoomInputSchema,
  checkBuildingDependencies,
  validateRoomRelationships,
  DiscoveryDecisionInputSchema,
} from "./validation";
import {
  evaluateDiscoveryCandidate,
} from "./discovery/engine";
import fs from "node:fs";
import path from "node:path";
import { resolveNextPublishStatus, type WorkflowAction } from "./workflow";
import type { ParsedImportBundle } from "./importer";

export function isMissingLabelsTableError(
  err: { message?: string; code?: string } | null | undefined
): boolean {
  if (!err) return false;
  const code = err.code ?? "";
  const msg = (err.message ?? "").toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    msg.includes("could not find the table") ||
    msg.includes("does not exist") ||
    msg.includes("schema cache")
  );
}

export class SupabaseCampusRepo {
  private async getClient() {
    return createSupabaseServerClient();
  }

  private async nextEntityVersionNumber(
    sb: Awaited<ReturnType<typeof createSupabaseServerClient>>,
    entityType: string,
    entityId: string
  ): Promise<number> {
    const { data, error } = await sb
      .from("record_versions")
      .select("version_number")
      .eq("entity_type", entityType)
      .eq("entity_id", entityId)
      .order("version_number", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return (typeof data?.version_number === "number" ? data.version_number : 0) + 1;
  }

  async fetchFullAdminSnapshot(actor: AdminProfile): Promise<CampusStateSnapshot> {
    const sb = await this.getClient();

    const [
      bldRes,
      aliasRes,
      deptRes,
      hostelRes,
      floorRes,
      roomRes,
      facRes,
      entRes,
      outRes,
      indRes,
      chgRes,
      verRes,
      audRes,
      setRes,
      profRes,
      labelsRes,
    ] = await Promise.all([
      sb.from("buildings").select("*").order("building_id"),
      sb.from("building_aliases").select("*").is("archived_at", null),
      sb.from("departments").select("*").order("department_id"),
      sb.from("hostels").select("*").order("hostel_id"),
      sb.from("floors").select("*").order("building_id").order("floor_order"),
      sb.from("rooms").select("*").order("room_id"),
      sb.from("facilities").select("*").order("poi_id"),
      sb.from("entrances").select("*").order("entrance_id"),
      sb.from("outdoor_geometries").select("*").order("updated_at", { ascending: false }),
      sb.from("indoor_geometries").select("*").order("updated_at", { ascending: false }),
      sb.from("data_changes").select("*").order("created_at", { ascending: false }).limit(200),
      sb.from("record_versions").select("*").order("created_at", { ascending: false }).limit(200),
      sb.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(250),
      sb.from("system_settings").select("*"),
      actor.role === "OWNER"
        ? sb.from("admin_profiles").select("*").order("created_at")
        : sb.from("admin_profiles").select("*").eq("user_id", actor.user_id),
      sb.from("map_labels").select("*").order("priority", { ascending: false }),
    ]);

    const firstError =
      bldRes.error ||
      aliasRes.error ||
      deptRes.error ||
      hostelRes.error ||
      floorRes.error ||
      roomRes.error ||
      facRes.error ||
      entRes.error ||
      outRes.error ||
      indRes.error ||
      chgRes.error ||
      verRes.error ||
      audRes.error ||
      setRes.error ||
      profRes.error ||
      (labelsRes.error && !isMissingLabelsTableError(labelsRes.error) ? labelsRes.error : null);

    if (firstError) {
      throw new Error(
        `Supabase database query failed (${firstError.message}). Ensure migrations 001-004 are applied in Supabase SQL Editor and the project is reachable.`
      );
    }

    const aliasesByBld = new Map<string, string[]>();
    for (const a of aliasRes.data ?? []) {
      const list = aliasesByBld.get(a.building_id) ?? [];
      list.push(a.alias_name);
      aliasesByBld.set(a.building_id, list);
    }

    const buildings: ManagedBuilding[] = (bldRes.data ?? []).map((b) => ({
      building_id: b.building_id,
      campus_id: b.campus_id,
      name: b.name,
      common_name: b.common_name,
      aliases: aliasesByBld.get(b.building_id) ?? [],
      category: b.category,
      description: b.description,
      floors_declared: b.floors_declared,
      floors_status: b.floors_status,
      verification_status: b.verification_status,
      osm_source_id: b.osm_source_id,
      osm_match_status: b.osm_match_status,
      osm_match_reason: b.osm_match_reason,
      mapping_note: b.mapping_note,
      source_ids: b.source_ids ?? [],
      notes: b.notes,
      is_provisional: Boolean(b.is_provisional),
      publish_status: b.publish_status,
      version_num: b.version_num ?? 1,
      archived_at: b.archived_at,
      updated_at: b.updated_at,
    }));

    const settings: SystemSettingsState = { ...DEFAULT_SYSTEM_SETTINGS };
    for (const row of setRes.data ?? []) {
      if (row.setting_key === "allow_admin_direct_publish") {
        settings.allow_admin_direct_publish = Boolean(row.setting_value);
      } else if (row.setting_key === "allow_reviewer_publish") {
        settings.allow_reviewer_publish = Boolean(row.setting_value);
      } else if (row.setting_key === "require_valid_geometry_for_publish") {
        settings.require_valid_geometry_for_publish = Boolean(row.setting_value);
      } else if (row.setting_key === "allow_admin_discovery_approve") {
        settings.allow_admin_discovery_approve = Boolean(row.setting_value);
      } else if (row.setting_key === "allow_reviewer_discovery_approve") {
        settings.allow_reviewer_discovery_approve = Boolean(row.setting_value);
      } else if (row.setting_key === "campus_default_view" && row.setting_value) {
        settings.campus_default_view = row.setting_value as SystemSettingsState["campus_default_view"];
      }
    }

    const outdoorGeometries: OutdoorGeometryRecord[] = (outRes.data ?? []).map((g) => ({
      geometry_id: g.geometry_id,
      entity_type: g.entity_type,
      entity_id: g.entity_id,
      origin_kind: g.origin_kind,
      osm_id: g.osm_id,
      osm_type: g.osm_type,
      osm_tags: g.osm_tags ?? {},
      label: g.label,
      category: g.category,
      is_inside_campus: Boolean(g.is_inside_campus),
      source_geometry_id: g.source_geometry_id,
      geometry: g.geom as GeoJsonGeometry,
      publish_status: g.publish_status,
      archived_at: g.archived_at,
      updated_at: g.updated_at,
    }));

    const facilities: ManagedFacility[] = (facRes.data ?? []).map((f) => ({
      poi_id: f.poi_id,
      name: f.name,
      facility_type: f.facility_type,
      building_id: f.building_id,
      entrance_id: f.entrance_id,
      coordinates:
        f.geom && Array.isArray(f.geom.coordinates)
          ? (f.geom.coordinates as [number, number])
          : null,
      opening_hours: f.opening_hours,
      verification_status: f.verification_status,
      source_ids: f.source_ids ?? [],
      notes: f.notes,
      publish_status: f.publish_status,
      version_num: f.version_num ?? 1,
      archived_at: f.archived_at,
      updated_at: f.updated_at,
    }));

    const entrances: ManagedEntrance[] = (entRes.data ?? []).map((e) => ({
      entrance_id: e.entrance_id,
      building_id: e.building_id,
      floor_id: e.floor_id,
      name: e.name,
      entrance_type: e.entrance_type,
      is_accessible: Boolean(e.is_accessible),
      coordinates: (e.geom?.coordinates as [number, number]) ?? [77.4083, 23.2143],
      osm_source_id: e.osm_source_id,
      verification_status: e.verification_status,
      source_ids: e.source_ids ?? [],
      publish_status: e.publish_status,
      archived_at: e.archived_at,
    }));

    const mapLabels: ManagedMapLabel[] =
      labelsRes.error || !labelsRes.data
        ? []
        : labelsRes.data.map((l) => ({
            label_id: l.label_id,
            entity_type: l.entity_type,
            entity_id: l.entity_id ?? null,
            building_id: l.building_id ?? null,
            floor_id: l.floor_id ?? null,
            coordinate_space: l.coordinate_space ?? "geographic",
            lng: l.lng !== null && l.lng !== undefined ? Number(l.lng) : null,
            lat: l.lat !== null && l.lat !== undefined ? Number(l.lat) : null,
            local_x: l.local_x !== null && l.local_x !== undefined ? Number(l.local_x) : null,
            local_y: l.local_y !== null && l.local_y !== undefined ? Number(l.local_y) : null,
            label_text: l.label_text,
            label_code: l.label_code ?? null,
            show_name: Boolean(l.show_name ?? true),
            show_code: Boolean(l.show_code ?? false),
            font_size: Number(l.font_size ?? 12),
            text_color: l.text_color ?? "#0f172a",
            bg_color: l.bg_color ?? "#ffffff",
            outline_color: l.outline_color ?? "#cbd5e1",
            priority: Number(l.priority ?? 50),
            min_zoom: Number(l.min_zoom ?? 14.5),
            max_zoom: Number(l.max_zoom ?? 22),
            is_visible: Boolean(l.is_visible ?? true),
            verification_status: l.verification_status ?? "UNVERIFIED",
            publish_status: l.publish_status ?? "DRAFT",
            archived_at: l.archived_at ?? null,
            updated_at: l.updated_at,
          }));

    return {
      buildings,
      departments: (deptRes.data ?? []) as ManagedDepartment[],
      hostels: (hostelRes.data ?? []) as ManagedHostel[],
      floors: (floorRes.data ?? []).map((f) => ({
        ...f,
        local_width: Number(f.local_width ?? 1000),
        local_height: Number(f.local_height ?? 700),
      })) as ManagedFloor[],
      rooms: (roomRes.data ?? []) as ManagedRoom[],
      facilities,
      entrances,
      outdoorGeometries,
      indoorGeometries: (indRes.data ?? []) as IndoorGeometryRecord[],
      mapLabels,
      changes: (chgRes.data ?? []) as DataChangeRecord[],
      versions: (verRes.data ?? []) as RecordVersionRecord[],
      auditLogs: (audRes.data ?? []) as AuditLogRecord[],
      settings,
      adminProfiles: (profRes.data ?? []) as AdminProfile[],
    };
  }

  private async writeAudit(params: {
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
    const sb = await this.getClient();
    const { error } = await sb.from("audit_logs").insert({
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
    });
    if (error) throw new Error(`Audit log insert failed: ${error.message}`);
  }

  async saveBuilding(
    actor: AdminProfile,
    rawInput: unknown,
    mode: "DRAFT" | "SUBMIT_REVIEW" | "PUBLISH"
  ) {
    const snapshot = await this.fetchFullAdminSnapshot(actor);
    assertPermission(actor, "edit_draft", snapshot.settings);
    if (mode === "PUBLISH") assertPermission(actor, "publish_direct", snapshot.settings);

    const parsed = BuildingInputSchema.parse(rawInput);
    const sb = await this.getClient();
    const existing = snapshot.buildings.find((b) => b.building_id === parsed.building_id);
    const targetStatus: PublishStatus =
      mode === "PUBLISH" ? "PUBLISHED" : mode === "SUBMIT_REVIEW" ? "PENDING_REVIEW" : "DRAFT";

    const rowPayload = {
      building_id: parsed.building_id,
      campus_id: "MANIT-001",
      name: parsed.name,
      common_name: parsed.common_name ?? null,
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
      updated_by: actor.user_id,
      ...(existing ? {} : { created_by: actor.user_id }),
    };

    if (!existing || existing.publish_status !== "PUBLISHED" || mode === "PUBLISH") {
      const { error } = await sb
        .from("buildings")
        .upsert(rowPayload, { onConflict: "building_id" });
      if (error) throw new Error(error.message);

      if (parsed.aliases.length > 0) {
        for (const aliasName of parsed.aliases) {
          await sb.from("building_aliases").upsert(
            {
              building_id: parsed.building_id,
              alias_name: aliasName,
              publish_status: targetStatus,
            },
            { onConflict: "building_id,alias_name" }
          );
        }
      }
    }

    const { data: changeRow, error: chgErr } = await sb
      .from("data_changes")
      .insert({
        entity_type: "building",
        entity_id: parsed.building_id,
        operation: existing ? "UPDATE" : "CREATE",
        status: targetStatus,
        summary: `${existing ? "Update" : "Create"} building ${parsed.building_id} (${parsed.name})`,
        previous_data: existing ?? null,
        proposed_data: { ...rowPayload, aliases: parsed.aliases },
        submitted_by: actor.user_id,
        submitted_by_email: actor.email,
        published_by: mode === "PUBLISH" ? actor.user_id : null,
        published_at: mode === "PUBLISH" ? new Date().toISOString() : null,
      })
      .select()
      .single();
    if (chgErr) throw new Error(chgErr.message);

    if (mode === "PUBLISH") {
      await sb.from("record_versions").insert({
        entity_type: "building",
        entity_id: parsed.building_id,
        version_number: rowPayload.version_num,
        snapshot: { ...rowPayload, aliases: parsed.aliases },
        change_id: changeRow.change_id,
        published_by: actor.user_id,
        published_by_email: actor.email,
      });
    }

    await this.writeAudit({
      actor,
      entityType: "building",
      entityId: parsed.building_id,
      action: mode === "PUBLISH" ? "PUBLISH" : existing ? "UPDATE" : "CREATE",
      previousValues: existing ? { ...existing } : null,
      newValues: { ...rowPayload, aliases: parsed.aliases },
      publishStatus: targetStatus,
    });

    return { change: changeRow as DataChangeRecord };
  }

  async archiveOrRestoreBuilding(
    actor: AdminProfile,
    buildingId: string,
    operation: "ARCHIVE" | "RESTORE"
  ) {
    const snapshot = await this.fetchFullAdminSnapshot(actor);
    assertPermission(actor, "archive_restore", snapshot.settings);
    const existing = snapshot.buildings.find((b) => b.building_id === buildingId);
    if (!existing) throw new Error(`Building '${buildingId}' not found.`);

    const sb = await this.getClient();
    if (operation === "ARCHIVE") {
      const deps = checkBuildingDependencies(buildingId, snapshot);
      if (deps.hasDependencies) {
        throw new Error(
          `Cannot archive building '${buildingId}': dependent active records exist (${deps.summary.join(", ")}).`
        );
      }
      const { error } = await sb
        .from("buildings")
        .update({
          publish_status: "ARCHIVED",
          archived_at: new Date().toISOString(),
          archived_by: actor.user_id,
        })
        .eq("building_id", buildingId);
      if (error) throw new Error(error.message);

      await this.writeAudit({
        actor,
        entityType: "building",
        entityId: buildingId,
        action: "ARCHIVE",
        previousValues: { ...existing },
        newValues: { publish_status: "ARCHIVED" },
        publishStatus: "ARCHIVED",
      });
    } else {
      const nextStatus = resolveNextPublishStatus(
        existing.publish_status,
        "RESTORE",
        actor,
        snapshot.settings
      );
      const { error } = await sb
        .from("buildings")
        .update({
          publish_status: nextStatus,
          archived_at: null,
          archived_by: null,
          updated_by: actor.user_id,
        })
        .eq("building_id", buildingId);
      if (error) throw new Error(error.message);

      await this.writeAudit({
        actor,
        entityType: "building",
        entityId: buildingId,
        action: "RESTORE",
        previousValues: { ...existing },
        newValues: { publish_status: nextStatus, archived_at: null },
        publishStatus: nextStatus,
      });
    }
  }

  async saveEntity(
    actor: AdminProfile,
    entityType: "department" | "hostel" | "floor" | "room" | "facility" | "entrance",
    rawInput: unknown,
    mode: "DRAFT" | "SUBMIT_REVIEW" | "PUBLISH",
    archiveAction?: "ARCHIVE" | "RESTORE"
  ) {
    const snapshot = await this.fetchFullAdminSnapshot(actor);
    const sb = await this.getClient();

    if (archiveAction) {
      assertPermission(actor, "archive_restore", snapshot.settings);
      const idObj = rawInput as { id?: string };
      if (!idObj?.id) throw new Error("Entity ID required for archive/restore.");
      const tableMap = {
        department: { table: "departments", pk: "department_id" },
        hostel: { table: "hostels", pk: "hostel_id" },
        floor: { table: "floors", pk: "floor_id" },
        room: { table: "rooms", pk: "room_id" },
        facility: { table: "facilities", pk: "poi_id" },
        entrance: { table: "entrances", pk: "entrance_id" },
      }[entityType];

      const isArchive = archiveAction === "ARCHIVE";
      const nextStatus: PublishStatus = isArchive ? "ARCHIVED" : "DRAFT";
      const archiveUpdate: Record<string, unknown> = {
        publish_status: nextStatus,
        archived_at: isArchive ? new Date().toISOString() : null,
      };
      if (entityType !== "entrance") {
        archiveUpdate.archived_by = isArchive ? actor.user_id : null;
      } else {
        archiveUpdate.updated_by = actor.user_id;
      }

      const { error } = await sb
        .from(tableMap.table)
        .update(archiveUpdate)
        .eq(tableMap.pk, idObj.id);
      if (error) throw new Error(error.message);

      await this.writeAudit({
        actor,
        entityType,
        entityId: idObj.id,
        action: isArchive ? "ARCHIVE" : "RESTORE",
        previousValues: null,
        newValues: { publish_status: nextStatus },
        publishStatus: nextStatus,
      });
      return { id: idObj.id, publish_status: nextStatus };
    }

    assertPermission(actor, "edit_draft", snapshot.settings);
    if (mode === "PUBLISH") assertPermission(actor, "publish_direct", snapshot.settings);
    const targetStatus: PublishStatus =
      mode === "PUBLISH" ? "PUBLISHED" : mode === "SUBMIT_REVIEW" ? "PENDING_REVIEW" : "DRAFT";

    if (entityType === "department") {
      const p = DepartmentInputSchema.parse(rawInput);
      const { error } = await sb.from("departments").upsert(
        {
          department_id: p.department_id,
          name: p.name,
          dept_type: p.dept_type,
          building_id: p.building_id || null,
          floor_label: p.floor_label || null,
          hod_office_room: p.hod_office_room || null,
          dept_office_room: p.dept_office_room || null,
          official_url: p.official_url || null,
          verification_status: p.verification_status,
          source_ids: p.source_ids,
          notes: p.notes || null,
          publish_status: targetStatus,
          updated_by: actor.user_id,
        },
        { onConflict: "department_id" }
      );
      if (error) throw new Error(error.message);
      await this.writeAudit({
        actor,
        entityType: "department",
        entityId: p.department_id,
        action: mode === "PUBLISH" ? "PUBLISH" : "UPDATE",
        previousValues: null,
        newValues: p,
        publishStatus: targetStatus,
      });
      return p;
    }

    if (entityType === "hostel") {
      const p = HostelInputSchema.parse(rawInput);
      const { error } = await sb.from("hostels").upsert(
        {
          hostel_id: p.hostel_id,
          hostel_number: p.hostel_number,
          official_name: p.official_name || null,
          gender: p.gender,
          building_id: p.building_id || null,
          room_data_status: p.room_data_status || null,
          allocation_historical: p.allocation_historical || null,
          verification_status: p.verification_status,
          source_ids: p.source_ids,
          notes: p.notes || null,
          publish_status: targetStatus,
          updated_by: actor.user_id,
        },
        { onConflict: "hostel_id" }
      );
      if (error) throw new Error(error.message);
      await this.writeAudit({
        actor,
        entityType: "hostel",
        entityId: p.hostel_id,
        action: mode === "PUBLISH" ? "PUBLISH" : "UPDATE",
        previousValues: null,
        newValues: p,
        publishStatus: targetStatus,
      });
      return p;
    }

    if (entityType === "floor") {
      const p = FloorInputSchema.parse(rawInput);
      const { error } = await sb.from("floors").upsert(
        {
          floor_id: p.floor_id,
          building_id: p.building_id,
          floor_name: p.floor_name,
          floor_number: p.floor_number ?? null,
          floor_order: p.floor_order,
          local_width: p.local_width,
          local_height: p.local_height,
          floor_plan_path: p.floor_plan_path ?? null,
          floor_plan_mime: p.floor_plan_mime ?? null,
          floor_plan_size_bytes: p.floor_plan_size_bytes ?? null,
          verification_status: p.verification_status,
          source_ids: p.source_ids,
          notes: p.notes || null,
          publish_status: targetStatus,
          updated_by: actor.user_id,
        },
        { onConflict: "floor_id" }
      );
      if (error) throw new Error(error.message);
      await this.writeAudit({
        actor,
        entityType: "floor",
        entityId: p.floor_id,
        action: mode === "PUBLISH" ? "PUBLISH" : "UPDATE",
        previousValues: null,
        newValues: p,
        publishStatus: targetStatus,
      });
      return p;
    }

    if (entityType === "room") {
      const p = RoomInputSchema.parse(rawInput);
      const relErrs = validateRoomRelationships(
        {
          building_id: p.building_id,
          floor_id: p.floor_id ?? null,
          department_id: p.department_id ?? null,
        },
        snapshot
      );
      if (relErrs.length > 0) throw new Error(relErrs.join(" "));

      const { error } = await sb.from("rooms").upsert(
        {
          room_id: p.room_id,
          building_id: p.building_id,
          floor_id: p.floor_id || null,
          department_id: p.department_id || null,
          room_number: p.room_number,
          room_name: p.room_name || null,
          room_type: p.room_type,
          capacity: p.capacity ?? null,
          person_name: p.person_name || null,
          evidence: p.evidence || null,
          verification_status: p.verification_status,
          source_ids: p.source_ids,
          notes: p.notes || null,
          publish_status: targetStatus,
          updated_by: actor.user_id,
        },
        { onConflict: "room_id" }
      );
      if (error) throw new Error(error.message);
      await this.writeAudit({
        actor,
        entityType: "room",
        entityId: p.room_id,
        action: mode === "PUBLISH" ? "PUBLISH" : "UPDATE",
        previousValues: null,
        newValues: p,
        publishStatus: targetStatus,
      });
      return p;
    }

    if (entityType === "entrance") {
      const p = EntranceInputSchema.parse(rawInput);
      if (p.building_id) {
        const bld = snapshot.buildings.find((b) => b.building_id === p.building_id && !b.archived_at);
        if (!bld) {
          throw new Error(`Foreign key error: building '${p.building_id}' does not exist.`);
        }
      }
      if (p.floor_id) {
        const flr = snapshot.floors.find((f) => f.floor_id === p.floor_id && !f.archived_at);
        if (!flr) {
          throw new Error(`Foreign key error: floor '${p.floor_id}' does not exist.`);
        }
      }

      const prevEntrance = snapshot.entrances.find((e) => e.entrance_id === p.entrance_id) ?? null;
      const now = new Date().toISOString();
      const entranceRecord: ManagedEntrance = {
        entrance_id: p.entrance_id,
        building_id: p.building_id ?? null,
        floor_id: p.floor_id ?? null,
        name: p.name,
        entrance_type: p.entrance_type,
        is_accessible: p.is_accessible,
        coordinates: p.coordinates,
        osm_source_id: p.osm_source_id ?? null,
        verification_status: p.verification_status,
        source_ids: p.source_ids,
        publish_status: targetStatus,
        archived_at: null,
      };

      const shouldWriteLiveRow =
        !prevEntrance || prevEntrance.publish_status !== "PUBLISHED" || mode === "PUBLISH";

      if (shouldWriteLiveRow) {
        const { error } = await sb.from("entrances").upsert(
          {
            entrance_id: p.entrance_id,
            building_id: p.building_id || null,
            floor_id: p.floor_id || null,
            name: p.name,
            entrance_type: p.entrance_type,
            is_accessible: p.is_accessible,
            geom: JSON.stringify({ type: "Point", coordinates: p.coordinates }),
            osm_source_id: p.osm_source_id || null,
            verification_status: p.verification_status,
            source_ids: p.source_ids,
            publish_status: targetStatus,
            archived_at: null,
            updated_by: actor.user_id,
          },
          { onConflict: "entrance_id" }
        );
        if (error) throw new Error(error.message);
      }

      const { data: changeRow } = await sb
        .from("data_changes")
        .insert({
          entity_type: "entrance",
          entity_id: p.entrance_id,
          operation: prevEntrance ? "UPDATE" : "CREATE",
          status: targetStatus,
          summary: `${prevEntrance ? "Update" : "Create"} entrance ${p.entrance_id} (${p.name})`,
          previous_data: prevEntrance,
          proposed_data: entranceRecord,
          geometry_geojson: { type: "Point", coordinates: p.coordinates },
          submitted_by: actor.user_id,
          submitted_by_email: actor.email,
          published_by: mode === "PUBLISH" ? actor.user_id : null,
          published_at: mode === "PUBLISH" ? now : null,
        })
        .select("change_id")
        .single();

      if (mode === "PUBLISH") {
        const nextVer = await this.nextEntityVersionNumber(sb, "entrance", p.entrance_id);
        const { error: verErr } = await sb.from("record_versions").insert({
          entity_type: "entrance",
          entity_id: p.entrance_id,
          version_number: nextVer,
          snapshot: entranceRecord,
          geometry_snapshot: { type: "Point", coordinates: p.coordinates },
          change_id: changeRow?.change_id ?? null,
          published_by: actor.user_id,
          published_by_email: actor.email,
        });
        if (verErr) throw new Error(verErr.message);
      }

      await this.writeAudit({
        actor,
        entityType: "entrance",
        entityId: p.entrance_id,
        action: mode === "PUBLISH" ? "PUBLISH" : prevEntrance ? "UPDATE" : "CREATE",
        previousValues: prevEntrance ? { ...prevEntrance } : null,
        newValues: { ...entranceRecord },
        publishStatus: targetStatus,
      });
      return entranceRecord;
    }

    const p = FacilityInputSchema.parse(rawInput);
    const { error } = await sb.from("facilities").upsert(
      {
        poi_id: p.poi_id,
        name: p.name,
        facility_type: p.facility_type,
        building_id: p.building_id || null,
        entrance_id: p.entrance_id || null,
        geom: p.coordinates
          ? JSON.stringify({ type: "Point", coordinates: p.coordinates })
          : null,
        opening_hours: p.opening_hours || null,
        verification_status: p.verification_status,
        source_ids: p.source_ids,
        notes: p.notes || null,
        publish_status: targetStatus,
        updated_by: actor.user_id,
      },
      { onConflict: "poi_id" }
    );
    if (error) throw new Error(error.message);
    await this.writeAudit({
      actor,
      entityType: "facility",
      entityId: p.poi_id,
      action: mode === "PUBLISH" ? "PUBLISH" : "UPDATE",
      previousValues: null,
      newValues: p,
      publishStatus: targetStatus,
    });
    return p;
  }

  async saveOutdoorGeometry(
    actor: AdminProfile,
    input: {
      geometry_id?: string;
      entity_type: OutdoorGeometryRecord["entity_type"];
      entity_id: string | null;
      osm_id?: string | null;
      label: string | null;
      category: string | null;
      source_geometry_id?: string | null;
      geometry: GeoJsonGeometry;
      mode: "DRAFT" | "SUBMIT_REVIEW" | "PUBLISH";
    }
  ) {
    const snapshot = await this.fetchFullAdminSnapshot(actor);
    assertPermission(actor, "edit_geometry", snapshot.settings);
    if (input.mode === "PUBLISH") assertPermission(actor, "publish_direct", snapshot.settings);

    const gCheck = validateOutdoorGeoJson(input.geometry);
    if (!gCheck.valid) throw new Error(`Geometry validation failed: ${gCheck.errors.join("; ")}`);

    const sb = await this.getClient();
    if (input.geometry_id) {
      const existing = snapshot.outdoorGeometries.find(
        (g) => g.geometry_id === input.geometry_id
      );
      if (existing) assertOsmOriginalProtected(existing.origin_kind);
    }

    const status: PublishStatus =
      input.mode === "PUBLISH"
        ? "PUBLISHED"
        : input.mode === "SUBMIT_REVIEW"
          ? "PENDING_REVIEW"
          : "DRAFT";
    const originKind = input.mode === "PUBLISH" ? "published_app" : "proposed_app";

    const payload = {
      ...(input.geometry_id ? { geometry_id: input.geometry_id } : {}),
      entity_type: input.entity_type,
      entity_id: input.entity_id || null,
      origin_kind: originKind,
      osm_id: input.osm_id || null,
      label: input.label || null,
      category: input.category || null,
      is_inside_campus: true,
      source_geometry_id: input.source_geometry_id || null,
      geom: JSON.stringify(input.geometry),
      publish_status: status,
      updated_by: actor.user_id,
    };

    const { data, error } = await sb
      .from("outdoor_geometries")
      .upsert(payload, { onConflict: "geometry_id" })
      .select()
      .single();
    if (error) throw new Error(error.message);

    const now = new Date().toISOString();
    const { data: changeRow } = await sb
      .from("data_changes")
      .insert({
        entity_type: "outdoor_geometry",
        entity_id: data.geometry_id,
        operation: "GEOMETRY_EDIT",
        status,
        summary: `Map geometry (${input.entity_type}${input.label ? `: ${input.label}` : ""})`,
        proposed_data: data,
        geometry_geojson: input.geometry,
        submitted_by: actor.user_id,
        submitted_by_email: actor.email,
        published_by: input.mode === "PUBLISH" ? actor.user_id : null,
        published_at: input.mode === "PUBLISH" ? now : null,
      })
      .select("change_id")
      .single();

    if (input.mode === "PUBLISH") {
      const nextVer = await this.nextEntityVersionNumber(sb, "outdoor_geometry", data.geometry_id);
      const { error: verErr } = await sb.from("record_versions").insert({
        entity_type: "outdoor_geometry",
        entity_id: data.geometry_id,
        version_number: nextVer,
        snapshot: { ...data, geometry: input.geometry },
        geometry_snapshot: input.geometry,
        change_id: changeRow?.change_id ?? null,
        published_by: actor.user_id,
        published_by_email: actor.email,
      });
      if (verErr) throw new Error(verErr.message);
    }

    await this.writeAudit({
      actor,
      entityType: "outdoor_geometry",
      entityId: data.geometry_id,
      action: input.mode === "PUBLISH" ? "PUBLISH" : "UPDATE",
      previousValues: null,
      newValues: { entity_type: input.entity_type, entity_id: input.entity_id, origin_kind: originKind },
      publishStatus: status,
    });
    return data;
  }

  async saveIndoorGeometry(
    actor: AdminProfile,
    input: {
      indoor_geom_id?: string;
      building_id: string;
      floor_id: string;
      room_id?: string | null;
      feature_kind: IndoorGeometryRecord["feature_kind"];
      local_geom: IndoorGeometryRecord["local_geom"];
      label?: string | null;
      mode: "DRAFT" | "PUBLISH";
    }
  ) {
    const snapshot = await this.fetchFullAdminSnapshot(actor);
    assertPermission(actor, "edit_geometry", snapshot.settings);
    if (input.mode === "PUBLISH") assertPermission(actor, "publish_direct", snapshot.settings);

    const floor = snapshot.floors.find(
      (f) => f.floor_id === input.floor_id && !f.archived_at
    );
    if (!floor || floor.building_id !== input.building_id) {
      throw new Error("Floor does not belong to selected building.");
    }
    const gCheck = validateFloorLocalGeometry(
      input.local_geom,
      floor.local_width,
      floor.local_height
    );
    if (!gCheck.valid) throw new Error(gCheck.errors.join("; "));

    const sb = await this.getClient();
    const status: PublishStatus = input.mode === "PUBLISH" ? "PUBLISHED" : "DRAFT";
    const { data, error } = await sb
      .from("indoor_geometries")
      .upsert(
        {
          ...(input.indoor_geom_id ? { indoor_geom_id: input.indoor_geom_id } : {}),
          building_id: input.building_id,
          floor_id: input.floor_id,
          room_id: input.room_id || null,
          feature_kind: input.feature_kind,
          local_geom: input.local_geom,
          label: input.label || null,
          publish_status: status,
          updated_by: actor.user_id,
        },
        { onConflict: "indoor_geom_id" }
      )
      .select()
      .single();
    if (error) throw new Error(error.message);

    await this.writeAudit({
      actor,
      entityType: "indoor_geometry",
      entityId: data.indoor_geom_id,
      action: input.mode === "PUBLISH" ? "PUBLISH" : "UPDATE",
      previousValues: null,
      newValues: data,
      publishStatus: status,
    });
    return data;
  }

  async archiveOutdoorGeometry(actor: AdminProfile, geometryId: string) {
    const snapshot = await this.fetchFullAdminSnapshot(actor);
    assertPermission(actor, "archive_restore", snapshot.settings);
    const existing = snapshot.outdoorGeometries.find(
      (g) => g.geometry_id === geometryId
    );
    if (!existing) throw new Error(`Outdoor geometry '${geometryId}' not found.`);
    assertOsmOriginalProtected(existing.origin_kind);

    const sb = await this.getClient();
    const now = new Date().toISOString();
    const { data, error } = await sb
      .from("outdoor_geometries")
      .update({
        publish_status: "ARCHIVED",
        archived_at: now,
        updated_by: actor.user_id,
        updated_at: now,
      })
      .eq("geometry_id", geometryId)
      .select()
      .single();
    if (error) throw new Error(error.message);

    await this.writeAudit({
      actor,
      entityType: "outdoor_geometry",
      entityId: geometryId,
      action: "ARCHIVE",
      previousValues: { publish_status: existing.publish_status, label: existing.label },
      newValues: { publish_status: "ARCHIVED", archived_at: now },
      publishStatus: "ARCHIVED",
      notes: "Soft-archived application-managed geometry sketch.",
    });
    return data;
  }

  async archiveIndoorGeometry(actor: AdminProfile, indoorGeomId: string) {
    const snapshot = await this.fetchFullAdminSnapshot(actor);
    assertPermission(actor, "archive_restore", snapshot.settings);
    const existing = snapshot.indoorGeometries.find(
      (g) => g.indoor_geom_id === indoorGeomId
    );
    if (!existing) throw new Error(`Indoor geometry '${indoorGeomId}' not found.`);

    const sb = await this.getClient();
    const now = new Date().toISOString();
    const { data, error } = await sb
      .from("indoor_geometries")
      .update({
        publish_status: "ARCHIVED",
        archived_at: now,
        updated_by: actor.user_id,
        updated_at: now,
      })
      .eq("indoor_geom_id", indoorGeomId)
      .select()
      .single();
    if (error) throw new Error(error.message);

    await this.writeAudit({
      actor,
      entityType: "indoor_geometry",
      entityId: indoorGeomId,
      action: "ARCHIVE",
      previousValues: { publish_status: existing.publish_status, label: existing.label },
      newValues: { publish_status: "ARCHIVED", archived_at: now },
      publishStatus: "ARCHIVED",
      notes: "Soft-archived indoor floor feature.",
    });
    return data;
  }

  async transitionChange(
    actor: AdminProfile,
    changeId: string,
    action: WorkflowAction,
    reviewComment?: string
  ) {
    const snapshot = await this.fetchFullAdminSnapshot(actor);
    const change = snapshot.changes.find((c) => c.change_id === changeId);
    if (!change) throw new Error(`Change '${changeId}' not found.`);

    const nextStatus = resolveNextPublishStatus(
      change.status,
      action,
      actor,
      snapshot.settings
    );
    if (
      nextStatus === "PUBLISHED" &&
      change.geometry_geojson &&
      snapshot.settings.require_valid_geometry_for_publish
    ) {
      const gCheck = validateOutdoorGeoJson(change.geometry_geojson);
      if (!gCheck.valid) throw new Error(gCheck.errors.join("; "));
    }

    const sb = await this.getClient();
    const now = new Date().toISOString();
    const { data: updated, error } = await sb
      .from("data_changes")
      .update({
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
      })
      .eq("change_id", changeId)
      .select()
      .single();
    if (error) throw new Error(error.message);

    if (nextStatus === "PUBLISHED" && change.entity_type === "building") {
      const b = change.proposed_data as Record<string, unknown>;
      const existingBld = snapshot.buildings.find((x) => x.building_id === change.entity_id);
      const nextVer = (existingBld?.version_num ?? 0) + 1;
      await sb.from("buildings").upsert(
        {
          building_id: change.entity_id,
          campus_id: "MANIT-001",
          name: b.name,
          common_name: b.common_name ?? null,
          category: b.category ?? "Other",
          description: b.description ?? null,
          floors_declared: b.floors_declared ?? null,
          floors_status: b.floors_status ?? "NOT_FOUND",
          verification_status: b.verification_status ?? "UNVERIFIED",
          osm_source_id: b.osm_source_id ?? null,
          osm_match_status: b.osm_match_status ?? "unmatched",
          publish_status: "PUBLISHED",
          version_num: nextVer,
          archived_at: null,
        },
        { onConflict: "building_id" }
      );
      await sb.from("record_versions").insert({
        entity_type: "building",
        entity_id: change.entity_id,
        version_number: nextVer,
        snapshot: b,
        change_id: changeId,
        published_by: actor.user_id,
        published_by_email: actor.email,
      });
    }

    if (nextStatus === "PUBLISHED" && change.entity_type === "outdoor_geometry") {
      const existingGeom = snapshot.outdoorGeometries.find(
        (g) => g.geometry_id === change.entity_id
      );
      if (existingGeom) {
        assertOsmOriginalProtected(existingGeom.origin_kind);
      }
      const proposed = (change.proposed_data ?? {}) as Record<string, unknown>;
      const geomToPublish =
        change.geometry_geojson ?? (proposed.geometry as GeoJsonGeometry | undefined) ?? null;

      const { data: updatedGeom, error: geomErr } = await sb
        .from("outdoor_geometries")
        .update({
          entity_type: (proposed.entity_type as OutdoorGeometryRecord["entity_type"]) ?? existingGeom?.entity_type ?? "building",
          entity_id: (proposed.entity_id as string | null) ?? existingGeom?.entity_id ?? null,
          label: (proposed.label as string | null) ?? existingGeom?.label ?? null,
          category: (proposed.category as string | null) ?? existingGeom?.category ?? null,
          ...(geomToPublish ? { geom: JSON.stringify(geomToPublish) } : {}),
          publish_status: "PUBLISHED",
          origin_kind: "published_app",
          archived_at: null,
          updated_by: actor.user_id,
        })
        .eq("geometry_id", change.entity_id)
        .select()
        .single();
      if (geomErr) throw new Error(geomErr.message);

      const nextVer = await this.nextEntityVersionNumber(sb, "outdoor_geometry", change.entity_id);
      const { error: verErr } = await sb.from("record_versions").insert({
        entity_type: "outdoor_geometry",
        entity_id: change.entity_id,
        version_number: nextVer,
        snapshot: { ...(updatedGeom ?? proposed), geometry: geomToPublish },
        geometry_snapshot: geomToPublish,
        change_id: changeId,
        published_by: actor.user_id,
        published_by_email: actor.email,
      });
      if (verErr) throw new Error(verErr.message);
    }

    if (nextStatus === "PUBLISHED" && change.entity_type === "entrance") {
      const p = change.proposed_data as Record<string, unknown>;
      const coords = Array.isArray(p.coordinates) ? p.coordinates : null;
      const { error: entErr } = await sb.from("entrances").upsert(
        {
          entrance_id: change.entity_id,
          building_id: (p.building_id as string | null) ?? null,
          floor_id: (p.floor_id as string | null) ?? null,
          name: (p.name as string) ?? "Campus Entrance",
          entrance_type: (p.entrance_type as string) ?? "main",
          is_accessible: typeof p.is_accessible === "boolean" ? p.is_accessible : true,
          ...(coords
            ? { geom: JSON.stringify({ type: "Point", coordinates: coords }) }
            : {}),
          osm_source_id: (p.osm_source_id as string | null) ?? null,
          verification_status: (p.verification_status as string) ?? "UNVERIFIED",
          source_ids: Array.isArray(p.source_ids) ? p.source_ids : [],
          publish_status: "PUBLISHED",
          archived_at: null,
          updated_by: actor.user_id,
        },
        { onConflict: "entrance_id" }
      );
      if (entErr) throw new Error(entErr.message);

      const nextVer = await this.nextEntityVersionNumber(sb, "entrance", change.entity_id);
      const { error: verErr } = await sb.from("record_versions").insert({
        entity_type: "entrance",
        entity_id: change.entity_id,
        version_number: nextVer,
        snapshot: p,
        geometry_snapshot: coords ? { type: "Point", coordinates: coords } : null,
        change_id: changeId,
        published_by: actor.user_id,
        published_by_email: actor.email,
      });
      if (verErr) throw new Error(verErr.message);
    }

    if (nextStatus === "PUBLISHED" && change.entity_type === "map_label") {
      const p = change.proposed_data as Record<string, unknown>;
      const coordSpace = (p.coordinate_space as string) === "floor_local" ? "floor_local" : "geographic";
      const { error: lblErr } = await sb.from("map_labels").upsert(
        {
          label_id: change.entity_id,
          entity_type: p.entity_type ?? "building",
          entity_id: p.entity_id ?? null,
          building_id: p.building_id ?? null,
          floor_id: p.floor_id ?? null,
          coordinate_space: coordSpace,
          lng: coordSpace === "geographic" ? p.lng ?? null : null,
          lat: coordSpace === "geographic" ? p.lat ?? null : null,
          local_x: coordSpace === "floor_local" ? p.local_x ?? null : null,
          local_y: coordSpace === "floor_local" ? p.local_y ?? null : null,
          label_text: p.label_text,
          label_code: p.label_code ?? null,
          show_name: p.show_name !== false,
          show_code: Boolean(p.show_code),
          font_size: Number(p.font_size ?? 12),
          text_color: (p.text_color as string) ?? "#0f172a",
          bg_color: (p.bg_color as string) ?? "#ffffff",
          outline_color: (p.outline_color as string) ?? "#cbd5e1",
          priority: Number(p.priority ?? 50),
          min_zoom: Number(p.min_zoom ?? 14.5),
          max_zoom: Number(p.max_zoom ?? 22),
          is_visible: p.is_visible !== false,
          verification_status: p.verification_status ?? "UNVERIFIED",
          publish_status: "PUBLISHED",
          archived_at: null,
          updated_by: actor.user_id,
        },
        { onConflict: "label_id" }
      );
      if (lblErr) {
        if (isMissingLabelsTableError(lblErr)) {
          throw new Error(
            "Map Labels table (public.map_labels) is not created yet. Run supabase/migrations/007_map_labels.sql in Supabase SQL Editor first."
          );
        }
        throw new Error(lblErr.message);
      }

      const nextVer = await this.nextEntityVersionNumber(sb, "map_label", change.entity_id);
      const { error: verErr } = await sb.from("record_versions").insert({
        entity_type: "map_label",
        entity_id: change.entity_id,
        version_number: nextVer,
        snapshot: { ...p, publish_status: "PUBLISHED" },
        geometry_snapshot:
          coordSpace === "geographic" && typeof p.lng === "number" && typeof p.lat === "number"
            ? { type: "Point", coordinates: [p.lng, p.lat] }
            : null,
        change_id: changeId,
        published_by: actor.user_id,
        published_by_email: actor.email,
      });
      if (verErr) throw new Error(verErr.message);
    }

    if (nextStatus === "PUBLISHED" && change.entity_type === "facility") {
      const p = change.proposed_data as Record<string, unknown>;
      await sb.from("facilities").upsert(
        {
          poi_id: change.entity_id,
          name: p.name,
          facility_type: p.facility_type ?? "Facility",
          building_id: p.building_id ?? null,
          geom: Array.isArray(p.coordinates)
            ? JSON.stringify({ type: "Point", coordinates: p.coordinates })
            : null,
          opening_hours: p.opening_hours ?? null,
          verification_status: p.verification_status ?? "UNVERIFIED",
          source_ids: p.source_ids ?? [],
          notes: p.notes ?? null,
          publish_status: "PUBLISHED",
          archived_at: null,
        },
        { onConflict: "poi_id" }
      );
    }

    if (nextStatus === "PUBLISHED" && change.entity_type === "department") {
      const p = change.proposed_data as Record<string, unknown>;
      await sb.from("departments").upsert(
        {
          department_id: change.entity_id,
          name: p.name,
          dept_type: p.dept_type ?? "Academic",
          building_id: p.building_id ?? null,
          floor_label: p.floor_label ?? null,
          hod_office_room: p.hod_office_room ?? null,
          dept_office_room: p.dept_office_room ?? null,
          official_url: p.official_url ?? null,
          verification_status: p.verification_status ?? "UNVERIFIED",
          source_ids: p.source_ids ?? [],
          notes: p.notes ?? null,
          publish_status: "PUBLISHED",
          archived_at: null,
        },
        { onConflict: "department_id" }
      );
    }

    if (nextStatus === "PUBLISHED" && change.entity_type === "hostel") {
      const p = change.proposed_data as Record<string, unknown>;
      await sb.from("hostels").upsert(
        {
          hostel_id: change.entity_id,
          hostel_number: p.hostel_number ?? change.entity_id,
          official_name: p.official_name ?? null,
          gender: p.gender ?? "Unknown",
          building_id: p.building_id ?? null,
          room_data_status: p.room_data_status ?? null,
          allocation_historical: p.allocation_historical ?? null,
          verification_status: p.verification_status ?? "UNVERIFIED",
          source_ids: p.source_ids ?? [],
          notes: p.notes ?? null,
          publish_status: "PUBLISHED",
          archived_at: null,
        },
        { onConflict: "hostel_id" }
      );
    }

    await this.writeAudit({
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
              : "UPDATE",
      previousValues: { status: change.status },
      newValues: { status: nextStatus, review_comment: reviewComment ?? null },
      reviewStatus: action,
      publishStatus: nextStatus,
    });
    return updated;
  }

  async restoreVersion(actor: AdminProfile, versionId: string) {
    const snapshot = await this.fetchFullAdminSnapshot(actor);
    assertPermission(actor, "restore_version", snapshot.settings);
    const ver = snapshot.versions.find((v) => v.version_id === versionId);
    if (!ver) throw new Error("Version not found.");
    const sb = await this.getClient();

    if (ver.entity_type === "building") {
      const snap = ver.snapshot as Record<string, unknown>;
      const cur = snapshot.buildings.find((b) => b.building_id === ver.entity_id);
      const nextVer = (cur?.version_num ?? ver.version_number) + 1;
      const { error } = await sb.from("buildings").upsert(
        {
          building_id: ver.entity_id,
          campus_id: "MANIT-001",
          name: snap.name,
          common_name: snap.common_name ?? null,
          category: snap.category ?? "Other",
          description: snap.description ?? null,
          floors_declared: snap.floors_declared ?? null,
          floors_status: snap.floors_status ?? "NOT_FOUND",
          verification_status: snap.verification_status ?? "UNVERIFIED",
          publish_status: "PUBLISHED",
          version_num: nextVer,
          archived_at: null,
        },
        { onConflict: "building_id" }
      );
      if (error) throw new Error(error.message);

      await sb.from("record_versions").insert({
        entity_type: "building",
        entity_id: ver.entity_id,
        version_number: nextVer,
        snapshot: snap,
        published_by: actor.user_id,
        published_by_email: actor.email,
      });

      await this.writeAudit({
        actor,
        entityType: "building",
        entityId: ver.entity_id,
        action: "RESTORE",
        previousValues: cur ? { ...cur } : null,
        newValues: { ...snap, restored_from_version: ver.version_number },
        publishStatus: "PUBLISHED",
      });
    } else if (ver.entity_type === "outdoor_geometry") {
      const snap = ver.snapshot as Record<string, unknown>;
      const cur = snapshot.outdoorGeometries.find((g) => g.geometry_id === ver.entity_id);
      if (cur) assertOsmOriginalProtected(cur.origin_kind);
      const geom = (ver.geometry_snapshot ?? snap.geometry ?? snap.geom) as GeoJsonGeometry | undefined;
      if (!geom) {
        throw new Error("Geometry version snapshot does not contain GeoJSON geometry.");
      }
      const gCheck = validateOutdoorGeoJson(geom);
      if (!gCheck.valid) {
        throw new Error(`Cannot restore invalid geometry version: ${gCheck.errors.join("; ")}`);
      }

      const nextVer = await this.nextEntityVersionNumber(sb, "outdoor_geometry", ver.entity_id);
      const { data: restoredRow, error } = await sb
        .from("outdoor_geometries")
        .upsert(
          {
            geometry_id: ver.entity_id,
            entity_type:
              (snap.entity_type as OutdoorGeometryRecord["entity_type"]) ??
              cur?.entity_type ??
              "building",
            entity_id: (snap.entity_id as string | null) ?? cur?.entity_id ?? null,
            origin_kind: "published_app",
            osm_id: (snap.osm_id as string | null) ?? cur?.osm_id ?? null,
            label: (snap.label as string | null) ?? cur?.label ?? null,
            category: (snap.category as string | null) ?? cur?.category ?? null,
            is_inside_campus: snap.is_inside_campus !== false,
            source_geometry_id:
              (snap.source_geometry_id as string | null) ?? cur?.source_geometry_id ?? null,
            geom: JSON.stringify(geom),
            publish_status: "PUBLISHED",
            archived_at: null,
            updated_by: actor.user_id,
          },
          { onConflict: "geometry_id" }
        )
        .select()
        .single();
      if (error) throw new Error(error.message);

      const { error: verErr } = await sb.from("record_versions").insert({
        entity_type: "outdoor_geometry",
        entity_id: ver.entity_id,
        version_number: nextVer,
        snapshot: { ...(restoredRow ?? snap), geometry: geom, publish_status: "PUBLISHED" },
        geometry_snapshot: geom,
        published_by: actor.user_id,
        published_by_email: actor.email,
      });
      if (verErr) throw new Error(verErr.message);

      await this.writeAudit({
        actor,
        entityType: "outdoor_geometry",
        entityId: ver.entity_id,
        action: "RESTORE",
        previousValues: cur ? { ...cur } : null,
        newValues: { ...snap, restored_from_version: ver.version_number },
        publishStatus: "PUBLISHED",
      });
    } else if (ver.entity_type === "entrance") {
      const snap = ver.snapshot as Record<string, unknown>;
      const cur = snapshot.entrances.find((e) => e.entrance_id === ver.entity_id);
      const coords = Array.isArray(snap.coordinates)
        ? snap.coordinates
        : Array.isArray((ver.geometry_snapshot as { coordinates?: unknown } | null)?.coordinates)
          ? (ver.geometry_snapshot as { coordinates: [number, number] }).coordinates
          : cur?.coordinates;
      if (!coords) throw new Error("Entrance version snapshot is missing coordinates.");

      const nextVer = await this.nextEntityVersionNumber(sb, "entrance", ver.entity_id);
      const { error } = await sb.from("entrances").upsert(
        {
          entrance_id: ver.entity_id,
          building_id: (snap.building_id as string | null) ?? null,
          floor_id: (snap.floor_id as string | null) ?? null,
          name: (snap.name as string) ?? cur?.name ?? "Campus Entrance",
          entrance_type: (snap.entrance_type as string) ?? cur?.entrance_type ?? "main",
          is_accessible: typeof snap.is_accessible === "boolean" ? snap.is_accessible : true,
          geom: JSON.stringify({ type: "Point", coordinates: coords }),
          osm_source_id: (snap.osm_source_id as string | null) ?? null,
          verification_status: (snap.verification_status as string) ?? "UNVERIFIED",
          source_ids: Array.isArray(snap.source_ids) ? snap.source_ids : [],
          publish_status: "PUBLISHED",
          archived_at: null,
          updated_by: actor.user_id,
        },
        { onConflict: "entrance_id" }
      );
      if (error) throw new Error(error.message);

      const { error: verErr } = await sb.from("record_versions").insert({
        entity_type: "entrance",
        entity_id: ver.entity_id,
        version_number: nextVer,
        snapshot: { ...snap, coordinates: coords, publish_status: "PUBLISHED" },
        geometry_snapshot: { type: "Point", coordinates: coords },
        published_by: actor.user_id,
        published_by_email: actor.email,
      });
      if (verErr) throw new Error(verErr.message);

      await this.writeAudit({
        actor,
        entityType: "entrance",
        entityId: ver.entity_id,
        action: "RESTORE",
        previousValues: cur ? { ...cur } : null,
        newValues: { ...snap, restored_from_version: ver.version_number },
        publishStatus: "PUBLISHED",
      });
    } else if (ver.entity_type === "map_label") {
      const snap = ver.snapshot as Record<string, unknown>;
      const cur = (snapshot.mapLabels ?? []).find((l) => l.label_id === ver.entity_id);
      const coordSpace = snap.coordinate_space === "floor_local" ? "floor_local" : "geographic";
      const nextVer = await this.nextEntityVersionNumber(sb, "map_label", ver.entity_id);

      const { error } = await sb.from("map_labels").upsert(
        {
          label_id: ver.entity_id,
          entity_type: snap.entity_type ?? cur?.entity_type ?? "building",
          entity_id: snap.entity_id ?? null,
          building_id: snap.building_id ?? null,
          floor_id: snap.floor_id ?? null,
          coordinate_space: coordSpace,
          lng: coordSpace === "geographic" ? snap.lng ?? null : null,
          lat: coordSpace === "geographic" ? snap.lat ?? null : null,
          local_x: coordSpace === "floor_local" ? snap.local_x ?? null : null,
          local_y: coordSpace === "floor_local" ? snap.local_y ?? null : null,
          label_text: snap.label_text ?? cur?.label_text ?? "Campus Label",
          label_code: snap.label_code ?? null,
          show_name: snap.show_name !== false,
          show_code: Boolean(snap.show_code),
          font_size: Number(snap.font_size ?? 12),
          text_color: (snap.text_color as string) ?? "#0f172a",
          bg_color: (snap.bg_color as string) ?? "#ffffff",
          outline_color: (snap.outline_color as string) ?? "#cbd5e1",
          priority: Number(snap.priority ?? 50),
          min_zoom: Number(snap.min_zoom ?? 14.5),
          max_zoom: Number(snap.max_zoom ?? 22),
          is_visible: snap.is_visible !== false,
          verification_status: snap.verification_status ?? "UNVERIFIED",
          publish_status: "PUBLISHED",
          archived_at: null,
          updated_by: actor.user_id,
        },
        { onConflict: "label_id" }
      );
      if (error) {
        if (isMissingLabelsTableError(error)) {
          throw new Error(
            "Map Labels table (public.map_labels) is not created yet. Run supabase/migrations/007_map_labels.sql in Supabase SQL Editor first."
          );
        }
        throw new Error(error.message);
      }

      const { error: verErr } = await sb.from("record_versions").insert({
        entity_type: "map_label",
        entity_id: ver.entity_id,
        version_number: nextVer,
        snapshot: { ...snap, publish_status: "PUBLISHED" },
        geometry_snapshot:
          coordSpace === "geographic" &&
          typeof snap.lng === "number" &&
          typeof snap.lat === "number"
            ? { type: "Point", coordinates: [snap.lng, snap.lat] }
            : null,
        published_by: actor.user_id,
        published_by_email: actor.email,
      });
      if (verErr) throw new Error(verErr.message);

      await this.writeAudit({
        actor,
        entityType: "map_label",
        entityId: ver.entity_id,
        action: "RESTORE",
        previousValues: cur ? { ...cur } : null,
        newValues: { ...snap, restored_from_version: ver.version_number },
        publishStatus: "PUBLISHED",
      });
    }
    return ver;
  }

  async saveMapLabel(
    actor: AdminProfile,
    rawInput: unknown,
    mode: "DRAFT" | "SUBMIT_REVIEW" | "PUBLISH"
  ): Promise<ManagedMapLabel> {
    const snapshot = await this.fetchFullAdminSnapshot(actor);
    assertPermission(actor, "edit_draft", snapshot.settings);
    if (mode === "PUBLISH") assertPermission(actor, "publish_direct", snapshot.settings);
    const parsed = MapLabelInputSchema.parse(rawInput);

    if (parsed.building_id) {
      const bld = snapshot.buildings.find(
        (b) => b.building_id === parsed.building_id && !b.archived_at
      );
      if (!bld) {
        throw new Error(`Foreign key error: building '${parsed.building_id}' does not exist.`);
      }
    }
    if (parsed.floor_id) {
      const flr = snapshot.floors.find(
        (f) => f.floor_id === parsed.floor_id && !f.archived_at
      );
      if (!flr) {
        throw new Error(`Foreign key error: floor '${parsed.floor_id}' does not exist.`);
      }
    }

    const sb = await this.getClient();
    const labelId = parsed.label_id ?? crypto.randomUUID();
    const prevLabel = (snapshot.mapLabels ?? []).find((l) => l.label_id === labelId) ?? null;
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

    const shouldWriteLive =
      !prevLabel || prevLabel.publish_status !== "PUBLISHED" || mode === "PUBLISH";

    if (shouldWriteLive) {
      const { error } = await sb.from("map_labels").upsert(
        {
          label_id: labelId,
          entity_type: record.entity_type,
          entity_id: record.entity_id,
          building_id: record.building_id,
          floor_id: record.floor_id,
          coordinate_space: record.coordinate_space,
          lng: record.lng,
          lat: record.lat,
          local_x: record.local_x,
          local_y: record.local_y,
          label_text: record.label_text,
          label_code: record.label_code,
          show_name: record.show_name,
          show_code: record.show_code,
          font_size: record.font_size,
          text_color: record.text_color,
          bg_color: record.bg_color,
          outline_color: record.outline_color,
          priority: record.priority,
          min_zoom: record.min_zoom,
          max_zoom: record.max_zoom,
          is_visible: record.is_visible,
          verification_status: record.verification_status,
          publish_status: status,
          archived_at: null,
          updated_by: actor.user_id,
        },
        { onConflict: "label_id" }
      );
      if (error) {
        if (isMissingLabelsTableError(error)) {
          throw new Error(
            "Map Labels table (public.map_labels) is not created yet. Run supabase/migrations/007_map_labels.sql in Supabase SQL Editor first."
          );
        }
        throw new Error(error.message);
      }
    }

    const geomSnapshot =
      record.coordinate_space === "geographic" &&
      typeof record.lng === "number" &&
      typeof record.lat === "number"
        ? ({ type: "Point", coordinates: [record.lng, record.lat] } as GeoJsonGeometry)
        : null;

    const { data: changeRow } = await sb
      .from("data_changes")
      .insert({
        entity_type: "map_label",
        entity_id: labelId,
        operation: prevLabel ? "UPDATE" : "CREATE",
        status,
        summary: `${prevLabel ? "Update" : "Create"} label "${record.label_text}" (${record.entity_type})`,
        previous_data: prevLabel ? { ...prevLabel } : null,
        proposed_data: { ...record },
        geometry_geojson: geomSnapshot,
        submitted_by: actor.user_id,
        submitted_by_email: actor.email,
        published_by: mode === "PUBLISH" ? actor.user_id : null,
        published_at: mode === "PUBLISH" ? now : null,
      })
      .select("change_id")
      .single();

    if (mode === "PUBLISH") {
      const nextVer = await this.nextEntityVersionNumber(sb, "map_label", labelId);
      const { error: verErr } = await sb.from("record_versions").insert({
        entity_type: "map_label",
        entity_id: labelId,
        version_number: nextVer,
        snapshot: { ...record },
        geometry_snapshot: geomSnapshot,
        change_id: changeRow?.change_id ?? null,
        published_by: actor.user_id,
        published_by_email: actor.email,
      });
      if (verErr) throw new Error(verErr.message);
    }

    await this.writeAudit({
      actor,
      entityType: "map_label",
      entityId: labelId,
      action: mode === "PUBLISH" ? "PUBLISH" : prevLabel ? "UPDATE" : "CREATE",
      previousValues: prevLabel ? { ...prevLabel } : null,
      newValues: { ...record },
      publishStatus: status,
    });
    return record;
  }

  async archiveOrRestoreMapLabel(
    actor: AdminProfile,
    labelId: string,
    operation: "ARCHIVE" | "RESTORE"
  ): Promise<{ label_id: string; publish_status: PublishStatus }> {
    const snapshot = await this.fetchFullAdminSnapshot(actor);
    assertPermission(actor, "archive_restore", snapshot.settings);
    const sb = await this.getClient();
    const isArchive = operation === "ARCHIVE";
    const nextStatus: PublishStatus = isArchive ? "ARCHIVED" : "DRAFT";

    const { error } = await sb
      .from("map_labels")
      .update({
        publish_status: nextStatus,
        archived_at: isArchive ? new Date().toISOString() : null,
        updated_by: actor.user_id,
      })
      .eq("label_id", labelId);

    if (error) {
      if (isMissingLabelsTableError(error)) {
        throw new Error(
          "Map Labels table (public.map_labels) is not created yet. Run supabase/migrations/007_map_labels.sql in Supabase SQL Editor first."
        );
      }
      throw new Error(error.message);
    }

    await this.writeAudit({
      actor,
      entityType: "map_label",
      entityId: labelId,
      action: operation,
      previousValues: null,
      newValues: { publish_status: nextStatus },
      publishStatus: nextStatus,
    });
    return { label_id: labelId, publish_status: nextStatus };
  }

  async commitImportBundle(actor: AdminProfile, bundle: ParsedImportBundle) {
    assertPermission(actor, "import_data");
    const hasErrors =
      bundle.issues.some((i) => i.severity === "error") ||
      bundle.missingRelationships.some((m) => m.severity === "error");
    if (hasErrors) {
      throw new Error("Resolve validation and missing relationship errors before importing.");
    }

    let importedCount = 0;
    const dupB = new Set(bundle.duplicates.map((d) => d.recordId));

    for (const b of bundle.buildings) {
      if (dupB.has(b.building_id)) continue;
      await this.saveBuilding(actor, b, "DRAFT");
      importedCount += 1;
    }
    for (const d of bundle.departments) {
      if (dupB.has(d.department_id)) continue;
      await this.saveEntity(actor, "department", d, "DRAFT");
      importedCount += 1;
    }
    for (const f of bundle.floors) {
      if (dupB.has(f.floor_id)) continue;
      await this.saveEntity(actor, "floor", f, "DRAFT");
      importedCount += 1;
    }
    for (const r of bundle.rooms) {
      if (dupB.has(r.room_id)) continue;
      await this.saveEntity(actor, "room", r, "DRAFT");
      importedCount += 1;
    }
    for (const g of bundle.geometries) {
      await this.saveOutdoorGeometry(actor, {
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

    await this.writeAudit({
      actor,
      entityType: "building",
      entityId: bundle.fileName,
      action: "IMPORT",
      previousValues: null,
      newValues: { fileName: bundle.fileName, importedCount },
      publishStatus: "DRAFT",
    });

    return { importedCount, skippedDuplicates: bundle.duplicates.length };
  }

  async updateSettings(actor: AdminProfile, patch: Partial<SystemSettingsState>) {
    assertPermission(actor, "manage_settings");
    const sb = await this.getClient();
    for (const [key, val] of Object.entries(patch)) {
      const { error } = await sb.from("system_settings").upsert(
        {
          setting_key: key,
          setting_value: val,
          updated_by: actor.user_id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "setting_key" }
      );
      if (error) throw new Error(error.message);
    }
    await this.writeAudit({
      actor,
      entityType: "system_settings",
      entityId: "system_settings",
      action: "SETTINGS_CHANGE",
      previousValues: null,
      newValues: patch,
    });
  }

  async manageAdminUser(
    actor: AdminProfile,
    input: {
      action: "CREATE" | "UPDATE_ROLE";
      email?: string;
      display_name?: string;
      user_id?: string;
      role: AdminRole;
      can_publish_directly: boolean;
      is_active: boolean;
    }
  ) {
    assertPermission(actor, "manage_users");
    const sb = await this.getClient();

    if (input.action === "CREATE") {
      if (!input.email) throw new Error("Email is required.");
      const serviceClient = createSupabaseServiceClient();
      const { data: invited, error: invErr } =
        await serviceClient.auth.admin.inviteUserByEmail(input.email, {
          data: { display_name: input.display_name ?? input.email },
        });
      if (invErr || !invited.user) {
        throw new Error(invErr?.message ?? "Failed to invite administrator.");
      }

      const { error: profErr } = await serviceClient.from("admin_profiles").upsert({
        user_id: invited.user.id,
        email: input.email,
        display_name: input.display_name ?? input.email,
        role: input.role,
        can_publish_directly: input.can_publish_directly,
        is_active: input.is_active,
        created_by: actor.user_id,
      });
      if (profErr) throw new Error(profErr.message);

      await this.writeAudit({
        actor,
        entityType: "admin_profile",
        entityId: invited.user.id,
        action: "ROLE_CHANGE",
        previousValues: null,
        newValues: { email: input.email, role: input.role },
      });
      return invited.user;
    }

    if (!input.user_id) throw new Error("user_id is required.");
    const { error } = await sb
      .from("admin_profiles")
      .update({
        role: input.role,
        can_publish_directly: input.can_publish_directly,
        is_active: input.is_active,
        updated_at: new Date().toISOString(),
      })
      .eq("user_id", input.user_id);
    if (error) throw new Error(error.message);

    await this.writeAudit({
      actor,
      entityType: "admin_profile",
      entityId: input.user_id,
      action: "ROLE_CHANGE",
      previousValues: null,
      newValues: { role: input.role, is_active: input.is_active },
    });
    return { user_id: input.user_id, role: input.role };
  }

  // ---- CAMPUS DATA DISCOVERY PIPELINE ----

  async fetchDiscoveryData(actor: AdminProfile): Promise<{
    migrationRequired: boolean;
    notice?: string;
    sources: DiscoverySourceRecord[];
    candidates: DiscoveryCandidateRecord[];
  }> {
    assertPermission(actor, "view_discovery");
    const sb = await this.getClient();

    const [srcRes, candRes] = await Promise.all([
      sb.from("discovery_sources").select("*").order("created_at", { ascending: false }),
      sb.from("discovery_candidates").select("*").order("retrieved_at", { ascending: false }),
    ]);

    const err = srcRes.error || candRes.error;
    if (err) {
      const isMissingTable =
        err.message.includes("does not exist") ||
        err.message.includes("Could not find the table") ||
        err.code === "42P01" ||
        err.code === "PGRST205";

      if (isMissingTable) {
        const bundlePath = path.join(process.cwd(), "data", "processed", "discovery_bundle.json");
        if (fs.existsSync(bundlePath)) {
          const parsed = JSON.parse(fs.readFileSync(bundlePath, "utf-8")) as {
            sources?: DiscoverySourceRecord[];
            candidates?: DiscoveryCandidateRecord[];
          };
          return {
            migrationRequired: true,
            notice:
              "Migration 006_discovery_pipeline.sql has not been executed in Supabase yet. Previewing read-only staged leads from data/processed/discovery_bundle.json until migration 006 is applied.",
            sources: parsed.sources ?? [],
            candidates: parsed.candidates ?? [],
          };
        }
        return {
          migrationRequired: true,
          notice:
            "Migration 006_discovery_pipeline.sql has not been executed in Supabase yet.",
          sources: [],
          candidates: [],
        };
      }
      throw new Error(`Failed to fetch discovery tables: ${err.message}`);
    }

    const candidates: DiscoveryCandidateRecord[] = (candRes.data ?? []).map((row) => ({
      candidate_id: row.candidate_id,
      discovery_source_id: row.discovery_source_id,
      source_record_key: row.source_record_key,
      source_url: row.source_url,
      retrieved_at: row.retrieved_at,
      license_type: row.license_type,
      attribution_text: row.attribution_text,
      entity_type: row.entity_type,
      proposed_name: row.proposed_name,
      alternate_names: row.alternate_names ?? [],
      proposed_category: row.proposed_category,
      proposed_building_id: row.proposed_building_id,
      proposed_payload: (row.proposed_payload as Record<string, unknown>) ?? {},
      evidence_summary: row.evidence_summary,
      raw_excerpt: row.raw_excerpt,
      proposed_geom: (row.proposed_geom as GeoJsonGeometry | null) ?? null,
      centroid_lng: row.centroid_lng ?? null,
      centroid_lat: row.centroid_lat ?? null,
      matched_entity_type: row.matched_entity_type,
      matched_entity_id: row.matched_entity_id,
      match_method: row.match_method,
      duplicate_of_candidate_id: row.duplicate_of_candidate_id,
      conflict_flags: (row.conflict_flags as DiscoveryConflictFlag[]) ?? [],
      confidence: row.confidence,
      proposed_verification_status: row.proposed_verification_status,
      decision_status: row.decision_status,
      decision_action: row.decision_action,
      decision_note: row.decision_note,
      promoted_change_id: row.promoted_change_id,
      reviewed_by: row.reviewed_by,
      reviewed_by_email: row.reviewed_by_email,
      reviewed_at: row.reviewed_at,
      created_at: row.created_at,
      updated_at: row.updated_at,
    }));

    return {
      migrationRequired: false,
      sources: (srcRes.data ?? []) as DiscoverySourceRecord[],
      candidates,
    };
  }

  async stageDiscoveryBundle(
    actor: AdminProfile,
    rawSources: unknown[],
    rawCandidates: unknown[]
  ) {
    const snapshot = await this.fetchFullAdminSnapshot(actor);
    assertPermission(actor, "stage_discovery", snapshot.settings);
    const existing = await this.fetchDiscoveryData(actor);
    if (existing.migrationRequired) {
      throw new Error(
        "Apply supabase/migrations/006_discovery_pipeline.sql in Supabase SQL Editor before saving discovery records."
      );
    }

    const sb = await this.getClient();
    let sourcesAdded = 0;

    for (const rawSrc of rawSources) {
      const s = DiscoverySourceInputSchema.parse(rawSrc);
      const alreadyExists = existing.sources.some(
        (ex) => ex.discovery_source_id === s.discovery_source_id
      );
      if (!alreadyExists) {
        const { error } = await sb.from("discovery_sources").insert({
          discovery_source_id: s.discovery_source_id,
          source_kind: s.source_kind,
          title: s.title,
          organization: s.organization ?? null,
          source_url: s.source_url ?? null,
          license_type: s.license_type,
          attribution_text: s.attribution_text ?? null,
          robots_policy: s.robots_policy,
          last_retrieved_at: s.last_retrieved_at ?? new Date().toISOString(),
          retrieval_notes: s.retrieval_notes ?? null,
          is_active: s.is_active,
          created_by: actor.user_id,
          updated_by: actor.user_id,
        });
        if (error) throw new Error(error.message);
        sourcesAdded += 1;
      }
    }

    const pool = [...existing.candidates];
    let candidatesStaged = 0;
    let duplicatesDetected = 0;
    let conflictsDetected = 0;

    for (const rawCand of rawCandidates) {
      const ev = evaluateDiscoveryCandidate(rawCand, snapshot, pool);
      const alreadyInDb = pool.some((p) => p.candidate_id === ev.candidate_id);
      if (alreadyInDb) continue;

      if (ev.proposed_geom) {
        const gCheck = validateOutdoorGeoJson(ev.proposed_geom);
        if (!gCheck.valid) continue;
      }

      const { error } = await sb.from("discovery_candidates").insert({
        candidate_id: ev.candidate_id,
        discovery_source_id: ev.discovery_source_id,
        source_record_key: ev.source_record_key,
        source_url: ev.source_url,
        retrieved_at: ev.retrieved_at,
        license_type: ev.license_type,
        attribution_text: ev.attribution_text,
        entity_type: ev.entity_type,
        proposed_name: ev.proposed_name,
        alternate_names: ev.alternate_names,
        proposed_category: ev.proposed_category,
        proposed_building_id: ev.proposed_building_id,
        proposed_payload: ev.proposed_payload,
        evidence_summary: ev.evidence_summary,
        raw_excerpt: ev.raw_excerpt,
        proposed_geom: ev.proposed_geom ? JSON.stringify(ev.proposed_geom) : null,
        centroid_lng: ev.centroid_lng,
        centroid_lat: ev.centroid_lat,
        matched_entity_type: ev.matched_entity_type,
        matched_entity_id: ev.matched_entity_id,
        match_method: ev.match_method,
        duplicate_of_candidate_id: ev.duplicate_of_candidate_id,
        conflict_flags: ev.conflict_flags,
        confidence: ev.confidence,
        proposed_verification_status: ev.proposed_verification_status,
        decision_status: ev.decision_status,
        created_by: actor.user_id,
      });
      if (error) throw new Error(error.message);

      pool.push(ev);
      candidatesStaged += 1;
      if (ev.duplicate_of_candidate_id) duplicatesDetected += 1;
      if (ev.conflict_flags.length > 0) conflictsDetected += 1;
    }

    await this.writeAudit({
      actor,
      entityType: "discovery_candidate",
      entityId: `batch:${candidatesStaged}`,
      action: "IMPORT",
      previousValues: null,
      newValues: { sourcesAdded, candidatesStaged, duplicatesDetected, conflictsDetected },
    });

    return { sourcesAdded, candidatesStaged, duplicatesDetected, conflictsDetected };
  }

  async decideDiscoveryCandidate(actor: AdminProfile, rawDecision: unknown) {
    const snapshot = await this.fetchFullAdminSnapshot(actor);
    assertPermission(actor, "approve_discovery", snapshot.settings);
    const input = DiscoveryDecisionInputSchema.parse(rawDecision);
    const discovery = await this.fetchDiscoveryData(actor);
    if (discovery.migrationRequired) {
      throw new Error(
        "Apply supabase/migrations/006_discovery_pipeline.sql in Supabase SQL Editor first."
      );
    }

    const cand = discovery.candidates.find((c) => c.candidate_id === input.candidateId);
    if (!cand) throw new Error(`Discovery candidate '${input.candidateId}' not found.`);

    const sb = await this.getClient();
    const now = new Date().toISOString();

    if (input.action === "REJECT" || input.action === "MARK_DUPLICATE") {
      const nextStatus = input.action === "MARK_DUPLICATE" ? "DUPLICATE" : "REJECTED";
      const { data: updated, error } = await sb
        .from("discovery_candidates")
        .update({
          decision_status: nextStatus,
          decision_action: input.action,
          decision_note: input.decisionNote ?? cand.decision_note,
          duplicate_of_candidate_id:
            input.action === "MARK_DUPLICATE"
              ? input.duplicateOfCandidateId ?? cand.duplicate_of_candidate_id
              : cand.duplicate_of_candidate_id,
          reviewed_by: actor.user_id,
          reviewed_by_email: actor.email,
          reviewed_at: now,
        })
        .eq("candidate_id", cand.candidate_id)
        .select()
        .single();
      if (error) throw new Error(error.message);

      await this.writeAudit({
        actor,
        entityType: "discovery_candidate",
        entityId: cand.candidate_id,
        action: input.action === "REJECT" ? "REJECT" : "UPDATE",
        previousValues: { decision_status: cand.decision_status },
        newValues: { decision_status: nextStatus, decision_note: input.decisionNote ?? null },
        reviewStatus: input.action,
      });

      return { candidate: updated, change: null };
    }

    if (cand.decision_status === "MERGED" || cand.decision_status === "CREATED_NEW") {
      throw new Error(`Discovery candidate '${cand.candidate_id}' is already promoted.`);
    }

    // Ensure discovery source is registered in `sources` for FK provenance traceability
    const srcMeta = discovery.sources.find(
      (s) => s.discovery_source_id === cand.discovery_source_id
    );
    await sb.from("sources").upsert(
      {
        source_id: cand.discovery_source_id,
        title: srcMeta?.title ?? cand.discovery_source_id,
        organization: srcMeta?.organization ?? null,
        url: cand.source_url,
        source_type: srcMeta?.source_kind ?? "discovery",
        source_date: cand.retrieved_at.slice(0, 10),
        reliability: cand.confidence,
        used_for: cand.evidence_summary,
      },
      { onConflict: "source_id", ignoreDuplicates: true }
    );

    if (input.action === "APPROVE_MERGE") {
      const targetId = input.targetEntityId || cand.matched_entity_id;
      if (!targetId) {
        throw new Error("Select a target record ID before merging.");
      }

      const existingB = snapshot.buildings.find((b) => b.building_id === targetId);
      const existingD = snapshot.departments.find((d) => d.department_id === targetId);
      const existingH = snapshot.hostels.find((h) => h.hostel_id === targetId);
      const existingF = snapshot.facilities.find((f) => f.poi_id === targetId);

      const verif =
        existingB?.verification_status ??
        existingD?.verification_status ??
        existingH?.verification_status ??
        existingF?.verification_status ??
        null;

      if (!existingB && !existingD && !existingH && !existingF) {
        throw new Error(`Target record '${targetId}' not found.`);
      }
      if (verif === "VERIFIED") {
        throw new Error(
          `Protected: cannot overwrite existing VERIFIED record '${targetId}'. Preserve verified data intact.`
        );
      }

      let entityTypeForChange: DataChangeRecord["entity_type"] = "building";
      let previousData: Record<string, unknown> = {};
      let proposedData: Record<string, unknown> = {};

      if (existingB) {
        entityTypeForChange = "building";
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
          source_ids: Array.from(new Set([...existingB.source_ids, cand.discovery_source_id])),
          notes: [existingB.notes, `[Discovery ${cand.candidate_id}] ${cand.evidence_summary}`]
            .filter(Boolean)
            .join(" | "),
        };
        // Stage alternate names safely as DRAFT building_aliases (never modifying published names)
        for (const al of mergedAliases) {
          if (!existingB.aliases.includes(al)) {
            await sb.from("building_aliases").upsert(
              {
                building_id: existingB.building_id,
                alias_name: al,
                alias_kind: "discovery",
                source_id: cand.discovery_source_id,
                publish_status: "DRAFT",
              },
              { onConflict: "building_id,alias_name", ignoreDuplicates: true }
            );
          }
        }
      } else if (existingH) {
        entityTypeForChange = "hostel";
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
        entityTypeForChange = "department";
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
        entityTypeForChange = "facility";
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

      if (cand.proposed_geom) {
        const gCheck = validateOutdoorGeoJson(cand.proposed_geom);
        if (!gCheck.valid) throw new Error(gCheck.errors.join("; "));
        await sb.from("outdoor_geometries").insert({
          entity_type: cand.entity_type === "entrance" ? "entrance" : "building",
          entity_id: targetId,
          origin_kind: "proposed_app",
          osm_id:
            typeof cand.proposed_payload.osm_id === "string"
              ? cand.proposed_payload.osm_id
              : null,
          label: cand.proposed_name,
          category: cand.proposed_category,
          is_inside_campus: true,
          geom: JSON.stringify(cand.proposed_geom),
          publish_status: "DRAFT",
          created_by: actor.user_id,
          updated_by: actor.user_id,
        });
      }

      const { data: changeRow, error: chgErr } = await sb
        .from("data_changes")
        .insert({
          entity_type: entityTypeForChange,
          entity_id: targetId,
          operation: cand.proposed_geom ? "GEOMETRY_EDIT" : "UPDATE",
          status: "DRAFT",
          summary: `Discovery merge (${cand.candidate_id}: ${cand.proposed_name} -> ${targetId})`,
          previous_data: previousData,
          proposed_data: proposedData,
          geometry_geojson: cand.proposed_geom,
          review_comment: input.decisionNote ?? `Source: ${cand.source_url}`,
          submitted_by: actor.user_id,
          submitted_by_email: actor.email,
          reviewed_by: actor.user_id,
          reviewed_by_email: actor.email,
          reviewed_at: now,
        })
        .select()
        .single();
      if (chgErr) throw new Error(chgErr.message);

      const { data: updatedCand, error: updErr } = await sb
        .from("discovery_candidates")
        .update({
          matched_entity_type: entityTypeForChange,
          matched_entity_id: targetId,
          match_method: cand.match_method === "unmatched" ? "manual_link" : cand.match_method,
          decision_status: "MERGED",
          decision_action: "APPROVE_MERGE",
          decision_note: input.decisionNote ?? cand.decision_note,
          promoted_change_id: changeRow.change_id,
          reviewed_by: actor.user_id,
          reviewed_by_email: actor.email,
          reviewed_at: now,
        })
        .eq("candidate_id", cand.candidate_id)
        .select()
        .single();
      if (updErr) throw new Error(updErr.message);

      await this.writeAudit({
        actor,
        entityType: "discovery_candidate",
        entityId: cand.candidate_id,
        action: "APPROVE",
        previousValues: { decision_status: cand.decision_status },
        newValues: {
          decision_status: "MERGED",
          target_entity_id: targetId,
          promoted_change_id: changeRow.change_id,
        },
        reviewStatus: "APPROVE_MERGE",
        publishStatus: "DRAFT",
      });

      return { candidate: updatedCand, change: changeRow };
    }

    // CREATE_NEW -> inserts as DRAFT only + logs data_changes (never directly PUBLISHED)
    const slug = cand.proposed_name
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 20);
    const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
    const newId =
      input.newRecordId ||
      `${
        cand.entity_type === "facility"
          ? "POI-DSC"
          : cand.entity_type === "entrance"
            ? "ENT-DSC"
            : cand.entity_type === "hostel"
              ? "H-DSC"
              : cand.entity_type === "department"
                ? "DEP-DSC"
                : "MANIT-DSC"
      }-${slug || "NEW"}-${suffix}`;

    let createdType: DataChangeRecord["entity_type"] = "building";
    let proposedData: Record<string, unknown> = {};

    if (cand.entity_type === "facility") {
      createdType = "facility";
      proposedData = {
        poi_id: newId,
        name: cand.proposed_name,
        facility_type: cand.proposed_category ?? "Facility",
        building_id: cand.proposed_building_id ?? null,
        coordinates:
          cand.centroid_lng !== null && cand.centroid_lat !== null
            ? [cand.centroid_lng, cand.centroid_lat]
            : null,
        verification_status: cand.proposed_verification_status,
        source_ids: [cand.discovery_source_id],
        notes: `[Discovery ${cand.candidate_id}] ${cand.evidence_summary}`,
      };
      const { error } = await sb.from("facilities").insert({
        poi_id: newId,
        name: cand.proposed_name,
        facility_type: cand.proposed_category ?? "Facility",
        building_id: cand.proposed_building_id ?? null,
        geom:
          cand.centroid_lng !== null && cand.centroid_lat !== null
            ? JSON.stringify({ type: "Point", coordinates: [cand.centroid_lng, cand.centroid_lat] })
            : null,
        verification_status: cand.proposed_verification_status,
        source_ids: [cand.discovery_source_id],
        notes: `[Discovery ${cand.candidate_id}] ${cand.evidence_summary}`,
        publish_status: "DRAFT",
        created_by: actor.user_id,
        updated_by: actor.user_id,
      });
      if (error) throw new Error(error.message);
    } else if (cand.entity_type === "entrance") {
      createdType = "entrance";
      if (cand.centroid_lng === null || cand.centroid_lat === null) {
        throw new Error("Entrance candidate requires valid coordinates.");
      }
      proposedData = {
        entrance_id: newId,
        name: cand.proposed_name,
        coordinates: [cand.centroid_lng, cand.centroid_lat],
      };
      const { error } = await sb.from("entrances").insert({
        entrance_id: newId,
        building_id: cand.proposed_building_id ?? null,
        name: cand.proposed_name,
        entrance_type: cand.proposed_category ?? "gate",
        geom: JSON.stringify({
          type: "Point",
          coordinates: [cand.centroid_lng, cand.centroid_lat],
        }),
        osm_source_id:
          typeof cand.proposed_payload.osm_id === "string"
            ? cand.proposed_payload.osm_id
            : null,
        verification_status: cand.proposed_verification_status,
        source_ids: [cand.discovery_source_id],
        publish_status: "DRAFT",
        created_by: actor.user_id,
        updated_by: actor.user_id,
      });
      if (error) throw new Error(error.message);
    } else {
      createdType = "building";
      proposedData = {
        building_id: newId,
        name: cand.proposed_name,
        common_name: cand.alternate_names[0] ?? null,
        category: cand.proposed_category ?? "Other",
        description: cand.evidence_summary,
        verification_status: cand.proposed_verification_status,
        osm_source_id:
          typeof cand.proposed_payload.osm_id === "string"
            ? cand.proposed_payload.osm_id
            : null,
        source_ids: [cand.discovery_source_id],
      };
      const { error } = await sb.from("buildings").insert({
        building_id: newId,
        campus_id: "MANIT-001",
        name: cand.proposed_name,
        common_name: cand.alternate_names[0] ?? null,
        category: cand.proposed_category ?? "Other",
        description: cand.evidence_summary,
        floors_declared:
          typeof cand.proposed_payload.levels === "string" ? cand.proposed_payload.levels : null,
        verification_status: cand.proposed_verification_status,
        osm_source_id:
          typeof cand.proposed_payload.osm_id === "string"
            ? cand.proposed_payload.osm_id
            : null,
        osm_match_status: cand.proposed_payload.osm_id ? "matched_osm_candidate" : "unmatched",
        mapping_note: `Discovery source: ${cand.source_url} (${cand.license_type})`,
        source_ids: [cand.discovery_source_id],
        notes: `[Discovery ${cand.candidate_id}] ${cand.evidence_summary}`,
        is_provisional: true,
        publish_status: "DRAFT",
        created_by: actor.user_id,
        updated_by: actor.user_id,
      });
      if (error) throw new Error(error.message);
    }

    if (cand.proposed_geom) {
      const gCheck = validateOutdoorGeoJson(cand.proposed_geom);
      if (!gCheck.valid) throw new Error(gCheck.errors.join("; "));
      await sb.from("outdoor_geometries").insert({
        entity_type: createdType === "entrance" ? "entrance" : "building",
        entity_id: newId,
        origin_kind: "proposed_app",
        osm_id:
          typeof cand.proposed_payload.osm_id === "string"
            ? cand.proposed_payload.osm_id
            : null,
        label: cand.proposed_name,
        category: cand.proposed_category,
        is_inside_campus: true,
        geom: JSON.stringify(cand.proposed_geom),
        publish_status: "DRAFT",
        created_by: actor.user_id,
        updated_by: actor.user_id,
      });
    }

    const { data: changeRow, error: chgErr } = await sb
      .from("data_changes")
      .insert({
        entity_type: createdType,
        entity_id: newId,
        operation: "CREATE",
        status: "DRAFT",
        summary: `Create DRAFT ${createdType} ${newId} from discovery ${cand.candidate_id}`,
        previous_data: null,
        proposed_data: proposedData,
        geometry_geojson: cand.proposed_geom,
        review_comment: input.decisionNote ?? `Source: ${cand.source_url}`,
        submitted_by: actor.user_id,
        submitted_by_email: actor.email,
        reviewed_by: actor.user_id,
        reviewed_by_email: actor.email,
        reviewed_at: now,
      })
      .select()
      .single();
    if (chgErr) throw new Error(chgErr.message);

    const { data: updatedCand, error: updErr } = await sb
      .from("discovery_candidates")
      .update({
        matched_entity_type: createdType,
        matched_entity_id: newId,
        decision_status: "CREATED_NEW",
        decision_action: "CREATE_NEW",
        decision_note: input.decisionNote ?? cand.decision_note,
        promoted_change_id: changeRow.change_id,
        reviewed_by: actor.user_id,
        reviewed_by_email: actor.email,
        reviewed_at: now,
      })
      .eq("candidate_id", cand.candidate_id)
      .select()
      .single();
    if (updErr) throw new Error(updErr.message);

    await this.writeAudit({
      actor,
      entityType: "discovery_candidate",
      entityId: cand.candidate_id,
      action: "APPROVE",
      previousValues: { decision_status: cand.decision_status },
      newValues: {
        decision_status: "CREATED_NEW",
        created_entity_id: newId,
        promoted_change_id: changeRow.change_id,
      },
      reviewStatus: "CREATE_NEW",
      publishStatus: "DRAFT",
    });

    return { candidate: updatedCand, change: changeRow };
  }
}
