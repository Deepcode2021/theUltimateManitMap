"use client";

import React from "react";
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  Compass,
  DoorOpen,
  ExternalLink,
  Layers,
  MapPin,
  ShieldCheck,
  X,
} from "lucide-react";
import type {
  BuildingRecord,
  CampusDataset,
  SelectedEntity,
} from "@/lib/types";
import type { PublishedIndoorBundle } from "@/lib/data-loader";
import { Badge, statusToTone } from "@/components/ui/Badge";

interface LocationInfoPanelProps {
  selected: SelectedEntity | null;
  dataset: CampusDataset;
  publishedIndoor?: PublishedIndoorBundle;
  onClose: () => void;
  onOpenIndoor: (building: BuildingRecord) => void;
  onFocusCoordinates: (coords: [number, number]) => void;
  onSelectBuildingById: (buildingId: string) => void;
}

export function LocationInfoPanel({
  selected,
  dataset,
  publishedIndoor,
  onClose,
  onOpenIndoor,
  onFocusCoordinates,
  onSelectBuildingById,
}: LocationInfoPanelProps) {
  if (!selected) return null;

  const sourceMap = new Map(dataset.sources.map((s) => [s.source_id, s]));

  const renderSourcePills = (ids: string[]) => {
    if (!ids.length) {
      return <span className="text-xs text-slate-500">Not documented</span>;
    }
    return (
      <div className="flex flex-wrap gap-1.5">
        {ids.map((sid) => {
          const src = sourceMap.get(sid);
          return (
            <span
              key={sid}
              title={src ? `${src.title ?? ""} (${src.reliability ?? ""})` : sid}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700"
            >
              {sid}
              {src?.organization ? ` · ${src.organization}` : ""}
            </span>
          );
        })}
      </div>
    );
  };

  // Resolve primary building if selected entity is building or linked to one
  const activeBuilding: BuildingRecord | null =
    selected.kind === "building"
      ? selected.building
      : selected.kind === "department" ||
          selected.kind === "hostel" ||
          selected.kind === "facility"
        ? selected.linkedBuilding
        : selected.kind === "osm_structure" && selected.osm.primary_building_id
          ? dataset.buildings.find((b) => b.building_id === selected.osm.primary_building_id) ??
            null
          : null;

  const relatedHostel =
    selected.kind === "hostel"
      ? selected.hostel
      : activeBuilding?.hostel_id
        ? dataset.hostels.find((h) => h.hostel_id === activeBuilding.hostel_id) ?? null
        : null;

  const relatedConflicts = dataset.conflicts.filter((cf) => {
    const targetName = (activeBuilding?.name ?? "").toLowerCase();
    const hostelNum = relatedHostel?.hostel_number ?? "";
    const text = `${cf.topic} ${cf.values_by_source} ${cf.resolution_in_this_dataset}`.toLowerCase();
    if (activeBuilding?.building_id === "MANIT-B02" && cf.conflict_id === "CF02") return true;
    if (activeBuilding?.building_id === "MANIT-B07" && cf.conflict_id === "CF07") return true;
    if (activeBuilding?.building_id === "MANIT-B10" && cf.conflict_id === "CF15") return true;
    if (hostelNum && text.includes(`hostel ${hostelNum.toLowerCase()}`)) return true;
    return Boolean(targetName && targetName.length > 6 && text.includes(targetName.slice(0, 10)));
  });

  // Render OSM-only structure or POI
  if (selected.kind === "osm_poi") {
    const { poi } = selected;
    return (
      <section
        aria-label="Selected Location Details"
        className="flex max-h-[75vh] w-full flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl md:max-h-[calc(100vh-2rem)] md:w-[376px] md:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3.5">
          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone="osm">OSM POI</Badge>
              <Badge tone={poi.inside_campus ? "verified" : "neutral"}>
                {poi.inside_campus ? "Inside Campus" : "Off-Campus Context"}
              </Badge>
            </div>
            <h2 className="mt-1.5 text-base font-bold text-slate-900">{poi.name}</h2>
            <p className="text-xs text-slate-500">
              {poi.category.replace(/_/g, " ")} · {poi.osm_id}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close panel"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4 text-xs custom-scrollbar">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="font-semibold text-slate-700">Coordinates (OSM)</div>
            <div className="mt-1 flex items-center justify-between">
              <span className="font-mono text-slate-800">
                {poi.coordinates[1].toFixed(6)}, {poi.coordinates[0].toFixed(6)}
              </span>
              <button
                type="button"
                onClick={() => onFocusCoordinates(poi.coordinates)}
                className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:underline"
              >
                <Compass className="h-3.5 w-3.5" /> Center
              </button>
            </div>
          </div>

          {poi.opening_hours && (
            <div className="rounded-xl border border-slate-200 p-3">
              <div className="font-semibold text-slate-700">Opening Hours (OSM)</div>
              <p className="mt-0.5 text-slate-800">{poi.opening_hours}</p>
            </div>
          )}

          {poi.website && (
            <div className="rounded-xl border border-slate-200 p-3">
              <div className="font-semibold text-slate-700">Website (OSM)</div>
              <a
                href={poi.website}
                target="_blank"
                rel="noreferrer"
                className="mt-0.5 inline-flex items-center gap-1 text-blue-600 hover:underline"
              >
                {poi.website} <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          )}

          <div>
            <h3 className="mb-1.5 font-semibold text-slate-700">Preserved OSM Tags</h3>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 font-mono text-[11px] text-slate-700">
              {Object.entries(poi.tags).map(([k, v]) => (
                <div key={k} className="truncate">
                  <span className="text-slate-500">{k}:</span> {v}
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-slate-600">
            Indoor mapping is not applicable to standalone outdoor OSM points of interest.
          </div>
        </div>
      </section>
    );
  }

  // Unidentified / OSM structure without direct activeBuilding OR review-linked OSM polygon
  if (selected.kind === "osm_structure" && !activeBuilding) {
    const { osm } = selected;
    return (
      <section
        aria-label="Selected OSM Structure"
        className="flex max-h-[75vh] w-full flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl md:max-h-[calc(100vh-2rem)] md:w-[376px] md:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3.5">
          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone={osm.inside_campus ? "unverified" : "neutral"}>
                {osm.inside_campus ? "Unidentified Campus Structure" : "Off-Campus OSM Structure"}
              </Badge>
            </div>
            <h2 className="mt-1.5 text-base font-bold text-slate-900">
              {osm.name ?? "Unidentified Building Footprint"}
            </h2>
            <p className="text-xs text-slate-500">{osm.osm_id}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close panel"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4 text-xs custom-scrollbar">
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-900">
            {osm.inside_campus
              ? "This polygon exists in OpenStreetMap inside the MANIT campus perimeter, but is not matched to a confirmed MANIT dataset building record. Do not assume its function without field verification."
              : "This structure lies outside the MANIT campus boundary in surrounding Bhopal neighborhoods and is shown strictly as spatial context."}
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="font-semibold text-slate-700">Location (OSM Centroid)</div>
            <div className="mt-1 flex items-center justify-between">
              <span className="font-mono text-slate-800">
                {osm.centroid[1].toFixed(6)}, {osm.centroid[0].toFixed(6)}
              </span>
              <button
                type="button"
                onClick={() => onFocusCoordinates(osm.centroid)}
                className="font-semibold text-blue-600 hover:underline"
              >
                Zoom to polygon
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 p-3">
            <div className="font-semibold text-slate-700">OSM Attributes</div>
            <p className="mt-1 text-slate-600">
              Building tag: <span className="font-medium text-slate-900">{osm.building ?? "yes"}</span>
              {" · "}
              Levels:{" "}
              <span className="font-medium text-slate-900">
                {osm.levels ?? "Not recorded in OSM"}
              </span>
            </p>
          </div>

          <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3 text-rose-900">
            <div className="flex items-center gap-1.5 font-semibold">
              <DoorOpen className="h-4 w-4" />
              Indoor Mapping Unavailable
            </div>
            <p className="mt-1">
              No verified building record, floor plan, or room directory is linked to this OSM
              structure.
            </p>
          </div>
        </div>
      </section>
    );
  }

  // Title & Metadata for Building, Department, Hostel, Facility
  const title =
    selected.kind === "department"
      ? selected.department.name
      : selected.kind === "hostel"
        ? `Hostel ${selected.hostel.hostel_number}${selected.hostel.official_name ? ` — ${selected.hostel.official_name}` : ""}`
        : selected.kind === "facility"
          ? selected.facility.name
          : activeBuilding?.name ?? "Campus Location";

  const entityId =
    selected.kind === "department"
      ? selected.department.department_id
      : selected.kind === "hostel"
        ? selected.hostel.hostel_id
        : selected.kind === "facility"
          ? selected.facility.poi_id
          : activeBuilding?.building_id ?? "UNKNOWN";

  const category =
    selected.kind === "department"
      ? `${selected.department.type} Department / Centre`
      : selected.kind === "hostel"
        ? `${selected.hostel.gender ?? "Unknown"} Hostel`
        : selected.kind === "facility"
          ? selected.facility.type ?? "Campus Facility"
          : activeBuilding?.category ?? "Building";

  const verificationStatus =
    selected.kind === "department"
      ? selected.department.verification_status
      : selected.kind === "hostel"
        ? selected.hostel.verification_status
        : activeBuilding?.verification_status ?? "PARTIALLY_VERIFIED";

  const sourceIds =
    selected.kind === "department"
      ? selected.department.source_ids
      : selected.kind === "hostel"
        ? selected.hostel.source_ids
        : selected.kind === "facility"
          ? selected.facility.source_ids
          : activeBuilding?.source_ids ?? [];

  const hasPublishedFloorPlans = Boolean(
    activeBuilding &&
      (activeBuilding.floors.some((fl) =>
        Boolean(publishedIndoor?.floorPlanUrls[fl.floor_id])
      ) ||
        (publishedIndoor?.indoorGeometries ?? []).some(
          (g) => g.building_id === activeBuilding.building_id
        ))
  );

  const canInspectIndoorData =
    activeBuilding &&
    (hasPublishedFloorPlans ||
      activeBuilding.floors.length > 0 ||
      activeBuilding.indoor_status !== "unavailable" ||
      Boolean(relatedHostel && relatedHostel.room_ranges.length > 0));

  return (
    <section
      aria-label="Selected Location Information"
      className="flex max-h-[75vh] w-full flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl md:max-h-[calc(100vh-2rem)] md:w-[392px] md:rounded-2xl"
    >
      {/* Header */}
      <div className="border-b border-slate-200 bg-gradient-to-r from-slate-50 to-white px-4 py-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone={statusToTone(verificationStatus)}>{verificationStatus}</Badge>
              {activeBuilding?.is_provisional && (
                <Badge tone="review">Provisional ID</Badge>
              )}
              {activeBuilding?.osm_match_status === "matched_osm_candidate" && (
                <Badge tone="osm">OSM Footprint</Badge>
              )}
              {activeBuilding?.osm_match_status === "review_needed" && (
                <Badge tone="review">OSM Match Review</Badge>
              )}
              {(!activeBuilding || activeBuilding.osm_match_status === "unmatched") && (
                <Badge tone="unavailable">No OSM Footprint</Badge>
              )}
            </div>
            <h2 className="mt-1.5 text-base font-bold leading-snug text-slate-900">{title}</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {entityId} · {category}
            </p>
            {activeBuilding?.alternate_names && (
              <p className="mt-0.5 text-[11px] text-slate-500">
                Also known as: {activeBuilding.alternate_names}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close details panel"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 space-y-3.5 overflow-y-auto p-4 text-xs custom-scrollbar">
        {/* Department / Facility unresolved building notice */}
        {selected.kind === "department" && !selected.linkedBuilding && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-900">
            <div className="font-semibold">Building Location Unresolved</div>
            <p className="mt-1">
              Dataset value: <span className="font-mono">{selected.department.building_raw}</span>.
              Floor, HOD office, and department office rooms are marked{" "}
              <span className="font-semibold">NOT FOUND</span> pending department survey.
            </p>
          </div>
        )}

        {selected.kind === "facility" && !selected.linkedBuilding && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-900">
            <div className="font-semibold">Facility Coordinates Not Available</div>
            <p className="mt-1">
              Facility existence is sourced, but campus building/coordinates are marked{" "}
              <span className="font-semibold">NOT FOUND</span> in the official dataset.
              {selected.facility.note ? ` Note: ${selected.facility.note}` : ""}
            </p>
          </div>
        )}

        {/* Linked Building Switcher if user clicked Dept/Hostel/Facility with a building */}
        {selected.kind !== "building" && activeBuilding && (
          <div className="flex items-center justify-between rounded-xl border border-blue-200 bg-blue-50/70 p-2.5">
            <div>
              <div className="text-[11px] font-semibold text-blue-900">
                Linked Building: {activeBuilding.name}
              </div>
              <div className="text-[10px] text-blue-700">{activeBuilding.building_id}</div>
            </div>
            <button
              type="button"
              onClick={() => onSelectBuildingById(activeBuilding.building_id)}
              className="rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
            >
              Inspect Building
            </button>
          </div>
        )}

        {/* Location & OSM Geometry Status */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 font-semibold text-slate-800">
              <MapPin className="h-3.5 w-3.5 text-blue-600" />
              Location &amp; Footprint
            </span>
            {activeBuilding?.centroid && (
              <button
                type="button"
                onClick={() => onFocusCoordinates(activeBuilding.centroid!)}
                className="font-semibold text-blue-600 hover:underline"
              >
                Center on map
              </button>
            )}
          </div>

          {activeBuilding?.centroid ? (
            <div className="mt-2 space-y-1.5">
              <div className="font-mono text-[11px] text-slate-700">
                OSM Centroid: {activeBuilding.centroid[1].toFixed(6)},{" "}
                {activeBuilding.centroid[0].toFixed(6)}
              </div>
              <div className="text-[11px] text-slate-600">
                OSM IDs:{" "}
                <span className="font-mono text-slate-800">
                  {activeBuilding.osm_ids.join(", ")}
                </span>
              </div>
              <p className="text-[11px] text-slate-600">{activeBuilding.osm_match_reason}</p>
              {selected.kind === "osm_structure" && selected.osm.linked_buildings.length > 0 && (
                <div className="pt-1">
                  <span className="text-[11px] font-semibold text-slate-700">
                    Selected OSM Polygon: {selected.osm.name ?? selected.osm.osm_id}
                  </span>
                  {selected.osm.levels && (
                    <span className="ml-1.5 text-[11px] text-slate-500">
                      ({selected.osm.levels} OSM levels)
                    </span>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="mt-1.5 text-slate-600">
              Coordinates &amp; building footprint:{" "}
              <span className="font-semibold text-rose-700">Not mapped / NOT FOUND</span> in
              dataset or current OSM extract.
            </div>
          )}
        </div>

        {/* Building Attributes Grid */}
        {activeBuilding && (
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl border border-slate-200 p-2.5">
              <div className="text-[10px] font-semibold uppercase text-slate-400">
                Floors (Dataset)
              </div>
              <div className="mt-0.5 font-semibold text-slate-900">
                {activeBuilding.floors_declared ?? "Not available"}
              </div>
              <div className="text-[10px] text-slate-500">{activeBuilding.floors_status}</div>
            </div>
            <div className="rounded-xl border border-slate-200 p-2.5">
              <div className="text-[10px] font-semibold uppercase text-slate-400">
                Verification
              </div>
              <div className="mt-0.5 font-semibold text-slate-900">
                {activeBuilding.verification_status}
              </div>
              <div className="text-[10px] text-slate-500">
                v0.1 claimed: {activeBuilding.v01_claimed_confidence ?? "n/a"}
              </div>
            </div>
          </div>
        )}

        {/* Available Departments */}
        {activeBuilding && (
          <div className="rounded-xl border border-slate-200 p-3">
            <div className="flex items-center gap-1.5 font-semibold text-slate-800">
              <Building2 className="h-3.5 w-3.5 text-teal-600" />
              Linked Departments / Institutes
            </div>
            {activeBuilding.departments.length > 0 ? (
              <ul className="mt-1.5 space-y-1">
                {activeBuilding.departments.map((d) => (
                  <li
                    key={d.department_id}
                    className="flex items-center justify-between rounded-lg bg-slate-50 px-2 py-1 text-[11px] text-slate-800"
                  >
                    <span>{d.name}</span>
                    <span className="font-mono text-[10px] text-slate-500">{d.department_id}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-slate-500">
                No verified department-to-building link recorded in `Departments.csv`.
              </p>
            )}
          </div>
        )}

        {/* Available Floors & Indoor Readiness */}
        {activeBuilding && (
          <div className="rounded-xl border border-slate-200 p-3">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-semibold text-slate-800">
                <Layers className="h-3.5 w-3.5 text-indigo-600" />
                Floors &amp; Indoor Spaces
              </span>
              <Badge
                tone={
                  hasPublishedFloorPlans
                    ? "verified"
                    : canInspectIndoorData
                      ? "partial"
                      : "unavailable"
                }
              >
                {hasPublishedFloorPlans
                  ? "Floor Maps Available"
                  : activeBuilding.floors.length > 0 &&
                      activeBuilding.indoor_status === "floors_initialized_no_plan"
                    ? `${activeBuilding.floors.length} Floors Defined`
                    : activeBuilding.indoor_status === "unavailable"
                      ? "Unavailable"
                      : "Partial Text Data"}
              </Badge>
            </div>

            {activeBuilding.floors.length > 0 ? (
              <div className="mt-2 flex flex-wrap gap-1">
                {activeBuilding.floors.map((fl) => {
                  const hasPlan = Boolean(publishedIndoor?.floorPlanUrls[fl.floor_id]);
                  return (
                    <span
                      key={fl.floor_id}
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                        hasPlan
                          ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                          : "border-slate-200 bg-slate-50 text-slate-700"
                      }`}
                    >
                      {fl.floor_name}
                      {hasPlan ? " · Map" : ""}
                    </span>
                  );
                })}
              </div>
            ) : (
              <p className="mt-1.5 text-slate-500">No verified floor list available.</p>
            )}

            <p className="mt-2 text-[11px] leading-relaxed text-slate-600">
              {activeBuilding.indoor_note}
            </p>

            {/* Indoor Navigation Entry Point Button */}
            <button
              type="button"
              onClick={() => onOpenIndoor(activeBuilding)}
              className={`mt-3 flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                canInspectIndoorData
                  ? "bg-blue-600 text-white shadow-xs hover:bg-blue-700"
                  : "border border-slate-200 bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              <DoorOpen className="h-4 w-4" />
              {hasPublishedFloorPlans
                ? `Open Indoor Map (${activeBuilding.floors.length || 1} floor${activeBuilding.floors.length === 1 ? "" : "s"})`
                : canInspectIndoorData
                  ? activeBuilding.floors.length > 0
                    ? `Open Floor Explorer (${activeBuilding.floors.length} floors)`
                    : "Open Indoor Explorer (Text/Room Data)"
                  : "Indoor Mapping Unavailable — View Status"}
            </button>
          </div>
        )}

        {/* Hostel Specifics */}
        {relatedHostel && (
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3">
            <div className="font-semibold text-indigo-950">
              Hostel Record ({relatedHostel.hostel_id})
            </div>
            <p className="mt-1 text-slate-700">
              Gender: <span className="font-medium">{relatedHostel.gender}</span> · Room Status:{" "}
              {relatedHostel.room_data_status}
            </p>
            {relatedHostel.allocation_historical && (
              <p className="mt-1 text-[11px] text-purple-800">
                Historical note: {relatedHostel.allocation_historical}
              </p>
            )}
            {relatedHostel.room_ranges.length > 0 && (
              <div className="mt-2 space-y-1">
                <div className="text-[11px] font-semibold text-indigo-900">
                  Room Ranges ({relatedHostel.room_ranges.length} blocks):
                </div>
                {relatedHostel.room_ranges.map((rr, idx) => (
                  <div
                    key={`${rr.block}-${idx}`}
                    className="rounded-lg border border-indigo-100 bg-white px-2 py-1 text-[11px]"
                  >
                    <span className="font-semibold">Block {rr.block}:</span>{" "}
                    {rr.room_range_or_space} ({rr.accommodation_type}, pub: {rr.published_count ?? "n/a"})
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Conflicts */}
        {relatedConflicts.length > 0 && (
          <div className="rounded-xl border border-orange-200 bg-orange-50 p-3 text-orange-950">
            <div className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="h-3.5 w-3.5 text-orange-600" />
              Data Conflict Notice
            </div>
            {relatedConflicts.map((cf) => (
              <div key={cf.conflict_id} className="mt-1.5 text-[11px]">
                <span className="font-semibold">{cf.conflict_id}:</span> {cf.values_by_source} →{" "}
                <span className="font-medium">{cf.resolution_in_this_dataset}</span>
              </div>
            ))}
          </div>
        )}

        {/* Notes & Provenance */}
        <div className="rounded-xl border border-slate-200 p-3">
          <div className="flex items-center gap-1.5 font-semibold text-slate-800">
            <ShieldCheck className="h-3.5 w-3.5 text-slate-600" />
            Provenance &amp; Notes
          </div>
          {activeBuilding?.mapping_note && (
            <p className="mt-1 text-[11px] text-slate-700">{activeBuilding.mapping_note}</p>
          )}
          {activeBuilding?.notes && (
            <p className="mt-1 flex items-start gap-1 text-[11px] text-slate-500">
              <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />
              <span>{activeBuilding.notes}</span>
            </p>
          )}
          <div className="mt-2">
            <div className="mb-1 text-[10px] font-semibold uppercase text-slate-400">Sources</div>
            {renderSourcePills(sourceIds)}
          </div>
        </div>
      </div>
    </section>
  );
}
