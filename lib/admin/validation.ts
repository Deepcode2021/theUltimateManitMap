import { z } from "zod";
import type { ManagedBuilding, ManagedDepartment, ManagedFacility, ManagedFloor, ManagedHostel, ManagedRoom } from "./types";

export const PublishStatusSchema = z.enum([
  "DRAFT",
  "PENDING_REVIEW",
  "APPROVED",
  "PUBLISHED",
  "REJECTED",
  "ARCHIVED",
]);

export const VerificationStatusSchema = z.enum([
  "VERIFIED",
  "PARTIALLY_VERIFIED",
  "UNVERIFIED",
  "NOT_FOUND",
  "CONFLICTING",
]);

export const BuildingInputSchema = z.object({
  building_id: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{3,40}$/, "Building ID must be 3-40 alphanumeric, hyphen, or underscore characters."),
  name: z.string().trim().min(2, "Official building name is required."),
  common_name: z.string().trim().nullable().optional(),
  aliases: z.array(z.string().trim().min(1)).optional().default([]),
  category: z.string().trim().min(2, "Category is required."),
  description: z.string().trim().nullable().optional(),
  floors_declared: z.string().trim().nullable().optional(),
  floors_status: z.string().trim().default("NOT_FOUND"),
  verification_status: VerificationStatusSchema.default("UNVERIFIED"),
  osm_source_id: z.string().trim().nullable().optional(),
  osm_match_status: z.enum(["matched_osm_candidate", "review_needed", "unmatched"]).default("unmatched"),
  osm_match_reason: z.string().trim().nullable().optional(),
  mapping_note: z.string().trim().nullable().optional(),
  source_ids: z.array(z.string().trim()).optional().default([]),
  notes: z.string().trim().nullable().optional(),
  is_provisional: z.boolean().optional().default(false),
});

export const DepartmentInputSchema = z.object({
  department_id: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{3,32}$/, "Department ID must be 3-32 valid ID characters."),
  name: z.string().trim().min(2, "Department name is required."),
  dept_type: z.string().trim().min(2).default("Academic"),
  building_id: z.string().trim().nullable().optional(),
  floor_label: z.string().trim().nullable().optional(),
  hod_office_room: z.string().trim().nullable().optional(),
  dept_office_room: z.string().trim().nullable().optional(),
  official_url: z.string().trim().url("Must be a valid URL").nullable().optional().or(z.literal("")),
  verification_status: VerificationStatusSchema.default("UNVERIFIED"),
  source_ids: z.array(z.string().trim()).optional().default([]),
  notes: z.string().trim().nullable().optional(),
});

export const HostelInputSchema = z.object({
  hostel_id: z.string().trim().regex(/^[A-Za-z0-9_-]{2,20}$/, "Hostel ID is invalid."),
  hostel_number: z.string().trim().min(1, "Hostel number is required."),
  official_name: z.string().trim().nullable().optional(),
  gender: z.string().trim().min(1).default("Unknown"),
  building_id: z.string().trim().nullable().optional(),
  room_data_status: z.string().trim().nullable().optional(),
  allocation_historical: z.string().trim().nullable().optional(),
  verification_status: VerificationStatusSchema.default("UNVERIFIED"),
  source_ids: z.array(z.string().trim()).optional().default([]),
  notes: z.string().trim().nullable().optional(),
});

export const FloorInputSchema = z.object({
  floor_id: z.string().trim().regex(/^[A-Za-z0-9_-]{3,40}$/, "Floor ID is invalid."),
  building_id: z.string().trim().min(3, "Building ID is required."),
  floor_name: z.string().trim().min(1, "Floor name is required."),
  floor_number: z.number().int().nullable().optional(),
  floor_order: z.number().int().default(0),
  local_width: z.number().positive().max(20000).default(1000),
  local_height: z.number().positive().max(20000).default(700),
  floor_plan_path: z.string().trim().nullable().optional(),
  floor_plan_mime: z.string().trim().nullable().optional(),
  floor_plan_size_bytes: z.number().int().nonnegative().nullable().optional(),
  verification_status: VerificationStatusSchema.default("UNVERIFIED"),
  source_ids: z.array(z.string().trim()).optional().default([]),
  notes: z.string().trim().nullable().optional(),
});

export const RoomInputSchema = z.object({
  room_id: z.string().trim().regex(/^[A-Za-z0-9_-]{3,50}$/, "Room ID is invalid."),
  building_id: z.string().trim().min(3, "Building ID is required."),
  floor_id: z.string().trim().nullable().optional(),
  department_id: z.string().trim().nullable().optional(),
  room_number: z.string().trim().min(1, "Room number is required."),
  room_name: z.string().trim().nullable().optional(),
  room_type: z.string().trim().min(1).default("Room"),
  capacity: z.number().int().nonnegative().nullable().optional(),
  person_name: z.string().trim().nullable().optional(),
  evidence: z.string().trim().nullable().optional(),
  verification_status: VerificationStatusSchema.default("UNVERIFIED"),
  source_ids: z.array(z.string().trim()).optional().default([]),
  notes: z.string().trim().nullable().optional(),
});

export const FacilityInputSchema = z.object({
  poi_id: z.string().trim().regex(/^[A-Za-z0-9_-]{3,32}$/, "Facility ID is invalid."),
  name: z.string().trim().min(2, "Facility name is required."),
  facility_type: z.string().trim().min(2, "Facility type is required."),
  building_id: z.string().trim().nullable().optional(),
  entrance_id: z.string().trim().nullable().optional(),
  coordinates: z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]).nullable().optional(),
  opening_hours: z.string().trim().nullable().optional(),
  verification_status: VerificationStatusSchema.default("UNVERIFIED"),
  source_ids: z.array(z.string().trim()).optional().default([]),
  notes: z.string().trim().nullable().optional(),
});

export const EntranceInputSchema = z.object({
  entrance_id: z.string().trim().regex(/^[A-Za-z0-9_-]{3,48}$/, "Entrance ID must be 3-48 characters (letters, numbers, _, -)."),
  building_id: z.string().trim().nullable().optional(),
  floor_id: z.string().trim().nullable().optional(),
  name: z.string().trim().min(2, "Entrance name is required."),
  entrance_type: z.string().trim().min(2, "Entrance type is required.").default("main"),
  is_accessible: z.boolean().default(true),
  coordinates: z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]),
  osm_source_id: z.string().trim().nullable().optional(),
  verification_status: VerificationStatusSchema.default("UNVERIFIED"),
  source_ids: z.array(z.string().trim()).optional().default([]),
});

const COLOR_HEX_OR_CSS = /^#[0-9A-Fa-f]{3,8}$/;

export const MapLabelInputSchema = z
  .object({
    label_id: z.string().uuid("Label ID must be a valid UUID.").optional(),
    entity_type: z.enum([
      "building",
      "department",
      "hostel",
      "facility",
      "room",
      "corridor",
      "entrance",
      "custom",
    ]),
    entity_id: z.string().trim().nullable().optional(),
    building_id: z.string().trim().nullable().optional(),
    floor_id: z.string().trim().nullable().optional(),
    coordinate_space: z.enum(["geographic", "floor_local"]).default("geographic"),
    lng: z.number().min(-180).max(180).nullable().optional(),
    lat: z.number().min(-90).max(90).nullable().optional(),
    local_x: z.number().min(0).max(20000).nullable().optional(),
    local_y: z.number().min(0).max(20000).nullable().optional(),
    label_text: z.string().trim().min(1, "Label text is required.").max(120),
    label_code: z.string().trim().max(40).nullable().optional(),
    show_name: z.boolean().default(true),
    show_code: z.boolean().default(false),
    font_size: z.number().int().min(9).max(28).default(12),
    text_color: z.string().trim().regex(COLOR_HEX_OR_CSS, "Invalid text color hex.").default("#0f172a"),
    bg_color: z.string().trim().regex(COLOR_HEX_OR_CSS, "Invalid background color hex.").default("#ffffff"),
    outline_color: z.string().trim().regex(COLOR_HEX_OR_CSS, "Invalid outline color hex.").default("#cbd5e1"),
    priority: z.number().int().min(1).max(100).default(50),
    min_zoom: z.number().min(10).max(22).default(14.5),
    max_zoom: z.number().min(10).max(22).default(22),
    is_visible: z.boolean().default(true),
    verification_status: VerificationStatusSchema.default("UNVERIFIED"),
  })
  .superRefine((val, ctx) => {
    if (val.coordinate_space === "geographic") {
      if (typeof val.lng !== "number" || typeof val.lat !== "number") {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Geographic labels require valid longitude and latitude coordinates.",
          path: ["lng"],
        });
      }
    } else {
      if (typeof val.local_x !== "number" || typeof val.local_y !== "number") {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Floor-local labels require valid local X and Y coordinates.",
          path: ["local_x"],
        });
      }
      if (!val.floor_id) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Floor-local labels must reference a floor_id.",
          path: ["floor_id"],
        });
      }
    }
    if (val.max_zoom < val.min_zoom) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Max zoom must be greater than or equal to min zoom.",
        path: ["max_zoom"],
      });
    }
    if (!val.show_name && !val.show_code) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Enable at least one of Show Name or Show Code.",
        path: ["show_name"],
      });
    }
  });

export const ALLOWED_FLOORPLAN_MIME_TYPES = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/svg+xml",
  "image/webp",
]);

export const MAX_FLOORPLAN_BYTES = 15 * 1024 * 1024; // 15 MB

export function validateUploadMetadata(mimeType: string, sizeBytes: number): {
  valid: boolean;
  error?: string;
} {
  if (!ALLOWED_FLOORPLAN_MIME_TYPES.has(mimeType)) {
    return {
      valid: false,
      error: `Unsupported file type '${mimeType}'. Allowed: PDF, PNG, JPEG, SVG, WEBP.`,
    };
  }
  if (sizeBytes <= 0 || sizeBytes > MAX_FLOORPLAN_BYTES) {
    return {
      valid: false,
      error: `File size must be between 1 byte and 15 MB (received ${sizeBytes} bytes).`,
    };
  }
  return { valid: true };
}

export interface BuildingDependencyReport {
  hasDependencies: boolean;
  floors: number;
  rooms: number;
  departments: number;
  hostels: number;
  facilities: number;
  summary: string[];
}

export function checkBuildingDependencies(
  buildingId: string,
  state: {
    floors: ManagedFloor[];
    rooms: ManagedRoom[];
    departments: ManagedDepartment[];
    hostels: ManagedHostel[];
    facilities: ManagedFacility[];
  }
): BuildingDependencyReport {
  const floors = state.floors.filter((f) => f.building_id === buildingId && !f.archived_at).length;
  const rooms = state.rooms.filter((r) => r.building_id === buildingId && !r.archived_at).length;
  const departments = state.departments.filter(
    (d) => d.building_id === buildingId && !d.archived_at
  ).length;
  const hostels = state.hostels.filter((h) => h.building_id === buildingId && !h.archived_at).length;
  const facilities = state.facilities.filter(
    (f) => f.building_id === buildingId && !f.archived_at
  ).length;

  const summary: string[] = [];
  if (floors > 0) summary.push(`${floors} active floor(s)`);
  if (rooms > 0) summary.push(`${rooms} active room(s)`);
  if (departments > 0) summary.push(`${departments} linked department(s)`);
  if (hostels > 0) summary.push(`${hostels} linked hostel(s)`);
  if (facilities > 0) summary.push(`${facilities} linked facilit(y/ies)`);

  return {
    hasDependencies: summary.length > 0,
    floors,
    rooms,
    departments,
    hostels,
    facilities,
    summary,
  };
}

export function validateRoomRelationships(
  room: Pick<ManagedRoom, "building_id" | "floor_id" | "department_id">,
  state: {
    buildings: ManagedBuilding[];
    floors: ManagedFloor[];
    departments: ManagedDepartment[];
  }
): string[] {
  const errors: string[] = [];
  const bld = state.buildings.find((b) => b.building_id === room.building_id && !b.archived_at);
  if (!bld) {
    errors.push(`Referenced building '${room.building_id}' does not exist or is archived.`);
  }
  if (room.floor_id) {
    const flr = state.floors.find((f) => f.floor_id === room.floor_id && !f.archived_at);
    if (!flr) {
      errors.push(`Referenced floor '${room.floor_id}' does not exist or is archived.`);
    } else if (flr.building_id !== room.building_id) {
      errors.push(
        `Floor '${room.floor_id}' belongs to building '${flr.building_id}', not '${room.building_id}'.`
      );
    }
  }
  if (room.department_id) {
    const dept = state.departments.find(
      (d) => d.department_id === room.department_id && !d.archived_at
    );
    if (!dept) {
      errors.push(`Referenced department '${room.department_id}' does not exist or is archived.`);
    }
  }
  return errors;
}

export const DiscoverySourceInputSchema = z.object({
  discovery_source_id: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{3,80}$/, "Invalid discovery_source_id."),
  source_kind: z.enum([
    "osm_overpass",
    "osm_extract",
    "official_web",
    "official_pdf",
    "tender_doc",
    "manual_crosscheck",
    "licensed_imagery",
  ]),
  title: z.string().trim().min(2),
  organization: z.string().trim().nullable().optional(),
  source_url: z.string().trim().nullable().optional(),
  license_type: z.string().trim().min(2),
  attribution_text: z.string().trim().nullable().optional(),
  robots_policy: z
    .enum([
      "PERMITTED",
      "ROBOTS_BLOCKED_MANUAL_ONLY",
      "API_ODBL",
      "NO_SCRAPE_REFERENCE_ONLY",
    ])
    .default("PERMITTED"),
  last_retrieved_at: z.string().trim().nullable().optional(),
  retrieval_notes: z.string().trim().nullable().optional(),
  is_active: z.boolean().optional().default(true),
});

export const DiscoveryCandidateInputSchema = z.object({
  candidate_id: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{3,80}$/, "Invalid candidate_id."),
  discovery_source_id: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{3,80}$/),
  source_record_key: z.string().trim().nullable().optional(),
  source_url: z.string().trim().min(1, "source_url is required for provenance."),
  retrieved_at: z.string().trim().optional(),
  license_type: z.string().trim().min(2, "license_type is required."),
  attribution_text: z.string().trim().nullable().optional(),
  entity_type: z.enum([
    "building",
    "building_alias",
    "department",
    "hostel",
    "facility",
    "entrance",
    "floor",
    "room",
    "outdoor_geometry",
    "campus_boundary",
  ]),
  proposed_name: z.string().trim().min(1, "proposed_name is required."),
  alternate_names: z.array(z.string().trim().min(1)).optional().default([]),
  proposed_category: z.string().trim().nullable().optional(),
  proposed_building_id: z.string().trim().nullable().optional(),
  proposed_payload: z.record(z.unknown()).optional().default({}),
  evidence_summary: z.string().trim().min(3, "evidence_summary is required."),
  raw_excerpt: z.string().trim().nullable().optional(),
  proposed_geom: z
    .object({
      type: z.enum(["Point", "LineString", "Polygon", "MultiPolygon"]),
      coordinates: z.unknown(),
    })
    .nullable()
    .optional(),
  centroid_lng: z.number().min(-180).max(180).nullable().optional(),
  centroid_lat: z.number().min(-90).max(90).nullable().optional(),
  confidence: z.enum(["LOW", "MEDIUM", "HIGH"]).optional().default("LOW"),
  proposed_verification_status: VerificationStatusSchema.optional().default("UNVERIFIED"),
});

export const DiscoveryDecisionInputSchema = z.object({
  candidateId: z.string().trim().min(3),
  action: z.enum(["APPROVE_MERGE", "CREATE_NEW", "REJECT", "MARK_DUPLICATE"]),
  targetEntityId: z.string().trim().nullable().optional(),
  duplicateOfCandidateId: z.string().trim().nullable().optional(),
  newRecordId: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{3,50}$/)
    .nullable()
    .optional(),
  decisionNote: z.string().trim().nullable().optional(),
});
