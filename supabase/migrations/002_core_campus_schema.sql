-- Migration 002: Core MANIT Campus Map & Indoor Schema (PostgreSQL + PostGIS)

CREATE TABLE IF NOT EXISTS public.admin_profiles (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  role public.app_role NOT NULL DEFAULT 'EDITOR',
  can_publish_directly BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.sources (
  source_id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  organization TEXT,
  url TEXT,
  source_type TEXT,
  source_date TEXT,
  reliability TEXT,
  used_for TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.campuses (
  campus_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  short_name TEXT,
  former_names TEXT,
  established_year INTEGER,
  area_acres NUMERIC,
  postal_address TEXT,
  boundary_geom extensions.geometry(MultiPolygon, 4326),
  boundary_source_note TEXT,
  publish_status public.publish_status NOT NULL DEFAULT 'DRAFT',
  published_snapshot JSONB,
  archived_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT campuses_boundary_valid CHECK (
    boundary_geom IS NULL OR extensions.ST_IsValid(boundary_geom)
  )
);

CREATE TABLE IF NOT EXISTS public.buildings (
  building_id TEXT PRIMARY KEY,
  campus_id TEXT NOT NULL REFERENCES public.campuses(campus_id) ON UPDATE CASCADE,
  name TEXT NOT NULL,
  common_name TEXT,
  category TEXT NOT NULL,
  description TEXT,
  floors_declared TEXT,
  floors_status TEXT NOT NULL DEFAULT 'NOT_FOUND',
  verification_status public.verification_status NOT NULL DEFAULT 'UNVERIFIED',
  osm_source_id TEXT,
  osm_match_status TEXT NOT NULL DEFAULT 'unmatched',
  osm_match_reason TEXT,
  mapping_note TEXT,
  source_ids TEXT[] NOT NULL DEFAULT '{}',
  notes TEXT,
  is_provisional BOOLEAN NOT NULL DEFAULT FALSE,
  publish_status public.publish_status NOT NULL DEFAULT 'DRAFT',
  published_snapshot JSONB,
  version_num INTEGER NOT NULL DEFAULT 1,
  created_by UUID REFERENCES auth.users(id),
  updated_by UUID REFERENCES auth.users(id),
  archived_at TIMESTAMPTZ,
  archived_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT buildings_id_format CHECK (building_id ~ '^[A-Za-z0-9_-]{3,40}$')
);

CREATE TABLE IF NOT EXISTS public.building_aliases (
  alias_id UUID PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  building_id TEXT NOT NULL REFERENCES public.buildings(building_id) ON UPDATE CASCADE ON DELETE RESTRICT,
  alias_name TEXT NOT NULL,
  alias_kind TEXT NOT NULL DEFAULT 'alternate',
  source_id TEXT REFERENCES public.sources(source_id),
  publish_status public.publish_status NOT NULL DEFAULT 'DRAFT',
  archived_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (building_id, alias_name)
);

CREATE TABLE IF NOT EXISTS public.departments (
  department_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  dept_type TEXT NOT NULL DEFAULT 'Academic',
  building_id TEXT REFERENCES public.buildings(building_id) ON UPDATE CASCADE ON DELETE RESTRICT,
  floor_label TEXT,
  hod_office_room TEXT,
  dept_office_room TEXT,
  official_url TEXT,
  verification_status public.verification_status NOT NULL DEFAULT 'UNVERIFIED',
  source_ids TEXT[] NOT NULL DEFAULT '{}',
  notes TEXT,
  publish_status public.publish_status NOT NULL DEFAULT 'DRAFT',
  published_snapshot JSONB,
  version_num INTEGER NOT NULL DEFAULT 1,
  created_by UUID REFERENCES auth.users(id),
  updated_by UUID REFERENCES auth.users(id),
  archived_at TIMESTAMPTZ,
  archived_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.hostels (
  hostel_id TEXT PRIMARY KEY,
  hostel_number TEXT NOT NULL,
  official_name TEXT,
  gender TEXT NOT NULL DEFAULT 'Unknown',
  building_id TEXT REFERENCES public.buildings(building_id) ON UPDATE CASCADE ON DELETE RESTRICT,
  room_data_status TEXT,
  allocation_historical TEXT,
  verification_status public.verification_status NOT NULL DEFAULT 'UNVERIFIED',
  source_ids TEXT[] NOT NULL DEFAULT '{}',
  notes TEXT,
  publish_status public.publish_status NOT NULL DEFAULT 'DRAFT',
  published_snapshot JSONB,
  version_num INTEGER NOT NULL DEFAULT 1,
  created_by UUID REFERENCES auth.users(id),
  updated_by UUID REFERENCES auth.users(id),
  archived_at TIMESTAMPTZ,
  archived_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.floors (
  floor_id TEXT PRIMARY KEY,
  building_id TEXT NOT NULL REFERENCES public.buildings(building_id) ON UPDATE CASCADE ON DELETE RESTRICT,
  floor_name TEXT NOT NULL,
  floor_number INTEGER,
  floor_order INTEGER NOT NULL DEFAULT 0,
  local_width NUMERIC NOT NULL DEFAULT 1000 CHECK (local_width > 0),
  local_height NUMERIC NOT NULL DEFAULT 700 CHECK (local_height > 0),
  floor_plan_path TEXT,
  floor_plan_mime TEXT,
  floor_plan_size_bytes BIGINT,
  verification_status public.verification_status NOT NULL DEFAULT 'UNVERIFIED',
  source_ids TEXT[] NOT NULL DEFAULT '{}',
  notes TEXT,
  publish_status public.publish_status NOT NULL DEFAULT 'DRAFT',
  published_snapshot JSONB,
  version_num INTEGER NOT NULL DEFAULT 1,
  created_by UUID REFERENCES auth.users(id),
  updated_by UUID REFERENCES auth.users(id),
  archived_at TIMESTAMPTZ,
  archived_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.rooms (
  room_id TEXT PRIMARY KEY,
  building_id TEXT NOT NULL REFERENCES public.buildings(building_id) ON UPDATE CASCADE ON DELETE RESTRICT,
  floor_id TEXT REFERENCES public.floors(floor_id) ON UPDATE CASCADE ON DELETE RESTRICT,
  department_id TEXT REFERENCES public.departments(department_id) ON UPDATE CASCADE ON DELETE RESTRICT,
  room_number TEXT NOT NULL,
  room_name TEXT,
  room_type TEXT NOT NULL DEFAULT 'Room',
  capacity INTEGER CHECK (capacity IS NULL OR capacity >= 0),
  person_name TEXT,
  evidence TEXT,
  verification_status public.verification_status NOT NULL DEFAULT 'UNVERIFIED',
  source_ids TEXT[] NOT NULL DEFAULT '{}',
  notes TEXT,
  publish_status public.publish_status NOT NULL DEFAULT 'DRAFT',
  published_snapshot JSONB,
  version_num INTEGER NOT NULL DEFAULT 1,
  created_by UUID REFERENCES auth.users(id),
  updated_by UUID REFERENCES auth.users(id),
  archived_at TIMESTAMPTZ,
  archived_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.entrances (
  entrance_id TEXT PRIMARY KEY,
  building_id TEXT REFERENCES public.buildings(building_id) ON UPDATE CASCADE ON DELETE RESTRICT,
  floor_id TEXT REFERENCES public.floors(floor_id) ON UPDATE CASCADE ON DELETE RESTRICT,
  name TEXT NOT NULL,
  entrance_type TEXT NOT NULL DEFAULT 'main',
  is_accessible BOOLEAN NOT NULL DEFAULT FALSE,
  geom extensions.geometry(Point, 4326) NOT NULL,
  osm_source_id TEXT,
  verification_status public.verification_status NOT NULL DEFAULT 'UNVERIFIED',
  source_ids TEXT[] NOT NULL DEFAULT '{}',
  publish_status public.publish_status NOT NULL DEFAULT 'DRAFT',
  archived_at TIMESTAMPTZ,
  created_by UUID REFERENCES auth.users(id),
  updated_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT entrances_geom_valid CHECK (extensions.ST_IsValid(geom))
);

CREATE TABLE IF NOT EXISTS public.facilities (
  poi_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  facility_type TEXT NOT NULL,
  building_id TEXT REFERENCES public.buildings(building_id) ON UPDATE CASCADE ON DELETE RESTRICT,
  entrance_id TEXT REFERENCES public.entrances(entrance_id) ON UPDATE CASCADE ON DELETE SET NULL,
  geom extensions.geometry(Point, 4326),
  opening_hours TEXT,
  verification_status public.verification_status NOT NULL DEFAULT 'UNVERIFIED',
  source_ids TEXT[] NOT NULL DEFAULT '{}',
  notes TEXT,
  publish_status public.publish_status NOT NULL DEFAULT 'DRAFT',
  published_snapshot JSONB,
  version_num INTEGER NOT NULL DEFAULT 1,
  created_by UUID REFERENCES auth.users(id),
  updated_by UUID REFERENCES auth.users(id),
  archived_at TIMESTAMPTZ,
  archived_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT facilities_geom_valid CHECK (geom IS NULL OR extensions.ST_IsValid(geom))
);

CREATE TABLE IF NOT EXISTS public.outdoor_geometries (
  geometry_id UUID PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  entity_type TEXT NOT NULL CHECK (entity_type IN ('building', 'entrance', 'path', 'road', 'poi', 'campus_boundary', 'unidentified')),
  entity_id TEXT,
  origin_kind public.geometry_origin NOT NULL DEFAULT 'proposed_app',
  osm_id TEXT,
  osm_type TEXT,
  osm_tags JSONB NOT NULL DEFAULT '{}'::jsonb,
  label TEXT,
  category TEXT,
  is_inside_campus BOOLEAN NOT NULL DEFAULT TRUE,
  source_geometry_id UUID REFERENCES public.outdoor_geometries(geometry_id),
  geom extensions.geometry(Geometry, 4326) NOT NULL,
  publish_status public.publish_status NOT NULL DEFAULT 'DRAFT',
  archived_at TIMESTAMPTZ,
  created_by UUID REFERENCES auth.users(id),
  updated_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT outdoor_geometries_valid CHECK (extensions.ST_IsValid(geom)),
  CONSTRAINT outdoor_osm_immutable_status CHECK (
    origin_kind <> 'osm_original' OR publish_status = 'PUBLISHED'
  )
);

CREATE TABLE IF NOT EXISTS public.indoor_geometries (
  indoor_geom_id UUID PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  building_id TEXT NOT NULL REFERENCES public.buildings(building_id) ON UPDATE CASCADE ON DELETE RESTRICT,
  floor_id TEXT NOT NULL REFERENCES public.floors(floor_id) ON UPDATE CASCADE ON DELETE RESTRICT,
  room_id TEXT REFERENCES public.rooms(room_id) ON UPDATE CASCADE ON DELETE SET NULL,
  feature_kind TEXT NOT NULL CHECK (
    feature_kind IN ('room_polygon', 'corridor', 'door', 'stairs', 'lift', 'wall', 'label')
  ),
  -- Strictly floor-local coordinates [x, y] relative to floor local_width x local_height (NOT lat/lng)
  local_geom JSONB NOT NULL,
  label TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  publish_status public.publish_status NOT NULL DEFAULT 'DRAFT',
  archived_at TIMESTAMPTZ,
  created_by UUID REFERENCES auth.users(id),
  updated_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.indoor_navigation_nodes (
  node_id UUID PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  building_id TEXT NOT NULL REFERENCES public.buildings(building_id) ON UPDATE CASCADE ON DELETE RESTRICT,
  floor_id TEXT NOT NULL REFERENCES public.floors(floor_id) ON UPDATE CASCADE ON DELETE RESTRICT,
  room_id TEXT REFERENCES public.rooms(room_id) ON UPDATE CASCADE ON DELETE SET NULL,
  node_type public.indoor_node_type NOT NULL,
  local_x NUMERIC NOT NULL CHECK (local_x >= 0),
  local_y NUMERIC NOT NULL CHECK (local_y >= 0),
  label TEXT,
  is_accessible BOOLEAN NOT NULL DEFAULT TRUE,
  publish_status public.publish_status NOT NULL DEFAULT 'DRAFT',
  archived_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.indoor_navigation_edges (
  edge_id UUID PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  building_id TEXT NOT NULL REFERENCES public.buildings(building_id) ON UPDATE CASCADE ON DELETE RESTRICT,
  from_node_id UUID NOT NULL REFERENCES public.indoor_navigation_nodes(node_id) ON DELETE CASCADE,
  to_node_id UUID NOT NULL REFERENCES public.indoor_navigation_nodes(node_id) ON DELETE CASCADE,
  distance_units NUMERIC NOT NULL CHECK (distance_units > 0),
  is_accessible BOOLEAN NOT NULL DEFAULT TRUE,
  is_bidirectional BOOLEAN NOT NULL DEFAULT TRUE,
  publish_status public.publish_status NOT NULL DEFAULT 'DRAFT',
  archived_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT indoor_edges_no_self_loop CHECK (from_node_id <> to_node_id)
);

-- Integrity Trigger: ensure rooms and indoor_geometries match the parent floor's building_id
CREATE OR REPLACE FUNCTION public.enforce_floor_building_match()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  floor_bld TEXT;
BEGIN
  IF NEW.floor_id IS NOT NULL THEN
    SELECT building_id INTO floor_bld FROM public.floors WHERE floor_id = NEW.floor_id;
    IF floor_bld IS NULL THEN
      RAISE EXCEPTION 'Referenced floor_id % does not exist', NEW.floor_id;
    END IF;
    IF floor_bld <> NEW.building_id THEN
      RAISE EXCEPTION 'Floor % belongs to building %, not %', NEW.floor_id, floor_bld, NEW.building_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_rooms_floor_building ON public.rooms;
CREATE TRIGGER trg_rooms_floor_building
  BEFORE INSERT OR UPDATE ON public.rooms
  FOR EACH ROW EXECUTE FUNCTION public.enforce_floor_building_match();

DROP TRIGGER IF EXISTS trg_indoor_geom_floor_building ON public.indoor_geometries;
CREATE TRIGGER trg_indoor_geom_floor_building
  BEFORE INSERT OR UPDATE ON public.indoor_geometries
  FOR EACH ROW EXECUTE FUNCTION public.enforce_floor_building_match();

-- Critical Source-Data Protection: prevent destructive update/delete on original OSM imports
CREATE OR REPLACE FUNCTION public.protect_osm_original_geometry()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF OLD.origin_kind = 'osm_original' THEN
    RAISE EXCEPTION 'Original OSM geometry (%) is immutable. Create an application-managed layer record instead.', OLD.geometry_id;
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_osm_original_update ON public.outdoor_geometries;
CREATE TRIGGER trg_protect_osm_original_update
  BEFORE UPDATE OR DELETE ON public.outdoor_geometries
  FOR EACH ROW EXECUTE FUNCTION public.protect_osm_original_geometry();

-- Spatial & Lookup Indexes
CREATE INDEX IF NOT EXISTS idx_buildings_publish ON public.buildings (publish_status, archived_at);
CREATE INDEX IF NOT EXISTS idx_departments_building ON public.departments (building_id, publish_status);
CREATE INDEX IF NOT EXISTS idx_hostels_building ON public.hostels (building_id, publish_status);
CREATE INDEX IF NOT EXISTS idx_floors_building ON public.floors (building_id, floor_order);
CREATE INDEX IF NOT EXISTS idx_rooms_building_floor ON public.rooms (building_id, floor_id, publish_status);
CREATE INDEX IF NOT EXISTS idx_entrances_geom ON public.entrances USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_facilities_geom ON public.facilities USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_outdoor_geometries_geom ON public.outdoor_geometries USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_outdoor_geometries_entity ON public.outdoor_geometries (entity_type, entity_id, origin_kind, publish_status);
CREATE INDEX IF NOT EXISTS idx_outdoor_geometries_osm ON public.outdoor_geometries (osm_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_outdoor_osm_original_unique
  ON public.outdoor_geometries (origin_kind, entity_type, osm_id)
  WHERE origin_kind = 'osm_original' AND osm_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_indoor_geometries_floor ON public.indoor_geometries (building_id, floor_id, publish_status);
