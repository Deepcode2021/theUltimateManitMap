"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  CopyCheck,
  Database,
  Download,
  ExternalLink,
  FileJson,
  GitMerge,
  Globe,
  Lock,
  Plus,
  Radar,
  Search,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import type {
  AdminProfile,
  DiscoveryCandidateRecord,
  DiscoveryEntityType,
  DiscoverySourceRecord,
  ManagedBuilding,
  ManagedDepartment,
  ManagedEntrance,
  ManagedFacility,
  ManagedFloor,
  ManagedHostel,
  ManagedRoom,
  OutdoorGeometryRecord,
  SystemSettingsState,
} from "@/lib/admin/types";
import { hasAdminPermission } from "@/lib/admin/permissions";
import { resolveDiscoveryContext } from "@/lib/admin/discovery/preview";
import { DiscoveryPreviewMap } from "@/features/admin/DiscoveryPreviewMap";
import { Badge } from "@/components/ui/Badge";

interface DiscoveryClientProps {
  profile: AdminProfile;
  settings: SystemSettingsState;
  migrationRequired: boolean;
  migrationNotice: string | null;
  sources: DiscoverySourceRecord[];
  candidates: DiscoveryCandidateRecord[];
  buildings: ManagedBuilding[];
  departments: ManagedDepartment[];
  hostels: ManagedHostel[];
  facilities: ManagedFacility[];
  floors?: ManagedFloor[];
  rooms?: ManagedRoom[];
  entrances?: ManagedEntrance[];
  outdoorGeometries?: OutdoorGeometryRecord[];
}

type DiscoveryTab =
  | "buildings"
  | "unmatched"
  | "duplicates"
  | "conflicts"
  | "all"
  | "sources";

export function DiscoveryClient({
  profile,
  settings,
  migrationRequired,
  migrationNotice,
  sources,
  candidates,
  buildings,
  departments,
  hostels,
  facilities,
  floors = [],
  rooms = [],
  entrances = [],
  outdoorGeometries = [],
}: DiscoveryClientProps) {
  const router = useRouter();
  const canStage = hasAdminPermission(profile, "stage_discovery", settings);
  const canApprove = hasAdminPermission(profile, "approve_discovery", settings);

  const [tab, setTab] = useState<DiscoveryTab>("buildings");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string>(candidates[0]?.candidate_id ?? "");
  const [manualTargetId, setManualTargetId] = useState<string>("");
  const [newRecordId, setNewRecordId] = useState<string>("");
  const [decisionNote, setDecisionNote] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  // Manual research lead modal state
  const [showManualModal, setShowManualModal] = useState(false);
  const [manualLead, setManualLead] = useState({
    candidate_id: "CAND-MANUAL-001",
    discovery_source_id: sources[0]?.discovery_source_id ?? "DSC-SRC-MANIT-OFFICIAL-WEB",
    source_url: "https://www.manit.ac.in/",
    license_type: "Official Public Institutional Website",
    entity_type: "building" as DiscoveryEntityType,
    proposed_name: "",
    proposed_category: "Academic",
    evidence_summary: "",
  });

  const stats = useMemo(() => {
    const discoveredBuildings = candidates.filter((c) =>
      ["building", "building_alias", "outdoor_geometry", "campus_boundary"].includes(c.entity_type)
    ).length;
    const unmatched = candidates.filter((c) => !c.matched_entity_id).length;
    const duplicates = candidates.filter(
      (c) => Boolean(c.duplicate_of_candidate_id) || c.decision_status === "DUPLICATE"
    ).length;
    const conflicts = candidates.filter((c) => c.conflict_flags.length > 0).length;
    const promoted = candidates.filter(
      (c) => c.decision_status === "MERGED" || c.decision_status === "CREATED_NEW"
    ).length;
    return { discoveredBuildings, unmatched, duplicates, conflicts, promoted };
  }, [candidates]);

  const filteredCandidates = useMemo(() => {
    const q = query.trim().toLowerCase();
    return candidates.filter((c) => {
      if (
        tab === "buildings" &&
        !["building", "building_alias", "outdoor_geometry", "campus_boundary"].includes(
          c.entity_type
        )
      ) {
        return false;
      }
      if (tab === "unmatched" && Boolean(c.matched_entity_id)) return false;
      if (
        tab === "duplicates" &&
        !c.duplicate_of_candidate_id &&
        c.decision_status !== "DUPLICATE"
      ) {
        return false;
      }
      if (tab === "conflicts" && c.conflict_flags.length === 0) return false;
      if (!q) return true;
      return `${c.candidate_id} ${c.proposed_name} ${c.entity_type} ${c.matched_entity_id ?? ""} ${c.evidence_summary}`
        .toLowerCase()
        .includes(q);
    });
  }, [candidates, tab, query]);

  const activeCandidate = useMemo(
    () =>
      filteredCandidates.find((c) => c.candidate_id === selectedId) ??
      candidates.find((c) => c.candidate_id === selectedId) ??
      filteredCandidates[0] ??
      null,
    [filteredCandidates, candidates, selectedId]
  );

  const effectiveTargetId = manualTargetId || activeCandidate?.matched_entity_id || "";

  const previewContext = useMemo(
    () =>
      resolveDiscoveryContext({
        candidate: activeCandidate,
        targetEntityId: effectiveTargetId,
        buildings,
        departments,
        hostels,
        facilities,
        floors,
        rooms,
        entrances,
        outdoorGeometries,
      }),
    [
      activeCandidate,
      effectiveTargetId,
      buildings,
      departments,
      hostels,
      facilities,
      floors,
      rooms,
      entrances,
      outdoorGeometries,
    ]
  );

  const candidateTags = useMemo(() => {
    const p = activeCandidate?.proposed_payload ?? {};
    const tags =
      typeof p.tags === "object" && p.tags !== null
        ? (p.tags as Record<string, unknown>)
        : p;
    return Object.entries(tags)
      .filter(([, v]) => v !== null && v !== undefined && typeof v !== "object")
      .slice(0, 12);
  }, [activeCandidate]);

  const targetSummary = useMemo(() => {
    if (!effectiveTargetId) return null;
    const b = buildings.find((x) => x.building_id === effectiveTargetId);
    if (b) {
      return {
        kind: "building",
        id: b.building_id,
        name: b.name,
        status: b.verification_status,
        meta: `Category: ${b.category} · OSM: ${b.osm_source_id ?? "unmatched"} · Floors: ${b.floors_declared ?? "n/a"}`,
      };
    }
    const d = departments.find((x) => x.department_id === effectiveTargetId);
    if (d) {
      return {
        kind: "department",
        id: d.department_id,
        name: d.name,
        status: d.verification_status,
        meta: `Type: ${d.dept_type} · Building: ${d.building_id ?? "UNRESOLVED"}`,
      };
    }
    const h = hostels.find((x) => x.hostel_id === effectiveTargetId);
    if (h) {
      return {
        kind: "hostel",
        id: h.hostel_id,
        name: h.official_name ?? `Hostel ${h.hostel_number}`,
        status: h.verification_status,
        meta: `Gender: ${h.gender} · Building: ${h.building_id ?? "unlinked"}`,
      };
    }
    const f = facilities.find((x) => x.poi_id === effectiveTargetId);
    if (f) {
      return {
        kind: "facility",
        id: f.poi_id,
        name: f.name,
        status: f.verification_status,
        meta: `Type: ${f.facility_type} · Building: ${f.building_id ?? "unlinked"}`,
      };
    }
    return null;
  }, [effectiveTargetId, buildings, departments, hostels, facilities]);

  const targetOptions = useMemo(() => {
    const opts: Array<{ id: string; label: string }> = [];
    for (const b of buildings) {
      opts.push({ id: b.building_id, label: `[Building] ${b.building_id} — ${b.name}` });
    }
    for (const d of departments) {
      opts.push({ id: d.department_id, label: `[Dept] ${d.department_id} — ${d.name}` });
    }
    for (const h of hostels) {
      opts.push({
        id: h.hostel_id,
        label: `[Hostel] ${h.hostel_id} — Hostel ${h.hostel_number}${h.official_name ? ` (${h.official_name})` : ""}`,
      });
    }
    for (const f of facilities) {
      opts.push({ id: f.poi_id, label: `[Facility] ${f.poi_id} — ${f.name}` });
    }
    return opts;
  }, [buildings, departments, hostels, facilities]);

  const handleLoadProcessedBundle = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/discovery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "LOAD_PROCESSED_BUNDLE" }),
      });
      const json = (await res.json()) as {
        error?: string;
        sourcesAdded?: number;
        candidatesStaged?: number;
        duplicatesDetected?: number;
        conflictsDetected?: number;
      };
      if (!res.ok) throw new Error(json.error ?? "Failed to stage discovery bundle.");
      setFeedback({
        kind: "ok",
        text: `Staged ${json.candidatesStaged ?? 0} candidate(s) and ${json.sourcesAdded ?? 0} source(s) (${json.duplicatesDetected ?? 0} duplicate(s), ${json.conflictsDetected ?? 0} conflict(s)). Public map untouched.`,
      });
      router.refresh();
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Discovery bundle import failed.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleStageManualLead = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/discovery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "STAGE_MANUAL_CANDIDATE",
          candidate: {
            ...manualLead,
            retrieved_at: new Date().toISOString(),
            confidence: "LOW",
            proposed_verification_status: "UNVERIFIED",
          },
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Failed to stage research lead.");
      setShowManualModal(false);
      setManualLead({
        ...manualLead,
        candidate_id: `CAND-MANUAL-${Date.now().toString().slice(-6)}`,
        proposed_name: "",
        evidence_summary: "",
      });
      setFeedback({
        kind: "ok",
        text: "Research lead staged for OWNER review without modifying live tables.",
      });
      router.refresh();
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to stage lead.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDecision = async (
    action: "APPROVE_MERGE" | "CREATE_NEW" | "REJECT" | "MARK_DUPLICATE"
  ) => {
    if (!activeCandidate) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/discovery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "DECIDE",
          decision: {
            candidateId: activeCandidate.candidate_id,
            action,
            targetEntityId: action === "APPROVE_MERGE" ? effectiveTargetId || null : null,
            duplicateOfCandidateId:
              action === "MARK_DUPLICATE"
                ? activeCandidate.duplicate_of_candidate_id
                : null,
            newRecordId: action === "CREATE_NEW" && newRecordId.trim() ? newRecordId.trim() : null,
            decisionNote: decisionNote.trim() || null,
          },
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Decision failed.");

      setFeedback({
        kind: "ok",
        text:
          action === "REJECT"
            ? `Rejected candidate ${activeCandidate.candidate_id}.`
            : action === "MARK_DUPLICATE"
              ? `Marked ${activeCandidate.candidate_id} as duplicate.`
              : `Decision '${action}' applied and staged as DRAFT in Review Queue.`,
      });
      setDecisionNote("");
      setNewRecordId("");
      setManualTargetId("");
      router.refresh();
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed discovery decision.",
      });
    } finally {
      setBusy(false);
    }
  };

  const statusTone = (status: DiscoveryCandidateRecord["decision_status"]) => {
    if (status === "MERGED" || status === "CREATED_NEW" || status === "APPROVED") return "verified";
    if (status === "NEEDS_REVIEW") return "partial";
    if (status === "DUPLICATE") return "osm";
    if (status === "REJECTED") return "unavailable";
    return "neutral";
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-6">
      {/* Header */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
            <Radar className="h-6 w-6 text-indigo-600" />
            Campus Data Discovery &amp; Research Staging
          </h1>
          <p className="text-sm text-slate-500">
            Review OSM/Overpass and official MANIT disclosures cleanly before promoting any draft.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            href="/api/admin/discovery/export?format=csv"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </a>
          <a
            href="/api/admin/discovery/export?format=geojson"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FileJson className="h-3.5 w-3.5" />
            Export GeoJSON (ODbL)
          </a>
          {canStage && !migrationRequired && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setManualLead((prev) => ({
                    ...prev,
                    candidate_id: `CAND-MANUAL-${Date.now().toString().slice(-6)}`,
                  }));
                  setShowManualModal(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Stage Research Lead
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleLoadProcessedBundle}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                <Database className="h-3.5 w-3.5" />
                Load Discovered Bundle into DB
              </button>
            </>
          )}
        </div>
      </div>

      {/* Notices */}
      {migrationRequired && migrationNotice && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
          <div className="font-bold">Supabase Migration 006 Required for Persistent Actions</div>
          <p className="mt-1">{migrationNotice}</p>
        </div>
      )}

      {!canApprove && (
        <div className="flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs text-blue-950">
          <Lock className="h-4 w-4 shrink-0 text-blue-700" />
          Signed in as <strong>{profile.role}</strong>. Discovery approval, merge, rejection, and
          record creation require explicit <strong>OWNER</strong> authorization.
        </div>
      )}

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

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { label: "Research Sources", value: sources.length, tone: "text-slate-900" },
          { label: "Total Candidates", value: candidates.length, tone: "text-indigo-700" },
          { label: "Building Leads", value: stats.discoveredBuildings, tone: "text-blue-700" },
          { label: "Unmatched Records", value: stats.unmatched, tone: "text-amber-700" },
          { label: "Duplicates", value: stats.duplicates, tone: "text-purple-700" },
          { label: "Conflicts Flagged", value: stats.conflicts, tone: "text-rose-700" },
        ].map((card) => (
          <div
            key={card.label}
            className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs"
          >
            <div className="text-[11px] font-medium text-slate-500">{card.label}</div>
            <div className={`mt-1 text-xl font-bold ${card.tone}`}>{card.value}</div>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: "buildings", label: `Discovered Buildings (${stats.discoveredBuildings})` },
              { id: "unmatched", label: `Unmatched Records (${stats.unmatched})` },
              { id: "duplicates", label: `Duplicates (${stats.duplicates})` },
              { id: "conflicts", label: `Conflicts (${stats.conflicts})` },
              { id: "all", label: `All Candidates (${candidates.length})` },
              { id: "sources", label: `Research Sources (${sources.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                tab === t.id
                  ? "bg-indigo-600 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab !== "sources" && (
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5">
            <Search className="h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter candidate name, ID, OSM..."
              className="w-56 bg-transparent text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none"
            />
          </div>
        )}
      </div>

      {/* Research Sources Tab */}
      {tab === "sources" ? (
        <div className="grid gap-3 md:grid-cols-2">
          {sources.map((src) => (
            <div
              key={src.discovery_source_id}
              className="rounded-2xl border border-slate-200 bg-white p-4 text-xs shadow-2xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-mono text-[11px] font-semibold text-indigo-700">
                    {src.discovery_source_id}
                  </div>
                  <h3 className="mt-0.5 text-sm font-bold text-slate-900">{src.title}</h3>
                </div>
                <Badge tone={src.robots_policy === "ROBOTS_BLOCKED_MANUAL_ONLY" || src.robots_policy === "NO_SCRAPE_REFERENCE_ONLY" ? "review" : "verified"}>
                  {src.robots_policy}
                </Badge>
              </div>
              <div className="mt-2 space-y-1 text-slate-600">
                <div>
                  <strong>Kind:</strong> {src.source_kind} · <strong>License:</strong> {src.license_type}
                </div>
                {src.attribution_text && (
                  <div>
                    <strong>Attribution:</strong> {src.attribution_text}
                  </div>
                )}
                {src.source_url && (
                  <div className="truncate">
                    <strong>URL:</strong>{" "}
                    <a
                      href={src.source_url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-blue-600 underline"
                    >
                      {src.source_url}
                    </a>
                  </div>
                )}
                <div>
                  <strong>Last Retrieved:</strong>{" "}
                  {src.last_retrieved_at
                    ? new Date(src.last_retrieved_at).toLocaleString("en-IN", {
                        timeZone: "Asia/Kolkata",
                      })
                    : "Manual reference only"}
                </div>
                {src.retrieval_notes && (
                  <p className="rounded-lg bg-slate-50 p-2 text-[11px] text-slate-600">
                    {src.retrieval_notes}
                  </p>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        /* Master / Detail Discovery Inspector */
        <div className="grid gap-4 lg:grid-cols-12">
          {/* Left Candidate List */}
          <div className="max-h-[70vh] space-y-2 overflow-y-auto pr-1 lg:col-span-5 custom-scrollbar">
            {filteredCandidates.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-xs text-slate-500">
                No candidates match this filter.
              </div>
            ) : (
              filteredCandidates.map((c) => {
                const active = activeCandidate?.candidate_id === c.candidate_id;
                return (
                  <button
                    key={c.candidate_id}
                    type="button"
                    onClick={() => {
                      setSelectedId(c.candidate_id);
                      setManualTargetId("");
                    }}
                    className={`w-full rounded-2xl border p-3.5 text-left transition ${
                      active
                        ? "border-indigo-500 bg-indigo-50/50 shadow-xs"
                        : "border-slate-200 bg-white hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-bold text-slate-900">
                          {c.proposed_name}
                        </div>
                        <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                          {c.candidate_id} · {c.entity_type}
                        </div>
                      </div>
                      <Badge tone={statusTone(c.decision_status)}>{c.decision_status}</Badge>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5 text-[10px]">
                      <Badge tone={c.matched_entity_id ? "osm" : "neutral"}>
                        {c.matched_entity_id
                          ? `Match: ${c.matched_entity_id} (${c.match_method})`
                          : c.match_method}
                      </Badge>
                      {c.duplicate_of_candidate_id && (
                        <Badge tone="review">Dup of {c.duplicate_of_candidate_id}</Badge>
                      )}
                      {c.conflict_flags.length > 0 && (
                        <Badge tone="unavailable">
                          {c.conflict_flags.length} flag(s)
                        </Badge>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Right Candidate Details & OWNER Approval Actions */}
          <div className="lg:col-span-7">
            {!activeCandidate ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-xs text-slate-500">
                Select a candidate on the left to inspect evidence, provenance, and actions.
              </div>
            ) : (
              <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 text-xs shadow-xs">
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={statusTone(activeCandidate.decision_status)}>
                        {activeCandidate.decision_status}
                      </Badge>
                      <Badge tone="osm">{activeCandidate.entity_type}</Badge>
                      <Badge tone="neutral">Confidence: {activeCandidate.confidence}</Badge>
                    </div>
                    <h2 className="mt-1.5 text-lg font-bold text-slate-900">
                      {activeCandidate.proposed_name}
                    </h2>
                    <div className="font-mono text-[11px] text-slate-500">
                      {activeCandidate.candidate_id} · Source:{" "}
                      {activeCandidate.discovery_source_id}
                    </div>
                  </div>
                </div>

                {/* Visual Location & Target Building Context Preview */}
                <div className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/35 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5 font-bold text-slate-900">
                        <Building2 className="h-4 w-4 text-indigo-600" />
                        Location &amp; Building Context Preview
                      </div>
                      <p className="text-[11px] text-slate-600">
                        See where this discovery is located on MANIT campus and which building
                        record it replaces or enriches.
                      </p>
                    </div>
                    {previewContext.targetBuilding ? (
                      <Badge
                        tone={
                          previewContext.targetBuilding.verification_status === "VERIFIED"
                            ? "verified"
                            : "osm"
                        }
                      >
                        For: {previewContext.targetBuilding.building_id}
                      </Badge>
                    ) : (
                      <Badge tone="neutral">No Target Building Locked</Badge>
                    )}
                  </div>

                  <DiscoveryPreviewMap
                    candidateName={activeCandidate.proposed_name}
                    context={previewContext}
                    onSelectNearbyBuilding={(bId) => setManualTargetId(bId)}
                  />

                  {/* Which building it is taking place for & what is inside */}
                  <div className="rounded-xl border border-slate-200 bg-white p-3">
                    {previewContext.targetBuilding ? (
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-2">
                          <div>
                            <div className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
                              Taking Place For ({previewContext.targetEntityKind ?? "building"})
                            </div>
                            <div className="text-sm font-bold text-slate-900">
                              {previewContext.targetBuilding.building_id} —{" "}
                              {previewContext.targetBuilding.name}
                            </div>
                            {previewContext.targetBuilding.description && (
                              <div className="text-[11px] text-slate-600">
                                {previewContext.targetBuilding.description}
                              </div>
                            )}
                            {previewContext.targetBuilding.common_name && (
                              <div className="text-[11px] text-slate-500">
                                Also known as: {previewContext.targetBuilding.common_name}
                              </div>
                            )}
                            {previewContext.targetBuilding.mapping_note && (
                              <div className="text-[10px] text-slate-500">
                                {previewContext.targetBuilding.mapping_note}
                              </div>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-1">
                            <Badge
                              tone={
                                previewContext.targetBuilding.verification_status === "VERIFIED"
                                  ? "verified"
                                  : "partial"
                              }
                            >
                              {previewContext.targetBuilding.verification_status}
                            </Badge>
                            <Badge tone="neutral">{previewContext.targetBuilding.category}</Badge>
                          </div>
                        </div>

                        {/* Diff: Stored Building vs Candidate */}
                        <div className="grid gap-2 sm:grid-cols-2">
                          <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-2 text-[11px]">
                            <div className="font-bold text-emerald-900">
                              Current Stored Record
                            </div>
                            <div className="mt-1 space-y-0.5 text-slate-700">
                              <div>
                                <strong>OSM ID:</strong>{" "}
                                <span className="font-mono">
                                  {previewContext.targetBuilding.osm_source_id ?? "unmatched"}
                                </span>
                              </div>
                              <div>
                                <strong>Declared Floors:</strong>{" "}
                                {previewContext.targetBuilding.floors_declared ?? "Not recorded"}
                              </div>
                              <div>
                                <strong>Match Status:</strong>{" "}
                                {previewContext.targetBuilding.osm_match_status}
                              </div>
                              {previewContext.targetBuilding.aliases.length > 0 && (
                                <div>
                                  <strong>Aliases:</strong>{" "}
                                  {previewContext.targetBuilding.aliases.join(", ")}
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-2 text-[11px]">
                            <div className="font-bold text-indigo-900">
                              Discovered Candidate
                            </div>
                            <div className="mt-1 space-y-0.5 text-slate-700">
                              <div>
                                <strong>Source Key:</strong>{" "}
                                <span className="font-mono">
                                  {activeCandidate.source_record_key ?? "manual"}
                                </span>
                              </div>
                              <div>
                                <strong>Proposed Category:</strong>{" "}
                                {activeCandidate.proposed_category ?? "Unspecified"}
                              </div>
                              <div>
                                <strong>Proposed Levels:</strong>{" "}
                                {typeof activeCandidate.proposed_payload.levels === "string" ||
                                typeof activeCandidate.proposed_payload.levels === "number"
                                  ? String(activeCandidate.proposed_payload.levels)
                                  : "Not provided"}
                              </div>
                              <div>
                                <strong>Geometry:</strong>{" "}
                                {previewContext.candidateGeometry?.type ?? "None"}
                                {previewContext.distanceMeters !== null
                                  ? ` · ${previewContext.distanceMeters}m from target`
                                  : ""}
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Departments, Floors, Rooms, Facilities & Entrances on this building */}
                        <div className="space-y-1.5 border-t border-slate-100 pt-2 text-[11px]">
                          <div className="flex flex-wrap gap-1.5">
                            <span className="rounded-md bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
                              Floors mapped: {previewContext.linkedFloors.length}
                            </span>
                            <span className="rounded-md bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
                              Rooms: {previewContext.linkedRoomsCount}
                            </span>
                            <span className="rounded-md bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
                              Entrances: {previewContext.linkedEntrances.length}
                            </span>
                            <span className="rounded-md bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
                              Facilities: {previewContext.linkedFacilities.length}
                            </span>
                          </div>

                          {previewContext.linkedDepartments.length > 0 && (
                            <div>
                              <span className="font-semibold text-slate-700">
                                Departments in this building:{" "}
                              </span>
                              <span className="text-slate-700">
                                {previewContext.linkedDepartments
                                  .map((d) => `${d.name} (${d.department_id})`)
                                  .join(", ")}
                              </span>
                            </div>
                          )}

                          {previewContext.linkedHostels.length > 0 && (
                            <div>
                              <span className="font-semibold text-slate-700">
                                Hostels in this building:{" "}
                              </span>
                              <span className="text-slate-700">
                                {previewContext.linkedHostels
                                  .map(
                                    (h) =>
                                      `Hostel ${h.hostel_number}${h.official_name ? ` (${h.official_name})` : ""}`
                                  )
                                  .join(", ")}
                              </span>
                            </div>
                          )}

                          {previewContext.linkedFloors.length > 0 && (
                            <div>
                              <span className="font-semibold text-slate-700">Mapped floors: </span>
                              <span className="text-slate-600">
                                {previewContext.linkedFloors.map((f) => f.floor_name).join(" · ")}
                              </span>
                            </div>
                          )}

                          {previewContext.targetBuilding.osm_match_reason && (
                            <div className="rounded bg-slate-50 px-2 py-1 text-slate-600">
                              <strong>Existing Match Note:</strong>{" "}
                              {previewContext.targetBuilding.osm_match_reason}
                            </div>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-1 text-[11px] text-slate-600">
                        <div className="font-bold text-slate-800">
                          No existing target building linked yet
                        </div>
                        <p>
                          This candidate is currently unmatched or standalone. Click a nearby
                          building below (or select one in Target Existing Record Comparison) to
                          visually compare it on the map.
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Nearby Campus Buildings Comparison List */}
                  {previewContext.nearbyBuildings.length > 0 && (
                    <div className="rounded-xl border border-slate-200 bg-white p-3">
                      <div className="mb-1.5 font-bold text-slate-800">
                        Nearby Campus Buildings Around Candidate Location
                      </div>
                      <div className="space-y-1">
                        {previewContext.nearbyBuildings.map((nb) => {
                          const isSelectedTarget =
                            previewContext.targetBuilding?.building_id === nb.building.building_id;
                          return (
                            <div
                              key={nb.building.building_id}
                              className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] ${
                                isSelectedTarget
                                  ? "border-emerald-300 bg-emerald-50/70"
                                  : "border-slate-100 bg-slate-50"
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="truncate font-semibold text-slate-800">
                                  {nb.building.building_id} — {nb.building.name}
                                </div>
                                <div className="truncate text-[10px] text-slate-500">
                                  {nb.building.category} · ~{nb.distanceMeters}m away
                                  {nb.departmentNames.length > 0
                                    ? ` · Depts: ${nb.departmentNames.join(", ")}`
                                    : ""}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => setManualTargetId(nb.building.building_id)}
                                className={`shrink-0 rounded-md px-2 py-1 text-[10px] font-semibold ${
                                  isSelectedTarget
                                    ? "bg-emerald-600 text-white"
                                    : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                                }`}
                              >
                                {isSelectedTarget ? "Comparing" : "Compare"}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Source Provenance & License */}
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1">
                  <div className="flex items-center gap-1.5 font-bold text-slate-800">
                    <Globe className="h-3.5 w-3.5 text-blue-600" />
                    Source Provenance &amp; Licensing
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">URL:</span>
                    <a
                      href={activeCandidate.source_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-blue-600 underline"
                    >
                      {activeCandidate.source_url}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                  <div>
                    <strong>Retrieved:</strong>{" "}
                    {new Date(activeCandidate.retrieved_at).toLocaleString("en-IN", {
                      timeZone: "Asia/Kolkata",
                    })}{" "}
                    · <strong>License:</strong> {activeCandidate.license_type}
                  </div>
                  {activeCandidate.attribution_text && (
                    <div className="text-[11px] text-slate-600">
                      Attribution: {activeCandidate.attribution_text}
                    </div>
                  )}
                </div>

                {/* Evidence */}
                <div className="rounded-xl border border-slate-200 p-3">
                  <div className="font-bold text-slate-800">Evidence &amp; Extracted Attributes</div>
                  <p className="mt-1 text-slate-700">{activeCandidate.evidence_summary}</p>
                  {candidateTags.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {candidateTags.map(([k, v]) => (
                        <span
                          key={k}
                          className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[10px] text-slate-700"
                        >
                          {k}: {String(v)}
                        </span>
                      ))}
                    </div>
                  )}
                  {activeCandidate.raw_excerpt && (
                    <pre className="mt-2 max-h-28 overflow-auto rounded-lg bg-slate-900 p-2 font-mono text-[10px] text-slate-100">
                      {activeCandidate.raw_excerpt}
                    </pre>
                  )}
                  {(activeCandidate.centroid_lng !== null || activeCandidate.proposed_geom) && (
                    <div className="mt-2 flex flex-wrap gap-2 text-[11px] text-slate-600">
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-mono">
                        Geom: {activeCandidate.proposed_geom?.type ?? "Point"}
                      </span>
                      {activeCandidate.centroid_lng !== null && (
                        <span className="rounded bg-slate-100 px-2 py-0.5 font-mono">
                          Centroid: {activeCandidate.centroid_lat?.toFixed(6)},{" "}
                          {activeCandidate.centroid_lng?.toFixed(6)}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Duplicate Alert */}
                {activeCandidate.duplicate_of_candidate_id && (
                  <div className="rounded-xl border border-purple-200 bg-purple-50 p-3 text-purple-950">
                    <div className="flex items-center gap-1.5 font-bold">
                      <CopyCheck className="h-4 w-4 text-purple-700" />
                      Duplicate Detected
                    </div>
                    <p className="mt-0.5">
                      Matches earlier staged candidate{" "}
                      <strong className="font-mono">
                        {activeCandidate.duplicate_of_candidate_id}
                      </strong>
                      .
                    </p>
                  </div>
                )}

                {/* Conflicts & Protected Hints */}
                {activeCandidate.conflict_flags.length > 0 && (
                  <div className="space-y-1.5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-950">
                    <div className="flex items-center gap-1.5 font-bold">
                      <AlertTriangle className="h-4 w-4 text-amber-700" />
                      Conflicts &amp; Review Flags ({activeCandidate.conflict_flags.length})
                    </div>
                    {activeCandidate.conflict_flags.map((cf, i) => (
                      <div
                        key={`${cf.code}-${i}`}
                        className="rounded-lg border border-amber-200/80 bg-white/80 p-2 text-[11px]"
                      >
                        <div className="font-semibold">
                          [{cf.severity.toUpperCase()}] {cf.topic}
                        </div>
                        <div className="text-slate-600">{cf.message}</div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Existing Record Link & Comparison */}
                <div className="space-y-2 rounded-xl border border-slate-200 p-3">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 font-bold text-slate-800">
                      <Building2 className="h-3.5 w-3.5 text-teal-600" />
                      Target Existing Record Comparison
                    </span>
                    <span className="font-mono text-[10px] text-slate-500">
                      {activeCandidate.match_method}
                    </span>
                  </div>

                  <select
                    value={effectiveTargetId}
                    onChange={(e) => setManualTargetId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  >
                    <option value="">-- Select target campus record to merge --</option>
                    {targetOptions.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </select>

                  {targetSummary && (
                    <div className="rounded-lg bg-slate-50 p-2.5 text-[11px]">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-900">
                          {targetSummary.id} — {targetSummary.name}
                        </span>
                        <Badge
                          tone={targetSummary.status === "VERIFIED" ? "verified" : "partial"}
                        >
                          {targetSummary.status}
                        </Badge>
                      </div>
                      <div className="mt-0.5 text-slate-600">{targetSummary.meta}</div>
                      {targetSummary.status === "VERIFIED" && (
                        <div className="mt-1 flex items-center gap-1 font-semibold text-rose-700">
                          <ShieldAlert className="h-3.5 w-3.5" />
                          Protected: Existing VERIFIED record cannot be overwritten.
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* OWNER Approval Controls */}
                <div className="space-y-2.5 border-t border-slate-200 pt-3">
                  <div className="grid gap-2 sm:grid-cols-2">
                    <input
                      type="text"
                      disabled={!canApprove || migrationRequired}
                      value={newRecordId}
                      onChange={(e) => setNewRecordId(e.target.value)}
                      placeholder="Optional custom ID for Create New (e.g. POI-13)"
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs disabled:bg-slate-50"
                    />
                    <input
                      type="text"
                      disabled={!canApprove || migrationRequired}
                      value={decisionNote}
                      onChange={(e) => setDecisionNote(e.target.value)}
                      placeholder="OWNER verification note (logged in audit)"
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs disabled:bg-slate-50"
                    />
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={
                        busy ||
                        !canApprove ||
                        migrationRequired ||
                        !effectiveTargetId ||
                        targetSummary?.status === "VERIFIED"
                      }
                      onClick={() => handleDecision("APPROVE_MERGE")}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
                    >
                      <GitMerge className="h-3.5 w-3.5" />
                      Approve &amp; Merge (Draft)
                    </button>
                    <button
                      type="button"
                      disabled={busy || !canApprove || migrationRequired}
                      onClick={() => handleDecision("CREATE_NEW")}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 font-semibold text-white hover:bg-blue-700 disabled:opacity-40"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Create New Record (Draft)
                    </button>
                    <button
                      type="button"
                      disabled={busy || !canApprove || migrationRequired}
                      onClick={() => handleDecision("MARK_DUPLICATE")}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-purple-300 bg-purple-50 px-3 py-2 font-semibold text-purple-900 hover:bg-purple-100 disabled:opacity-40"
                    >
                      <CopyCheck className="h-3.5 w-3.5" />
                      Mark Duplicate
                    </button>
                    <button
                      type="button"
                      disabled={busy || !canApprove || migrationRequired}
                      onClick={() => handleDecision("REJECT")}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-40"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Reject
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Stage Manual Lead Modal */}
      {showManualModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={handleStageManualLead}
            className="w-full max-w-lg space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs shadow-2xl"
          >
            <h2 className="text-base font-bold text-slate-900">
              Stage Manual Campus Discovery Lead
            </h2>
            <p className="text-slate-500">
              Staged leads enter the discovery queue for OWNER verification — never live tables.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block font-semibold">Candidate ID</label>
                <input
                  required
                  value={manualLead.candidate_id}
                  onChange={(e) => setManualLead({ ...manualLead, candidate_id: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold">Entity Type</label>
                <select
                  value={manualLead.entity_type}
                  onChange={(e) =>
                    setManualLead({
                      ...manualLead,
                      entity_type: e.target.value as DiscoveryEntityType,
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                >
                  <option value="building">Building</option>
                  <option value="department">Department / Centre</option>
                  <option value="hostel">Hostel</option>
                  <option value="facility">Facility / POI</option>
                  <option value="entrance">Entrance / Gate</option>
                  <option value="room">Room</option>
                </select>
              </div>
            </div>
            <div>
              <label className="mb-1 block font-semibold">Proposed Name *</label>
              <input
                required
                value={manualLead.proposed_name}
                onChange={(e) => setManualLead({ ...manualLead, proposed_name: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold">Source URL *</label>
              <input
                required
                value={manualLead.source_url}
                onChange={(e) => setManualLead({ ...manualLead, source_url: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold">Evidence Summary *</label>
              <textarea
                required
                rows={3}
                value={manualLead.evidence_summary}
                onChange={(e) =>
                  setManualLead({ ...manualLead, evidence_summary: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowManualModal(false)}
                className="rounded-xl border border-slate-300 px-3 py-2 font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-indigo-600 px-3.5 py-2 font-semibold text-white hover:bg-indigo-700"
              >
                Stage for Review
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
