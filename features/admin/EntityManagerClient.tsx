"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Archive, Edit3, Plus, RotateCcw, Save, Search, Send, UploadCloud } from "lucide-react";
import type {
  AdminProfile,
  AdminVerificationStatus,
  ManagedBuilding,
  ManagedDepartment,
  ManagedFacility,
  ManagedHostel,
  PublishStatus,
  SystemSettingsState,
} from "@/lib/admin/types";
import { hasAdminPermission } from "@/lib/admin/permissions";
import { Badge, statusToTone } from "@/components/ui/Badge";

type EntityKind = "department" | "hostel" | "facility";

interface EntityManagerClientProps {
  kind: EntityKind;
  title: string;
  subtitle: string;
  profile: AdminProfile;
  settings: SystemSettingsState;
  buildings: ManagedBuilding[];
  departments?: ManagedDepartment[];
  hostels?: ManagedHostel[];
  facilities?: ManagedFacility[];
}

export function EntityManagerClient({
  kind,
  title,
  subtitle,
  profile,
  settings,
  buildings,
  departments = [],
  hostels = [],
  facilities = [],
}: EntityManagerClientProps) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const [formState, setFormState] = useState<Record<string, string>>({});

  const canEdit = hasAdminPermission(profile, "edit_draft", settings);
  const canPublish = hasAdminPermission(profile, "publish_direct", settings);
  const canArchive = hasAdminPermission(profile, "archive_restore", settings);

  const activeBuildings = useMemo(
    () => buildings.filter((b) => !b.archived_at),
    [buildings]
  );

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list =
      kind === "department"
        ? departments.map((d) => ({
            id: d.department_id,
            name: d.name,
            sub: `${d.dept_type} · Building: ${d.building_id ?? "UNRESOLVED"}`,
            verif: d.verification_status,
            pub: d.publish_status,
            archived: Boolean(d.archived_at),
            raw: d,
          }))
        : kind === "hostel"
          ? hostels.map((h) => ({
              id: h.hostel_id,
              name: h.official_name
                ? `Hostel ${h.hostel_number} — ${h.official_name}`
                : `Hostel ${h.hostel_number}`,
              sub: `${h.gender} · Building: ${h.building_id ?? "UNRESOLVED"}`,
              verif: h.verification_status,
              pub: h.publish_status,
              archived: Boolean(h.archived_at),
              raw: h,
            }))
          : facilities.map((f) => ({
              id: f.poi_id,
              name: f.name,
              sub: `${f.facility_type} · Building: ${f.building_id ?? "Pending"}`,
              verif: f.verification_status,
              pub: f.publish_status,
              archived: Boolean(f.archived_at),
              raw: f,
            }));

    return list.filter((item) => {
      if (!showArchived && item.archived) return false;
      if (!q) return true;
      return `${item.id} ${item.name} ${item.sub}`.toLowerCase().includes(q);
    });
  }, [kind, departments, hostels, facilities, query, showArchived]);

  const openCreate = () => {
    setIsEditing(false);
    setFormState({
      id: "",
      name: "",
      typeField: kind === "department" ? "Academic" : kind === "hostel" ? "Boys" : "Facility",
      building_id: "",
      extra1: "",
      extra2: "",
      coordinates: "",
      verification_status: "UNVERIFIED",
      notes: "",
    });
    setShowForm(true);
    setFeedback(null);
  };

  const openEdit = (raw: ManagedDepartment | ManagedHostel | ManagedFacility) => {
    setIsEditing(true);
    if (kind === "department") {
      const d = raw as ManagedDepartment;
      setFormState({
        id: d.department_id,
        name: d.name,
        typeField: d.dept_type,
        building_id: d.building_id ?? "",
        extra1: d.hod_office_room ?? "",
        extra2: d.dept_office_room ?? "",
        coordinates: d.official_url ?? "",
        verification_status: d.verification_status,
        notes: d.notes ?? "",
      });
    } else if (kind === "hostel") {
      const h = raw as ManagedHostel;
      setFormState({
        id: h.hostel_id,
        name: h.official_name ?? "",
        typeField: h.gender,
        building_id: h.building_id ?? "",
        extra1: h.hostel_number,
        extra2: h.room_data_status ?? "",
        coordinates: h.allocation_historical ?? "",
        verification_status: h.verification_status,
        notes: h.notes ?? "",
      });
    } else {
      const f = raw as ManagedFacility;
      setFormState({
        id: f.poi_id,
        name: f.name,
        typeField: f.facility_type,
        building_id: f.building_id ?? "",
        extra1: f.opening_hours ?? "",
        extra2: f.entrance_id ?? "",
        coordinates: f.coordinates ? `${f.coordinates[0]}, ${f.coordinates[1]}` : "",
        verification_status: f.verification_status,
        notes: f.notes ?? "",
      });
    }
    setShowForm(true);
    setFeedback(null);
  };

  const handleSave = async (mode: "DRAFT" | "SUBMIT_REVIEW" | "PUBLISH") => {
    setBusy(true);
    setFeedback(null);
    try {
      let data: Record<string, unknown>;
      if (kind === "department") {
        data = {
          department_id: formState.id.trim(),
          name: formState.name.trim(),
          dept_type: formState.typeField.trim() || "Academic",
          building_id: formState.building_id || null,
          hod_office_room: formState.extra1.trim() || null,
          dept_office_room: formState.extra2.trim() || null,
          official_url: formState.coordinates.trim() || null,
          verification_status: formState.verification_status as AdminVerificationStatus,
          notes: formState.notes.trim() || null,
        };
      } else if (kind === "hostel") {
        data = {
          hostel_id: formState.id.trim(),
          hostel_number: formState.extra1.trim() || formState.id.trim(),
          official_name: formState.name.trim() || null,
          gender: formState.typeField.trim() || "Unknown",
          building_id: formState.building_id || null,
          room_data_status: formState.extra2.trim() || null,
          allocation_historical: formState.coordinates.trim() || null,
          verification_status: formState.verification_status as AdminVerificationStatus,
          notes: formState.notes.trim() || null,
        };
      } else {
        let coords: [number, number] | null = null;
        if (formState.coordinates.trim()) {
          const parts = formState.coordinates.split(",").map((p) => Number(p.trim()));
          if (parts.length !== 2 || parts.some(Number.isNaN)) {
            throw new Error("Coordinates must be formatted as: longitude, latitude");
          }
          coords = [parts[0], parts[1]];
        }
        data = {
          poi_id: formState.id.trim(),
          name: formState.name.trim(),
          facility_type: formState.typeField.trim() || "Facility",
          building_id: formState.building_id || null,
          opening_hours: formState.extra1.trim() || null,
          entrance_id: formState.extra2.trim() || null,
          coordinates: coords,
          verification_status: formState.verification_status as AdminVerificationStatus,
          notes: formState.notes.trim() || null,
        };
      }

      const res = await fetch("/api/admin/entities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entityType: kind, data, mode }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Save failed.");

      setFeedback({ kind: "ok", text: `Saved ${formState.id} (${mode}).` });
      setShowForm(false);
      router.refresh();
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to save.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleArchive = async (id: string, archiveAction: "ARCHIVE" | "RESTORE") => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/entities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entityType: kind,
          data: { id },
          archiveAction,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Operation failed.");
      setFeedback({ kind: "ok", text: `${id} ${archiveAction.toLowerCase()}d.` });
      router.refresh();
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Operation failed.",
      });
    } finally {
      setBusy(false);
    }
  };

  const pubTone = (st: PublishStatus) =>
    st === "PUBLISHED" ? "verified" : st === "ARCHIVED" ? "unavailable" : "partial";

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{title}</h1>
          <p className="text-sm text-slate-500">{subtitle}</p>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            Add {kind === "department" ? "Department" : kind === "hostel" ? "Hostel" : "Facility"}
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

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5">
        <div className="flex flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5">
          <Search className="h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search ${kind}s...`}
            className="w-full bg-transparent text-xs focus:outline-none"
          />
        </div>
        <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)}
          />
          Show archived
        </label>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
              <tr>
                <th className="px-4 py-3">ID</th>
                <th className="px-4 py-3">Name &amp; Link</th>
                <th className="px-4 py-3">Verification</th>
                <th className="px-4 py-3">Publish</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-mono font-semibold text-slate-800">{r.id}</td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">{r.name}</div>
                    <div className="text-[11px] text-slate-500">{r.sub}</div>
                  </td>
                  <td className="px-4 py-3">
                    <Badge tone={statusToTone(r.verif)}>{r.verif}</Badge>
                  </td>
                  <td className="px-4 py-3">
                    <Badge tone={pubTone(r.pub)}>{r.pub}</Badge>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex gap-1.5">
                      {canEdit && !r.archived && (
                        <button
                          type="button"
                          onClick={() => openEdit(r.raw)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <Edit3 className="h-3 w-3" /> Edit
                        </button>
                      )}
                      {canArchive && !r.archived && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleArchive(r.id, "ARCHIVE")}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-50"
                        >
                          <Archive className="h-3 w-3" /> Archive
                        </button>
                      )}
                      {canArchive && r.archived && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleArchive(r.id, "RESTORE")}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 px-2.5 py-1 text-[11px] font-medium text-emerald-700 hover:bg-emerald-50"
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
      </div>

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <h2 className="text-base font-bold text-slate-900">
                {isEditing ? `Edit ${formState.id}` : `New ${kind}`}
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
                  <label className="mb-1 block font-semibold text-slate-700">ID *</label>
                  <input
                    type="text"
                    disabled={isEditing}
                    value={formState.id ?? ""}
                    onChange={(e) => setFormState({ ...formState, id: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    {kind === "hostel" ? "Gender" : "Type"}
                  </label>
                  <input
                    type="text"
                    value={formState.typeField ?? ""}
                    onChange={(e) => setFormState({ ...formState, typeField: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  {kind === "hostel" ? "Official Hostel Name" : "Name *"}
                </label>
                <input
                  type="text"
                  value={formState.name ?? ""}
                  onChange={(e) => setFormState({ ...formState, name: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Associated Building (FK)
                  </label>
                  <select
                    value={formState.building_id ?? ""}
                    onChange={(e) => setFormState({ ...formState, building_id: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                  >
                    <option value="">Unresolved / None</option>
                    {activeBuildings.map((b) => (
                      <option key={b.building_id} value={b.building_id}>
                        {b.building_id} — {b.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Verification</label>
                  <select
                    value={formState.verification_status ?? "UNVERIFIED"}
                    onChange={(e) =>
                      setFormState({ ...formState, verification_status: e.target.value })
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
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    {kind === "department"
                      ? "HOD Office Room"
                      : kind === "hostel"
                        ? "Hostel Number *"
                        : "Opening Hours"}
                  </label>
                  <input
                    type="text"
                    value={formState.extra1 ?? ""}
                    onChange={(e) => setFormState({ ...formState, extra1: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    {kind === "department"
                      ? "Dept Office Room"
                      : kind === "hostel"
                        ? "Room Data Status"
                        : "Entrance ID"}
                  </label>
                  <input
                    type="text"
                    value={formState.extra2 ?? ""}
                    onChange={(e) => setFormState({ ...formState, extra2: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  {kind === "department"
                    ? "Official URL"
                    : kind === "hostel"
                      ? "Historical Allocation"
                      : "Coordinates (lon, lat)"}
                </label>
                <input
                  type="text"
                  value={formState.coordinates ?? ""}
                  onChange={(e) => setFormState({ ...formState, coordinates: e.target.value })}
                  placeholder={kind === "facility" ? "77.40617, 23.21708" : ""}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                />
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">Notes</label>
                <textarea
                  rows={2}
                  value={formState.notes ?? ""}
                  onChange={(e) => setFormState({ ...formState, notes: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => handleSave("DRAFT")}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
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
