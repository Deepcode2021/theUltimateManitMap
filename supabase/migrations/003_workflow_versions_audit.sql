-- Migration 003: Draft/Review/Publish Workflow, Record Versions, Audit Log & System Settings

CREATE TABLE IF NOT EXISTS public.data_changes (
  change_id UUID PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('CREATE', 'UPDATE', 'ARCHIVE', 'RESTORE', 'GEOMETRY_EDIT', 'FLOOR_EDIT', 'IMPORT')),
  status public.publish_status NOT NULL DEFAULT 'DRAFT',
  summary TEXT NOT NULL,
  previous_data JSONB,
  proposed_data JSONB NOT NULL,
  geometry_geojson JSONB,
  review_comment TEXT,
  submitted_by UUID REFERENCES auth.users(id),
  submitted_by_email TEXT,
  reviewed_by UUID REFERENCES auth.users(id),
  reviewed_by_email TEXT,
  reviewed_at TIMESTAMPTZ,
  published_by UUID REFERENCES auth.users(id),
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.record_versions (
  version_id UUID PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  version_number INTEGER NOT NULL,
  snapshot JSONB NOT NULL,
  geometry_snapshot JSONB,
  change_id UUID REFERENCES public.data_changes(change_id),
  published_by UUID REFERENCES auth.users(id),
  published_by_email TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (entity_type, entity_id, version_number)
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  log_id UUID PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  actor_id UUID REFERENCES auth.users(id),
  actor_email TEXT NOT NULL,
  actor_role public.app_role NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action public.audit_action NOT NULL,
  previous_values JSONB,
  new_values JSONB,
  review_status TEXT,
  publish_status public.publish_status,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.system_settings (
  setting_key TEXT PRIMARY KEY,
  setting_value JSONB NOT NULL,
  description TEXT,
  updated_by UUID REFERENCES auth.users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.system_settings (setting_key, setting_value, description)
VALUES
  ('allow_admin_direct_publish', 'true'::jsonb, 'Allow ADMIN role to publish approved records directly'),
  ('allow_reviewer_publish', 'true'::jsonb, 'Allow REVIEWER role to publish immediately upon approval'),
  ('require_valid_geometry_for_publish', 'true'::jsonb, 'Require ST_IsValid / topological geometry check before publishing'),
  ('campus_default_view', '{"center": [77.4083382, 23.2142858], "zoom": 15.3}'::jsonb, 'Initial MapLibre center and zoom')
ON CONFLICT (setting_key) DO NOTHING;

-- Immutability triggers on audit_logs and record_versions
CREATE OR REPLACE FUNCTION public.prevent_history_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'Audit logs and published record versions are append-only and cannot be modified or deleted.';
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_history_mutation();

DROP TRIGGER IF EXISTS trg_record_versions_immutable ON public.record_versions;
CREATE TRIGGER trg_record_versions_immutable
  BEFORE UPDATE OR DELETE ON public.record_versions
  FOR EACH ROW EXECUTE FUNCTION public.prevent_history_mutation();

CREATE INDEX IF NOT EXISTS idx_data_changes_status ON public.data_changes (status, entity_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_record_versions_entity ON public.record_versions (entity_type, entity_id, version_number DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON public.audit_logs (entity_type, entity_id);
