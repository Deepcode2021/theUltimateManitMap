"use client";

import React, { useState } from "react";
import {
  Compass,
  Info,
  Layers,
  Maximize2,
  Minus,
  Plus,
} from "lucide-react";

interface MapControlsProps {
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFitCampus: () => void;
  onResetNorth: () => void;
  bearing: number;
  onlineTilesEnabled: boolean;
  onToggleOnlineTiles: () => void;
}

export function MapControls({
  onZoomIn,
  onZoomOut,
  onFitCampus,
  onResetNorth,
  bearing,
  onlineTilesEnabled,
  onToggleOnlineTiles,
}: MapControlsProps) {
  const [showLegend, setShowLegend] = useState(false);

  return (
    <div className="pointer-events-none absolute right-3 bottom-5 z-20 flex flex-col items-end gap-2 sm:right-4 sm:bottom-6">
      {showLegend && (
        <div className="pointer-events-auto w-64 rounded-xl border border-slate-200 bg-white/95 p-3 shadow-lg backdrop-blur-md">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-700">
              Map Legend
            </span>
            <button
              type="button"
              onClick={() => setShowLegend(false)}
              className="text-xs text-slate-500 hover:text-slate-800"
            >
              Close
            </button>
          </div>
          <div className="space-y-1.5 text-xs text-slate-700">
            <div className="flex items-center gap-2">
              <span className="h-3 w-4 rounded-sm border border-blue-900 bg-blue-600/85" />
              <span>Academic / Admin / Library (OSM)</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="h-3 w-4 rounded-sm border border-indigo-900 bg-indigo-400" />
              <span>Hostel Footprint (OSM)</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="h-3 w-4 rounded-sm border border-amber-600 bg-amber-200" />
              <span>Ambiguous / Review Needed</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="h-3 w-4 rounded-sm border border-slate-400 bg-slate-300" />
              <span>Unidentified Campus Structure</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="h-3 w-4 rounded-sm border border-orange-700 bg-orange-400" />
              <span>Selected Building</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="h-0.5 w-4 border-t-2 border-dashed border-teal-700" />
              <span>Campus Boundary / Footpaths</span>
            </div>
          </div>
        </div>
      )}

      <div className="pointer-events-auto flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white/95 shadow-md backdrop-blur-md">
        <button
          type="button"
          onClick={onFitCampus}
          title="Fit MANIT Campus"
          aria-label="Fit MANIT Campus"
          className="flex h-9 w-9 items-center justify-center border-b border-slate-200 text-slate-700 transition hover:bg-slate-100 hover:text-blue-700"
        >
          <Maximize2 className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onResetNorth}
          title="Reset north orientation"
          aria-label="Reset north orientation"
          className="flex h-9 w-9 items-center justify-center border-b border-slate-200 text-slate-700 transition hover:bg-slate-100"
        >
          <Compass
            className="h-4 w-4 transition-transform"
            style={{ transform: `rotate(${-bearing}deg)` }}
          />
        </button>
        <button
          type="button"
          onClick={onToggleOnlineTiles}
          title={
            onlineTilesEnabled
              ? "Disable online OSM street tiles"
              : "Overlay online OSM street tiles"
          }
          aria-label="Toggle online street tiles"
          className={`flex h-9 w-9 items-center justify-center border-b border-slate-200 transition ${
            onlineTilesEnabled
              ? "bg-blue-50 text-blue-700"
              : "text-slate-700 hover:bg-slate-100"
          }`}
        >
          <Layers className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => setShowLegend((v) => !v)}
          title="Toggle map legend"
          aria-label="Toggle map legend"
          className={`flex h-9 w-9 items-center justify-center transition ${
            showLegend ? "bg-slate-100 text-blue-700" : "text-slate-700 hover:bg-slate-100"
          }`}
        >
          <Info className="h-4 w-4" />
        </button>
      </div>

      <div className="pointer-events-auto flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white/95 shadow-md backdrop-blur-md">
        <button
          type="button"
          onClick={onZoomIn}
          title="Zoom in"
          aria-label="Zoom in"
          className="flex h-9 w-9 items-center justify-center border-b border-slate-200 text-slate-700 transition hover:bg-slate-100"
        >
          <Plus className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onZoomOut}
          title="Zoom out"
          aria-label="Zoom out"
          className="flex h-9 w-9 items-center justify-center text-slate-700 transition hover:bg-slate-100"
        >
          <Minus className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
