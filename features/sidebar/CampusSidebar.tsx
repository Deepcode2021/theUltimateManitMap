"use client";

import Link from "next/link";
import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  Building2,
  Compass,
  FileWarning,
  GraduationCap,
  Home,
  Layers,
  Lock,
  MapPin,
  Maximize2,
  ShieldAlert,
  Wrench,
} from "lucide-react";
import type {
  BuildingRecord,
  CampusDataset,
  DepartmentRecord,
  FacilityRecord,
  HostelRecord,
  LayerVisibility,
  OsmMatchRecord,
  OsmSummary,
  SearchResultItem,
} from "@/lib/types";
import type { BasemapMode } from "@/lib/maps/basemap-config";
import { UniversalSearchBar } from "@/features/search/UniversalSearchBar";
import { LayerControls } from "./LayerControls";
import { Badge, statusToTone } from "@/components/ui/Badge";

type SidebarTab = "explore" | "directory" | "layers" | "audit";
type DirectorySubTab = "buildings" | "departments" | "hostels" | "facilities" | "review";

interface CampusSidebarProps {
  dataset: CampusDataset;
  osmMatches: OsmMatchRecord[];
  osmSummary: OsmSummary;
  searchIndex: SearchResultItem[];
  layerVisibility: LayerVisibility;
  basemapMode?: BasemapMode;
  onChangeBasemapMode?: (mode: BasemapMode) => void;
  satelliteConfigured?: boolean;
  selectedBuildingId: string | null;
  onToggleLayer: (key: keyof LayerVisibility) => void;
  onSelectSearchResult: (item: SearchResultItem) => void;
  onSelectBuilding: (building: BuildingRecord) => void;
  onSelectDepartment: (dept: DepartmentRecord) => void;
  onSelectHostel: (hostel: HostelRecord) => void;
  onSelectFacility: (facility: FacilityRecord) => void;
  onFitCampus: () => void;
}

export function CampusSidebar({
  dataset,
  osmMatches,
  osmSummary,
  searchIndex,
  layerVisibility,
  basemapMode,
  onChangeBasemapMode,
  satelliteConfigured,
  selectedBuildingId,
  onToggleLayer,
  onSelectSearchResult,
  onSelectBuilding,
  onSelectDepartment,
  onSelectHostel,
  onSelectFacility,
  onFitCampus,
}: CampusSidebarProps) {
  const [activeTab, setActiveTab] = useState<SidebarTab>("explore");
  const [dirSubTab, setDirSubTab] = useState<DirectorySubTab>("buildings");
  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const b of dataset.buildings) {
      const topCat = b.category.split("/")[0].trim();
      counts.set(topCat, (counts.get(topCat) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [dataset.buildings]);

  const filteredBuildings = useMemo(() => {
    if (selectedCategory === "ALL") return dataset.buildings;
    return dataset.buildings.filter((b) =>
      b.category.toLowerCase().includes(selectedCategory.toLowerCase())
    );
  }, [dataset.buildings, selectedCategory]);

  const reviewMatches = useMemo(
    () => osmMatches.filter((m) => m.match_status === "review_needed"),
    [osmMatches]
  );

  const featuredIds = ["MANIT-B01", "MANIT-B06", "MANIT-B07", "MANIT-B24", "MANIT-B08", "MANIT-B18"];
  const featuredBuildings = useMemo(
    () =>
      featuredIds
        .map((id) => dataset.buildings.find((b) => b.building_id === id))
        .filter((b): b is BuildingRecord => Boolean(b)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dataset.buildings]
  );

  return (
    <aside className="flex h-full w-full flex-col border-r border-slate-200 bg-slate-50/95">
      {/* Brand Header */}
      <div className="border-b border-slate-200 bg-white px-4 pt-3.5 pb-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-700 to-teal-600 text-white shadow-sm">
              <Compass className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-sm font-bold tracking-tight text-slate-900">
                MANIT Digital Campus
              </h1>
              <p className="text-[11px] text-slate-500">
                Bhopal GIS &amp; Directory · v1.0 Dataset
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onFitCampus}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-blue-50 hover:text-blue-700"
            title="Fit campus boundary"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            Campus
          </button>
        </div>

        {/* Search Bar */}
        <div className="mt-3">
          <UniversalSearchBar
            searchIndex={searchIndex}
            onSelectResult={onSelectSearchResult}
          />
        </div>

        {/* Main Navigation Tabs */}
        <div className="mt-3 grid grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1">
          {(
            [
              { id: "explore", label: "Explore", icon: Compass },
              { id: "directory", label: "Directory", icon: Building2 },
              { id: "layers", label: "Layers", icon: Layers },
              { id: "audit", label: "Data Audit", icon: ShieldAlert },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold transition ${
                  active
                    ? "bg-white text-blue-700 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable Tab Content */}
      <div className="flex-1 overflow-y-auto p-3.5 custom-scrollbar">
        {activeTab === "explore" && (
          <div className="space-y-4">
            {/* Honesty Banner */}
            <div className="rounded-xl border border-blue-200 bg-blue-50/75 p-3">
              <div className="flex items-start gap-2">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
                <div className="text-xs leading-relaxed text-blue-950">
                  <span className="font-semibold">Evidence-first campus map:</span>{" "}
                  {osmSummary.counts.buildings_inside_campus} OSM footprints inside perimeter,{" "}
                  {dataset.summary.buildings_matched_osm_candidate} direct name matches,{" "}
                  {dataset.summary.buildings_osm_review_needed} ambiguous matches flagged for
                  review. Missing coordinates or floor plans are never guessed.
                </div>
              </div>
            </div>

            {/* Quick Category Pills */}
            <div>
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Building Categories
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab("directory");
                    setDirSubTab("buildings");
                  }}
                  className="text-xs font-medium text-blue-600 hover:underline"
                >
                  View all {dataset.summary.buildings_total}
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {categories.slice(0, 8).map(([cat, count]) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      setSelectedCategory(cat);
                      setActiveTab("directory");
                      setDirSubTab("buildings");
                    }}
                    className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 shadow-2xs transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800"
                  >
                    <span>{cat}</span>
                    <span className="text-[10px] text-slate-400">({count})</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Quick Campus Navigation Cards */}
            <div>
              <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Campus Sections
              </h2>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab("directory");
                    setDirSubTab("departments");
                  }}
                  className="flex flex-col items-start rounded-xl border border-slate-200 bg-white p-2.5 text-left transition hover:border-teal-300 hover:bg-teal-50/40"
                >
                  <GraduationCap className="h-4 w-4 text-teal-600" />
                  <span className="mt-1.5 text-xs font-semibold text-slate-900">Departments</span>
                  <span className="text-[11px] text-slate-500">
                    {dataset.summary.departments_total} units
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab("directory");
                    setDirSubTab("hostels");
                  }}
                  className="flex flex-col items-start rounded-xl border border-slate-200 bg-white p-2.5 text-left transition hover:border-indigo-300 hover:bg-indigo-50/40"
                >
                  <Home className="h-4 w-4 text-indigo-600" />
                  <span className="mt-1.5 text-xs font-semibold text-slate-900">Hostels</span>
                  <span className="text-[11px] text-slate-500">
                    {dataset.summary.hostels_total} hostels
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab("directory");
                    setDirSubTab("facilities");
                  }}
                  className="flex flex-col items-start rounded-xl border border-slate-200 bg-white p-2.5 text-left transition hover:border-amber-300 hover:bg-amber-50/40"
                >
                  <Wrench className="h-4 w-4 text-amber-600" />
                  <span className="mt-1.5 text-xs font-semibold text-slate-900">Facilities</span>
                  <span className="text-[11px] text-slate-500">
                    {dataset.summary.facilities_total} listed
                  </span>
                </button>
              </div>
            </div>

            {/* Key Landmarks */}
            <div>
              <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Key Campus Locations
              </h2>
              <div className="space-y-2">
                {featuredBuildings.map((b) => {
                  const isSel = selectedBuildingId === b.building_id;
                  return (
                    <button
                      key={b.building_id}
                      type="button"
                      onClick={() => onSelectBuilding(b)}
                      className={`w-full rounded-xl border p-2.5 text-left transition ${
                        isSel
                          ? "border-orange-400 bg-orange-50/70 shadow-xs"
                          : "border-slate-200 bg-white hover:border-blue-300 hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900">{b.name}</span>
                        <Badge tone={statusToTone(b.osm_match_status === "matched_osm_candidate" ? "OSM_CANDIDATE" : b.osm_match_status)}>
                          {b.osm_match_status === "matched_osm_candidate"
                            ? "On Map"
                            : b.osm_match_status === "review_needed"
                              ? "Review"
                              : "Unmapped"}
                        </Badge>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        {b.building_id} · {b.category}
                        {b.rooms.length > 0 ? ` · ${b.rooms.length} rooms listed` : ""}
                        {b.library_spaces_count > 0
                          ? ` · ${b.library_spaces_count} text spaces`
                          : ""}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Campus Overview Quick Facts */}
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Campus Snapshot (S06 / Historical)
              </h2>
              <dl className="mt-2 grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-lg bg-slate-50 p-2">
                  <dt className="text-[10px] text-slate-500">Established</dt>
                  <dd className="font-semibold text-slate-900">1960 (MACT)</dd>
                </div>
                <div className="rounded-lg bg-slate-50 p-2">
                  <dt className="text-[10px] text-slate-500">Campus Area</dt>
                  <dd className="font-semibold text-slate-900">650 acres (2011-12)</dd>
                </div>
                <div className="rounded-lg bg-slate-50 p-2">
                  <dt className="text-[10px] text-slate-500">OSM Buildings</dt>
                  <dd className="font-semibold text-slate-900">
                    {osmSummary.counts.buildings_inside_campus} inside wall
                  </dd>
                </div>
                <div className="rounded-lg bg-slate-50 p-2">
                  <dt className="text-[10px] text-slate-500">Floor Plans</dt>
                  <dd className="font-semibold text-rose-700">0 spatial plans</dd>
                </div>
              </dl>
            </div>
          </div>
        )}

        {activeTab === "directory" && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-1">
              {(
                [
                  { id: "buildings", label: `Buildings (${dataset.buildings.length})` },
                  { id: "departments", label: `Depts (${dataset.departments.length})` },
                  { id: "hostels", label: `Hostels (${dataset.hostels.length})` },
                  { id: "facilities", label: `Facilities (${dataset.facilities.length})` },
                  { id: "review", label: `Review (${reviewMatches.length})` },
                ] as const
              ).map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setDirSubTab(st.id)}
                  className={`rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${
                    dirSubTab === st.id
                      ? "border-blue-600 bg-blue-600 text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>

            {dirSubTab === "buildings" && (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <label htmlFor="cat-filter" className="text-xs font-medium text-slate-600">
                    Category:
                  </label>
                  <select
                    id="cat-filter"
                    value={selectedCategory}
                    onChange={(e) => setSelectedCategory(e.target.value)}
                    className="flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800 focus:border-blue-500 focus:outline-none"
                  >
                    <option value="ALL">All Categories ({dataset.buildings.length})</option>
                    {categories.map(([cat, cnt]) => (
                      <option key={cat} value={cat}>
                        {cat} ({cnt})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  {filteredBuildings.map((b) => {
                    const isSel = selectedBuildingId === b.building_id;
                    return (
                      <button
                        key={b.building_id}
                        type="button"
                        onClick={() => onSelectBuilding(b)}
                        className={`w-full rounded-xl border p-2.5 text-left transition ${
                          isSel
                            ? "border-orange-400 bg-orange-50/70"
                            : "border-slate-200 bg-white hover:border-blue-300 hover:bg-slate-50"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-900">{b.name}</span>
                          <Badge
                            tone={
                              b.osm_match_status === "matched_osm_candidate"
                                ? "osm"
                                : b.osm_match_status === "review_needed"
                                  ? "review"
                                  : "unavailable"
                            }
                          >
                            {b.osm_match_status === "matched_osm_candidate"
                              ? "Footprint"
                              : b.osm_match_status === "review_needed"
                                ? "Review"
                                : "No OSM"}
                          </Badge>
                        </div>
                        <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                          <span>
                            {b.building_id} · {b.category}
                          </span>
                          <span>{b.verification_status}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {dirSubTab === "departments" && (
              <div className="space-y-1.5">
                {dataset.departments.map((d) => (
                  <button
                    key={d.department_id}
                    type="button"
                    onClick={() => onSelectDepartment(d)}
                    className="w-full rounded-xl border border-slate-200 bg-white p-2.5 text-left transition hover:border-teal-300 hover:bg-slate-50"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900">{d.name}</span>
                      <Badge tone={d.building_id ? "partial" : "unavailable"}>
                        {d.building_id ?? "Unresolved"}
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {d.department_id} · {d.type} · {d.verification_status}
                    </p>
                  </button>
                ))}
              </div>
            )}

            {dirSubTab === "hostels" && (
              <div className="space-y-1.5">
                {dataset.hostels.map((h) => {
                  const linked = dataset.buildings.find((b) => b.building_id === h.building_id);
                  return (
                    <button
                      key={h.hostel_id}
                      type="button"
                      onClick={() => onSelectHostel(h)}
                      className="w-full rounded-xl border border-slate-200 bg-white p-2.5 text-left transition hover:border-indigo-300 hover:bg-slate-50"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900">
                          Hostel {h.hostel_number}
                          {h.official_name ? ` — ${h.official_name}` : ""}
                        </span>
                        <Badge tone={linked?.footprint_available ? "osm" : "unavailable"}>
                          {linked?.osm_match_status === "review_needed"
                            ? "Review"
                            : linked?.footprint_available
                              ? "On Map"
                              : "No OSM"}
                        </Badge>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        {h.hostel_id} · {h.gender} · {h.verification_status}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}

            {dirSubTab === "facilities" && (
              <div className="space-y-1.5">
                {dataset.facilities.map((f) => (
                  <button
                    key={f.poi_id}
                    type="button"
                    onClick={() => onSelectFacility(f)}
                    className="w-full rounded-xl border border-slate-200 bg-white p-2.5 text-left transition hover:border-amber-300 hover:bg-slate-50"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900">{f.name}</span>
                      <Badge tone={f.building_id ? "osm" : "unavailable"}>
                        {f.building_id ?? "No Coords"}
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {f.poi_id} · {f.type}
                      {f.note ? ` · ${f.note}` : ""}
                    </p>
                  </button>
                ))}
              </div>
            )}

            {dirSubTab === "review" && (
              <div className="space-y-2">
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
                  These OSM geometries have candidate links that are ambiguous, multi-polygon, or
                  conflicting in source records. Click any item to inspect all candidate polygons on
                  the map.
                </div>
                {reviewMatches.map((m) => {
                  const b = dataset.buildings.find((x) => x.building_id === m.building_id);
                  return (
                    <button
                      key={m.building_id}
                      type="button"
                      onClick={() => b && onSelectBuilding(b)}
                      className="w-full rounded-xl border border-amber-200 bg-white p-2.5 text-left transition hover:bg-amber-50/40"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900">
                          {m.building_name}
                        </span>
                        <Badge tone="review">{m.osm_ids.length} OSM candidate(s)</Badge>
                      </div>
                      <p className="mt-1 text-[11px] leading-snug text-slate-600">{m.reason}</p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeTab === "layers" && (
          <LayerControls
            visibility={layerVisibility}
            onChange={onToggleLayer}
            osmSummary={osmSummary}
            basemapMode={basemapMode}
            onChangeBasemapMode={onChangeBasemapMode}
            satelliteConfigured={satelliteConfigured}
          />
        )}

        {activeTab === "audit" && (
          <div className="space-y-4">
            {/* Survey Priority */}
            <div>
              <h2 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                Field Survey Priorities ({dataset.survey_priority.length})
              </h2>
              <div className="space-y-1.5">
                {dataset.survey_priority.slice(0, 6).map((sp, i) => (
                  <div
                    key={`${sp.building_id}-${i}`}
                    className="rounded-xl border border-slate-200 bg-white p-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">{sp.building}</span>
                      <Badge tone={sp.priority === "P0" ? "unavailable" : "partial"}>
                        {sp.priority}
                      </Badge>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-600">Need: {sp.capture}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Data Conflicts */}
            <div>
              <h2 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <FileWarning className="h-3.5 w-3.5 text-orange-600" />
                Known Source Conflicts ({dataset.conflicts.length})
              </h2>
              <div className="space-y-1.5">
                {dataset.conflicts.map((cf) => (
                  <div
                    key={cf.conflict_id}
                    className="rounded-xl border border-slate-200 bg-white p-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">{cf.topic}</span>
                      <Badge tone="review">{cf.conflict_id}</Badge>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-600">{cf.values_by_source}</p>
                    <p className="mt-1 text-[11px] font-medium text-slate-800">
                      Resolution: {cf.resolution_in_this_dataset}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* Sources */}
            <div>
              <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Documented Sources ({dataset.sources.length})
              </h2>
              <div className="space-y-1.5">
                {dataset.sources.map((src) => (
                  <div
                    key={src.source_id}
                    className="rounded-xl border border-slate-200 bg-white p-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        {src.source_id} · {src.title}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {src.organization} · Reliability: {src.reliability}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between border-t border-slate-200 bg-white px-4 py-2 text-[11px] text-slate-500">
        <span>Public Read-Only Map</span>
        <Link
          href="/admin"
          className="inline-flex items-center gap-1 font-semibold text-slate-700 hover:text-blue-700"
        >
          <Lock className="h-3 w-3" />
          Admin Editor
        </Link>
      </div>
    </aside>
  );
}
