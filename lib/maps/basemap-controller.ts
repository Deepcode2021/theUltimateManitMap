import type maplibregl from "maplibre-gl";
import type { LayerVisibility } from "@/lib/types";
import {
  type BasemapMode,
  type BasemapOverlayState,
  type SatelliteProviderConfig,
} from "./basemap-config";

export const SATELLITE_SOURCE_ID = "campus-satellite-tiles";
export const SATELLITE_LAYER_ID = "campus-satellite-layer";

const CARTOGRAPHIC_GROUND_FILLS = [
  "campus-ground-fill",
  "context-park-fill",
  "context-sports-fill",
  "context-parking-fill",
  "context-water-fill",
] as const;

const OSM_BUILDING_FILL_LAYERS = [
  "buildings-matched-fill",
  "buildings-review-fill",
  "buildings-unidentified-fill",
  "buildings-outside-fill",
] as const;

const OSM_BUILDING_OUTLINE_LAYERS = [
  "buildings-matched-outline",
  "buildings-review-outline",
] as const;

const SELECTED_HIGHLIGHT_LAYERS = [
  "buildings-selected-fill",
  "buildings-selected-outline",
  "app-published-selected-fill",
  "app-published-selected-outline",
  "pois-selected-ring",
] as const;

const ROAD_CASING_LAYERS = [
  "roads-local-casing",
  "roads-collector-casing",
  "roads-arterial-casing",
] as const;

const ROAD_FILL_LAYERS = [
  "roads-local-fill",
  "roads-collector-fill",
  "roads-arterial-fill",
] as const;

export interface MapLibreLike {
  getSource(id: string): unknown;
  addSource(id: string, source: maplibregl.SourceSpecification): unknown;
  removeSource?(id: string): unknown;
  getLayer(id: string): unknown;
  addLayer(layer: maplibregl.LayerSpecification, beforeId?: string): unknown;
  setLayoutProperty(layerId: string, name: string, value: unknown): unknown;
  setPaintProperty(layerId: string, name: string, value: unknown): unknown;
}

export interface BasemapApplyParams {
  mode: BasemapMode;
  provider: SatelliteProviderConfig;
  satelliteOpacity: number;
  /**
   * Optional fine-grained public LayerVisibility toggles.
   * When omitted (e.g. Admin GIS Editor), `overlays` controls vector layers cleanly.
   */
  layerVisibility?: LayerVisibility;
  overlays: BasemapOverlayState;
}

function setVis(map: MapLibreLike, ids: readonly string[], visible: boolean): void {
  const val = visible ? "visible" : "none";
  for (const id of ids) {
    if (map.getLayer(id)) {
      map.setLayoutProperty(id, "visibility", val);
    }
  }
}

function setPaintIfPresent(
  map: MapLibreLike,
  layerId: string,
  prop: string,
  value: unknown
): void {
  if (map.getLayer(layerId)) {
    map.setPaintProperty(layerId, prop, value);
  }
}

/**
 * Ensures the satellite raster source/layer exist cleanly BELOW `"campus-ground-fill"`
 * without calling `map.setStyle(...)`, preserving camera, Terra Draw, GeoJSON sources,
 * selection filters, and click/drag event listeners.
 */
export function ensureSatelliteLayer(
  map: MapLibreLike,
  provider: SatelliteProviderConfig
): boolean {
  if (!provider.configured || provider.tileUrls.length === 0) {
    return false;
  }

  if (!map.getSource(SATELLITE_SOURCE_ID)) {
    map.addSource(SATELLITE_SOURCE_ID, {
      type: "raster",
      tiles: provider.tileUrls,
      tileSize: provider.tileSize,
      minzoom: provider.minzoom,
      maxzoom: provider.maxzoom,
      attribution: provider.attribution,
    });
  }

  if (!map.getLayer(SATELLITE_LAYER_ID)) {
    const beforeId = map.getLayer("campus-ground-fill") ? "campus-ground-fill" : undefined;
    map.addLayer(
      {
        id: SATELLITE_LAYER_ID,
        type: "raster",
        source: SATELLITE_SOURCE_ID,
        layout: { visibility: "none" },
        paint: {
          "raster-opacity": 1,
        },
      },
      beforeId
    );
  }

  return true;
}

/**
 * Applies Standard, Satellite, or Hybrid basemap visibility & styling directly on an
 * active MapLibre instance while leaving original OSM source geometry untouched.
 */
export function applyBasemapToMap(map: MapLibreLike, params: BasemapApplyParams): void {
  const { mode, provider, satelliteOpacity, layerVisibility, overlays } = params;
  const clampedOpacity = Math.max(0.15, Math.min(1, satelliteOpacity));

  const showImagery = mode !== "standard" && ensureSatelliteLayer(map, provider);

  if (map.getLayer(SATELLITE_LAYER_ID)) {
    map.setLayoutProperty(SATELLITE_LAYER_ID, "visibility", showImagery ? "visible" : "none");
    if (showImagery) {
      map.setPaintProperty(SATELLITE_LAYER_ID, "raster-opacity", clampedOpacity);
    }
  }

  const isStandard = mode === "standard";
  const isSatelliteOnly = mode === "satellite";
  const isHybrid = mode === "hybrid";

  // 1. Cartographic background fills: opaque in Standard, suppressed on Satellite/Hybrid
  setPaintIfPresent(
    map,
    "background",
    "background-color",
    isStandard ? "#f1efe9" : "#0f172a"
  );

  if (isStandard) {
    const showBoundary = layerVisibility ? layerVisibility.campusBoundary : overlays.campusBoundary;
    const showGreenspace = layerVisibility ? layerVisibility.greenspaceAndWater : true;

    setVis(map, ["campus-ground-fill", "campus-boundary-line"], showBoundary);
    setVis(
      map,
      ["context-park-fill", "context-sports-fill", "context-parking-fill", "context-water-fill"],
      showGreenspace
    );
    setPaintIfPresent(
      map,
      "campus-ground-fill",
      "fill-opacity",
      layerVisibility?.onlineOsmTiles ? 0.35 : 0.92
    );
    setPaintIfPresent(map, "campus-boundary-line", "line-color", "#0f766e");
    setPaintIfPresent(map, "campus-boundary-line", "line-width", 2.2);

    // Standard building opacities & layer toggles
    setVis(
      map,
      ["buildings-matched-fill", "buildings-matched-outline"],
      layerVisibility ? layerVisibility.matchedBuildings : overlays.buildings
    );
    setVis(
      map,
      ["buildings-review-fill", "buildings-review-outline"],
      layerVisibility ? layerVisibility.reviewBuildings : overlays.buildings
    );
    setVis(
      map,
      ["buildings-unidentified-fill"],
      layerVisibility ? layerVisibility.unidentifiedCampusBuildings : overlays.buildings
    );
    setVis(
      map,
      ["buildings-outside-fill"],
      layerVisibility ? layerVisibility.outsideContextBuildings : overlays.buildings
    );
    setVis(
      map,
      [
        "app-published-polygons",
        "app-published-polygon-outlines",
        "admin-app-polygons",
        "admin-app-polygon-lines",
      ],
      layerVisibility ? layerVisibility.matchedBuildings : true
    );
    setVis(map, ["admin-app-lines", "app-published-lines"], true);
    setVis(map, ["admin-app-points", "app-published-points"], true);

    setPaintIfPresent(map, "buildings-matched-fill", "fill-opacity", 0.86);
    setPaintIfPresent(map, "buildings-matched-outline", "line-width", 1.6);
    setPaintIfPresent(map, "buildings-matched-outline", "line-color", "#1e3a8a");
    setPaintIfPresent(map, "buildings-review-fill", "fill-opacity", 0.92);
    setPaintIfPresent(map, "buildings-unidentified-fill", "fill-opacity", 0.88);
    setPaintIfPresent(map, "app-published-polygons", "fill-opacity", 0.86);
    setPaintIfPresent(map, "app-published-polygon-outlines", "line-width", 1.8);
    setPaintIfPresent(map, "app-published-polygon-outlines", "line-color", [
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
    ]);
    setPaintIfPresent(map, "admin-app-polygons", "fill-opacity", 0.45);

    const showRoads = layerVisibility ? layerVisibility.roads : overlays.roadsAndPaths;
    const showPaths = layerVisibility ? layerVisibility.walkingPaths : overlays.roadsAndPaths;
    setVis(map, [...ROAD_CASING_LAYERS, ...ROAD_FILL_LAYERS], showRoads);
    setVis(map, ["walking-paths-line"], showPaths);
    setPaintIfPresent(map, "roads-local-fill", "line-color", "#ffffff");
    setPaintIfPresent(map, "roads-collector-fill", "line-color", "#ffffff");
    setPaintIfPresent(map, "roads-arterial-fill", "line-color", "#fef3c7");
    setPaintIfPresent(map, "walking-paths-line", "line-color", "#0d9488");

    const showPois = layerVisibility ? layerVisibility.pois : true;
    const showEntrances = layerVisibility ? layerVisibility.entrances : overlays.entrances;
    setVis(map, ["pois-circle"], showPois);
    setVis(map, ["app-published-entrances", "admin-entrances-points"], showEntrances);
    setVis(map, SELECTED_HIGHLIGHT_LAYERS, true);
    return;
  }

  // Satellite-only or Hybrid: suppress standard opaque ground fills & online OSM raster tiles
  setVis(map, CARTOGRAPHIC_GROUND_FILLS, false);
  setVis(map, ["osm-raster-layer"], false);

  if (isSatelliteOnly) {
    // Pure Satellite imagery background + preserve app-owned geometries, selections, & GIS editor overlays
    setVis(
      map,
      ["campus-boundary-line"],
      overlays.campusBoundary && (layerVisibility ? layerVisibility.campusBoundary : true)
    );
    setPaintIfPresent(map, "campus-boundary-line", "line-color", "#2dd4bf");
    setPaintIfPresent(map, "campus-boundary-line", "line-width", 2);

    // Hide OSM reference fills/lines by default in pure Satellite mode (unless user explicitly toggled outlines/roads?)
    // Requirement: "Hide the standard cartographic background where appropriate, but preserve application-owned campus information, selected features and necessary editing overlays."
    setVis(map, [...OSM_BUILDING_FILL_LAYERS, ...OSM_BUILDING_OUTLINE_LAYERS], false);
    setVis(map, [...ROAD_CASING_LAYERS, ...ROAD_FILL_LAYERS, "walking-paths-line"], false);
    setVis(map, ["pois-circle"], false);

    // Preserve application-owned published/draft geometries and selected highlights
    setVis(
      map,
      [
        "app-published-polygons",
        "app-published-polygon-outlines",
        "app-published-lines",
        "app-published-points",
        "admin-app-polygons",
        "admin-app-polygon-lines",
        "admin-app-lines",
        "admin-app-points",
      ],
      true
    );
    setPaintIfPresent(map, "app-published-polygons", "fill-opacity", 0.36);
    setPaintIfPresent(map, "app-published-polygon-outlines", "line-width", 2.2);
    setPaintIfPresent(map, "admin-app-polygons", "fill-opacity", 0.38);

    setVis(map, ["app-published-entrances", "admin-entrances-points"], overlays.entrances);
    setVis(map, SELECTED_HIGHLIGHT_LAYERS, true);
    return;
  }

  // Hybrid Mode: Satellite imagery + translucent outlined buildings + crisp high-contrast roads, paths, boundary, entrances & app data
  if (isHybrid) {
    const showBuildings =
      overlays.buildings && (layerVisibility ? layerVisibility.matchedBuildings : true);
    const showReviewBuildings =
      overlays.buildings && (layerVisibility ? layerVisibility.reviewBuildings : true);
    const showUnidentified =
      overlays.buildings && (layerVisibility ? layerVisibility.unidentifiedCampusBuildings : true);
    const showOutside =
      overlays.buildings && (layerVisibility ? layerVisibility.outsideContextBuildings : false);

    setVis(map, ["buildings-matched-fill", "buildings-matched-outline"], showBuildings);
    setVis(map, ["buildings-review-fill", "buildings-review-outline"], showReviewBuildings);
    setVis(map, ["buildings-unidentified-fill"], showUnidentified);
    setVis(map, ["buildings-outside-fill"], showOutside);

    // Semi-transparent fills with bright crisp outlines so aerial rooflines remain visible underneath
    setPaintIfPresent(map, "buildings-matched-fill", "fill-opacity", 0.28);
    setPaintIfPresent(map, "buildings-matched-outline", "line-color", "#93c5fd");
    setPaintIfPresent(map, "buildings-matched-outline", "line-width", 2);
    setPaintIfPresent(map, "buildings-review-fill", "fill-opacity", 0.32);
    setPaintIfPresent(map, "buildings-unidentified-fill", "fill-opacity", 0.22);

    setVis(
      map,
      [
        "app-published-polygons",
        "app-published-polygon-outlines",
        "admin-app-polygons",
        "admin-app-polygon-lines",
      ],
      overlays.buildings
    );
    setPaintIfPresent(map, "app-published-polygons", "fill-opacity", 0.34);
    setPaintIfPresent(map, "app-published-polygon-outlines", "line-color", "#7dd3fc");
    setPaintIfPresent(map, "app-published-polygon-outlines", "line-width", 2.2);
    setPaintIfPresent(map, "admin-app-polygons", "fill-opacity", 0.38);

    setVis(map, ["app-published-lines", "app-published-points", "admin-app-lines", "admin-app-points"], true);

    const showBoundary =
      overlays.campusBoundary && (layerVisibility ? layerVisibility.campusBoundary : true);
    setVis(map, ["campus-boundary-line"], showBoundary);
    setPaintIfPresent(map, "campus-boundary-line", "line-color", "#2dd4bf");
    setPaintIfPresent(map, "campus-boundary-line", "line-width", 2.5);

    const showRoads = overlays.roadsAndPaths && (layerVisibility ? layerVisibility.roads : true);
    const showPaths =
      overlays.roadsAndPaths && (layerVisibility ? layerVisibility.walkingPaths : true);
    setVis(map, [...ROAD_CASING_LAYERS, ...ROAD_FILL_LAYERS], showRoads);
    setVis(map, ["walking-paths-line"], showPaths);
    setPaintIfPresent(map, "roads-local-fill", "line-color", "#f8fafc");
    setPaintIfPresent(map, "roads-collector-fill", "line-color", "#fef08a");
    setPaintIfPresent(map, "roads-arterial-fill", "line-color", "#fde047");
    setPaintIfPresent(map, "walking-paths-line", "line-color", "#5eead4");

    const showPois = layerVisibility ? layerVisibility.pois : true;
    const showEntrances =
      overlays.entrances && (layerVisibility ? layerVisibility.entrances : true);
    setVis(map, ["pois-circle"], showPois);
    setVis(map, ["app-published-entrances", "admin-entrances-points"], showEntrances);
    setVis(map, SELECTED_HIGHLIGHT_LAYERS, true);
  }
}
