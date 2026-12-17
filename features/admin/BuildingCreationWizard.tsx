"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import maplibregl from "maplibre-gl";
import {
  TerraDraw,
  TerraDrawPolygonMode,
  TerraDrawRectangleMode,
  TerraDrawRenderMode,
  TerraDrawSelectMode,
  ValidateNotSelfIntersecting,
} from "terra-draw";
import { TerraDrawMapLibreGLAdapter } from "terra-draw-maplibre-gl-adapter";
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  Copy,
  Crosshair,
  DoorOpen,
  GraduationCap,
  Hexagon,
  MapPin,
  MousePointer2,
  Plus,
  Save,
  Send,
  Square,
  Tag,
  Trash2,
  UploadCloud,
} from "lucide-react";
import type {
  AdminProfile,
  AdminVerificationStatus,
  GeoJsonGeometry,
  ManagedBuilding,
  ManagedDepartment,
  SystemSettingsState,
} from "@/lib/admin/types";
import { hasAdminPermission } from "@/lib/admin/permissions";
import { validateOutdoorGeoJson } from "@/lib/admin/geometry";
import {
  isTerraDrawGuidanceFeature,
  normalizeGeometryForTerraDraw,
  safeClearTerraDraw,
  safeSwitchTerraDrawMode,
} from "@/lib/admin/terra-draw-helpers";
import {
  computeGeometryCentroidLngLat,
  measureGeometry,
} from "@/lib/admin/gis/geometry-ops";
import {
  DEFAULT_BASEMAP_OVERLAYS,
  resolveSatelliteProviderConfig,
  type BasemapMode,
  type BasemapOverlayState,
} from "@/lib/maps/basemap-config";
import { applyBasemapToMap } from "@/lib/maps/basemap-controller";
import { buildCampusMapStyle } from "@/features/map/mapStyle";
import { BasemapControlCard } from "@/components/map/BasemapControlCard";
import { Badge } from "@/components/ui/Badge";

interface BuildingCreationWizardProps {
  profile: AdminProfile;
  settings: SystemSettingsState;
  buildings: ManagedBuilding[];
  departments: ManagedDepartment[];
}

function suggestNextBuildingId(buildings: ManagedBuilding[]): string {
  const nums = buildings
    .map((b) => /^MANIT-B(\d+)$/i.exec(b.building_id))
    .filter((m): m is RegExpExecArray => Boolean(m))
    .map((m) => Number(m[1]));
  const maxNum = nums.length > 0 ? Math.max(...nums) : 50;
  return `MANIT-B${maxNum + 1}`;
}

export function BuildingCreationWizard({
  profile,
  settings,
  buildings,
  departments,
}: BuildingCreationWizardProps) {
  const router = useRouter();
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const drawRef = useRef<TerraDraw | null>(null);
  const activeIdRef = useRef<string | null>(null);
  const clickActionRef = useRef<"browse" | "entrance" | "label">("browse");

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [mapReady, setMapReady] = useState(false);
  const [drawMode, setDrawMode] = useState<"render" | "select" | "polygon" | "rectangle">("polygon");
  const [clickAction, setClickAction] = useState<"browse" | "entrance" | "label">("browse");

  // Basemap controls
  const satelliteProvider = useMemo(() => resolveSatelliteProviderConfig(), []);
  const [basemapMode, setBasemapMode] = useState<BasemapMode>("standard");
  const [satelliteOpacity, setSatelliteOpacity] = useState(0.92);
  const [basemapOverlays, setBasemapOverlays] = useState<BasemapOverlayState>(
    DEFAULT_BASEMAP_OVERLAYS
  );
  const [imageryError, setImageryError] = useState<string | null>(null);

  // Step 1: Attributes
  const [buildingId, setBuildingId] = useState(() => suggestNextBuildingId(buildings));
  const [name, setName] = useState("");
  const [commonName, setCommonName] = useState("");
  const [aliasesText, setAliasesText] = useState("");
  const [category, setCategory] = useState("Academic");
  const [floorsDeclared, setFloorsDeclared] = useState("");
  const [description, setDescription] = useState("");
  const [verificationStatus, setVerificationStatus] =
    useState<AdminVerificationStatus>("UNVERIFIED");
  const [sourceIdsText, setSourceIdsText] = useState("MANIT-ADMIN-WIZARD");
  const [notes, setNotes] = useState("");
  const [osmSourceId, setOsmSourceId] = useState("");
  const [osmCandidate, setOsmCandidate] = useState<{
    osm_id: string;
    name: string | null;
    geometry: GeoJsonGeometry;
  } | null>(null);

  // Step 2: Footprint
  const [footprintGeom, setFootprintGeom] = useState<GeoJsonGeometry | null>(null);

  // Step 3: Departments & Organizations
  const activeDepartments = useMemo(
    () => departments.filter((d) => !d.archived_at),
    [departments]
  );
  const [linkedDeptIds, setLinkedDeptIds] = useState<string[]>([]);
  const [newDepts, setNewDepts] = useState<
    Array<{ department_id: string; name: string; dept_type: string }>
  >([]);
  const [draftDeptId, setDraftDeptId] = useState("");
  const [draftDeptName, setDraftDeptName] = useState("");
  const [draftDeptType, setDraftDeptType] = useState("Academic");

  // Step 4: Main Entrance & Building Label
  const [includeEntrance, setIncludeEntrance] = useState(false);
  const [entranceName, setEntranceName] = useState("Main Entrance");
  const [entranceType, setEntranceType] = useState("main");
  const [entranceAccessible, setEntranceAccessible] = useState(true);
  const [entranceCoord, setEntranceCoord] = useState<[number, number] | null>(null);

  const [includeLabel, setIncludeLabel] = useState(true);
  const [labelText, setLabelText] = useState("");
  const [labelCode, setLabelCode] = useState("");
  const [labelShowName, setLabelShowName] = useState(true);
  const [labelShowCode, setLabelShowCode] = useState(false);
  const [labelFontSize, setLabelFontSize] = useState(12);
  const [labelPriority, setLabelPriority] = useState(65);
  const [labelTextColor, setLabelTextColor] = useState("#0f172a");
  const [labelBgColor, setLabelBgColor] = useState("#ffffff");
  const [labelOutlineColor, setLabelOutlineColor] = useState("#cbd5e1");
  const [labelCoord, setLabelCoord] = useState<[number, number] | null>(null);

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const canEdit = hasAdminPermission(profile, "edit_draft", settings);
  const canPublish = hasAdminPermission(profile, "publish_direct", settings);

  useEffect(() => {
    clickActionRef.current = clickAction;
  }, [clickAction]);

  // Keep label coord defaulted to footprint centroid unless customized
  const effectiveLabelCoord = useMemo(() => {
    if (labelCoord) return labelCoord;
    if (footprintGeom) return computeGeometryCentroidLngLat(footprintGeom);
    return null;
  }, [labelCoord, footprintGeom]);

  // Sync preview markers (Entrance + Label) on MapLibre
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const entSrc = map.getSource("wizard-entrance-preview") as maplibregl.GeoJSONSource | undefined;
    if (entSrc) {
      entSrc.setData({
        type: "FeatureCollection",
        features:
          includeEntrance && entranceCoord
            ? [
                {
                  type: "Feature",
                  properties: { name: entranceName },
                  geometry: { type: "Point", coordinates: entranceCoord },
                },
              ]
            : [],
      });
    }
    const lblSrc = map.getSource("wizard-label-preview") as maplibregl.GeoJSONSource | undefined;
    if (lblSrc) {
      lblSrc.setData({
        type: "FeatureCollection",
        features:
          includeLabel && effectiveLabelCoord
            ? [
                {
                  type: "Feature",
                  properties: {},
                  geometry: { type: "Point", coordinates: effectiveLabelCoord },
                },
              ]
            : [],
      });
    }
  }, [
    mapReady,
    includeEntrance,
    entranceCoord,
    entranceName,
    includeLabel,
    effectiveLabelCoord,
  ]);

  const initialCenterRef = useRef<[number, number]>(settings.campus_default_view.center);
  const initialZoomRef = useRef<number>(settings.campus_default_view.zoom);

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

    map.on("error", (ev) => {
      if (disposed) return;
      const errEv = ev as { error?: Error; sourceId?: string };
      if (errEv.sourceId === "campus-satellite-tiles") {
        setImageryError(
          `Satellite tiles unreachable (${errEv.error?.message ?? "network error"}).`
        );
      }
    });

    map.on("load", () => {
      if (disposed) return;
      map.addSource("wizard-entrance-preview", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: "wizard-entrance-point",
        type: "circle",
        source: "wizard-entrance-preview",
        paint: {
          "circle-radius": 7,
          "circle-color": "#7c3aed",
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 2,
        },
      });

      map.addSource("wizard-label-preview", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: "wizard-label-point",
        type: "circle",
        source: "wizard-label-preview",
        paint: {
          "circle-radius": 6,
          "circle-color": "#f59e0b",
          "circle-stroke-color": "#0f172a",
          "circle-stroke-width": 2,
        },
      });

      const draw = new TerraDraw({
        adapter: new TerraDrawMapLibreGLAdapter({ map }),
        modes: [
          new TerraDrawRenderMode({ modeName: "render", styles: {} }),
          new TerraDrawSelectMode({
            flags: {
              polygon: {
                feature: {
                  draggable: true,
                  coordinates: { midpoints: true, draggable: true, deletable: true },
                },
              },
              rectangle: {
                feature: {
                  draggable: true,
                  coordinates: { midpoints: true, draggable: true, deletable: true },
                },
              },
            },
          }),
          new TerraDrawPolygonMode({
            validation: (feature, { updateType }) =>
              updateType === "finish" || updateType === "commit"
                ? ValidateNotSelfIntersecting(feature)
                : { valid: true },
          }),
          new TerraDrawRectangleMode(),
        ],
      });

      draw.start();
      draw.setMode("polygon");

      draw.on("finish", (id) => {
        if (disposed || !draw.hasFeature(id)) return;
        const feat = draw.getSnapshotFeature(id);
        if (!feat || isTerraDrawGuidanceFeature(feat)) return;
        // Keep a single clean building footprint in the wizard
        const allPrev = draw
          .getSnapshot()
          .filter((f) => !isTerraDrawGuidanceFeature(f) && String(f.id) !== String(id))
          .map((f) => f.id!)
          .filter(Boolean);
        if (allPrev.length > 0) {
          draw.removeFeatures(allPrev);
        }
        activeIdRef.current = String(id);
        setFootprintGeom(feat.geometry as GeoJsonGeometry);
        queueMicrotask(() => {
          if (disposed || drawRef.current !== draw || !draw.hasFeature(id)) return;
          draw.setMode("select");
          draw.selectFeature(id);
          setDrawMode("select");
        });
      });

      draw.on("change", (ids, type) => {
        if (disposed) return;
        if (type === "delete") {
          if (ids.map(String).includes(activeIdRef.current ?? "")) {
            activeIdRef.current = null;
            setFootprintGeom(null);
          }
          return;
        }
        for (const fid of ids) {
          if (!draw.hasFeature(fid)) continue;
          const feat = draw.getSnapshotFeature(fid);
          if (!feat || isTerraDrawGuidanceFeature(feat) || feat.properties?.currentlyDrawing) {
            continue;
          }
          activeIdRef.current = String(fid);
          setFootprintGeom(feat.geometry as GeoJsonGeometry);
          break;
        }
      });

      drawRef.current = draw;
      setMapReady(true);
    });

    map.on("click", (e) => {
      const lngLat: [number, number] = [
        Number(e.lngLat.lng.toFixed(7)),
        Number(e.lngLat.lat.toFixed(7)),
      ];
      if (clickActionRef.current === "entrance") {
        setIncludeEntrance(true);
        setEntranceCoord(lngLat);
        setClickAction("browse");
        setFeedback({
          kind: "ok",
          text: `Entrance positioned at [${lngLat[0]}, ${lngLat[1]}].`,
        });
        return;
      }
      if (clickActionRef.current === "label") {
        setIncludeLabel(true);
        setLabelCoord(lngLat);
        setClickAction("browse");
        setFeedback({
          kind: "ok",
          text: `Label positioned at [${lngLat[0]}, ${lngLat[1]}].`,
        });
        return;
      }

      if (drawRef.current && drawRef.current.getMode() !== "render") return;
      const hits = map.queryRenderedFeatures(e.point, {
        layers: [
          "buildings-matched-fill",
          "buildings-review-fill",
          "buildings-unidentified-fill",
        ].filter((l) => Boolean(map.getLayer(l))),
      });
      if (!hits.length) return;
      const p = hits[0].properties ?? {};
      const osmId = String(p.osm_id ?? "");
      const osmName = p.primary_building_name
        ? String(p.primary_building_name)
        : p.name
          ? String(p.name)
          : null;
      setOsmCandidate({
        osm_id: osmId,
        name: osmName,
        geometry: normalizeGeometryForTerraDraw(hits[0].geometry as unknown as GeoJsonGeometry),
      });
      setOsmSourceId(osmId);
      setName((prev) => prev || osmName || "");
    });

    mapRef.current = map;
    return () => {
      disposed = true;
      try {
        drawRef.current?.stop();
      } catch {
        // Ignore teardown
      }
      drawRef.current = null;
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

  const switchTool = useCallback((mode: "render" | "select" | "polygon" | "rectangle") => {
    setClickAction("browse");
    const draw = drawRef.current;
    if (draw) {
      safeSwitchTerraDrawMode(draw, mode, activeIdRef.current);
    }
    setDrawMode(mode);
  }, []);

  const cloneCandidateFootprint = () => {
    const draw = drawRef.current;
    if (!draw || !osmCandidate) return;
    const prev = activeIdRef.current;
    activeIdRef.current = null;
    safeClearTerraDraw(draw, prev);
    const id = String(draw.getFeatureId());
    const geom = normalizeGeometryForTerraDraw(osmCandidate.geometry);
    const res = draw.addFeatures([
      {
        id,
        type: "Feature",
        geometry: geom as unknown as GeoJSON.Polygon,
        properties: { mode: "polygon" },
      },
    ]);
    if (res?.some((r) => !r.valid) || !draw.hasFeature(id)) {
      setFeedback({
        kind: "err",
        text: "Could not load OSM reference geometry into canvas.",
      });
      return;
    }
    draw.setMode("select");
    draw.selectFeature(id);
    activeIdRef.current = id;
    setDrawMode("select");
    setFootprintGeom(geom);
    setOsmCandidate(null);
  };

  const addDraftDepartment = () => {
    const cleanId = draftDeptId.trim();
    const cleanName = draftDeptName.trim();
    if (!cleanId || !cleanName) return;
    if (newDepts.some((d) => d.department_id === cleanId)) return;
    setNewDepts((prev) => [
      ...prev,
      { department_id: cleanId, name: cleanName, dept_type: draftDeptType },
    ]);
    setDraftDeptId("");
    setDraftDeptName("");
  };

  const handleSaveWizard = async (mode: "DRAFT" | "SUBMIT_REVIEW" | "PUBLISH") => {
    if (!buildingId.trim() || !name.trim()) {
      setFeedback({
        kind: "err",
        text: "Building ID and Official Name are required before saving.",
      });
      setStep(1);
      return;
    }

    if (footprintGeom) {
      const check = validateOutdoorGeoJson(footprintGeom);
      if (!check.valid) {
        setFeedback({
          kind: "err",
          text: `Footprint geometry invalid: ${check.errors.join("; ")}`,
        });
        setStep(2);
        return;
      }
    }

    setBusy(true);
    setFeedback(null);
    const warnings: string[] = [];

    try {
      // 1. Save core building record
      const bRes = await fetch("/api/admin/buildings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          data: {
            building_id: buildingId.trim(),
            name: name.trim(),
            common_name: commonName.trim() || null,
            aliases: aliasesText
              .split(";")
              .map((s) => s.trim())
              .filter(Boolean),
            category: category.trim() || "Academic",
            description: description.trim() || null,
            floors_declared: floorsDeclared.trim() || null,
            floors_status: floorsDeclared.trim() ? "DECLARED_UNMAPPED" : "NOT_FOUND",
            verification_status: verificationStatus,
            osm_source_id: osmSourceId.trim() || null,
            osm_match_status: osmSourceId.trim() ? "matched_osm_candidate" : "unmatched",
            source_ids: sourceIdsText
              .split(/[;,]/)
              .map((s) => s.trim())
              .filter(Boolean),
            notes: notes.trim() || null,
            is_provisional: verificationStatus === "UNVERIFIED",
          },
        }),
      });
      const bJson = (await bRes.json()) as { error?: string };
      if (!bRes.ok) throw new Error(bJson.error ?? "Failed to create building.");

      // 2. Save optional footprint geometry
      if (footprintGeom) {
        const gRes = await fetch("/api/admin/geometries", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            scope: "outdoor",
            payload: {
              entity_type: "building",
              entity_id: buildingId.trim(),
              osm_id: osmSourceId.trim() || null,
              label: name.trim(),
              category: category.trim(),
              geometry: footprintGeom,
              mode,
            },
          }),
        });
        if (!gRes.ok) {
          const gJson = (await gRes.json().catch(() => ({}))) as { error?: string };
          warnings.push(`Footprint: ${gJson.error ?? "failed to save"}`);
        }
      }

      // 3. Link existing departments and create inline new departments
      for (const did of linkedDeptIds) {
        const existingDept = activeDepartments.find((d) => d.department_id === did);
        if (!existingDept) continue;
        const dRes = await fetch("/api/admin/entities", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            entityType: "department",
            mode,
            data: {
              ...existingDept,
              building_id: buildingId.trim(),
            },
          }),
        });
        if (!dRes.ok) warnings.push(`Department ${did} failed to link`);
      }

      for (const nd of newDepts) {
        const dRes = await fetch("/api/admin/entities", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            entityType: "department",
            mode,
            data: {
              department_id: nd.department_id,
              name: nd.name,
              dept_type: nd.dept_type,
              building_id: buildingId.trim(),
              verification_status: verificationStatus,
              source_ids: ["MANIT-ADMIN-WIZARD"],
            },
          }),
        });
        if (!dRes.ok) warnings.push(`New department ${nd.department_id} failed`);
      }

      // 4. Save optional main entrance
      if (includeEntrance && entranceCoord) {
        const entId = `${buildingId.trim()}-ENT-01`;
        const eRes = await fetch("/api/admin/entities", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            entityType: "entrance",
            mode,
            data: {
              entrance_id: entId,
              building_id: buildingId.trim(),
              name: entranceName.trim() || `${name.trim()} Entrance`,
              entrance_type: entranceType,
              is_accessible: entranceAccessible,
              coordinates: entranceCoord,
              verification_status: verificationStatus,
              source_ids: ["MANIT-ADMIN-WIZARD"],
            },
          }),
        });
        if (!eRes.ok) {
          const eJson = (await eRes.json().catch(() => ({}))) as { error?: string };
          warnings.push(`Entrance: ${eJson.error ?? "failed"}`);
        }
      }

      // 5. Save optional custom label
      if (includeLabel && effectiveLabelCoord) {
        const lRes = await fetch("/api/admin/labels", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode,
            data: {
              entity_type: "building",
              entity_id: buildingId.trim(),
              building_id: buildingId.trim(),
              coordinate_space: "geographic",
              lng: effectiveLabelCoord[0],
              lat: effectiveLabelCoord[1],
              label_text: (labelText.trim() || name.trim()),
              label_code: labelCode.trim() || buildingId.trim(),
              show_name: labelShowName,
              show_code: labelShowCode,
              font_size: labelFontSize,
              text_color: labelTextColor,
              bg_color: labelBgColor,
              outline_color: labelOutlineColor,
              priority: labelPriority,
              min_zoom: 14.5,
              max_zoom: 22,
              is_visible: true,
              verification_status: verificationStatus,
            },
          }),
        });
        if (!lRes.ok) {
          const lJson = (await lRes.json().catch(() => ({}))) as { error?: string };
          warnings.push(`Label: ${lJson.error ?? "failed"}`);
        }
      }

      if (warnings.length > 0) {
        setFeedback({
          kind: "err",
          text: `Building ${buildingId.trim()} created, with notices: ${warnings.join(" | ")}`,
        });
      } else {
        router.push(`/admin/buildings/${encodeURIComponent(buildingId.trim())}`);
        router.refresh();
      }
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to save building wizard.",
      });
    } finally {
      setBusy(false);
    }
  };

  const footprintMetrics = footprintGeom ? measureGeometry(footprintGeom) : null;

  return (
    <div className="flex h-[calc(100dvh-0px)] flex-col overflow-hidden md:flex-row">
      {/* Interactive Footprint, Entrance & Label Map */}
      <div className="relative min-h-[380px] flex-1 bg-slate-100">
        <div ref={mapContainerRef} className="h-full w-full" />

        <div className="pointer-events-none absolute top-3 right-3 left-3 z-20 flex flex-wrap items-start justify-between gap-2">
          <div className="pointer-events-auto flex flex-wrap items-center gap-1 rounded-2xl border border-slate-200 bg-white/95 p-1.5 shadow-lg">
            <Link
              href="/admin/buildings"
              className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back
            </Link>
            <span className="h-5 w-px bg-slate-200" />
            {(
              [
                ["render", "Browse OSM", Copy],
                ["polygon", "Draw Polygon", Hexagon],
                ["rectangle", "Rectangle", Square],
                ["select", "Edit Vertices", MousePointer2],
              ] as const
            ).map(([m, lbl, Icon]) => (
              <button
                key={m}
                type="button"
                onClick={() => switchTool(m)}
                className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold transition ${
                  clickAction === "browse" && drawMode === m
                    ? "bg-blue-600 text-white"
                    : "text-slate-700 hover:bg-slate-100"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">{lbl}</span>
              </button>
            ))}
            {footprintGeom && (
              <button
                type="button"
                onClick={() => {
                  safeClearTerraDraw(drawRef.current, activeIdRef.current);
                  activeIdRef.current = null;
                  setFootprintGeom(null);
                  setDrawMode("polygon");
                  drawRef.current?.setMode("polygon");
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2 py-1.5 text-xs font-semibold text-rose-700"
              >
                <Trash2 className="h-3.5 w-3.5" /> Clear Footprint
              </button>
            )}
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

      {/* Right Wizard Form Sidebar */}
      <aside className="flex w-full shrink-0 flex-col border-l border-slate-200 bg-white md:w-[440px]">
        <div className="border-b border-slate-200 px-4 py-3">
          <div className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-blue-600" />
            <div>
              <h1 className="text-sm font-bold text-slate-900">Create Building Wizard</h1>
              <p className="text-[11px] text-slate-500">
                Draw footprint, assign ID, departments, entrance &amp; custom label.
              </p>
            </div>
          </div>

          <div className="mt-2.5 grid grid-cols-4 gap-1 text-[11px] font-semibold">
            {(
              [
                [1, "1. Info"],
                [2, "2. Footprint"],
                [3, "3. Depts"],
                [4, "4. Entry/Label"],
              ] as const
            ).map(([num, title]) => (
              <button
                key={num}
                type="button"
                onClick={() => setStep(num)}
                className={`rounded-lg py-1.5 transition ${
                  step === num
                    ? "bg-blue-600 text-white shadow-xs"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {title}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 space-y-3.5 overflow-y-auto p-4 text-xs custom-scrollbar">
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

          {osmCandidate && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
              <div className="font-semibold text-amber-950">
                OSM Reference Selected: {osmCandidate.name ?? osmCandidate.osm_id}
              </div>
              <button
                type="button"
                onClick={cloneCandidateFootprint}
                className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-700"
              >
                <Copy className="h-3.5 w-3.5" />
                Clone Immutable OSM Footprint to Edit
              </button>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Building Code / ID *
                  </label>
                  <input
                    type="text"
                    value={buildingId}
                    onChange={(e) => setBuildingId(e.target.value)}
                    placeholder="MANIT-B55"
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Category *</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                  >
                    <option value="Academic">Academic</option>
                    <option value="Academic/Library">Academic/Library</option>
                    <option value="Administrative">Administrative</option>
                    <option value="Administrative/Academic">Administrative/Academic</option>
                    <option value="Hostel">Hostel</option>
                    <option value="Research">Research</option>
                    <option value="Sports">Sports</option>
                    <option value="Community">Community</option>
                    <option value="Facility">Facility</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">Official Name *</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (!labelText) setLabelText(e.target.value);
                  }}
                  placeholder="e.g. New Robotics & AI Research Centre"
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Common Name</label>
                  <input
                    type="text"
                    value={commonName}
                    onChange={(e) => setCommonName(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Declared Floors</label>
                  <input
                    type="text"
                    value={floorsDeclared}
                    onChange={(e) => setFloorsDeclared(e.target.value)}
                    placeholder="e.g. 3 (G+2)"
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Alternative Names / Aliases (semicolon separated)
                </label>
                <input
                  type="text"
                  value={aliasesText}
                  onChange={(e) => setAliasesText(e.target.value)}
                  placeholder="Robotics Block; AI Wing"
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Verification Status
                  </label>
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
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Source IDs</label>
                  <input
                    type="text"
                    value={sourceIdsText}
                    onChange={(e) => setSourceIdsText(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                  />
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
                <label className="mb-1 block font-semibold text-slate-700">Mapping Notes</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                />
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-3">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800">Footprint Status</span>
                  <Badge tone={footprintGeom ? "verified" : "neutral"}>
                    {footprintGeom ? footprintGeom.type : "Optional / Not Drawn"}
                  </Badge>
                </div>
                <p className="mt-1 text-[11px] text-slate-600">
                  Use Polygon or Rectangle in the map toolbar, or Browse OSM and click an
                  unidentified footprint to clone without modifying original OSM data.
                </p>
                {footprintMetrics && (
                  <div className="mt-2 grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-white p-2 font-mono text-[11px]">
                    <div>Area: {footprintMetrics.areaSqMeters.toFixed(1)} m²</div>
                    <div>Perimeter: {footprintMetrics.perimeterMeters.toFixed(1)} m</div>
                    <div className="col-span-2 text-slate-500">
                      Vertices: {footprintMetrics.vertexCount}
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Linked OSM Reference ID (Optional)
                </label>
                <input
                  type="text"
                  value={osmSourceId}
                  onChange={(e) => setOsmSourceId(e.target.value)}
                  placeholder="e.g. way/361405118"
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono"
                />
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-3">
              <div className="font-bold text-slate-800 flex items-center gap-1.5">
                <GraduationCap className="h-4 w-4 text-blue-600" />
                Assign Existing Departments
              </div>
              <div className="max-h-44 space-y-1 overflow-y-auto rounded-xl border border-slate-200 p-2 custom-scrollbar">
                {activeDepartments.map((d) => {
                  const checked = linkedDeptIds.includes(d.department_id);
                  return (
                    <label
                      key={d.department_id}
                      className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1 hover:bg-slate-50"
                    >
                      <span className="flex items-center gap-2 truncate">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setLinkedDeptIds((prev) =>
                              e.target.checked
                                ? [...prev, d.department_id]
                                : prev.filter((id) => id !== d.department_id)
                            )
                          }
                          className="accent-blue-600"
                        />
                        <span className="truncate font-medium text-slate-800">{d.name}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[10px] text-slate-400">
                        {d.building_id ?? "Unassigned"}
                      </span>
                    </label>
                  );
                })}
              </div>

              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="font-bold text-slate-800">Or Add New Department Inline</div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="Dept ID (DEPT-AI)"
                    value={draftDeptId}
                    onChange={(e) => setDraftDeptId(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono"
                  />
                  <select
                    value={draftDeptType}
                    onChange={(e) => setDraftDeptType(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1"
                  >
                    <option value="Academic">Academic</option>
                    <option value="Research">Research</option>
                    <option value="Administrative">Administrative</option>
                  </select>
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    placeholder="Department / Centre Name"
                    value={draftDeptName}
                    onChange={(e) => setDraftDeptName(e.target.value)}
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1"
                  />
                  <button
                    type="button"
                    onClick={addDraftDepartment}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 font-semibold text-white hover:bg-slate-800"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add
                  </button>
                </div>
                {newDepts.map((nd) => (
                  <div
                    key={nd.department_id}
                    className="flex items-center justify-between rounded-lg bg-white px-2.5 py-1.5 border border-slate-200"
                  >
                    <span>
                      <strong>{nd.department_id}</strong> — {nd.name} ({nd.dept_type})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setNewDepts((p) => p.filter((x) => x.department_id !== nd.department_id))
                      }
                      className="text-rose-600 hover:underline"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-3.5">
              {/* Entrance Location */}
              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <label className="flex cursor-pointer items-center justify-between font-bold text-slate-800">
                  <span className="inline-flex items-center gap-1.5">
                    <DoorOpen className="h-4 w-4 text-purple-600" />
                    Add Primary Entrance Location
                  </span>
                  <input
                    type="checkbox"
                    checked={includeEntrance}
                    onChange={(e) => setIncludeEntrance(e.target.checked)}
                    className="accent-purple-600"
                  />
                </label>

                {includeEntrance && (
                  <div className="space-y-2 pt-1">
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={entranceName}
                        onChange={(e) => setEntranceName(e.target.value)}
                        placeholder="Entrance Name"
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1"
                      />
                      <select
                        value={entranceType}
                        onChange={(e) => setEntranceType(e.target.value)}
                        className="rounded-lg border border-slate-300 bg-white px-2 py-1"
                      >
                        <option value="main">Main Entrance</option>
                        <option value="accessible">Accessible</option>
                        <option value="side">Side Entrance</option>
                      </select>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setClickAction("entrance");
                          switchTool("render");
                          setClickAction("entrance");
                        }}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-semibold ${
                          clickAction === "entrance"
                            ? "bg-purple-600 text-white"
                            : "border border-purple-300 bg-purple-50 text-purple-900"
                        }`}
                      >
                        <MapPin className="h-3.5 w-3.5" />
                        {clickAction === "entrance" ? "Click Map Now..." : "Pick Entrance on Map"}
                      </button>
                      <span className="font-mono text-[10px] text-slate-600">
                        {entranceCoord
                          ? `${entranceCoord[0].toFixed(5)}, ${entranceCoord[1].toFixed(5)}`
                          : "Not placed yet"}
                      </span>
                    </div>
                    <label className="flex cursor-pointer items-center gap-1.5 text-[11px]">
                      <input
                        type="checkbox"
                        checked={entranceAccessible}
                        onChange={(e) => setEntranceAccessible(e.target.checked)}
                        className="accent-purple-600"
                      />
                      Wheelchair Accessible
                    </label>
                  </div>
                )}
              </div>

              {/* Building Label */}
              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <label className="flex cursor-pointer items-center justify-between font-bold text-slate-800">
                  <span className="inline-flex items-center gap-1.5">
                    <Tag className="h-4 w-4 text-amber-600" />
                    Add Building Map Label
                  </span>
                  <input
                    type="checkbox"
                    checked={includeLabel}
                    onChange={(e) => setIncludeLabel(e.target.checked)}
                    className="accent-amber-600"
                  />
                </label>

                {includeLabel && (
                  <div className="space-y-2 pt-1">
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={labelText || name}
                        onChange={(e) => setLabelText(e.target.value)}
                        placeholder="Label Text"
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1"
                      />
                      <input
                        type="text"
                        value={labelCode || buildingId}
                        onChange={(e) => setLabelCode(e.target.value)}
                        placeholder="Short Code (B55)"
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-mono"
                      />
                    </div>
                    <div className="flex items-center gap-3 text-[11px]">
                      <label className="flex items-center gap-1">
                        <input
                          type="checkbox"
                          checked={labelShowName}
                          onChange={(e) => setLabelShowName(e.target.checked)}
                        />
                        Show Name
                      </label>
                      <label className="flex items-center gap-1">
                        <input
                          type="checkbox"
                          checked={labelShowCode}
                          onChange={(e) => setLabelShowCode(e.target.checked)}
                        />
                        Show Code
                      </label>
                    </div>
                    <div className="grid grid-cols-4 gap-2 text-[11px]">
                      <label>
                        Size
                        <input
                          type="number"
                          min={9}
                          max={24}
                          value={labelFontSize}
                          onChange={(e) => setLabelFontSize(Number(e.target.value) || 12)}
                          className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-0.5"
                        />
                      </label>
                      <label>
                        Priority
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={labelPriority}
                          onChange={(e) => setLabelPriority(Number(e.target.value) || 50)}
                          className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-0.5"
                        />
                      </label>
                      <label>
                        Text
                        <input
                          type="color"
                          value={labelTextColor}
                          onChange={(e) => setLabelTextColor(e.target.value)}
                          className="mt-0.5 h-6 w-full cursor-pointer rounded border border-slate-300"
                        />
                      </label>
                      <label>
                        Bg / Border
                        <div className="mt-0.5 flex gap-1">
                          <input
                            type="color"
                            value={labelBgColor}
                            onChange={(e) => setLabelBgColor(e.target.value)}
                            className="h-6 w-1/2 cursor-pointer rounded border border-slate-300"
                          />
                          <input
                            type="color"
                            value={labelOutlineColor}
                            onChange={(e) => setLabelOutlineColor(e.target.value)}
                            className="h-6 w-1/2 cursor-pointer rounded border border-slate-300"
                          />
                        </div>
                      </label>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          switchTool("render");
                          setClickAction("label");
                        }}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-semibold ${
                          clickAction === "label"
                            ? "bg-amber-600 text-white"
                            : "border border-amber-300 bg-amber-50 text-amber-900"
                        }`}
                      >
                        <Crosshair className="h-3.5 w-3.5" />
                        {clickAction === "label" ? "Click Map Now..." : "Reposition Label"}
                      </button>
                      <span className="font-mono text-[10px] text-slate-600">
                        {effectiveLabelCoord
                          ? `${effectiveLabelCoord[0].toFixed(5)}, ${effectiveLabelCoord[1].toFixed(5)}`
                          : "Draw footprint or pick point"}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Summary & Save Actions */}
        <div className="space-y-2 border-t border-slate-200 bg-slate-50 p-3">
          <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-slate-600">
            <span className="inline-flex items-center gap-1">
              <CheckCircle2
                className={`h-3 w-3 ${name && buildingId ? "text-emerald-600" : "text-slate-300"}`}
              />
              {buildingId || "ID"}
            </span>
            <span>{footprintGeom ? "Footprint ready" : "No footprint"}</span>
            <span>{linkedDeptIds.length + newDepts.length} dept(s)</span>
            <span>{includeEntrance && entranceCoord ? "Entrance set" : "No entrance"}</span>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy || !canEdit}
              onClick={() => void handleSaveWizard("DRAFT")}
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            >
              <Save className="h-3.5 w-3.5" /> Save Draft
            </button>
            <button
              type="button"
              disabled={busy || !canEdit}
              onClick={() => void handleSaveWizard("SUBMIT_REVIEW")}
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-amber-600 px-2.5 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-40"
            >
              <Send className="h-3.5 w-3.5" /> Review
            </button>
            {canPublish && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSaveWizard("PUBLISH")}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-emerald-600 px-2.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
              >
                <UploadCloud className="h-3.5 w-3.5" /> Publish
              </button>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
