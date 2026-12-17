"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { History, RotateCcw, ShieldCheck } from "lucide-react";
import type {
  AdminProfile,
  AuditLogRecord,
  RecordVersionRecord,
  SystemSettingsState,
} from "@/lib/admin/types";
import { hasAdminPermission } from "@/lib/admin/permissions";
import { Badge } from "@/components/ui/Badge";

interface HistoryClientProps {
  profile: AdminProfile;
  settings: SystemSettingsState;
  auditLogs: AuditLogRecord[];
  versions: RecordVersionRecord[];
}

export function HistoryClient({
  profile,
  settings,
  auditLogs,
  versions,
}: HistoryClientProps) {
  const router = useRouter();
  const [tab, setTab] = useState<"audit" | "versions">("audit");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const canRestore = hasAdminPermission(profile, "restore_version", settings);

  const handleRestore = async (versionId: string) => {
    setBusyId(versionId);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "RESTORE_VERSION", versionId }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Restore failed.");
      setFeedback({
        kind: "ok",
        text: "Version restored cleanly and recorded as a new published version.",
      });
      router.refresh();
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Restore failed.",
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
            <History className="h-6 w-6 text-slate-700" />
            Change History &amp; Immutable Audit Log
          </h1>
          <p className="text-sm text-slate-500">
            Audit trails and published snapshots are append-only and cannot be erased by editors.
          </p>
        </div>

        <div className="inline-flex rounded-xl bg-slate-200/70 p-1 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setTab("audit")}
            className={`rounded-lg px-3 py-1.5 ${
              tab === "audit" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"
            }`}
          >
            Audit Logs ({auditLogs.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("versions")}
            className={`rounded-lg px-3 py-1.5 ${
              tab === "versions" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"
            }`}
          >
            Published Versions ({versions.length})
          </button>
        </div>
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

      {tab === "audit" ? (
        <div className="space-y-3">
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-600">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            Protected by PostgreSQL immutability trigger (`prevent_history_mutation`) — audit entries
            cannot be deleted or altered.
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">Actor &amp; Role</th>
                    <th className="px-4 py-3">Action</th>
                    <th className="px-4 py-3">Entity</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Changes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditLogs.map((log) => (
                    <tr key={log.log_id} className="align-top hover:bg-slate-50">
                      <td className="px-4 py-3 whitespace-nowrap text-slate-500">
                        {new Date(log.created_at).toLocaleString("en-IN", {
                          timeZone: "Asia/Kolkata",
                        })}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{log.actor_email}</div>
                        <div className="text-[10px] text-slate-500">{log.actor_role}</div>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone="osm">{log.action}</Badge>
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-800">
                        {log.entity_type}:{log.entity_id}
                      </td>
                      <td className="px-4 py-3">{log.publish_status ?? "—"}</td>
                      <td className="px-4 py-3">
                        <details className="cursor-pointer">
                          <summary className="font-semibold text-blue-600">Inspect diff</summary>
                          <pre className="mt-1 max-w-sm overflow-auto rounded bg-slate-900 p-2 font-mono text-[10px] text-slate-100">
                            {JSON.stringify(
                              { prev: log.previous_values, next: log.new_values },
                              null,
                              2
                            )}
                          </pre>
                        </details>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {versions.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
              No published version snapshots recorded yet. Publish an edit to create a restorable
              snapshot.
            </div>
          ) : (
            versions.map((ver) => (
              <div
                key={ver.version_id}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <Badge tone="verified">v{ver.version_number}</Badge>
                    <span className="font-mono text-xs font-bold text-slate-900">
                      {ver.entity_type}:{ver.entity_id}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Published by {ver.published_by_email ?? "admin"} ·{" "}
                    {new Date(ver.created_at).toLocaleString("en-IN", {
                      timeZone: "Asia/Kolkata",
                    })}
                  </p>
                  <details className="mt-2 text-xs">
                    <summary className="cursor-pointer font-semibold text-blue-600">
                      View stored snapshot
                    </summary>
                    <pre className="mt-1 max-h-40 overflow-auto rounded-lg bg-slate-50 p-2 font-mono text-[11px]">
                      {JSON.stringify(ver.snapshot, null, 2)}
                    </pre>
                  </details>
                </div>

                {canRestore && (
                  <button
                    type="button"
                    disabled={busyId === ver.version_id}
                    onClick={() => handleRestore(ver.version_id)}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5 text-blue-600" />
                    Restore Version
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
