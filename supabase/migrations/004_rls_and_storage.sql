-- Migration 004: Row Level Security (RLS), Role Helpers & Storage Policies
-- Re-runnable via DROP POLICY IF EXISTS before policy creation.

CREATE OR REPLACE FUNCTION public.current_app_role()
RETURNS public.app_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role
  FROM public.admin_profiles
  WHERE user_id = auth.uid() AND is_active = TRUE
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_admin_active()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_profiles
    WHERE user_id = auth.uid() AND is_active = TRUE
  );
$$;

CREATE OR REPLACE FUNCTION public.can_publish_records()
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
        OR p.role = 'ADMIN'
        OR (p.role = 'REVIEWER' AND p.can_publish_directly = TRUE)
      )
  );
$$;

-- Enable RLS across all tables
ALTER TABLE public.admin_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.campuses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.buildings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.building_aliases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hostels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.floors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entrances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.outdoor_geometries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.indoor_geometries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.indoor_navigation_nodes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.indoor_navigation_edges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.data_changes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.record_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;

-- 1. Admin profiles: only active admins can view their own; OWNER manages all profiles
DROP POLICY IF EXISTS "admin_profiles_read_own_or_owner" ON public.admin_profiles;
CREATE POLICY "admin_profiles_read_own_or_owner" ON public.admin_profiles
  FOR SELECT USING (auth.uid() = user_id OR public.current_app_role() = 'OWNER');

DROP POLICY IF EXISTS "admin_profiles_owner_manage" ON public.admin_profiles;
CREATE POLICY "admin_profiles_owner_manage" ON public.admin_profiles
  FOR ALL USING (public.current_app_role() = 'OWNER')
  WITH CHECK (public.current_app_role() = 'OWNER');

-- 2. Sources: public read, active admin/editor write
DROP POLICY IF EXISTS "sources_public_read" ON public.sources;
CREATE POLICY "sources_public_read" ON public.sources
  FOR SELECT USING (TRUE);

DROP POLICY IF EXISTS "sources_admin_write" ON public.sources;
CREATE POLICY "sources_admin_write" ON public.sources
  FOR ALL USING (public.current_app_role() IN ('OWNER', 'ADMIN', 'EDITOR'))
  WITH CHECK (public.current_app_role() IN ('OWNER', 'ADMIN', 'EDITOR'));

-- 3. Public published-only read policies & role-based write policies for campus content tables
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'campuses',
    'buildings',
    'building_aliases',
    'departments',
    'hostels',
    'floors',
    'rooms',
    'entrances',
    'facilities',
    'outdoor_geometries',
    'indoor_geometries',
    'indoor_navigation_nodes',
    'indoor_navigation_edges'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_read_published_or_admin', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT USING ( (publish_status = ''PUBLISHED'' AND archived_at IS NULL) OR public.is_admin_active() );',
      tbl || '_read_published_or_admin', tbl
    );

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_role_insert', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT WITH CHECK (
        (public.current_app_role() IN (''OWNER'', ''ADMIN''))
        OR (public.current_app_role() = ''EDITOR'' AND publish_status IN (''DRAFT'', ''PENDING_REVIEW''))
      );',
      tbl || '_role_insert', tbl
    );

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_role_update', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR UPDATE USING (
        (public.current_app_role() IN (''OWNER'', ''ADMIN''))
        OR (public.current_app_role() = ''EDITOR'' AND publish_status IN (''DRAFT'', ''REJECTED''))
        OR (public.current_app_role() = ''REVIEWER'' AND publish_status IN (''PENDING_REVIEW'', ''APPROVED''))
      ) WITH CHECK (
        (public.current_app_role() IN (''OWNER'', ''ADMIN''))
        OR (public.current_app_role() = ''EDITOR'' AND publish_status IN (''DRAFT'', ''PENDING_REVIEW''))
        OR (public.current_app_role() = ''REVIEWER'' AND (publish_status IN (''APPROVED'', ''REJECTED'') OR (publish_status = ''PUBLISHED'' AND public.can_publish_records())))
      );',
      tbl || '_role_update', tbl
    );
  END LOOP;
END
$$;

-- 4. Data Changes queue
DROP POLICY IF EXISTS "data_changes_admin_read" ON public.data_changes;
CREATE POLICY "data_changes_admin_read" ON public.data_changes
  FOR SELECT USING (public.is_admin_active());

DROP POLICY IF EXISTS "data_changes_insert_role" ON public.data_changes;
CREATE POLICY "data_changes_insert_role" ON public.data_changes
  FOR INSERT WITH CHECK (
    public.current_app_role() IN ('OWNER', 'ADMIN', 'EDITOR')
    AND (
      public.current_app_role() IN ('OWNER', 'ADMIN')
      OR status IN ('DRAFT', 'PENDING_REVIEW')
    )
  );

DROP POLICY IF EXISTS "data_changes_update_role" ON public.data_changes;
CREATE POLICY "data_changes_update_role" ON public.data_changes
  FOR UPDATE USING (
    (public.current_app_role() IN ('OWNER', 'ADMIN'))
    OR (public.current_app_role() = 'EDITOR' AND status IN ('DRAFT', 'REJECTED'))
    OR (public.current_app_role() = 'REVIEWER' AND status IN ('PENDING_REVIEW', 'APPROVED'))
  )
  WITH CHECK (
    public.current_app_role() IN ('OWNER', 'ADMIN')
    OR (public.current_app_role() = 'EDITOR' AND status IN ('DRAFT', 'PENDING_REVIEW'))
    OR (public.current_app_role() = 'REVIEWER' AND (status IN ('APPROVED', 'REJECTED') OR (status = 'PUBLISHED' AND public.can_publish_records())))
  );

-- 5. Record Versions & Audit Logs (append-only)
DROP POLICY IF EXISTS "record_versions_admin_read" ON public.record_versions;
CREATE POLICY "record_versions_admin_read" ON public.record_versions
  FOR SELECT USING (public.is_admin_active());

DROP POLICY IF EXISTS "record_versions_publisher_insert" ON public.record_versions;
CREATE POLICY "record_versions_publisher_insert" ON public.record_versions
  FOR INSERT WITH CHECK (public.can_publish_records());

DROP POLICY IF EXISTS "audit_logs_admin_read" ON public.audit_logs;
CREATE POLICY "audit_logs_admin_read" ON public.audit_logs
  FOR SELECT USING (public.is_admin_active());

DROP POLICY IF EXISTS "audit_logs_admin_insert" ON public.audit_logs;
CREATE POLICY "audit_logs_admin_insert" ON public.audit_logs
  FOR INSERT WITH CHECK (public.is_admin_active() AND actor_id = auth.uid());

-- 6. System Settings (OWNER write, active admin read)
DROP POLICY IF EXISTS "system_settings_admin_read" ON public.system_settings;
CREATE POLICY "system_settings_admin_read" ON public.system_settings
  FOR SELECT USING (public.is_admin_active());

DROP POLICY IF EXISTS "system_settings_owner_write" ON public.system_settings;
CREATE POLICY "system_settings_owner_write" ON public.system_settings
  FOR ALL USING (public.current_app_role() = 'OWNER')
  WITH CHECK (public.current_app_role() = 'OWNER');

-- 7. Supabase Storage Bucket for Floor Plans & Documents
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'campus-assets',
  'campus-assets',
  TRUE,
  15728640, -- 15 MB max upload
  ARRAY['application/pdf', 'image/png', 'image/jpeg', 'image/svg+xml', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "campus_assets_public_read" ON storage.objects;
CREATE POLICY "campus_assets_public_read" ON storage.objects
  FOR SELECT USING (bucket_id = 'campus-assets');

DROP POLICY IF EXISTS "campus_assets_admin_upload" ON storage.objects;
CREATE POLICY "campus_assets_admin_upload" ON storage.objects
  FOR INSERT WITH CHECK (
    bucket_id = 'campus-assets'
    AND public.current_app_role() IN ('OWNER', 'ADMIN', 'EDITOR')
  );

DROP POLICY IF EXISTS "campus_assets_admin_update" ON storage.objects;
CREATE POLICY "campus_assets_admin_update" ON storage.objects
  FOR UPDATE USING (
    bucket_id = 'campus-assets'
    AND public.current_app_role() IN ('OWNER', 'ADMIN')
  )
  WITH CHECK (
    bucket_id = 'campus-assets'
    AND public.current_app_role() IN ('OWNER', 'ADMIN')
  );

DROP POLICY IF EXISTS "campus_assets_admin_delete" ON storage.objects;
CREATE POLICY "campus_assets_admin_delete" ON storage.objects
  FOR DELETE USING (
    bucket_id = 'campus-assets'
    AND public.current_app_role() IN ('OWNER', 'ADMIN')
  );
