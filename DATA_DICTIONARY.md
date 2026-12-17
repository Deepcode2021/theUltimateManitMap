# Data Dictionary

## 1. Raw Sources (`maint ka map docs resources/`)

| Source | Format | Role |
| :--- | :--- | :--- |
| `map.osm` | OSM XML | Real geometries for campus boundary (`way/360267597`), 3,301 building footprints, 550 roads, 18 walking paths, 38 POIs, and 33 parks/sports/water areas. |
| `MANIT_Final_Dataset_v1.xlsx` | Excel Workbook | Canonical v1.0 dataset merging v0.1 workbook, v0.2 HTML, and second-pass search verification. |
| `MANIT_Final_Dataset_v1_CSV/*.csv` | CSV (15 tables) | Table exports verified for 1:1 row parity with the v1.0 workbook. |
| `MANIT_Campus_Map_Master_Data_v0.1.xlsx` | Excel Workbook | Legacy v0.1 baseline workbook (empty `Sources` sheet; retained for provenance). |
| `MANIT_Second_Pass_Report.docx` | Word Document | Search audit documenting gaps, blocked official PDFs, and field-survey priorities. |
| `gemini-code-1791225449255.html` | HTML | Legacy v0.2 summary table (cross-checked in `Conflicts.csv`). |

## 2. Generated GeoJSON Layers (`public/geojson/`)

| File | Feature Count | Description |
| :--- | :---: | :--- |
| `campus-boundary.geojson` | 1 | `way/360267597` (`Maulana Azad National Insititute of Technology`, `amenity=university`, `barrier=wall`). Note: OSM community boundary; official government perimeter remains `NOT FOUND` in `Campus.csv`. |
| `campus-context.geojson` | 33 | Campus parks, sports pitches, athletic track, parking, campus pond, plus nearby Kaliasot & Shahpura Lakes. |
| `buildings.geojson` | 3,301 | 21 multipolygon relations + 3,280 standalone closed ways (`168` inside campus boundary, `3,133` surrounding Bhopal context). Preserves `osm_id`, `osm_type`, `tags`, `levels`, `spatial_scope`, and `match_classification`. |
| `roads.geojson` | 550 | `highway` ways (`secondary`, `secondary_link`, `tertiary`, `unclassified`, `residential`, `service`), `96` intersecting campus. |
| `walking-paths.geojson` | 18 | Pedestrian `footway` ways, `16` intersecting campus. |
| `pois.geojson` | 38 | Tagged nodes and notable campus open-air areas (gates, SBI bank/ATM, post office, cafes, canteen, tennis court, LRC ground), `18` inside campus. |

## 3. Normalized Application Datasets (`data/processed/`)

- `campus_dataset.json`: Combined database consumed by `lib/data-loader.ts`.
- `buildings.json` (`43` records): Stable `MANIT-B##` and provisional `MANIT-P##` records with `verification_status`, `osm_match_status` (`matched_osm_candidate` [12], `review_needed` [6], `unmatched` [25]), `indoor_status`, linked departments, floors, and rooms.
- `departments.json` (`24` records): 14 Academic departments (`DEP-01`–`DEP-14`), 9 Centres (`CTR-01`–`CTR-09`), and 1 hosted external institute (`ORG-01` IIIT Bhopal). Most `building_id` links remain `UNRESOLVED` in source records.
- `hostels.json` (`12` records): `H01`–`H12`, with `Hostel_Room_Ranges` attached to `H07`, `H09`, and `H12`.
- `floors.json` (`6` records) & `rooms.json` (`15` records): Text-level floor and room records (LRC, NTB, CSE B-Block, Institutional Building `MANIT-P02`, and unresolved Dept rooms `CH-201`, `CH-207`, `EE 322`).
- `facilities.json` (`12` records): `POI-01`–`POI-12` from `POIs_Facilities.csv`.
- `osm_matches.json` (`43` records): Audit log linking dataset building IDs to candidate `osm_id`s with match reasoning.
- `sources.json` (`20` records): Provenance registry (`S01`–`S20`).

## 4. Verification & Match Classifications

- **`VERIFIED` / `PARTIALLY_VERIFIED` / `UNVERIFIED` / `NOT_FOUND` / `CONFLICTING`**: Preserved directly from `MANIT_Final_Dataset_v1.xlsx`.
- **`matched_osm_candidate`**: Clear 1-to-1 name match inside the OSM campus boundary (still marked as an OSM candidate alongside the dataset's own verification status).
- **`review_needed`**: Ambiguous or multi-polygon matches requiring human verification (e.g., 2 `cse department` ways, aggregate `MANIT-B04` vs individual OSM department relations, `VIP` vs `Faculty Guest House` conflict `CF15`, 2 `NRI Hostel` ways vs `Hostel 9` / `Old NRI Quarters`, `canteen` vs auditorium, unnamed Hindu temple polygon).
- **`unmatched` / `unidentified_campus_structure`**: Dataset records with no OSM match, or OSM footprints inside the campus boundary without a confirmed dataset record.
