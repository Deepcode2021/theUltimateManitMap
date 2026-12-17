export type VerificationStatus =
  | "VERIFIED"
  | "PARTIALLY_VERIFIED"
  | "UNVERIFIED"
  | "NOT_FOUND"
  | "CONFLICTING";

export type OsmMatchStatus =
  | "matched_osm_candidate"
  | "review_needed"
  | "unmatched";

export type IndoorStatus =
  | "spatial_floor_plan_available"
  | "text_spaces_only"
  | "partial_room_list_only"
  | "room_ranges_only"
  | "floors_initialized_no_plan"
  | "unavailable";

export interface CampusAttribute {
  campus_id: string;
  attribute: string;
  value: string | null;
  raw_value: string | null;
  as_of: string | null;
  source_ids: string[];
  confidence: string | null;
  verification_status: string;
  note: string | null;
}

export interface FloorRecord {
  floor_id: string;
  building_id: string;
  floor_name: string | null;
  floor_number: string | null;
  verification_status: string;
  source_ids: string[];
  notes: string | null;
}

export interface RoomRecord {
  room_id: string;
  building_id: string | null;
  floor_id?: string | null;
  building_as_sourced: string | null;
  floor: string | null;
  room_number: string | null;
  room_name: string | null;
  room_type: string | null;
  department: string | null;
  person: string | null;
  evidence: string | null;
  verification_status: string;
  v01_claimed_confidence: string | null;
  source_ids: string[];
  notes: string | null;
}

export interface LibrarySpaceRecord {
  space_id: string;
  building_id: string;
  part_as_sourced: string | null;
  floor: string | null;
  space_name: string | null;
  space_type: string | null;
  room_number: string | null;
  verification_status: string;
  source_ids: string[];
}

export interface HostelRoomRange {
  hostel_id: string;
  block: string | null;
  room_range_or_space: string | null;
  accommodation_type: string | null;
  published_count: string | null;
  count_computed_from_ranges: string | null;
  difference: string | null;
  verification_status: string;
  source_ids: string[];
}

export interface HostelRecord {
  hostel_id: string;
  hostel_number: string | null;
  official_name: string | null;
  gender: string | null;
  building_id: string | null;
  room_data_status: string | null;
  allocation_historical: string | null;
  verification_status: string;
  source_ids: string[];
  notes: string | null;
  room_ranges: HostelRoomRange[];
}

export interface DepartmentRecord {
  department_id: string;
  name: string;
  type: string;
  building_id: string | null;
  building_raw: string;
  floor: string | null;
  hod_office_room: string | null;
  dept_office_room: string | null;
  official_url: string | null;
  verification_status: string;
  origin: string | null;
  source_ids: string[];
  notes: string | null;
}

export interface BuildingDepartmentRef {
  department_id: string;
  name: string;
}

export interface BuildingRecord {
  building_id: string;
  name: string;
  alternate_names: string | null;
  category: string;
  hostel_id: string | null;
  description: string | null;
  floors_declared: string | null;
  floors_status: string;
  coordinates_status: "OSM_CANDIDATE" | "NOT_FOUND";
  centroid: [number, number] | null;
  candidate_centroids: [number, number][];
  osm_match_status: OsmMatchStatus;
  osm_ids: string[];
  osm_match_reason: string;
  footprint_available: boolean;
  mapping_note: string | null;
  v01_claimed_confidence: string | null;
  verification_status: string;
  origin: string | null;
  source_ids: string[];
  notes: string | null;
  is_provisional: boolean;
  indoor_status: IndoorStatus;
  indoor_note: string;
  floors: FloorRecord[];
  rooms: RoomRecord[];
  library_spaces_count: number;
  departments: BuildingDepartmentRef[];
}

export interface FacilityRecord {
  poi_id: string;
  name: string;
  type: string | null;
  building_id: string | null;
  building_raw: string | null;
  coordinates_status: string;
  source_ids: string[];
  note: string | null;
}

export interface ConflictRecord {
  conflict_id: string;
  topic: string;
  values_by_source: string;
  resolution_in_this_dataset: string;
}

export interface MissingDataRecord {
  "building / scope": string;
  missing: string;
  search_performed: string;
  result: string;
  best_next_source: string;
}

export interface FloorplanSourceRecord {
  building: string;
  floor: string;
  document: string;
  url: string;
  page: string;
  usability: string;
}

export interface SurveyPriorityRecord {
  priority: string;
  building_id: string;
  building: string;
  "rationale (my judgement, not data)": string;
  capture: string;
}

export interface SourceRecord {
  source_id: string;
  title: string | null;
  organization: string | null;
  url: string | null;
  type: string | null;
  date: string | null;
  reliability: string | null;
  used_for: string | null;
}

export interface ResidentialUnitRecord {
  unit_id: string;
  unit_ref: string | null;
  type: string | null;
  location: string | null;
  source_ids: string | null;
  confidence: string | null;
  verification_status: string | null;
  notes: string | null;
}

export interface OsmMatchRecord {
  building_id: string;
  building_name: string;
  match_status: OsmMatchStatus;
  osm_ids: string[];
  osm_names: (string | null)[];
  reason: string;
}

export interface OsmSummary {
  source_file: string;
  osm_bounds: {
    minlat: string;
    minlon: string;
    maxlat: string;
    maxlon: string;
  };
  campus_boundary: {
    osm_id: string;
    name: string;
    short_name: string;
    source_note: string;
    bbox: [number, number, number, number];
    centroid: [number, number];
    tags: Record<string, string>;
  } | null;
  counts: {
    osm_nodes_total: number;
    osm_ways_total: number;
    osm_relations_total: number;
    buildings_total: number;
    buildings_from_multipolygon_relations: number;
    buildings_from_ways: number;
    buildings_inside_campus: number;
    buildings_inside_campus_named: number;
    buildings_outside_campus: number;
    roads_total: number;
    roads_inside_campus: number;
    walking_paths_total: number;
    walking_paths_inside_campus: number;
    pois_total: number;
    pois_inside_campus: number;
    context_polygons_total: number;
  };
  poi_categories_inside_campus: Record<string, number>;
}

export interface CampusDataset {
  generated_from: string;
  summary: {
    buildings_total: number;
    buildings_matched_osm_candidate: number;
    buildings_osm_review_needed: number;
    buildings_unmatched_osm: number;
    departments_total: number;
    hostels_total: number;
    floors_total: number;
    rooms_total: number;
    library_spaces_total: number;
    facilities_total: number;
    conflicts_total: number;
    missing_data_total: number;
    sources_total: number;
  };
  campus: CampusAttribute[];
  buildings: BuildingRecord[];
  departments: DepartmentRecord[];
  hostels: HostelRecord[];
  floors: FloorRecord[];
  rooms: RoomRecord[];
  library_spaces: LibrarySpaceRecord[];
  residential_units: ResidentialUnitRecord[];
  facilities: FacilityRecord[];
  conflicts: ConflictRecord[];
  missing_data: MissingDataRecord[];
  floorplan_sources: FloorplanSourceRecord[];
  survey_priority: SurveyPriorityRecord[];
  sources: SourceRecord[];
}

export interface OsmPoiFeatureProps {
  osm_id: string;
  osm_type: string;
  osm_numeric_id: string;
  name: string;
  has_osm_name: boolean;
  category: string;
  inside_campus: boolean;
  opening_hours?: string | null;
  website?: string | null;
  tags: Record<string, string>;
}

export interface OsmPoiClientItem extends OsmPoiFeatureProps {
  coordinates: [number, number];
}

export interface OsmBuildingMapSelection {
  osm_id: string;
  osm_type: string;
  name: string | null;
  building: string | null;
  levels: string | null;
  inside_campus: boolean;
  match_classification:
    | "matched_manit_building"
    | "review_needed"
    | "unidentified_campus_structure"
    | "outside_campus_context";
  primary_building_id: string | null;
  linked_buildings: {
    building_id: string;
    name: string;
    category: string | null;
    match_status: OsmMatchStatus;
    verification_status: string;
  }[];
  centroid: [number, number];
  tags: Record<string, string>;
}

export type SelectedEntity =
  | { kind: "building"; building: BuildingRecord; activeOsmId?: string }
  | { kind: "department"; department: DepartmentRecord; linkedBuilding: BuildingRecord | null }
  | { kind: "hostel"; hostel: HostelRecord; linkedBuilding: BuildingRecord | null }
  | { kind: "facility"; facility: FacilityRecord; linkedBuilding: BuildingRecord | null }
  | { kind: "osm_structure"; osm: OsmBuildingMapSelection }
  | { kind: "osm_poi"; poi: OsmPoiClientItem };

export interface LayerVisibility {
  campusBoundary: boolean;
  matchedBuildings: boolean;
  reviewBuildings: boolean;
  unidentifiedCampusBuildings: boolean;
  outsideContextBuildings: boolean;
  roads: boolean;
  walkingPaths: boolean;
  pois: boolean;
  entrances: boolean;
  labels: boolean;
  greenspaceAndWater: boolean;
  onlineOsmTiles: boolean;
}

export interface SearchResultItem {
  id: string;
  kind:
    | "building"
    | "department"
    | "hostel"
    | "facility"
    | "room"
    | "library_space"
    | "osm_poi"
    | "osm_structure";
  title: string;
  subtitle: string;
  categoryLabel: string;
  badgeText: string;
  hasMapLocation: boolean;
  coordinates?: [number, number];
  osmId?: string;
  buildingId?: string;
  departmentId?: string;
  hostelId?: string;
  facilityId?: string;
  poiItem?: OsmPoiClientItem;
  osmStructure?: OsmBuildingMapSelection;
}
