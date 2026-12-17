export type AdminRole = "OWNER" | "ADMIN" | "EDITOR" | "REVIEWER";

export type PublishStatus =
  | "DRAFT"
  | "PENDING_REVIEW"
  | "APPROVED"
  | "PUBLISHED"
  | "REJECTED"
  | "ARCHIVED";

export type AdminVerificationStatus =
  | "VERIFIED"
  | "PARTIALLY_VERIFIED"
  | "UNVERIFIED"
  | "NOT_FOUND"
  | "CONFLICTING";

export type GeometryOriginKind =
  | "osm_original"
  | "confirmed_manit"
  | "proposed_app"
  | "published_app";

export type ManagedEntityType =
  | "building"
  | "department"
  | "hostel"
  | "floor"
  | "room"
  | "facility"
  | "entrance"
  | "outdoor_geometry"
  | "indoor_geometry"
  | "map_label"
  | "discovery_source"
  | "discovery_candidate"
  | "system_settings"
  | "admin_profile";

export type DiscoverySourceKind =
  | "osm_overpass"
  | "osm_extract"
  | "official_web"
  | "official_pdf"
  | "tender_doc"
  | "manual_crosscheck"
  | "licensed_imagery";

export type DiscoveryRobotsPolicy =
  | "PERMITTED"
  | "ROBOTS_BLOCKED_MANUAL_ONLY"
  | "API_ODBL"
  | "NO_SCRAPE_REFERENCE_ONLY";

export type DiscoveryEntityType =
  | "building"
  | "building_alias"
  | "department"
  | "hostel"
  | "facility"
  | "entrance"
  | "floor"
  | "room"
  | "outdoor_geometry"
  | "campus_boundary";

export type DiscoveryMatchMethod =
  | "exact_id"
  | "exact_osm_id"
  | "exact_name"
  | "proximity_hint_review_only"
  | "fuzzy_hint_review_only"
  | "manual_link"
  | "unmatched";

export type DiscoveryDecisionStatus =
  | "NEW"
  | "NEEDS_REVIEW"
  | "DUPLICATE"
  | "APPROVED"
  | "MERGED"
  | "CREATED_NEW"
  | "REJECTED";

export type DiscoveryDecisionAction =
  | "APPROVE_MERGE"
  | "CREATE_NEW"
  | "REJECT"
  | "MARK_DUPLICATE";

export interface DiscoveryConflictFlag {
  code: string;
  topic: string;
  existing_value: string | null;
  candidate_value: string | null;
  severity: "info" | "warning" | "blocking";
  message: string;
}

export interface DiscoverySourceRecord {
  discovery_source_id: string;
  source_kind: DiscoverySourceKind;
  title: string;
  organization: string | null;
  source_url: string | null;
  license_type: string;
  attribution_text: string | null;
  robots_policy: DiscoveryRobotsPolicy;
  last_retrieved_at: string | null;
  retrieval_notes: string | null;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface DiscoveryCandidateRecord {
  candidate_id: string;
  discovery_source_id: string;
  source_record_key: string | null;
  source_url: string;
  retrieved_at: string;
  license_type: string;
  attribution_text: string | null;
  entity_type: DiscoveryEntityType;
  proposed_name: string;
  alternate_names: string[];
  proposed_category: string | null;
  proposed_building_id: string | null;
  proposed_payload: Record<string, unknown>;
  evidence_summary: string;
  raw_excerpt: string | null;
  proposed_geom: GeoJsonGeometry | null;
  centroid_lng: number | null;
  centroid_lat: number | null;
  matched_entity_type: string | null;
  matched_entity_id: string | null;
  match_method: DiscoveryMatchMethod;
  duplicate_of_candidate_id: string | null;
  conflict_flags: DiscoveryConflictFlag[];
  confidence: "LOW" | "MEDIUM" | "HIGH";
  proposed_verification_status: AdminVerificationStatus;
  decision_status: DiscoveryDecisionStatus;
  decision_action: DiscoveryDecisionAction | null;
  decision_note: string | null;
  promoted_change_id: string | null;
  reviewed_by: string | null;
  reviewed_by_email: string | null;
  reviewed_at: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface AdminProfile {
  user_id: string;
  email: string;
  display_name: string;
  role: AdminRole;
  can_publish_directly: boolean;
  is_active: boolean;
  created_at?: string;
}

export interface ManagedBuilding {
  building_id: string;
  campus_id: string;
  name: string;
  common_name: string | null;
  aliases: string[];
  category: string;
  description: string | null;
  floors_declared: string | null;
  floors_status: string;
  verification_status: AdminVerificationStatus;
  osm_source_id: string | null;
  osm_match_status: string;
  osm_match_reason: string | null;
  mapping_note: string | null;
  source_ids: string[];
  notes: string | null;
  is_provisional: boolean;
  publish_status: PublishStatus;
  version_num: number;
  archived_at: string | null;
  updated_at?: string;
}

export interface ManagedDepartment {
  department_id: string;
  name: string;
  dept_type: string;
  building_id: string | null;
  floor_label: string | null;
  hod_office_room: string | null;
  dept_office_room: string | null;
  official_url: string | null;
  verification_status: AdminVerificationStatus;
  source_ids: string[];
  notes: string | null;
  publish_status: PublishStatus;
  version_num: number;
  archived_at: string | null;
  updated_at?: string;
}

export interface ManagedHostel {
  hostel_id: string;
  hostel_number: string;
  official_name: string | null;
  gender: string;
  building_id: string | null;
  room_data_status: string | null;
  allocation_historical: string | null;
  verification_status: AdminVerificationStatus;
  source_ids: string[];
  notes: string | null;
  publish_status: PublishStatus;
  version_num: number;
  archived_at: string | null;
  updated_at?: string;
}

export interface ManagedFloor {
  floor_id: string;
  building_id: string;
  floor_name: string;
  floor_number: number | null;
  floor_order: number;
  local_width: number;
  local_height: number;
  floor_plan_path: string | null;
  floor_plan_mime: string | null;
  floor_plan_size_bytes: number | null;
  verification_status: AdminVerificationStatus;
  source_ids: string[];
  notes: string | null;
  publish_status: PublishStatus;
  version_num: number;
  archived_at: string | null;
  updated_at?: string;
}

export interface ManagedRoom {
  room_id: string;
  building_id: string;
  floor_id: string | null;
  department_id: string | null;
  room_number: string;
  room_name: string | null;
  room_type: string;
  capacity: number | null;
  person_name: string | null;
  evidence: string | null;
  verification_status: AdminVerificationStatus;
  source_ids: string[];
  notes: string | null;
  publish_status: PublishStatus;
  version_num: number;
  archived_at: string | null;
  updated_at?: string;
}

export interface ManagedFacility {
  poi_id: string;
  name: string;
  facility_type: string;
  building_id: string | null;
  entrance_id: string | null;
  coordinates: [number, number] | null;
  opening_hours: string | null;
  verification_status: AdminVerificationStatus;
  source_ids: string[];
  notes: string | null;
  publish_status: PublishStatus;
  version_num: number;
  archived_at: string | null;
  updated_at?: string;
}

export interface ManagedEntrance {
  entrance_id: string;
  building_id: string | null;
  floor_id: string | null;
  name: string;
  entrance_type: string;
  is_accessible: boolean;
  coordinates: [number, number];
  osm_source_id: string | null;
  verification_status: AdminVerificationStatus;
  source_ids: string[];
  publish_status: PublishStatus;
  archived_at: string | null;
}

export interface GeoJsonGeometry {
  type: "Point" | "LineString" | "Polygon" | "MultiPolygon";
  coordinates: unknown;
}

export interface OutdoorGeometryRecord {
  geometry_id: string;
  entity_type: "building" | "entrance" | "path" | "road" | "poi" | "campus_boundary" | "unidentified";
  entity_id: string | null;
  origin_kind: GeometryOriginKind;
  osm_id: string | null;
  osm_type: string | null;
  osm_tags: Record<string, string>;
  label: string | null;
  category: string | null;
  is_inside_campus: boolean;
  source_geometry_id: string | null;
  geometry: GeoJsonGeometry;
  publish_status: PublishStatus;
  archived_at: string | null;
  updated_at?: string;
}

export type IndoorFeatureKind =
  | "room_polygon"
  | "corridor"
  | "door"
  | "stairs"
  | "lift"
  | "wall"
  | "label";

export interface IndoorLocalGeom {
  kind: "polygon" | "polyline" | "point";
  points: [number, number][];
}

export interface IndoorGeometryRecord {
  indoor_geom_id: string;
  building_id: string;
  floor_id: string;
  room_id: string | null;
  feature_kind: IndoorFeatureKind;
  local_geom: IndoorLocalGeom;
  label: string | null;
  metadata: Record<string, unknown>;
  publish_status: PublishStatus;
  archived_at: string | null;
  updated_at?: string;
}

export type MapLabelEntityType =
  | "building"
  | "department"
  | "hostel"
  | "facility"
  | "room"
  | "corridor"
  | "entrance"
  | "custom";

export type MapLabelCoordinateSpace = "geographic" | "floor_local";

export interface ManagedMapLabel {
  label_id: string;
  entity_type: MapLabelEntityType;
  entity_id: string | null;
  building_id: string | null;
  floor_id: string | null;
  coordinate_space: MapLabelCoordinateSpace;
  lng: number | null;
  lat: number | null;
  local_x: number | null;
  local_y: number | null;
  label_text: string;
  label_code: string | null;
  show_name: boolean;
  show_code: boolean;
  font_size: number;
  text_color: string;
  bg_color: string;
  outline_color: string;
  priority: number;
  min_zoom: number;
  max_zoom: number;
  is_visible: boolean;
  verification_status: AdminVerificationStatus;
  publish_status: PublishStatus;
  archived_at: string | null;
  updated_at?: string;
}

export interface DataChangeRecord {
  change_id: string;
  entity_type: ManagedEntityType;
  entity_id: string;
  operation: "CREATE" | "UPDATE" | "ARCHIVE" | "RESTORE" | "GEOMETRY_EDIT" | "FLOOR_EDIT" | "IMPORT";
  status: PublishStatus;
  summary: string;
  previous_data: Record<string, unknown> | null;
  proposed_data: Record<string, unknown>;
  geometry_geojson: GeoJsonGeometry | null;
  review_comment: string | null;
  submitted_by: string | null;
  submitted_by_email: string | null;
  reviewed_by: string | null;
  reviewed_by_email: string | null;
  reviewed_at: string | null;
  published_by: string | null;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface RecordVersionRecord {
  version_id: string;
  entity_type: ManagedEntityType;
  entity_id: string;
  version_number: number;
  snapshot: Record<string, unknown>;
  geometry_snapshot: GeoJsonGeometry | null;
  change_id: string | null;
  published_by: string | null;
  published_by_email: string | null;
  created_at: string;
}

export interface AuditLogRecord {
  log_id: string;
  actor_id: string | null;
  actor_email: string;
  actor_role: AdminRole;
  entity_type: ManagedEntityType;
  entity_id: string;
  action:
    | "CREATE"
    | "UPDATE"
    | "SUBMIT_REVIEW"
    | "APPROVE"
    | "REJECT"
    | "PUBLISH"
    | "ARCHIVE"
    | "RESTORE"
    | "IMPORT"
    | "UPLOAD"
    | "ROLE_CHANGE"
    | "SETTINGS_CHANGE";
  previous_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  review_status: string | null;
  publish_status: PublishStatus | null;
  notes: string | null;
  created_at: string;
}

export interface SystemSettingsState {
  allow_admin_direct_publish: boolean;
  allow_reviewer_publish: boolean;
  allow_admin_discovery_approve?: boolean;
  allow_reviewer_discovery_approve?: boolean;
  require_valid_geometry_for_publish: boolean;
  campus_default_view: {
    center: [number, number];
    zoom: number;
  };
}

export interface DashboardMetrics {
  totalBuildings: number;
  totalDepartments: number;
  totalHostels: number;
  totalMappedFloors: number;
  totalMappedRooms: number;
  totalFacilities: number;
  verifiedRecords: number;
  partiallyVerifiedRecords: number;
  unverifiedRecords: number;
  pendingChanges: number;
  draftChanges: number;
  completeness: {
    buildingsWithOsmFootprintPct: number;
    departmentsWithBuildingPct: number;
    buildingsWithFloorsPct: number;
    roomsWithFloorPct: number;
  };
  recentActivity: AuditLogRecord[];
}
