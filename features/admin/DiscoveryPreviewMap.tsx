"use client";

import React, { useEffect, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import { Compass, Crosshair, Maximize2, Minimize2 } from "lucide-react";
import type { GeoJsonGeometry } from "@/lib/admin/types";
import { buildCampusMapStyle } from "@/features/map/mapStyle";
import {
  extractGeoJsonBounds,
  type DiscoveryTargetContext,
} from "@/lib/admin/discovery/preview";

const MANIT_DEFAULT_CENTER: [number, number] = [77.4083382, 23.2142858];

interface DiscoveryPreviewMapProps {
  candidateName: string;
  context: DiscoveryTargetContext;
  onSelectNearbyBuilding: (buildingId: string) => void;
}

export function DiscoveryPreviewMap({
  candidateName,
  context,
  onSelectNearbyBuilding,
}: DiscoveryPreviewMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const selectNearbyRef = useRef(onSelectNearbyBuilding);
  selectNearbyRef.current = onSelectNearbyBuilding;

  const [mapReady, setMapReady] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const fitTarget = (focus: "both" | "candidate" | "target" | "campus") => {
    const map = mapRef.current;
    if (!map) return;

    if (focus === "campus") {
      map.flyTo({ center: MANIT_DEFAULT_CENTER, zoom: 15.2, duration: 500 });
      return;
    }

    const geoms: Array<GeoJsonGeometry | null | undefined> = [];
    const pts: Array<[number, number] | null | undefined> = [];

    if (focus === "candidate" || focus === "both") {
      geoms.push(context.candidateGeometry);
      pts.push(context.candidateCentroid);
    }
    if (focus === "target" || focus === "both") {
      geoms.push(context.primaryTargetGeometry);
      pts.push(context.targetCentroid);
    }

    const bounds = extractGeoJsonBounds(geoms, pts);
    if (!bounds) {
      map.flyTo({ center: MANIT_DEFAULT_CENTER, zoom: 15.2, duration: 500 });
      return;
    }

    const [[minLng, minLat], [maxLng, maxLat]] = bounds;
    const isSinglePoint =
      Math.abs(maxLng - minLng) < 0.00015 && Math.abs(maxLat - minLat) < 0.00015;

    if (isSinglePoint) {
      map.flyTo({
        center: [(minLng + maxLng) / 2, (minLat + maxLat) / 2],
        zoom: 17.8,
        duration: 500,
      });
    } else {
      map.fitBounds(bounds, { padding: 52, maxZoom: 18.2, duration: 500 });
    }
  };

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    let disposed = false;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: buildCampusMapStyle(false),
      center: MANIT_DEFAULT_CENTER,
      zoom: 15.3,
      minZoom: 13.5,
      maxZoom: 20,
      attributionControl: false,
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");

    map.on("load", () => {
      if (disposed) return;

      map.addSource("discovery-preview-nearby", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addSource("discovery-preview-target", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addSource("discovery-preview-candidate", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addSource("discovery-preview-connector", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });

      // Nearby campus buildings (clickable amber polygons/pins)
      map.addLayer({
        id: "discovery-preview-nearby-fill",
        type: "fill",
        source: "discovery-preview-nearby",
        filter: ["in", ["geometry-type"], ["literal", ["Polygon", "MultiPolygon"]]],
        paint: {
          "fill-color": "#f59e0b",
          "fill-opacity": 0.16,
        },
      });
      map.addLayer({
        id: "discovery-preview-nearby-line",
        type: "line",
        source: "discovery-preview-nearby",
        filter: ["in", ["geometry-type"], ["literal", ["Polygon", "MultiPolygon"]]],
        paint: {
          "line-color": "#d97706",
          "line-width": 1.6,
          "line-dasharray": [2, 2],
        },
      });
      map.addLayer({
        id: "discovery-preview-nearby-pins",
        type: "circle",
        source: "discovery-preview-nearby",
        filter: ["==", ["geometry-type"], "Point"],
        paint: {
          "circle-radius": 6,
          "circle-color": "#d97706",
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 2,
        },
      });

      // Stored Target MANIT Building (Emerald solid)
      map.addLayer({
        id: "discovery-preview-target-fill",
        type: "fill",
        source: "discovery-preview-target",
        filter: ["in", ["geometry-type"], ["literal", ["Polygon", "MultiPolygon"]]],
        paint: {
          "fill-color": "#10b981",
          "fill-opacity": 0.35,
        },
      });
      map.addLayer({
        id: "discovery-preview-target-line",
        type: "line",
        source: "discovery-preview-target",
        paint: {
          "line-color": "#047857",
          "line-width": 3,
        },
      });
      map.addLayer({
        id: "discovery-preview-target-point",
        type: "circle",
        source: "discovery-preview-target",
        filter: ["==", ["geometry-type"], "Point"],
        paint: {
          "circle-radius": 7,
          "circle-color": "#047857",
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 2,
        },
      });

      // Discovered Candidate Geometry (Indigo bright highlight)
      map.addLayer({
        id: "discovery-preview-candidate-fill",
        type: "fill",
        source: "discovery-preview-candidate",
        filter: ["in", ["geometry-type"], ["literal", ["Polygon", "MultiPolygon"]]],
        paint: {
          "fill-color": "#4f46e5",
          "fill-opacity": 0.42,
        },
      });
      map.addLayer({
        id: "discovery-preview-candidate-line",
        type: "line",
        source: "discovery-preview-candidate",
        paint: {
          "line-color": "#3730a3",
          "line-width": 3,
          "line-dasharray": [3, 1.5],
        },
      });
      map.addLayer({
        id: "discovery-preview-candidate-point",
        type: "circle",
        source: "discovery-preview-candidate",
        filter: ["==", ["geometry-type"], "Point"],
        paint: {
          "circle-radius": 8,
          "circle-color": "#4f46e5",
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 2.5,
        },
      });

      // Dashed offset connector between candidate centroid and target centroid
      map.addLayer({
        id: "discovery-preview-connector-line",
        type: "line",
        source: "discovery-preview-connector",
        paint: {
          "line-color": "#e11d48",
          "line-width": 2,
          "line-dasharray": [2, 2],
        },
      });

      map.on("click", (ev) => {
        const hits = map.queryRenderedFeatures(ev.point, {
          layers: [
            "discovery-preview-nearby-fill",
            "discovery-preview-nearby-pins",
          ].filter((l) => Boolean(map.getLayer(l))),
        });
        const bId = hits[0]?.properties?.building_id;
        if (typeof bId === "string" && bId) {
          selectNearbyRef.current(bId);
        }
      });

      setMapReady(true);
    });

    mapRef.current = map;

    return () => {
      disposed = true;
      try {
        map.remove();
      } catch {
        // Ignore teardown issues on unmount
      }
      mapRef.current = null;
    };
  }, []);

  // Resize MapLibre smoothly when container expands/collapses
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const t = setTimeout(() => {
      try {
        map.resize();
      } catch {
        // Ignore resize on unmounted map
      }
    }, 60);
    return () => clearTimeout(t);
  }, [expanded, mapReady]);

  // Sync overlay GeoJSON layers & fit bounds whenever candidate or target changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const targetSrc = map.getSource("discovery-preview-target") as
      | maplibregl.GeoJSONSource
      | undefined;
    const candSrc = map.getSource("discovery-preview-candidate") as
      | maplibregl.GeoJSONSource
      | undefined;
    const nearbySrc = map.getSource("discovery-preview-nearby") as
      | maplibregl.GeoJSONSource
      | undefined;
    const connSrc = map.getSource("discovery-preview-connector") as
      | maplibregl.GeoJSONSource
      | undefined;

    if (targetSrc) {
      const targetFeatures: GeoJSON.Feature[] = context.targetGeometryRecords.map((g) => ({
        type: "Feature",
        id: g.geometry_id,
        properties: { building_id: g.entity_id ?? "" },
        geometry: g.geometry as unknown as GeoJSON.Geometry,
      }));
      if (targetFeatures.length === 0 && context.primaryTargetGeometry) {
        targetFeatures.push({
          type: "Feature",
          properties: { building_id: context.targetBuilding?.building_id ?? "" },
          geometry: context.primaryTargetGeometry as unknown as GeoJSON.Geometry,
        });
      }
      if (context.targetCentroid) {
        targetFeatures.push({
          type: "Feature",
          properties: { label: context.targetBuilding?.building_id ?? "Target" },
          geometry: { type: "Point", coordinates: context.targetCentroid },
        });
      }
      targetSrc.setData({ type: "FeatureCollection", features: targetFeatures });
    }

    if (candSrc) {
      const candFeatures: GeoJSON.Feature[] = [];
      if (context.candidateGeometry) {
        candFeatures.push({
          type: "Feature",
          properties: { name: candidateName },
          geometry: context.candidateGeometry as unknown as GeoJSON.Geometry,
        });
      }
      if (
        context.candidateCentroid &&
        context.candidateGeometry?.type !== "Point"
      ) {
        candFeatures.push({
          type: "Feature",
          properties: { name: candidateName },
          geometry: { type: "Point", coordinates: context.candidateCentroid },
        });
      }
      candSrc.setData({ type: "FeatureCollection", features: candFeatures });
    }

    if (nearbySrc) {
      const nearbyFeatures: GeoJSON.Feature[] = [];
      for (const n of context.nearbyBuildings) {
        if (n.building.building_id === context.targetBuilding?.building_id) continue;
        if (n.geometry) {
          nearbyFeatures.push({
            type: "Feature",
            properties: { building_id: n.building.building_id, name: n.building.name },
            geometry: n.geometry as unknown as GeoJSON.Geometry,
          });
        }
        nearbyFeatures.push({
          type: "Feature",
          properties: { building_id: n.building.building_id, name: n.building.name },
          geometry: { type: "Point", coordinates: n.centroid },
        });
      }
      nearbySrc.setData({ type: "FeatureCollection", features: nearbyFeatures });
    }

    if (connSrc) {
      const showConnector =
        Boolean(context.candidateCentroid) &&
        Boolean(context.targetCentroid) &&
        (context.distanceMeters ?? 0) >= 5;
      connSrc.setData({
        type: "FeatureCollection",
        features:
          showConnector && context.candidateCentroid && context.targetCentroid
            ? [
                {
                  type: "Feature",
                  properties: {},
                  geometry: {
                    type: "LineString",
                    coordinates: [context.candidateCentroid, context.targetCentroid],
                  },
                },
              ]
            : [],
      });
    }

    const bounds = extractGeoJsonBounds(
      [context.candidateGeometry, context.primaryTargetGeometry],
      [context.candidateCentroid, context.targetCentroid]
    );
    if (bounds) {
      const [[minLng, minLat], [maxLng, maxLat]] = bounds;
      const isSingle =
        Math.abs(maxLng - minLng) < 0.00015 && Math.abs(maxLat - minLat) < 0.00015;
      if (isSingle) {
        map.flyTo({
          center: [(minLng + maxLng) / 2, (minLat + maxLat) / 2],
          zoom: 17.6,
          duration: 450,
        });
      } else {
        map.fitBounds(bounds, { padding: 48, maxZoom: 18, duration: 450 });
      }
    } else {
      map.flyTo({ center: MANIT_DEFAULT_CENTER, zoom: 15.2, duration: 450 });
    }
  }, [mapReady, candidateName, context]);

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 font-semibold text-indigo-800">
            <span className="h-2.5 w-2.5 rounded-xs border border-indigo-800 bg-indigo-500" />
            Candidate
          </span>
          <span className="inline-flex items-center gap-1 font-semibold text-emerald-800">
            <span className="h-2.5 w-2.5 rounded-xs border border-emerald-800 bg-emerald-500" />
            Target Building
          </span>
          <span className="inline-flex items-center gap-1 text-amber-800">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
            Nearby (click to compare)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => fitTarget("both")}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Crosshair className="h-3 w-3" /> Fit Both
          </button>
          {context.candidateCentroid && (
            <button
              type="button"
              onClick={() => fitTarget("candidate")}
              className="rounded-md border border-indigo-200 bg-indigo-50 px-2 py-1 font-semibold text-indigo-800 hover:bg-indigo-100"
            >
              Candidate
            </button>
          )}
          {context.targetCentroid && (
            <button
              type="button"
              onClick={() => fitTarget("target")}
              className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              Target
            </button>
          )}
          <button
            type="button"
            onClick={() => fitTarget("campus")}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Compass className="h-3 w-3" /> Campus
          </button>
          <button
            type="button"
            title={expanded ? "Compact map" : "Expand map"}
            onClick={() => setExpanded((v) => !v)}
            className="rounded-md border border-slate-200 bg-white p-1 text-slate-700 hover:bg-slate-50"
          >
            {expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Map Canvas */}
      <div className="relative">
        <div
          ref={containerRef}
          className={`w-full transition-all ${expanded ? "h-80" : "h-60"}`}
        />
        {!context.candidateCentroid && !context.targetCentroid && (
          <div className="pointer-events-none absolute inset-x-3 bottom-3 rounded-lg border border-slate-200 bg-white/95 px-3 py-2 text-[11px] text-slate-700 shadow-sm">
            No spatial coordinates attached to this source lead yet. Select a target record below
            to preview where the target building is located on campus.
          </div>
        )}
        {context.distanceMeters !== null && (
          <div className="pointer-events-none absolute top-2.5 left-2.5 rounded-lg border border-slate-200 bg-white/95 px-2.5 py-1 text-[11px] font-semibold text-slate-800 shadow-xs">
            {context.distanceMeters <= 5
              ? "Direct spatial overlap (~0-5m)"
              : `Offset between candidate & target: ~${context.distanceMeters}m`}
          </div>
        )}
      </div>
    </div>
  );
}
