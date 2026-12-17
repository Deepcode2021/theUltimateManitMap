"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  Building2,
  DoorOpen,
  FileQuestion,
  Search,
  X,
} from "lucide-react";
import type { BuildingRecord, CampusDataset, FloorRecord } from "@/lib/types";
import type { PublishedIndoorBundle } from "@/lib/data-loader";
import { FloorSelector, type FloorTabOption } from "./FloorSelector";
import { Badge, statusToTone } from "@/components/ui/Badge";

function floorMatchesLabel(fl: FloorRecord, rawText: string | null | undefined): boolean {
  if (!rawText) return false;
  const text = rawText.trim().toLowerCase();
  const fid = fl.floor_id.trim().toLowerCase();
  const fname = (fl.floor_name ?? "").trim().toLowerCase();
  if (text === fid || (fname && text === fname)) return true;
  if (fname.includes("ground") && text.includes("ground")) return true;
  if ((fname.includes("first") || fname.includes("1st")) && (text.includes("first") || text.includes("1st"))) return true;
  if ((fname.includes("second") || fname.includes("2nd")) && (text.includes("second") || text.includes("2nd"))) return true;
  if ((fname.includes("third") || fname.includes("3rd")) && (text.includes("third") || text.includes("3rd"))) return true;
  return false;
}

interface IndoorNavigatorModalProps {
  building: BuildingRecord | null;
  dataset: CampusDataset;
  publishedIndoor?: PublishedIndoorBundle;
  onClose: () => void;
}

export function IndoorNavigatorModal({
  building,
  dataset,
  publishedIndoor,
  onClose,
}: IndoorNavigatorModalProps) {
  const [selectedFloor, setSelectedFloor] = useState<string>("ALL");
  const [roomQuery, setRoomQuery] = useState("");

  const librarySpaces = useMemo(() => {
    if (!building || building.building_id !== "MANIT-B06") return [];
    return dataset.library_spaces;
  }, [building, dataset.library_spaces]);

  const hostel = useMemo(() => {
    if (!building?.hostel_id) return null;
    return dataset.hostels.find((h) => h.hostel_id === building.hostel_id) ?? null;
  }, [building, dataset.hostels]);

  const buildingIndoorGeoms = useMemo(() => {
    if (!building || !publishedIndoor) return [];
    return publishedIndoor.indoorGeometries.filter(
      (g) => g.building_id === building.building_id
    );
  }, [building, publishedIndoor]);

  const floorOptions: FloorTabOption[] = useMemo(() => {
    if (!building) return [];

    // Prefer structured building floors so each floor displays its own floor map & rooms
    if (building.floors.length > 0) {
      const tabs: FloorTabOption[] = building.floors.map((fl) => {
        const geomCount = buildingIndoorGeoms.filter((g) => g.floor_id === fl.floor_id).length;
        const roomCount = building.rooms.filter(
          (rm) => rm.floor_id === fl.floor_id || floorMatchesLabel(fl, rm.floor)
        ).length;
        const libCount = librarySpaces.filter((sp) => floorMatchesLabel(fl, sp.floor)).length;
        const hasPlan = Boolean(publishedIndoor?.floorPlanUrls[fl.floor_id]);
        return {
          id: fl.floor_id,
          label: fl.floor_name ?? fl.floor_id,
          count: geomCount + roomCount + libCount,
          hasPlan,
          verificationStatus: fl.verification_status,
        };
      });

      const unmatchedLibCount = librarySpaces.filter(
        (sp) => !building.floors.some((fl) => floorMatchesLabel(fl, sp.floor))
      ).length;
      const unmatchedRoomCount = building.rooms.filter(
        (rm) =>
          !building.floors.some(
            (fl) => rm.floor_id === fl.floor_id || floorMatchesLabel(fl, rm.floor)
          )
      ).length;

      if (unmatchedLibCount + unmatchedRoomCount > 0) {
        tabs.push({
          id: "UNSPECIFIED",
          label: "Other / Unspecified",
          count: unmatchedLibCount + unmatchedRoomCount,
        });
      }
      return tabs;
    }

    if (librarySpaces.length > 0) {
      const counts = new Map<string, number>();
      for (const sp of librarySpaces) {
        const fl = sp.floor ?? "Unspecified";
        counts.set(fl, (counts.get(fl) ?? 0) + 1);
      }
      return [
        { id: "ALL", label: "All Floors", count: librarySpaces.length },
        ...Array.from(counts.entries()).map(([fl, count]) => ({
          id: fl,
          label: fl,
          count,
        })),
      ];
    }

    if (building.rooms.length > 0) {
      const counts = new Map<string, number>();
      for (const rm of building.rooms) {
        const fl = rm.floor ?? "Floor Unknown";
        counts.set(fl, (counts.get(fl) ?? 0) + 1);
      }
      return [
        { id: "ALL", label: "All Recorded", count: building.rooms.length },
        ...Array.from(counts.entries()).map(([fl, count]) => ({
          id: fl,
          label: fl,
          count,
        })),
      ];
    }

    return [];
  }, [building, buildingIndoorGeoms, librarySpaces, publishedIndoor]);

  const activeFloorId =
    floorOptions.some((f) => f.id === selectedFloor) ? selectedFloor : (floorOptions[0]?.id ?? "ALL");

  const activeFloorRecord = useMemo(() => {
    if (!building || building.floors.length === 0) return null;
    return (
      building.floors.find((fl) => fl.floor_id === activeFloorId) ??
      (activeFloorId === "UNSPECIFIED" ? null : building.floors[0])
    );
  }, [building, activeFloorId]);

  const filteredRooms = useMemo(() => {
    if (!building) return [];
    const q = roomQuery.trim().toLowerCase();
    return building.rooms.filter((rm) => {
      if (building.floors.length > 0) {
        if (activeFloorId === "UNSPECIFIED") {
          const matchesAny = building.floors.some(
            (fl) => rm.floor_id === fl.floor_id || floorMatchesLabel(fl, rm.floor)
          );
          if (matchesAny) return false;
        } else if (activeFloorRecord) {
          const matchesActive =
            rm.floor_id === activeFloorRecord.floor_id ||
            floorMatchesLabel(activeFloorRecord, rm.floor);
          if (!matchesActive) return false;
        }
      } else {
        const fl = rm.floor ?? "Floor Unknown";
        if (activeFloorId !== "ALL" && fl !== activeFloorId) return false;
      }
      if (!q) return true;
      return `${rm.room_number ?? ""} ${rm.room_name ?? ""} ${rm.room_type ?? ""} ${rm.department ?? ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [building, activeFloorId, activeFloorRecord, roomQuery]);

  const filteredLibSpaces = useMemo(() => {
    const q = roomQuery.trim().toLowerCase();
    return librarySpaces.filter((sp) => {
      if (building && building.floors.length > 0) {
        if (activeFloorId === "UNSPECIFIED") {
          if (building.floors.some((fl) => floorMatchesLabel(fl, sp.floor))) return false;
        } else if (activeFloorRecord) {
          if (!floorMatchesLabel(activeFloorRecord, sp.floor)) return false;
        }
      } else {
        const fl = sp.floor ?? "Unspecified";
        if (activeFloorId !== "ALL" && fl !== activeFloorId) return false;
      }
      if (!q) return true;
      return `${sp.space_name ?? ""} ${sp.space_type ?? ""} ${sp.part_as_sourced ?? ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [building, librarySpaces, activeFloorId, activeFloorRecord, roomQuery]);

  const missingEntries = useMemo(() => {
    if (!building) return [];
    const bid = building.building_id.toLowerCase();
    const bname = building.name.toLowerCase();
    return dataset.missing_data.filter((m) => {
      const scope = m["building / scope"].toLowerCase();
      return (
        scope.includes(bid) ||
        scope.includes(bname.slice(0, 8)) ||
        scope.includes("all buildings")
      );
    });
  }, [building, dataset.missing_data]);

  const surveyEntry = useMemo(() => {
    if (!building) return null;
    return (
      dataset.survey_priority.find((sp) =>
        sp.building_id.toLowerCase().includes(building.building_id.toLowerCase())
      ) ?? null
    );
  }, [building, dataset.survey_priority]);

  if (!building) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 backdrop-blur-xs sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`Indoor explorer for ${building.name}`}
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-4">
          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(() => {
                const hasAnyPublishedMap =
                  buildingIndoorGeoms.length > 0 ||
                  building.floors.some((fl) => Boolean(publishedIndoor?.floorPlanUrls[fl.floor_id]));
                if (hasAnyPublishedMap) {
                  return <Badge tone="verified">Floor Map Data Published</Badge>;
                }
                if (building.floors.length > 0) {
                  return (
                    <Badge tone="partial">
                      {building.floors.length} Floors Defined · Plans Pending
                    </Badge>
                  );
                }
                return <Badge tone="unavailable">Spatial Floor Plan Unavailable</Badge>;
              })()}
              <Badge tone={statusToTone(building.verification_status)}>
                {building.verification_status}
              </Badge>
              {surveyEntry && (
                <Badge tone={surveyEntry.priority === "P0" ? "unavailable" : "partial"}>
                  Survey {surveyEntry.priority}
                </Badge>
              )}
            </div>
            <h2 className="mt-1.5 flex items-center gap-2 text-lg font-bold text-slate-900">
              <Building2 className="h-5 w-5 text-blue-600" />
              {building.name} — Indoor Architecture
            </h2>
            <p className="text-xs text-slate-500">
              {building.building_id} · {building.category} · Declared floors:{" "}
              {building.floors_declared ?? "Not available"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close indoor explorer"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5 custom-scrollbar">
          {/* Interactive Floor Switcher right at the top when floors exist */}
          {floorOptions.length > 0 && (
            <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3 sm:flex-row sm:items-center sm:justify-between">
              <FloorSelector
                floors={floorOptions}
                selectedFloorId={activeFloorId}
                onSelectFloor={setSelectedFloor}
              />
              {(librarySpaces.length > 0 || building.rooms.length > 0) && (
                <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5">
                  <Search className="h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={roomQuery}
                    onChange={(e) => setRoomQuery(e.target.value)}
                    placeholder="Filter rooms / spaces..."
                    className="w-44 bg-transparent text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none"
                  />
                </div>
              )}
            </div>
          )}

          {/* Honest Per-Floor Map Canvas OR Floor-Specific Availability Card */}
          {(() => {
            const pubGeoms = activeFloorRecord
              ? buildingIndoorGeoms.filter((g) => g.floor_id === activeFloorRecord.floor_id)
              : buildingIndoorGeoms;
            const floorPlanUrl = activeFloorRecord
              ? publishedIndoor?.floorPlanUrls[activeFloorRecord.floor_id]
              : undefined;
            const dims = activeFloorRecord
              ? publishedIndoor?.floorDimensions[activeFloorRecord.floor_id] ?? {
                  width: 1000,
                  height: 700,
                }
              : { width: 1000, height: 700 };
            const isPdfPlan = Boolean(
              floorPlanUrl && floorPlanUrl.toLowerCase().includes(".pdf")
            );
            const floorLabel = activeFloorRecord?.floor_name ?? activeFloorRecord?.floor_id ?? "Building";

            if (pubGeoms.length > 0 || floorPlanUrl) {
              return (
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-slate-800">
                      {floorLabel} — Indoor Floor Map ({pubGeoms.length} feature(s))
                    </span>
                    <span className="font-mono text-[11px] text-slate-500">
                      {activeFloorRecord ? `${activeFloorRecord.floor_id} · ` : ""}
                      Floor-local canvas ({dims.width} × {dims.height})
                    </span>
                  </div>
                  {isPdfPlan && floorPlanUrl && (
                    <div className="mb-2 flex items-center justify-between rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs text-blue-900">
                      <span>Uploaded PDF floor plan attached for {floorLabel}.</span>
                      <a
                        href={floorPlanUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="font-semibold underline"
                      >
                        Open PDF in new tab
                      </a>
                    </div>
                  )}
                  <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-white">
                    {floorPlanUrl && !isPdfPlan && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={floorPlanUrl}
                        alt={`${building.name} ${floorLabel} floor plan`}
                        className="pointer-events-none absolute inset-0 h-full w-full object-contain opacity-80"
                      />
                    )}
                    <svg viewBox={`0 0 ${dims.width} ${dims.height}`} className="relative z-10 aspect-[10/7] w-full">
                      {pubGeoms.map((g) => {
                        const pts = g.local_geom.points;
                        if (g.local_geom.kind === "polygon") {
                          return (
                            <g key={g.indoor_geom_id}>
                              <polygon
                                points={pts.map((p) => p.join(",")).join(" ")}
                                fill="#2563eb"
                                fillOpacity={0.22}
                                stroke="#1d4ed8"
                                strokeWidth={2}
                              />
                              {g.label && pts[0] && (
                                <text
                                  x={pts[0][0] + 8}
                                  y={pts[0][1] + 18}
                                  fontSize={13}
                                  fontWeight={700}
                                  fill="#0f172a"
                                >
                                  {g.label}
                                </text>
                              )}
                            </g>
                          );
                        }
                        if (g.local_geom.kind === "polyline") {
                          return (
                            <polyline
                              key={g.indoor_geom_id}
                              points={pts.map((p) => p.join(",")).join(" ")}
                              fill="none"
                              stroke="#0d9488"
                              strokeWidth={3.5}
                            />
                          );
                        }
                        return (
                          pts[0] && (
                            <g key={g.indoor_geom_id}>
                              <circle cx={pts[0][0]} cy={pts[0][1]} r={7} fill="#ea580c" />
                              {g.label && (
                                <text
                                  x={pts[0][0] + 10}
                                  y={pts[0][1] + 4}
                                  fontSize={12}
                                  fontWeight={600}
                                  fill="#0f172a"
                                >
                                  {g.label}
                                </text>
                              )}
                            </g>
                          )
                        );
                      })}
                    </svg>
                  </div>
                </div>
              );
            }

            return (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-5">
                <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
                    <FileQuestion className="h-6 w-6" />
                  </div>
                  <div className="text-xs leading-relaxed text-slate-700">
                    <div className="text-sm font-bold text-slate-900">
                      {activeFloorRecord
                        ? `No Floor Plan Uploaded Yet for ${floorLabel}`
                        : "Interactive Floor-Plan Geometry Not Available"}
                    </div>
                    <p className="mt-1">
                      {activeFloorRecord?.notes ?? building.indoor_note}
                    </p>
                    <p className="mt-1 text-slate-500">
                      Admins can upload an image/SVG/PDF floor plan and trace room polygons specifically for{" "}
                      <span className="font-mono">
                        {activeFloorRecord ? activeFloorRecord.floor_id : building.building_id}
                      </span>{" "}
                      in <span className="font-mono">/admin/floors</span>. Synthetic layouts are never invented.
                    </p>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Room / Space Listings for Selected Floor */}
          {(librarySpaces.length > 0 || building.rooms.length > 0) && (
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">

              {/* Library Spaces Table (MANIT-B06) */}
              {librarySpaces.length > 0 && (
                <div>
                  <div className="mb-2 text-xs font-semibold text-slate-700">
                    Recorded Text-Level Library Spaces ({filteredLibSpaces.length} of{" "}
                    {librarySpaces.length})
                  </div>
                  <div className="max-h-64 overflow-y-auto rounded-xl border border-slate-200 custom-scrollbar">
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 bg-slate-100 text-[11px] font-semibold text-slate-600">
                        <tr>
                          <th className="px-3 py-2">Space</th>
                          <th className="px-3 py-2">Section</th>
                          <th className="px-3 py-2">Floor</th>
                          <th className="px-3 py-2">Type</th>
                          <th className="px-3 py-2">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredLibSpaces.map((sp) => (
                          <tr key={sp.space_id} className="hover:bg-slate-50">
                            <td className="px-3 py-2 font-medium text-slate-900">
                              {sp.space_name}
                            </td>
                            <td className="px-3 py-2 text-slate-600">{sp.part_as_sourced}</td>
                            <td className="px-3 py-2 text-slate-700">{sp.floor}</td>
                            <td className="px-3 py-2 text-slate-600">{sp.space_type}</td>
                            <td className="px-3 py-2">
                              <Badge tone={statusToTone(sp.verification_status)}>
                                {sp.verification_status}
                              </Badge>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Verified / Unverified Room Records */}
              {building.rooms.length > 0 && (
                <div>
                  <div className="mb-2 text-xs font-semibold text-slate-700">
                    Recorded Rooms ({filteredRooms.length} of {building.rooms.length})
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {filteredRooms.map((rm) => (
                      <div
                        key={rm.room_id}
                        className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="flex items-center gap-1.5 font-bold text-slate-900">
                            <DoorOpen className="h-3.5 w-3.5 text-blue-600" />
                            {rm.room_number}
                            {rm.room_name ? ` — ${rm.room_name}` : ""}
                          </span>
                          <Badge tone={statusToTone(rm.verification_status)}>
                            {rm.verification_status}
                          </Badge>
                        </div>
                        <p className="mt-1 text-slate-700">
                          {rm.room_type} · {rm.department}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          Floor: {rm.floor ?? "Not stated (do not infer from room number)"}
                        </p>
                        {rm.evidence && (
                          <p className="mt-1 text-[11px] text-slate-500">
                            Evidence: {rm.evidence}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Hostel Room Range Matrix */}
          {hostel && hostel.room_ranges.length > 0 && (
            <div className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-4">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wide text-indigo-950">
                  Block &amp; Room Number Ranges ({hostel.hostel_id})
                </h3>
                <Badge tone="review">Unverified · Count Conflicts Exist</Badge>
              </div>
              <div className="overflow-x-auto rounded-xl border border-indigo-100 bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="bg-indigo-50/70 text-[11px] font-semibold text-indigo-950">
                    <tr>
                      <th className="px-3 py-2">Block</th>
                      <th className="px-3 py-2">Room Range / Spaces</th>
                      <th className="px-3 py-2">Type</th>
                      <th className="px-3 py-2">Published</th>
                      <th className="px-3 py-2">Computed</th>
                      <th className="px-3 py-2">Diff</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-indigo-50">
                    {hostel.room_ranges.map((rr, i) => (
                      <tr key={`${rr.block}-${i}`}>
                        <td className="px-3 py-2 font-semibold">{rr.block}</td>
                        <td className="px-3 py-2 font-mono text-[11px]">
                          {rr.room_range_or_space}
                        </td>
                        <td className="px-3 py-2">{rr.accommodation_type}</td>
                        <td className="px-3 py-2">{rr.published_count ?? "—"}</td>
                        <td className="px-3 py-2">{rr.count_computed_from_ranges ?? "—"}</td>
                        <td className="px-3 py-2 font-semibold text-amber-700">
                          {rr.difference ?? "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Missing Data & Next Survey Steps */}
          {(missingEntries.length > 0 || surveyEntry) && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 text-xs">
              <div className="flex items-center gap-1.5 font-bold text-amber-950">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                Known Data Gaps &amp; Survey Plan
              </div>
              {surveyEntry && (
                <p className="mt-1.5 text-amber-900">
                  <span className="font-semibold">Priority {surveyEntry.priority} Capture:</span>{" "}
                  {surveyEntry.capture}
                </p>
              )}
              <ul className="mt-2 space-y-1.5 text-amber-900">
                {missingEntries.map((m, idx) => (
                  <li key={idx} className="rounded-lg bg-white/80 p-2">
                    <span className="font-semibold">{m["building / scope"]}:</span> Missing{" "}
                    {m.missing}.{" "}
                    <span className="text-slate-600">Best next source: {m.best_next_source}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
