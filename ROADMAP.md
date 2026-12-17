# Project Roadmap

## Completed (Phase 1 & 2 — Outdoor GIS + Full Admin Editor CMS)

- [x] Next.js App Router + TypeScript + Tailwind CSS + MapLibre GL JS application scaffolded in workspace root.
- [x] Deterministic OSM XML preprocessing pipeline (`scripts/process_osm.py`) handling closed ways, multi-way multipolygon relations with inner courtyards, roads, walking paths, and POIs.
- [x] Excel & CSV dataset import pipeline (`scripts/import_campus_data.py`) with 15-sheet parity checks and reviewable building-to-OSM candidate matching.
- [x] Interactive public campus map with layer toggles, zoom/north/fit-campus controls, polygon selection highlighting, universal search, and honest location details.
- [x] Supabase PostgreSQL + PostGIS migrations (`001`–`004`), RLS policies, Storage bucket, and seed generator (`scripts/generate_supabase_seed.py`).
- [x] Protected Admin Editor (`/admin/*`) with Supabase Auth + RBAC (`OWNER`, `ADMIN`, `EDITOR`, `REVIEWER`), dashboard metrics, CRUD managers, MapLibre + Terra Draw geometry editor, floor-local indoor editor, XLSX/CSV/GeoJSON import/export, review/publish workflow, immutable audit log, and version restoration.
- [x] Automated Vitest acceptance suite (`tests/acceptance.test.ts`).

## Next Milestone (Phase 2 — Field Verification & OSM Match Resolution)

- [ ] **Resolve `review_needed` OSM Matches**:
  - Verify `MANIT-B08` (`way/1359981437` vs `way/1359981466` for CSE B-Block).
  - Split or cross-link aggregate `MANIT-B04` into verified building IDs for Mechanical, Civil, Electrical, Chemical/Metallurgical, and Bioinformatics blocks.
  - Resolve `CF15` (`VIP Guest House` vs `Faculty Guest House`) and `CF03` (`Hostel 9` vs `Old NRI Quarters` `way/361405354`, `way/361405377`).
  - Locate unmapped Priority 0 buildings (`MANIT-B07` New Teaching Block, `MANIT-B01` Main Building interior offices, `MANIT-B05` Dispensary, `MANIT-B35` Hostel 10, `MANIT-P01` Hostel 12).
- [ ] **Resolve Department-to-Building Links**: Populate `building_id`, HOD office, and department office rooms for `DEP-01`–`DEP-14` and `CTR-01`–`CTR-09` from official MANIT department pages and on-site verification.

## Future Phases (Phase 3 & 4 — Indoor Mapping & Campus Wayfinding)

- [ ] **P0 Indoor Survey & Floor Plan Digitization**:
  - Capture verified CAD/SVG or GeoJSON indoor floor plans (`public/floor-plans/<building_id>/<floor_id>.json`) starting with **New Teaching Block (`MANIT-B07`)**, **Learning Resource Centre (`MANIT-B06`)**, and **Main Building (`MANIT-B01`)**.
  - Map staircases, elevators/lifts, accessible ramps, restrooms, and building entry points.
- [ ] **Indoor & Outdoor Pedestrian Routing**:
  - Connect campus `walking-paths.geojson` entry nodes to building entrances and multi-floor indoor navigation graphs.
- [ ] **Admin / Review Workflow**:
  - Add an authenticated reviewer interface to approve/reject candidate OSM links and export updated dataset snapshots.
