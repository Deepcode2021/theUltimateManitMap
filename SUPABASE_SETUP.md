# Supabase & Admin Setup Guide

## 1. Create Supabase Project & Configure Environment

1. Create a new Supabase project at [https://supabase.com](https://supabase.com).
2. Copy `.env.example` to `.env.local`:
   ```bash
   cp .env.example .env.local
   ```
3. Fill in your project credentials in `.env.local`:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (server-side secret only — never expose in client variables)

## 2. Apply SQL Migrations (PostgreSQL + PostGIS + RLS + Storage)

Run the migrations in numerical order inside the Supabase SQL Editor (or via Supabase CLI `supabase db push`):

1. `supabase/migrations/001_extensions_and_types.sql` — creates `extensions` schema, enables `postgis` & `pgcrypto`, and defines domain enums.
2. `supabase/migrations/002_core_campus_schema.sql` — creates `admin_profiles`, `campuses`, `buildings`, `building_aliases`, `departments`, `hostels`, `floors`, `rooms`, `entrances`, `facilities`, `outdoor_geometries`, `indoor_geometries`, `indoor_navigation_nodes`, `indoor_navigation_edges`, and immutability triggers protecting `osm_original` geometry.
3. `supabase/migrations/003_workflow_versions_audit.sql` — creates `data_changes`, `record_versions`, `audit_logs`, `system_settings`, and append-only triggers.
4. `supabase/migrations/004_rls_and_storage.sql` — enables RLS across all tables, restricts public visitors to `PUBLISHED` non-archived rows, enforces role permissions (`OWNER`, `ADMIN`, `EDITOR`, `REVIEWER`), and configures the `campus-assets` storage bucket.

## 3. Seed Processed Campus Data

Generate `supabase/seed.sql` from the processed MANIT datasets and execute it in the Supabase SQL Editor:

```bash
python scripts/generate_supabase_seed.py
```

Then run `supabase/seed.sql` in SQL Editor. This imports the 43 buildings, 24 departments/centres, 12 hostels, 6 floors, linked rooms, 12 facilities, 20 sources, and campus OSM geometries (`origin_kind = 'osm_original'`).

## 4. Provision the Initial Owner Account

There is **no public administrator sign-up**. Create the initial `OWNER` securely from the terminal using `SUPABASE_SERVICE_ROLE_KEY`:

```bash
node scripts/bootstrap_owner.mjs --email owner@manit.ac.in --password "YourStrongPasswordHere123!" --name "Campus Map Owner"
```

After provisioning, sign in at `/admin/login`. Inside `/admin/settings`, the `OWNER` can invite or manage additional `ADMIN`, `EDITOR`, and `REVIEWER` accounts.
