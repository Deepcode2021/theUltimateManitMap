"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import maplibregl from "maplibre-gl";
import {
  TerraDraw,
  TerraDrawCircleMode,
  TerraDrawLineStringMode,
  TerraDrawPointMode,
  TerraDrawPolygonMode,
  TerraDrawRectangleMode,
  TerraDrawRenderMode,
  TerraDrawSelectMode,
  ValidateNotSelfIntersecting,
  type SnapToCustom,
} from "terra-draw";
import { TerraDrawMapLibreGLAdapter } from "terra-draw-maplibre-gl-adapter";
import {
  Copy,
  DoorOpen,
  Layers,
  Save,
  Send,
  Shield,
  Trash2,
  UploadCloud,
} from "lucide-react";
import type {
  AdminProfile,
  AdminVerificationStatus,
  GeoJsonGeometry,
  ManagedBuilding,
  ManagedEntrance,
  ManagedFloor,
  OutdoorGeometryRecord,
  SystemSettingsState,
} from "@/lib/admin/types";
import { hasAdminPermission } from "@/lib/admin/permissions";
import { validateOutdoorGeoJson } from "@/lib/admin/geometry";
import {
  getEditableTerraDrawSketches,
  isTerraDrawGuidanceFeature,
  normalizeGeometryForTerraDraw,
  safeClearTerraDraw,
  safeRemoveTerraDrawFeatures,
  safeSwitchTerraDrawMode,
} from "@/lib/admin/terra-draw-helpers";
import {
  DEFAULT_SNAP_CONFIG,
  computeGeometryBbox,
  deleteVertexFromGeometry,
  findClosestSnapHit,
  generateLocalGridGeoJson,
  insertVertexOnEdge,
  mergePolygons,
  rotateGeometryDegrees,
  scaleGeometry,
  splitPolygonByLine,
  translateGeometryMeters,
  updateVertexCoordinate,
  type LngLat,
  type SnapConfig,
  type SnapHit,
  type SnapTargetSource,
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
import { GisToolbar } from "./gis/GisToolbar";
import { GisTransformAndVertexPanel } from "./gis/GisTransformAndVertexPanel";
import { EntranceEditorSection } from "./gis/EntranceEditorSection";
import { GisStatusHud } from "./gis/GisStatusHud";
import type {
  CanvasSketchItem,
  EditorHistorySnapshot,
  EditorToolMode,
  EditorWorkflowMode,
} from "./gis/types";

interface AdminMapEditorProps {
  profile: AdminProfile;
  settings: SystemSettingsState;
  buildings: ManagedBuilding[];
  outdoorGeometries: OutdoorGeometryRecord[];
  entrances?: ManagedEntrance[];
  floors?: ManagedFloor[];
  initialBuildingId?: string;
}

interface StaticSnapEntry {
  source: SnapTargetSource;
  bbox: [number, number, number, number];
}

function isEditableDrawSketchMode(mode: string): EditorToolMode {
  if (
    mode === "polygon" ||
    mode === "rectangle" ||
    mode === "circle" ||
    mode === "linestring" ||
    mode === "point"
  ) {
    return mode;
  }
  return "polygon";
}

function modeForGeometryType(geom: GeoJsonGeometry): "polygon" | "linestring" | "point" {
  if (geom.type === "LineString") return "linestring";
  if (geom.type === "Point") return "point";
  return "polygon";
}

function sketchesSignature(sketches: CanvasSketchItem[]): string {
  return JSON.stringify(
    sketches.map((s) => ({ mode: s.mode, geometry: s.geometry }))
  );
}

function pointNearSketch(sketch: CanvasSketchItem, cursor: LngLat): boolean {
  const bbox = computeGeometryBbox([sketch.geometry]);
  if (!bbox) return false;
  const pad = 0.00012; // ~12m tolerance for click selection
  return (
    cursor[0] >= bbox[0] - pad &&
    cursor[0] <= bbox[2] + pad &&
    cursor[1] >= bbox[1] - pad &&
    cursor[1] <= bbox[3] + pad
  );
}

export function AdminMapEditor({
  profile,
  settings,
  buildings,
  outdoorGeometries,
  entrances = [],
  floors = [],
  initialBuildingId,
}: AdminMapEditorProps) {
  const router = useRouter();
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const drawRef = useRef<TerraDraw | null>(null);
  const activeFeatureIdRef = useRef<string | null>(null);
  const selectedIdsRef = useRef<string[]>([]);
  const programmaticDrawDepthRef = useRef(0);

  // Editor & workflow states
  const [sidebarTab, setSidebarTab] = useState<"geometry" | "entrances">("geometry");
  const [toolMode, setToolMode] = useState<EditorToolMode>("render");
  const [workflowMode, setWorkflowMode] = useState<EditorWorkflowMode>("draw");
  const workflowModeRef = useRef<EditorWorkflowMode>("draw");
  const splitTargetIdRef = useRef<string | null>(null);

  const [mapReady, setMapReady] = useState(false);
  const [activeFeatureId, setActiveFeatureId] = useState<string | null>(null);
  const [activeGeom, setActiveGeom] = useState<GeoJsonGeometry | null>(null);
  const [canvasSketches, setCanvasSketches] = useState<CanvasSketchItem[]>([]);
  const canvasSketchesRef = useRef<CanvasSketchItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmArchiveGeomId, setConfirmArchiveGeomId] = useState<string | null>(null);
  const [selectedOsmSource, setSelectedOsmSource] = useState<{
    osm_id: string;
    name: string | null;
    geometry: GeoJsonGeometry;
  } | null>(null);

  // Snapping & Grid state
  const [snapConfig, setSnapConfig] = useState<SnapConfig>(DEFAULT_SNAP_CONFIG);
  const snapConfigRef = useRef<SnapConfig>(DEFAULT_SNAP_CONFIG);
  const [showGrid, setShowGrid] = useState(false);
  const [snapPanelOpen, setSnapPanelOpen] = useState(false);
  const [lastSnapHit, setLastSnapHit] = useState<SnapHit | null>(null);
  const lastSnapHitRef = useRef<SnapHit | null>(null);
  const staticSnapRef = useRef<StaticSnapEntry[]>([]);

  // Basemap (Standard / Satellite / Hybrid) state
  const satelliteProvider = useMemo(() => resolveSatelliteProviderConfig(), []);
  const [basemapMode, setBasemapMode] = useState<BasemapMode>("standard");
  const [satelliteOpacity, setSatelliteOpacity] = useState(0.92);
  const [basemapOverlays, setBasemapOverlays] = useState<BasemapOverlayState>(
    DEFAULT_BASEMAP_OVERLAYS
  );
  const [imageryError, setImageryError] = useState<string | null>(null);
  const [adminLabelNodes, setAdminLabelNodes] = useState<
    Array<{ id: string; name: string; coord: LngLat }>
  >([]);
  const adminLabelMarkersRef = useRef<maplibregl.Marker[]>([]);

  // Measurements & Clipboard state
  const [measurementGeom, setMeasurementGeom] = useState<GeoJsonGeometry | null>(null);
  const [liveMeasureGeom, setLiveMeasureGeom] = useState<GeoJsonGeometry | null>(null);
  const [clipboardGeoms, setClipboardGeoms] = useState<
    Array<{ geometry: GeoJsonGeometry; mode: string }>
  >([]);

  // Undo / Redo session stacks
  const undoStackRef = useRef<EditorHistorySnapshot[]>([]);
  const redoStackRef = useRef<EditorHistorySnapshot[]>([]);
  const preDragSnapRef = useRef<EditorHistorySnapshot | null>(null);
  const lastStableSnapRef = useRef<EditorHistorySnapshot>({
    sketches: [],
    activeId: null,
    selectedIds: [],
    label: "Initial",
  });
  const [undoCount, setUndoCount] = useState(0);
  const [redoCount, setRedoCount] = useState(0);

  // Entrance picker bridge state
  const [pickedEntranceCoord, setPickedEntranceCoord] = useState<[number, number] | null>(null);
  const [clickedEntranceId, setClickedEntranceId] = useState<string | null>(null);

  // Editable property panel state
  const [entityType, setEntityType] =
    useState<OutdoorGeometryRecord["entity_type"]>("building");
  const [linkedBuildingId, setLinkedBuildingId] = useState<string>(initialBuildingId ?? "");
  const [label, setLabel] = useState("");
  const [category, setCategory] = useState("Academic");
  const [sourceGeomId, setSourceGeomId] = useState<string | null>(null);
  const [existingAppGeomId, setExistingAppGeomId] = useState<string | undefined>(undefined);

  // Linked building quick-edit fields
  const [bldName, setBldName] = useState("");
  const [bldCommonName, setBldCommonName] = useState("");
  const [bldFloors, setBldFloors] = useState("");
  const [bldVerif, setBldVerif] = useState<AdminVerificationStatus>("UNVERIFIED");
  const [bldNotes, setBldNotes] = useState("");

  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const canPublish = hasAdminPermission(profile, "publish_direct", settings);
  const canEditGeom = hasAdminPermission(profile, "edit_geometry", settings);
  const canArchiveGeom = hasAdminPermission(profile, "archive_restore", settings);

  // Keep refs in sync with React state cleanly
  useEffect(() => {
    workflowModeRef.current = workflowMode;
  }, [workflowMode]);

  useEffect(() => {
    snapConfigRef.current = snapConfig;
  }, [snapConfig]);

  useEffect(() => {
    selectedIdsRef.current = selectedIds;
  }, [selectedIds]);

  useEffect(() => {
    canvasSketchesRef.current = canvasSketches;
  }, [canvasSketches]);

  const withProgrammaticDraw = useCallback(<T,>(fn: () => T): T => {
    programmaticDrawDepthRef.current += 1;
    try {
      return fn();
    } finally {
      programmaticDrawDepthRef.current -= 1;
    }
  }, []);

  const appManagedFeaturesRef = useRef<OutdoorGeometryRecord[]>([]);
  const appManagedFeatures = useMemo(
    () =>
      outdoorGeometries.filter(
        (g) => g.origin_kind !== "osm_original" && !g.archived_at
      ),
    [outdoorGeometries]
  );

  useEffect(() => {
    appManagedFeaturesRef.current = appManagedFeatures;
  }, [appManagedFeatures]);

  const activeEntrances = useMemo(
    () => entrances.filter((e) => !e.archived_at),
    [entrances]
  );

  useEffect(() => {
    activeFeatureIdRef.current = activeFeatureId;
  }, [activeFeatureId]);

  const selectedBuilding = useMemo(
    () => buildings.find((b) => b.building_id === linkedBuildingId) ?? null,
    [buildings, linkedBuildingId]
  );

  useEffect(() => {
    if (!selectedBuilding) return;
    setBldName(selectedBuilding.name);
    setBldCommonName(selectedBuilding.common_name ?? "");
    setBldFloors(selectedBuilding.floors_declared ?? "");
    setBldVerif(selectedBuilding.verification_status);
    setBldNotes(selectedBuilding.notes ?? "");
    if (!existingAppGeomId && selectedBuilding.category) {
      setCategory(selectedBuilding.category);
    }
    setLabel((prev) => prev || selectedBuilding.name);
  }, [selectedBuilding, existingAppGeomId]);

  // Preload static OSM GeoJSON layers for snapping (with precomputed bboxes)
  useEffect(() => {
    const controller = new AbortController();
    const loadGeoJsonTargets = async () => {
      const files: Array<{ url: string; kind: SnapTargetSource["kind"] }> = [
        { url: "/geojson/buildings.geojson", kind: "building" },
        { url: "/geojson/roads.geojson", kind: "road" },
        { url: "/geojson/walking-paths.geojson", kind: "path" },
      ];
      const loaded: StaticSnapEntry[] = [];
      for (const item of files) {
        try {
          const res = await fetch(item.url, { signal: controller.signal });
          if (!res.ok) continue;
          const fc = (await res.json()) as {
            features?: Array<{ id?: string | number; properties?: Record<string, unknown>; geometry?: GeoJsonGeometry }>;
          };
          for (let i = 0; i < (fc.features ?? []).length; i += 1) {
            const f = fc.features![i];
            if (!f.geometry) continue;
            const bbox = computeGeometryBbox([f.geometry]);
            if (!bbox) continue;
            loaded.push({
              bbox,
              source: {
                id: String(f.properties?.osm_id ?? f.id ?? `${item.kind}-${i}`),
                kind: item.kind,
                geometry: f.geometry,
              },
            });
          }
        } catch {
          // Ignore abort or missing optional layer
        }
      }
      if (!controller.signal.aborted) {
        staticSnapRef.current = loaded;
        // Extract non-interactive centroid labels for matched OSM/MANIT buildings
        const bldLabels: Array<{ id: string; name: string; coord: LngLat }> = [];
        for (const entry of loaded) {
          if (entry.source.kind !== "building") continue;
          const bId = entry.source.id;
          const matchBld = buildings.find(
            (b) => b.osm_source_id === bId && !b.archived_at
          );
          if (!matchBld) continue;
          const [minX, minY, maxX, maxY] = entry.bbox;
          bldLabels.push({
            id: matchBld.building_id,
            name: matchBld.common_name ?? matchBld.name,
            coord: [(minX + maxX) / 2, (minY + maxY) / 2],
          });
        }
        setAdminLabelNodes(bldLabels);
      }
    };
    void loadGeoJsonTargets();
    return () => controller.abort();
  }, []);

  const syncSketchesFromDraw = useCallback((draw: TerraDraw | null | undefined) => {
    const list: CanvasSketchItem[] = getEditableTerraDrawSketches(draw).map((f) => ({
      id: String(f.id),
      geometry: f.geometry as GeoJsonGeometry,
      mode: String(f.properties?.mode ?? f.geometry?.type ?? "sketch"),
    }));
    canvasSketchesRef.current = list;
    setCanvasSketches(list);
    return list;
  }, []);

  // Capture & Undo/Redo helpers
  const captureCurrentSnapshot = useCallback((snapLabel: string): EditorHistorySnapshot => {
    return {
      sketches: structuredClone(canvasSketchesRef.current),
      activeId: activeFeatureIdRef.current,
      selectedIds: [...selectedIdsRef.current],
      label: snapLabel,
    };
  }, []);

  const pushUndoSnapshot = useCallback((snap: EditorHistorySnapshot) => {
    const top = undoStackRef.current[undoStackRef.current.length - 1];
    if (top && sketchesSignature(top.sketches) === sketchesSignature(snap.sketches)) {
      return;
    }
    undoStackRef.current.push(structuredClone(snap));
    if (undoStackRef.current.length > 50) {
      undoStackRef.current.shift();
    }
    redoStackRef.current = [];
    setUndoCount(undoStackRef.current.length);
    setRedoCount(0);
  }, []);

  const syncLastStableSnapshot = useCallback(
    (snapLabel = "Sync") => {
      lastStableSnapRef.current = captureCurrentSnapshot(snapLabel);
    },
    [captureCurrentSnapshot]
  );

  // Live Snap callback invoked synchronously by Terra Draw during draw/vertex drag
  const snapHandlerRef = useRef<SnapToCustom>(() => undefined);
  snapHandlerRef.current = (event, context) => {
    const map = mapRef.current;
    const cfg = snapConfigRef.current;
    if (!map || !cfg.enabled) {
      if (lastSnapHitRef.current) {
        lastSnapHitRef.current = null;
        setLastSnapHit(null);
      }
      const src = map?.getSource("admin-snap-indicator") as maplibregl.GeoJSONSource | undefined;
      src?.setData({ type: "FeatureCollection", features: [] });
      return undefined;
    }

    const cursor: LngLat = [event.lng, event.lat];
    const searchDegPad = 0.0005;
    const targets: SnapTargetSource[] = [];

    if (cfg.snapToCanvas) {
      const curId = context?.currentId !== undefined ? String(context.currentId) : null;
      for (const sk of canvasSketchesRef.current) {
        if (curId && sk.id === curId) continue;
        targets.push({ id: sk.id, kind: "canvas", geometry: sk.geometry });
      }
    }

    for (const g of appManagedFeaturesRef.current) {
      if (g.archived_at) continue;
      const k: SnapTargetSource["kind"] =
        g.entity_type === "road"
          ? "road"
          : g.entity_type === "path"
            ? "path"
            : "building";
      targets.push({ id: g.geometry_id, kind: k, geometry: g.geometry });
    }

    for (const entry of staticSnapRef.current) {
      if (entry.source.kind === "building" && !cfg.snapToBuildings) continue;
      if ((entry.source.kind === "road" || entry.source.kind === "path") && !cfg.snapToRoads) {
        continue;
      }
      const [minX, minY, maxX, maxY] = entry.bbox;
      if (
        cursor[0] >= minX - searchDegPad &&
        cursor[0] <= maxX + searchDegPad &&
        cursor[1] >= minY - searchDegPad &&
        cursor[1] <= maxY + searchDegPad
      ) {
        targets.push(entry.source);
      }
    }

    const hit = findClosestSnapHit(cursor, targets, cfg, (lng, lat) =>
      map.project([lng, lat])
    );

    const prevHit = lastSnapHitRef.current;
    const changed =
      Boolean(hit) !== Boolean(prevHit) ||
      (hit &&
        prevHit &&
        (hit.kind !== prevHit.kind ||
          hit.sourceKind !== prevHit.sourceKind ||
          hit.coordinate[0] !== prevHit.coordinate[0] ||
          hit.coordinate[1] !== prevHit.coordinate[1]));

    if (changed) {
      lastSnapHitRef.current = hit;
      setLastSnapHit(hit);
      const src = map.getSource("admin-snap-indicator") as maplibregl.GeoJSONSource | undefined;
      if (src) {
        src.setData({
          type: "FeatureCollection",
          features: hit
            ? [
                {
                  type: "Feature",
                  properties: { kind: hit.kind },
                  geometry: { type: "Point", coordinates: hit.coordinate },
                },
              ]
            : [],
        });
      }
    }

    return hit ? hit.coordinate : undefined;
  };

  // Load arbitrary GeoJSON features onto Terra Draw cleanly inside withProgrammaticDraw
  const replaceCanvasWithSketches = useCallback(
    (
      nextSketches: Array<{ id?: string; geometry: GeoJsonGeometry; mode?: string }>,
      selectPrimaryId: string | null,
      selectedList?: string[]
    ): string[] => {
      const draw = drawRef.current;
      if (!draw) return [];

      const prevActive = activeFeatureIdRef.current;
      activeFeatureIdRef.current = null;
      const createdIds: string[] = [];
      let resolvedPrimary: string | null = null;

      let addFailedReasons: string[] = [];

      withProgrammaticDraw(() => {
        safeClearTerraDraw(draw, prevActive);
        if (nextSketches.length > 0) {
          const featuresToAdd = nextSketches.map((sk) => {
            const id = String(draw.getFeatureId());
            createdIds.push(id);
            if (sk.id && sk.id === selectPrimaryId) {
              resolvedPrimary = id;
            }
            const geom = normalizeGeometryForTerraDraw(sk.geometry);
            const mode = sk.mode ?? modeForGeometryType(geom);
            return {
              id,
              type: "Feature" as const,
              geometry: geom as unknown as GeoJSON.Polygon | GeoJSON.LineString | GeoJSON.Point,
              properties: { mode },
            };
          });
          const addResults = draw.addFeatures(featuresToAdd) ?? [];
          addFailedReasons = addResults
            .filter((r) => !r.valid)
            .map((r) => r.reason ?? "Rejected by Terra Draw geometry validator");

          const verifiedIds = createdIds.filter((id) => draw.hasFeature(id));
          createdIds.length = 0;
          createdIds.push(...verifiedIds);

          const targetSelectId =
            resolvedPrimary && draw.hasFeature(resolvedPrimary)
              ? resolvedPrimary
              : verifiedIds[0] ?? null;
          if (targetSelectId && draw.hasFeature(targetSelectId)) {
            draw.setMode("select");
            draw.selectFeature(targetSelectId);
            resolvedPrimary = targetSelectId;
          } else {
            resolvedPrimary = null;
            draw.setMode("render");
          }
        } else {
          draw.setMode("render");
        }
      });

      if (addFailedReasons.length > 0 && createdIds.length === 0) {
        setStatusMsg({
          kind: "err",
          text: `Unable to load geometry into canvas editor: ${addFailedReasons.join("; ")}`,
        });
      }

      const synced = syncSketchesFromDraw(draw);
      const nextActive = resolvedPrimary ? synced.find((s) => s.id === resolvedPrimary) ?? null : null;

      activeFeatureIdRef.current = nextActive?.id ?? null;
      setActiveFeatureId(nextActive?.id ?? null);
      setActiveGeom(nextActive?.geometry ?? null);
      setToolMode(nextActive ? "select" : "render");

      const nextSelIds =
        selectedList && selectedList.length > 0
          ? selectedList
              .map((orig) => {
                const idx = nextSketches.findIndex((sk) => sk.id === orig);
                return idx >= 0 ? createdIds[idx] : null;
              })
              .filter((id): id is string => Boolean(id))
          : nextActive
            ? [nextActive.id]
            : [];
      setSelectedIds(nextSelIds);
      return createdIds;
    },
    [syncSketchesFromDraw, withProgrammaticDraw]
  );

  // Refs for stable callbacks inside MapLibre/Terra Draw mount effect
  const replaceCanvasRef = useRef(replaceCanvasWithSketches);
  replaceCanvasRef.current = replaceCanvasWithSketches;
  const pushUndoRef = useRef(pushUndoSnapshot);
  pushUndoRef.current = pushUndoSnapshot;
  const syncLastStableRef = useRef(syncLastStableSnapshot);
  syncLastStableRef.current = syncLastStableSnapshot;

  const loadGeoJsonIntoTerraDraw = useCallback(
    (geom: GeoJsonGeometry): string | null => {
      const draw = drawRef.current;
      if (!draw) return null;
      pushUndoSnapshot(captureCurrentSnapshot("Before load geometry"));

      // Expand MultiPolygon cleanly into N linked Polygon sketches on Terra Draw
      const parts: GeoJsonGeometry[] =
        geom.type === "MultiPolygon"
          ? (geom.coordinates as LngLat[][][]).map((rings) => ({
              type: "Polygon",
              coordinates: rings,
            }))
          : [geom];

      const items = parts.map((p, idx) => ({
        id: `part-${idx}`,
        geometry: p,
        mode: modeForGeometryType(p),
      }));

      const ids = replaceCanvasWithSketches(
        items,
        "part-0",
        items.length > 1 ? items.map((i) => i.id) : ["part-0"]
      );
      syncLastStableSnapshot("Loaded geometry");
      return ids[0] ?? null;
    },
    [captureCurrentSnapshot, pushUndoSnapshot, replaceCanvasWithSketches, syncLastStableSnapshot]
  );

  const loadAppGeomIntoDraw = useCallback(
    (rec: OutdoorGeometryRecord) => {
      if (!canEditGeom) {
        setStatusMsg({
          kind: "err",
          text: "Current role has read-only access to geometries.",
        });
        return;
      }
      const newId = loadGeoJsonIntoTerraDraw(rec.geometry);
      if (!newId) return;
      setSidebarTab("geometry");
      setWorkflowMode("draw");
      setSelectedOsmSource(null);
      setEntityType(rec.entity_type);
      setLinkedBuildingId(rec.entity_id ?? "");
      setLabel(rec.label ?? "");
      setCategory(rec.category ?? "Academic");
      setExistingAppGeomId(rec.geometry_id);
      setSourceGeomId(rec.source_geometry_id ?? null);
      setStatusMsg({
        kind: "ok",
        text: `Loaded ${rec.label ?? rec.geometry_id} (${rec.publish_status}) into editor.`,
      });
    },
    [canEditGeom, loadGeoJsonIntoTerraDraw]
  );
  const loadAppGeomRef = useRef(loadAppGeomIntoDraw);
  loadAppGeomRef.current = loadAppGeomIntoDraw;

  // Focus camera on initialBuildingId when navigated from Building Workspace
  const initialFocusDoneRef = useRef(false);
  useEffect(() => {
    if (!mapReady || !initialBuildingId || initialFocusDoneRef.current) return;
    initialFocusDoneRef.current = true;
    const matchGeom = outdoorGeometries.find(
      (g) => g.entity_id === initialBuildingId && !g.archived_at
    );
    if (!matchGeom) return;
    const bbox = computeGeometryBbox([matchGeom.geometry]);
    if (bbox && mapRef.current) {
      mapRef.current.fitBounds(
        [
          [bbox[0], bbox[1]],
          [bbox[2], bbox[3]],
        ],
        { padding: 90, maxZoom: 18.5, duration: 500 }
      );
    }
  }, [mapReady, initialBuildingId, outdoorGeometries]);

  const initialCenterRef = useRef<[number, number]>(settings.campus_default_view.center);
  const initialZoomRef = useRef<number>(settings.campus_default_view.zoom);

  // Initialize MapLibre + Terra Draw once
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
          `Satellite imagery tiles unavailable (${errEv.error?.message ?? "network error"}). GIS overlays & editing remain active.`
        );
      } else if (errEv.sourceId === "osm-raster-tiles" || errEv.sourceId === "app-published-geometries") {
        setStatusMsg({
          kind: "err",
          text: `Map layer notice (${errEv.sourceId}): ${errEv.error?.message ?? "Overlay unavailable."}`,
        });
      }
    });

    map.on("load", () => {
      if (disposed) return;

      // 1. Metric grid overlay layer
      map.addSource("admin-grid-overlay", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: "admin-grid-lines",
        type: "line",
        source: "admin-grid-overlay",
        layout: { visibility: "none" },
        paint: {
          "line-color": "#0284c7",
          "line-opacity": 0.25,
          "line-width": 1,
        },
      });

      // 2. Application-managed GeoJSON overlay (separate from osm_original)
      map.addSource("admin-app-geometries", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: "admin-app-polygons",
        type: "fill",
        source: "admin-app-geometries",
        filter: ["==", ["geometry-type"], "Polygon"],
        paint: {
          "fill-color": [
            "match",
            ["get", "origin_kind"],
            "confirmed_manit",
            "#10b981",
            "published_app",
            "#0284c7",
            "#f59e0b",
          ],
          "fill-opacity": 0.45,
        },
      });
      map.addLayer({
        id: "admin-app-polygon-lines",
        type: "line",
        source: "admin-app-geometries",
        filter: ["==", ["geometry-type"], "Polygon"],
        paint: { "line-color": "#b45309", "line-width": 2.2 },
      });
      map.addLayer({
        id: "admin-app-lines",
        type: "line",
        source: "admin-app-geometries",
        filter: ["==", ["geometry-type"], "LineString"],
        paint: { "line-color": "#0f766e", "line-width": 3 },
      });
      map.addLayer({
        id: "admin-app-points",
        type: "circle",
        source: "admin-app-geometries",
        filter: ["==", ["geometry-type"], "Point"],
        paint: {
          "circle-radius": 6.5,
          "circle-color": "#059669",
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 2,
        },
      });

      // 3. Dedicated Campus Entrances layer
      map.addSource("admin-entrances", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: "admin-entrances-points",
        type: "circle",
        source: "admin-entrances",
        paint: {
          "circle-radius": 6,
          "circle-color": [
            "case",
            ["get", "is_accessible"],
            "#7c3aed",
            "#0d9488",
          ],
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 2,
        },
      });

      // 4. Multi-selection highlight overlay
      map.addSource("admin-multisel-highlight", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: "admin-multisel-fill",
        type: "fill",
        source: "admin-multisel-highlight",
        filter: ["==", ["geometry-type"], "Polygon"],
        paint: { "fill-color": "#4f46e5", "fill-opacity": 0.18 },
      });
      map.addLayer({
        id: "admin-multisel-line",
        type: "line",
        source: "admin-multisel-highlight",
        paint: {
          "line-color": "#4f46e5",
          "line-width": 2.5,
          "line-dasharray": [2, 2],
        },
      });

      // 5. Ephemeral Measurement overlay
      map.addSource("admin-measure-overlay", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: "admin-measure-fill",
        type: "fill",
        source: "admin-measure-overlay",
        filter: ["==", ["geometry-type"], "Polygon"],
        paint: { "fill-color": "#06b6d4", "fill-opacity": 0.2 },
      });
      map.addLayer({
        id: "admin-measure-line",
        type: "line",
        source: "admin-measure-overlay",
        paint: {
          "line-color": "#0891b2",
          "line-width": 2.8,
          "line-dasharray": [3, 2],
        },
      });

      // 6. Live Snap crosshair ring
      map.addSource("admin-snap-indicator", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: "admin-snap-ring",
        type: "circle",
        source: "admin-snap-indicator",
        paint: {
          "circle-radius": 8,
          "circle-color": "rgba(16, 185, 129, 0.22)",
          "circle-stroke-color": "#059669",
          "circle-stroke-width": 2.5,
        },
      });

      const snapToCustomFn: SnapToCustom = (event, context) =>
        snapHandlerRef.current(event, context);

      const selectFlagsCommon = {
        feature: {
          draggable: true,
          rotateable: true,
          scaleable: true,
          coordinates: {
            midpoints: true,
            draggable: true,
            deletable: true,
            snappable: { toCustom: snapToCustomFn },
          },
        },
      };

      const draw = new TerraDraw({
        adapter: new TerraDrawMapLibreGLAdapter({ map }),
        modes: [
          new TerraDrawRenderMode({ modeName: "render", styles: {} }),
          new TerraDrawSelectMode({
            flags: {
              polygon: selectFlagsCommon,
              rectangle: selectFlagsCommon,
              circle: selectFlagsCommon,
              linestring: {
                feature: {
                  draggable: true,
                  rotateable: true,
                  scaleable: true,
                  coordinates: {
                    midpoints: true,
                    draggable: true,
                    deletable: true,
                    snappable: { toCustom: snapToCustomFn },
                  },
                },
              },
              point: { feature: { draggable: true } },
            },
          }),
          new TerraDrawPolygonMode({
            snapping: { toCustom: snapToCustomFn },
            validation: (feature, { updateType }) => {
              if (updateType === "finish" || updateType === "commit") {
                return ValidateNotSelfIntersecting(feature);
              }
              return { valid: true };
            },
          }),
          new TerraDrawRectangleMode(),
          new TerraDrawCircleMode({
            snapping: { toCustom: snapToCustomFn },
          }),
          new TerraDrawLineStringMode({
            snapping: { toCustom: snapToCustomFn },
          }),
          new TerraDrawPointMode({
            snapping: { toCustom: snapToCustomFn },
          }),
        ],
      });

      draw.start();
      draw.setMode("render");

      draw.on("finish", (id) => {
        if (disposed || !draw.hasFeature(id)) return;
        const feat = draw.getSnapshotFeature(id);
        if (!feat || isTerraDrawGuidanceFeature(feat)) return;
        const sid = String(id);
        const geom = feat.geometry as GeoJsonGeometry;
        const wf = workflowModeRef.current;

        // Workflow A: Ephemeral Distance or Area measurement
        if (wf === "measure-distance" || wf === "measure-area") {
          setMeasurementGeom(geom);
          setLiveMeasureGeom(null);
          setWorkflowMode("draw");
          queueMicrotask(() => {
            if (disposed || drawRef.current !== draw) return;
            withProgrammaticDraw(() => {
              safeRemoveTerraDrawFeatures(draw, [sid], activeFeatureIdRef.current);
              safeSwitchTerraDrawMode(draw, "render", activeFeatureIdRef.current);
            });
            syncSketchesFromDraw(draw);
            setToolMode("render");
          });
          return;
        }

        // Workflow B: Split target polygon using finished cut LineString
        if (wf === "split") {
          const targetId = splitTargetIdRef.current;
          const targetSketch = canvasSketchesRef.current.find((s) => s.id === targetId);
          setWorkflowMode("draw");
          splitTargetIdRef.current = null;

          queueMicrotask(() => {
            if (disposed || drawRef.current !== draw) return;
            withProgrammaticDraw(() => {
              safeRemoveTerraDrawFeatures(draw, [sid], null);
            });
            syncSketchesFromDraw(draw);

            if (!targetSketch) {
              withProgrammaticDraw(() => safeSwitchTerraDrawMode(draw, "render", null));
              setToolMode("render");
              setStatusMsg({ kind: "err", text: "Target polygon for split was removed." });
              return;
            }

            const splitRes = splitPolygonByLine(targetSketch.geometry, geom);
            if (!splitRes.ok) {
              withProgrammaticDraw(() => {
                draw.setMode("select");
                if (draw.hasFeature(targetSketch.id)) draw.selectFeature(targetSketch.id);
              });
              activeFeatureIdRef.current = targetSketch.id;
              setActiveFeatureId(targetSketch.id);
              setActiveGeom(targetSketch.geometry);
              setSelectedIds([targetSketch.id]);
              setToolMode("select");
              setStatusMsg({ kind: "err", text: splitRes.error });
              return;
            }

            pushUndoRef.current(lastStableSnapRef.current);
            const remaining = canvasSketchesRef.current.filter(
              (s) => s.id !== targetSketch.id
            );
            const nextItems = [
              ...remaining.map((r) => ({ id: r.id, geometry: r.geometry, mode: r.mode })),
              { id: "split-a", geometry: splitRes.polygons[0], mode: "polygon" },
              { id: "split-b", geometry: splitRes.polygons[1], mode: "polygon" },
            ];
            replaceCanvasRef.current(nextItems, "split-a", ["split-a"]);
            syncLastStableRef.current("Split Polygon");
            setStatusMsg({
              kind: "ok",
              text: "Split polygon cleanly into 2 valid parts.",
            });
          });
          return;
        }

        // Standard draw finish -> push pre-draw undo snapshot & switch to Select mode
        pushUndoRef.current(lastStableSnapRef.current);
        activeFeatureIdRef.current = sid;
        setActiveFeatureId(sid);
        setActiveGeom(geom);
        setSelectedIds([sid]);
        setSelectedOsmSource(null);
        syncSketchesFromDraw(draw);
        syncLastStableRef.current("Finished Draw");

        queueMicrotask(() => {
          if (disposed || drawRef.current !== draw || !draw.hasFeature(id)) return;
          withProgrammaticDraw(() => {
            try {
              draw.setMode("select");
              if (draw.hasFeature(id)) {
                draw.selectFeature(id);
              }
              setToolMode("select");
            } catch {
              try {
                draw.setMode("render");
              } catch {
                // Ignore teardown error
              }
              setToolMode("render");
            }
          });
        });
      });

      draw.on("select", (id) => {
        if (disposed || !draw.hasFeature(id)) return;
        const feat = draw.getSnapshotFeature(id);
        if (!feat || isTerraDrawGuidanceFeature(feat)) return;
        const sid = String(id);
        activeFeatureIdRef.current = sid;
        setActiveFeatureId(sid);
        setActiveGeom(feat.geometry as GeoJsonGeometry);
        setSelectedIds((prev) => (prev.length > 1 && prev.includes(sid) ? prev : [sid]));
      });

      draw.on("deselect", (id) => {
        if (disposed || programmaticDrawDepthRef.current > 0) return;
        if (activeFeatureIdRef.current === String(id)) {
          activeFeatureIdRef.current = null;
          setActiveFeatureId(null);
          setActiveGeom(null);
        }
      });

      draw.on("change", (ids, type) => {
        if (disposed || programmaticDrawDepthRef.current > 0) return;

        // Live preview during ephemeral measure workflows
        const wf = workflowModeRef.current;
        if ((wf === "measure-distance" || wf === "measure-area") && ids.length > 0) {
          const mf = draw.getSnapshotFeature(ids[0]);
          if (mf?.geometry) {
            setLiveMeasureGeom(mf.geometry as GeoJsonGeometry);
          }
          return;
        }

        if (type === "delete") {
          pushUndoRef.current(lastStableSnapRef.current);
          const remaining = syncSketchesFromDraw(draw);
          const curId = activeFeatureIdRef.current;
          const deletedSet = new Set(ids.map(String));
          setSelectedIds((prev) => prev.filter((id) => !deletedSet.has(id)));
          if (curId && (deletedSet.has(curId) || !draw.hasFeature(curId))) {
            activeFeatureIdRef.current = null;
            setActiveFeatureId(null);
            setActiveGeom(null);
          }
          syncLastStableRef.current("Deleted Sketch");
          if (remaining.length === 0) {
            setSelectedIds([]);
          }
          return;
        }

        if (!ids.length) return;
        for (const fid of ids) {
          if (!draw.hasFeature(fid)) continue;
          const feat = draw.getSnapshotFeature(fid);
          if (!feat || isTerraDrawGuidanceFeature(feat) || feat.properties?.currentlyDrawing) {
            continue;
          }
          syncSketchesFromDraw(draw);
          const sid = String(feat.id);
          if (activeFeatureIdRef.current === sid || !activeFeatureIdRef.current) {
            activeFeatureIdRef.current = sid;
            setActiveFeatureId(sid);
            setActiveGeom(feat.geometry as GeoJsonGeometry);
          }
          break;
        }
      });

      drawRef.current = draw;
      setMapReady(true);
    });

    // Map click handler: Entrance picking, Shift-click multi-select, Browse OSM/App/Entrance selection
    map.on("click", (e) => {
      const wf = workflowModeRef.current;
      if (wf === "pick-entrance") {
        const snapped = lastSnapHitRef.current?.coordinate;
        const coord: [number, number] = snapped
          ? [snapped[0], snapped[1]]
          : [Number(e.lngLat.lng.toFixed(7)), Number(e.lngLat.lat.toFixed(7))];
        setPickedEntranceCoord(coord);
        setWorkflowMode("draw");
        setSidebarTab("entrances");
        setStatusMsg({
          kind: "ok",
          text: `Picked entrance coordinate [${coord[0].toFixed(6)}, ${coord[1].toFixed(6)}].`,
        });
        return;
      }

      if (drawRef.current && drawRef.current.getMode() === "select" && e.originalEvent.shiftKey) {
        const hitSketch = canvasSketchesRef.current.find((sk) =>
          pointNearSketch(sk, [e.lngLat.lng, e.lngLat.lat])
        );
        if (hitSketch) {
          setSelectedIds((prev) =>
            prev.includes(hitSketch.id)
              ? prev.filter((x) => x !== hitSketch.id)
              : [...prev, hitSketch.id]
          );
          return;
        }
      }

      if (drawRef.current && drawRef.current.getMode() !== "render") return;

      // Priority 1: Campus Entrance markers
      const entHits = map.queryRenderedFeatures(e.point, {
        layers: ["admin-entrances-points"].filter((l) => Boolean(map.getLayer(l))),
      });
      if (entHits.length) {
        const eid = String(entHits[0].properties?.entrance_id ?? "");
        if (eid) {
          setClickedEntranceId(eid);
          setSidebarTab("entrances");
          setStatusMsg({ kind: "ok", text: `Selected campus entrance ${eid}.` });
          return;
        }
      }

      // Priority 2: Application-managed geometry features
      const appHits = map.queryRenderedFeatures(e.point, {
        layers: ["admin-app-points", "admin-app-lines", "admin-app-polygons"].filter((l) =>
          Boolean(map.getLayer(l))
        ),
      });
      if (appHits.length) {
        const appPropId = String(appHits[0].properties?.geometry_id ?? "");
        const rec = appManagedFeaturesRef.current.find((g) => g.geometry_id === appPropId);
        if (rec) {
          loadAppGeomRef.current(rec);
          return;
        }
      }

      // Priority 3: Read-only OSM Building footprints
      const hits = map.queryRenderedFeatures(e.point, {
        layers: [
          "buildings-matched-fill",
          "buildings-review-fill",
          "buildings-unidentified-fill",
        ].filter((l) => Boolean(map.getLayer(l))),
      });
      if (!hits.length) return;
      const feat = hits[0];
      const p = feat.properties ?? {};
      const osmId = String(p.osm_id ?? "");
      const primaryBld = p.primary_building_id ? String(p.primary_building_id) : "";

      const exactStaticGeom =
        staticSnapRef.current.find(
          (entry) => entry.source.kind === "building" && entry.source.id === osmId
        )?.source.geometry ?? null;

      setSelectedOsmSource({
        osm_id: osmId,
        name: p.primary_building_name
          ? String(p.primary_building_name)
          : p.name
            ? String(p.name)
            : null,
        geometry: exactStaticGeom ?? (feat.geometry as unknown as GeoJsonGeometry),
      });
      setSidebarTab("geometry");
      setLinkedBuildingId(primaryBld);
      setLabel(
        p.primary_building_name
          ? String(p.primary_building_name)
          : p.name
            ? String(p.name)
            : ""
      );
      setStatusMsg({
        kind: "ok",
        text: `Inspecting immutable OSM geometry (${osmId}). Clone it to create an editable MANIT layer.`,
      });
    });

    mapRef.current = map;

    return () => {
      disposed = true;
      try {
        drawRef.current?.stop();
      } catch {
        // Ignore adapter teardown if style never finished loading
      }
      drawRef.current = null;
      try {
        map.remove();
      } catch {
        // Ignore teardown errors
      }
      mapRef.current = null;
    };
  }, [syncSketchesFromDraw, withProgrammaticDraw]);

  // Apply Standard / Satellite / Hybrid basemap cleanly without resetting Terra Draw or camera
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

  // Non-intercepting admin building labels in Hybrid / Label-enabled views (pointer-events: none)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    adminLabelMarkersRef.current.forEach((m) => m.remove());
    adminLabelMarkersRef.current = [];

    const shouldShowLabels =
      basemapOverlays.labels && basemapMode === "hybrid";
    if (!shouldShowLabels) return;

    const appCentroids = appManagedFeatures
      .filter((g) => g.entity_type === "building" && g.label && !g.archived_at)
      .map((g) => {
        const bbox = computeGeometryBbox([g.geometry]);
        return bbox
          ? {
              id: g.geometry_id,
              name: g.label!,
              coord: [(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2] as LngLat,
            }
          : null;
      })
      .filter((x): x is { id: string; name: string; coord: LngLat } => Boolean(x));

    const combined = [...adminLabelNodes, ...appCentroids];
    for (const item of combined) {
      const el = document.createElement("div");
      el.className =
        "pointer-events-none select-none whitespace-nowrap rounded bg-slate-900/80 px-1.5 py-0.5 text-[10px] font-semibold text-white shadow-xs ring-1 ring-white/30";
      el.textContent = item.name.length > 24 ? `${item.name.slice(0, 22)}…` : item.name;
      const marker = new maplibregl.Marker({ element: el, anchor: "center" })
        .setLngLat(item.coord)
        .addTo(map);
      adminLabelMarkersRef.current.push(marker);
    }

    return () => {
      adminLabelMarkersRef.current.forEach((m) => m.remove());
      adminLabelMarkersRef.current = [];
    };
  }, [adminLabelNodes, appManagedFeatures, basemapMode, basemapOverlays.labels, mapReady]);

  // Update application-managed overlay source
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const src = map.getSource("admin-app-geometries") as maplibregl.GeoJSONSource | undefined;
    if (!src) return;
    src.setData({
      type: "FeatureCollection",
      features: appManagedFeatures.map((g) => ({
        type: "Feature",
        id: g.geometry_id,
        properties: {
          geometry_id: g.geometry_id,
          origin_kind: g.origin_kind,
          entity_type: g.entity_type,
          entity_id: g.entity_id,
          label: g.label,
          publish_status: g.publish_status,
        },
        geometry: g.geometry as unknown as GeoJSON.Geometry,
      })),
    });
  }, [appManagedFeatures, mapReady]);

  // Update Campus Entrances map overlay
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const src = map.getSource("admin-entrances") as maplibregl.GeoJSONSource | undefined;
    if (!src) return;
    src.setData({
      type: "FeatureCollection",
      features: activeEntrances.map((e) => ({
        type: "Feature",
        id: e.entrance_id,
        properties: {
          entrance_id: e.entrance_id,
          name: e.name,
          is_accessible: e.is_accessible,
        },
        geometry: { type: "Point", coordinates: e.coordinates },
      })),
    });
  }, [activeEntrances, mapReady]);

  // Update Multi-Selection highlight layer
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const src = map.getSource("admin-multisel-highlight") as maplibregl.GeoJSONSource | undefined;
    if (!src) return;
    const highlighted =
      selectedIds.length > 1
        ? canvasSketches.filter((s) => selectedIds.includes(s.id))
        : [];
    src.setData({
      type: "FeatureCollection",
      features: highlighted.map((s) => ({
        type: "Feature",
        properties: { id: s.id },
        geometry: s.geometry as unknown as GeoJSON.Geometry,
      })),
    });
  }, [canvasSketches, selectedIds, mapReady]);

  // Update Ephemeral Measurement overlay
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const src = map.getSource("admin-measure-overlay") as maplibregl.GeoJSONSource | undefined;
    if (!src) return;
    src.setData({
      type: "FeatureCollection",
      features: measurementGeom
        ? [
            {
              type: "Feature",
              properties: {},
              geometry: measurementGeom as unknown as GeoJSON.Geometry,
            },
          ]
        : [],
    });
  }, [measurementGeom, mapReady]);

  // Update Metric Grid overlay dynamically on toggle/spacing/pan
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const refreshGrid = () => {
      if (!map.getLayer("admin-grid-lines")) return;
      map.setLayoutProperty("admin-grid-lines", "visibility", showGrid ? "visible" : "none");
      const src = map.getSource("admin-grid-overlay") as maplibregl.GeoJSONSource | undefined;
      if (!src) return;
      if (!showGrid) {
        src.setData({ type: "FeatureCollection", features: [] });
        return;
      }
      const c = map.getCenter();
      src.setData(generateLocalGridGeoJson([c.lng, c.lat], snapConfig.gridSpacingMeters, 600));
    };

    refreshGrid();
    if (!showGrid) return;
    map.on("moveend", refreshGrid);
    return () => {
      map.off("moveend", refreshGrid);
    };
  }, [showGrid, snapConfig.gridSpacingMeters, mapReady]);

  // Capture Terra Draw interactive drag changes into Undo stack cleanly on mouseup/pointerup
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container) return;

    const onPointerDown = () => {
      const mode = drawRef.current?.getMode();
      if (mode === "select") {
        preDragSnapRef.current = captureCurrentSnapshot("Canvas drag edit");
      }
    };

    const onPointerUp = () => {
      const preSnap = preDragSnapRef.current;
      preDragSnapRef.current = null;
      if (!preSnap) return;
      setTimeout(() => {
        const curSig = sketchesSignature(canvasSketchesRef.current);
        if (curSig !== sketchesSignature(preSnap.sketches)) {
          pushUndoSnapshot(preSnap);
          syncLastStableSnapshot("Canvas drag edit");
        }
      }, 0);
    };

    container.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("pointerup", onPointerUp);
    return () => {
      container.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("pointerup", onPointerUp);
    };
  }, [captureCurrentSnapshot, pushUndoSnapshot, syncLastStableSnapshot]);

  // Mode switching & sketch management actions
  const switchMode = useCallback(
    (nextMode: EditorToolMode) => {
      setWorkflowMode("draw");
      splitTargetIdRef.current = null;
      setLiveMeasureGeom(null);
      syncLastStableSnapshot("Before draw");

      const prevActive = activeFeatureIdRef.current;
      withProgrammaticDraw(() => {
        safeSwitchTerraDrawMode(drawRef.current, nextMode, prevActive);
      });
      if (nextMode !== "select" && prevActive) {
        activeFeatureIdRef.current = null;
        setActiveFeatureId(null);
        setActiveGeom(null);
      }
      setToolMode(nextMode);
      if (nextMode === "polygon" || nextMode === "rectangle" || nextMode === "circle") {
        setEntityType("building");
      }
      if (nextMode === "linestring") setEntityType("path");
      if (nextMode === "point") setEntityType("entrance");
    },
    [syncLastStableSnapshot, withProgrammaticDraw]
  );

  const clearActiveDrawing = useCallback(
    (preserveOsmSelection = true) => {
      if (canvasSketchesRef.current.length > 0) {
        pushUndoSnapshot(captureCurrentSnapshot("Before clear all"));
      }
      const prevActive = activeFeatureIdRef.current;
      activeFeatureIdRef.current = null;
      withProgrammaticDraw(() => {
        safeClearTerraDraw(drawRef.current, prevActive);
      });
      setCanvasSketches([]);
      canvasSketchesRef.current = [];
      setSelectedIds([]);
      setWorkflowMode("draw");
      setToolMode("render");
      setActiveFeatureId(null);
      setActiveGeom(null);
      setExistingAppGeomId(undefined);
      setSourceGeomId(null);
      setConfirmArchiveGeomId(null);
      setLiveMeasureGeom(null);
      if (!preserveOsmSelection) {
        setSelectedOsmSource(null);
      }
      syncLastStableSnapshot("Cleared canvas");
    },
    [captureCurrentSnapshot, pushUndoSnapshot, syncLastStableSnapshot, withProgrammaticDraw]
  );

  const deleteCanvasSketchIds = useCallback(
    (idsToDelete: string[]) => {
      const draw = drawRef.current;
      if (!draw || idsToDelete.length === 0) return;
      pushUndoSnapshot(captureCurrentSnapshot("Before delete sketch"));

      const delSet = new Set(idsToDelete);
      const prevActive = activeFeatureIdRef.current;
      if (prevActive && delSet.has(prevActive)) {
        activeFeatureIdRef.current = null;
        setActiveFeatureId(null);
        setActiveGeom(null);
      }
      withProgrammaticDraw(() => {
        safeRemoveTerraDrawFeatures(draw, idsToDelete, prevActive);
      });
      const remaining = syncSketchesFromDraw(draw);
      setSelectedIds((prev) => prev.filter((id) => !delSet.has(id)));

      if (remaining.length === 0) {
        withProgrammaticDraw(() => {
          safeSwitchTerraDrawMode(draw, "render", null);
        });
        setToolMode("render");
        setExistingAppGeomId(undefined);
        setSourceGeomId(null);
      }
      syncLastStableSnapshot("Deleted sketch");
      setStatusMsg({
        kind: "ok",
        text: `Deleted ${idsToDelete.length} sketch(es) from canvas (${remaining.length} remaining).`,
      });
    },
    [
      captureCurrentSnapshot,
      pushUndoSnapshot,
      syncLastStableSnapshot,
      syncSketchesFromDraw,
      withProgrammaticDraw,
    ]
  );

  const selectCanvasSketchById = useCallback(
    (featureId: string, additive = false) => {
      const draw = drawRef.current;
      if (!draw || !draw.hasFeature(featureId)) return;
      const feat = draw.getSnapshotFeature(featureId);
      if (!feat || isTerraDrawGuidanceFeature(feat)) return;

      withProgrammaticDraw(() => {
        if (draw.getMode() !== "select") {
          safeSwitchTerraDrawMode(draw, "select", activeFeatureIdRef.current);
        }
        if (
          activeFeatureIdRef.current &&
          activeFeatureIdRef.current !== featureId &&
          draw.hasFeature(activeFeatureIdRef.current)
        ) {
          try {
            draw.deselectFeature(activeFeatureIdRef.current);
          } catch {
            // Ignore stale selection
          }
        }
        if (draw.hasFeature(featureId)) {
          draw.selectFeature(featureId);
        }
      });

      activeFeatureIdRef.current = featureId;
      setWorkflowMode("draw");
      setToolMode("select");
      setActiveFeatureId(featureId);
      setActiveGeom(feat.geometry as GeoJsonGeometry);
      if (additive) {
        setSelectedIds((prev) =>
          prev.includes(featureId) ? prev : [...prev, featureId]
        );
      } else {
        setSelectedIds([featureId]);
      }
    },
    [withProgrammaticDraw]
  );

  // Target selection helpers
  const targetIds = useMemo(() => {
    if (selectedIds.length > 0) return selectedIds;
    return activeFeatureId ? [activeFeatureId] : [];
  }, [selectedIds, activeFeatureId]);

  const targetSketches = useMemo(
    () => canvasSketches.filter((s) => targetIds.includes(s.id)),
    [canvasSketches, targetIds]
  );

  const selectedPolygonSketches = useMemo(
    () =>
      targetSketches.filter(
        (s) => s.geometry.type === "Polygon" || s.geometry.type === "MultiPolygon"
      ),
    [targetSketches]
  );

  // Assemble single Polygon / LineString / Point OR MultiPolygon when 2+ polygon parts are selected
  const effectiveActiveGeom: GeoJsonGeometry | null = useMemo(() => {
    if (selectedPolygonSketches.length >= 2 && selectedPolygonSketches.length === targetSketches.length) {
      return {
        type: "MultiPolygon",
        coordinates: selectedPolygonSketches.map(
          (s) => s.geometry.coordinates as LngLat[][]
        ),
      };
    }
    return activeGeom;
  }, [selectedPolygonSketches, targetSketches.length, activeGeom]);

  // Undo & Redo handlers
  const handleUndo = useCallback(() => {
    const prev = undoStackRef.current.pop();
    if (!prev) return;
    const currentSnap = captureCurrentSnapshot("Before undo");
    redoStackRef.current.push(structuredClone(currentSnap));
    replaceCanvasWithSketches(prev.sketches, prev.activeId, prev.selectedIds);
    lastStableSnapRef.current = captureCurrentSnapshot("After undo");
    setUndoCount(undoStackRef.current.length);
    setRedoCount(redoStackRef.current.length);
    setStatusMsg({ kind: "ok", text: `Undid: ${prev.label}` });
  }, [captureCurrentSnapshot, replaceCanvasWithSketches]);

  const handleRedo = useCallback(() => {
    const next = redoStackRef.current.pop();
    if (!next) return;
    const currentSnap = captureCurrentSnapshot("Before redo");
    undoStackRef.current.push(structuredClone(currentSnap));
    replaceCanvasWithSketches(next.sketches, next.activeId, next.selectedIds);
    lastStableSnapRef.current = captureCurrentSnapshot("After redo");
    setUndoCount(undoStackRef.current.length);
    setRedoCount(redoStackRef.current.length);
    setStatusMsg({ kind: "ok", text: `Redid: ${next.label}` });
  }, [captureCurrentSnapshot, replaceCanvasWithSketches]);

  // Copy, Paste, Duplicate
  const handleCopy = useCallback(() => {
    if (targetSketches.length === 0) return;
    setClipboardGeoms(
      targetSketches.map((s) => ({
        geometry: structuredClone(s.geometry),
        mode: s.mode,
      }))
    );
    setStatusMsg({
      kind: "ok",
      text: `Copied ${targetSketches.length} sketch(es) to local clipboard.`,
    });
  }, [targetSketches]);

  const appendOffsetSketches = useCallback(
    (items: Array<{ geometry: GeoJsonGeometry; mode: string }>, dxM: number, dyM: number, labelPrefix: string) => {
      const draw = drawRef.current;
      if (!draw || items.length === 0) return;
      pushUndoSnapshot(captureCurrentSnapshot(`Before ${labelPrefix}`));

      const existing = canvasSketchesRef.current.map((s) => ({
        id: s.id,
        geometry: s.geometry,
        mode: s.mode,
      }));
      const pasted = items.map((item, idx) => ({
        id: `copy-${idx}-${Date.now()}`,
        geometry: translateGeometryMeters(item.geometry, dxM, dyM),
        mode: isEditableDrawSketchMode(item.mode),
      }));
      const selKeys = pasted.map((p) => p.id);
      replaceCanvasWithSketches([...existing, ...pasted], selKeys[0], selKeys);
      syncLastStableSnapshot(labelPrefix);
      setStatusMsg({
        kind: "ok",
        text: `${labelPrefix} ${items.length} geometry feature(s) cleanly on canvas.`,
      });
    },
    [captureCurrentSnapshot, pushUndoSnapshot, replaceCanvasWithSketches, syncLastStableSnapshot]
  );

  const handlePaste = useCallback(() => {
    appendOffsetSketches(clipboardGeoms, 8, -8, "Pasted");
  }, [appendOffsetSketches, clipboardGeoms]);

  const handleDuplicate = useCallback(() => {
    if (targetSketches.length === 0) return;
    appendOffsetSketches(
      targetSketches.map((s) => ({ geometry: s.geometry, mode: s.mode })),
      8,
      -8,
      "Duplicated"
    );
  }, [appendOffsetSketches, targetSketches]);

  const handleZoomToSelection = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    const geoms = targetSketches.map((s) => s.geometry);
    if (geoms.length === 0 && activeGeom) geoms.push(activeGeom);
    const bbox = computeGeometryBbox(geoms);
    if (!bbox) return;
    if (bbox[0] === bbox[2] && bbox[1] === bbox[3]) {
      map.flyTo({ center: [bbox[0], bbox[1]], zoom: Math.max(map.getZoom(), 18), duration: 500 });
    } else {
      map.fitBounds(
        [
          [bbox[0], bbox[1]],
          [bbox[2], bbox[3]],
        ],
        { padding: 90, maxZoom: 19, duration: 500 }
      );
    }
  }, [targetSketches, activeGeom]);

  // Apply geometry transformation cleanly to active or multi-selected sketch(es)
  const applyTransformToActive = useCallback(
    (labelAction: string, transformFn: (geom: GeoJsonGeometry) => GeoJsonGeometry) => {
      const draw = drawRef.current;
      if (!draw || !activeFeatureIdRef.current) return;
      const curSketch = canvasSketchesRef.current.find((s) => s.id === activeFeatureIdRef.current);
      if (!curSketch) return;

      const nextGeom = transformFn(curSketch.geometry);
      const check = validateOutdoorGeoJson(nextGeom);
      if (!check.valid) {
        setStatusMsg({ kind: "err", text: `Invalid transform: ${check.errors.join("; ")}` });
        return;
      }

      pushUndoSnapshot(captureCurrentSnapshot(`Before ${labelAction}`));

      const fid = curSketch.id;
      withProgrammaticDraw(() => {
        try {
          if (draw.getMode() === "select" && draw.hasFeature(fid)) {
            draw.deselectFeature(fid);
          }
          draw.updateFeatureGeometry(
            fid,
            nextGeom as unknown as GeoJSON.Polygon | GeoJSON.LineString | GeoJSON.Point
          );
          draw.setMode("select");
          if (draw.hasFeature(fid)) {
            draw.selectFeature(fid);
          }
        } catch {
          // Fallback full refresh if handles needed reset
          const nextItems = canvasSketchesRef.current.map((s) =>
            s.id === fid ? { ...s, geometry: nextGeom } : s
          );
          replaceCanvasWithSketches(nextItems, fid, selectedIdsRef.current);
        }
      });

      syncSketchesFromDraw(draw);
      setActiveGeom(nextGeom);
      syncLastStableSnapshot(labelAction);
    },
    [
      captureCurrentSnapshot,
      pushUndoSnapshot,
      replaceCanvasWithSketches,
      syncLastStableSnapshot,
      syncSketchesFromDraw,
      withProgrammaticDraw,
    ]
  );

  // Split & Merge operations
  const handleStartSplitMode = useCallback(() => {
    const poly = targetSketches.find((s) => s.geometry.type === "Polygon");
    if (!poly || !drawRef.current) {
      setStatusMsg({ kind: "err", text: "Select a Polygon sketch first to split." });
      return;
    }
    if (workflowMode === "split") {
      switchMode("select");
      return;
    }
    splitTargetIdRef.current = poly.id;
    setWorkflowMode("split");
    setToolMode("linestring");
    const prevActive = activeFeatureIdRef.current;
    withProgrammaticDraw(() => {
      safeSwitchTerraDrawMode(drawRef.current, "linestring", prevActive);
    });
    setStatusMsg({
      kind: "ok",
      text: "Split mode active: draw a cut line completely crossing the polygon boundary and double-click to cut.",
    });
  }, [switchMode, targetSketches, withProgrammaticDraw, workflowMode]);

  const handleToggleMeasureMode = useCallback(
    (kind: "measure-distance" | "measure-area") => {
      if (workflowMode === kind) {
        switchMode("render");
        return;
      }
      setWorkflowMode(kind);
      setLiveMeasureGeom(null);
      const drawMode = kind === "measure-distance" ? "linestring" : "polygon";
      setToolMode(drawMode);
      const prevActive = activeFeatureIdRef.current;
      withProgrammaticDraw(() => {
        safeSwitchTerraDrawMode(drawRef.current, drawMode, prevActive);
      });
    },
    [switchMode, withProgrammaticDraw, workflowMode]
  );

  const handleMergeSelectedPolygons = useCallback(() => {
    if (selectedPolygonSketches.length < 2) {
      setStatusMsg({ kind: "err", text: "Select at least 2 polygon sketches to merge." });
      return;
    }
    const merged = mergePolygons(selectedPolygonSketches.map((s) => s.geometry));
    if (!merged.ok) {
      setStatusMsg({ kind: "err", text: merged.error });
      return;
    }

    pushUndoSnapshot(captureCurrentSnapshot("Before Merge Polygons"));
    const mergedSet = new Set(selectedPolygonSketches.map((s) => s.id));
    const untouched = canvasSketchesRef.current
      .filter((s) => !mergedSet.has(s.id))
      .map((s) => ({ id: s.id, geometry: s.geometry, mode: s.mode }));

    if (merged.geometry.type === "Polygon") {
      const nextItems = [
        ...untouched,
        { id: "merged-poly", geometry: merged.geometry, mode: "polygon" },
      ];
      replaceCanvasWithSketches(nextItems, "merged-poly", ["merged-poly"]);
      syncLastStableSnapshot("Merged Polygons");
      setStatusMsg({
        kind: "ok",
        text: `Merged ${selectedPolygonSketches.length} polygons into 1 unified Polygon.`,
      });
    } else {
      // Disjoint polygons -> represent cleanly as grouped MultiPolygon parts on canvas
      const parts = (merged.geometry.coordinates as LngLat[][][]).map((rings, idx) => ({
        id: `mp-part-${idx}`,
        geometry: { type: "Polygon", coordinates: rings } as GeoJsonGeometry,
        mode: "polygon",
      }));
      const partIds = parts.map((p) => p.id);
      replaceCanvasWithSketches([...untouched, ...parts], partIds[0], partIds);
      syncLastStableSnapshot("Grouped Disjoint Polygons");
      setStatusMsg({
        kind: "ok",
        text: `Selected polygons do not overlap; grouped ${parts.length} parts as a MultiPolygon ready to save.`,
      });
    }
  }, [
    captureCurrentSnapshot,
    pushUndoSnapshot,
    replaceCanvasWithSketches,
    selectedPolygonSketches,
    syncLastStableSnapshot,
  ]);

  const handleGroupAsMultiPolygon = useCallback(() => {
    if (selectedPolygonSketches.length < 2) return;
    setStatusMsg({
      kind: "ok",
      text: `${selectedPolygonSketches.length} selected polygons will be saved together as 1 MultiPolygon.`,
    });
  }, [selectedPolygonSketches.length]);

  // Global keyboard shortcuts (Ctrl+Z, Ctrl+Y, Ctrl+C, Ctrl+V, Escape, Delete/Backspace)
  const shortcutsRef = useRef({
    handleUndo,
    handleRedo,
    handleCopy,
    handlePaste,
    switchMode,
    deleteCanvasSketchIds,
  });
  shortcutsRef.current = {
    handleUndo,
    handleRedo,
    handleCopy,
    handlePaste,
    switchMode,
    deleteCanvasSketchIds,
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName ?? "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable) {
        return;
      }

      const mod = e.ctrlKey || e.metaKey;
      const lower = e.key.toLowerCase();

      if (mod && !e.shiftKey && lower === "z") {
        e.preventDefault();
        shortcutsRef.current.handleUndo();
        return;
      }
      if (mod && (lower === "y" || (e.shiftKey && lower === "z"))) {
        e.preventDefault();
        shortcutsRef.current.handleRedo();
        return;
      }
      if (mod && lower === "c") {
        e.preventDefault();
        shortcutsRef.current.handleCopy();
        return;
      }
      if (mod && lower === "v") {
        e.preventDefault();
        shortcutsRef.current.handlePaste();
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        shortcutsRef.current.switchMode("render");
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        const curId = activeFeatureIdRef.current;
        const draw = drawRef.current;
        if (!curId || !draw) return;
        const mode = draw.getMode();
        if (e.key === "Backspace" || mode !== "select") {
          e.preventDefault();
          const idsToRemove =
            selectedIdsRef.current.length > 0 ? selectedIdsRef.current : [curId];
          shortcutsRef.current.deleteCanvasSketchIds(idsToRemove);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Archive & Save handlers
  const handleArchiveSavedGeometry = async (rec: OutdoorGeometryRecord) => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/admin/geometries", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: "outdoor", id: rec.geometry_id }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Failed to archive saved geometry.");

      if (existingAppGeomId === rec.geometry_id) {
        clearActiveDrawing(true);
      }
      setConfirmArchiveGeomId(null);
      setStatusMsg({
        kind: "ok",
        text: `Archived saved geometry "${rec.label ?? rec.geometry_id}". Original OSM data remains untouched.`,
      });
      router.refresh();
    } catch (err) {
      setStatusMsg({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to delete geometry.",
      });
    } finally {
      setBusy(false);
    }
  };

  const cloneOsmToEditable = () => {
    if (!selectedOsmSource) return;
    const newId = loadGeoJsonIntoTerraDraw(selectedOsmSource.geometry);
    if (!newId) return;
    setEntityType("building");
    setExistingAppGeomId(undefined);
    setSourceGeomId(null);
    setStatusMsg({
      kind: "ok",
      text: `Cloned ${selectedOsmSource.osm_id} into Terra Draw. Drag vertices or edges safely without mutating OSM source.`,
    });
  };

  const handleSaveGeometry = async (mode: "DRAFT" | "SUBMIT_REVIEW" | "PUBLISH") => {
    const geomToSave = effectiveActiveGeom;
    if (!geomToSave) {
      setStatusMsg({ kind: "err", text: "Draw or clone a geometry before saving." });
      return;
    }

    const gCheck = validateOutdoorGeoJson(geomToSave);
    if (!gCheck.valid) {
      setStatusMsg({ kind: "err", text: `Geometry invalid: ${gCheck.errors.join("; ")}` });
      return;
    }

    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/admin/geometries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scope: "outdoor",
          payload: {
            geometry_id: existingAppGeomId,
            entity_type: entityType,
            entity_id: linkedBuildingId || null,
            osm_id: selectedOsmSource?.osm_id ?? null,
            label: label.trim() || null,
            category: category.trim() || null,
            source_geometry_id: sourceGeomId,
            geometry: geomToSave,
            mode,
          },
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Failed to save geometry.");

      if (selectedBuilding && bldName.trim()) {
        const bRes = await fetch("/api/admin/buildings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode,
            data: {
              ...selectedBuilding,
              name: bldName.trim(),
              common_name: bldCommonName.trim() || null,
              floors_declared: bldFloors.trim() || null,
              verification_status: bldVerif,
              notes: bldNotes.trim() || null,
            },
          }),
        });
        if (!bRes.ok) {
          const bJson = (await bRes.json().catch(() => ({}))) as { error?: string };
          throw new Error(
            bJson.error ?? "Geometry saved, but failed to update linked building metadata."
          );
        }
      }

      clearActiveDrawing(false);
      setStatusMsg({
        kind: "ok",
        text: `Saved ${geomToSave.type} to application-managed layer (${mode}). Original OSM source preserved.`,
      });
      router.refresh();
    } catch (err) {
      setStatusMsg({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to save geometry.",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-[calc(100dvh-0px)] flex-col overflow-hidden md:flex-row">
      {/* Map Canvas, Floating GIS Toolbar & Bottom Status HUD */}
      <div className="relative min-h-[420px] flex-1 bg-slate-100">
        <div ref={mapContainerRef} className="h-full w-full" />

        <div className="pointer-events-none absolute top-3 right-3 left-3 z-20 flex flex-wrap items-start justify-between gap-2">
          <div className="pointer-events-auto max-w-full">
            <GisToolbar
              toolMode={toolMode}
              workflowMode={workflowMode}
              canEditGeom={canEditGeom}
              canSplitSelectedPolygon={selectedPolygonSketches.length === 1 && targetSketches.length === 1}
              hasActiveOrMultiSelection={targetSketches.length > 0}
              canPaste={clipboardGeoms.length > 0}
              canDuplicate={targetSketches.length > 0}
              canUndo={undoCount > 0}
              canRedo={redoCount > 0}
              sketchCount={canvasSketches.length}
              selectedCount={targetIds.length}
              snapConfig={snapConfig}
              showGrid={showGrid}
              snapPanelOpen={snapPanelOpen}
              onSelectTool={switchMode}
              onToggleSplitMode={handleStartSplitMode}
              onToggleMeasureMode={handleToggleMeasureMode}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onCopy={handleCopy}
              onPaste={handlePaste}
              onDuplicate={handleDuplicate}
              onZoomToSelection={handleZoomToSelection}
              onToggleSnapEnabled={() =>
                setSnapConfig((prev) => ({ ...prev, enabled: !prev.enabled }))
              }
              onToggleSnapPanel={() => setSnapPanelOpen((o) => !o)}
              onCloseSnapPanel={() => setSnapPanelOpen(false)}
              onUpdateSnapConfig={setSnapConfig}
              onToggleGrid={() => setShowGrid((g) => !g)}
              onDeleteSelected={() => deleteCanvasSketchIds(targetIds)}
              onClearAll={() => clearActiveDrawing(true)}
            />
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
              onToggleOverlay={(key) =>
                setBasemapOverlays((prev) => ({ ...prev, [key]: !prev[key] }))
              }
              onChangeOpacity={setSatelliteOpacity}
              onDismissError={() => setImageryError(null)}
            />
          </div>
        </div>

        <div className="pointer-events-none absolute right-14 bottom-3 left-3 z-20">
          <GisStatusHud
            mapRef={mapRef}
            mapReady={mapReady}
            toolMode={toolMode}
            workflowMode={workflowMode}
            basemapMode={basemapMode}
            satelliteProvider={satelliteProvider}
            snapEnabled={snapConfig.enabled}
            lastSnapHit={lastSnapHit}
            activeGeom={effectiveActiveGeom}
            measurementGeom={measurementGeom}
            liveMeasureGeom={liveMeasureGeom}
            selectedCount={targetIds.length}
            onClearMeasurement={() => setMeasurementGeom(null)}
          />
        </div>
      </div>

      {/* Right Property, GIS Transforms & Entrance CRUD Panel */}
      <aside className="flex w-full shrink-0 flex-col border-l border-slate-200 bg-white md:w-[400px]">
        <div className="border-b border-slate-200 px-4 pt-3 pb-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h1 className="text-sm font-bold text-slate-900">Outdoor GIS Editor</h1>
              <p className="text-[11px] text-slate-500">
                CAD precision editing, snapping, topology &amp; entrances.
              </p>
            </div>
          </div>

          <div className="mt-2.5 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setSidebarTab("geometry")}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 transition ${
                sidebarTab === "geometry"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              Geometry ({canvasSketches.length})
            </button>
            <button
              type="button"
              onClick={() => setSidebarTab("entrances")}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 transition ${
                sidebarTab === "entrances"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <DoorOpen className="h-3.5 w-3.5" />
              Entrances ({activeEntrances.length})
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-3.5 overflow-y-auto p-4 text-xs custom-scrollbar">
          {sidebarTab === "entrances" ? (
            <EntranceEditorSection
              entrances={entrances}
              buildings={buildings}
              floors={floors}
              activeGeom={effectiveActiveGeom}
              pickedCoordinate={pickedEntranceCoord}
              isPickingOnMap={workflowMode === "pick-entrance"}
              canEdit={canEditGeom}
              canPublish={canPublish}
              canArchive={canArchiveGeom}
              selectedEntranceId={clickedEntranceId}
              onStartPickOnMap={() => {
                setWorkflowMode((w) => (w === "pick-entrance" ? "draw" : "pick-entrance"));
                withProgrammaticDraw(() =>
                  safeSwitchTerraDrawMode(drawRef.current, "render", activeFeatureIdRef.current)
                );
                setToolMode("render");
              }}
              onFlyToCoord={(coord) => {
                mapRef.current?.flyTo({
                  center: coord,
                  zoom: Math.max(mapRef.current.getZoom(), 18),
                  duration: 500,
                });
              }}
              onClearPickedCoordinate={() => setPickedEntranceCoord(null)}
            />
          ) : (
            <>
              {/* Source Data Protection Notice */}
              <div className="rounded-xl border border-blue-200 bg-blue-50/75 p-2.5 text-[11px] text-blue-950">
                <div className="flex items-center gap-1.5 font-bold">
                  <Shield className="h-3.5 w-3.5 text-blue-700" />
                  Original OSM Data Protected
                </div>
                <p className="mt-0.5">
                  Original <code className="font-mono">osm_original</code> elements are read-only.
                  Edits stay local until explicitly saved.
                </p>
              </div>

              {statusMsg && (
                <div
                  className={`rounded-xl border px-3 py-2 text-xs font-medium ${
                    statusMsg.kind === "ok"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                      : "border-rose-200 bg-rose-50 text-rose-900"
                  }`}
                >
                  {statusMsg.text}
                </div>
              )}

              {selectedOsmSource && !activeGeom && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                  <div className="font-semibold text-amber-950">
                    OSM Reference: {selectedOsmSource.name ?? selectedOsmSource.osm_id}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-amber-800">
                    {selectedOsmSource.osm_id} ({selectedOsmSource.geometry.type})
                  </div>
                  <button
                    type="button"
                    disabled={!canEditGeom}
                    onClick={cloneOsmToEditable}
                    className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-700 disabled:bg-slate-300"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Clone OSM Geometry to Edit
                  </button>
                </div>
              )}

              {/* Active Selection Actions */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-800">Active Canvas Geometry</span>
                  <Badge tone={effectiveActiveGeom ? "verified" : "neutral"}>
                    {effectiveActiveGeom ? effectiveActiveGeom.type : "None"}
                  </Badge>
                </div>
                {!effectiveActiveGeom ? (
                  <p className="mt-1 text-[11px] text-slate-500">
                    Draw a polygon, rectangle, zone, line, or point — or click a saved building in
                    Browse mode.
                  </p>
                ) : (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {targetIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => deleteCanvasSketchIds(targetIds)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                      >
                        <Trash2 className="h-3 w-3" />
                        Delete Selected
                      </button>
                    )}
                    {existingAppGeomId && canArchiveGeom && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          const rec = appManagedFeatures.find(
                            (g) => g.geometry_id === existingAppGeomId
                          );
                          if (rec) {
                            if (confirmArchiveGeomId === rec.geometry_id) {
                              void handleArchiveSavedGeometry(rec);
                            } else {
                              setConfirmArchiveGeomId(rec.geometry_id);
                            }
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                      >
                        <Trash2 className="h-3 w-3" />
                        {confirmArchiveGeomId === existingAppGeomId
                          ? "Confirm Archive Saved"
                          : "Archive Saved Geometry"}
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Phase B Precision Transform, Measurements & Vertex Inspector */}
              <GisTransformAndVertexPanel
                activeGeom={effectiveActiveGeom}
                selectedPolygonCount={selectedPolygonSketches.length}
                selectedCount={targetIds.length}
                canEditGeom={canEditGeom}
                onRotate={(deg) =>
                  applyTransformToActive(`Rotate ${deg}°`, (g) => rotateGeometryDegrees(g, deg))
                }
                onScale={(fac) =>
                  applyTransformToActive(`Scale ${fac}×`, (g) => scaleGeometry(g, fac))
                }
                onNudgeMeters={(dx, dy) =>
                  applyTransformToActive(`Move (${dx}m, ${dy}m)`, (g) =>
                    translateGeometryMeters(g, dx, dy)
                  )
                }
                onStartSplit={handleStartSplitMode}
                onMergePolygons={handleMergeSelectedPolygons}
                onGroupAsMultiPolygon={handleGroupAsMultiPolygon}
                onInsertVertexMidpoint={(edgeIdx) =>
                  applyTransformToActive("Insert Vertex", (g) => insertVertexOnEdge(g, edgeIdx))
                }
                onDeleteVertex={(vIdx) => {
                  try {
                    applyTransformToActive("Delete Vertex", (g) =>
                      deleteVertexFromGeometry(g, vIdx)
                    );
                  } catch (err) {
                    setStatusMsg({
                      kind: "err",
                      text: err instanceof Error ? err.message : "Cannot delete vertex.",
                    });
                  }
                }}
                onUpdateVertexCoord={(vIdx, coord) =>
                  applyTransformToActive(`Move Vertex #${vIdx + 1}`, (g) =>
                    updateVertexCoordinate(g, vIdx, coord)
                  )
                }
                onFlyToCoord={(coord) => {
                  mapRef.current?.flyTo({
                    center: coord,
                    zoom: Math.max(mapRef.current.getZoom(), 18.5),
                    duration: 350,
                  });
                }}
              />

              {/* Multi-Selectable Canvas Sketches List */}
              {canvasSketches.length > 0 && (
                <div>
                  <div className="mb-1.5 flex items-center justify-between font-semibold text-slate-700">
                    <span>
                      Unsaved Canvas Sketches ({canvasSketches.length})
                      {selectedIds.length > 1 ? ` · ${selectedIds.length} selected` : ""}
                    </span>
                    <div className="flex items-center gap-2">
                      {canvasSketches.length >= 2 && (
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedIds((prev) =>
                              prev.length === canvasSketches.length
                                ? activeFeatureId
                                  ? [activeFeatureId]
                                  : []
                                : canvasSketches.map((s) => s.id)
                            )
                          }
                          className="text-[11px] font-semibold text-blue-700 hover:underline"
                        >
                          {selectedIds.length === canvasSketches.length ? "Single" : "Select All"}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => clearActiveDrawing(true)}
                        className="text-[11px] font-semibold text-rose-700 hover:underline"
                      >
                        Clear All
                      </button>
                    </div>
                  </div>
                  <div className="max-h-36 space-y-1 overflow-y-auto custom-scrollbar">
                    {canvasSketches.map((sk, idx) => {
                      const isActive = activeFeatureId === sk.id;
                      const isChecked = selectedIds.includes(sk.id);
                      return (
                        <div
                          key={sk.id}
                          className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 ${
                            isActive
                              ? "border-blue-400 bg-blue-50/70"
                              : isChecked
                                ? "border-indigo-300 bg-indigo-50/60"
                                : "border-slate-200 bg-white"
                          }`}
                        >
                          <input
                            type="checkbox"
                            aria-label={`Select sketch ${idx + 1} for multi-selection`}
                            checked={isChecked}
                            onChange={(e) => {
                              if (e.target.checked) {
                                selectCanvasSketchById(sk.id, true);
                              } else {
                                setSelectedIds((prev) => prev.filter((id) => id !== sk.id));
                              }
                            }}
                            className="h-3.5 w-3.5 accent-indigo-600"
                          />
                          <button
                            type="button"
                            onClick={(ev) => selectCanvasSketchById(sk.id, ev.shiftKey)}
                            className="min-w-0 flex-1 text-left"
                          >
                            <div className="truncate font-semibold text-slate-800">
                              Sketch #{idx + 1} · {sk.geometry.type}
                            </div>
                            <div className="font-mono text-[10px] text-slate-500">
                              {sk.mode} · {sk.id.slice(0, 10)}
                            </div>
                          </button>
                          <button
                            type="button"
                            title="Delete this canvas sketch"
                            onClick={() => deleteCanvasSketchIds([sk.id])}
                            className="rounded-md p-1 text-rose-600 hover:bg-rose-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Feature Classification & Building Association */}
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Feature Kind</label>
                  <select
                    value={entityType}
                    onChange={(e) =>
                      setEntityType(e.target.value as OutdoorGeometryRecord["entity_type"])
                    }
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                  >
                    <option value="building">Building Polygon</option>
                    <option value="entrance">Campus Entrance</option>
                    <option value="path">Walking Path</option>
                    <option value="road">Campus Road</option>
                    <option value="poi">Point / Zone</option>
                    <option value="campus_boundary">Campus Zone / Boundary</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Category</label>
                  <input
                    type="text"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Associate Campus Building (Optional FK)
                </label>
                <select
                  value={linkedBuildingId}
                  onChange={(e) => setLinkedBuildingId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                >
                  <option value="">None / Standalone Feature</option>
                  {buildings
                    .filter((b) => !b.archived_at)
                    .map((b) => (
                      <option key={b.building_id} value={b.building_id}>
                        {b.building_id} — {b.name}
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">Geometry Label</label>
                <input
                  type="text"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="e.g. NTB Main Building"
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                />
              </div>

              {selectedBuilding && (
                <div className="space-y-2.5 rounded-xl border border-slate-200 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-bold text-slate-800">
                      Building Metadata ({selectedBuilding.building_id})
                    </div>
                    <Link
                      href={`/admin/buildings/${encodeURIComponent(selectedBuilding.building_id)}`}
                      className="text-[11px] font-semibold text-blue-600 hover:underline"
                    >
                      Workspace →
                    </Link>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                      Official Name
                    </label>
                    <input
                      type="text"
                      value={bldName}
                      onChange={(e) => setBldName(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        Common Name
                      </label>
                      <input
                        type="text"
                        value={bldCommonName}
                        onChange={(e) => setBldCommonName(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        Floors
                      </label>
                      <input
                        type="text"
                        value={bldFloors}
                        onChange={(e) => setBldFloors(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                      Verification Status
                    </label>
                    <select
                      value={bldVerif}
                      onChange={(e) => setBldVerif(e.target.value as AdminVerificationStatus)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                    >
                      <option value="VERIFIED">VERIFIED</option>
                      <option value="PARTIALLY_VERIFIED">PARTIALLY_VERIFIED</option>
                      <option value="UNVERIFIED">UNVERIFIED</option>
                      <option value="NOT_FOUND">NOT_FOUND</option>
                      <option value="CONFLICTING">CONFLICTING</option>
                    </select>
                  </div>
                </div>
              )}

              {/* Application Geometry List */}
              <div>
                <div className="mb-1.5 font-semibold text-slate-700">
                  Saved Application Geometries ({appManagedFeatures.length})
                </div>
                {appManagedFeatures.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-slate-200 p-2.5 text-[11px] text-slate-500">
                    No application-managed geometries saved yet.
                  </p>
                ) : (
                  <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1 custom-scrollbar">
                    {appManagedFeatures.map((g) => {
                      const isConfirming = confirmArchiveGeomId === g.geometry_id;
                      return (
                        <div
                          key={g.geometry_id}
                          className="flex items-center justify-between gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 transition hover:border-blue-300 hover:bg-blue-50/40"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmArchiveGeomId(null);
                              loadAppGeomIntoDraw(g);
                            }}
                            className="min-w-0 flex-1 text-left"
                          >
                            <div className="truncate font-semibold text-slate-800">
                              {g.label ?? g.entity_type}
                            </div>
                            <div className="text-[10px] text-slate-500">
                              {g.origin_kind} · {g.publish_status}
                            </div>
                          </button>
                          <Badge tone="osm">{g.geometry.type}</Badge>
                          {canArchiveGeom &&
                            (isConfirming ? (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleArchiveSavedGeometry(g)}
                                  className="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white hover:bg-rose-700 disabled:opacity-40"
                                >
                                  Delete
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmArchiveGeomId(null)}
                                  className="rounded border border-slate-300 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                title="Delete saved geometry sketch (soft archive)"
                                onClick={() => setConfirmArchiveGeomId(g.geometry_id)}
                                className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            ))}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {sidebarTab === "geometry" && (
          <div className="space-y-1.5 border-t border-slate-200 bg-slate-50 p-3">
            {!effectiveActiveGeom && (
              <div className="text-center text-[11px] font-medium text-slate-500">
                Draw a geometry or click{" "}
                <span className="font-semibold text-amber-700">Clone OSM Geometry to Edit</span>{" "}
                above to enable Draft, Review &amp; Publish.
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy || !effectiveActiveGeom || !canEditGeom}
                onClick={() => void handleSaveGeometry("DRAFT")}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 disabled:opacity-40"
              >
                <Save className="h-3.5 w-3.5" /> Draft
              </button>
              <button
                type="button"
                disabled={busy || !effectiveActiveGeom || !canEditGeom}
                onClick={() => void handleSaveGeometry("SUBMIT_REVIEW")}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-amber-600 px-2.5 py-2 text-xs font-semibold text-white disabled:opacity-40"
              >
                <Send className="h-3.5 w-3.5" /> Review
              </button>
              {canPublish && (
                <button
                  type="button"
                  disabled={busy || !effectiveActiveGeom}
                  onClick={() => void handleSaveGeometry("PUBLISH")}
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-emerald-600 px-2.5 py-2 text-xs font-semibold text-white disabled:opacity-40"
                >
                  <UploadCloud className="h-3.5 w-3.5" /> Publish
                </button>
              )}
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
