"use client";

import React from "react";
import { X } from "lucide-react";
import type { SnapConfig } from "@/lib/admin/gis/geometry-ops";

interface GisSnapGridPopoverProps {
  config: SnapConfig;
  showGrid: boolean;
  onChangeConfig: (next: SnapConfig) => void;
  onToggleGrid: () => void;
  onClose: () => void;
}

export function GisSnapGridPopover({
  config,
  showGrid,
  onChangeConfig,
  onToggleGrid,
  onClose,
}: GisSnapGridPopoverProps) {
  const toggleField = (
    key:
      | "snapToVertices"
      | "snapToEdges"
      | "snapToBuildings"
      | "snapToRoads"
      | "snapToCanvas"
      | "snapToGrid"
  ) => {
    onChangeConfig({ ...config, [key]: !config[key] });
  };

  return (
    <div className="absolute top-11 left-0 z-30 w-64 rounded-2xl border border-slate-200 bg-white p-3 text-xs text-slate-700 shadow-xl">
      <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-1.5">
        <span className="font-bold text-slate-900">Snapping &amp; Grid Precision</span>
        <button
          type="button"
          onClick={onClose}
          className="rounded-md p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="space-y-2.5">
        <label className="flex cursor-pointer items-center justify-between font-semibold">
          <span>Enable Snapping</span>
          <input
            type="checkbox"
            checked={config.enabled}
            onChange={() => onChangeConfig({ ...config, enabled: !config.enabled })}
            className="h-3.5 w-3.5 accent-emerald-600"
          />
        </label>

        <div>
          <div className="mb-1 flex items-center justify-between text-[11px] text-slate-600">
            <span>Tolerance</span>
            <span className="font-mono font-semibold text-slate-900">
              {config.tolerancePx}px (~{config.toleranceMeters}m)
            </span>
          </div>
          <input
            type="range"
            min={4}
            max={32}
            step={2}
            value={config.tolerancePx}
            onChange={(e) => {
              const px = Number(e.target.value);
              onChangeConfig({
                ...config,
                tolerancePx: px,
                toleranceMeters: Math.max(3, Math.round(px * 0.85)),
              });
            }}
            className="w-full accent-emerald-600"
          />
        </div>

        <div className="border-t border-slate-100 pt-2">
          <div className="mb-1 text-[11px] font-bold tracking-wide text-slate-500 uppercase">
            Snap Geometry &amp; Layers
          </div>
          <div className="grid grid-cols-2 gap-1.5 text-[11px]">
            {(
              [
                ["snapToVertices", "Vertices"],
                ["snapToEdges", "Edges"],
                ["snapToBuildings", "Buildings"],
                ["snapToRoads", "Roads & Paths"],
                ["snapToCanvas", "Canvas Sketches"],
                ["snapToGrid", "Grid Intersections"],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={config[key]}
                  onChange={() => toggleField(key)}
                  className="accent-emerald-600"
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="border-t border-slate-100 pt-2">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[11px] font-bold tracking-wide text-slate-500 uppercase">
              Grid Overlay
            </span>
            <button
              type="button"
              onClick={onToggleGrid}
              className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                showGrid
                  ? "bg-sky-600 text-white"
                  : "border border-slate-200 bg-slate-50 text-slate-600"
              }`}
            >
              {showGrid ? "Visible" : "Hidden"}
            </button>
          </div>
          <div className="grid grid-cols-4 gap-1">
            {[5, 10, 20, 50].map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() => onChangeConfig({ ...config, gridSpacingMeters: sp })}
                className={`rounded-lg py-1 text-[11px] font-semibold ${
                  config.gridSpacingMeters === sp
                    ? "bg-sky-600 text-white"
                    : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                }`}
              >
                {sp}m
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
