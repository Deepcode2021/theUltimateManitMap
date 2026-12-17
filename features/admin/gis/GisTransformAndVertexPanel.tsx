"use client";

import React, { useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Combine,
  Crosshair,
  Layers,
  Maximize,
  Minus,
  Plus,
  RotateCw,
  Scissors,
} from "lucide-react";
import type { GeoJsonGeometry } from "@/lib/admin/types";
import {
  measureGeometry,
  type LngLat,
} from "@/lib/admin/gis/geometry-ops";
import { validateOutdoorGeoJson } from "@/lib/admin/geometry";
import { Badge } from "@/components/ui/Badge";

interface GisTransformAndVertexPanelProps {
  activeGeom: GeoJsonGeometry | null;
  selectedPolygonCount: number;
  selectedCount: number;
  canEditGeom: boolean;
  onRotate: (angleDeg: number) => void;
  onScale: (factor: number) => void;
  onNudgeMeters: (dxMeters: number, dyMeters: number) => void;
  onStartSplit: () => void;
  onMergePolygons: () => void;
  onGroupAsMultiPolygon: () => void;
  onInsertVertexMidpoint: (edgeIndex: number) => void;
  onDeleteVertex: (vertexIndex: number) => void;
  onUpdateVertexCoord: (vertexIndex: number, nextCoord: LngLat) => void;
  onFlyToCoord: (coord: LngLat) => void;
}

export function GisTransformAndVertexPanel({
  activeGeom,
  selectedPolygonCount,
  selectedCount,
  canEditGeom,
  onRotate,
  onScale,
  onNudgeMeters,
  onStartSplit,
  onMergePolygons,
  onGroupAsMultiPolygon,
  onInsertVertexMidpoint,
  onDeleteVertex,
  onUpdateVertexCoord,
  onFlyToCoord,
}: GisTransformAndVertexPanelProps) {
  const [angleInput, setAngleInput] = useState("15");
  const [scaleInput, setScaleInput] = useState("1.05");
  const [nudgeStepM, setNudgeStepM] = useState(1);
  const [showVertices, setShowVertices] = useState(false);
  const [vertexDrafts, setVertexDrafts] = useState<Record<number, { lng: string; lat: string }>>({});

  if (!activeGeom && selectedCount < 2) {
    return null;
  }

  const metrics = activeGeom ? measureGeometry(activeGeom) : null;
  const validation = activeGeom ? validateOutdoorGeoJson(activeGeom) : null;

  // Extract editable primary vertices for single Point / LineString / Polygon outer ring
  const editableVertices: LngLat[] = (() => {
    if (!activeGeom) return [];
    if (activeGeom.type === "Point") return [activeGeom.coordinates as LngLat];
    if (activeGeom.type === "LineString") return activeGeom.coordinates as LngLat[];
    if (activeGeom.type === "Polygon") {
      const outer = (activeGeom.coordinates as LngLat[][])[0] ?? [];
      return outer.length >= 4 ? outer.slice(0, outer.length - 1) : outer;
    }
    return [];
  })();

  const edgeCount =
    activeGeom?.type === "Polygon"
      ? editableVertices.length
      : activeGeom?.type === "LineString"
        ? Math.max(0, editableVertices.length - 1)
        : 0;

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-slate-900">GIS Precision &amp; Topology</span>
        {validation && (
          <Badge tone={validation.valid ? "verified" : "unavailable"}>
            {validation.valid ? "Valid GeoJSON" : "Invalid Geometry"}
          </Badge>
        )}
      </div>

      {validation && !validation.valid && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-800">
          {validation.errors.join("; ")}
        </div>
      )}

      {/* Measurements Summary */}
      {metrics && (
        <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-slate-200 bg-white p-2 text-[11px]">
          <div>
            <span className="text-slate-500">Type / Vertices</span>
            <div className="font-semibold text-slate-900">
              {metrics.kind} · {metrics.vertexCount} pts
              {activeGeom?.type === "MultiPolygon"
                ? ` (${(activeGeom.coordinates as unknown[]).length} parts)`
                : ""}
            </div>
          </div>
          <div>
            <span className="text-slate-500">
              {metrics.kind === "LineString" ? "Length" : "Perimeter"}
            </span>
            <div className="font-mono font-semibold text-slate-900">
              {metrics.perimeterMeters.toFixed(2)} m
            </div>
          </div>
          {metrics.areaSqMeters > 0 && (
            <>
              <div>
                <span className="text-slate-500">Area (m² / ha)</span>
                <div className="font-mono font-semibold text-slate-900">
                  {metrics.areaSqMeters.toFixed(1)} m² ({metrics.areaHectares.toFixed(4)} ha)
                </div>
              </div>
              <div>
                <span className="text-slate-500">Area (sq ft)</span>
                <div className="font-mono font-semibold text-slate-900">
                  {Math.round(metrics.areaSqFeet).toLocaleString()} ft²
                </div>
              </div>
            </>
          )}
          {metrics.centroid && (
            <div className="col-span-2 border-t border-slate-100 pt-1 font-mono text-[10px] text-slate-500">
              Centroid: {metrics.centroid[0].toFixed(6)}, {metrics.centroid[1].toFixed(6)}
            </div>
          )}
        </div>
      )}

      {/* Polygon Split / Multi-Polygon Merge Controls */}
      {canEditGeom && (
        <div className="space-y-1.5">
          {activeGeom?.type === "Polygon" && (
            <button
              type="button"
              onClick={onStartSplit}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
            >
              <Scissors className="h-3.5 w-3.5" />
              Split Polygon by Cut Line
            </button>
          )}

          {selectedPolygonCount >= 2 && (
            <div className="grid grid-cols-1 gap-1.5">
              <button
                type="button"
                onClick={onMergePolygons}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-700"
              >
                <Combine className="h-3.5 w-3.5" />
                Merge {selectedPolygonCount} Selected Polygons
              </button>
              <button
                type="button"
                onClick={onGroupAsMultiPolygon}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 px-2.5 py-1.5 text-[11px] font-semibold text-indigo-900 hover:bg-indigo-100"
              >
                <Layers className="h-3.5 w-3.5" />
                Preview as Combined MultiPolygon
              </button>
            </div>
          )}
        </div>
      )}

      {/* Rotate, Scale & Nudge Controls */}
      {canEditGeom && activeGeom && (
        <div className="space-y-2 border-t border-slate-200 pt-2">
          {/* Rotate */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700">
              <span className="inline-flex items-center gap-1">
                <RotateCw className="h-3 w-3" /> Rotate (Clockwise °)
              </span>
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  step={1}
                  value={angleInput}
                  onChange={(e) => setAngleInput(e.target.value)}
                  className="w-14 rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px]"
                />
                <button
                  type="button"
                  onClick={() => {
                    const v = Number(angleInput);
                    if (Number.isFinite(v) && v !== 0) onRotate(v);
                  }}
                  className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-slate-900"
                >
                  Apply
                </button>
              </div>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {[-15, -5, 5, 15].map((deg) => (
                <button
                  key={deg}
                  type="button"
                  onClick={() => onRotate(deg)}
                  className="rounded border border-slate-200 bg-white py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100"
                >
                  {deg > 0 ? `+${deg}°` : `${deg}°`}
                </button>
              ))}
            </div>
          </div>

          {/* Scale */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700">
              <span className="inline-flex items-center gap-1">
                <Maximize className="h-3 w-3" /> Scale Factor
              </span>
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  step={0.05}
                  min={0.1}
                  max={5}
                  value={scaleInput}
                  onChange={(e) => setScaleInput(e.target.value)}
                  className="w-14 rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px]"
                />
                <button
                  type="button"
                  onClick={() => {
                    const f = Number(scaleInput);
                    if (Number.isFinite(f) && f > 0 && f !== 1) onScale(f);
                  }}
                  className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-slate-900"
                >
                  Apply
                </button>
              </div>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {[0.9, 0.95, 1.05, 1.1].map((fac) => (
                <button
                  key={fac}
                  type="button"
                  onClick={() => onScale(fac)}
                  className="rounded border border-slate-200 bg-white py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100"
                >
                  {fac}×
                </button>
              ))}
            </div>
          </div>

          {/* Move / Nudge Pad */}
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <div>
              <div className="text-[11px] font-semibold text-slate-700">Nudge Geometry</div>
              <div className="mt-1 flex gap-1">
                {[0.5, 1, 5].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setNudgeStepM(m)}
                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                      nudgeStepM === m
                        ? "bg-blue-600 text-white"
                        : "border border-slate-200 bg-white text-slate-600"
                    }`}
                  >
                    {m}m
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-3 gap-0.5">
              <span />
              <button
                type="button"
                title={`Move North ${nudgeStepM}m`}
                onClick={() => onNudgeMeters(0, nudgeStepM)}
                className="rounded border border-slate-200 bg-white p-1 hover:bg-slate-100"
              >
                <ArrowUp className="h-3 w-3" />
              </button>
              <span />
              <button
                type="button"
                title={`Move West ${nudgeStepM}m`}
                onClick={() => onNudgeMeters(-nudgeStepM, 0)}
                className="rounded border border-slate-200 bg-white p-1 hover:bg-slate-100"
              >
                <ArrowLeft className="h-3 w-3" />
              </button>
              <button
                type="button"
                title={`Move South ${nudgeStepM}m`}
                onClick={() => onNudgeMeters(0, -nudgeStepM)}
                className="rounded border border-slate-200 bg-white p-1 hover:bg-slate-100"
              >
                <ArrowDown className="h-3 w-3" />
              </button>
              <button
                type="button"
                title={`Move East ${nudgeStepM}m`}
                onClick={() => onNudgeMeters(nudgeStepM, 0)}
                className="rounded border border-slate-200 bg-white p-1 hover:bg-slate-100"
              >
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Expandable Vertex Inspector */}
      {canEditGeom && editableVertices.length > 0 && (
        <div className="border-t border-slate-200 pt-2">
          <button
            type="button"
            onClick={() => {
              setVertexDrafts({});
              setShowVertices((v) => !v);
            }}
            className="flex w-full items-center justify-between text-[11px] font-bold text-slate-700 hover:text-slate-900"
          >
            <span>Vertex Coordinates ({editableVertices.length})</span>
            {showVertices ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>

          {showVertices && (
            <div className="mt-2 max-h-48 space-y-1.5 overflow-y-auto pr-1 custom-scrollbar">
              {editableVertices.map((pt, idx) => {
                const draft = vertexDrafts[idx];
                const lngStr = draft?.lng ?? pt[0].toFixed(6);
                const latStr = draft?.lat ?? pt[1].toFixed(6);
                const canDeleteVertex =
                  (activeGeom?.type === "Polygon" && editableVertices.length > 3) ||
                  (activeGeom?.type === "LineString" && editableVertices.length > 2);
                const canInsertAfter = idx < edgeCount;

                return (
                  <div
                    key={idx}
                    className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1 text-[10px]"
                  >
                    <span className="w-5 shrink-0 text-center font-mono font-bold text-slate-500">
                      #{idx + 1}
                    </span>
                    <input
                      type="text"
                      aria-label={`Vertex ${idx + 1} longitude`}
                      value={lngStr}
                      onChange={(e) =>
                        setVertexDrafts((d) => ({
                          ...d,
                          [idx]: { lng: e.target.value, lat: d[idx]?.lat ?? pt[1].toFixed(6) },
                        }))
                      }
                      onBlur={() => {
                        const nl = Number(lngStr);
                        const na = Number(latStr);
                        if (Number.isFinite(nl) && Number.isFinite(na)) {
                          onUpdateVertexCoord(idx, [nl, na]);
                        }
                        setVertexDrafts((d) => {
                          const next = { ...d };
                          delete next[idx];
                          return next;
                        });
                      }}
                      className="w-20 rounded border border-slate-200 px-1 py-0.5 font-mono"
                    />
                    <input
                      type="text"
                      aria-label={`Vertex ${idx + 1} latitude`}
                      value={latStr}
                      onChange={(e) =>
                        setVertexDrafts((d) => ({
                          ...d,
                          [idx]: { lng: d[idx]?.lng ?? pt[0].toFixed(6), lat: e.target.value },
                        }))
                      }
                      onBlur={() => {
                        const nl = Number(lngStr);
                        const na = Number(latStr);
                        if (Number.isFinite(nl) && Number.isFinite(na)) {
                          onUpdateVertexCoord(idx, [nl, na]);
                        }
                        setVertexDrafts((d) => {
                          const next = { ...d };
                          delete next[idx];
                          return next;
                        });
                      }}
                      className="w-20 rounded border border-slate-200 px-1 py-0.5 font-mono"
                    />
                    <button
                      type="button"
                      title="Center map on vertex"
                      onClick={() => onFlyToCoord(pt)}
                      className="rounded p-0.5 text-slate-500 hover:bg-slate-100 hover:text-blue-600"
                    >
                      <Crosshair className="h-3 w-3" />
                    </button>
                    {canInsertAfter && (
                      <button
                        type="button"
                        title={`Insert midpoint after vertex #${idx + 1}`}
                        onClick={() => onInsertVertexMidpoint(idx)}
                        className="rounded p-0.5 text-emerald-600 hover:bg-emerald-50"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    )}
                    {canDeleteVertex && (
                      <button
                        type="button"
                        title={`Delete vertex #${idx + 1}`}
                        onClick={() => onDeleteVertex(idx)}
                        className="rounded p-0.5 text-rose-600 hover:bg-rose-50"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
