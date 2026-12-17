"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Archive, DoorOpen, Edit3, Plus, RotateCcw, Save, Search, Send, UploadCloud } from "lucide-react";
import type {
  AdminProfile,
  AdminVerificationStatus,
  ManagedBuilding,
  ManagedDepartment,
  ManagedFloor,
  ManagedRoom,
  SystemSettingsState,
} from "@/lib/admin/types";
import { hasAdminPermission } from "@/lib/admin/permissions";
import { Badge, statusToTone } from "@/components/ui/Badge";

interface RoomManagerClientProps {
  profile: AdminProfile;
  settings: SystemSettingsState;
  buildings: ManagedBuilding[];
  floors: ManagedFloor[];
  departments: ManagedDepartment[];
  rooms: ManagedRoom[];
  initialBuildingId?: string;
}

export function RoomManagerClient({
  profile,
  settings,
  buildings,
  floors,
  departments,
  rooms,
  initialBuildingId,
}: RoomManagerClientProps) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [buildingFilter, setBuildingFilter] = useState(initialBuildingId || "ALL");
  const [showForm, setShowForm] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const [form, setForm] = useState({
    room_id: "",
    building_id: buildings[0]?.building_id ?? "",
    floor_id: "",
    department_id: "",
    room_number: "",
    room_name: "",
    room_type: "Classroom",
    capacity: "",
    person_name: "",
    verification_status: "UNVERIFIED" as AdminVerificationStatus,
    notes: "",
  });

  const canEdit = hasAdminPermission(profile, "edit_draft", settings);
  const canPublish = hasAdminPermission(profile, "publish_direct", settings);
  const canArchive = hasAdminPermission(profile, "archive_restore", settings);

  const floorsForFormBuilding = useMemo(
    () => floors.filter((f) => f.building_id === form.building_id && !f.archived_at),
    [floors, form.building_id]
  );

  const filteredRooms = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rooms.filter((r) => {
      if (buildingFilter !== "ALL" && r.building_id !== buildingFilter) return false;
      if (!q) return true;
      return `${r.room_id} ${r.room_number} ${r.room_name ?? ""} ${r.room_type}`
        .toLowerCase()
        .includes(q);
    });
  }, [rooms, query, buildingFilter]);

  const openCreate = () => {
    setIsEditing(false);
    setForm({
      room_id: "",
      building_id: buildings.find((b) => !b.archived_at)?.building_id ?? "",
      floor_id: "",
      department_id: "",
      room_number: "",
      room_name: "",
      room_type: "Classroom",
      capacity: "",
      person_name: "",
      verification_status: "UNVERIFIED",
      notes: "",
    });
    setShowForm(true);
    setFeedback(null);
  };

  const openEdit = (rm: ManagedRoom) => {
    setIsEditing(true);
    setForm({
      room_id: rm.room_id,
      building_id: rm.building_id,
      floor_id: rm.floor_id ?? "",
      department_id: rm.department_id ?? "",
      room_number: rm.room_number,
      room_name: rm.room_name ?? "",
      room_type: rm.room_type,
      capacity: rm.capacity !== null ? String(rm.capacity) : "",
      person_name: rm.person_name ?? "",
      verification_status: rm.verification_status,
      notes: rm.notes ?? "",
    });
    setShowForm(true);
    setFeedback(null);
  };

  const handleSave = async (mode: "DRAFT" | "SUBMIT_REVIEW" | "PUBLISH") => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/entities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entityType: "room",
          mode,
          data: {
            room_id: form.room_id.trim(),
            building_id: form.building_id,
            floor_id: form.floor_id || null,
            department_id: form.department_id || null,
            room_number: form.room_number.trim(),
            room_name: form.room_name.trim() || null,
            room_type: form.room_type,
            capacity: form.capacity.trim() ? Number(form.capacity) : null,
            person_name: form.person_name.trim() || null,
            verification_status: form.verification_status,
            notes: form.notes.trim() || null,
          },
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Failed to save room.");

      setShowForm(false);
      setFeedback({ kind: "ok", text: `Room ${form.room_id} saved (${mode}).` });
      router.refresh();
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to save room.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleArchive = async (roomId: string, archiveAction: "ARCHIVE" | "RESTORE") => {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/entities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entityType: "room", data: { id: roomId }, archiveAction }),
      });
      if (!res.ok) throw new Error("Archive operation failed.");
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
            <DoorOpen className="h-6 w-6 text-amber-600" />
            Rooms &amp; Spaces Manager
          </h1>
          <p className="text-sm text-slate-500">
            Manage classrooms, laboratories, offices, and library spaces with strict building/floor
            relationship validation.
          </p>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            Add Room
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

      <div className="flex flex-wrap gap-3 rounded-2xl border border-slate-200 bg-white p-3.5">
        <div className="flex flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5">
          <Search className="h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search room number, name, or type..."
            className="w-full bg-transparent text-xs focus:outline-none"
          />
        </div>
        <select
          value={buildingFilter}
          onChange={(e) => setBuildingFilter(e.target.value)}
          className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
        >
          <option value="ALL">All Buildings</option>
          {buildings.map((b) => (
            <option key={b.building_id} value={b.building_id}>
              {b.building_id} — {b.name}
            </option>
          ))}
        </select>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
            <tr>
              <th className="px-4 py-3">Room ID</th>
              <th className="px-4 py-3">Number &amp; Name</th>
              <th className="px-4 py-3">Building / Floor</th>
              <th className="px-4 py-3">Type</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredRooms.map((rm) => (
              <tr key={rm.room_id} className="hover:bg-slate-50">
                <td className="px-4 py-3 font-mono font-semibold">{rm.room_id}</td>
                <td className="px-4 py-3">
                  <div className="font-semibold text-slate-900">
                    {rm.room_number} {rm.room_name ? `— ${rm.room_name}` : ""}
                  </div>
                </td>
                <td className="px-4 py-3 text-slate-600">
                  {rm.building_id} · {rm.floor_id ?? "No floor linked"}
                </td>
                <td className="px-4 py-3">{rm.room_type}</td>
                <td className="px-4 py-3">
                  <Badge tone={statusToTone(rm.verification_status)}>
                    {rm.verification_status}
                  </Badge>
                </td>
                <td className="px-4 py-3 text-right">
                  <div className="inline-flex gap-1.5">
                    {canEdit && !rm.archived_at && (
                      <button
                        type="button"
                        onClick={() => openEdit(rm)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px]"
                      >
                        <Edit3 className="h-3 w-3" /> Edit
                      </button>
                    )}
                    {canArchive && !rm.archived_at && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleArchive(rm.room_id, "ARCHIVE")}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1 text-[11px] text-rose-700"
                      >
                        <Archive className="h-3 w-3" /> Archive
                      </button>
                    )}
                    {canArchive && rm.archived_at && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleArchive(rm.room_id, "RESTORE")}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 px-2.5 py-1 text-[11px] text-emerald-700"
                      >
                        <RotateCcw className="h-3 w-3" /> Restore
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <h2 className="text-base font-bold text-slate-900">
                {isEditing ? `Edit ${form.room_id}` : "Create Room / Space"}
              </h2>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="text-xs font-semibold text-slate-500"
              >
                Close
              </button>
            </div>
            <div className="space-y-3 p-5 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Room ID *</label>
                  <input
                    type="text"
                    disabled={isEditing}
                    value={form.room_id}
                    onChange={(e) => setForm({ ...form, room_id: e.target.value })}
                    placeholder="ROOM-TC-109"
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Room Number *</label>
                  <input
                    type="text"
                    value={form.room_number}
                    onChange={(e) => setForm({ ...form, room_number: e.target.value })}
                    placeholder="TC-109"
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Building *</label>
                  <select
                    value={form.building_id}
                    onChange={(e) =>
                      setForm({ ...form, building_id: e.target.value, floor_id: "" })
                    }
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                  >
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
                  <label className="mb-1 block font-semibold text-slate-700">Floor (FK)</label>
                  <select
                    value={form.floor_id}
                    onChange={(e) => setForm({ ...form, floor_id: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                  >
                    <option value="">Floor Not Linked</option>
                    {floorsForFormBuilding.map((fl) => (
                      <option key={fl.floor_id} value={fl.floor_id}>
                        {fl.floor_name} ({fl.floor_id})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Room Type</label>
                  <select
                    value={form.room_type}
                    onChange={(e) => setForm({ ...form, room_type: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                  >
                    <option value="Classroom">Classroom</option>
                    <option value="Laboratory">Laboratory</option>
                    <option value="Faculty Office">Faculty Office</option>
                    <option value="Office">Office</option>
                    <option value="Reading Room">Reading Room</option>
                    <option value="Conference Room">Conference Room</option>
                    <option value="Room">Room</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Department (FK)</label>
                  <select
                    value={form.department_id}
                    onChange={(e) => setForm({ ...form, department_id: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                  >
                    <option value="">None</option>
                    {departments.map((d) => (
                      <option key={d.department_id} value={d.department_id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">Room Name</label>
                <input
                  type="text"
                  value={form.room_name}
                  onChange={(e) => setForm({ ...form, room_name: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => handleSave("DRAFT")}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
              >
                <Save className="h-3.5 w-3.5" /> Draft
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleSave("SUBMIT_REVIEW")}
                className="inline-flex items-center gap-1 rounded-xl bg-amber-600 px-3 py-2 text-xs font-semibold text-white"
              >
                <Send className="h-3.5 w-3.5" /> Review
              </button>
              {canPublish && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleSave("PUBLISH")}
                  className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white"
                >
                  <UploadCloud className="h-3.5 w-3.5" /> Publish
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
