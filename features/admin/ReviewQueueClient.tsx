"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, CheckSquare, Send, UploadCloud, X } from "lucide-react";
import type {
  AdminProfile,
  DataChangeRecord,
  PublishStatus,
  SystemSettingsState,
} from "@/lib/admin/types";
import { hasAdminPermission } from "@/lib/admin/permissions";
import type { WorkflowAction } from "@/lib/admin/workflow";
import { Badge } from "@/components/ui/Badge";

interface ReviewQueueClientProps {
  profile: AdminProfile;
  settings: SystemSettingsState;
  changes: DataChangeRecord[];
}

export function ReviewQueueClient({
  profile,
  settings,
  changes,
}: ReviewQueueClientProps) {
  const router = useRouter();
  const [statusFilter, setStatusFilter] = useState<string>("PENDING_REVIEW");
  const [commentById, setCommentById] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const canReview = hasAdminPermission(profile, "review_change", settings);
  const canPublishApproved = hasAdminPermission(profile, "publish_approved", settings);
  const canPublishDirect = hasAdminPermission(profile, "publish_direct", settings);
  const canSubmit = hasAdminPermission(profile, "submit_review", settings);

  const filtered = useMemo(() => {
    if (statusFilter === "ALL") return changes;
    return changes.filter((c) => c.status === statusFilter);
  }, [changes, statusFilter]);

  const handleAction = async (changeId: string, action: WorkflowAction) => {
    setBusyId(changeId);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "CHANGE_ACTION",
          changeId,
          action,
          reviewComment: commentById[changeId]?.trim() || undefined,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Review action failed.");
      setFeedback({ kind: "ok", text: `Updated change ${changeId} (${action}).` });
      router.refresh();
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed workflow action.",
      });
    } finally {
      setBusyId(null);
    }
  };

  const toneForStatus = (s: PublishStatus) =>
    s === "PUBLISHED"
      ? "verified"
      : s === "APPROVED"
        ? "osm"
        : s === "PENDING_REVIEW"
          ? "partial"
          : s === "REJECTED" || s === "ARCHIVED"
            ? "unavailable"
            : "neutral";

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
            <CheckSquare className="h-6 w-6 text-amber-600" />
            Draft Review &amp; Publishing Queue
          </h1>
          <p className="text-sm text-slate-500">
            Public visitors see PUBLISHED records only. Review, approve, reject, or publish staged
            drafts here.
          </p>
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold"
        >
          <option value="PENDING_REVIEW">
            Pending Review ({changes.filter((c) => c.status === "PENDING_REVIEW").length})
          </option>
          <option value="DRAFT">
            Drafts ({changes.filter((c) => c.status === "DRAFT").length})
          </option>
          <option value="APPROVED">
            Approved ({changes.filter((c) => c.status === "APPROVED").length})
          </option>
          <option value="PUBLISHED">
            Published ({changes.filter((c) => c.status === "PUBLISHED").length})
          </option>
          <option value="REJECTED">
            Rejected ({changes.filter((c) => c.status === "REJECTED").length})
          </option>
          <option value="ALL">All ({changes.length})</option>
        </select>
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

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
          No changes matching status <strong>{statusFilter}</strong>.
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((chg) => (
            <div
              key={chg.change_id}
              className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={toneForStatus(chg.status)}>{chg.status}</Badge>
                    <Badge tone="neutral">{chg.operation}</Badge>
                    <span className="font-mono text-xs font-semibold text-slate-700">
                      {chg.entity_type}:{chg.entity_id}
                    </span>
                  </div>
                  <h2 className="mt-1.5 text-sm font-bold text-slate-900">{chg.summary}</h2>
                  <p className="text-[11px] text-slate-500">
                    Submitted by {chg.submitted_by_email ?? "admin"} ·{" "}
                    {new Date(chg.created_at).toLocaleString("en-IN", {
                      timeZone: "Asia/Kolkata",
                    })}
                  </p>
                </div>
              </div>

              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                  <div className="text-[10px] font-bold uppercase text-slate-500">
                    Previous Snapshot
                  </div>
                  <pre className="mt-1 max-h-32 overflow-auto font-mono text-[11px] text-slate-700">
                    {chg.previous_data
                      ? JSON.stringify(chg.previous_data, null, 2)
                      : "New record (no previous snapshot)"}
                  </pre>
                </div>
                <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-2.5">
                  <div className="text-[10px] font-bold uppercase text-blue-700">
                    Proposed Snapshot
                  </div>
                  <pre className="mt-1 max-h-32 overflow-auto font-mono text-[11px] text-slate-800">
                    {JSON.stringify(chg.proposed_data, null, 2)}
                  </pre>
                </div>
              </div>

              <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <input
                  type="text"
                  value={commentById[chg.change_id] ?? chg.review_comment ?? ""}
                  onChange={(e) =>
                    setCommentById((prev) => ({ ...prev, [chg.change_id]: e.target.value }))
                  }
                  placeholder="Optional review comment..."
                  className="flex-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
                />
                <div className="flex flex-wrap gap-2">
                  {(chg.status === "DRAFT" || chg.status === "REJECTED") && canSubmit && (
                    <button
                      type="button"
                      disabled={busyId === chg.change_id}
                      onClick={() => handleAction(chg.change_id, "SUBMIT_REVIEW")}
                      className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
                    >
                      <Send className="h-3.5 w-3.5" /> Submit for Review
                    </button>
                  )}

                  {chg.status === "PENDING_REVIEW" && canReview && (
                    <>
                      <button
                        type="button"
                        disabled={busyId === chg.change_id}
                        onClick={() => handleAction(chg.change_id, "APPROVE")}
                        className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                      >
                        <Check className="h-3.5 w-3.5" /> Approve
                      </button>
                      <button
                        type="button"
                        disabled={busyId === chg.change_id}
                        onClick={() => handleAction(chg.change_id, "REJECT")}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                      >
                        <X className="h-3.5 w-3.5" /> Reject
                      </button>
                    </>
                  )}

                  {((chg.status === "APPROVED" && canPublishApproved) ||
                    ((chg.status === "DRAFT" || chg.status === "PENDING_REVIEW") &&
                      canPublishDirect)) && (
                    <button
                      type="button"
                      disabled={busyId === chg.change_id}
                      onClick={() => handleAction(chg.change_id, "PUBLISH")}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      <UploadCloud className="h-3.5 w-3.5" /> Publish to Live Map
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
