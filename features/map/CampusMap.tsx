"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import type { ManagedMapLabel } from "@/lib/admin/types";
import type {
  LayerVisibility,
  OsmBuildingMapSelection,
  OsmPoiClientItem,
} from "@/lib/types";
import {
  buildCombinedBasemapAttribution,
  resolveSatelliteProviderConfig,
  type BasemapMode,
  type BasemapOverlayState,
  type SatelliteProviderConfig,
} from "@/lib/maps/basemap-config";
import { applyBasemapToMap } from "@/lib/maps/basemap-controller";
import {
  formatMapLabelDisplayText,
  resolveVisibleLabelsForViewport,
} from "@/lib/maps/label-layout";
import { BasemapControlCard } from "@/components/map/BasemapControlCard";
import { buildCampusMapStyle } from "./mapStyle";
import { MapControls } from "./MapControls";

interface CampusMapProps {
  campusBbox: [number, number, number, number];
  campusCenter: [number, number];
  layerVisibility: LayerVisibility;
  basemapMode?: BasemapMode;
  satelliteOpacity?: number;
  satelliteProvider?: SatelliteProviderConfig;
  onChangeBasemapMode?: (mode: BasemapMode) => void;
  onChangeSatelliteOpacity?: (opacity: number) => void;
  onToggleBasemapOverlay?: (key: keyof BasemapOverlayState) => void;
  selectedBuildingId?: string | null;
  selectedOsmIds: string[];
  selectedPoiOsmId: string | null;
  focusTarget: {
    coordinates: [number, number];
    zoom?: number;
    seq: number;
  } | null;
  fitCampusSignal: number;
  namedLandmarks: OsmBuildingMapSelection[];
  onSelectBuildingFeature: (osmSelection: OsmBuildingMapSelection) => void;
  onSelectPoiFeature: (poi: OsmPoiClientItem) => void;
  onToggleOnlineTiles: () => void;
}

function parseJsonProperty<T>(val: unknown, fallback: T): T {
  if (val === undefined || val === null) return fallback;
  if (typeof val === "string") {
    try {
      return JSON.parse(val) as T;
    } catch {
      return fallback;
    }
  }
  return val as T;
}

export function CampusMap({
  campusBbox,
  campusCenter,
  layerVisibility,
  basemapMode = "standard",
  satelliteOpacity = 0.92,
  satelliteProvider: satelliteProviderProp,
  onChangeBasemapMode,
  onChangeSatelliteOpacity,
  onToggleBasemapOverlay,
  selectedBuildingId = null,
  selectedOsmIds,
  selectedPoiOsmId,
  focusTarget,
  fitCampusSignal,
  namedLandmarks,
  onSelectBuildingFeature,
  onSelectPoiFeature,
  onToggleOnlineTiles,
}: CampusMapProps) {
  const defaultProvider = useMemo(() => resolveSatelliteProviderConfig(), []);
  const satelliteProvider = satelliteProviderProp ?? defaultProvider;

  const [localBasemapMode, setLocalBasemapMode] = useState<BasemapMode>(basemapMode);
  const [localOpacity, setLocalOpacity] = useState(satelliteOpacity);
  const [customLabels, setCustomLabels] = useState<ManagedMapLabel[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/public/campus", { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { labels?: ManagedMapLabel[] } | null) => {
        if (!controller.signal.aborted && Array.isArray(json?.labels)) {
          setCustomLabels(json.labels);
        }
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);
  const activeBasemapMode = onChangeBasemapMode ? basemapMode : localBasemapMode;
  const activeOpacity = onChangeSatelliteOpacity ? satelliteOpacity : localOpacity;

  const handleBasemapModeChange = (next: BasemapMode) => {
    if (onChangeBasemapMode) onChangeBasemapMode(next);
    else setLocalBasemapMode(next);
  };
  const handleOpacityChange = (next: number) => {
    if (onChangeSatelliteOpacity) onChangeSatelliteOpacity(next);
    else setLocalOpacity(next);
  };

  const derivedOverlays: BasemapOverlayState = useMemo(
    () => ({
      buildings:
        layerVisibility.matchedBuildings ||
        layerVisibility.reviewBuildings ||
        layerVisibility.unidentifiedCampusBuildings,
      roadsAndPaths: layerVisibility.roads || layerVisibility.walkingPaths,
      entrances: layerVisibility.entrances,
      labels: layerVisibility.labels,
      campusBoundary: layerVisibility.campusBoundary,
    }),
    [layerVisibility]
  );
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const [mapReady, setMapReady] = useState(false);
  const [bearing, setBearing] = useState(0);
  const [zoomLevel, setZoomLevel] = useState(15.3);
  const [hoverInfo, setHoverInfo] = useState<{
    x: number;
    y: number;
    title: string;
    subtitle: string;
  } | null>(null);
  const [tileNotice, setTileNotice] = useState<string | null>(null);

  const onSelectBuildingRef = useRef(onSelectBuildingFeature);
  const onSelectPoiRef = useRef(onSelectPoiFeature);
  useEffect(() => {
    onSelectBuildingRef.current = onSelectBuildingFeature;
    onSelectPoiRef.current = onSelectPoiFeature;
  }, [onSelectBuildingFeature, onSelectPoiFeature]);

  // Initialize MapLibre GL map
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    let disposed = false;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: buildCampusMapStyle(layerVisibility.onlineOsmTiles),
      center: campusCenter,
      zoom: 15.3,
      minZoom: 13.5,
      maxZoom: 19.5,
      pitchWithRotate: true,
      attributionControl: false,
    });

    map.addControl(
      new maplibregl.AttributionControl({
        compact: true,
        customAttribution: "MANIT GeoJSON & OSM Data",
      }),
      "bottom-left"
    );

    map.on("load", () => {
      if (disposed) return;
      setMapReady(true);
      map.fitBounds(
        [
          [campusBbox[0], campusBbox[1]],
          [campusBbox[2], campusBbox[3]],
        ],
        { padding: { top: 48, bottom: 48, left: 48, right: 48 }, duration: 0 }
      );
    });

    map.on("rotate", () => {
      setBearing(map.getBearing());
    });

    map.on("zoom", () => {
      setZoomLevel(map.getZoom());
    });

    // Gracefully surface raster tile connectivity issues without breaking map
    map.on("error", (ev) => {
      const errWithSource = ev as { sourceId?: string };
      if (errWithSource.sourceId === "campus-satellite-tiles") {
        setTileNotice(
          "Satellite imagery tiles unreachable — campus vector layers remain active."
        );
      } else if (errWithSource.sourceId === "osm-raster-tiles") {
        setTileNotice("Online OSM street tiles unreachable — showing local campus map.");
      }
    });

    const buildingLayers = [
      "buildings-matched-fill",
      "buildings-review-fill",
      "buildings-unidentified-fill",
      "buildings-outside-fill",
    ];

    const handleAppGeometryClick = (e: maplibregl.MapLayerMouseEvent) => {
      const feat = e.features?.[0];
      if (!feat || !feat.properties) return;
      const p = feat.properties;
      const entityId = p.entity_id ? String(p.entity_id) : null;
      const osmId = p.osm_id ? String(p.osm_id) : String(p.geometry_id ?? "");
      const label = p.building_name
        ? String(p.building_name)
        : p.label
          ? String(p.label)
          : null;

      if (entityId) {
        const selection: OsmBuildingMapSelection = {
          osm_id: osmId,
          osm_type: "application",
          name: label,
          building: String(p.category ?? "yes"),
          levels: null,
          inside_campus: true,
          match_classification: "matched_manit_building",
          primary_building_id: entityId,
          linked_buildings: [],
          centroid: [e.lngLat.lng, e.lngLat.lat],
          tags: { origin_kind: String(p.origin_kind ?? "published_app") },
        };
        onSelectBuildingRef.current(selection);
        return;
      }

      if (feat.geometry.type === "Point") {
        const coords = feat.geometry.coordinates as [number, number];
        onSelectPoiRef.current({
          osm_id: osmId,
          osm_type: "application",
          osm_numeric_id: String(p.geometry_id ?? ""),
          name: label ?? "Published Campus Point",
          has_osm_name: Boolean(label),
          category: String(p.category ?? p.entity_type ?? "poi"),
          inside_campus: true,
          opening_hours: null,
          website: null,
          tags: { origin_kind: String(p.origin_kind ?? "published_app") },
          coordinates: coords,
        });
      }
    };

    const handleBuildingClick = (e: maplibregl.MapLayerMouseEvent) => {
      const feat = e.features?.[0];
      if (!feat || !feat.properties) return;
      const p = feat.properties;
      const selection: OsmBuildingMapSelection = {
        osm_id: String(p.osm_id),
        osm_type: String(p.osm_type ?? "way"),
        name: p.name ? String(p.name) : null,
        building: p.building ? String(p.building) : null,
        levels: p.levels ? String(p.levels) : null,
        inside_campus: Boolean(p.inside_campus === true || p.inside_campus === "true"),
        match_classification:
          (p.match_classification as OsmBuildingMapSelection["match_classification"]) ??
          "unidentified_campus_structure",
        primary_building_id: p.primary_building_id ? String(p.primary_building_id) : null,
        linked_buildings: parseJsonProperty(p.linked_buildings, []),
        centroid: parseJsonProperty<[number, number]>(p.centroid, [
          e.lngLat.lng,
          e.lngLat.lat,
        ]),
        tags: parseJsonProperty<Record<string, string>>(p.tags, {}),
      };
      onSelectBuildingRef.current(selection);
    };

    const handlePoiClick = (e: maplibregl.MapLayerMouseEvent) => {
      const feat = e.features?.[0];
      if (!feat || !feat.properties || feat.geometry.type !== "Point") return;
      const p = feat.properties;
      const coords = feat.geometry.coordinates as [number, number];
      const poi: OsmPoiClientItem = {
        osm_id: String(p.osm_id),
        osm_type: String(p.osm_type ?? "node"),
        osm_numeric_id: String(p.osm_numeric_id ?? ""),
        name: String(p.name ?? "Campus Point"),
        has_osm_name: Boolean(p.has_osm_name === true || p.has_osm_name === "true"),
        category: String(p.category ?? "other"),
        inside_campus: Boolean(p.inside_campus === true || p.inside_campus === "true"),
        opening_hours: p.opening_hours ? String(p.opening_hours) : null,
        website: p.website ? String(p.website) : null,
        tags: parseJsonProperty<Record<string, string>>(p.tags, {}),
        coordinates: coords,
      };
      onSelectPoiRef.current(poi);
    };

    map.on("click", "pois-circle", handlePoiClick);
    map.on("click", "app-published-points", handleAppGeometryClick);
    map.on("click", "app-published-entrances", handleAppGeometryClick);
    map.on("click", "app-published-polygons", (e) => {
      const poiHits = map.queryRenderedFeatures(e.point, {
        layers: ["pois-circle", "app-published-points", "app-published-entrances"].filter((l) =>
          Boolean(map.getLayer(l))
        ),
      });
      if (poiHits.length > 0) return;
      handleAppGeometryClick(e);
    });
    for (const lid of buildingLayers) {
      map.on("click", lid, (e) => {
        // Prefer POI or app-published geometry click when overlapping
        const priorityHits = map.queryRenderedFeatures(e.point, {
          layers: [
            "pois-circle",
            "app-published-points",
            "app-published-entrances",
            "app-published-polygons",
          ].filter((l) => Boolean(map.getLayer(l))),
        });
        if (priorityHits.length > 0) return;
        handleBuildingClick(e);
      });
    }

    // Hover tooltip on buildings and POIs
    map.on("mousemove", (e) => {
      const appHits = map.queryRenderedFeatures(e.point, {
        layers: ["app-published-entrances", "app-published-points", "app-published-polygons"].filter(
          (l) => Boolean(map.getLayer(l))
        ),
      });
      if (appHits.length > 0) {
        map.getCanvas().style.cursor = "pointer";
        const p = appHits[0].properties;
        setHoverInfo({
          x: e.point.x,
          y: e.point.y,
          title: String(p?.building_name ?? p?.label ?? p?.entity_id ?? "Published Campus Geometry"),
          subtitle: `${p?.entity_id ? `${p.entity_id} · ` : ""}${String(p?.origin_kind ?? "published_app").replace(/_/g, " ")}`,
        });
        return;
      }

      const poiHits = map.queryRenderedFeatures(e.point, { layers: ["pois-circle"] });
      if (poiHits.length > 0) {
        map.getCanvas().style.cursor = "pointer";
        const p = poiHits[0].properties;
        setHoverInfo({
          x: e.point.x,
          y: e.point.y,
          title: String(p?.name ?? "Point of Interest"),
          subtitle: String(p?.category ?? "poi").replace(/_/g, " "),
        });
        return;
      }

      const activeBldLayers = buildingLayers.filter((l) => Boolean(map.getLayer(l)));
      const bldHits = map.queryRenderedFeatures(e.point, { layers: activeBldLayers });
      if (bldHits.length > 0) {
        map.getCanvas().style.cursor = "pointer";
        const p = bldHits[0].properties;
        const label =
          (p?.primary_building_name && String(p.primary_building_name)) ||
          (p?.name && String(p.name)) ||
          "Unidentified Structure";
        const cls = String(p?.match_classification ?? "");
        const sub =
          cls === "matched_manit_building"
            ? `${p?.primary_building_id ?? ""} · OSM footprint`
            : cls === "review_needed"
              ? "Needs match review"
              : cls === "outside_campus_context"
                ? "Outside MANIT boundary"
                : `Unidentified (${p?.osm_id ?? ""})`;
        setHoverInfo({
          x: e.point.x,
          y: e.point.y,
          title: label,
          subtitle: sub,
        });
        return;
      }

      map.getCanvas().style.cursor = "";
      setHoverInfo(null);
    });

    map.on("mouseleave", () => {
      setHoverInfo(null);
    });

    mapRef.current = map;

    const resizeObserver = new ResizeObserver(() => {
      map.resize();
    });
    resizeObserver.observe(containerRef.current);

    return () => {
      disposed = true;
      resizeObserver.disconnect();
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      try {
        map.remove();
      } catch {
        // Ignore teardown race during dev StrictMode double-mount
      }
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Coordinate online OSM raster tiles (Standard view) + Satellite / Hybrid basemap & layer visibility cleanly
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    setTileNotice(null);

    const hasOsmRaster = Boolean(map.getSource("osm-raster-tiles"));
    const shouldShowOsmTiles = activeBasemapMode === "standard" && layerVisibility.onlineOsmTiles;

    if (shouldShowOsmTiles && !hasOsmRaster) {
      map.addSource("osm-raster-tiles", {
        type: "raster",
        tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
        tileSize: 256,
        attribution: "© OpenStreetMap contributors",
        maxzoom: 19,
      });
      map.addLayer(
        {
          id: "osm-raster-layer",
          type: "raster",
          source: "osm-raster-tiles",
          paint: {
            "raster-opacity": 0.45,
            "raster-saturation": -0.25,
          },
        },
        "campus-ground-fill"
      );
    } else if (!shouldShowOsmTiles && hasOsmRaster) {
      if (map.getLayer("osm-raster-layer")) map.removeLayer("osm-raster-layer");
      map.removeSource("osm-raster-tiles");
    }

    applyBasemapToMap(map, {
      mode: activeBasemapMode,
      provider: satelliteProvider,
      satelliteOpacity: activeOpacity,
      layerVisibility,
      overlays: derivedOverlays,
    });
  }, [
    activeBasemapMode,
    activeOpacity,
    derivedOverlays,
    layerVisibility,
    mapReady,
    satelliteProvider,
  ]);

  // Highlight selected building(s) and selected POI
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const filterIds = selectedOsmIds.length > 0 ? selectedOsmIds : ["__NONE__"];
    const bFilter: maplibregl.FilterSpecification = [
      "in",
      ["get", "osm_id"],
      ["literal", filterIds],
    ];
    if (map.getLayer("buildings-selected-fill")) {
      map.setFilter("buildings-selected-fill", bFilter);
    }
    if (map.getLayer("buildings-selected-outline")) {
      map.setFilter("buildings-selected-outline", bFilter);
    }

    const appFilter: maplibregl.FilterSpecification = [
      "any",
      ["in", ["get", "osm_id"], ["literal", filterIds]],
      ["in", ["get", "geometry_id"], ["literal", filterIds]],
      ["==", ["get", "entity_id"], selectedBuildingId ?? "__NONE__"],
    ];
    if (map.getLayer("app-published-selected-fill")) {
      map.setFilter("app-published-selected-fill", appFilter);
    }
    if (map.getLayer("app-published-selected-outline")) {
      map.setFilter("app-published-selected-outline", appFilter);
    }

    const pFilter: maplibregl.FilterSpecification = [
      "==",
      ["get", "osm_id"],
      selectedPoiOsmId ?? "__NONE__",
    ];
    if (map.getLayer("pois-selected-ring")) {
      map.setFilter("pois-selected-ring", pFilter);
    }
  }, [selectedBuildingId, selectedOsmIds, selectedPoiOsmId, mapReady]);

  // Fly to focus target when selection changes from search/sidebar
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !focusTarget) return;
    map.flyTo({
      center: focusTarget.coordinates,
      zoom: focusTarget.zoom ?? Math.max(map.getZoom(), 17),
      duration: 650,
      essential: true,
    });
  }, [focusTarget, mapReady]);

  // Fit campus bounds on trigger
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || fitCampusSignal === 0) return;
    map.fitBounds(
      [
        [campusBbox[0], campusBbox[1]],
        [campusBbox[2], campusBbox[3]],
      ],
      { padding: { top: 48, bottom: 48, left: 48, right: 48 }, duration: 650 }
    );
  }, [fitCampusSignal, campusBbox, mapReady]);

  const showLandmarkLabels = zoomLevel >= 15.1 && layerVisibility.labels;

  // Render crisp HTML campus landmark labels + admin-published custom labels cleanly with collision filtering
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    if (!layerVisibility.labels) return;

    const customPlacement = resolveVisibleLabelsForViewport({
      labels: customLabels,
      zoom: zoomLevel,
      preventOverlap: true,
      projectLngLat: (lng, lat) => {
        const pt = map.project([lng, lat]);
        return { x: pt.x, y: pt.y };
      },
    });

    const coveredBuildingIds = new Set<string>();
    for (const cl of customPlacement.placed) {
      if (typeof cl.lng !== "number" || typeof cl.lat !== "number") continue;
      if (activeBasemapMode === "satellite" && cl.entity_type !== "building") continue;
      if (cl.building_id) coveredBuildingIds.add(cl.building_id);

      const el = document.createElement("button");
      el.type = "button";
      el.className = "pointer-events-auto whitespace-nowrap rounded-md px-2 py-0.5 font-semibold shadow-sm transition";
      el.style.fontSize = `${cl.font_size}px`;
      el.style.color = cl.text_color;
      el.style.backgroundColor = cl.bg_color;
      el.style.border = `1px solid ${cl.outline_color}`;
      el.textContent = formatMapLabelDisplayText(cl);

      const matchingLandmark = cl.building_id
        ? namedLandmarks.find((lm) => lm.primary_building_id === cl.building_id)
        : undefined;
      if (matchingLandmark) {
        el.addEventListener("click", (ev) => {
          ev.stopPropagation();
          onSelectBuildingRef.current(matchingLandmark);
        });
      }

      const marker = new maplibregl.Marker({ element: el, anchor: "center" })
        .setLngLat([cl.lng, cl.lat])
        .addTo(map);
      markersRef.current.push(marker);
    }

    if (!showLandmarkLabels) {
      return () => {
        markersRef.current.forEach((m) => m.remove());
        markersRef.current = [];
      };
    }

    for (const lm of namedLandmarks) {
      if (!lm.name) continue;
      if (lm.primary_building_id && coveredBuildingIds.has(lm.primary_building_id)) {
        continue;
      }
      const isSelected =
        selectedOsmIds.includes(lm.osm_id) ||
        Boolean(selectedBuildingId && lm.primary_building_id === selectedBuildingId);
      const isAppOwned = lm.tags?.origin_kind === "published_app" || lm.osm_type === "application";

      // In pure Satellite mode, suppress general OSM pills while preserving app-owned & selected landmarks
      if (activeBasemapMode === "satellite" && !isSelected && !isAppOwned) {
        continue;
      }

      if (
        lm.match_classification === "matched_manit_building" &&
        !layerVisibility.matchedBuildings
      ) {
        continue;
      }
      if (
        lm.match_classification === "review_needed" &&
        !layerVisibility.reviewBuildings
      ) {
        continue;
      }

      const displayLabel = lm.linked_buildings[0]?.name ?? lm.name;
      const shortLabel =
        displayLabel.length > 26 ? `${displayLabel.slice(0, 24)}…` : displayLabel;

      const el = document.createElement("button");
      el.type = "button";
      el.className = `pointer-events-auto whitespace-nowrap rounded-md px-1.5 py-0.5 text-[10px] font-semibold shadow-sm transition ${
        isSelected
          ? "bg-orange-600 text-white ring-2 ring-white"
          : lm.match_classification === "review_needed"
            ? "border border-amber-300 bg-amber-50/95 text-amber-900 hover:bg-amber-100"
            : activeBasemapMode === "hybrid" || activeBasemapMode === "satellite"
              ? "border border-slate-300 bg-slate-900/85 text-white hover:bg-slate-800"
              : "border border-slate-200 bg-white/92 text-slate-800 hover:bg-blue-50 hover:text-blue-800"
      }`;
      el.textContent = shortLabel;
      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        onSelectBuildingRef.current(lm);
      });

      const marker = new maplibregl.Marker({ element: el, anchor: "center" })
        .setLngLat(lm.centroid)
        .addTo(map);
      markersRef.current.push(marker);
    }

    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
    };
  }, [
    customLabels,
    namedLandmarks,
    showLandmarkLabels,
    zoomLevel,
    layerVisibility.labels,
    activeBasemapMode,
    selectedBuildingId,
    selectedOsmIds,
    layerVisibility.matchedBuildings,
    layerVisibility.reviewBuildings,
    mapReady,
  ]);

  const handleFitCampus = () => {
    const map = mapRef.current;
    if (!map) return;
    map.fitBounds(
      [
        [campusBbox[0], campusBbox[1]],
        [campusBbox[2], campusBbox[3]],
      ],
      { padding: { top: 48, bottom: 48, left: 48, right: 48 }, duration: 650 }
    );
  };

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#f1efe9]">
      <div ref={containerRef} className="h-full w-full" data-testid="campus-map-canvas" />

      {/* Basemap Mode & Overlay Switcher */}
      <div className="pointer-events-none absolute top-14 left-3 z-20 md:top-3">
        <div className="pointer-events-auto">
          <BasemapControlCard
            mode={activeBasemapMode}
            provider={satelliteProvider}
            overlays={derivedOverlays}
            satelliteOpacity={activeOpacity}
            imageryError={tileNotice}
            onChangeMode={handleBasemapModeChange}
            onToggleOverlay={(key) => onToggleBasemapOverlay?.(key)}
            onChangeOpacity={handleOpacityChange}
            onDismissError={() => setTileNotice(null)}
          />
        </div>
      </div>

      {/* Explicit Imagery & OSM Attribution Strip when Satellite/Hybrid active */}
      {activeBasemapMode !== "standard" && (
        <div className="pointer-events-none absolute bottom-2 left-10 z-20 max-w-[65vw] rounded-lg border border-slate-200/80 bg-white/90 px-2.5 py-1 text-[10px] text-slate-700 shadow-sm backdrop-blur-xs">
          {buildCombinedBasemapAttribution({
            mode: activeBasemapMode,
            provider: satelliteProvider,
            osmVisible: derivedOverlays.buildings || derivedOverlays.roadsAndPaths,
          }).join(" | ")}
        </div>
      )}

      {!mapReady && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-50/80 backdrop-blur-xs">
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 shadow-sm">
            Loading MANIT Bhopal GIS layers...
          </div>
        </div>
      )}

      {tileNotice && (
        <div className="absolute top-3 right-3 z-20 rounded-lg border border-amber-200 bg-amber-50/95 px-3 py-1.5 text-xs font-medium text-amber-800 shadow-sm">
          {tileNotice}
        </div>
      )}

      {hoverInfo && (
        <div
          className="pointer-events-none absolute z-30 max-w-xs -translate-x-1/2 -translate-y-full rounded-lg border border-slate-200 bg-slate-900/92 px-2.5 py-1.5 text-white shadow-lg"
          style={{ left: hoverInfo.x, top: Math.max(12, hoverInfo.y - 10) }}
        >
          <div className="text-xs font-semibold leading-snug">{hoverInfo.title}</div>
          <div className="text-[10px] text-slate-300">{hoverInfo.subtitle}</div>
        </div>
      )}

      <MapControls
        onZoomIn={() => mapRef.current?.zoomIn({ duration: 250 })}
        onZoomOut={() => mapRef.current?.zoomOut({ duration: 250 })}
        onFitCampus={handleFitCampus}
        onResetNorth={() => mapRef.current?.easeTo({ bearing: 0, pitch: 0, duration: 400 })}
        bearing={bearing}
        onlineTilesEnabled={layerVisibility.onlineOsmTiles}
        onToggleOnlineTiles={onToggleOnlineTiles}
      />
    </div>
  );
}
