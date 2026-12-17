import type { StyleSpecification } from "maplibre-gl";

/**
 * Self-contained MapLibre StyleSpecification backed by local GeoJSON layers.
 * Avoids external font/glyph/sprite URLs so offline or sandboxed environments
 * render cleanly with zero failed network requests or console errors.
 */
export function buildCampusMapStyle(includeOnlineTiles: boolean): StyleSpecification {
  const sources: StyleSpecification["sources"] = {
    "campus-boundary": {
      type: "geojson",
      data: "/geojson/campus-boundary.geojson",
    },
    "campus-context": {
      type: "geojson",
      data: "/geojson/campus-context.geojson",
    },
    roads: {
      type: "geojson",
      data: "/geojson/roads.geojson",
    },
    "walking-paths": {
      type: "geojson",
      data: "/geojson/walking-paths.geojson",
    },
    buildings: {
      type: "geojson",
      data: "/geojson/buildings.geojson",
    },
    pois: {
      type: "geojson",
      data: "/geojson/pois.geojson",
    },
    "app-published-geometries": {
      type: "geojson",
      data: "/api/public/campus",
    },
  };

  if (includeOnlineTiles) {
    sources["osm-raster-tiles"] = {
      type: "raster",
      tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
      tileSize: 256,
      attribution: "© OpenStreetMap contributors",
      maxzoom: 19,
    };
  }

  const layers: StyleSpecification["layers"] = [
    {
      id: "background",
      type: "background",
      paint: {
        "background-color": "#f1efe9",
      },
    },
    ...(includeOnlineTiles
      ? [
          {
            id: "osm-raster-layer",
            type: "raster" as const,
            source: "osm-raster-tiles",
            paint: {
              "raster-opacity": 0.45,
              "raster-saturation": -0.25,
            },
          },
        ]
      : []),
    {
      id: "campus-ground-fill",
      type: "fill",
      source: "campus-boundary",
      paint: {
        "fill-color": "#ecf4e9",
        "fill-opacity": includeOnlineTiles ? 0.38 : 0.92,
      },
    },
    {
      id: "context-park-fill",
      type: "fill",
      source: "campus-context",
      filter: ["==", ["get", "context_type"], "park"],
      paint: {
        "fill-color": "#cfe8c7",
        "fill-opacity": 0.85,
      },
    },
    {
      id: "context-sports-fill",
      type: "fill",
      source: "campus-context",
      filter: ["==", ["get", "context_type"], "sports"],
      paint: {
        "fill-color": "#bce0b4",
        "fill-outline-color": "#84bd7b",
        "fill-opacity": 0.9,
      },
    },
    {
      id: "context-parking-fill",
      type: "fill",
      source: "campus-context",
      filter: ["==", ["get", "context_type"], "parking"],
      paint: {
        "fill-color": "#e2e5e9",
        "fill-outline-color": "#cbd5e1",
        "fill-opacity": 0.85,
      },
    },
    {
      id: "context-water-fill",
      type: "fill",
      source: "campus-context",
      filter: ["==", ["get", "context_type"], "water"],
      paint: {
        "fill-color": "#a8d5f2",
        "fill-outline-color": "#7bbce8",
        "fill-opacity": 0.92,
      },
    },
    {
      id: "campus-boundary-line",
      type: "line",
      source: "campus-boundary",
      paint: {
        "line-color": "#0f766e",
        "line-width": 2.2,
        "line-dasharray": [4, 2.5],
        "line-opacity": 0.85,
      },
    },
    // Roads casing + fill
    {
      id: "roads-local-casing",
      type: "line",
      source: "roads",
      filter: ["in", ["get", "road_tier"], ["literal", ["local", "service"]]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": "#d6d3cd",
        "line-width": ["interpolate", ["linear"], ["zoom"], 13, 2, 16, 6, 18, 12],
      },
    },
    {
      id: "roads-collector-casing",
      type: "line",
      source: "roads",
      filter: ["==", ["get", "road_tier"], "collector"],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": "#cbd5e1",
        "line-width": ["interpolate", ["linear"], ["zoom"], 13, 3.5, 16, 9, 18, 16],
      },
    },
    {
      id: "roads-arterial-casing",
      type: "line",
      source: "roads",
      filter: ["==", ["get", "road_tier"], "arterial"],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": "#d97706",
        "line-width": ["interpolate", ["linear"], ["zoom"], 13, 4.5, 16, 11, 18, 18],
        "line-opacity": 0.65,
      },
    },
    {
      id: "roads-local-fill",
      type: "line",
      source: "roads",
      filter: ["in", ["get", "road_tier"], ["literal", ["local", "service"]]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": "#ffffff",
        "line-width": ["interpolate", ["linear"], ["zoom"], 13, 1.2, 16, 4.2, 18, 9],
      },
    },
    {
      id: "roads-collector-fill",
      type: "line",
      source: "roads",
      filter: ["==", ["get", "road_tier"], "collector"],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": "#ffffff",
        "line-width": ["interpolate", ["linear"], ["zoom"], 13, 2.2, 16, 6.8, 18, 13],
      },
    },
    {
      id: "roads-arterial-fill",
      type: "line",
      source: "roads",
      filter: ["==", ["get", "road_tier"], "arterial"],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": "#fef3c7",
        "line-width": ["interpolate", ["linear"], ["zoom"], 13, 3, 16, 8.5, 18, 14.5],
      },
    },
    // Walking paths
    {
      id: "walking-paths-line",
      type: "line",
      source: "walking-paths",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": "#0d9488",
        "line-width": ["interpolate", ["linear"], ["zoom"], 14, 1.4, 17, 3],
        "line-dasharray": [2, 2],
        "line-opacity": 0.9,
      },
    },
    // Buildings: Outside Campus Context
    {
      id: "buildings-outside-fill",
      type: "fill",
      source: "buildings",
      filter: ["==", ["get", "match_classification"], "outside_campus_context"],
      paint: {
        "fill-color": "#e2ded5",
        "fill-outline-color": "#cdc8be",
        "fill-opacity": 0.72,
      },
    },
    // Buildings: Unidentified Inside Campus
    {
      id: "buildings-unidentified-fill",
      type: "fill",
      source: "buildings",
      filter: ["==", ["get", "match_classification"], "unidentified_campus_structure"],
      paint: {
        "fill-color": "#d5dce4",
        "fill-outline-color": "#94a3b8",
        "fill-opacity": 0.88,
      },
    },
    // Buildings: Review Needed
    {
      id: "buildings-review-fill",
      type: "fill",
      source: "buildings",
      filter: ["==", ["get", "match_classification"], "review_needed"],
      paint: {
        "fill-color": "#fde68a",
        "fill-opacity": 0.92,
      },
    },
    {
      id: "buildings-review-outline",
      type: "line",
      source: "buildings",
      filter: ["==", ["get", "match_classification"], "review_needed"],
      paint: {
        "line-color": "#d97706",
        "line-width": 1.6,
      },
    },
    // Buildings: Matched MANIT Buildings
    {
      id: "buildings-matched-fill",
      type: "fill",
      source: "buildings",
      filter: ["==", ["get", "match_classification"], "matched_manit_building"],
      paint: {
        "fill-color": [
          "match",
          ["get", "primary_category"],
          "Hostel",
          "#818cf8",
          "Academic/Library",
          "#2563eb",
          "Administrative/Academic",
          "#1d4ed8",
          "Sports",
          "#0d9488",
          "Community",
          "#0ea5e9",
          "#3b82f6",
        ],
        "fill-opacity": 0.86,
      },
    },
    {
      id: "buildings-matched-outline",
      type: "line",
      source: "buildings",
      filter: ["==", ["get", "match_classification"], "matched_manit_building"],
      paint: {
        "line-color": "#1e3a8a",
        "line-width": 1.6,
      },
    },
    // Selected Building Highlight (dynamically filtered by osm_id list)
    {
      id: "buildings-selected-fill",
      type: "fill",
      source: "buildings",
      filter: ["in", ["get", "osm_id"], ["literal", ["__NONE__"]]],
      paint: {
        "fill-color": "#fb923c",
        "fill-opacity": 0.78,
      },
    },
    {
      id: "buildings-selected-outline",
      type: "line",
      source: "buildings",
      filter: ["in", ["get", "osm_id"], ["literal", ["__NONE__"]]],
      paint: {
        "line-color": "#c2410c",
        "line-width": 3.5,
      },
    },
    // Points of Interest
    {
      id: "pois-circle",
      type: "circle",
      source: "pois",
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 13, 3.5, 16, 6, 18, 8],
        "circle-color": [
          "match",
          ["get", "category"],
          "gate",
          "#0f766e",
          "bank_atm",
          "#0369a1",
          "food_dining",
          "#ea580c",
          "post_office",
          "#dc2626",
          "healthcare",
          "#e11d48",
          "sports_recreation",
          "#16a34a",
          "#475569",
        ],
        "circle-stroke-color": "#ffffff",
        "circle-stroke-width": 1.8,
        "circle-opacity": ["case", ["get", "inside_campus"], 0.96, 0.72],
      },
    },
    // Selected POI Highlight Ring
    {
      id: "pois-selected-ring",
      type: "circle",
      source: "pois",
      filter: ["==", ["get", "osm_id"], "__NONE__"],
      paint: {
        "circle-radius": 13,
        "circle-color": "rgba(234, 88, 12, 0.22)",
        "circle-stroke-color": "#ea580c",
        "circle-stroke-width": 3,
      },
    },
    // Application-Managed Published Geometries (separate from immutable osm_original)
    {
      id: "app-published-polygons",
      type: "fill",
      source: "app-published-geometries",
      filter: ["in", ["geometry-type"], ["literal", ["Polygon", "MultiPolygon"]]],
      paint: {
        "fill-color": [
          "match",
          ["get", "category"],
          "Hostel",
          "#818cf8",
          "Academic",
          "#2563eb",
          "Academic/Library",
          "#2563eb",
          "Administrative/Academic",
          "#1d4ed8",
          "Administrative",
          "#1d4ed8",
          "Sports",
          "#0d9488",
          "Community",
          "#0ea5e9",
          "Research",
          "#4f46e5",
          "#0284c7",
        ],
        "fill-opacity": 0.86,
      },
    },
    {
      id: "app-published-polygon-outlines",
      type: "line",
      source: "app-published-geometries",
      filter: ["in", ["geometry-type"], ["literal", ["Polygon", "MultiPolygon"]]],
      paint: {
        "line-color": [
          "match",
          ["get", "category"],
          "Hostel",
          "#1e3a8a",
          "Academic",
          "#1e3a8a",
          "Academic/Library",
          "#1e3a8a",
          "Administrative/Academic",
          "#1e3a8a",
          "#0369a1",
        ],
        "line-width": 1.8,
      },
    },
    {
      id: "app-published-selected-fill",
      type: "fill",
      source: "app-published-geometries",
      filter: ["==", ["get", "geometry_id"], "__NONE__"],
      paint: {
        "fill-color": "#fb923c",
        "fill-opacity": 0.78,
      },
    },
    {
      id: "app-published-selected-outline",
      type: "line",
      source: "app-published-geometries",
      filter: ["==", ["get", "geometry_id"], "__NONE__"],
      paint: {
        "line-color": "#c2410c",
        "line-width": 3.5,
      },
    },
    {
      id: "app-published-lines",
      type: "line",
      source: "app-published-geometries",
      filter: ["==", ["geometry-type"], "LineString"],
      paint: {
        "line-color": "#0f766e",
        "line-width": 2.8,
        "line-dasharray": [2, 1.5],
      },
    },
    {
      id: "app-published-points",
      type: "circle",
      source: "app-published-geometries",
      filter: ["all", ["==", ["geometry-type"], "Point"], ["!=", ["get", "entity_type"], "entrance"]],
      paint: {
        "circle-radius": 6.5,
        "circle-color": "#0f766e",
        "circle-stroke-color": "#ffffff",
        "circle-stroke-width": 2,
      },
    },
    {
      id: "app-published-entrances",
      type: "circle",
      source: "app-published-geometries",
      filter: ["==", ["get", "entity_type"], "entrance"],
      paint: {
        "circle-radius": 6,
        "circle-color": [
          "case",
          ["==", ["get", "is_accessible"], true],
          "#7c3aed",
          "#0d9488",
        ],
        "circle-stroke-color": "#ffffff",
        "circle-stroke-width": 2,
      },
    },
  ];

  return {
    version: 8,
    name: "MANIT Digital Campus Style",
    sources,
    layers,
  };
}
