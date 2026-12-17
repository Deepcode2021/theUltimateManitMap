"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import maplibregl from "maplibre-gl";
import {
  ArrowLeft,
  Building2,
  DoorOpen,
  Edit3,
  GraduationCap,
  History,
  Layers,
  Map as MapIcon,
  RotateCcw,
  Save,
  Send,
  ShieldCheck,
  Tag,
  UploadCloud,
} from "lucide-react";
import type {
  AdminProfile,
  AdminVerificationStatus,
  AuditLogRecord,
  DataChangeRecord,
  IndoorGeometryRecord,
  ManagedBuilding,
  ManagedDepartment,
  ManagedEntrance,
  ManagedFacility,
  ManagedFloor,
  ManagedHostel,
  ManagedMapLabel,
  ManagedRoom,
  OutdoorGeometryRecord,
  RecordVersionRecord,
  SystemSettingsState,
} from "@/lib/admin/types";
import { hasAdminPermission } from "@/lib/admin/permissions";
import { computeGeometryBbox } from "@/lib/admin/gis/geometry-ops";
import {
  DEFAULT_BASEMAP_OVERLAYS,
  resolveSatelliteProviderConfig,
  type BasemapMode,
} from "@/lib/maps/basemap-config";
import { applyBasemapToMap } from "@/lib/maps/basemap-controller";
import { formatMapLabelDisplayText } from "@/lib/maps/label-layout";
import { buildCampusMapStyle } from "@/features/map/mapStyle";
import { BasemapControlCard } from "@/components/map/BasemapControlCard";
import { Badge, statusToTone } from "@/components/ui/Badge";

interface BuildingWorkspaceClientProps {
  profile: AdminProfile;
  settings: SystemSettingsState;
  building: ManagedBuilding;
  allBuildings: ManagedBuilding[];
  departments: ManagedDepartment[];
  hostels: ManagedHostel[];
  floors: ManagedFloor[];
  rooms: ManagedRoom[];
  facilities: ManagedFacility[];
  entrances: ManagedEntrance[];
  outdoorGeometries: OutdoorGeometryRecord[];
  indoorGeometries: IndoorGeometryRecord[];
  mapLabels: ManagedMapLabel[];
  changes: DataChangeRecord[];
  versions: RecordVersionRecord[];
  auditLogs: AuditLogRecord[];
  floorPlanPublicUrls: Record<string, string>;
}

type WorkspaceTab =
  | "overview"
  | "details"
  | "departments"
  | "floors"
  | "rooms"
  | "labels_entrances"
  | "history";

export function BuildingWorkspaceClient({
  profile,
  settings,
  building,
  allBuildings,
  departments,
  hostels,
  floors,
  rooms,
  facilities,
  entrances,
  outdoorGeometries,
  indoorGeometries,
  mapLabels,
  changes,
  versions,
  auditLogs,
  floorPlanPublicUrls,
}: BuildingWorkspaceClientProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("overview");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const canEdit = hasAdminPermission(profile, "edit_draft", settings);
  const canPublish = hasAdminPermission(profile, "publish_direct", settings);
  const canRestore = hasAdminPermission(profile, "restore_version", settings);

  // Building attribute form (editable independently of footprint geometry)
  const [name, setName] = useState(building.name);
  const [commonName, setCommonName] = useState(building.common_name ?? "");
  const [aliasesText, setAliasesText] = useState(building.aliases.join("; "));
  const [category, setCategory] = useState(building.category);
  const [description, setDescription] = useState(building.description ?? "");
  const [floorsDeclared, setFloorsDeclared] = useState(building.floors_declared ?? "");
  const [floorsStatus, setFloorsStatus] = useState(building.floors_status);
  const [verificationStatus, setVerificationStatus] = useState<AdminVerificationStatus>(
    building.verification_status
  );
  const [osmSourceId, setOsmSourceId] = useState(building.osm_source_id ?? "");
  const [osmMatchStatus, setOsmMatchStatus] = useState(building.osm_match_status);
  const [notes, setNotes] = useState(building.notes ?? "");

  // Department assignment selector
  const [assignDeptId, setAssignDeptId] = useState("");
  // Floor indoor preview selection
  const activeFloors = useMemo(
    () =>
      floors
        .filter((f) => f.building_id === building.building_id && !f.archived_at)
        .sort((a, b) => a.floor_order - b.floor_order),
    [floors, building.building_id]
  );
  const [previewFloorId, setPreviewFloorId] = useState(activeFloors[0]?.floor_id ?? "");

  const bldDepts = useMemo(
    () => departments.filter((d) => d.building_id === building.building_id && !d.archived_at),
    [departments, building.building_id]
  );
  const otherDepts = useMemo(
    () => departments.filter((d) => d.building_id !== building.building_id && !d.archived_at),
    [departments, building.building_id]
  );
  const bldHostels = useMemo(
    () => hostels.filter((h) => h.building_id === building.building_id && !h.archived_at),
    [hostels, building.building_id]
  );
  const bldRooms = useMemo(
    () => rooms.filter((r) => r.building_id === building.building_id && !r.archived_at),
    [rooms, building.building_id]
  );
  const bldFacilities = useMemo(
    () => facilities.filter((f) => f.building_id === building.building_id && !f.archived_at),
    [facilities, building.building_id]
  );
  const bldEntrances = useMemo(
    () => entrances.filter((e) => e.building_id === building.building_id && !e.archived_at),
    [entrances, building.building_id]
  );
  const bldGeoms = useMemo(
    () => outdoorGeometries.filter((g) => g.entity_id === building.building_id && !g.archived_at),
    [outdoorGeometries, building.building_id]
  );
  const bldLabels = useMemo(
    () =>
      mapLabels.filter(
        (l) =>
          !l.archived_at &&
          (l.building_id === building.building_id || l.entity_id === building.building_id)
      ),
    [mapLabels, building.building_id]
  );

  // Scoped changes, versions & audit trail
  const scopedIds = useMemo(() => {
    const s = new Set<string>([building.building_id]);
    bldGeoms.forEach((g) => s.add(g.geometry_id));
    bldEntrances.forEach((e) => s.add(e.entrance_id));
    bldLabels.forEach((l) => s.add(l.label_id));
    activeFloors.forEach((f) => s.add(f.floor_id));
    return s;
  }, [building.building_id, bldGeoms, bldEntrances, bldLabels, activeFloors]);

  const bldChanges = useMemo(
    () => changes.filter((c) => scopedIds.has(c.entity_id)),
    [changes, scopedIds]
  );
  const bldVersions = useMemo(
    () => versions.filter((v) => scopedIds.has(v.entity_id)),
    [versions, scopedIds]
  );
  const bldAudits = useMemo(
    () => auditLogs.filter((a) => scopedIds.has(a.entity_id)),
    [auditLogs, scopedIds]
  );

  // Mini overview map ref & basemap controller
  const mapRef = useRef<maplibregl.Map | null>(null);
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const satelliteProvider = useMemo(() => resolveSatelliteProviderConfig(), []);
  const [basemapMode, setBasemapMode] = useState<BasemapMode>("hybrid");
  const [basemapOverlays, setBasemapOverlays] = useState(DEFAULT_BASEMAP_OVERLAYS);
  const [satelliteOpacity, setSatelliteOpacity] = useState(0.92);

  useEffect(() => {
    if (activeTab !== "overview" || !mapContainerRef.current) return;
    let disposed = false;

    const bbox = computeGeometryBbox(bldGeoms.map((g) => g.geometry));
    const initialCenter: [number, number] = bbox
      ? [(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2]
      : settings.campus_default_view.center;

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: buildCampusMapStyle(false),
      center: initialCenter,
      zoom: bbox ? 17.5 : 15.5,
      minZoom: 13.5,
      maxZoom: 20,
      attributionControl: false,
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");

    map.on("load", () => {
      if (disposed) return;

      map.addSource("workspace-building-geoms", {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: bldGeoms.map((g) => ({
            type: "Feature",
            properties: { origin_kind: g.origin_kind },
            geometry: g.geometry as unknown as GeoJSON.Geometry,
          })),
        },
      });
      map.addLayer({
        id: "workspace-bld-fill",
        type: "fill",
        source: "workspace-building-geoms",
        paint: { "fill-color": "#fb923c", "fill-opacity": 0.45 },
      });
      map.addLayer({
        id: "workspace-bld-outline",
        type: "line",
        source: "workspace-building-geoms",
        paint: { "line-color": "#ea580c", "line-width": 3 },
      });

      map.addSource("workspace-entrances", {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: bldEntrances.map((e) => ({
            type: "Feature",
            properties: { name: e.name },
            geometry: { type: "Point", coordinates: e.coordinates },
          })),
        },
      });
      map.addLayer({
        id: "workspace-entrances-pt",
        type: "circle",
        source: "workspace-entrances",
        paint: {
          "circle-radius": 6.5,
          "circle-color": "#7c3aed",
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 2,
        },
      });

      if (bbox && bbox[0] !== bbox[2] && bbox[1] !== bbox[3]) {
        map.fitBounds(
          [
            [bbox[0], bbox[1]],
            [bbox[2], bbox[3]],
          ],
          { padding: 60, maxZoom: 18.2, duration: 0 }
        );
      }

      setMapReady(true);
    });

    mapRef.current = map;
    return () => {
      disposed = true;
      setMapReady(false);
      try {
        map.remove();
      } catch {
        // Ignore teardown
      }
      mapRef.current = null;
    };
  }, [activeTab, bldGeoms, bldEntrances, settings.campus_default_view.center]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    applyBasemapToMap(map, {
      mode: basemapMode,
      provider: satelliteProvider,
      satelliteOpacity,
      overlays: basemapOverlays,
    });
  }, [basemapMode, satelliteOpacity, basemapOverlays, satelliteProvider, mapReady]);

  const handleSaveDetails = async (mode: "DRAFT" | "SUBMIT_REVIEW" | "PUBLISH") => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/buildings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          data: {
            ...building,
            name: name.trim(),
            common_name: commonName.trim() || null,
            aliases: aliasesText
              .split(";")
              .map((s) => s.trim())
              .filter(Boolean),
            category: category.trim(),
            description: description.trim() || null,
            floors_declared: floorsDeclared.trim() || null,
            floors_status: floorsStatus,
            verification_status: verificationStatus,
            osm_source_id: osmSourceId.trim() || null,
            osm_match_status: osmMatchStatus,
            notes: notes.trim() || null,
          },
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Failed to update building details.");
      setFeedback({ kind: "ok", text: `Building attributes saved (${mode}).` });
      router.refresh();
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Save failed.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleAssignDepartment = async () => {
    const dept = otherDepts.find((d) => d.department_id === assignDeptId);
    if (!dept) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/entities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entityType: "department",
          mode: canPublish ? "PUBLISH" : "DRAFT",
          data: {
            ...dept,
            building_id: building.building_id,
          },
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Failed to link department.");
      setAssignDeptId("");
      setFeedback({ kind: "ok", text: `Linked ${dept.name} to ${building.building_id}.` });
      router.refresh();
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Link failed.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreVersion = async (versionId: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "RESTORE_VERSION", versionId }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Restore failed.");
      setFeedback({ kind: "ok", text: "Restored selected snapshot safely." });
      router.refresh();
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Restore failed.",
      });
    } finally {
      setBusy(false);
    }
  };

  const previewFloor = activeFloors.find((f) => f.floor_id === previewFloorId) ?? activeFloors[0] ?? null;
  const previewIndoorItems = useMemo(
    () =>
      previewFloor
        ? indoorGeometries.filter((g) => g.floor_id === previewFloor.floor_id && !g.archived_at)
        : [],
    [previewFloor, indoorGeometries]
  );

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-6">
      {/* Unified Header & Cross-Editor Navigation */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/admin/buildings"
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-900"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Buildings
            </Link>
            <span className="text-slate-300">/</span>
            <select
              aria-label="Switch active building workspace"
              value={building.building_id}
              onChange={(e) =>
                router.push(`/admin/buildings/${encodeURIComponent(e.target.value)}`)
              }
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-900"
            >
              {allBuildings
                .filter((b) => !b.archived_at)
                .map((b) => (
                  <option key={b.building_id} value={b.building_id}>
                    {b.building_id} — {b.name}
                  </option>
                ))}
            </select>
            <Badge tone={statusToTone(building.verification_status)}>
              {building.verification_status}
            </Badge>
            <Badge tone={building.publish_status === "PUBLISHED" ? "verified" : "partial"}>
              {building.publish_status}
            </Badge>
          </div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
            <Building2 className="h-5 w-5 text-blue-600" />
            {building.name}
          </h1>
          <p className="text-xs text-slate-500">
            {building.category} · OSM Ref:{" "}
            <span className="font-mono">{building.osm_source_id ?? "Unlinked"}</span> · Declared
            Floors: {building.floors_declared ?? "Unknown"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/admin/map?buildingId=${encodeURIComponent(building.building_id)}`}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <MapIcon className="h-3.5 w-3.5" /> Edit Footprint in GIS
          </Link>
          <Link
            href={`/admin/floors?buildingId=${encodeURIComponent(building.building_id)}`}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Layers className="h-3.5 w-3.5" /> Indoor Floor Editor
          </Link>
          <Link
            href={`/admin/labels?buildingId=${encodeURIComponent(building.building_id)}`}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Tag className="h-3.5 w-3.5" /> Label Editor
          </Link>
        </div>
      </div>

      {feedback && (
        <div
          className={`rounded-xl border px-4 py-2.5 text-xs font-medium ${
            feedback.kind === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-rose-200 bg-rose-50 text-rose-900"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-2xl border border-slate-200 bg-white p-1.5 text-xs font-semibold">
        {(
          [
            ["overview", "Overview & Footprint"],
            ["details", "Building Details"],
            ["departments", `Departments (${bldDepts.length + bldHostels.length})`],
            ["floors", `Floors & Indoor (${activeFloors.length})`],
            ["rooms", `Rooms (${bldRooms.length})`],
            ["labels_entrances", `Labels & Entrances (${bldLabels.length + bldEntrances.length})`],
            ["history", `Verification & History (${bldVersions.length})`],
          ] as const
        ).map(([id, lbl]) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={`rounded-xl px-3 py-2 transition ${
              activeTab === id
                ? "bg-blue-600 text-white shadow-xs"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {activeTab === "overview" && (
        <div className="grid gap-5 lg:grid-cols-3">
          <div className="relative h-[420px] overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 lg:col-span-2">
            <div ref={mapContainerRef} className="h-full w-full" />
            <div className="absolute top-3 left-3 z-20">
              <BasemapControlCard
                compact
                mode={basemapMode}
                provider={satelliteProvider}
                overlays={basemapOverlays}
                satelliteOpacity={satelliteOpacity}
                imageryError={null}
                onChangeMode={setBasemapMode}
                onToggleOverlay={(k) =>
                  setBasemapOverlays((prev) => ({ ...prev, [k]: !prev[k] }))
                }
                onChangeOpacity={setSatelliteOpacity}
              />
            </div>
          </div>

          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 text-xs">
            <div className="font-bold text-slate-900">Building Completeness Summary</div>
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl bg-slate-50 p-2.5">
                <div className="text-[11px] text-slate-500">Footprints</div>
                <div className="text-lg font-bold text-slate-900">{bldGeoms.length}</div>
              </div>
              <div className="rounded-xl bg-slate-50 p-2.5">
                <div className="text-[11px] text-slate-500">Entrances</div>
                <div className="text-lg font-bold text-slate-900">{bldEntrances.length}</div>
              </div>
              <div className="rounded-xl bg-slate-50 p-2.5">
                <div className="text-[11px] text-slate-500">Departments</div>
                <div className="text-lg font-bold text-slate-900">{bldDepts.length}</div>
              </div>
              <div className="rounded-xl bg-slate-50 p-2.5">
                <div className="text-[11px] text-slate-500">Mapped Floors / Rooms</div>
                <div className="text-lg font-bold text-slate-900">
                  {activeFloors.length} / {bldRooms.length}
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 p-2.5">
                <div className="text-[11px] text-slate-500">Facilities</div>
                <div className="text-lg font-bold text-slate-900">{bldFacilities.length}</div>
              </div>
              <div className="rounded-xl bg-slate-50 p-2.5">
                <div className="text-[11px] text-slate-500">Map Labels</div>
                <div className="text-lg font-bold text-slate-900">{bldLabels.length}</div>
              </div>
            </div>

            {building.description && (
              <div className="rounded-xl border border-slate-100 bg-slate-50 p-3 text-[11px] text-slate-700">
                {building.description}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === "details" && (
        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 text-xs">
          <div className="flex items-center justify-between">
            <div className="font-bold text-slate-900 text-sm">
              Edit Building Attributes (Independent of Outdoor Geometry)
            </div>
            <Badge tone="osm">ID: {building.building_id}</Badge>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <label className="mb-1 block font-semibold text-slate-700">Official Name *</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700">Common Name</label>
              <input
                type="text"
                value={commonName}
                onChange={(e) => setCommonName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700">Category</label>
              <input
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Aliases (semicolon separated)
              </label>
              <input
                type="text"
                value={aliasesText}
                onChange={(e) => setAliasesText(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700">Declared Floors</label>
              <input
                type="text"
                value={floorsDeclared}
                onChange={(e) => setFloorsDeclared(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700">Floor Data Status</label>
              <input
                type="text"
                value={floorsStatus}
                onChange={(e) => setFloorsStatus(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700">Verification Status</label>
              <select
                value={verificationStatus}
                onChange={(e) =>
                  setVerificationStatus(e.target.value as AdminVerificationStatus)
                }
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
              >
                <option value="VERIFIED">VERIFIED</option>
                <option value="PARTIALLY_VERIFIED">PARTIALLY_VERIFIED</option>
                <option value="UNVERIFIED">UNVERIFIED</option>
                <option value="NOT_FOUND">NOT_FOUND</option>
                <option value="CONFLICTING">CONFLICTING</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                OSM Reference ID / Match Status
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={osmSourceId}
                  onChange={(e) => setOsmSourceId(e.target.value)}
                  className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                />
                <select
                  value={osmMatchStatus}
                  onChange={(e) => setOsmMatchStatus(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2 py-1.5"
                >
                  <option value="matched_osm_candidate">matched</option>
                  <option value="review_needed">review_needed</option>
                  <option value="unmatched">unmatched</option>
                </select>
              </div>
            </div>
          </div>
          <div>
            <label className="mb-1 block font-semibold text-slate-700">Description</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
            />
          </div>
          <div>
            <label className="mb-1 block font-semibold text-slate-700">Admin Notes</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
            />
          </div>

          <div className="flex flex-wrap gap-2 pt-2">
            <button
              type="button"
              disabled={busy || !canEdit}
              onClick={() => void handleSaveDetails("DRAFT")}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 font-semibold text-slate-700"
            >
              <Save className="h-3.5 w-3.5" /> Save Draft
            </button>
            <button
              type="button"
              disabled={busy || !canEdit}
              onClick={() => void handleSaveDetails("SUBMIT_REVIEW")}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2 font-semibold text-white"
            >
              <Send className="h-3.5 w-3.5" /> Submit Review
            </button>
            {canPublish && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSaveDetails("PUBLISH")}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 font-semibold text-white"
              >
                <UploadCloud className="h-3.5 w-3.5" /> Publish Details
              </button>
            )}
          </div>
        </div>
      )}

      {activeTab === "departments" && (
        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
              <GraduationCap className="h-4 w-4 text-blue-600" />
              Assigned Departments &amp; Hostels
            </h2>
            {canEdit && otherDepts.length > 0 && (
              <div className="flex items-center gap-2">
                <select
                  value={assignDeptId}
                  onChange={(e) => setAssignDeptId(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                >
                  <option value="">Select department to link...</option>
                  {otherDepts.map((d) => (
                    <option key={d.department_id} value={d.department_id}>
                      {d.department_id} — {d.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!assignDeptId || busy}
                  onClick={() => void handleAssignDepartment()}
                  className="rounded-lg bg-blue-600 px-3 py-1.5 font-semibold text-white disabled:opacity-40"
                >
                  Link to Building
                </button>
              </div>
            )}
          </div>

          {bldDepts.length === 0 && bldHostels.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-200 p-4 text-slate-500">
              No departments or hostels are currently linked to {building.building_id}.
            </p>
          ) : (
            <div className="grid gap-2.5 md:grid-cols-2">
              {bldDepts.map((d) => (
                <div
                  key={d.department_id}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-slate-800">{d.department_id}</span>
                    <Badge tone={statusToTone(d.verification_status)}>
                      {d.verification_status}
                    </Badge>
                  </div>
                  <div className="mt-1 font-semibold text-slate-900">{d.name}</div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    {d.dept_type} · Floor: {d.floor_label ?? "Unspecified"}
                  </div>
                </div>
              ))}
              {bldHostels.map((h) => (
                <div
                  key={h.hostel_id}
                  className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-indigo-900">{h.hostel_id}</span>
                    <Badge tone="osm">Hostel ({h.gender})</Badge>
                  </div>
                  <div className="mt-1 font-semibold text-slate-900">
                    {h.official_name ?? h.hostel_number}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === "floors" && (
        <div className="grid gap-5 lg:grid-cols-3">
          <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-900">Floors ({activeFloors.length})</span>
              <Link
                href={`/admin/floors?buildingId=${encodeURIComponent(building.building_id)}`}
                className="font-semibold text-blue-600 hover:underline"
              >
                Edit in Floor Studio →
              </Link>
            </div>
            {activeFloors.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 p-3 text-slate-500">
                No floors mapped yet. Open the Floor Editor to create floors.
              </p>
            ) : (
              activeFloors.map((f) => (
                <button
                  key={f.floor_id}
                  type="button"
                  onClick={() => setPreviewFloorId(f.floor_id)}
                  className={`w-full rounded-xl border p-2.5 text-left transition ${
                    previewFloor?.floor_id === f.floor_id
                      ? "border-blue-500 bg-blue-50"
                      : "border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-center justify-between font-semibold text-slate-900">
                    <span>{f.floor_name}</span>
                    <Badge tone={f.publish_status === "PUBLISHED" ? "verified" : "neutral"}>
                      {f.publish_status}
                    </Badge>
                  </div>
                  <div className="mt-0.5 text-[10px] text-slate-500">
                    {f.floor_id} · Canvas {f.local_width}×{f.local_height} · Plan:{" "}
                    {f.floor_plan_path ? "Uploaded" : "None"}
                  </div>
                </button>
              ))
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 text-xs lg:col-span-2">
            {previewFloor ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="font-bold text-slate-900">
                    Indoor Preview: {previewFloor.floor_name} ({previewIndoorItems.length} features)
                  </div>
                  <Link
                    href={`/admin/floors?buildingId=${encodeURIComponent(
                      building.building_id
                    )}&floorId=${encodeURIComponent(previewFloor.floor_id)}`}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white"
                  >
                    <Edit3 className="h-3 w-3" /> Edit Floor
                  </Link>
                </div>
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                  <svg
                    viewBox={`0 0 ${previewFloor.local_width} ${previewFloor.local_height}`}
                    className="h-[340px] w-full"
                  >
                    {floorPlanPublicUrls[previewFloor.floor_id] && (
                      <image
                        href={floorPlanPublicUrls[previewFloor.floor_id]}
                        x={0}
                        y={0}
                        width={previewFloor.local_width}
                        height={previewFloor.local_height}
                        opacity={0.45}
                      />
                    )}
                    {previewIndoorItems.map((item) => {
                      if (item.local_geom.kind === "polygon") {
                        const pts = item.local_geom.points.map((p) => p.join(",")).join(" ");
                        return (
                          <polygon
                            key={item.indoor_geom_id}
                            points={pts}
                            fill="#2563eb33"
                            stroke="#1d4ed8"
                            strokeWidth={2}
                          />
                        );
                      }
                      if (item.local_geom.kind === "polyline") {
                        const pts = item.local_geom.points.map((p) => p.join(",")).join(" ");
                        return (
                          <polyline
                            key={item.indoor_geom_id}
                            points={pts}
                            fill="none"
                            stroke="#0d9488"
                            strokeWidth={3}
                          />
                        );
                      }
                      const [px, py] = item.local_geom.points[0] ?? [0, 0];
                      return (
                        <circle
                          key={item.indoor_geom_id}
                          cx={px}
                          cy={py}
                          r={6}
                          fill="#ea580c"
                        />
                      );
                    })}
                  </svg>
                </div>
              </div>
            ) : (
              <p className="text-slate-500">Select or create a floor to inspect its indoor map.</p>
            )}
          </div>
        </div>
      )}

      {activeTab === "rooms" && (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 font-bold text-slate-900 text-sm">
              <DoorOpen className="h-4 w-4 text-blue-600" />
              Building Room Directory ({bldRooms.length})
            </div>
            <Link
              href={`/admin/rooms?buildingId=${encodeURIComponent(building.building_id)}`}
              className="rounded-lg bg-blue-600 px-3 py-1.5 font-semibold text-white hover:bg-blue-700"
            >
              Manage in Room Editor →
            </Link>
          </div>
          {bldRooms.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-200 p-4 text-slate-500">
              No rooms mapped for {building.building_id} yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="px-3 py-2">Room ID</th>
                    <th className="px-3 py-2">Number / Name</th>
                    <th className="px-3 py-2">Type</th>
                    <th className="px-3 py-2">Floor</th>
                    <th className="px-3 py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {bldRooms.map((r) => (
                    <tr key={r.room_id}>
                      <td className="px-3 py-2 font-mono text-slate-700">{r.room_id}</td>
                      <td className="px-3 py-2 font-semibold text-slate-900">
                        {r.room_number} {r.room_name ? `· ${r.room_name}` : ""}
                      </td>
                      <td className="px-3 py-2 text-slate-600">{r.room_type}</td>
                      <td className="px-3 py-2 font-mono text-slate-500">
                        {r.floor_id ?? "—"}
                      </td>
                      <td className="px-3 py-2">
                        <Badge tone={statusToTone(r.verification_status)}>
                          {r.verification_status}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {activeTab === "labels_entrances" && (
        <div className="grid gap-5 md:grid-cols-2">
          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-900">
                Building Map Labels ({bldLabels.length})
              </span>
              <Link
                href={`/admin/labels?buildingId=${encodeURIComponent(building.building_id)}`}
                className="font-semibold text-blue-600 hover:underline"
              >
                Open Label Editor →
              </Link>
            </div>
            {bldLabels.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 p-3 text-slate-500">
                No custom labels placed for this building yet.
              </p>
            ) : (
              bldLabels.map((l) => (
                <div
                  key={l.label_id}
                  className="flex items-center justify-between rounded-xl border border-slate-200 p-2.5"
                >
                  <div>
                    <span
                      className="inline-block rounded px-2 py-0.5 font-semibold"
                      style={{
                        fontSize: `${Math.min(14, l.font_size)}px`,
                        color: l.text_color,
                        backgroundColor: l.bg_color,
                        border: `1px solid ${l.outline_color}`,
                      }}
                    >
                      {formatMapLabelDisplayText(l)}
                    </span>
                    <div className="mt-1 text-[10px] text-slate-500">
                      Priority {l.priority} · Z{l.min_zoom}–Z{l.max_zoom} · {l.publish_status}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-900">
                Building Entrances ({bldEntrances.length})
              </span>
              <Link
                href={`/admin/map?buildingId=${encodeURIComponent(building.building_id)}`}
                className="font-semibold text-blue-600 hover:underline"
              >
                Edit in GIS Editor →
              </Link>
            </div>
            {bldEntrances.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 p-3 text-slate-500">
                No entrances recorded for this building yet.
              </p>
            ) : (
              bldEntrances.map((e) => (
                <div
                  key={e.entrance_id}
                  className="flex items-center justify-between rounded-xl border border-slate-200 p-2.5"
                >
                  <div>
                    <div className="font-semibold text-slate-900">{e.name}</div>
                    <div className="text-[10px] text-slate-500">
                      {e.entrance_id} · {e.entrance_type} · {e.is_accessible ? "Accessible" : "Std"}
                    </div>
                  </div>
                  <Badge tone={e.publish_status === "PUBLISHED" ? "verified" : "neutral"}>
                    {e.publish_status}
                  </Badge>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {activeTab === "history" && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 text-xs">
            <div className="mb-2 flex items-center gap-1.5 font-bold text-slate-900 text-sm">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              Pending &amp; Recent Proposals ({bldChanges.length})
            </div>
            {bldChanges.length === 0 ? (
              <p className="text-slate-500">No change proposals recorded for this building.</p>
            ) : (
              <div className="space-y-1.5">
                {bldChanges.slice(0, 12).map((c) => (
                  <div
                    key={c.change_id}
                    className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50 px-3 py-2"
                  >
                    <div>
                      <span className="font-semibold text-slate-800">{c.summary}</span>
                      <div className="text-[10px] text-slate-500">
                        {c.entity_type} · {c.submitted_by_email ?? "admin"}
                      </div>
                    </div>
                    <Badge tone={c.status === "PUBLISHED" ? "verified" : "partial"}>
                      {c.status}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 text-xs">
            <div className="mb-2 flex items-center gap-1.5 font-bold text-slate-900 text-sm">
              <History className="h-4 w-4 text-blue-600" />
              Published Snapshots ({bldVersions.length}) &amp; Audit Trail ({bldAudits.length})
            </div>
            <div className="space-y-1.5">
              {bldVersions.map((v) => (
                <div
                  key={v.version_id}
                  className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2"
                >
                  <div>
                    <span className="font-mono font-bold text-slate-800">
                      {v.entity_type} v{v.version_number}
                    </span>
                    <span className="ml-2 text-slate-500">
                      {v.entity_id} · by {v.published_by_email ?? "admin"}
                    </span>
                  </div>
                  {canRestore && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRestoreVersion(v.version_id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      <RotateCcw className="h-3 w-3" /> Restore
                    </button>
                  )}
                </div>
              ))}
              {bldAudits.slice(0, 12).map((a) => (
                <div
                  key={a.log_id}
                  className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-1.5 text-[11px] text-slate-600"
                >
                  <span>
                    <strong>{a.action}</strong> {a.entity_type} ({a.entity_id})
                  </span>
                  <span>
                    {a.actor_email} · {new Date(a.created_at).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
