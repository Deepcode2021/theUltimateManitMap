"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileUp,
  XCircle,
} from "lucide-react";
import type { AdminProfile, SystemSettingsState } from "@/lib/admin/types";
import type { ImportTargetHint, ParsedImportBundle } from "@/lib/admin/importer";
import { hasAdminPermission } from "@/lib/admin/permissions";
import { Badge } from "@/components/ui/Badge";

interface DataImportClientProps {
  profile: AdminProfile;
  settings: SystemSettingsState;
}

export function DataImportClient({ profile, settings }: DataImportClientProps) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [targetHint, setTargetHint] = useState<ImportTargetHint>("auto");
  const [bundle, setBundle] = useState<ParsedImportBundle | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const canImport = hasAdminPermission(profile, "import_data", settings);
  const canExport = hasAdminPermission(profile, "export_data", settings);

  const hasBlockingErrors = Boolean(
    bundle &&
      (bundle.issues.some((i) => i.severity === "error") ||
        bundle.missingRelationships.some((m) => m.severity === "error"))
  );

  const handlePreview = async () => {
    if (!file) return;
    setBusy(true);
    setFeedback(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("action", "preview");
      fd.append("targetHint", targetHint);

      const res = await fetch("/api/admin/import", { method: "POST", body: fd });
      const json = (await res.json()) as { error?: string; bundle?: ParsedImportBundle };
      if (!res.ok || !json.bundle) throw new Error(json.error ?? "Preview failed.");
      setBundle(json.bundle);
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to parse file.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCommit = async () => {
    if (!file || !bundle || hasBlockingErrors) return;
    setBusy(true);
    setFeedback(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("action", "commit");
      fd.append("targetHint", targetHint);

      const res = await fetch("/api/admin/import", { method: "POST", body: fd });
      const json = (await res.json()) as {
        error?: string;
        commitResult?: { importedCount: number; skippedDuplicates: number };
      };
      if (!res.ok) throw new Error(json.error ?? "Import save failed.");

      setFeedback({
        kind: "ok",
        text: `Imported ${json.commitResult?.importedCount ?? 0} draft record(s). Skipped ${json.commitResult?.skippedDuplicates ?? 0} duplicate(s) without overwriting.`,
      });
      router.refresh();
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to save imported records.",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
            <FileSpreadsheet className="h-6 w-6 text-emerald-600" />
            Data Import &amp; Export
          </h1>
          <p className="text-sm text-slate-500">
            Preview, validate, and import XLSX, CSV, or GeoJSON without silently overwriting
            existing campus records.
          </p>
        </div>

        {canExport && (
          <div className="flex flex-wrap gap-2">
            <a
              href="/api/admin/export?format=xlsx"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <Download className="h-4 w-4 text-emerald-600" />
              Export XLSX Workbook
            </a>
            <a
              href="/api/admin/export?format=geojson"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <Download className="h-4 w-4 text-blue-600" />
              Export GeoJSON
            </a>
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

      {/* Upload & Parse Card */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="text-sm font-bold text-slate-900">
          Step 1–3: Select &amp; Parse Source File
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          Supports <code className="font-mono">.xlsx</code> (v1.0 &amp; starter/v0.1 schemas),{" "}
          <code className="font-mono">.csv</code>, and <code className="font-mono">.geojson</code>.
        </p>

        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-xs hover:bg-slate-100">
              <FileUp className="h-5 w-5 text-blue-600" />
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold text-slate-800">
                  {file ? file.name : "Choose XLSX, CSV, or GeoJSON file..."}
                </div>
                <div className="text-[11px] text-slate-500">
                  {file ? `${(file.size / 1024).toFixed(1)} KB` : "Max 15 MB"}
                </div>
              </div>
              <input
                type="file"
                accept=".xlsx,.csv,.geojson,.json"
                disabled={!canImport}
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null);
                  setBundle(null);
                }}
                className="hidden"
              />
            </label>
          </div>

          <div className="flex flex-col justify-between gap-2">
            <select
              value={targetHint}
              onChange={(e) => setTargetHint(e.target.value as ImportTargetHint)}
              className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
            >
              <option value="auto">Auto-detect sheet / file type</option>
              <option value="buildings">CSV Target: Buildings</option>
              <option value="departments">CSV Target: Departments</option>
              <option value="hostels">CSV Target: Hostels</option>
              <option value="floors">CSV Target: Floors</option>
              <option value="rooms">CSV Target: Rooms</option>
              <option value="facilities">CSV Target: Facilities</option>
            </select>

            <button
              type="button"
              disabled={!file || busy || !canImport}
              onClick={handlePreview}
              className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:bg-slate-300"
            >
              {busy ? "Parsing..." : "Parse & Validate Preview"}
            </button>
          </div>
        </div>
      </section>

      {/* Preview & Validation Summary */}
      {bundle && (
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Step 4–8: Validation Preview ({bundle.fileName})
              </h2>
              <p className="text-xs text-slate-500">
                Sheets detected: {bundle.sheetsDetected.join(", ")} · Total rows parsed:{" "}
                {bundle.totalRowsParsed}
              </p>
            </div>

            <button
              type="button"
              disabled={busy || hasBlockingErrors || !canImport}
              onClick={handleCommit}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              <CheckCircle2 className="h-4 w-4" />
              Confirm &amp; Save Valid Drafts
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7 text-xs">
            {[
              { label: "Buildings", count: bundle.buildings.length },
              { label: "Departments", count: bundle.departments.length },
              { label: "Hostels", count: bundle.hostels.length },
              { label: "Floors", count: bundle.floors.length },
              { label: "Rooms", count: bundle.rooms.length },
              { label: "Facilities", count: bundle.facilities.length },
              { label: "Geometries", count: bundle.geometries.length },
            ].map((s) => (
              <div key={s.label} className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                <div className="text-[10px] text-slate-500">{s.label}</div>
                <div className="text-lg font-bold text-slate-900">{s.count}</div>
              </div>
            ))}
          </div>

          {/* Issues, Duplicates, Missing Relationships */}
          <div className="grid gap-4 lg:grid-cols-3 text-xs">
            <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-3">
              <div className="flex items-center gap-1.5 font-bold text-rose-900">
                <XCircle className="h-4 w-4" />
                Validation Issues ({bundle.issues.length})
              </div>
              {bundle.issues.length === 0 ? (
                <p className="mt-1.5 text-slate-600">No schema or geometry errors detected.</p>
              ) : (
                <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto custom-scrollbar">
                  {bundle.issues.map((iss, idx) => (
                    <li key={idx} className="rounded bg-white p-1.5 text-[11px] text-rose-900">
                      <Badge tone={iss.severity === "error" ? "unavailable" : "partial"}>
                        Row {iss.rowNumber}
                      </Badge>{" "}
                      {iss.message}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3">
              <div className="flex items-center gap-1.5 font-bold text-amber-900">
                <AlertTriangle className="h-4 w-4" />
                Duplicates ({bundle.duplicates.length})
              </div>
              {bundle.duplicates.length === 0 ? (
                <p className="mt-1.5 text-slate-600">No duplicate IDs detected.</p>
              ) : (
                <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto custom-scrollbar">
                  {bundle.duplicates.map((dup, idx) => (
                    <li key={idx} className="rounded bg-white p-1.5 text-[11px] text-amber-950">
                      <span className="font-mono font-semibold">{dup.recordId}</span>: {dup.message}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-xl border border-orange-200 bg-orange-50/50 p-3">
              <div className="flex items-center gap-1.5 font-bold text-orange-900">
                <AlertTriangle className="h-4 w-4" />
                Missing Relationships ({bundle.missingRelationships.length})
              </div>
              {bundle.missingRelationships.length === 0 ? (
                <p className="mt-1.5 text-slate-600">All foreign-key links resolved.</p>
              ) : (
                <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto custom-scrollbar">
                  {bundle.missingRelationships.map((mr, idx) => (
                    <li key={idx} className="rounded bg-white p-1.5 text-[11px] text-orange-950">
                      Row {mr.rowNumber} ({mr.recordId}): {mr.message}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
