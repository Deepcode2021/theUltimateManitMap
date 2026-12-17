-- =============================================================================
-- 005_department_blocks_split.sql
-- Non-destructive, idempotent additive migration:
--   Splits the 4 OSM-mapped MANIT Department Blocks (Civil, Mechanical,
--   Metallurgical & Chemical, Electrical) into individual ManagedBuilding records,
--   links their departments, initializes 3 individual floors per block (based on
--   OSM building:levels=3), and adds confirmed_manit geometry links without
--   modifying immutable osm_original rows.
-- =============================================================================

BEGIN;

-- 1. Insert the 4 separate Department Block buildings (preserve existing edits if any)
INSERT INTO public.buildings (
  building_id,
  campus_id,
  name,
  common_name,
  category,
  description,
  floors_declared,
  floors_status,
  verification_status,
  osm_source_id,
  osm_match_status,
  osm_match_reason,
  mapping_note,
  source_ids,
  notes,
  is_provisional,
  publish_status
)
VALUES
  (
    'MANIT-B04-CIVIL',
    'MANIT-001',
    'Civil Engineering Department Block',
    'Civil Department; Department Block - Civil',
    'Academic',
    'Civil Engineering department wing (north-west department block; 3 levels in OSM).',
    '3 (Ground, First, Second)',
    'OSM_LEVELS_3',
    'PARTIALLY_VERIFIED'::public.verification_status,
    'relation/7256248',
    'matched_osm_candidate',
    'Direct OSM name match: relation/7256248 (''Civil Department'', 3 levels in OSM tags).',
    'Split from aggregate MANIT-B04 using named OSM department multipolygon; individual floor plans ready for upload in /admin/floors.',
    ARRAY['S18']::text[],
    'Civil Engineering department wing (north-west department block; 3 levels in OSM). Floors initialized from OSM building:levels=3; room-level geometry pending verification.',
    FALSE,
    'PUBLISHED'
  ),
  (
    'MANIT-B04-MECH',
    'MANIT-001',
    'Mechanical Engineering Department Block',
    'Mechanical Department; Department Block - Mechanical',
    'Academic',
    'Mechanical Engineering department wing (north-east department block; 3 levels in OSM).',
    '3 (Ground, First, Second)',
    'OSM_LEVELS_3',
    'PARTIALLY_VERIFIED'::public.verification_status,
    'relation/7232771',
    'matched_osm_candidate',
    'Direct OSM name match: relation/7232771 (''Mechanical Department'', 3 levels in OSM tags).',
    'Split from aggregate MANIT-B04 using named OSM department multipolygon; individual floor plans ready for upload in /admin/floors.',
    ARRAY['S18']::text[],
    'Mechanical Engineering department wing (north-east department block; 3 levels in OSM). Floors initialized from OSM building:levels=3; room-level geometry pending verification.',
    FALSE,
    'PUBLISHED'
  ),
  (
    'MANIT-B04-CHEM',
    'MANIT-001',
    'Metallurgical & Chemical Engineering Department Block',
    'Metallurgical and Chemical Department; MME & Chemical Block',
    'Academic',
    'Combined Materials & Metallurgical Engineering and Chemical Engineering block (south-west department block; 3 levels in OSM).',
    '3 (Ground, First, Second)',
    'OSM_LEVELS_3',
    'PARTIALLY_VERIFIED'::public.verification_status,
    'relation/7256246',
    'matched_osm_candidate',
    'Direct OSM name match: relation/7256246 (''Metallurgical and Chemical Department'', 3 levels in OSM tags).',
    'Split from aggregate MANIT-B04 using named OSM department multipolygon; individual floor plans ready for upload in /admin/floors.',
    ARRAY['S18']::text[],
    'Combined Materials & Metallurgical Engineering and Chemical Engineering block (south-west department block; 3 levels in OSM). Floors initialized from OSM building:levels=3; room-level geometry pending verification.',
    FALSE,
    'PUBLISHED'
  ),
  (
    'MANIT-B04-ELEC',
    'MANIT-001',
    'Electrical Engineering Department Block',
    'Electrical Department; Department Block - Electrical',
    'Academic',
    'Electrical Engineering department wing (south-east department block; 3 levels in OSM).',
    '3 (Ground, First, Second)',
    'OSM_LEVELS_3',
    'PARTIALLY_VERIFIED'::public.verification_status,
    'relation/7256247',
    'matched_osm_candidate',
    'Direct OSM name match: relation/7256247 (''Electrical Department'', 3 levels in OSM tags).',
    'Split from aggregate MANIT-B04 using named OSM department multipolygon; individual floor plans ready for upload in /admin/floors.',
    ARRAY['S18']::text[],
    'Electrical Engineering department wing (south-east department block; 3 levels in OSM). Floors initialized from OSM building:levels=3; room-level geometry pending verification.',
    FALSE,
    'PUBLISHED'
  )
ON CONFLICT (building_id) DO NOTHING;

-- 2. Building Aliases
INSERT INTO public.building_aliases (building_id, alias_name, publish_status)
VALUES
  ('MANIT-B04-CIVIL', 'Civil Department', 'PUBLISHED'),
  ('MANIT-B04-CIVIL', 'Department Block - Civil', 'PUBLISHED'),
  ('MANIT-B04-MECH', 'Mechanical Department', 'PUBLISHED'),
  ('MANIT-B04-MECH', 'Department Block - Mechanical', 'PUBLISHED'),
  ('MANIT-B04-CHEM', 'Metallurgical and Chemical Department', 'PUBLISHED'),
  ('MANIT-B04-CHEM', 'MME & Chemical Block', 'PUBLISHED'),
  ('MANIT-B04-ELEC', 'Electrical Department', 'PUBLISHED'),
  ('MANIT-B04-ELEC', 'Department Block - Electrical', 'PUBLISHED')
ON CONFLICT (building_id, alias_name) DO NOTHING;

-- 3. Link Departments if still unlinked (building_id IS NULL)
UPDATE public.departments SET building_id = 'MANIT-B04-CHEM' WHERE department_id IN ('DEP-03', 'DEP-11') AND building_id IS NULL;
UPDATE public.departments SET building_id = 'MANIT-B04-CIVIL' WHERE department_id = 'DEP-05' AND building_id IS NULL;
UPDATE public.departments SET building_id = 'MANIT-B04-ELEC' WHERE department_id = 'DEP-07' AND building_id IS NULL;
UPDATE public.departments SET building_id = 'MANIT-B04-MECH' WHERE department_id = 'DEP-13' AND building_id IS NULL;

-- 4. Initialize 3 individual floors per Department Block (Ground=0, First=1, Second=2)
INSERT INTO public.floors (
  floor_id,
  building_id,
  floor_name,
  floor_number,
  floor_order,
  local_width,
  local_height,
  verification_status,
  source_ids,
  notes,
  publish_status
)
VALUES
  ('FLR-B04-CIVIL-G', 'MANIT-B04-CIVIL', 'Ground Floor', 0, 0, 1000, 700, 'PARTIALLY_VERIFIED'::public.verification_status, ARRAY['S18']::text[], 'Level structure derived from OSM building:levels=3 on split department block; individual floor-plan upload and room coordinates pending.', 'PUBLISHED'),
  ('FLR-B04-CIVIL-1', 'MANIT-B04-CIVIL', 'First Floor', 1, 1, 1000, 700, 'PARTIALLY_VERIFIED'::public.verification_status, ARRAY['S18']::text[], 'Level structure derived from OSM building:levels=3 on split department block; individual floor-plan upload and room coordinates pending.', 'PUBLISHED'),
  ('FLR-B04-CIVIL-2', 'MANIT-B04-CIVIL', 'Second Floor', 2, 2, 1000, 700, 'PARTIALLY_VERIFIED'::public.verification_status, ARRAY['S18']::text[], 'Level structure derived from OSM building:levels=3 on split department block; individual floor-plan upload and room coordinates pending.', 'PUBLISHED'),
  ('FLR-B04-MECH-G', 'MANIT-B04-MECH', 'Ground Floor', 0, 0, 1000, 700, 'PARTIALLY_VERIFIED'::public.verification_status, ARRAY['S18']::text[], 'Level structure derived from OSM building:levels=3 on split department block; individual floor-plan upload and room coordinates pending.', 'PUBLISHED'),
  ('FLR-B04-MECH-1', 'MANIT-B04-MECH', 'First Floor', 1, 1, 1000, 700, 'PARTIALLY_VERIFIED'::public.verification_status, ARRAY['S18']::text[], 'Level structure derived from OSM building:levels=3 on split department block; individual floor-plan upload and room coordinates pending.', 'PUBLISHED'),
  ('FLR-B04-MECH-2', 'MANIT-B04-MECH', 'Second Floor', 2, 2, 1000, 700, 'PARTIALLY_VERIFIED'::public.verification_status, ARRAY['S18']::text[], 'Level structure derived from OSM building:levels=3 on split department block; individual floor-plan upload and room coordinates pending.', 'PUBLISHED'),
  ('FLR-B04-CHEM-G', 'MANIT-B04-CHEM', 'Ground Floor', 0, 0, 1000, 700, 'PARTIALLY_VERIFIED'::public.verification_status, ARRAY['S18']::text[], 'Level structure derived from OSM building:levels=3 on split department block; individual floor-plan upload and room coordinates pending.', 'PUBLISHED'),
  ('FLR-B04-CHEM-1', 'MANIT-B04-CHEM', 'First Floor', 1, 1, 1000, 700, 'PARTIALLY_VERIFIED'::public.verification_status, ARRAY['S18']::text[], 'Level structure derived from OSM building:levels=3 on split department block; individual floor-plan upload and room coordinates pending.', 'PUBLISHED'),
  ('FLR-B04-CHEM-2', 'MANIT-B04-CHEM', 'Second Floor', 2, 2, 1000, 700, 'PARTIALLY_VERIFIED'::public.verification_status, ARRAY['S18']::text[], 'Level structure derived from OSM building:levels=3 on split department block; individual floor-plan upload and room coordinates pending.', 'PUBLISHED'),
  ('FLR-B04-ELEC-G', 'MANIT-B04-ELEC', 'Ground Floor', 0, 0, 1000, 700, 'PARTIALLY_VERIFIED'::public.verification_status, ARRAY['S18']::text[], 'Level structure derived from OSM building:levels=3 on split department block; individual floor-plan upload and room coordinates pending.', 'PUBLISHED'),
  ('FLR-B04-ELEC-1', 'MANIT-B04-ELEC', 'First Floor', 1, 1, 1000, 700, 'PARTIALLY_VERIFIED'::public.verification_status, ARRAY['S18']::text[], 'Level structure derived from OSM building:levels=3 on split department block; individual floor-plan upload and room coordinates pending.', 'PUBLISHED'),
  ('FLR-B04-ELEC-2', 'MANIT-B04-ELEC', 'Second Floor', 2, 2, 1000, 700, 'PARTIALLY_VERIFIED'::public.verification_status, ARRAY['S18']::text[], 'Level structure derived from OSM building:levels=3 on split department block; individual floor-plan upload and room coordinates pending.', 'PUBLISHED')
ON CONFLICT (floor_id) DO NOTHING;

-- 5. Add non-destructive confirmed_manit outdoor_geometries referencing original OSM source
-- (Never updates osm_original rows directly, preserving source immutability.)
INSERT INTO public.outdoor_geometries (
  entity_type,
  entity_id,
  origin_kind,
  osm_id,
  osm_type,
  osm_tags,
  label,
  category,
  is_inside_campus,
  source_geometry_id,
  geom,
  publish_status
)
SELECT
  'building',
  m.building_id,
  'confirmed_manit'::public.geometry_origin,
  orig.osm_id,
  orig.osm_type,
  orig.osm_tags,
  m.label,
  'Academic',
  TRUE,
  orig.geometry_id,
  orig.geom,
  'PUBLISHED'::public.publish_status
FROM (
  VALUES
    ('MANIT-B04-CIVIL', 'relation/7256248', 'Civil Engineering Department Block'),
    ('MANIT-B04-MECH', 'relation/7232771', 'Mechanical Engineering Department Block'),
    ('MANIT-B04-CHEM', 'relation/7256246', 'Metallurgical & Chemical Engineering Department Block'),
    ('MANIT-B04-ELEC', 'relation/7256247', 'Electrical Engineering Department Block')
) AS m(building_id, osm_id, label)
JOIN public.outdoor_geometries orig
  ON orig.origin_kind = 'osm_original'
 AND orig.osm_id = m.osm_id
 AND orig.archived_at IS NULL
WHERE NOT EXISTS (
  SELECT 1
  FROM public.outdoor_geometries existing
  WHERE existing.entity_id = m.building_id
    AND existing.origin_kind IN ('confirmed_manit', 'published_app')
    AND existing.archived_at IS NULL
);

COMMIT;
