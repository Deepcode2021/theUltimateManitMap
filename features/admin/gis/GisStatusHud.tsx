"use client";

import React, { useEffect, useState } from "react";
import type maplibregl from "maplibre-gl";
import { AlertTriangle, CheckCircle2, Magnet } from "lucide-react";
import type { GeoJsonGeometry } from "@/lib/admin/types";
import {
  measureGeometry,
  type SnapHit,
} from "@/lib/admin/gis/geometry-ops";
import {
  buildCombinedBasemapAttribution,
  type BasemapMode,
  type SatelliteProviderConfig,
} from "@/lib/maps/basemap-config";
import { validateOutdoorGeoJson } from "@/lib/admin/geometry";
import type { EditorToolMode, EditorWorkflowMode } from "./types";

interface GisStatusHudProps {
  mapRef: React.MutableRefObject<maplibregl.Map | null>;
  mapReady: boolean;
  toolMode: EditorToolMode;
  workflowMode: EditorWorkflowMode;
  basemapMode?: BasemapMode;
  satelliteProvider?: SatelliteProviderConfig;
  snapEnabled: boolean;
  lastSnapHit: SnapHit | null;
  activeGeom: GeoJsonGeometry | null;
  measurementGeom: GeoJsonGeometry | null;
  liveMeasureGeom: GeoJsonGeometry | null;
  selectedCount: number;
  onClearMeasurement: () => void;
}

export function GisStatusHud({
  mapRef,
  mapReady,
  toolMode,
  workflowMode,
  basemapMode = "standard",
  satelliteProvider,
  snapEnabled,
  lastSnapHit,
  activeGeom,
  measurementGeom,
  liveMeasureGeom,
  selectedCount,
  onClearMeasurement,
}: GisStatusHudProps) {
  const [cursor, setCursor] = useState<[number, number] | null>(null);
  const [zoom, setZoom] = useState<number | null>(null);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    setZoom(map.getZoom());

    const onMove = (e: maplibregl.MapMouseEvent) => {
      setCursor([e.lngLat.lng, e.lngLat.lat]);
    };
    const onZoom = () => {
      setZoom(map.getZoom());
    };

    map.on("mousemove", onMove);
    map.on("zoom", onZoom);
    return () => {
      map.off("mousemove", onMove);
      map.off("zoom", onZoom);
    };
  }, [mapRef, mapReady]);

  const measureSource = liveMeasureGeom ?? measurementGeom ?? activeGeom;
  const metrics = measureSource ? measureGeometry(measureSource) : null;
  const validation = activeGeom ? validateOutdoorGeoJson(activeGeom) : null;

  const modeLabel =
    workflowMode === "split"
      ? "Split Cut Line"
      : workflowMode === "measure-distance"
        ? "Measure Distance"
        : workflowMode === "measure-area"
          ? "Measure Area"
          : workflowMode === "pick-entrance"
            ? "Pick Entrance Point"
            : `Draw / ${toolMode}`;

  return (
    <div className="pointer-events-auto flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white/95 px-3 py-1.5 text-[11px] shadow-md backdrop-blur-md">
      {/* Left: Cursor, Zoom & Mode */}
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="rounded-md bg-slate-900 px-2 py-0.5 font-semibold text-white">
          {modeLabel}
        </span>

        {cursor && (
          <span className="font-mono text-slate-700">
            {cursor[0].toFixed(6)}, {cursor[1].toFixed(6)}
          </span>
        )}

        {zoom !== null && (
          <span className="font-mono text-slate-500">Z{zoom.toFixed(1)}</span>
        )}

        {/* Snap Status */}
        <span
          className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium ${
            lastSnapHit
              ? "bg-emerald-100 text-emerald-900"
              : snapEnabled
                ? "bg-slate-100 text-slate-700"
                : "bg-slate-50 text-slate-400"
          }`}
        >
          <Magnet className="h-3 w-3" />
          {lastSnapHit
            ? `Snap: ${lastSnapHit.kind} (${lastSnapHit.sourceKind})`
            : snapEnabled
              ? "Snap On"
              : "Snap Off"}
        </span>

        {/* Live Measurement or Selected Measurement */}
        {metrics && (
          <span className="inline-flex items-center gap-1.5 rounded-md bg-cyan-50 px-2 py-0.5 font-mono font-semibold text-cyan-900">
            {metrics.areaSqMeters > 0
              ? `${metrics.areaSqMeters.toFixed(1)} m² · Perim ${metrics.perimeterMeters.toFixed(1)} m`
              : metrics.lengthMeters > 0
                ? `Len ${metrics.lengthMeters.toFixed(2)} m`
                : `Point (${metrics.centroid?.[0].toFixed(5)}, ${metrics.centroid?.[1].toFixed(5)})`}
            {measurementGeom && (
              <button
                type="button"
                onClick={onClearMeasurement}
                className="ml-1 rounded bg-cyan-200/70 px-1 text-[10px] font-bold text-cyan-950 hover:bg-cyan-300"
              >
                ×
              </button>
            )}
          </span>
        )}

        {selectedCount > 1 && (
          <span className="rounded-md bg-blue-100 px-1.5 py-0.5 font-semibold text-blue-900">
            {selectedCount} selected
          </span>
        )}

        {validation && (
          <span
            className={`inline-flex items-center gap-1 font-semibold ${
              validation.valid ? "text-emerald-700" : "text-rose-700"
            }`}
          >
            {validation.valid ? (
              <CheckCircle2 className="h-3 w-3" />
            ) : (
              <AlertTriangle className="h-3 w-3" />
            )}
            {validation.valid ? "Valid" : "Invalid"}
          </span>
        )}
      </div>

      {/* Right: Attribution & Layer Legend */}
      <div className="hidden flex-wrap items-center gap-2 text-[10px] text-slate-600 xl:flex">
        {basemapMode !== "standard" && satelliteProvider && (
          <span className="max-w-[260px] truncate rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700" title={buildCombinedBasemapAttribution({ mode: basemapMode, provider: satelliteProvider, osmVisible: true }).join(" | ")}>
            {buildCombinedBasemapAttribution({
              mode: basemapMode,
              provider: satelliteProvider,
              osmVisible: true,
            }).join(" | ")}
          </span>
        )}
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-xs bg-blue-600" /> OSM (Immutable)
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-xs bg-amber-500" /> Draft
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-xs bg-emerald-500" /> Confirmed
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-xs bg-sky-600" /> Published
        </span>
      </div>
    </div>
  );
}
