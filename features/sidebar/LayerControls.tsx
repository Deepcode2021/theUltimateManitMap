"use client";

import React from "react";
import type { LayerVisibility, OsmSummary } from "@/lib/types";
import type { BasemapMode } from "@/lib/maps/basemap-config";

interface LayerControlsProps {
  visibility: LayerVisibility;
  onChange: (key: keyof LayerVisibility) => void;
  osmSummary: OsmSummary;
  basemapMode?: BasemapMode;
  onChangeBasemapMode?: (mode: BasemapMode) => void;
  satelliteConfigured?: boolean;
}

interface LayerOption {
  key: keyof LayerVisibility;
  label: string;
  description: string;
  swatchClass: string;
  countLabel?: string;
}

export function LayerControls({
  visibility,
  onChange,
  osmSummary,
  basemapMode = "standard",
  onChangeBasemapMode,
  satelliteConfigured = true,
}: LayerControlsProps) {
  const options: LayerOption[] = [
    {
      key: "matchedBuildings",
      label: "MANIT Matched Buildings",
      description: "1-to-1 OSM name-matched campus buildings",
      swatchClass: "bg-blue-600 border-blue-900",
    },
    {
      key: "reviewBuildings",
      label: "Review-Needed Candidates",
      description: "Multi-polygon or ambiguous OSM building links",
      swatchClass: "bg-amber-200 border-amber-600",
    },
    {
      key: "unidentifiedCampusBuildings",
      label: "Unidentified Campus Structures",
      description: "OSM buildings inside boundary awaiting identification",
      swatchClass: "bg-slate-300 border-slate-500",
      countLabel: `${osmSummary.counts.buildings_inside_campus} inside`,
    },
    {
      key: "outsideContextBuildings",
      label: "Surrounding Context Buildings",
      description: "Off-campus Bhopal urban structures",
      swatchClass: "bg-stone-200 border-stone-400",
      countLabel: `${osmSummary.counts.buildings_outside_campus}`,
    },
    {
      key: "roads",
      label: "Campus & City Roads",
      description: "Arterial, collector, local, and campus service roads",
      swatchClass: "bg-white border-amber-500",
      countLabel: `${osmSummary.counts.roads_total}`,
    },
    {
      key: "walkingPaths",
      label: "Walking Paths",
      description: "Footways and pedestrian campus paths",
      swatchClass: "bg-teal-600 border-teal-800",
      countLabel: `${osmSummary.counts.walking_paths_total}`,
    },
    {
      key: "entrances",
      label: "Campus Entrances",
      description: "Published building entrances and campus gates",
      swatchClass: "bg-purple-600 border-white",
    },
    {
      key: "labels",
      label: "Building & Landmark Labels",
      description: "Campus name overlays aligned to verified records",
      swatchClass: "bg-white border-slate-400",
    },
    {
      key: "pois",
      label: "Points of Interest (OSM)",
      description: "Gates, banks/ATMs, canteens, cafes, sports courts",
      swatchClass: "bg-orange-500 border-white",
      countLabel: `${osmSummary.counts.pois_inside_campus} campus`,
    },
    {
      key: "greenspaceAndWater",
      label: "Parks, Sports & Water",
      description: "Campus greenspace, sports grounds, pond & lakes",
      swatchClass: "bg-emerald-200 border-emerald-600",
    },
    {
      key: "campusBoundary",
      label: "MANIT OSM Perimeter",
      description: "OSM community-mapped university wall (way/360267597)",
      swatchClass: "bg-emerald-50 border-teal-700",
    },
    {
      key: "onlineOsmTiles",
      label: "Online OSM Street Tiles",
      description: "Optional live OpenStreetMap raster tiles (Standard view)",
      swatchClass: "bg-sky-100 border-sky-500",
    },
  ];

  return (
    <div className="space-y-2.5">
      {onChangeBasemapMode && (
        <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-2.5">
          <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Basemap View Mode
          </div>
          <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-200/70 p-1 text-xs font-semibold">
            {(["standard", "satellite", "hybrid"] as const).map((m) => {
              const disabled = m !== "standard" && !satelliteConfigured;
              return (
                <button
                  key={m}
                  type="button"
                  disabled={disabled}
                  onClick={() => onChangeBasemapMode(m)}
                  className={`rounded-md py-1 capitalize transition ${
                    basemapMode === m
                      ? "bg-slate-900 text-white shadow-xs"
                      : "text-slate-700 hover:bg-white/70 disabled:opacity-40"
                  }`}
                >
                  {m}
                </button>
              );
            })}
          </div>
        </div>
      )}
      {options.map((opt) => {
        const checked = visibility[opt.key];
        return (
          <label
            key={opt.key}
            className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-white p-2.5 transition hover:border-slate-300 hover:bg-slate-50/60"
          >
            <input
              type="checkbox"
              checked={checked}
              onChange={() => onChange(opt.key)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-block h-3 w-3 shrink-0 rounded-xs border ${opt.swatchClass}`}
                  />
                  <span className="text-xs font-semibold text-slate-800">{opt.label}</span>
                </div>
                {opt.countLabel && (
                  <span className="text-[10px] font-medium text-slate-400">
                    {opt.countLabel}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
                {opt.description}
              </p>
            </div>
          </label>
        );
      })}
    </div>
  );
}
