"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Crosshair,
  DoorOpen,
  Plus,
  RotateCcw,
  Save,
  Send,
  Trash2,
  UploadCloud,
} from "lucide-react";
import type {
  AdminVerificationStatus,
  GeoJsonGeometry,
  ManagedBuilding,
  ManagedEntrance,
  ManagedFloor,
} from "@/lib/admin/types";
import { Badge } from "@/components/ui/Badge";

interface EntranceEditorSectionProps {
  entrances: ManagedEntrance[];
  buildings: ManagedBuilding[];
  floors: ManagedFloor[];
  activeGeom: GeoJsonGeometry | null;
  pickedCoordinate: [number, number] | null;
  isPickingOnMap: boolean;
  canEdit: boolean;
  canPublish: boolean;
  canArchive: boolean;
  onStartPickOnMap: () => void;
  onFlyToCoord: (coord: [number, number]) => void;
  onClearPickedCoordinate: () => void;
  selectedEntranceId?: string | null;
}

const DEFAULT_COORDS: [number, number] = [77.4083382, 23.2142858];

export function EntranceEditorSection({
  entrances,
  buildings,
  floors,
  activeGeom,
  pickedCoordinate,
  isPickingOnMap,
  canEdit,
  canPublish,
  canArchive,
  onStartPickOnMap,
  onFlyToCoord,
  onClearPickedCoordinate,
  selectedEntranceId,
}: EntranceEditorSectionProps) {
  const router = useRouter();
  const [filterBuildingId, setFilterBuildingId] = useState("");
  const [showArchived, setShowArchived] = useState(false);

  const [editingExistingId, setEditingExistingId] = useState<string | null>(null);
  const [entranceId, setEntranceId] = useState("");
  const [name, setName] = useState("");
  const [entranceType, setEntranceType] = useState("main");
  const [buildingId, setBuildingId] = useState("");
  const [floorId, setFloorId] = useState("");
  const [isAccessible, setIsAccessible] = useState(true);
  const [verif, setVerif] = useState<AdminVerificationStatus>("UNVERIFIED");
  const [lngStr, setLngStr] = useState(String(DEFAULT_COORDS[0]));
  const [latStr, setLatStr] = useState(String(DEFAULT_COORDS[1]));
  const [confirmArchiveId, setConfirmArchiveId] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  // Sync picked map point into coordinate inputs cleanly
  React.useEffect(() => {
    if (pickedCoordinate) {
      setLngStr(pickedCoordinate[0].toFixed(7));
      setLatStr(pickedCoordinate[1].toFixed(7));
      onClearPickedCoordinate();
    }
  }, [pickedCoordinate, onClearPickedCoordinate]);

  const loadEntrance = (e: ManagedEntrance) => {
    setEditingExistingId(e.entrance_id);
    setEntranceId(e.entrance_id);
    setName(e.name);
    setEntranceType(e.entrance_type);
    setBuildingId(e.building_id ?? "");
    setFloorId(e.floor_id ?? "");
    setIsAccessible(e.is_accessible);
    setVerif(e.verification_status);
    setLngStr(e.coordinates[0].toFixed(7));
    setLatStr(e.coordinates[1].toFixed(7));
    setConfirmArchiveId(null);
    setMsg(null);
    onFlyToCoord(e.coordinates);
  };

  React.useEffect(() => {
    if (!selectedEntranceId) return;
    const match = entrances.find((e) => e.entrance_id === selectedEntranceId);
    if (match) loadEntrance(match);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedEntranceId]);

  const resetFormForNew = () => {
    const suffix = String(entrances.length + 1).padStart(3, "0");
    const prefix = filterBuildingId ? `${filterBuildingId}-ENT` : "MANIT-ENT";
    setEditingExistingId(null);
    setEntranceId(`${prefix}-${suffix}`);
    setName("");
    setEntranceType("main");
    setBuildingId(filterBuildingId);
    setFloorId("");
    setIsAccessible(true);
    setVerif("UNVERIFIED");
    setConfirmArchiveId(null);
    setMsg(null);
  };

  const filteredFloors = useMemo(
    () => floors.filter((f) => !f.archived_at && (!buildingId || f.building_id === buildingId)),
    [floors, buildingId]
  );

  const visibleEntrances = useMemo(
    () =>
      entrances.filter((e) => {
        if (!showArchived && e.archived_at) return false;
        if (filterBuildingId && e.building_id !== filterBuildingId) return false;
        return true;
      }),
    [entrances, showArchived, filterBuildingId]
  );

  const saveEntrance = async (mode: "DRAFT" | "SUBMIT_REVIEW" | "PUBLISH") => {
    const lng = Number(lngStr);
    const lat = Number(latStr);
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
      setMsg({ kind: "err", text: "Provide valid numeric longitude and latitude." });
      return;
    }

    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/entities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entityType: "entrance",
          mode,
          data: {
            entrance_id: entranceId.trim(),
            name: name.trim(),
            entrance_type: entranceType.trim() || "main",
            building_id: buildingId || null,
            floor_id: floorId || null,
            is_accessible: isAccessible,
            coordinates: [lng, lat],
            verification_status: verif,
            source_ids: ["MANIT-ADMIN-GIS"],
          },
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Failed to save entrance.");

      setEditingExistingId(entranceId.trim());
      setMsg({
        kind: "ok",
        text: `Saved entrance "${name.trim()}" (${mode}).`,
      });
      router.refresh();
    } catch (err) {
      setMsg({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to save entrance.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleArchiveAction = async (id: string, archiveAction: "ARCHIVE" | "RESTORE") => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/entities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entityType: "entrance",
          archiveAction,
          data: { id },
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Archive operation failed.");
      setConfirmArchiveId(null);
      setMsg({
        kind: "ok",
        text: `${archiveAction === "ARCHIVE" ? "Archived" : "Restored"} entrance ${id}.`,
      });
      router.refresh();
    } catch (err) {
      setMsg({
        kind: "err",
        text: err instanceof Error ? err.message : "Archive operation failed.",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 text-xs">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 font-bold text-slate-900">
          <DoorOpen className="h-4 w-4 text-emerald-600" />
          Campus Entrances ({visibleEntrances.length})
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={resetFormForNew}
            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
          >
            <Plus className="h-3 w-3" /> New Entrance
          </button>
        )}
      </div>

      {msg && (
        <div
          className={`rounded-xl border px-3 py-2 text-xs font-medium ${
            msg.kind === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-rose-200 bg-rose-50 text-rose-900"
          }`}
        >
          {msg.text}
        </div>
      )}

      {/* Entrance Editor Form */}
      <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
        <div className="font-bold text-slate-800">
          {editingExistingId ? `Edit Entrance: ${editingExistingId}` : "Create Campus Entrance"}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">Entrance ID</label>
            <input
              type="text"
              value={entranceId}
              disabled={Boolean(editingExistingId)}
              onChange={(e) => setEntranceId(e.target.value)}
              placeholder="e.g. MANIT-B01-ENT-01"
              className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] disabled:bg-slate-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">Type</label>
            <select
              value={entranceType}
              onChange={(e) => setEntranceType(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px]"
            >
              <option value="main">Main Entrance</option>
              <option value="side">Side Entrance</option>
              <option value="accessible">Accessible / Ramp</option>
              <option value="gate">Campus Gate</option>
              <option value="service">Service / Delivery</option>
              <option value="emergency">Emergency Exit</option>
            </select>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-600">Entrance Name</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Main Building North Porch"
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">Building (FK)</label>
            <select
              value={buildingId}
              onChange={(e) => {
                setBuildingId(e.target.value);
                setFloorId("");
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px]"
            >
              <option value="">Standalone / Campus Gate</option>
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
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">Floor (FK)</label>
            <select
              value={floorId}
              onChange={(e) => setFloorId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px]"
            >
              <option value="">Ground / Unspecified</option>
              {filteredFloors.map((f) => (
                <option key={f.floor_id} value={f.floor_id}>
                  {f.floor_name} ({f.floor_id})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">Longitude</label>
            <input
              type="text"
              value={lngStr}
              onChange={(e) => setLngStr(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-[11px]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">Latitude</label>
            <input
              type="text"
              value={latStr}
              onChange={(e) => setLatStr(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-[11px]"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            disabled={!canEdit}
            onClick={onStartPickOnMap}
            className={`inline-flex flex-1 items-center justify-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold ${
              isPickingOnMap
                ? "bg-amber-600 text-white"
                : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
            }`}
          >
            <Crosshair className="h-3 w-3" />
            {isPickingOnMap ? "Click Map Location..." : "Pick on Map"}
          </button>

          {activeGeom?.type === "Point" && (
            <button
              type="button"
              onClick={() => {
                const c = activeGeom.coordinates as [number, number];
                setLngStr(c[0].toFixed(7));
                setLatStr(c[1].toFixed(7));
              }}
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-800 hover:bg-blue-100"
            >
              Use Selected Point
            </button>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <label className="flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-slate-700">
            <input
              type="checkbox"
              checked={isAccessible}
              onChange={(e) => setIsAccessible(e.target.checked)}
              className="accent-emerald-600"
            />
            Wheelchair Accessible
          </label>
          <select
            value={verif}
            onChange={(e) => setVerif(e.target.value as AdminVerificationStatus)}
            className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px]"
          >
            <option value="VERIFIED">VERIFIED</option>
            <option value="PARTIALLY_VERIFIED">PARTIALLY_VERIFIED</option>
            <option value="UNVERIFIED">UNVERIFIED</option>
          </select>
        </div>

        <div className="flex gap-1.5 pt-1">
          <button
            type="button"
            disabled={busy || !canEdit || !entranceId.trim() || !name.trim()}
            onClick={() => saveEntrance("DRAFT")}
            className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 disabled:opacity-40"
          >
            <Save className="h-3 w-3" /> Draft
          </button>
          <button
            type="button"
            disabled={busy || !canEdit || !entranceId.trim() || !name.trim()}
            onClick={() => saveEntrance("SUBMIT_REVIEW")}
            className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-amber-600 px-2 py-1.5 text-[11px] font-semibold text-white disabled:opacity-40"
          >
            <Send className="h-3 w-3" /> Review
          </button>
          {canPublish && (
            <button
              type="button"
              disabled={busy || !entranceId.trim() || !name.trim()}
              onClick={() => saveEntrance("PUBLISH")}
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-emerald-600 px-2 py-1.5 text-[11px] font-semibold text-white disabled:opacity-40"
            >
              <UploadCloud className="h-3 w-3" /> Publish
            </button>
          )}
        </div>
      </div>

      {/* Filter & List */}
      <div className="flex items-center gap-2">
        <select
          value={filterBuildingId}
          onChange={(e) => setFilterBuildingId(e.target.value)}
          className="flex-1 rounded-lg border border-slate-300 px-2 py-1 text-[11px]"
        >
          <option value="">All Buildings</option>
          {buildings
            .filter((b) => !b.archived_at)
            .map((b) => (
              <option key={b.building_id} value={b.building_id}>
                {b.building_id} — {b.name}
              </option>
            ))}
        </select>
        <label className="flex cursor-pointer items-center gap-1 text-[11px] text-slate-600">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)}
            className="accent-slate-600"
          />
          Archived
        </label>
      </div>

      {visibleEntrances.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-200 p-2.5 text-[11px] text-slate-500">
          No campus entrances match the current filter.
        </p>
      ) : (
        <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1 custom-scrollbar">
          {visibleEntrances.map((e) => {
            const isArchived = Boolean(e.archived_at);
            const isConfirming = confirmArchiveId === e.entrance_id;
            return (
              <div
                key={e.entrance_id}
                className="flex items-center justify-between gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
              >
                <button
                  type="button"
                  onClick={() => loadEntrance(e)}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="truncate font-semibold text-slate-800">{e.name}</div>
                  <div className="truncate text-[10px] text-slate-500">
                    {e.entrance_id} · {e.entrance_type}
                    {e.building_id ? ` · ${e.building_id}` : ""} · {e.publish_status}
                  </div>
                </button>
                <Badge tone={e.publish_status === "PUBLISHED" ? "verified" : "neutral"}>
                  {e.is_accessible ? "ADA" : "Std"}
                </Badge>
                {canArchive &&
                  (isArchived ? (
                    <button
                      type="button"
                      disabled={busy}
                      title="Restore entrance"
                      onClick={() => handleArchiveAction(e.entrance_id, "RESTORE")}
                      className="rounded p-1 text-emerald-700 hover:bg-emerald-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                  ) : isConfirming ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleArchiveAction(e.entrance_id, "ARCHIVE")}
                        className="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white"
                      >
                        Archive
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmArchiveId(null)}
                        className="rounded border border-slate-300 px-1 py-0.5 text-[10px]"
                      >
                        No
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      title="Archive entrance"
                      onClick={() => setConfirmArchiveId(e.entrance_id)}
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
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
  );
}
