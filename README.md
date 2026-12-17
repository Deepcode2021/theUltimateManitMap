# MANIT Digital Campus Map — Bhopal

An **evidence-first GIS campus map, institutional directory, indoor-mapping platform, Admin CMS, and campus data-discovery pipeline** for **Maulana Azad National Institute of Technology (MANIT), Bhopal**.

Built to represent real OpenStreetMap geometries, verified institutional datasets, and admin-managed updates transparently—never fabricating missing buildings, indoor floor plans, room layouts, or automated proximity guesses.

---

## Table of Contents

1. [Project Status & Overall Completion](#1-project-status--overall-completion)
2. [Technology Stack](#2-technology-stack)
3. [System Architecture & Data Flow](#3-system-architecture--data-flow)
4. [Complete Repository Folder Structure](#4-complete-repository-folder-structure)
5. [Core Features](#5-core-features)
6. [Routes & API Reference](#6-routes--api-reference)
7. [Database Schema & Migrations (PostgreSQL + PostGIS)](#7-database-schema--migrations-postgresql--postgis)
8. [Dataset, GIS & Discovery Inventory](#8-dataset-gis--discovery-inventory)
9. [Security, RBAC & Source Protection Rules](#9-security-rbac--source-protection-rules)
10. [Setup, Running & Verification Commands](#10-setup-running--verification-commands)
11. [Known Gaps & Next Milestones](#11-known-gaps--next-milestones)

---

## 1. Project Status & Overall Completion

The project combines an **end-to-end full-stack web platform** with an **ongoing campus ground-truth data collection & verification dataset**:

| Track | Completion | Status Summary |
| --- | :---: | --- |
| **Web Application, GIS UI & Admin CMS** | **~90–95%** | Public Map, Search, Directory, Location Panel, Indoor UI shell, Protected Admin Panel (13 tools), Terra Draw Geometry Editor, Indoor Floor Editor, Import/Export, Review Queue, History/Restore, and Discovery Pipeline UI + Spatial Preview are implemented and verified (`typecheck`, `lint`, `21/21` Vitest tests passing). |
| **Backend Database & Migrations (`supabase/`)** | **~95%** | Migrations `001`–`005` + `seed.sql` cover schema, PostGIS, RLS, storage, and department block splits. Migration `006_discovery_pipeline.sql` (including coordinate checks and `BEFORE UPDATE` provenance trigger) is finalized and tested locally; pending manual execution in Supabase SQL Editor. |
| **Ground-Truth Outdoor Data & OSM Linking** | **~35%** | All `168` inside-campus OSM footprints and roads/paths/POIs are extracted (`3,301` total OSM buildings in viewport). `16/47` campus buildings have 1-to-1 `matched_osm_candidate` links, `6/47` are flagged `review_needed`, and `25/47` remain `unmatched`. `7/24` departments/centres are linked to buildings. |
| **Indoor Floor Plans & Room Spatial Geometry** | **~15%** | Data model, Supabase Storage asset uploader, floor-local `[x, y]` coordinate editor, and `FloorSelector` UI are complete. `18` floor shells, `15` text room entries, and `38` LRC text spaces are recorded, while `0` verified CAD/SVG/image floor plans or spatial room polygons exist yet (`public/floor-plans/` intentionally contains no fabricated plans). |
| **Outdoor-to-Indoor Pedestrian Wayfinding** | **~20%** | PostGIS `indoor_navigation_nodes` and `indoor_navigation_edges` schema tables exist (`002_core_campus_schema.sql`); interactive multi-floor pathfinding solver & graph UI remain planned for Phase 3/4. |

**Overall Project Readiness:**
- **Software Platform:** Production-structured MVP+ (~90–95% complete).
- **Verified Campus Content:** Early-to-mid data verification stage (~30–40% of real-world MANIT buildings/departments/floors surveyed & confirmed).

---

## 2. Technology Stack

| Layer | Technologies & Versions (`package.json`) |
| --- | --- |
| **Framework & Runtime** | Next.js `15.3.2` (App Router, Turbopack/Webpack, Middleware), React `19.0.0`, TypeScript `5.8.2` |
| **Styling & Icons** | Tailwind CSS `4.0.14` (`@tailwindcss/postcss`), `lucide-react` `0.487.0` |
| **Interactive GIS & Drawing** | `maplibre-gl` `5.3.0`, `terra-draw` `1.4.0`, `terra-draw-maplibre-gl-adapter` `1.0.3` |
| **Backend & Auth** | Supabase (`@supabase/supabase-js` `2.49.4`, `@supabase/ssr` `0.6.1`), PostgreSQL + PostGIS (`extensions` schema), Supabase Storage (`campus-assets`), PostgreSQL Row Level Security (RLS) |
| **Validation & Excel Processing** | `zod` `3.24.2`, `exceljs` `4.4.0` |
| **Offline Data & Research Scripts** | Python 3 (stdlib `xml.etree.ElementTree`, `urllib.robotparser`, `csv`, `json`, plus `openpyxl` for `.xlsx`), Node.js ESM (`scripts/bootstrap_owner.mjs`) |
| **Testing & Quality** | Vitest `^3.1.1`, ESLint `9.22.0` (`eslint-config-next` `15.3.2`), TypeScript `tsc --noEmit` |

---

## 3. System Architecture & Data Flow

```text
┌────────────────────────────────────────────────────────────────────────────┐
│ 1. OFFLINE & RESEARCH PIPELINE (scripts/)                                 │
│  maint ka map docs resources/ (Untouched raw map.osm, XLSX, CSVs, DOCX)    │
│   ├─ process_osm.py          -> public/geojson/*.geojson (6 layers)        │
│   ├─ import_campus_data.py   -> data/processed/*.json + annotated GeoJSON  │
│   ├─ generate_supabase_seed.py -> supabase/seed.sql                        │
│   └─ run_discovery_pipeline.py -> data/processed/discovery_bundle.{json,   │
│                                   csv,geojson} (OSM/Overpass + manit.ac.in)│
└────────────────────────────────────┬───────────────────────────────────────┘
                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│ 2. POSTGRESQL + POSTGIS + SUPABASE AUTH + STORAGE (supabase/migrations/)   │
│  - Campus records + split dept blocks + outdoor/indoor geometry + versions │
│  - Draft / Review / Publish / Archive state machine (`data_changes`)       │
│  - Append-only `audit_logs` & `record_versions`                            │
│  - Discovery staging (`discovery_sources`, `discovery_candidates` + RLS)   │
└──────────────┬───────────────────────────────────────────┬─────────────────┘
               │ (Published, non-archived only)            │ (Authenticated RBAC)
               ▼                                           ▼
┌──────────────────────────────────────┐   ┌─────────────────────────────────┐
│ 3. PUBLIC CAMPUS MAP (`/`)           │   │ 4. ADMIN CMS (`/admin/*`)       │
│  - `lib/data-loader.ts` (SSR + live  │   │  - Middleware + `requireAdminApi  │
│    Supabase fallback to snapshot)    │   │    Auth` RBAC enforcement       │
│  - `/api/public/campus` (published   │   │  - CRUD managers, Terra Draw    │
│    non-OSM geometries overlay)       │   │    Map Editor, Indoor Editor    │
│  - MapLibre GL JS + Search + Indoor  │   │  - Data Discovery + Visual Map  │
│    Navigator + Location Info Panel   │   │    Comparison Preview           │
└──────────────────────────────────────┘   └─────────────────────────────────┘
```

### Key Architectural Decisions

- **Offline-Resilient Cartography (`features/map/mapStyle.ts`):** Uses self-contained local GeoJSON sources (`public/geojson/*.geojson`) and HTML `maplibregl.Marker` white pill labels (at `zoom >= 15.1`) rather than external PBF glyph servers, preventing network/console failures in restricted or offline environments. Online OSM raster tiles are an optional toggle.
- **Live Public Overlay & Label Merging (`lib/data-loader.ts`, `app/api/public/campus/route.ts`):** Published non-OSM edits from `outdoor_geometries` and Supabase `buildings` merge dynamically into `namedOsmBuildings` and `/api/public/campus` so newly published buildings (such as `Hostel 10`) appear with full category styling, clickable selection highlights, and white landmark label pills.
- **Immutable Original OSM Protection:** `osm_original` geometries are never edited destructively. Corrections are stored separately as `proposed_app`, `confirmed_manit`, or `published_app` records with full provenance.
- **Dual-Layer Safety:** Admin actions enforce RBAC both in Next.js server routes (`lib/admin/auth.ts`, `lib/admin/permissions.ts`) and PostgreSQL RLS policies (`004_rls_and_storage.sql`, `006_discovery_pipeline.sql`). Without `.env.local` Supabase credentials, the public campus map safely runs on processed snapshots while admin routes stay locked.

---

## 4. Complete Repository Folder Structure

```text
manit_map/
├── .env.example                        # Template for Supabase URL, publishable/anon key & service-role key
├── ARCHITECTURE.md                     # Architectural overview
├── DATA_DICTIONARY.md                  # Source, GeoJSON & processed schema reference
├── ROADMAP.md                          # Completed phases & upcoming milestones
├── SUPABASE_SETUP.md                   # Step-by-step Supabase provisioning & seed guide
├── middleware.ts                       # Edge auth gate protecting /admin/* and /api/admin/*
├── next.config.ts                      # Next.js config (StrictMode, external exceljs package)
├── package.json                        # Scripts & dependencies
├── tsconfig.json                       # TypeScript compiler config
├── vitest.config.ts                    # Vitest test runner config
│
├── app/
│   ├── globals.css                     # Tailwind CSS v4 & MapLibre GL CSS imports
│   ├── icon.svg                        # App icon
│   ├── layout.tsx                      # Root HTML/Body layout (`suppressHydrationWarning` for extensions)
│   ├── page.tsx                        # Dynamic Server Component entry for public campus map
│   ├── admin/
│   │   ├── login/page.tsx              # Admin login page (no unrestricted public signup)
│   │   └── (protected)/
│   │       ├── layout.tsx              # Admin shell layout & auth check
│   │       ├── error.tsx               # Admin error boundary
│   │       ├── page.tsx                # Dashboard (live KPIs, completeness, recent audit log)
│   │       ├── buildings/page.tsx      # Building Manager route
│   │       ├── data-import/page.tsx    # Import / Export route
│   │       ├── departments/page.tsx    # Department Manager route
│   │       ├── discovery/page.tsx      # Campus Data Discovery & Spatial Preview route
│   │       ├── facilities/page.tsx     # Facilities & POIs Manager route
│   │       ├── floors/page.tsx         # Indoor Floor & Plan Editor route
│   │       ├── history/page.tsx        # Audit Log & Version Restore route
│   │       ├── hostels/page.tsx        # Hostel Manager route
│   │       ├── map/page.tsx            # Map Geometry Editor route (MapLibre + Terra Draw)
│   │       ├── review/page.tsx         # Draft / Review / Publish Queue route
│   │       ├── rooms/page.tsx          # Room & Space Manager route
│   │       └── settings/page.tsx       # Roles & System Settings route (OWNER controls)
│   └── api/
│       ├── public/campus/route.ts      # Public read-only published non-OSM geometry GeoJSON API
│       └── admin/
│           ├── buildings/route.ts      # Create/update & archive/restore buildings
│           ├── discovery/route.ts      # Load bundle, stage manual leads, apply OWNER decisions
│           ├── discovery/export/route.ts # CSV & ODbL-attributed GeoJSON candidate exports
│           ├── entities/route.ts       # Department, hostel, floor, room, facility, entrance CRUD
│           ├── export/route.ts         # Export GeoJSON & XLSX workbooks
│           ├── geometries/route.ts     # Save (`POST`) & soft-archive (`DELETE`) outdoor/indoor sketches
│           ├── import/route.ts         # Parse, validate, preview & confirm XLSX/CSV/GeoJSON imports
│           ├── logout/route.ts         # Sign out admin session
│           ├── overview/route.ts       # Admin dashboard snapshot metrics API
│           ├── review/route.ts         # Approve, reject, submit for review & publish changes
│           ├── settings/route.ts       # Update system settings & admin role assignments (OWNER)
│           └── upload/route.ts         # Upload floor plans/assets to Supabase Storage (`campus-assets`)
│
├── components/
│   ├── admin/
│   │   ├── AdminLoginForm.tsx          # Email/password login form with error reporting
│   │   └── AdminShell.tsx              # Admin navigation sidebar & role badge header
│   └── ui/
│       └── Badge.tsx                   # Status, verification & classification pill badges
│
├── features/
│   ├── admin/
│   │   ├── AdminMapEditor.tsx          # MapLibre + Terra Draw editor (anti-recursion + sketch delete)
│   │   ├── BuildingManagerClient.tsx   # Building CRUD, aliases, OSM linking & dependency-safe archive
│   │   ├── DataImportClient.tsx        # Multi-step XLSX/CSV/GeoJSON validator & importer UI
│   │   ├── DiscoveryClient.tsx         # Discovery queue, evidence, context comparison & OWNER controls
│   │   ├── DiscoveryPreviewMap.tsx     # MapLibre spatial preview comparing candidate vs target & nearby
│   │   ├── EntityManagerClient.tsx     # Reusable CRUD for departments, hostels & facilities
│   │   ├── FloorEditorClient.tsx       # Floor-local [x,y] SVG canvas, asset upload & feature archiving
│   │   ├── HistoryClient.tsx           # Version history diff viewer, restore & immutable audit trail
│   │   ├── ReviewQueueClient.tsx       # Pending changes inspection, review comments & publish actions
│   │   ├── RoomManagerClient.tsx       # Room CRUD with floor/building/department validation
│   │   └── SettingsClient.tsx          # Owner system settings & admin role delegation controls
│   ├── indoor/
│   │   ├── FloorSelector.tsx           # Multi-floor tab switcher
│   │   └── IndoorNavigatorModal.tsx    # Indoor space explorer & honest availability state
│   ├── location-panel/
│   │   └── LocationInfoPanel.tsx       # Right floating / mobile bottom sheet location inspector
│   ├── map/
│   │   ├── CampusMap.tsx               # Public MapLibre canvas, layer toggles, highlights & pill markers
│   │   ├── MapControls.tsx             # Zoom in/out, fit campus, compass reset & online tiles toggle
│   │   └── mapStyle.ts                 # Category colors, highlights & offline-first style spec
│   ├── search/
│   │   └── UniversalSearchBar.tsx      # Instant search across buildings, depts, hostels, rooms & POIs
│   ├── sidebar/
│   │   ├── CampusSidebar.tsx           # Explore, Directory, Layers, Review & Data Audit sidebar
│   │   └── LayerControls.tsx           # Toggle map layers (matched, review, unidentified, roads, POIs)
│   └── workspace/
│       └── CampusMapWorkspace.tsx      # Responsive desktop/mobile shell coordinating map & panels
│
├── lib/
│   ├── data-loader.ts                  # Loads SSR processed snapshot + live Supabase + label merging
│   ├── search.ts                       # Multi-entity normalized search indexer & scorer
│   ├── types.ts                        # Public GIS & dataset TypeScript types
│   ├── supabase/
│   │   ├── client.ts                   # Browser Supabase client (publishable key only)
│   │   ├── config.ts                   # Strict env var validation & public/service config helpers
│   │   └── server.ts                   # Server cookie client & service-role client (server-only)
│   └── admin/
│       ├── auth.ts                     # `requireAdminApiAuth` session + active role verification
│       ├── geometry.ts                 # GeoJSON polygon/ring/self-intersection & floor-local validators
│       ├── importer.ts                 # ExcelJS / CSV / GeoJSON parser, duplicate & FK validation
│       ├── permissions.ts              # Role permission matrix (`OWNER`, `ADMIN`, `EDITOR`, `REVIEWER`)
│       ├── service.ts                  # Core `AdminCampusService` business logic & public projection
│       ├── supabase-repo.ts            # PostgreSQL/PostGIS repository implementing live admin operations
│       ├── terra-draw-helpers.ts       # Safe selection teardown, guidance filter & single-sketch delete
│       ├── types.ts                    # Admin, Workflow, Discovery, Audit & Geometry types
│       ├── validation.ts               # Zod schemas, dependency checks & upload validation
│       ├── workflow.ts                 # Draft -> Review -> Approved -> Published -> Archived state machine
│       └── discovery/
│           ├── engine.ts               # Candidate matching, conflict/duplicate checks & CSV/GeoJSON export
│           └── preview.ts              # Spatial target resolution, linked entities & nearby building ranking
│
├── utils/supabase/                     # SSR helper wrappers (`client.ts`, `middleware.ts`, `server.ts`)
│
├── scripts/
│   ├── process_osm.py                  # OSM XML parser, multipolygon ring stitcher & GeoJSON exporter
│   ├── import_campus_data.py           # Excel/CSV normalizer, 15-sheet parity & OSM match classifier
│   ├── generate_supabase_seed.py       # Generates idempotent `supabase/seed.sql` from processed data
│   ├── bootstrap_owner.mjs             # CLI script creating initial Supabase Auth + OWNER profile
│   ├── discover_osm_overpass.py        # Read-only Overpass API & local `map.osm` ODbL collector
│   ├── discover_manit_public.py        # `robots.txt`-compliant `manit.ac.in` disclosure collector
│   └── run_discovery_pipeline.py       # Orchestrates discovery matching & stages JSON/CSV/GeoJSON bundles
│
├── supabase/
│   ├── seed.sql                        # Seed SQL for buildings, depts, hostels, floors, rooms, sources, OSM
│   └── migrations/
│       ├── 001_extensions_and_types.sql # `extensions` schema (`postgis`, `pgcrypto`) & enums
│       ├── 002_core_campus_schema.sql  # Core geographic & indoor schema + OSM protection trigger
│       ├── 003_workflow_versions_audit.sql # Change queue, version snapshots, audit log, settings
│       ├── 004_rls_and_storage.sql     # Strict RLS policies + `campus-assets` Storage bucket policies
│       ├── 005_department_blocks_split.sql # Splits MANIT-B04 dept wings into 4 buildings + 12 floors
│       └── 006_discovery_pipeline.sql  # Discovery staging tables, OWNER RLS & immutable provenance trigger
│
├── data/
│   ├── raw/README.md                   # Points to original read-only datasets
│   └── processed/                      # Normalized JSON & discovery staging outputs
│
├── public/
│   ├── floor-plans/README.md           # Reserved directory for verified indoor CAD/SVG/image floor plans
│   └── geojson/                        # 6 static GeoJSON map layers extracted from `map.osm`
│
├── tests/
│   ├── acceptance.test.ts              # Core admin RBAC, workflow, geometry, import, Terra Draw & label tests
│   └── discovery.test.ts               # Discovery RBAC, SQL RLS/trigger, conflict/duplicate & export tests
│
└── maint ka map docs resources/        # Original untouched raw source files (XLSX, CSV, OSM, DOCX, HTML)
```

---

## 5. Core Features

### Public Campus Map (`/`)
- **Interactive MapLibre GL JS Map:** Smooth pan, zoom (`13.5`–`20`), rotate/reset north, Fit Campus bounds, category-colored polygons, hover tooltips, click-to-select orange highlight halos, and zoom-gated white pill landmark labels.
- **Universal Search Bar:** Instant ranking across buildings, aliases, departments, hostels, rooms, library spaces, facilities, and OSM structures/POIs.
- **Campus Directory & Audit Sidebar:** Filterable directory tabs (`Explore`, `Buildings`, `Departments`, `Hostels`, `Facilities`, `Match Review`), layer visibility checkboxes (including optional **Online OSM Street Tiles**), and a **Data Audit** tab showing source citations (`S01`–`S20`), documented conflicts (`CF01`–`CF16`), and survey priorities (`P0`–`P2`).
- **Location Info Panel & Indoor Explorer:** Displays verification status, OSM IDs, declared floors, departments, hostels, room records, and opens the `FloorSelector` indoor viewer—explicitly marking missing floor-plan geometry instead of inventing rooms.
- **Responsive Design:** Desktop persistent sidebar + floating detail card; mobile drawer + bottom sheet.

### Admin Editor & CMS (`/admin/*`)
- **Secure Role-Based Access (`OWNER`, `ADMIN`, `EDITOR`, `REVIEWER`):** No public registration; Initial Owner created via CLI script; enforced by `middleware.ts`, API route guards, and PostgreSQL RLS.
- **Live Dashboard (`/admin`):** Real metrics computed from stored entities (total buildings, departments, mapped floors, rooms, facilities, verification breakdown, pending queue, completeness percentages, and audit feed).
- **Map Geometry Editor (`/admin/map`):** Draw and edit building polygons, campus entrances/POIs, and walking paths with MapLibre + Terra Draw; clone `osm_original` footprints safely into an editable layer; manage individual unsaved canvas sketches (`Delete Selected`, `Clear All`, `Delete`/`Backspace` shortcut, per-sketch trash button) and soft-archive saved application geometries without touching original OSM data.
- **Directory Managers (`/admin/buildings`, `/admin/departments`, `/admin/hostels`, `/admin/facilities`, `/admin/rooms`):** Full CRUD, aliases, verification statuses, OSM link assignment, and dependency checks preventing silent deletion of linked records.
- **Indoor Floor & Plan Editor (`/admin/floors`):** Create floors with floor-local units (`local_width` × `local_height`), upload floor-plan PDFs/SVGs/images to Supabase Storage (`campus-assets`), draw room polygons/corridors/doors/stairs/lifts in floor-local coordinates, and archive unwanted indoor features.
- **Draft, Review, Publish & Audit History (`/admin/review`, `/admin/history`, `/admin/settings`):** Public users only see `PUBLISHED` non-archived data; edits pass through `DRAFT -> PENDING_REVIEW -> APPROVED -> PUBLISHED`; every change stores immutable `audit_logs` and restorable `record_versions`.
- **Bulk Import & Export (`/admin/data-import`):** Upload XLSX/CSV/GeoJSON with preview, validation errors/warnings, duplicate detection, and missing-FK checks before confirming; export live XLSX workbooks and GeoJSON layers.

### Campus Data Discovery Pipeline (`/admin/discovery`)
- **Automated Read-Only Collectors:**
  - `discover_osm_overpass.py`: Queries Overpass API inside `MANIT_BBOX` (or falls back offline to `map.osm`) under strict `ODbL-1.0` attribution.
  - `discover_manit_public.py`: Checks `https://www.manit.ac.in/robots.txt` before fetching permitted institutional pages; logs blocked PDFs as `ROBOTS_BLOCKED_MANUAL_ONLY` and **never** scrapes Google Maps.
- **Honest Matching & Safety Guardrails:** Exact ID / OSM ID / normalized name matching only; spatial proximity (`<= 65m`) and token-overlap fuzzy matches stay **unassigned** (`matched_entity_id = null`) for human verification; blocks merging onto any `VERIFIED` record (`VERIFIED_RECORD_PROTECTED`).
- **Spatial & Context Preview UI:** Built-in `DiscoveryPreviewMap` showing where the discovered polygon/pin sits on MANIT campus, emerald target building overlay, amber clickable nearby buildings, meter offset readout, **"Taking Place For"** linked departments/floors/rooms summary, and stored-vs-candidate side-by-side comparison.
- **OWNER-Only Governance & Provenance Lock:** Only `OWNER` (extensible later via `system_settings`) can approve/merge, create new `DRAFT` records, reject, or mark duplicates. A PostgreSQL `BEFORE UPDATE` trigger locks all 20 original source/evidence/provenance columns against modification after insert.

---

## 6. Routes & API Reference

### Application Pages
- `/` — Public interactive MANIT Digital Campus Map
- `/admin/login` — Administrator sign-in
- `/admin` — Admin dashboard & KPI overview
- `/admin/map` — Interactive outdoor GIS editor (MapLibre + Terra Draw)
- `/admin/buildings`, `/admin/departments`, `/admin/hostels`, `/admin/facilities`, `/admin/rooms` — Entity CRUD managers
- `/admin/floors` — Indoor floor-plan uploader & floor-local vector editor
- `/admin/data-import` — Staged XLSX/CSV/GeoJSON import & export workspace
- `/admin/discovery` — Campus data discovery queue, visual location preview & OWNER decisions
- `/admin/review` — Draft/Review/Publish approval queue
- `/admin/history` — Immutable audit log & version snapshot restoration
- `/admin/settings` — Owner-only system settings & administrator role management

### HTTP API Endpoints
- `GET /api/public/campus` — Returns published, non-archived, non-`osm_original` `outdoor_geometries` enriched with building name/category.
- `GET /api/admin/overview` — Live admin snapshot counts & metrics.
- `POST | PATCH /api/admin/buildings` — Save draft/review/published building or archive/restore with dependency check.
- `POST | PATCH /api/admin/entities` — Save or archive/restore departments, hostels, floors, rooms, facilities, entrances.
- `POST | DELETE /api/admin/geometries` — Save outdoor/indoor geometry (`DRAFT`/`SUBMIT_REVIEW`/`PUBLISH`) or soft-archive (`publish_status = 'ARCHIVED'`, `osm_original` protected).
- `POST /api/admin/upload` — Upload validated floor plans (`PDF`, `PNG`, `JPEG`, `WebP`, `SVG`) to Supabase Storage.
- `POST /api/admin/import` & `GET /api/admin/export` — Validate/preview/commit imports & download XLSX/GeoJSON exports.
- `GET | POST /api/admin/discovery` & `GET /api/admin/discovery/export` — Stage processed/manual discovery leads, execute OWNER decisions, and download CSV/ODbL GeoJSON previews.
- `POST /api/admin/review` — Submit review, approve, reject, publish approved changes, or restore previous record versions.
- `POST /api/admin/settings` — Owner-only system flag updates & admin role assignments.
- `POST /api/admin/logout` — Terminate Supabase Auth admin session.

---

## 7. Database Schema & Migrations (PostgreSQL + PostGIS)

Execute migrations in order (`supabase/migrations/`):

1. `001_extensions_and_types.sql` — Isolates `postgis` & `pgcrypto` in dedicated `extensions` schema; defines enums (`app_role`, `publish_status`, `verification_status`, `geometry_origin`, `indoor_node_type`, `audit_action`).
2. `002_core_campus_schema.sql` — Core tables (`admin_profiles`, `sources`, `campuses`, `buildings`, `building_aliases`, `departments`, `hostels`, `floors`, `rooms`, `entrances`, `facilities`, `outdoor_geometries`, `indoor_geometries`, `indoor_navigation_nodes`, `indoor_navigation_edges`), PostGIS GIST indexes, `ST_IsValid` checks, floor-to-building integrity triggers, and `osm_original` immutability triggers.
3. `003_workflow_versions_audit.sql` — `data_changes`, `record_versions`, `audit_logs`, `system_settings`, and append-only immutability triggers on history tables.
4. `004_rls_and_storage.sql` — Enables RLS across all tables (public visitors limited to `PUBLISHED` non-archived rows) and configures Supabase Storage `campus-assets` policies.
5. `005_department_blocks_split.sql` — Non-destructive additive migration splitting aggregate `MANIT-B04` OSM department blocks into `MANIT-B04-CIVIL`, `MANIT-B04-MECH`, `MANIT-B04-CHEM`, and `MANIT-B04-ELEC` with `12` initialized level records (`3` floors each).
6. `006_discovery_pipeline.sql` — Adds `discovery_sources` and `discovery_candidates` with PostGIS `ST_IsValid` + non-partial `(centroid_lng, centroid_lat)` bounds checks, deduplication index, extensible `allow_admin_discovery_approve` / `allow_reviewer_discovery_approve` settings (default `false`), OWNER-only update RLS, and `trg_discovery_candidates_immutable_provenance` (`BEFORE UPDATE` trigger locking all 20 evidence & provenance columns via `IS DISTINCT FROM`).

---

## 8. Dataset, GIS & Discovery Inventory

Observed processed counts currently in the repository:

- **OSM Extract (`public/geojson/` & `osm_summary.json`):**
  - Bounds (`map.osm`): `23.2054400`–`23.2214300` lat, `77.3953300`–`77.4204400` lon (`21,771` nodes, `4,003` ways, `27` relations)
  - Campus perimeter: `way/360267597` (`centroid: [77.4083382, 23.2142858]`)
  - Extracted GeoJSON features: `3,301` buildings (`21` multipolygon relations + `3,280` closed ways; `168` inside campus, `25` named inside, `3,133` outside context), `550` roads (`96` inside campus), `18` walking paths (`16` inside campus), `38` POIs (`18` inside campus), `33` context polygons (parks, sports pitches, parking, water).
- **Structured Directory (`data/processed/campus_dataset.json`):**
  - `47` Buildings (`16` `matched_osm_candidate`, `6` `review_needed`, `25` `unmatched`; `17` `PARTIALLY_VERIFIED`, `30` `UNVERIFIED`, `0` `VERIFIED`)
  - `24` Departments / Centres (`7` linked to a building, `17` unresolved)
  - `12` Hostels (`H01`–`H12`)
  - `18` Floor records (`0` uploaded spatial plans)
  - `15` Room records (`0` with spatial floor-local coordinates)
  - `38` Library spaces (text catalog), `12` Facilities, `16` Documented conflicts, `13` Missing data items, `20` Cited sources
- **Discovery Bundle (`data/processed/discovery_bundle.json`):**
  - `6` Research sources, `46` Staged candidates (`16` exact matches, `30` unmatched, `2` duplicate pairs, `14` conflict-flagged leads)

---

## 9. Security, RBAC & Source Protection Rules

- **Strict Credential Separation:** Browser code uses only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` / `NEXT_PUBLIC_SUPABASE_ANON_KEY`. `SUPABASE_SERVICE_ROLE_KEY` is restricted exclusively to server-side setup scripts (`scripts/bootstrap_owner.mjs`).
- **Role Matrix (`lib/admin/permissions.ts`):**
  - `OWNER`: Full system & role control, delete/archive/restore, settings, discovery decisions (`approve_discovery`), direct publish.
  - `ADMIN`: Full campus record CRUD, geometry edits, uploads, review/publish (`archive_restore`, optional delegated discovery approval if toggled by Owner).
  - `EDITOR`: Create/edit `DRAFT` records, submit for review, stage discovery leads, upload assets; cannot archive DB records, bypass review, or approve discovery leads.
  - `REVIEWER`: Review queued changes, approve/reject, export data; optional publish if enabled; cannot edit drafts directly.
  - **Public Visitors:** Read-only access to `PUBLISHED`, non-archived campus data; zero access to `discovery_*`, `data_changes`, `record_versions`, or `audit_logs`.

---

## 10. Setup, Running & Verification Commands

### Installation & Environment
```powershell
npm install
copy .env.example .env.local
```
Fill `.env.local` with your Supabase project credentials. See [SUPABASE_SETUP.md](SUPABASE_SETUP.md) for applying `001`–`006`, seeding `supabase/seed.sql`, and running `scripts/bootstrap_owner.mjs`.

### Development & Production Commands
```powershell
npm run dev          # Start local Next.js dev server (http://localhost:3000)
npm run typecheck    # TypeScript validation (tsc --noEmit)
npm run lint         # ESLint check (next lint)
npm test             # Run Vitest test suite (vitest run)
npm run build        # Production build (stop running `next dev` first to avoid .next lock races)
```

### Offline Data & Discovery Scripts
```powershell
npm run data:osm     # Parse map.osm -> public/geojson/*.geojson
npm run data:import  # Parse XLSX/CSVs -> data/processed/*.json
npm run data:all     # Run both OSM and dataset pipelines
python scripts/generate_supabase_seed.py      # Regenerate supabase/seed.sql
python scripts/run_discovery_pipeline.py      # Offline discovery staging bundle
python scripts/run_discovery_pipeline.py --live # Live read-only Overpass + robots-checked manit.ac.in
```

### Latest Verified Quality Check Results
- `npm run typecheck`: **Passed** (`0` errors)
- `npm run lint`: **Passed** (`No ESLint warnings or errors`)
- `npm test`: **Passed** — `21/21` tests across 2 files:
  - `tests/acceptance.test.ts` (`11 passed`)
  - `tests/discovery.test.ts` (`10 passed`)

---

## 11. Known Gaps & Next Milestones

1. **Apply Pending DB Migration:** Execute `supabase/migrations/006_discovery_pipeline.sql` manually in Supabase SQL Editor, then load `discovery_bundle.json` inside `/admin/discovery`.
2. **Resolve Ambiguous OSM Links:** Review and confirm the `6` `review_needed` building entries (including `MANIT-B08` CSE B-Block ways `1359981437`/`1359981466`, `MANIT-B34` Hostel 9 / NRI ways, `CF15` VIP vs Faculty Guest House) and verify the `25` unmatched buildings (`MANIT-B35` Hostel 10, `MANIT-B07` NTB, etc.).
3. **Complete Department Links:** Resolve `building_id` and office room references for the `17` remaining unlinked departments/centres.
4. **Indoor Survey & Floor Plan Digitization:** Upload verified floor-plan files via `/admin/floors` and trace `room_polygon`, `door`, `stairs`, `lift`, and `corridor` layers in floor-local coordinates, starting with Priority 0 buildings (`MANIT-B07`, `MANIT-B06`, `MANIT-B01`).
5. **Pedestrian Indoor/Outdoor Routing:** Build the navigation graph editor and shortest-path/accessible routing engine over `walking-paths.geojson`, `entrances`, `indoor_navigation_nodes`, and `indoor_navigation_edges`.
