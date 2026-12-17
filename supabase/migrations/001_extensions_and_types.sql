-- Migration 001: Extensions Schema, PostGIS, and Domain Enum Types
-- Keeps PostGIS isolated inside dedicated `extensions` schema per Supabase security best practices.

CREATE SCHEMA IF NOT EXISTS extensions;

CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'app_role') THEN
    CREATE TYPE public.app_role AS ENUM ('OWNER', 'ADMIN', 'EDITOR', 'REVIEWER');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'publish_status') THEN
    CREATE TYPE public.publish_status AS ENUM (
      'DRAFT',
      'PENDING_REVIEW',
      'APPROVED',
      'PUBLISHED',
      'REJECTED',
      'ARCHIVED'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'verification_status') THEN
    CREATE TYPE public.verification_status AS ENUM (
      'VERIFIED',
      'PARTIALLY_VERIFIED',
      'UNVERIFIED',
      'NOT_FOUND',
      'CONFLICTING'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'geometry_origin') THEN
    CREATE TYPE public.geometry_origin AS ENUM (
      'osm_original',
      'confirmed_manit',
      'proposed_app',
      'published_app'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'indoor_node_type') THEN
    CREATE TYPE public.indoor_node_type AS ENUM (
      'room_entrance',
      'corridor_junction',
      'stairs',
      'lift',
      'building_entrance',
      'door',
      'ramp',
      'other'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'audit_action') THEN
    CREATE TYPE public.audit_action AS ENUM (
      'CREATE',
      'UPDATE',
      'SUBMIT_REVIEW',
      'APPROVE',
      'REJECT',
      'PUBLISH',
      'ARCHIVE',
      'RESTORE',
      'IMPORT',
      'UPLOAD',
      'ROLE_CHANGE',
      'SETTINGS_CHANGE'
    );
  END IF;
END
$$;
