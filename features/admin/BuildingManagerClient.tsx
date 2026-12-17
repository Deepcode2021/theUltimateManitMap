"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Archive,
  Building2,
  Edit3,
  ExternalLink,
  Plus,
  RotateCcw,
  Save,
  Search,
  Send,
  UploadCloud,
} from "lucide-react";
import type {
  AdminProfile,
  AdminVerificationStatus,
  ManagedBuilding,
  ManagedDepartment,
  ManagedFacility,
  ManagedFloor,
  ManagedHostel,
  ManagedRoom,
  PublishStatus,
  SystemSettingsState,
} from "@/lib/admin/types";
import { hasAdminPermission } from "@/lib/admin/permissions";
import { checkBuildingDependencies } from "@/lib/admin/validation";
import { Badge, statusToTone } from "@/components/ui/Badge";

interface BuildingManagerClientProps {
  profile: AdminProfile;
  settings: SystemSettingsState;
  buildings: ManagedBuilding[];
  departments: ManagedDepartment[];
  hostels: ManagedHostel[];
  floors: ManagedFloor[];
  rooms: ManagedRoom[];
  facilities: ManagedFacility[];
}

const EMPTY_FORM = {
  building_id: "",
  name: "",
  common_name: "",
  aliasesText: "",
  category: "Academic",
  description: "",
  floors_declared: "",
  floors_status: "NOT_FOUND",
  verification_status: "UNVERIFIED" as AdminVerificationStatus,
  osm_source_id: "",
  osm_match_status: "unmatched" as "matched_osm_candidate" | "review_needed" | "unmatched",
  osm_match_reason: "",
  mapping_note: "",
  source_ids_text: "",
  notes: "",
  is_provisional: false,
};

export function BuildingManagerClient({
  profile,
  settings,
  buildings,
  departments,
  hostels,
  floors,
  rooms,
  facilities,
}: BuildingManagerClientProps) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ACTIVE");
  const [isEditingExisting, setIsEditingExisting] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<ManagedBuilding | null>(null);

  const canPublishDirect = hasAdminPermission(profile, "publish_direct", settings);
  const canArchive = hasAdminPermission(profile, "archive_restore", settings);
  const canEdit = hasAdminPermission(profile, "edit_draft", settings);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return buildings.filter((b) => {
      if (statusFilter === "ACTIVE" && b.archived_at) return false;
      if (statusFilter === "ARCHIVED" && !b.archived_at) return false;
      if (
        statusFilter !== "ALL" &&
        statusFilter !== "ACTIVE" &&
        statusFilter !== "ARCHIVED" &&
        b.publish_status !== statusFilter
      ) {
        return false;
      }
      if (!q) return true;
      return `${b.building_id} ${b.name} ${b.common_name ?? ""} ${b.category}`
        .toLowerCase()
        .includes(q);
    });
  }, [buildings, query, statusFilter]);

  const openCreate = () => {
    setIsEditingExisting(false);
    setForm(EMPTY_FORM);
    setShowForm(true);
    setFeedback(null);
  };

  const openEdit = (b: ManagedBuilding) => {
    setIsEditingExisting(true);
    setForm({
      building_id: b.building_id,
      name: b.name,
      common_name: b.common_name ?? "",
      aliasesText: b.aliases.join("; "),
      category: b.category,
      description: b.description ?? "",
      floors_declared: b.floors_declared ?? "",
      floors_status: b.floors_status,
      verification_status: b.verification_status,
      osm_source_id: b.osm_source_id ?? "",
      osm_match_status:
        (b.osm_match_status as "matched_osm_candidate" | "review_needed" | "unmatched") ??
        "unmatched",
      osm_match_reason: b.osm_match_reason ?? "",
      mapping_note: b.mapping_note ?? "",
      source_ids_text: b.source_ids.join("; "),
      notes: b.notes ?? "",
      is_provisional: b.is_provisional,
    });
    setShowForm(true);
    setFeedback(null);
  };

  const handleSave = async (mode: "DRAFT" | "SUBMIT_REVIEW" | "PUBLISH") => {
    setBusy(true);
    setFeedback(null);
    try {
      const payload = {
        building_id: form.building_id.trim(),
        name: form.name.trim(),
        common_name: form.common_name.trim() || null,
        aliases: form.aliasesText
          .split(";")
          .map((s) => s.trim())
          .filter(Boolean),
        category: form.category.trim(),
        description: form.description.trim() || null,
        floors_declared: form.floors_declared.trim() || null,
        floors_status: form.floors_status.trim() || "NOT_FOUND",
        verification_status: form.verification_status,
        osm_source_id: form.osm_source_id.trim() || null,
        osm_match_status: form.osm_match_status,
        osm_match_reason: form.osm_match_reason.trim() || null,
        mapping_note: form.mapping_note.trim() || null,
        source_ids: form.source_ids_text
          .split(/[;,]/)
          .map((s) => s.trim())
          .filter(Boolean),
        notes: form.notes.trim() || null,
        is_provisional: form.is_provisional,
      };

      const res = await fetch("/api/admin/buildings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data: payload, mode }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Save failed.");

      setFeedback({
        kind: "ok",
        text: `Building ${payload.building_id} saved (${mode}).`,
      });
      setShowForm(false);
      router.refresh();
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to save building.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleArchiveOrRestore = async (
    buildingId: string,
    operation: "ARCHIVE" | "RESTORE"
  ) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/buildings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ building_id: buildingId, operation }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Operation failed.");
      setFeedback({
        kind: "ok",
        text: `Building ${buildingId} ${operation === "ARCHIVE" ? "archived" : "restored as draft"}.`,
      });
      setArchiveTarget(null);
      router.refresh();
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed operation.",
      });
    } finally {
      setBusy(false);
    }
  };

  const statusTone = (st: PublishStatus) => {
    if (st === "PUBLISHED") return "verified";
    if (st === "PENDING_REVIEW" || st === "APPROVED") return "partial";
    if (st === "ARCHIVED" || st === "REJECTED") return "unavailable";
    return "neutral";
  };

  const archiveDeps = archiveTarget
    ? checkBuildingDependencies(archiveTarget.building_id, {
        floors,
        rooms,
        departments,
        hostels,
        facilities,
      })
    : null;

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
            <Building2 className="h-6 w-6 text-blue-600" />
            Building Manager
          </h1>
          <p className="text-sm text-slate-500">
            Create, edit, link OSM IDs, archive with dependency validation, and manage aliases.
          </p>
        </div>
        {canEdit && (
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/admin/buildings/new"
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" />
              Create Building Wizard
            </Link>
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Quick Add
            </button>
          </div>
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

      {/* Search & Filter */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 sm:flex-row sm:items-center">
        <div className="flex flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5">
          <Search className="h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by ID, name, alias, or category..."
            className="w-full bg-transparent text-xs text-slate-900 focus:outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700"
        >
          <option value="ACTIVE">Active ({buildings.filter((b) => !b.archived_at).length})</option>
          <option value="PUBLISHED">Published</option>
          <option value="DRAFT">Draft</option>
          <option value="PENDING_REVIEW">Pending Review</option>
          <option value="ARCHIVED">Archived ({buildings.filter((b) => b.archived_at).length})</option>
          <option value="ALL">All Records ({buildings.length})</option>
        </select>
      </div>

      {/* Building Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
              <tr>
                <th className="px-4 py-3">Building ID</th>
                <th className="px-4 py-3">Name &amp; Aliases</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Verification</th>
                <th className="px-4 py-3">OSM Match</th>
                <th className="px-4 py-3">Publish State</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((b) => (
                <tr key={b.building_id} className="hover:bg-slate-50/80">
                  <td className="px-4 py-3 font-mono font-semibold text-slate-800">
                    {b.building_id}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">{b.name}</div>
                    {b.common_name && (
                      <div className="text-[11px] text-slate-500">{b.common_name}</div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-slate-700">{b.category}</td>
                  <td className="px-4 py-3">
                    <Badge tone={statusToTone(b.verification_status)}>
                      {b.verification_status}
                    </Badge>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-mono text-[11px] text-slate-700">
                      {b.osm_source_id ?? "—"}
                    </div>
                    <div className="text-[10px] text-slate-500">{b.osm_match_status}</div>
                  </td>
                  <td className="px-4 py-3">
                    <Badge tone={statusTone(b.publish_status)}>{b.publish_status}</Badge>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <Link
                        href={`/admin/buildings/${encodeURIComponent(b.building_id)}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-800 hover:bg-blue-100"
                      >
                        <ExternalLink className="h-3 w-3" /> Workspace
                      </Link>
                      {canEdit && !b.archived_at && (
                        <button
                          type="button"
                          onClick={() => openEdit(b)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <Edit3 className="h-3 w-3" /> Edit
                        </button>
                      )}
                      {canArchive && !b.archived_at && (
                        <button
                          type="button"
                          onClick={() => setArchiveTarget(b)}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-50"
                        >
                          <Archive className="h-3 w-3" /> Archive
                        </button>
                      )}
                      {canArchive && b.archived_at && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleArchiveOrRestore(b.building_id, "RESTORE")}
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

      {/* Create / Edit Modal */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs">
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <h2 className="text-base font-bold text-slate-900">
                {isEditingExisting ? `Edit ${form.building_id}` : "Create Campus Building"}
              </h2>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="text-xs font-semibold text-slate-500 hover:text-slate-900"
              >
                Close
              </button>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-5 text-xs custom-scrollbar">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Building ID (Stable PK) *
                  </label>
                  <input
                    type="text"
                    disabled={isEditingExisting}
                    value={form.building_id}
                    onChange={(e) => setForm({ ...form, building_id: e.target.value })}
                    placeholder="MANIT-B52"
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Category *</label>
                  <input
                    type="text"
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    placeholder="Academic / Research"
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">Official Name *</label>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Common Name</label>
                  <input
                    type="text"
                    value={form.common_name}
                    onChange={(e) => setForm({ ...form, common_name: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Aliases (semicolon separated)
                  </label>
                  <input
                    type="text"
                    value={form.aliasesText}
                    onChange={(e) => setForm({ ...form, aliasesText: e.target.value })}
                    placeholder="Central Library; LRC"
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Verification Status
                  </label>
                  <select
                    value={form.verification_status}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        verification_status: e.target.value as AdminVerificationStatus,
                      })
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
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">OSM Element ID</label>
                  <input
                    type="text"
                    value={form.osm_source_id}
                    onChange={(e) => setForm({ ...form, osm_source_id: e.target.value })}
                    placeholder="way/1359981467"
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">OSM Match Status</label>
                  <select
                    value={form.osm_match_status}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        osm_match_status: e.target.value as
                          | "matched_osm_candidate"
                          | "review_needed"
                          | "unmatched",
                      })
                    }
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                  >
                    <option value="matched_osm_candidate">matched_osm_candidate</option>
                    <option value="review_needed">review_needed</option>
                    <option value="unmatched">unmatched</option>
                  </select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Declared Floors</label>
                  <input
                    type="text"
                    value={form.floors_declared}
                    onChange={(e) => setForm({ ...form, floors_declared: e.target.value })}
                    placeholder="3 (Ground, First, Second)"
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Source IDs (semicolon separated)
                  </label>
                  <input
                    type="text"
                    value={form.source_ids_text}
                    onChange={(e) => setForm({ ...form, source_ids_text: e.target.value })}
                    placeholder="S11; S12"
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">Description</label>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                />
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">Notes</label>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => handleSave("DRAFT")}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <Save className="h-3.5 w-3.5" />
                Save as Draft
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleSave("SUBMIT_REVIEW")}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-700"
              >
                <Send className="h-3.5 w-3.5" />
                Submit for Review
              </button>
              {canPublishDirect && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleSave("PUBLISH")}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  <UploadCloud className="h-3.5 w-3.5" />
                  Publish Directly
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Archive Dependency Confirmation Modal */}
      {archiveTarget && archiveDeps && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
            <h2 className="text-base font-bold text-slate-900">
              Archive {archiveTarget.building_id}?
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Archiving removes <strong>{archiveTarget.name}</strong> from public campus results
              while preserving version history.
            </p>

            {archiveDeps.hasDependencies ? (
              <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
                <div className="font-bold">Blocked: Dependent Records Exist</div>
                <p className="mt-1">
                  This building still has: <strong>{archiveDeps.summary.join(", ")}</strong>.
                  Archive or reassign dependent records first to prevent orphaned data.
                </p>
              </div>
            ) : (
              <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                No active floors, rooms, departments, hostels, or facilities depend on this
                building. Safe to archive.
              </div>
            )}

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setArchiveTarget(null)}
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy || archiveDeps.hasDependencies}
                onClick={() => handleArchiveOrRestore(archiveTarget.building_id, "ARCHIVE")}
                className="rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                Confirm Archive
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
