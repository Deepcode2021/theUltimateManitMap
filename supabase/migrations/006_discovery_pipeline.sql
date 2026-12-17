-- =============================================================================
-- Migration 006: Campus Data Discovery & Research Staging Pipeline
--
-- Non-destructive additive migration:
--   - Adds public.discovery_sources and public.discovery_candidates
--   - Enforces PostGIS geometry validity, FKs, unique keys, and indexes
--   - Enforces OWNER-only discovery approval/merge/reject via RLS (extensible
--     via system_settings for future ADMIN/REVIEWER authorization)
--   - Never auto-promotes staged discoveries into published campus tables
-- =============================================================================

-- 1. Extensible system settings for future ADMIN / REVIEWER discovery approvals (default: OWNER only)
INSERT INTO public.system_settings (setting_key, setting_value, description)
VALUES
  (
    'allow_admin_discovery_approve',
    'false'::jsonb,
    'Allow ADMIN role to approve, reject, merge, or promote discovery candidates (default false: OWNER only)'
  ),
  (
    'allow_reviewer_discovery_approve',
    'false'::jsonb,
    'Allow REVIEWER role to approve, reject, merge, or promote discovery candidates (default false: OWNER only)'
  )
ON CONFLICT (setting_key) DO NOTHING;

-- 2. Research Sources Registry
CREATE TABLE IF NOT EXISTS public.discovery_sources (
  discovery_source_id TEXT PRIMARY KEY,
  source_kind TEXT NOT NULL CHECK (
    source_kind IN (
      'osm_overpass',
      'osm_extract',
      'official_web',
      'official_pdf',
      'tender_doc',
      'manual_crosscheck',
      'licensed_imagery'
    )
  ),
  title TEXT NOT NULL,
  organization TEXT,
  source_url TEXT,
  license_type TEXT NOT NULL,
  attribution_text TEXT,
  robots_policy TEXT NOT NULL DEFAULT 'PERMITTED' CHECK (
    robots_policy IN (
      'PERMITTED',
      'ROBOTS_BLOCKED_MANUAL_ONLY',
      'API_ODBL',
      'NO_SCRAPE_REFERENCE_ONLY'
    )
  ),
  last_retrieved_at TIMESTAMPTZ,
  retrieval_notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES auth.users(id),
  updated_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT discovery_sources_id_format CHECK (discovery_source_id ~ '^[A-Za-z0-9_-]{3,80}$')
);

-- 3. Discovery Candidates Staging Table
CREATE TABLE IF NOT EXISTS public.discovery_candidates (
  candidate_id TEXT PRIMARY KEY,
  discovery_source_id TEXT NOT NULL REFERENCES public.discovery_sources(discovery_source_id) ON UPDATE CASCADE ON DELETE RESTRICT,
  source_record_key TEXT,
  source_url TEXT NOT NULL,
  retrieved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  license_type TEXT NOT NULL,
  attribution_text TEXT,
  entity_type TEXT NOT NULL CHECK (
    entity_type IN (
      'building',
      'building_alias',
      'department',
      'hostel',
      'facility',
      'entrance',
      'floor',
      'room',
      'outdoor_geometry',
      'campus_boundary'
    )
  ),
  proposed_name TEXT NOT NULL,
  alternate_names TEXT[] NOT NULL DEFAULT '{}',
  proposed_category TEXT,
  proposed_building_id TEXT REFERENCES public.buildings(building_id) ON UPDATE CASCADE ON DELETE SET NULL,
  proposed_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  evidence_summary TEXT NOT NULL,
  raw_excerpt TEXT,
  proposed_geom extensions.geometry(Geometry, 4326),
  centroid_lng DOUBLE PRECISION,
  centroid_lat DOUBLE PRECISION,
  matched_entity_type TEXT,
  matched_entity_id TEXT,
  match_method TEXT NOT NULL DEFAULT 'unmatched' CHECK (
    match_method IN (
      'exact_id',
      'exact_osm_id',
      'exact_name',
      'proximity_hint_review_only',
      'fuzzy_hint_review_only',
      'manual_link',
      'unmatched'
    )
  ),
  duplicate_of_candidate_id TEXT REFERENCES public.discovery_candidates(candidate_id) ON UPDATE CASCADE ON DELETE SET NULL,
  conflict_flags JSONB NOT NULL DEFAULT '[]'::jsonb,
  confidence TEXT NOT NULL DEFAULT 'LOW' CHECK (confidence IN ('LOW', 'MEDIUM', 'HIGH')),
  proposed_verification_status public.verification_status NOT NULL DEFAULT 'UNVERIFIED',
  decision_status TEXT NOT NULL DEFAULT 'NEW' CHECK (
    decision_status IN (
      'NEW',
      'NEEDS_REVIEW',
      'DUPLICATE',
      'APPROVED',
      'MERGED',
      'CREATED_NEW',
      'REJECTED'
    )
  ),
  decision_action TEXT CHECK (
    decision_action IS NULL OR decision_action IN ('APPROVE_MERGE', 'CREATE_NEW', 'REJECT', 'MARK_DUPLICATE')
  ),
  decision_note TEXT,
  promoted_change_id UUID REFERENCES public.data_changes(change_id) ON DELETE SET NULL,
  reviewed_by UUID REFERENCES auth.users(id),
  reviewed_by_email TEXT,
  reviewed_at TIMESTAMPTZ,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT discovery_candidates_id_format CHECK (candidate_id ~ '^[A-Za-z0-9_-]{3,80}$'),
  CONSTRAINT discovery_candidates_geom_valid CHECK (
    proposed_geom IS NULL OR extensions.ST_IsValid(proposed_geom)
  ),
  CONSTRAINT discovery_candidates_coords_range CHECK (
    (
      centroid_lng IS NULL
      AND centroid_lat IS NULL
    )
    OR
    (
      centroid_lng IS NOT NULL
      AND centroid_lat IS NOT NULL
      AND centroid_lng BETWEEN -180 AND 180
      AND centroid_lat BETWEEN -90 AND 90
    )
  )
);

-- 4. Indexes & Deduplication Constraints
CREATE INDEX IF NOT EXISTS idx_discovery_candidates_status
  ON public.discovery_candidates (decision_status, entity_type, retrieved_at DESC);
CREATE INDEX IF NOT EXISTS idx_discovery_candidates_source
  ON public.discovery_candidates (discovery_source_id);
CREATE INDEX IF NOT EXISTS idx_discovery_candidates_matched
  ON public.discovery_candidates (matched_entity_id)
  WHERE matched_entity_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_discovery_candidates_duplicate
  ON public.discovery_candidates (duplicate_of_candidate_id)
  WHERE duplicate_of_candidate_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_discovery_candidates_geom
  ON public.discovery_candidates USING GIST (proposed_geom);
CREATE UNIQUE INDEX IF NOT EXISTS idx_discovery_candidates_source_key_unique
  ON public.discovery_candidates (discovery_source_id, entity_type, source_record_key)
  WHERE source_record_key IS NOT NULL;

-- 5. Timestamp Maintenance Trigger
CREATE OR REPLACE FUNCTION public.touch_discovery_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_discovery_sources_updated_at ON public.discovery_sources;
CREATE TRIGGER trg_discovery_sources_updated_at
  BEFORE UPDATE ON public.discovery_sources
  FOR EACH ROW EXECUTE FUNCTION public.touch_discovery_updated_at();

-- 5b. Provenance & Evidence Immutability Guard on discovery_candidates
CREATE OR REPLACE FUNCTION public.prevent_discovery_candidate_provenance_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, extensions
AS $$
DECLARE
  v_changed_fields TEXT[] := '{}';
BEGIN
  IF NEW.candidate_id IS DISTINCT FROM OLD.candidate_id THEN
    v_changed_fields := array_append(v_changed_fields, 'candidate_id');
  END IF;
  IF NEW.discovery_source_id IS DISTINCT FROM OLD.discovery_source_id THEN
    v_changed_fields := array_append(v_changed_fields, 'discovery_source_id');
  END IF;
  IF NEW.source_record_key IS DISTINCT FROM OLD.source_record_key THEN
    v_changed_fields := array_append(v_changed_fields, 'source_record_key');
  END IF;
  IF NEW.source_url IS DISTINCT FROM OLD.source_url THEN
    v_changed_fields := array_append(v_changed_fields, 'source_url');
  END IF;
  IF NEW.retrieved_at IS DISTINCT FROM OLD.retrieved_at THEN
    v_changed_fields := array_append(v_changed_fields, 'retrieved_at');
  END IF;
  IF NEW.license_type IS DISTINCT FROM OLD.license_type THEN
    v_changed_fields := array_append(v_changed_fields, 'license_type');
  END IF;
  IF NEW.attribution_text IS DISTINCT FROM OLD.attribution_text THEN
    v_changed_fields := array_append(v_changed_fields, 'attribution_text');
  END IF;
  IF NEW.entity_type IS DISTINCT FROM OLD.entity_type THEN
    v_changed_fields := array_append(v_changed_fields, 'entity_type');
  END IF;
  IF NEW.proposed_name IS DISTINCT FROM OLD.proposed_name THEN
    v_changed_fields := array_append(v_changed_fields, 'proposed_name');
  END IF;
  IF NEW.alternate_names IS DISTINCT FROM OLD.alternate_names THEN
    v_changed_fields := array_append(v_changed_fields, 'alternate_names');
  END IF;
  IF NEW.proposed_category IS DISTINCT FROM OLD.proposed_category THEN
    v_changed_fields := array_append(v_changed_fields, 'proposed_category');
  END IF;
  IF NEW.proposed_building_id IS DISTINCT FROM OLD.proposed_building_id THEN
    v_changed_fields := array_append(v_changed_fields, 'proposed_building_id');
  END IF;
  IF NEW.proposed_payload IS DISTINCT FROM OLD.proposed_payload THEN
    v_changed_fields := array_append(v_changed_fields, 'proposed_payload');
  END IF;
  IF NEW.evidence_summary IS DISTINCT FROM OLD.evidence_summary THEN
    v_changed_fields := array_append(v_changed_fields, 'evidence_summary');
  END IF;
  IF NEW.raw_excerpt IS DISTINCT FROM OLD.raw_excerpt THEN
    v_changed_fields := array_append(v_changed_fields, 'raw_excerpt');
  END IF;
  IF NEW.proposed_geom IS DISTINCT FROM OLD.proposed_geom THEN
    v_changed_fields := array_append(v_changed_fields, 'proposed_geom');
  END IF;
  IF NEW.centroid_lng IS DISTINCT FROM OLD.centroid_lng THEN
    v_changed_fields := array_append(v_changed_fields, 'centroid_lng');
  END IF;
  IF NEW.centroid_lat IS DISTINCT FROM OLD.centroid_lat THEN
    v_changed_fields := array_append(v_changed_fields, 'centroid_lat');
  END IF;
  IF NEW.confidence IS DISTINCT FROM OLD.confidence THEN
    v_changed_fields := array_append(v_changed_fields, 'confidence');
  END IF;
  IF NEW.proposed_verification_status IS DISTINCT FROM OLD.proposed_verification_status THEN
    v_changed_fields := array_append(v_changed_fields, 'proposed_verification_status');
  END IF;

  IF array_length(v_changed_fields, 1) IS NOT NULL THEN
    RAISE EXCEPTION
      'Original discovery candidate evidence and provenance fields are immutable after insertion and cannot be modified: %',
      array_to_string(v_changed_fields, ', ');
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_discovery_candidates_immutable_provenance ON public.discovery_candidates;
CREATE TRIGGER trg_discovery_candidates_immutable_provenance
  BEFORE UPDATE ON public.discovery_candidates
  FOR EACH ROW EXECUTE FUNCTION public.prevent_discovery_candidate_provenance_mutation();

DROP TRIGGER IF EXISTS trg_discovery_candidates_updated_at ON public.discovery_candidates;
CREATE TRIGGER trg_discovery_candidates_updated_at
  BEFORE UPDATE ON public.discovery_candidates
  FOR EACH ROW EXECUTE FUNCTION public.touch_discovery_updated_at();

-- 6. RLS Authorization Helper (Strict OWNER-only initially, extensible via system_settings)
CREATE OR REPLACE FUNCTION public.can_manage_discovery_decisions()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_profiles p
    WHERE p.user_id = auth.uid()
      AND p.is_active = TRUE
      AND (
        p.role = 'OWNER'
        OR (
          p.role = 'ADMIN'
          AND EXISTS (
            SELECT 1 FROM public.system_settings s
            WHERE s.setting_key = 'allow_admin_discovery_approve'
              AND s.setting_value = 'true'::jsonb
          )
        )
        OR (
          p.role = 'REVIEWER'
          AND EXISTS (
            SELECT 1 FROM public.system_settings s
            WHERE s.setting_key = 'allow_reviewer_discovery_approve'
              AND s.setting_value = 'true'::jsonb
          )
        )
      )
  );
$$;

-- 7. Row Level Security Policies
ALTER TABLE public.discovery_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.discovery_candidates ENABLE ROW LEVEL SECURITY;

-- Public visitors have ZERO access to discovery staging tables.
-- Active admins can inspect research sources and candidates.
DROP POLICY IF EXISTS "discovery_sources_admin_read" ON public.discovery_sources;
CREATE POLICY "discovery_sources_admin_read" ON public.discovery_sources
  FOR SELECT USING (public.is_admin_active());

DROP POLICY IF EXISTS "discovery_sources_stage_insert" ON public.discovery_sources;
CREATE POLICY "discovery_sources_stage_insert" ON public.discovery_sources
  FOR INSERT WITH CHECK (public.current_app_role() IN ('OWNER', 'ADMIN', 'EDITOR'));

DROP POLICY IF EXISTS "discovery_sources_owner_update" ON public.discovery_sources;
CREATE POLICY "discovery_sources_owner_update" ON public.discovery_sources
  FOR UPDATE USING (public.can_manage_discovery_decisions())
  WITH CHECK (public.can_manage_discovery_decisions());

DROP POLICY IF EXISTS "discovery_candidates_admin_read" ON public.discovery_candidates;
CREATE POLICY "discovery_candidates_admin_read" ON public.discovery_candidates
  FOR SELECT USING (public.is_admin_active());

-- Editors/Admins/Owner can stage unapproved candidates (never pre-approved/merged)
DROP POLICY IF EXISTS "discovery_candidates_stage_insert" ON public.discovery_candidates;
CREATE POLICY "discovery_candidates_stage_insert" ON public.discovery_candidates
  FOR INSERT WITH CHECK (
    public.current_app_role() IN ('OWNER', 'ADMIN', 'EDITOR')
    AND decision_status IN ('NEW', 'NEEDS_REVIEW', 'DUPLICATE')
    AND reviewed_by IS NULL
    AND promoted_change_id IS NULL
  );

-- Only OWNER (or explicitly authorized roles in system_settings) can approve, reject, merge, or promote
DROP POLICY IF EXISTS "discovery_candidates_owner_decide" ON public.discovery_candidates;
CREATE POLICY "discovery_candidates_owner_decide" ON public.discovery_candidates
  FOR UPDATE USING (public.can_manage_discovery_decisions())
  WITH CHECK (public.can_manage_discovery_decisions());
