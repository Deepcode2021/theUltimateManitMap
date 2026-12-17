-- Migration 007: Structured Map Labels & Annotations (Phase C)
-- Supports outdoor geographic (WGS84 / EPSG:4326) and indoor floor-local labels
-- across Buildings, Departments, Hostels, Facilities, Rooms, Corridors, Entrances, and custom annotations.

CREATE TABLE IF NOT EXISTS public.map_labels (
  label_id UUID PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  entity_type TEXT NOT NULL CHECK (
    entity_type IN ('building', 'department', 'hostel', 'facility', 'room', 'corridor', 'entrance', 'custom')
  ),
  entity_id TEXT,
  building_id TEXT REFERENCES public.buildings(building_id) ON UPDATE CASCADE ON DELETE RESTRICT,
  floor_id TEXT REFERENCES public.floors(floor_id) ON UPDATE CASCADE ON DELETE RESTRICT,
  coordinate_space TEXT NOT NULL DEFAULT 'geographic' CHECK (
    coordinate_space IN ('geographic', 'floor_local')
  ),
  lng DOUBLE PRECISION,
  lat DOUBLE PRECISION,
  local_x NUMERIC,
  local_y NUMERIC,
  geom extensions.geometry(Point, 4326),
  label_text TEXT NOT NULL CHECK (char_length(btrim(label_text)) >= 1),
  label_code TEXT,
  show_name BOOLEAN NOT NULL DEFAULT TRUE,
  show_code BOOLEAN NOT NULL DEFAULT FALSE,
  font_size INTEGER NOT NULL DEFAULT 12 CHECK (font_size BETWEEN 9 AND 28),
  text_color TEXT NOT NULL DEFAULT '#0f172a',
  bg_color TEXT NOT NULL DEFAULT '#ffffff',
  outline_color TEXT NOT NULL DEFAULT '#cbd5e1',
  priority INTEGER NOT NULL DEFAULT 50 CHECK (priority BETWEEN 1 AND 100),
  min_zoom NUMERIC(4,2) NOT NULL DEFAULT 14.50 CHECK (min_zoom >= 10 AND min_zoom <= 22),
  max_zoom NUMERIC(4,2) NOT NULL DEFAULT 22.00 CHECK (max_zoom >= min_zoom AND max_zoom <= 22),
  is_visible BOOLEAN NOT NULL DEFAULT TRUE,
  verification_status public.verification_status NOT NULL DEFAULT 'UNVERIFIED',
  publish_status public.publish_status NOT NULL DEFAULT 'DRAFT',
  created_by UUID REFERENCES auth.users(id),
  updated_by UUID REFERENCES auth.users(id),
  archived_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT map_labels_coords_valid CHECK (
    (
      coordinate_space = 'geographic'
      AND lng IS NOT NULL
      AND lat IS NOT NULL
      AND lng BETWEEN -180 AND 180
      AND lat BETWEEN -90 AND 90
    )
    OR
    (
      coordinate_space = 'floor_local'
      AND local_x IS NOT NULL
      AND local_y IS NOT NULL
      AND local_x >= 0
      AND local_y >= 0
      AND floor_id IS NOT NULL
    )
  ),
  CONSTRAINT map_labels_geom_valid CHECK (
    geom IS NULL OR extensions.ST_IsValid(geom)
  )
);

CREATE OR REPLACE FUNCTION public.sync_map_label_geometry()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := NOW();
  IF NEW.coordinate_space = 'geographic' AND NEW.lng IS NOT NULL AND NEW.lat IS NOT NULL THEN
    NEW.geom := extensions.ST_SetSRID(extensions.ST_MakePoint(NEW.lng, NEW.lat), 4326);
  ELSE
    NEW.geom := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_map_labels_sync_geom ON public.map_labels;
CREATE TRIGGER trg_map_labels_sync_geom
  BEFORE INSERT OR UPDATE ON public.map_labels
  FOR EACH ROW EXECUTE FUNCTION public.sync_map_label_geometry();

CREATE INDEX IF NOT EXISTS idx_map_labels_publish ON public.map_labels (publish_status, archived_at, priority DESC);
CREATE INDEX IF NOT EXISTS idx_map_labels_entity ON public.map_labels (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_map_labels_building_floor ON public.map_labels (building_id, floor_id);
CREATE INDEX IF NOT EXISTS idx_map_labels_geom_gist ON public.map_labels USING GIST (geom);

ALTER TABLE public.map_labels ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "map_labels_read_published_or_admin" ON public.map_labels;
CREATE POLICY "map_labels_read_published_or_admin" ON public.map_labels
  FOR SELECT
  USING (
    (publish_status = 'PUBLISHED' AND archived_at IS NULL)
    OR public.is_admin_active()
  );

DROP POLICY IF EXISTS "map_labels_insert_admin" ON public.map_labels;
CREATE POLICY "map_labels_insert_admin" ON public.map_labels
  FOR INSERT
  WITH CHECK (
    public.current_app_role() IN ('OWNER', 'ADMIN', 'EDITOR', 'REVIEWER')
    AND (
      publish_status <> 'PUBLISHED'
      OR public.can_publish_records()
    )
  );

DROP POLICY IF EXISTS "map_labels_update_admin" ON public.map_labels;
CREATE POLICY "map_labels_update_admin" ON public.map_labels
  FOR UPDATE
  USING (
    public.current_app_role() IN ('OWNER', 'ADMIN', 'EDITOR', 'REVIEWER')
  )
  WITH CHECK (
    public.current_app_role() IN ('OWNER', 'ADMIN', 'EDITOR', 'REVIEWER')
    AND (
      publish_status <> 'PUBLISHED'
      OR public.can_publish_records()
    )
    AND (
      archived_at IS NULL
      OR public.current_app_role() IN ('OWNER', 'ADMIN')
    )
  );
