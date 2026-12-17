"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import maplibregl from "maplibre-gl";
import {
  AlertTriangle,
  Crosshair,
  Eye,
  EyeOff,
  Plus,
  RotateCcw,
  Save,
  Search,
  Send,
  Tag,
  Trash2,
  UploadCloud,
} from "lucide-react";
import type {
  AdminProfile,
  AdminVerificationStatus,
  ManagedBuilding,
  ManagedDepartment,
  ManagedEntrance,
  ManagedFacility,
  ManagedFloor,
  ManagedHostel,
  ManagedMapLabel,
  ManagedRoom,
  MapLabelCoordinateSpace,
  MapLabelEntityType,
  SystemSettingsState,
} from "@/lib/admin/types";
import { hasAdminPermission } from "@/lib/admin/permissions";
import {
  formatMapLabelDisplayText,
  resolveVisibleLabelsForViewport,
} from "@/lib/maps/label-layout";
import {
  DEFAULT_BASEMAP_OVERLAYS,
  resolveSatelliteProviderConfig,
  type BasemapMode,
} from "@/lib/maps/basemap-config";
import { applyBasemapToMap } from "@/lib/maps/basemap-controller";
import { buildCampusMapStyle } from "@/features/map/mapStyle";
import { BasemapControlCard } from "@/components/map/BasemapControlCard";
import { Badge } from "@/components/ui/Badge";

interface LabelEditorClientProps {
  profile: AdminProfile;
  settings: SystemSettingsState;
  labels: ManagedMapLabel[];
  tableReady: boolean;
  buildings: ManagedBuilding[];
  departments: ManagedDepartment[];
  hostels: ManagedHostel[];
  facilities: ManagedFacility[];
  floors: ManagedFloor[];
  rooms: ManagedRoom[];
  entrances: ManagedEntrance[];
  initialBuildingId?: string;
}

const ENTITY_TYPES: Array<{ id: MapLabelEntityType; label: string }> = [
  { id: "building", label: "Building" },
  { id: "department", label: "Department" },
  { id: "hostel", label: "Hostel" },
  { id: "facility", label: "Facility" },
  { id: "room", label: "Room (Indoor)" },
  { id: "corridor", label: "Corridor (Indoor)" },
  { id: "entrance", label: "Entrance" },
  { id: "custom", label: "Custom Annotation" },
];

export function LabelEditorClient({
  profile,
  settings,
  labels,
  tableReady,
  buildings,
  departments,
  hostels,
  facilities,
  floors,
  rooms,
  entrances,
  initialBuildingId,
}: LabelEditorClientProps) {
  const router = useRouter();
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);

  const [mapReady, setMapReady] = useState(false);
  const [zoom, setZoom] = useState(settings.campus_default_view.zoom);
  const [preventOverlap, setPreventOverlap] = useState(true);
  const [filterType, setFilterType] = useState<string>("ALL");
  const [filterBuildingId, setFilterBuildingId] = useState<string>(initialBuildingId ?? "");
  const [query, setQuery] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [isPickingPosition, setIsPickingPosition] = useState(false);
  const isPickingRef = useRef(false);

  const satelliteProvider = useMemo(() => resolveSatelliteProviderConfig(), []);
  const [basemapMode, setBasemapMode] = useState<BasemapMode>("standard");
  const [basemapOverlays, setBasemapOverlays] = useState(DEFAULT_BASEMAP_OVERLAYS);
  const [satelliteOpacity, setSatelliteOpacity] = useState(0.92);
  const [imageryError, setImageryError] = useState<string | null>(null);

  // Label Form State
  const [editingLabelId, setEditingLabelId] = useState<string | null>(null);
  const [entityType, setEntityType] = useState<MapLabelEntityType>("building");
  const [entityId, setEntityId] = useState("");
  const [buildingId, setBuildingId] = useState(initialBuildingId ?? "");
  const [floorId, setFloorId] = useState("");
  const [coordinateSpace, setCoordinateSpace] = useState<MapLabelCoordinateSpace>("geographic");
  const [lngStr, setLngStr] = useState(String(settings.campus_default_view.center[0]));
  const [latStr, setLatStr] = useState(String(settings.campus_default_view.center[1]));
  const [localXStr, setLocalXStr] = useState("250");
  const [localYStr, setLocalYStr] = useState("200");
  const [labelText, setLabelText] = useState("");
  const [labelCode, setLabelCode] = useState("");
  const [showName, setShowName] = useState(true);
  const [showCode, setShowCode] = useState(false);
  const [fontSize, setFontSize] = useState(12);
  const [textColor, setTextColor] = useState("#0f172a");
  const [bgColor, setBgColor] = useState("#ffffff");
  const [outlineColor, setOutlineColor] = useState("#cbd5e1");
  const [priority, setPriority] = useState(60);
  const [minZoom, setMinZoom] = useState(14.5);
  const [maxZoom, setMaxZoom] = useState(22);
  const [isVisible, setIsVisible] = useState(true);
  const [verificationStatus, setVerificationStatus] =
    useState<AdminVerificationStatus>("UNVERIFIED");

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const canEdit = hasAdminPermission(profile, "edit_draft", settings);
  const canPublish = hasAdminPermission(profile, "publish_direct", settings);
  const canArchive = hasAdminPermission(profile, "archive_restore", settings);

  useEffect(() => {
    isPickingRef.current = isPickingPosition;
  }, [isPickingPosition]);

  const filteredLabels = useMemo(() => {
    const q = query.trim().toLowerCase();
    return labels.filter((l) => {
      if (!showArchived && l.archived_at) return false;
      if (filterType !== "ALL" && l.entity_type !== filterType) return false;
      if (filterBuildingId && l.building_id !== filterBuildingId) return false;
      if (!q) return true;
      return `${l.label_text} ${l.label_code ?? ""} ${l.entity_type} ${l.entity_id ?? ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [labels, showArchived, filterType, filterBuildingId, query]);

  const availableEntities = useMemo(() => {
    if (entityType === "building") {
      return buildings
        .filter((b) => !b.archived_at)
        .map((b) => ({ id: b.building_id, name: b.name, bldId: b.building_id, code: b.building_id }));
    }
    if (entityType === "department") {
      return departments
        .filter((d) => !d.archived_at)
        .map((d) => ({
          id: d.department_id,
          name: d.name,
          bldId: d.building_id ?? "",
          code: d.department_id,
        }));
    }
    if (entityType === "hostel") {
      return hostels
        .filter((h) => !h.archived_at)
        .map((h) => ({
          id: h.hostel_id,
          name: h.official_name ?? `Hostel ${h.hostel_number}`,
          bldId: h.building_id ?? "",
          code: h.hostel_id,
        }));
    }
    if (entityType === "facility") {
      return facilities
        .filter((f) => !f.archived_at)
        .map((f) => ({ id: f.poi_id, name: f.name, bldId: f.building_id ?? "", code: f.poi_id }));
    }
    if (entityType === "room") {
      return rooms
        .filter((r) => !r.archived_at && (!buildingId || r.building_id === buildingId))
        .map((r) => ({
          id: r.room_id,
          name: r.room_name ? `${r.room_number} · ${r.room_name}` : r.room_number,
          bldId: r.building_id,
          code: r.room_number,
        }));
    }
    if (entityType === "entrance") {
      return entrances
        .filter((e) => !e.archived_at && (!buildingId || e.building_id === buildingId))
        .map((e) => ({
          id: e.entrance_id,
          name: e.name,
          bldId: e.building_id ?? "",
          code: e.entrance_type.toUpperCase(),
        }));
    }
    return [];
  }, [entityType, buildings, departments, hostels, facilities, rooms, entrances, buildingId]);

  const loadLabel = (l: ManagedMapLabel) => {
    setEditingLabelId(l.label_id);
    setEntityType(l.entity_type);
    setEntityId(l.entity_id ?? "");
    setBuildingId(l.building_id ?? "");
    setFloorId(l.floor_id ?? "");
    setCoordinateSpace(l.coordinate_space);
    if (typeof l.lng === "number") setLngStr(l.lng.toFixed(7));
    if (typeof l.lat === "number") setLatStr(l.lat.toFixed(7));
    if (typeof l.local_x === "number") setLocalXStr(String(l.local_x));
    if (typeof l.local_y === "number") setLocalYStr(String(l.local_y));
    setLabelText(l.label_text);
    setLabelCode(l.label_code ?? "");
    setShowName(l.show_name);
    setShowCode(l.show_code);
    setFontSize(l.font_size);
    setTextColor(l.text_color);
    setBgColor(l.bg_color);
    setOutlineColor(l.outline_color);
    setPriority(l.priority);
    setMinZoom(l.min_zoom);
    setMaxZoom(l.max_zoom);
    setIsVisible(l.is_visible);
    setVerificationStatus(l.verification_status);
    setFeedback(null);

    if (
      l.coordinate_space === "geographic" &&
      typeof l.lng === "number" &&
      typeof l.lat === "number" &&
      mapRef.current
    ) {
      mapRef.current.flyTo({
        center: [l.lng, l.lat],
        zoom: Math.max(mapRef.current.getZoom(), l.min_zoom + 0.5, 17),
        duration: 450,
      });
    }
  };

  const resetForNew = () => {
    setEditingLabelId(null);
    setEntityId("");
    setFloorId("");
    setLabelText("");
    setLabelCode("");
    setShowName(true);
    setShowCode(false);
    setFontSize(12);
    setTextColor("#0f172a");
    setBgColor("#ffffff");
    setOutlineColor("#cbd5e1");
    setPriority(60);
    setMinZoom(14.5);
    setMaxZoom(22);
    setIsVisible(true);
    setVerificationStatus("UNVERIFIED");
    setFeedback(null);
  };

  // Initialize MapLibre preview & label placement map
  const initialCenterRef = useRef(settings.campus_default_view.center);
  const initialZoomRef = useRef(settings.campus_default_view.zoom);

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;
    let disposed = false;

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: buildCampusMapStyle(false),
      center: initialCenterRef.current,
      zoom: initialZoomRef.current,
      minZoom: 13.5,
      maxZoom: 20,
    });
    map.addControl(new maplibregl.NavigationControl(), "bottom-right");

    map.on("load", () => {
      if (disposed) return;
      setMapReady(true);
      setZoom(map.getZoom());
    });
    map.on("zoom", () => setZoom(map.getZoom()));
    map.on("error", (ev) => {
      const errEv = ev as { sourceId?: string; error?: Error };
      if (errEv.sourceId === "campus-satellite-tiles") {
        setImageryError(errEv.error?.message ?? "Imagery unavailable.");
      }
    });

    map.on("click", (e) => {
      if (!isPickingRef.current) return;
      setCoordinateSpace("geographic");
      setLngStr(e.lngLat.lng.toFixed(7));
      setLatStr(e.lngLat.lat.toFixed(7));
      setIsPickingPosition(false);
      setFeedback({
        kind: "ok",
        text: `Label moved cleanly to [${e.lngLat.lng.toFixed(6)}, ${e.lngLat.lat.toFixed(6)}]. Click Save Draft or Publish to persist.`,
      });
    });

    mapRef.current = map;
    return () => {
      disposed = true;
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      try {
        map.remove();
      } catch {
        // Ignore teardown
      }
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    setImageryError(null);
    applyBasemapToMap(map, {
      mode: basemapMode,
      provider: satelliteProvider,
      satelliteOpacity,
      overlays: basemapOverlays,
    });
  }, [basemapMode, satelliteOpacity, basemapOverlays, satelliteProvider, mapReady]);

  // Collision-resolved geographic labels rendered with independent dragging
  const placement = useMemo(() => {
    const map = mapRef.current;
    return resolveVisibleLabelsForViewport({
      labels: filteredLabels,
      zoom,
      preventOverlap,
      projectLngLat: (lng, lat) => {
        if (!map) return { x: lng * 10000, y: -lat * 10000 };
        const p = map.project([lng, lat]);
        return { x: p.x, y: p.y };
      },
    });
  }, [filteredLabels, zoom, preventOverlap, mapReady]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadLabelRef = useRef(loadLabel);
  loadLabelRef.current = loadLabel;

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    for (const lbl of placement.placed) {
      if (typeof lbl.lng !== "number" || typeof lbl.lat !== "number") continue;
      const el = document.createElement("div");
      el.className = `cursor-grab active:cursor-grabbing select-none rounded-md px-2 py-0.5 font-semibold shadow-sm ${
        editingLabelId === lbl.label_id ? "ring-2 ring-blue-600" : ""
      }`;
      el.style.fontSize = `${lbl.font_size}px`;
      el.style.color = lbl.text_color;
      el.style.backgroundColor = lbl.bg_color;
      el.style.border = `1px solid ${lbl.outline_color}`;
      el.textContent = formatMapLabelDisplayText(lbl);
      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        loadLabelRef.current(lbl);
      });

      const marker = new maplibregl.Marker({
        element: el,
        anchor: "center",
        draggable: canEdit,
      })
        .setLngLat([lbl.lng, lbl.lat])
        .addTo(map);

      marker.on("dragend", () => {
        const pos = marker.getLngLat();
        loadLabelRef.current(lbl);
        setLngStr(pos.lng.toFixed(7));
        setLatStr(pos.lat.toFixed(7));
        setFeedback({
          kind: "ok",
          text: `Moved "${lbl.label_text}" to [${pos.lng.toFixed(6)}, ${pos.lat.toFixed(6)}]. Save Draft or Publish to persist.`,
        });
      });

      markersRef.current.push(marker);
    }

    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
    };
  }, [placement.placed, mapReady, editingLabelId, canEdit]);

  const handleSave = async (mode: "DRAFT" | "SUBMIT_REVIEW" | "PUBLISH") => {
    setBusy(true);
    setFeedback(null);
    try {
      const lng = coordinateSpace === "geographic" ? Number(lngStr) : null;
      const lat = coordinateSpace === "geographic" ? Number(latStr) : null;
      const local_x = coordinateSpace === "floor_local" ? Number(localXStr) : null;
      const local_y = coordinateSpace === "floor_local" ? Number(localYStr) : null;

      const res = await fetch("/api/admin/labels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          data: {
            ...(editingLabelId ? { label_id: editingLabelId } : {}),
            entity_type: entityType,
            entity_id: entityId || null,
            building_id: buildingId || null,
            floor_id: floorId || null,
            coordinate_space: coordinateSpace,
            lng,
            lat,
            local_x,
            local_y,
            label_text: labelText.trim(),
            label_code: labelCode.trim() || null,
            show_name: showName,
            show_code: showCode,
            font_size: fontSize,
            text_color: textColor,
            bg_color: bgColor,
            outline_color: outlineColor,
            priority,
            min_zoom: minZoom,
            max_zoom: maxZoom,
            is_visible: isVisible,
            verification_status: verificationStatus,
          },
        }),
      });
      const json = (await res.json()) as { label?: ManagedMapLabel; error?: string };
      if (!res.ok) throw new Error(json.error ?? "Failed to save label.");

      if (json.label) setEditingLabelId(json.label.label_id);
      setFeedback({
        kind: "ok",
        text: `Saved label "${labelText.trim()}" (${mode}).`,
      });
      router.refresh();
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to save label.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleArchiveAction = async (labelId: string, operation: "ARCHIVE" | "RESTORE") => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/labels", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label_id: labelId, operation }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Archive operation failed.");
      setFeedback({
        kind: "ok",
        text: `Label ${operation === "ARCHIVE" ? "archived" : "restored to draft"}.`,
      });
      router.refresh();
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Archive operation failed.",
      });
    } finally {
      setBusy(false);
    }
  };

  const previewText = formatMapLabelDisplayText({
    label_text: labelText || "Sample Building Label",
    label_code: labelCode || "MANIT-B01",
    show_name: showName,
    show_code: showCode,
  });

  return (
    <div className="flex h-[calc(100dvh-0px)] flex-col overflow-hidden md:flex-row">
      {/* Interactive Label Placement & Collision Map */}
      <div className="relative min-h-[380px] flex-1 bg-slate-100">
        <div ref={mapContainerRef} className="h-full w-full" />

        <div className="pointer-events-none absolute top-3 right-3 left-3 z-20 flex flex-wrap items-start justify-between gap-2">
          <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white/95 px-3 py-1.5 text-xs shadow-lg">
            <span className="font-mono font-bold text-slate-900">Z{zoom.toFixed(1)}</span>
            <span className="h-4 w-px bg-slate-200" />
            <label className="flex cursor-pointer items-center gap-1.5 font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={preventOverlap}
                onChange={(e) => setPreventOverlap(e.target.checked)}
                className="accent-blue-600"
              />
              Prevent Overlap
            </label>
            <span className="text-[11px] text-slate-500">
              Placed: <strong>{placement.placed.length}</strong> · Collided:{" "}
              <strong>{placement.hiddenByCollision.length}</strong>
            </span>
          </div>

          <div className="pointer-events-auto">
            <BasemapControlCard
              compact
              mode={basemapMode}
              provider={satelliteProvider}
              overlays={basemapOverlays}
              satelliteOpacity={satelliteOpacity}
              imageryError={imageryError}
              onChangeMode={setBasemapMode}
              onToggleOverlay={(k) =>
                setBasemapOverlays((prev) => ({ ...prev, [k]: !prev[k] }))
              }
              onChangeOpacity={setSatelliteOpacity}
              onDismissError={() => setImageryError(null)}
            />
          </div>
        </div>
      </div>

      {/* Right Label Style, Coordinate & Directory Inspector */}
      <aside className="flex w-full shrink-0 flex-col border-l border-slate-200 bg-white md:w-[420px]">
        <div className="border-b border-slate-200 px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Tag className="h-5 w-5 text-amber-600" />
              <div>
                <h1 className="text-sm font-bold text-slate-900">
                  Label &amp; Annotation Editor
                </h1>
                <p className="text-[11px] text-slate-500">
                  Drag markers independently, configure font/colors, zoom &amp; priorities.
                </p>
              </div>
            </div>
            {canEdit && (
              <button
                type="button"
                onClick={resetForNew}
                className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-700"
              >
                <Plus className="h-3.5 w-3.5" /> New
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 space-y-3.5 overflow-y-auto p-4 text-xs custom-scrollbar">
          {!tableReady && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-[11px] text-amber-950">
              <div className="flex items-center gap-1.5 font-bold">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                Database Migration Required
              </div>
              <p className="mt-1 leading-snug">
                <code className="font-mono">public.map_labels</code> is not present in Supabase yet.
                Run{" "}
                <code className="font-mono">supabase/migrations/007_map_labels.sql</code> in the
                Supabase SQL Editor to persist labels remotely.
              </p>
            </div>
          )}

          {feedback && (
            <div
              className={`rounded-xl border px-3 py-2 text-xs font-medium ${
                feedback.kind === "ok"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                  : "border-rose-200 bg-rose-50 text-rose-900"
              }`}
            >
              {feedback.text}
            </div>
          )}

          {/* Live Typography Preview */}
          <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-100 p-4">
            <span className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              Live Style Preview
            </span>
            <span
              className="rounded-md px-2 py-0.5 font-semibold shadow-sm"
              style={{
                fontSize: `${fontSize}px`,
                color: textColor,
                backgroundColor: bgColor,
                border: `1px solid ${outlineColor}`,
              }}
            >
              {previewText}
            </span>
          </div>

          {/* Entity & Coordinate Binding */}
          <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Target Type
                </label>
                <select
                  value={entityType}
                  onChange={(e) => {
                    const nextT = e.target.value as MapLabelEntityType;
                    setEntityType(nextT);
                    if (nextT === "room" || nextT === "corridor") {
                      setCoordinateSpace("floor_local");
                    } else {
                      setCoordinateSpace("geographic");
                    }
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1"
                >
                  {ENTITY_TYPES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Building Scope (FK)
                </label>
                <select
                  value={buildingId}
                  onChange={(e) => setBuildingId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1"
                >
                  <option value="">Campus / None</option>
                  {buildings
                    .filter((b) => !b.archived_at)
                    .map((b) => (
                      <option key={b.building_id} value={b.building_id}>
                        {b.building_id} — {b.name}
                      </option>
                    ))}
                </select>
              </div>
            </div>

            {availableEntities.length > 0 && (
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Link Existing Record (Auto-Fills Text &amp; Code)
                </label>
                <select
                  value={entityId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setEntityId(id);
                    const found = availableEntities.find((x) => x.id === id);
                    if (found) {
                      setLabelText(found.name);
                      setLabelCode(found.code);
                      if (found.bldId) setBuildingId(found.bldId);
                    }
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1"
                >
                  <option value="">Select target entity...</option>
                  {availableEntities.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.id} — {item.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Label Text *
                </label>
                <input
                  type="text"
                  value={labelText}
                  onChange={(e) => setLabelText(e.target.value)}
                  placeholder="New Teaching Block"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Building / Space Code
                </label>
                <input
                  type="text"
                  value={labelCode}
                  onChange={(e) => setLabelCode(e.target.value)}
                  placeholder="NTB / MANIT-B08"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-mono"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-slate-700">
              <label className="flex cursor-pointer items-center gap-1">
                <input
                  type="checkbox"
                  checked={showName}
                  onChange={(e) => setShowName(e.target.checked)}
                />
                Show Name
              </label>
              <label className="flex cursor-pointer items-center gap-1">
                <input
                  type="checkbox"
                  checked={showCode}
                  onChange={(e) => setShowCode(e.target.checked)}
                />
                Show Code
              </label>
              <label className="flex cursor-pointer items-center gap-1">
                <input
                  type="checkbox"
                  checked={isVisible}
                  onChange={(e) => setIsVisible(e.target.checked)}
                />
                {isVisible ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                Visible
              </label>
            </div>

            {/* Styling & Zoom Visibility */}
            <div className="grid grid-cols-4 gap-2 text-[11px]">
              <label>
                Font px
                <input
                  type="number"
                  min={9}
                  max={28}
                  value={fontSize}
                  onChange={(e) => setFontSize(Number(e.target.value) || 12)}
                  className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1"
                />
              </label>
              <label>
                Priority
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={priority}
                  onChange={(e) => setPriority(Number(e.target.value) || 50)}
                  className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1"
                />
              </label>
              <label>
                Min Z
                <input
                  type="number"
                  step={0.5}
                  min={10}
                  max={22}
                  value={minZoom}
                  onChange={(e) => setMinZoom(Number(e.target.value) || 14.5)}
                  className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1"
                />
              </label>
              <label>
                Max Z
                <input
                  type="number"
                  step={0.5}
                  min={10}
                  max={22}
                  value={maxZoom}
                  onChange={(e) => setMaxZoom(Number(e.target.value) || 22)}
                  className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1"
                />
              </label>
            </div>

            <div className="grid grid-cols-3 gap-2 text-[11px]">
              <label>
                Text Color
                <input
                  type="color"
                  value={textColor}
                  onChange={(e) => setTextColor(e.target.value)}
                  className="mt-0.5 h-7 w-full cursor-pointer rounded border border-slate-300"
                />
              </label>
              <label>
                Background
                <input
                  type="color"
                  value={bgColor}
                  onChange={(e) => setBgColor(e.target.value)}
                  className="mt-0.5 h-7 w-full cursor-pointer rounded border border-slate-300"
                />
              </label>
              <label>
                Outline
                <input
                  type="color"
                  value={outlineColor}
                  onChange={(e) => setOutlineColor(e.target.value)}
                  className="mt-0.5 h-7 w-full cursor-pointer rounded border border-slate-300"
                />
              </label>
            </div>

            {/* Coordinates (Geographic or Floor-Local) */}
            {coordinateSpace === "geographic" ? (
              <div className="space-y-1.5">
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    aria-label="Longitude"
                    value={lngStr}
                    onChange={(e) => setLngStr(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-[11px]"
                  />
                  <input
                    type="text"
                    aria-label="Latitude"
                    value={latStr}
                    onChange={(e) => setLatStr(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-[11px]"
                  />
                </div>
                <button
                  type="button"
                  disabled={!canEdit}
                  onClick={() => setIsPickingPosition((p) => !p)}
                  className={`inline-flex w-full items-center justify-center gap-1 rounded-lg px-2.5 py-1.5 font-semibold ${
                    isPickingPosition
                      ? "bg-amber-600 text-white"
                      : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <Crosshair className="h-3.5 w-3.5" />
                  {isPickingPosition
                    ? "Click Any Location on Map Now..."
                    : "Click Map to Place / Move Label"}
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                <select
                  value={floorId}
                  onChange={(e) => setFloorId(e.target.value)}
                  className="col-span-3 rounded-lg border border-slate-300 bg-white px-2 py-1"
                >
                  <option value="">Select Floor *</option>
                  {floors
                    .filter((f) => !f.archived_at && (!buildingId || f.building_id === buildingId))
                    .map((f) => (
                      <option key={f.floor_id} value={f.floor_id}>
                        {f.building_id} · {f.floor_name}
                      </option>
                    ))}
                </select>
                <input
                  type="number"
                  value={localXStr}
                  onChange={(e) => setLocalXStr(e.target.value)}
                  placeholder="Local X"
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono"
                />
                <input
                  type="number"
                  value={localYStr}
                  onChange={(e) => setLocalYStr(e.target.value)}
                  placeholder="Local Y"
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono"
                />
              </div>
            )}

            <div className="flex gap-1.5 pt-1">
              <button
                type="button"
                disabled={busy || !canEdit || !labelText.trim()}
                onClick={() => void handleSave("DRAFT")}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-semibold text-slate-700 disabled:opacity-40"
              >
                <Save className="h-3.5 w-3.5" /> Draft
              </button>
              <button
                type="button"
                disabled={busy || !canEdit || !labelText.trim()}
                onClick={() => void handleSave("SUBMIT_REVIEW")}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-amber-600 px-2 py-1.5 font-semibold text-white disabled:opacity-40"
              >
                <Send className="h-3.5 w-3.5" /> Review
              </button>
              {canPublish && (
                <button
                  type="button"
                  disabled={busy || !labelText.trim()}
                  onClick={() => void handleSave("PUBLISH")}
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-emerald-600 px-2 py-1.5 font-semibold text-white disabled:opacity-40"
                >
                  <UploadCloud className="h-3.5 w-3.5" /> Publish
                </button>
              )}
            </div>
          </div>

          {/* Label Directory */}
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <div className="flex flex-1 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1">
                <Search className="h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filter labels..."
                  className="w-full bg-transparent text-[11px] focus:outline-none"
                />
              </div>
              <select
                value={filterType}
                onChange={(e) => setFilterType(e.target.value)}
                className="rounded-lg border border-slate-200 px-2 py-1 text-[11px]"
              >
                <option value="ALL">All Types</option>
                {ENTITY_TYPES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span>{filteredLabels.length} label(s)</span>
              <div className="flex items-center gap-2">
                {filterBuildingId && (
                  <Link
                    href={`/admin/buildings/${encodeURIComponent(filterBuildingId)}`}
                    className="font-semibold text-blue-600 hover:underline"
                  >
                    Building Workspace ({filterBuildingId})
                  </Link>
                )}
                <label className="flex cursor-pointer items-center gap-1">
                  <input
                    type="checkbox"
                    checked={showArchived}
                    onChange={(e) => setShowArchived(e.target.checked)}
                  />
                  Archived
                </label>
              </div>
            </div>

            {filteredLabels.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 p-3 text-center text-[11px] text-slate-500">
                No labels found. Create one above or click the map to place a new annotation.
              </p>
            ) : (
              <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1 custom-scrollbar">
                {filteredLabels.map((l) => (
                  <div
                    key={l.label_id}
                    className={`flex items-center justify-between gap-2 rounded-xl border p-2 ${
                      editingLabelId === l.label_id
                        ? "border-blue-400 bg-blue-50/50"
                        : "border-slate-200 bg-white"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => loadLabel(l)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="truncate font-semibold text-slate-900">
                        {formatMapLabelDisplayText(l)}
                      </div>
                      <div className="truncate text-[10px] text-slate-500">
                        {l.entity_type} · P{l.priority} · Z{l.min_zoom}–Z{l.max_zoom} ·{" "}
                        {l.publish_status}
                      </div>
                    </button>
                    <Badge tone={l.publish_status === "PUBLISHED" ? "verified" : "neutral"}>
                      {l.coordinate_space === "geographic" ? "GIS" : "Indoor"}
                    </Badge>
                    {canArchive &&
                      (l.archived_at ? (
                        <button
                          type="button"
                          onClick={() => void handleArchiveAction(l.label_id, "RESTORE")}
                          className="rounded p-1 text-emerald-700 hover:bg-emerald-50"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleArchiveAction(l.label_id, "ARCHIVE")}
                          className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
