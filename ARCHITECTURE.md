# Architecture Overview

## Directory Structure

```
manit_map/
├── app/                         # Next.js App Router entry points & global CSS
│   ├── layout.tsx               # Root document layout & metadata
│   ├── page.tsx                 # Server Component loading processed campus JSON
│   └── globals.css              # Tailwind CSS v4 + MapLibre GL CSS imports
├── components/
│   └── ui/
│       └── Badge.tsx            # Verification, OSM, and conflict status badges
├── features/                    # Domain-organized UI modules
│   ├── indoor/
│   │   ├── FloorSelector.tsx    # Reusable multi-floor tab switcher
│   │   └── IndoorNavigatorModal.tsx # Indoor data explorer & unavailable geometry notice
│   ├── location-panel/
│   │   └── LocationInfoPanel.tsx # Selected building/dept/hostel/POI details panel
│   ├── map/
│   │   ├── CampusMap.tsx        # MapLibre GL JS canvas, layers, highlights, labels
│   │   ├── MapControls.tsx      # Zoom, fit-campus, north reset, tile toggle, legend
│   │   └── mapStyle.ts          # Self-contained MapLibre StyleSpecification
│   ├── search/
│   │   └── UniversalSearchBar.tsx # Instant search + keyboard navigation + suggestions
│   ├── sidebar/
│   │   ├── CampusSidebar.tsx    # Explore, Directory, Layers, and Data Audit tabs
│   │   └── LayerControls.tsx    # Layer visibility toggles
│   └── workspace/
│       └── CampusMapWorkspace.tsx # Responsive desktop/mobile shell & selection state
├── lib/
│   ├── data-loader.ts           # Server-side reader for data/processed & GeoJSON POIs
│   ├── search.ts                # Search indexing and relevance ranking
│   └── types.ts                 # Shared TypeScript interfaces
├── scripts/
│   ├── process_osm.py           # OSM XML parser, multipolygon stitcher, GeoJSON writer
│   └── import_campus_data.py    # Excel/CSV normalizer and reviewable OSM linker
├── data/
│   ├── raw/                     # Manifest pointing to untouched maint ka map docs resources/
│   └── processed/               # Normalized JSON datasets & OSM match audit files
├── public/
│   ├── geojson/                 # Static GeoJSON files consumed by MapLibre GL JS
│   └── floor-plans/             # Reserved for future verified indoor CAD/SVG/GeoJSON plans
└── maint ka map docs resources/ # Original untouched source datasets
```

## Data Flow

1. **Offline Data Pipeline (`scripts/`)**:
   - `scripts/process_osm.py` parses `maint ka map docs resources/map.osm`, resolves closed `way` geometries and multi-way `relation` multipolygons (preserving inner courtyard rings such as `relation/7256249` Manit Main Building, `relation/5380290` Hostel 7, and `relation/5380291` Hostel 8), classifies campus interior vs. surrounding Bhopal context using `way/360267597`, and writes separate GeoJSON layers to `public/geojson/`.
   - `scripts/import_campus_data.py` reads `MANIT_Final_Dataset_v1.xlsx`, verifies 15/15 sheet row parity against `MANIT_Final_Dataset_v1_CSV/*.csv`, builds normalized JSON datasets in `data/processed/`, and annotates `public/geojson/buildings.geojson` with explicit `matched_manit_building`, `review_needed`, `unidentified_campus_structure`, or `outside_campus_context` classifications.
2. **Server-Side Boot (`app/page.tsx` → `lib/data-loader.ts`)**:
   - Reads `data/processed/campus_dataset.json`, `osm_matches.json`, `osm_summary.json`, plus lightweight POI/named-landmark metadata at render time.
3. **Interactive Client Workspace (`CampusMapWorkspace`)**:
   - Coordinates selection state across the sidebar directory, universal search bar, MapLibre GL map layers, floating/bottom-sheet `LocationInfoPanel`, and `IndoorNavigatorModal`.
   - MapLibre fetches the GeoJSON layers directly from `/geojson/*.geojson` in its worker thread, keeping the initial SSR payload compact and responsive.

## Cartography & Reliability Decisions

- **Zero External Font/Glyph Dependencies**: MapLibre `symbol` text layers require remote PBF glyph servers unless self-hosted. To prevent console and network errors offline or in sandboxes, building labels are rendered via zoom-gated HTML `maplibregl.Marker` pills and POIs use WebGL `circle` layers.
- **Optional Raster Tile Overlay**: Base cartography renders completely from extracted local OSM polygons, roads, footpaths, parks, and water bodies. Users can optionally toggle live OpenStreetMap raster tiles via the layer control.
