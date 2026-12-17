"use client";

import React, { useState } from "react";
import { AlertTriangle, Globe, Layers, Map as MapIcon, Satellite, SlidersHorizontal, X } from "lucide-react";
import type {
  BasemapMode,
  BasemapOverlayState,
  SatelliteProviderConfig,
} from "@/lib/maps/basemap-config";

interface BasemapControlCardProps {
  mode: BasemapMode;
  provider: SatelliteProviderConfig;
  overlays: BasemapOverlayState;
  satelliteOpacity: number;
  imageryError: string | null;
  onChangeMode: (mode: BasemapMode) => void;
  onToggleOverlay: (key: keyof BasemapOverlayState) => void;
  onChangeOpacity: (opacity: number) => void;
  onDismissError?: () => void;
  compact?: boolean;
}

export function BasemapControlCard({
  mode,
  provider,
  overlays,
  satelliteOpacity,
  imageryError,
  onChangeMode,
  onToggleOverlay,
  onChangeOpacity,
  onDismissError,
  compact = false,
}: BasemapControlCardProps) {
  const [panelOpen, setPanelOpen] = useState(false);

  const modes: Array<{
    id: BasemapMode;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: "standard", label: "Standard", icon: MapIcon },
    { id: "satellite", label: "Satellite", icon: Satellite },
    { id: "hybrid", label: "Hybrid", icon: Layers },
  ];

  const isSatelliteDisabled = !provider.configured;

  return (
    <div className="relative flex flex-col items-start gap-1.5">
      <div className="flex items-center gap-1 rounded-2xl border border-slate-200 bg-white/95 p-1 shadow-lg backdrop-blur-md">
        {modes.map((m) => {
          const Icon = m.icon;
          const active = mode === m.id;
          const disabled = m.id !== "standard" && isSatelliteDisabled;
          return (
            <button
              key={m.id}
              type="button"
              disabled={disabled}
              title={
                disabled
                  ? provider.unavailableReason ?? "Satellite imagery unavailable"
                  : `${m.label} basemap`
              }
              aria-pressed={active}
              onClick={() => onChangeMode(m.id)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold transition ${
                active
                  ? "bg-slate-900 text-white shadow-xs"
                  : "text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span className={compact ? "hidden sm:inline" : ""}>{m.label}</span>
            </button>
          );
        })}

        <button
          type="button"
          title="Basemap layers & imagery opacity"
          aria-expanded={panelOpen}
          onClick={() => setPanelOpen((v) => !v)}
          className={`inline-flex items-center gap-1 rounded-xl px-2 py-1.5 text-xs font-semibold transition ${
            panelOpen
              ? "bg-blue-600 text-white"
              : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
          }`}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Expandable Overlay & Opacity Controls */}
      {panelOpen && (
        <div className="w-72 rounded-2xl border border-slate-200 bg-white/98 p-3 text-xs text-slate-700 shadow-xl backdrop-blur-md">
          <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-1.5">
            <div className="flex items-center gap-1.5 font-bold text-slate-900">
              <Globe className="h-3.5 w-3.5 text-blue-600" />
              Basemap &amp; Overlay Controls
            </div>
            <button
              type="button"
              onClick={() => setPanelOpen(false)}
              className="rounded-md p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="space-y-2.5">
            {/* Imagery Opacity */}
            <div>
              <div className="mb-1 flex items-center justify-between text-[11px] text-slate-600">
                <span className="font-semibold">Satellite Opacity</span>
                <span className="font-mono font-bold text-slate-900">
                  {Math.round(satelliteOpacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={25}
                max={100}
                step={5}
                disabled={mode === "standard" || isSatelliteDisabled}
                value={Math.round(satelliteOpacity * 100)}
                onChange={(e) => onChangeOpacity(Number(e.target.value) / 100)}
                className="w-full accent-slate-900 disabled:opacity-40"
              />
            </div>

            {/* Overlay Toggles */}
            <div className="border-t border-slate-100 pt-2">
              <div className="mb-1.5 text-[10px] font-bold tracking-wide text-slate-500 uppercase">
                Campus Overlay Layers
              </div>
              <div className="space-y-1.5 text-[11px]">
                {(
                  [
                    ["buildings", "Building Outlines & Polygons"],
                    ["roadsAndPaths", "Roads & Walking Paths"],
                    ["entrances", "Campus Entrances & Gates"],
                    ["labels", "Campus Landmark Labels"],
                    ["campusBoundary", "MANIT Perimeter Boundary"],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="flex cursor-pointer items-center justify-between">
                    <span>{label}</span>
                    <input
                      type="checkbox"
                      checked={overlays[key]}
                      onChange={() => onToggleOverlay(key)}
                      className="h-3.5 w-3.5 accent-blue-600"
                    />
                  </label>
                ))}
              </div>
            </div>

            {/* Provider & Reference Notice */}
            <div className="border-t border-slate-100 pt-2 text-[10px] text-slate-500">
              <div className="font-semibold text-slate-700">
                Imagery Provider: {provider.displayName}
              </div>
              <p className="mt-0.5 leading-snug">
                Satellite imagery is a visual reference only — original OSM &amp; verified campus
                records are never auto-shifted or overwritten.
              </p>
              {provider.attribution && (
                <p className="mt-1 font-medium text-slate-600">{provider.attribution}</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Provider Missing Key or Tile Failure Notice */}
      {(imageryError || (mode !== "standard" && isSatelliteDisabled)) && (
        <div className="flex max-w-xs items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/95 px-2.5 py-1.5 text-[11px] font-medium text-amber-900 shadow-md">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
          <span className="flex-1 leading-snug">
            {imageryError ?? provider.unavailableReason}
          </span>
          {onDismissError && imageryError && (
            <button
              type="button"
              onClick={onDismissError}
              className="rounded p-0.5 text-amber-700 hover:bg-amber-100"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
