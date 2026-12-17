"use client";

import React, { useCallback, useMemo, useState } from "react";
import { Compass, Layers, Maximize2, Menu, X } from "lucide-react";
import type {
  BuildingRecord,
  CampusDataset,
  DepartmentRecord,
  FacilityRecord,
  HostelRecord,
  LayerVisibility,
  OsmBuildingMapSelection,
  OsmMatchRecord,
  OsmPoiClientItem,
  OsmSummary,
  SearchResultItem,
  SelectedEntity,
} from "@/lib/types";
import {
  resolveSatelliteProviderConfig,
  type BasemapMode,
  type BasemapOverlayState,
} from "@/lib/maps/basemap-config";
import { buildSearchIndex } from "@/lib/search";
import { CampusMap } from "@/features/map/CampusMap";
import { CampusSidebar } from "@/features/sidebar/CampusSidebar";
import { LocationInfoPanel } from "@/features/location-panel/LocationInfoPanel";
import { IndoorNavigatorModal } from "@/features/indoor/IndoorNavigatorModal";

import type { PublishedIndoorBundle } from "@/lib/data-loader";

interface CampusMapWorkspaceProps {
  dataset: CampusDataset;
  osmMatches: OsmMatchRecord[];
  osmSummary: OsmSummary;
  campusPois: OsmPoiClientItem[];
  namedOsmBuildings: OsmBuildingMapSelection[];
  publishedIndoor?: PublishedIndoorBundle;
}

const DEFAULT_CAMPUS_BBOX: [number, number, number, number] = [
  77.3974325, 23.206046, 77.4183623, 23.2208254,
];
const DEFAULT_CAMPUS_CENTER: [number, number] = [77.4083382, 23.2142858];

export function CampusMapWorkspace({
  dataset,
  osmMatches,
  osmSummary,
  campusPois,
  namedOsmBuildings,
  publishedIndoor,
}: CampusMapWorkspaceProps) {
  const campusBbox = osmSummary.campus_boundary?.bbox ?? DEFAULT_CAMPUS_BBOX;
  const campusCenter = osmSummary.campus_boundary?.centroid ?? DEFAULT_CAMPUS_CENTER;

  const searchIndex = useMemo(
    () => buildSearchIndex(dataset, campusPois, namedOsmBuildings),
    [dataset, campusPois, namedOsmBuildings]
  );

  const satelliteProvider = useMemo(() => resolveSatelliteProviderConfig(), []);
  const [basemapMode, setBasemapMode] = useState<BasemapMode>("standard");
  const [satelliteOpacity, setSatelliteOpacity] = useState(0.92);

  const [layerVisibility, setLayerVisibility] = useState<LayerVisibility>({
    campusBoundary: true,
    matchedBuildings: true,
    reviewBuildings: true,
    unidentifiedCampusBuildings: true,
    outsideContextBuildings: true,
    roads: true,
    walkingPaths: true,
    pois: true,
    entrances: true,
    labels: true,
    greenspaceAndWater: true,
    onlineOsmTiles: false,
  });

  const handleToggleBasemapOverlay = useCallback((key: keyof BasemapOverlayState) => {
    setLayerVisibility((prev) => {
      if (key === "buildings") {
        const nextVal = !prev.matchedBuildings;
        return {
          ...prev,
          matchedBuildings: nextVal,
          reviewBuildings: nextVal,
          unidentifiedCampusBuildings: nextVal,
        };
      }
      if (key === "roadsAndPaths") {
        const nextVal = !(prev.roads && prev.walkingPaths);
        return { ...prev, roads: nextVal, walkingPaths: nextVal };
      }
      if (key === "entrances") {
        return { ...prev, entrances: !prev.entrances };
      }
      if (key === "labels") {
        return { ...prev, labels: !prev.labels };
      }
      return { ...prev, campusBoundary: !prev.campusBoundary };
    });
  }, []);

  const [selected, setSelected] = useState<SelectedEntity | null>(null);
  const [indoorBuilding, setIndoorBuilding] = useState<BuildingRecord | null>(null);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [fitCampusSignal, setFitCampusSignal] = useState(0);
  const [focusTarget, setFocusTarget] = useState<{
    coordinates: [number, number];
    zoom?: number;
    seq: number;
  } | null>(null);

  const triggerFocus = useCallback((coordinates: [number, number], zoom?: number) => {
    setFocusTarget((prev) => ({
      coordinates,
      zoom,
      seq: (prev?.seq ?? 0) + 1,
    }));
  }, []);

  const handleToggleLayer = useCallback((key: keyof LayerVisibility) => {
    setLayerVisibility((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const handleSelectBuilding = useCallback(
    (building: BuildingRecord) => {
      setSelected({ kind: "building", building });
      setMobileDrawerOpen(false);
      if (building.centroid) {
        triggerFocus(building.centroid, 17.2);
      }
    },
    [triggerFocus]
  );

  const handleSelectBuildingById = useCallback(
    (buildingId: string) => {
      const b = dataset.buildings.find((x) => x.building_id === buildingId);
      if (b) handleSelectBuilding(b);
    },
    [dataset.buildings, handleSelectBuilding]
  );

  const handleSelectDepartment = useCallback(
    (department: DepartmentRecord) => {
      const linkedBuilding = department.building_id
        ? dataset.buildings.find((b) => b.building_id === department.building_id) ?? null
        : null;
      setSelected({ kind: "department", department, linkedBuilding });
      setMobileDrawerOpen(false);
      if (linkedBuilding?.centroid) {
        triggerFocus(linkedBuilding.centroid, 17.2);
      }
    },
    [dataset.buildings, triggerFocus]
  );

  const handleSelectHostel = useCallback(
    (hostel: HostelRecord) => {
      const linkedBuilding = hostel.building_id
        ? dataset.buildings.find((b) => b.building_id === hostel.building_id) ?? null
        : null;
      setSelected({ kind: "hostel", hostel, linkedBuilding });
      setMobileDrawerOpen(false);
      if (linkedBuilding?.centroid) {
        triggerFocus(linkedBuilding.centroid, 17.3);
      }
    },
    [dataset.buildings, triggerFocus]
  );

  const handleSelectFacility = useCallback(
    (facility: FacilityRecord) => {
      const linkedBuilding = facility.building_id
        ? dataset.buildings.find((b) => b.building_id === facility.building_id) ?? null
        : null;
      setSelected({ kind: "facility", facility, linkedBuilding });
      setMobileDrawerOpen(false);
      if (linkedBuilding?.centroid) {
        triggerFocus(linkedBuilding.centroid, 17.3);
      }
    },
    [dataset.buildings, triggerFocus]
  );

  const handleSelectBuildingFeature = useCallback(
    (osmSelection: OsmBuildingMapSelection) => {
      if (
        osmSelection.match_classification === "matched_manit_building" &&
        osmSelection.primary_building_id
      ) {
        const matched = dataset.buildings.find(
          (b) => b.building_id === osmSelection.primary_building_id
        );
        if (matched) {
          setSelected({ kind: "building", building: matched, activeOsmId: osmSelection.osm_id });
          triggerFocus(osmSelection.centroid, 17.3);
          return;
        }
      }
      setSelected({ kind: "osm_structure", osm: osmSelection });
      triggerFocus(osmSelection.centroid, 17.3);
    },
    [dataset.buildings, triggerFocus]
  );

  const handleSelectPoiFeature = useCallback(
    (poi: OsmPoiClientItem) => {
      setSelected({ kind: "osm_poi", poi });
      triggerFocus(poi.coordinates, 17.6);
    },
    [triggerFocus]
  );

  const handleSelectSearchResult = useCallback(
    (item: SearchResultItem) => {
      if (item.kind === "building" && item.buildingId) {
        handleSelectBuildingById(item.buildingId);
        return;
      }
      if (item.kind === "department" && item.departmentId) {
        const d = dataset.departments.find((x) => x.department_id === item.departmentId);
        if (d) handleSelectDepartment(d);
        return;
      }
      if (item.kind === "hostel" && item.hostelId) {
        const h = dataset.hostels.find((x) => x.hostel_id === item.hostelId);
        if (h) handleSelectHostel(h);
        return;
      }
      if (item.kind === "facility" && item.facilityId) {
        const f = dataset.facilities.find((x) => x.poi_id === item.facilityId);
        if (f) handleSelectFacility(f);
        return;
      }
      if ((item.kind === "room" || item.kind === "library_space") && item.buildingId) {
        const b = dataset.buildings.find((x) => x.building_id === item.buildingId);
        if (b) {
          handleSelectBuilding(b);
          setIndoorBuilding(b);
          return;
        }
      }
      if (item.kind === "osm_poi" && item.poiItem) {
        handleSelectPoiFeature(item.poiItem);
        setMobileDrawerOpen(false);
        return;
      }
      if (item.kind === "osm_structure" && item.osmStructure) {
        handleSelectBuildingFeature(item.osmStructure);
        setMobileDrawerOpen(false);
      }
    },
    [
      dataset.buildings,
      dataset.departments,
      dataset.facilities,
      dataset.hostels,
      handleSelectBuilding,
      handleSelectBuildingById,
      handleSelectBuildingFeature,
      handleSelectDepartment,
      handleSelectFacility,
      handleSelectHostel,
      handleSelectPoiFeature,
    ]
  );

  // Determine which OSM polygon IDs should be highlighted on the map
  const selectedOsmIds = useMemo(() => {
    if (!selected) return [];
    if (selected.kind === "building") {
      return selected.building.osm_ids;
    }
    if (
      (selected.kind === "department" ||
        selected.kind === "hostel" ||
        selected.kind === "facility") &&
      selected.linkedBuilding
    ) {
      return selected.linkedBuilding.osm_ids;
    }
    if (selected.kind === "osm_structure") {
      return [selected.osm.osm_id];
    }
    return [];
  }, [selected]);

  const selectedPoiOsmId = selected?.kind === "osm_poi" ? selected.poi.osm_id : null;

  const selectedBuildingId = useMemo(() => {
    if (!selected) return null;
    if (selected.kind === "building") return selected.building.building_id;
    if (
      (selected.kind === "department" ||
        selected.kind === "hostel" ||
        selected.kind === "facility") &&
      selected.linkedBuilding
    ) {
      return selected.linkedBuilding.building_id;
    }
    if (selected.kind === "osm_structure") return selected.osm.primary_building_id;
    return null;
  }, [selected]);

  return (
    <div className="relative flex h-dvh w-screen overflow-hidden bg-slate-100">
      {/* Desktop Left Sidebar */}
      <div className="hidden h-full w-[372px] shrink-0 md:block lg:w-[400px]">
        <CampusSidebar
          dataset={dataset}
          osmMatches={osmMatches}
          osmSummary={osmSummary}
          searchIndex={searchIndex}
          layerVisibility={layerVisibility}
          basemapMode={basemapMode}
          onChangeBasemapMode={setBasemapMode}
          satelliteConfigured={satelliteProvider.configured}
          selectedBuildingId={selectedBuildingId}
          onToggleLayer={handleToggleLayer}
          onSelectSearchResult={handleSelectSearchResult}
          onSelectBuilding={handleSelectBuilding}
          onSelectDepartment={handleSelectDepartment}
          onSelectHostel={handleSelectHostel}
          onSelectFacility={handleSelectFacility}
          onFitCampus={() => setFitCampusSignal((n) => n + 1)}
        />
      </div>

      {/* Mobile Top Bar */}
      <div className="pointer-events-none absolute top-3 right-3 left-3 z-30 flex items-center justify-between gap-2 md:hidden">
        <button
          type="button"
          onClick={() => setMobileDrawerOpen(true)}
          className="pointer-events-auto flex items-center gap-2 rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-xs font-semibold text-slate-900 shadow-lg backdrop-blur-md"
        >
          <Menu className="h-4 w-4 text-blue-600" />
          <span>MANIT Map &amp; Search</span>
        </button>

        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            aria-label="Open layers and directory"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white/95 text-slate-700 shadow-lg backdrop-blur-md"
          >
            <Layers className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setFitCampusSignal((n) => n + 1)}
            aria-label="Fit campus"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white/95 text-slate-700 shadow-lg backdrop-blur-md"
          >
            <Maximize2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Mobile Slide-Over Sidebar Drawer */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <div
            className="fixed inset-0 bg-slate-950/40 backdrop-blur-xs"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <div className="relative z-10 flex h-full w-[90vw] max-w-[380px] flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2">
              <span className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <Compass className="h-4 w-4 text-blue-600" />
                Campus Navigation
              </span>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="Close sidebar drawer"
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1">
              <CampusSidebar
                dataset={dataset}
                osmMatches={osmMatches}
                osmSummary={osmSummary}
                searchIndex={searchIndex}
                layerVisibility={layerVisibility}
                basemapMode={basemapMode}
                onChangeBasemapMode={setBasemapMode}
                satelliteConfigured={satelliteProvider.configured}
                selectedBuildingId={selectedBuildingId}
                onToggleLayer={handleToggleLayer}
                onSelectSearchResult={handleSelectSearchResult}
                onSelectBuilding={handleSelectBuilding}
                onSelectDepartment={handleSelectDepartment}
                onSelectHostel={handleSelectHostel}
                onSelectFacility={handleSelectFacility}
                onFitCampus={() => {
                  setFitCampusSignal((n) => n + 1);
                  setMobileDrawerOpen(false);
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Main Map Area */}
      <main className="relative min-w-0 flex-1">
        <CampusMap
          campusBbox={campusBbox}
          campusCenter={campusCenter}
          layerVisibility={layerVisibility}
          basemapMode={basemapMode}
          satelliteOpacity={satelliteOpacity}
          satelliteProvider={satelliteProvider}
          onChangeBasemapMode={setBasemapMode}
          onChangeSatelliteOpacity={setSatelliteOpacity}
          onToggleBasemapOverlay={handleToggleBasemapOverlay}
          selectedBuildingId={selectedBuildingId}
          selectedOsmIds={selectedOsmIds}
          selectedPoiOsmId={selectedPoiOsmId}
          focusTarget={focusTarget}
          fitCampusSignal={fitCampusSignal}
          namedLandmarks={namedOsmBuildings}
          onSelectBuildingFeature={handleSelectBuildingFeature}
          onSelectPoiFeature={handleSelectPoiFeature}
          onToggleOnlineTiles={() => {
            setBasemapMode("standard");
            handleToggleLayer("onlineOsmTiles");
          }}
        />

        {/* Selected Location Info Panel: right floating panel on desktop, bottom sheet on mobile */}
        {selected && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex justify-center md:inset-x-auto md:top-4 md:right-4 md:bottom-auto md:block">
            <div className="pointer-events-auto w-full md:w-auto">
              <LocationInfoPanel
                selected={selected}
                dataset={dataset}
                publishedIndoor={publishedIndoor}
                onClose={() => setSelected(null)}
                onOpenIndoor={(b) => setIndoorBuilding(b)}
                onFocusCoordinates={(coords) => triggerFocus(coords, 17.6)}
                onSelectBuildingById={handleSelectBuildingById}
              />
            </div>
          </div>
        )}
      </main>

      {/* Indoor Explorer Modal */}
      {indoorBuilding && (
        <IndoorNavigatorModal
          building={indoorBuilding}
          dataset={dataset}
          publishedIndoor={publishedIndoor}
          onClose={() => setIndoorBuilding(null)}
        />
      )}
    </div>
  );
}
