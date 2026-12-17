"use client";

import React from "react";
import {
  Circle,
  Clipboard,
  Copy,
  CopyPlus,
  Grid,
  Hexagon,
  Magnet,
  MapPin,
  Maximize2,
  MousePointer2,
  Pencil,
  Redo2,
  Route,
  Ruler,
  Scissors,
  Square,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import type { SnapConfig } from "@/lib/admin/gis/geometry-ops";
import type { EditorToolMode, EditorWorkflowMode } from "./types";
import { GisSnapGridPopover } from "./GisSnapGridPopover";

interface GisToolbarProps {
  toolMode: EditorToolMode;
  workflowMode: EditorWorkflowMode;
  canEditGeom: boolean;
  canSplitSelectedPolygon: boolean;
  hasActiveOrMultiSelection: boolean;
  canPaste: boolean;
  canDuplicate: boolean;
  canUndo: boolean;
  canRedo: boolean;
  sketchCount: number;
  selectedCount: number;
  snapConfig: SnapConfig;
  showGrid: boolean;
  snapPanelOpen: boolean;
  onSelectTool: (mode: EditorToolMode) => void;
  onToggleSplitMode: () => void;
  onToggleMeasureMode: (kind: "measure-distance" | "measure-area") => void;
  onUndo: () => void;
  onRedo: () => void;
  onCopy: () => void;
  onPaste: () => void;
  onDuplicate: () => void;
  onZoomToSelection: () => void;
  onToggleSnapEnabled: () => void;
  onToggleSnapPanel: () => void;
  onCloseSnapPanel: () => void;
  onUpdateSnapConfig: (next: SnapConfig) => void;
  onToggleGrid: () => void;
  onDeleteSelected: () => void;
  onClearAll: () => void;
}

export function GisToolbar({
  toolMode,
  workflowMode,
  canEditGeom,
  canSplitSelectedPolygon,
  hasActiveOrMultiSelection,
  canPaste,
  canDuplicate,
  canUndo,
  canRedo,
  sketchCount,
  selectedCount,
  snapConfig,
  showGrid,
  snapPanelOpen,
  onSelectTool,
  onToggleSplitMode,
  onToggleMeasureMode,
  onUndo,
  onRedo,
  onCopy,
  onPaste,
  onDuplicate,
  onZoomToSelection,
  onToggleSnapEnabled,
  onToggleSnapPanel,
  onCloseSnapPanel,
  onUpdateSnapConfig,
  onToggleGrid,
  onDeleteSelected,
  onClearAll,
}: GisToolbarProps) {
  const drawTools: Array<{
    id: EditorToolMode;
    label: string;
    shortcut?: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: "render", label: "Browse", icon: Pencil },
    { id: "select", label: "Select / Edit", icon: MousePointer2 },
    { id: "polygon", label: "Polygon", icon: Hexagon },
    { id: "rectangle", label: "Rectangle", icon: Square },
    { id: "circle", label: "Zone / Circle", icon: Circle },
    { id: "linestring", label: "Path / Line", icon: Route },
    { id: "point", label: "Point", icon: MapPin },
  ];

  const isDrawWorkflow = workflowMode === "draw";

  return (
    <div className="relative flex flex-wrap items-center gap-1 rounded-2xl border border-slate-200 bg-white/95 p-1.5 shadow-lg backdrop-blur-md">
      {/* Primary Navigation & Draw Tools */}
      {drawTools.map((tool) => {
        const Icon = tool.icon;
        const active = isDrawWorkflow && toolMode === tool.id;
        return (
          <button
            key={tool.id}
            type="button"
            title={tool.label}
            disabled={!canEditGeom && tool.id !== "render"}
            onClick={() => onSelectTool(tool.id)}
            className={`inline-flex items-center gap-1 rounded-xl px-2 py-1.5 text-xs font-semibold transition ${
              active
                ? "bg-blue-600 text-white shadow-xs"
                : "text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            }`}
          >
            <Icon className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden xl:inline">{tool.label}</span>
          </button>
        );
      })}

      <span className="mx-0.5 h-5 w-px bg-slate-200" />

      {/* Spatial Operations & Measurement */}
      <button
        type="button"
        title="Split selected Polygon using a cut line"
        disabled={!canEditGeom || (!canSplitSelectedPolygon && workflowMode !== "split")}
        onClick={onToggleSplitMode}
        className={`inline-flex items-center gap-1 rounded-xl px-2 py-1.5 text-xs font-semibold transition ${
          workflowMode === "split"
            ? "bg-amber-600 text-white shadow-xs"
            : "text-slate-700 hover:bg-slate-100 disabled:opacity-40"
        }`}
      >
        <Scissors className="h-3.5 w-3.5 shrink-0" />
        <span className="hidden lg:inline">Split</span>
      </button>

      <button
        type="button"
        title="Measure distance (ephemeral)"
        onClick={() => onToggleMeasureMode("measure-distance")}
        className={`inline-flex items-center gap-1 rounded-xl px-2 py-1.5 text-xs font-semibold transition ${
          workflowMode === "measure-distance"
            ? "bg-cyan-600 text-white shadow-xs"
            : "text-slate-700 hover:bg-slate-100"
        }`}
      >
        <Ruler className="h-3.5 w-3.5 shrink-0" />
        <span className="hidden xl:inline">Dist</span>
      </button>

      <button
        type="button"
        title="Measure polygon area (ephemeral)"
        onClick={() => onToggleMeasureMode("measure-area")}
        className={`inline-flex items-center gap-1 rounded-xl px-2 py-1.5 text-xs font-semibold transition ${
          workflowMode === "measure-area"
            ? "bg-cyan-600 text-white shadow-xs"
            : "text-slate-700 hover:bg-slate-100"
        }`}
      >
        <Hexagon className="h-3.5 w-3.5 shrink-0" />
        <span className="hidden xl:inline">Area</span>
      </button>

      <span className="mx-0.5 h-5 w-px bg-slate-200" />

      {/* Undo / Redo / Clipboard / Zoom */}
      <button
        type="button"
        title="Undo (Ctrl+Z)"
        disabled={!canUndo}
        onClick={onUndo}
        className="rounded-xl p-1.5 text-slate-700 transition hover:bg-slate-100 disabled:opacity-35"
      >
        <Undo2 className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        title="Redo (Ctrl+Y)"
        disabled={!canRedo}
        onClick={onRedo}
        className="rounded-xl p-1.5 text-slate-700 transition hover:bg-slate-100 disabled:opacity-35"
      >
        <Redo2 className="h-3.5 w-3.5" />
      </button>

      <button
        type="button"
        title="Copy Selected (Ctrl+C)"
        disabled={!hasActiveOrMultiSelection}
        onClick={onCopy}
        className="rounded-xl p-1.5 text-slate-700 transition hover:bg-slate-100 disabled:opacity-35"
      >
        <Copy className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        title="Paste (Ctrl+V)"
        disabled={!canPaste || !canEditGeom}
        onClick={onPaste}
        className="rounded-xl p-1.5 text-slate-700 transition hover:bg-slate-100 disabled:opacity-35"
      >
        <Clipboard className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        title="Duplicate Selected (+8m)"
        disabled={!canDuplicate || !canEditGeom}
        onClick={onDuplicate}
        className="rounded-xl p-1.5 text-slate-700 transition hover:bg-slate-100 disabled:opacity-35"
      >
        <CopyPlus className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        title="Zoom to Selection"
        disabled={!hasActiveOrMultiSelection}
        onClick={onZoomToSelection}
        className="rounded-xl p-1.5 text-slate-700 transition hover:bg-slate-100 disabled:opacity-35"
      >
        <Maximize2 className="h-3.5 w-3.5" />
      </button>

      <span className="mx-0.5 h-5 w-px bg-slate-200" />

      {/* Snapping & Grid */}
      <div className="relative flex items-center">
        <button
          type="button"
          title={snapConfig.enabled ? "Snapping ON (click to toggle)" : "Snapping OFF (click to toggle)"}
          onClick={onToggleSnapEnabled}
          className={`inline-flex items-center gap-1 rounded-l-xl px-2 py-1.5 text-xs font-semibold transition ${
            snapConfig.enabled
              ? "bg-emerald-600 text-white"
              : "bg-slate-100 text-slate-600 hover:bg-slate-200"
          }`}
        >
          <Magnet className="h-3.5 w-3.5" />
          <span className="hidden lg:inline">Snap</span>
        </button>
        <button
          type="button"
          title="Configure snap tolerance & targets"
          onClick={onToggleSnapPanel}
          className={`rounded-r-xl border-l px-1.5 py-1.5 text-[10px] font-bold transition ${
            snapConfig.enabled
              ? "border-emerald-500 bg-emerald-700 text-white hover:bg-emerald-800"
              : "border-slate-200 bg-slate-100 text-slate-600 hover:bg-slate-200"
          }`}
        >
          {snapConfig.tolerancePx}px
        </button>
        {snapPanelOpen && (
          <GisSnapGridPopover
            config={snapConfig}
            showGrid={showGrid}
            onChangeConfig={onUpdateSnapConfig}
            onToggleGrid={onToggleGrid}
            onClose={onCloseSnapPanel}
          />
        )}
      </div>

      <button
        type="button"
        title="Toggle local metric grid overlay"
        onClick={onToggleGrid}
        className={`inline-flex items-center gap-1 rounded-xl px-2 py-1.5 text-xs font-semibold transition ${
          showGrid
            ? "bg-sky-600 text-white shadow-xs"
            : "text-slate-700 hover:bg-slate-100"
        }`}
      >
        <Grid className="h-3.5 w-3.5" />
        <span className="hidden xl:inline">{snapConfig.gridSpacingMeters}m</span>
      </button>

      {/* Delete & Clear */}
      {hasActiveOrMultiSelection && (
        <button
          type="button"
          title="Delete selected sketch(es) from canvas"
          onClick={onDeleteSelected}
          className="inline-flex items-center gap-1 rounded-xl border border-rose-300 bg-rose-50 px-2 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100"
        >
          <Trash2 className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">
            Delete{selectedCount > 1 ? ` (${selectedCount})` : ""}
          </span>
        </button>
      )}
      {sketchCount > 0 && (
        <button
          type="button"
          title="Clear all unsaved sketches from canvas"
          onClick={onClearAll}
          className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
        >
          <X className="h-3.5 w-3.5" />
          <span className="hidden md:inline">Clear ({sketchCount})</span>
        </button>
      )}
    </div>
  );
}
