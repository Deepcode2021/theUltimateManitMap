"use client";

import React, { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowUpRight,
  DoorOpen,
  FileUp,
  Layers,
  Plus,
  Route,
  Save,
  Square,
  Tag,
  Trash2,
  UploadCloud,
} from "lucide-react";
import type {
  AdminProfile,
  IndoorFeatureKind,
  IndoorGeometryRecord,
  ManagedBuilding,
  ManagedDepartment,
  ManagedFloor,
  ManagedRoom,
  SystemSettingsState,
} from "@/lib/admin/types";
import { hasAdminPermission } from "@/lib/admin/permissions";
import { validateUploadMetadata } from "@/lib/admin/validation";
import { Badge } from "@/components/ui/Badge";

interface FloorEditorClientProps {
  profile: AdminProfile;
  settings: SystemSettingsState;
  buildings: ManagedBuilding[];
  floors: ManagedFloor[];
  rooms: ManagedRoom[];
  departments: ManagedDepartment[];
  indoorGeometries: IndoorGeometryRecord[];
  floorPlanPublicUrls: Record<string, string>;
  initialBuildingId?: string;
  initialFloorId?: string;
}

const FEATURE_COLORS: Record<IndoorFeatureKind, string> = {
  room_polygon: "#2563eb",
  corridor: "#0d9488",
  door: "#ea580c",
  stairs: "#7c3aed",
  lift: "#db2777",
  wall: "#334155",
  label: "#0f172a",
};

export function FloorEditorClient({
  profile,
  settings,
  buildings,
  floors,
  rooms,
  indoorGeometries,
  floorPlanPublicUrls,
  initialBuildingId,
  initialFloorId,
}: FloorEditorClientProps) {
  const router = useRouter();
  const svgRef = useRef<SVGSVGElement | null>(null);

  const activeBuildings = useMemo(() => buildings.filter((b) => !b.archived_at), [buildings]);
  const [selectedBuildingId, setSelectedBuildingId] = useState<string>(() => {
    if (
      initialBuildingId &&
      activeBuildings.some((b) => b.building_id === initialBuildingId)
    ) {
      return initialBuildingId;
    }
    return activeBuildings[0]?.building_id ?? "";
  });

  const buildingFloors = useMemo(
    () =>
      floors
        .filter((f) => f.building_id === selectedBuildingId && !f.archived_at)
        .sort((a, b) => a.floor_order - b.floor_order),
    [floors, selectedBuildingId]
  );

  const [selectedFloorId, setSelectedFloorId] = useState<string>(() => {
    if (
      initialFloorId &&
      buildingFloors.some((f) => f.floor_id === initialFloorId)
    ) {
      return initialFloorId;
    }
    return buildingFloors[0]?.floor_id ?? "";
  });

  const activeFloor = useMemo(
    () =>
      buildingFloors.find((f) => f.floor_id === selectedFloorId) ??
      buildingFloors[0] ??
      null,
    [buildingFloors, selectedFloorId]
  );

  const floorRooms = useMemo(
    () =>
      rooms.filter(
        (r) =>
          r.building_id === selectedBuildingId &&
          (!activeFloor || r.floor_id === activeFloor.floor_id || !r.floor_id)
      ),
    [rooms, selectedBuildingId, activeFloor]
  );

  const floorGeoms = useMemo(
    () =>
      activeFloor
        ? indoorGeometries.filter(
            (g) => g.floor_id === activeFloor.floor_id && !g.archived_at
          )
        : [],
    [indoorGeometries, activeFloor]
  );

  // Add/Edit Floor Form
  const [showFloorModal, setShowFloorModal] = useState(false);
  const [floorForm, setFloorForm] = useState({
    floor_id: "",
    floor_name: "Ground Floor",
    floor_number: "0",
    floor_order: "0",
    local_width: "1000",
    local_height: "700",
  });

  // Drawing Tool on Floor-Local Coordinate Canvas
  const [drawKind, setDrawKind] = useState<IndoorFeatureKind>("room_polygon");
  const [draftPoints, setDraftPoints] = useState<[number, number][]>([]);
  const [linkedRoomId, setLinkedRoomId] = useState("");
  const [geomLabel, setGeomLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmArchiveIndoorId, setConfirmArchiveIndoorId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const canEdit = hasAdminPermission(profile, "edit_draft", settings);
  const canPublish = hasAdminPermission(profile, "publish_direct", settings);
  const canArchive = hasAdminPermission(profile, "archive_restore", settings);

  const localW = activeFloor?.local_width ?? 1000;
  const localH = activeFloor?.local_height ?? 700;
  const backgroundUrl = activeFloor ? floorPlanPublicUrls[activeFloor.floor_id] : undefined;

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!activeFloor || !svgRef.current || !canEdit) return;
    const rect = svgRef.current.getBoundingClientRect();
    const x = Math.round(((e.clientX - rect.left) / rect.width) * localW);
    const y = Math.round(((e.clientY - rect.top) / rect.height) * localH);
    const clampedX = Math.max(0, Math.min(localW, x));
    const clampedY = Math.max(0, Math.min(localH, y));

    if (drawKind === "door" || drawKind === "stairs" || drawKind === "lift" || drawKind === "label") {
      setDraftPoints([[clampedX, clampedY]]);
    } else {
      setDraftPoints((prev) => [...prev, [clampedX, clampedY]]);
    }
  };

  const handleSaveFloor = async (mode: "DRAFT" | "PUBLISH") => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/entities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entityType: "floor",
          mode,
          data: {
            floor_id: floorForm.floor_id.trim(),
            building_id: selectedBuildingId,
            floor_name: floorForm.floor_name.trim(),
            floor_number:
              floorForm.floor_number.trim() === "" ? null : Number(floorForm.floor_number),
            floor_order: Number(floorForm.floor_order) || 0,
            local_width: Number(floorForm.local_width) || 1000,
            local_height: Number(floorForm.local_height) || 700,
          },
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Failed to save floor.");

      setSelectedFloorId(floorForm.floor_id.trim());
      setShowFloorModal(false);
      setFeedback({ kind: "ok", text: `Floor ${floorForm.floor_id} saved (${mode}).` });
      router.refresh();
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to save floor.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleUploadFloorPlan = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeFloor) return;

    const check = validateUploadMetadata(file.type, file.size);
    if (!check.valid) {
      setFeedback({ kind: "err", text: check.error ?? "Invalid file." });
      return;
    }

    setBusy(true);
    setFeedback(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("building_id", activeFloor.building_id);
      fd.append("floor_id", activeFloor.floor_id);

      const res = await fetch("/api/admin/upload", { method: "POST", body: fd });
      const json = (await res.json()) as { error?: string; storagePath?: string };
      if (!res.ok) throw new Error(json.error ?? "Upload failed.");

      setFeedback({
        kind: "ok",
        text: `Floor plan uploaded to ${json.storagePath}.`,
      });
      router.refresh();
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Upload failed.",
      });
    } finally {
      setBusy(false);
      e.target.value = "";
    }
  };

  const handleSaveIndoorFeature = async (mode: "DRAFT" | "PUBLISH") => {
    if (!activeFloor || draftPoints.length === 0) return;

    const geomKind =
      drawKind === "room_polygon"
        ? "polygon"
        : drawKind === "corridor" || drawKind === "wall"
          ? "polyline"
          : "point";

    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/geometries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scope: "indoor",
          payload: {
            building_id: activeFloor.building_id,
            floor_id: activeFloor.floor_id,
            room_id: linkedRoomId || null,
            feature_kind: drawKind,
            local_geom: { kind: geomKind, points: draftPoints },
            label: geomLabel.trim() || null,
            mode,
          },
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Failed to save indoor feature.");

      setDraftPoints([]);
      setGeomLabel("");
      setFeedback({
        kind: "ok",
        text: `Saved indoor ${drawKind} geometry (${mode}).`,
      });
      router.refresh();
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to save indoor feature.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleArchiveIndoorFeature = async (indoorGeomId: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/geometries", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: "indoor", id: indoorGeomId }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Failed to archive indoor feature.");
      setConfirmArchiveIndoorId(null);
      setFeedback({
        kind: "ok",
        text: "Archived indoor floor feature cleanly.",
      });
      router.refresh();
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to archive indoor feature.",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
            <Layers className="h-6 w-6 text-indigo-600" />
            Indoor Floor &amp; Plan Editor
          </h1>
          <p className="text-sm text-slate-500">
            Floor-local coordinate mapping (independent from geographic lat/lng) with separate
            floor-plan image/PDF underlay.
          </p>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={() => {
              const nextOrder = buildingFloors.length;
              const suffix = nextOrder === 0 ? "G" : String(nextOrder);
              const defaultName =
                nextOrder === 0
                  ? "Ground Floor"
                  : nextOrder === 1
                    ? "First Floor"
                    : nextOrder === 2
                      ? "Second Floor"
                      : `Floor ${nextOrder}`;
              setFloorForm({
                floor_id: `FLR-${selectedBuildingId.replace("MANIT-", "")}-${suffix}`,
                floor_name: defaultName,
                floor_number: String(nextOrder),
                floor_order: String(nextOrder),
                local_width: "1000",
                local_height: "700",
              });
              setShowFloorModal(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            Add Floor
          </button>
        )}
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

      {/* Building & Floor Selector Bar */}
      <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-3">
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">Building</label>
          <select
            value={selectedBuildingId}
            onChange={(e) => {
              setSelectedBuildingId(e.target.value);
              setSelectedFloorId("");
              setDraftPoints([]);
            }}
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
          >
            {activeBuildings.map((b) => (
              <option key={b.building_id} value={b.building_id}>
                {b.building_id} — {b.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">Floor</label>
          <select
            value={activeFloor?.floor_id ?? ""}
            onChange={(e) => {
              setSelectedFloorId(e.target.value);
              setDraftPoints([]);
            }}
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
          >
            {buildingFloors.length === 0 ? (
              <option value="">No floors created for this building</option>
            ) : (
              buildingFloors.map((fl) => (
                <option key={fl.floor_id} value={fl.floor_id}>
                  {fl.floor_name} ({fl.floor_id})
                  {floorPlanPublicUrls[fl.floor_id] ? " [Plan Uploaded]" : ""} · {fl.publish_status}
                </option>
              ))
            )}
          </select>
        </div>

        <div className="flex items-end">
          <label
            className={`inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 ${
              !activeFloor || !canEdit ? "pointer-events-none opacity-50" : ""
            }`}
          >
            <FileUp className="h-4 w-4 text-blue-600" />
            <span>Upload Floor Plan (PDF/SVG/Image)</span>
            <input
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.svg,.webp"
              onChange={handleUploadFloorPlan}
              className="hidden"
            />
          </label>
        </div>
      </div>

      {!activeFloor ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-600">
          No verified or draft floors exist for <strong>{selectedBuildingId}</strong> yet. Click{" "}
          <strong>Add Floor</strong> above to create a floor and attach a verified floor plan.
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-3">
          {/* Interactive Floor-Local Coordinate Canvas */}
          <div className="space-y-3 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: "room_polygon", label: "Room Polygon", icon: Square },
                    { id: "corridor", label: "Corridor", icon: Route },
                    { id: "door", label: "Door", icon: DoorOpen },
                    { id: "stairs", label: "Stairs", icon: ArrowUpRight },
                    { id: "lift", label: "Lift", icon: Layers },
                    { id: "label", label: "Room Label", icon: Tag },
                  ] as const
                ).map((t) => {
                  const Icon = t.icon;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setDrawKind(t.id);
                        setDraftPoints([]);
                      }}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                        drawKind === t.id
                          ? "bg-indigo-600 text-white"
                          : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {t.label}
                    </button>
                  );
                })}
              </div>
              <span className="font-mono text-[11px] text-slate-500">
                Local Canvas: {localW} × {localH} units
              </span>
            </div>

            <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-slate-900/5">
              {/* Floor-Plan Background Layer (kept cleanly separate from geometry layer) */}
              {backgroundUrl && activeFloor.floor_plan_mime !== "application/pdf" && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={backgroundUrl}
                  alt={`${activeFloor.floor_name} plan`}
                  className="pointer-events-none absolute inset-0 h-full w-full object-contain opacity-80"
                />
              )}
              {backgroundUrl && activeFloor.floor_plan_mime === "application/pdf" && (
                <div className="border-b border-blue-200 bg-blue-50 px-3 py-1.5 text-xs text-blue-900">
                  Attached PDF floor plan:{" "}
                  <a
                    href={backgroundUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold underline"
                  >
                    Open {activeFloor.floor_plan_path}
                  </a>
                </div>
              )}

              {/* Interactive Floor-Local SVG Vector Layer */}
              <svg
                ref={svgRef}
                viewBox={`0 0 ${localW} ${localH}`}
                onClick={handleSvgClick}
                className="relative z-10 aspect-[10/7] w-full cursor-crosshair bg-grid-slate-200"
              >
                <defs>
                  <pattern id="indoorGrid" width="50" height="50" patternUnits="userSpaceOnUse">
                    <path
                      d="M 50 0 L 0 0 0 50"
                      fill="none"
                      stroke="rgba(148,163,184,0.28)"
                      strokeWidth="1"
                    />
                  </pattern>
                </defs>
                <rect width={localW} height={localH} fill="url(#indoorGrid)" />

                {/* Saved Indoor Geometries */}
                {floorGeoms.map((g) => {
                  const color = FEATURE_COLORS[g.feature_kind];
                  const pts = g.local_geom.points;
                  if (g.local_geom.kind === "polygon") {
                    return (
                      <g key={g.indoor_geom_id}>
                        <polygon
                          points={pts.map((p) => p.join(",")).join(" ")}
                          fill={color}
                          fillOpacity={0.22}
                          stroke={color}
                          strokeWidth={2.5}
                        />
                        {g.label && pts[0] && (
                          <text
                            x={pts[0][0] + 8}
                            y={pts[0][1] + 18}
                            fontSize={14}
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
                        stroke={color}
                        strokeWidth={4}
                        strokeDasharray="6 4"
                      />
                    );
                  }
                  const pt = pts[0];
                  return pt ? (
                    <g key={g.indoor_geom_id}>
                      <circle cx={pt[0]} cy={pt[1]} r={8} fill={color} stroke="#fff" strokeWidth={2} />
                      {g.label && (
                        <text x={pt[0] + 12} y={pt[1] + 4} fontSize={13} fontWeight={600} fill="#0f172a">
                          {g.label}
                        </text>
                      )}
                    </g>
                  ) : null;
                })}

                {/* Active Sketch Points */}
                {draftPoints.length > 0 && (
                  <g>
                    {drawKind === "room_polygon" && draftPoints.length >= 3 && (
                      <polygon
                        points={draftPoints.map((p) => p.join(",")).join(" ")}
                        fill="#f97316"
                        fillOpacity={0.3}
                        stroke="#ea580c"
                        strokeWidth={2.5}
                      />
                    )}
                    {drawKind !== "room_polygon" && draftPoints.length >= 2 && (
                      <polyline
                        points={draftPoints.map((p) => p.join(",")).join(" ")}
                        fill="none"
                        stroke="#ea580c"
                        strokeWidth={3}
                      />
                    )}
                    {draftPoints.map((p, idx) => (
                      <circle
                        key={idx}
                        cx={p[0]}
                        cy={p[1]}
                        r={6}
                        fill="#ea580c"
                        stroke="#ffffff"
                        strokeWidth={2}
                      />
                    ))}
                  </g>
                )}
              </svg>
            </div>
          </div>

          {/* Right Indoor Inspector */}
          <aside className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="font-bold text-slate-900">{activeFloor.floor_name}</h2>
                <p className="font-mono text-[11px] text-slate-500">{activeFloor.floor_id}</p>
              </div>
              <Badge tone={activeFloor.publish_status === "PUBLISHED" ? "verified" : "partial"}>
                {activeFloor.publish_status}
              </Badge>
            </div>

            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Associate Room Record (Optional)
              </label>
              <select
                value={linkedRoomId}
                onChange={(e) => setLinkedRoomId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
              >
                <option value="">Unlinked Feature</option>
                {floorRooms.map((rm) => (
                  <option key={rm.room_id} value={rm.room_id}>
                    {rm.room_number} {rm.room_name ? `— ${rm.room_name}` : ""}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block font-semibold text-slate-700">Feature Label</label>
              <input
                type="text"
                value={geomLabel}
                onChange={(e) => setGeomLabel(e.target.value)}
                placeholder="e.g. TC-102 or Main Stairs"
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
              />
            </div>

            <div className="rounded-xl bg-slate-50 p-2.5 text-[11px] text-slate-600">
              Click on the floor canvas to place floor-local vertices ({draftPoints.length}{" "}
              placed).
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy || draftPoints.length === 0 || !canEdit}
                onClick={() => handleSaveIndoorFeature("DRAFT")}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 font-semibold text-slate-700 disabled:opacity-40"
              >
                <Save className="h-3.5 w-3.5" /> Save Draft
              </button>
              {canPublish && (
                <button
                  type="button"
                  disabled={busy || draftPoints.length === 0}
                  onClick={() => handleSaveIndoorFeature("PUBLISH")}
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-emerald-600 px-3 py-2 font-semibold text-white disabled:opacity-40"
                >
                  <UploadCloud className="h-3.5 w-3.5" /> Publish
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setDraftPoints([])}
              className="w-full rounded-xl border border-slate-200 py-1.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
            >
              Clear Active Vertices
            </button>

            <div className="border-t border-slate-100 pt-3">
              <div className="mb-1.5 font-semibold text-slate-700">
                Mapped Indoor Features ({floorGeoms.length})
              </div>
              <div className="max-h-48 space-y-1 overflow-y-auto custom-scrollbar">
                {floorGeoms.map((g) => {
                  const isConfirming = confirmArchiveIndoorId === g.indoor_geom_id;
                  return (
                    <div
                      key={g.indoor_geom_id}
                      className="flex items-center justify-between gap-1.5 rounded-lg border border-slate-100 bg-slate-50 px-2.5 py-1.5"
                    >
                      <span className="min-w-0 flex-1 truncate font-medium text-slate-800">
                        {g.label ?? g.feature_kind}
                      </span>
                      <Badge tone="neutral">{g.publish_status}</Badge>
                      {canArchive && (
                        isConfirming ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleArchiveIndoorFeature(g.indoor_geom_id)}
                              className="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white hover:bg-rose-700 disabled:opacity-40"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmArchiveIndoorId(null)}
                              className="rounded border border-slate-300 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            title="Delete indoor floor feature (soft archive)"
                            onClick={() => setConfirmArchiveIndoorId(g.indoor_geom_id)}
                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </aside>
        </div>
      )}

      {showFloorModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
            <h2 className="text-base font-bold text-slate-900">
              Add Floor to {selectedBuildingId}
            </h2>
            <div className="mt-3 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Floor ID *</label>
                  <input
                    type="text"
                    value={floorForm.floor_id}
                    onChange={(e) => setFloorForm({ ...floorForm, floor_id: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Floor Name *</label>
                  <input
                    type="text"
                    value={floorForm.floor_name}
                    onChange={(e) => setFloorForm({ ...floorForm, floor_name: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Local Width (units)
                  </label>
                  <input
                    type="number"
                    value={floorForm.local_width}
                    onChange={(e) => setFloorForm({ ...floorForm, local_width: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Local Height (units)
                  </label>
                  <input
                    type="number"
                    value={floorForm.local_height}
                    onChange={(e) => setFloorForm({ ...floorForm, local_height: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                  />
                </div>
              </div>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowFloorModal(false)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleSaveFloor("DRAFT")}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
              >
                Save Draft
              </button>
              {canPublish && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleSaveFloor("PUBLISH")}
                  className="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white"
                >
                  Publish Floor
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
