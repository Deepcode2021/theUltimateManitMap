"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Lock, Save, Settings, UserPlus } from "lucide-react";
import type { AdminProfile, AdminRole, SystemSettingsState } from "@/lib/admin/types";
import { hasAdminPermission } from "@/lib/admin/permissions";
import { Badge } from "@/components/ui/Badge";

interface SettingsClientProps {
  profile: AdminProfile;
  settings: SystemSettingsState;
  adminProfiles: AdminProfile[];
}

export function SettingsClient({
  profile,
  settings: initialSettings,
  adminProfiles,
}: SettingsClientProps) {
  const router = useRouter();
  const isOwner = hasAdminPermission(profile, "manage_settings", initialSettings);

  const [settings, setSettings] = useState(initialSettings);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteName, setInviteName] = useState("");
  const [inviteRole, setInviteRole] = useState<AdminRole>("EDITOR");
  const [inviteCanPublish, setInviteCanPublish] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const handleSaveSettings = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ section: "settings", settings }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Failed to update settings.");
      setFeedback({ kind: "ok", text: "System publishing settings updated." });
      router.refresh();
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Update failed.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleInviteUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          section: "user",
          user: {
            action: "CREATE",
            email: inviteEmail.trim(),
            display_name: inviteName.trim() || inviteEmail.trim(),
            role: inviteRole,
            can_publish_directly: inviteCanPublish,
            is_active: true,
          },
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Failed to invite administrator.");
      setInviteEmail("");
      setInviteName("");
      setFeedback({ kind: "ok", text: `Administrator invite sent to ${inviteEmail}.` });
      router.refresh();
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Invite failed.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRoleUpdate = async (
    target: AdminProfile,
    nextRole: AdminRole,
    nextActive: boolean,
    nextCanPub: boolean
  ) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          section: "user",
          user: {
            action: "UPDATE_ROLE",
            user_id: target.user_id,
            role: nextRole,
            is_active: nextActive,
            can_publish_directly: nextCanPub,
          },
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Failed to update role.");
      setFeedback({ kind: "ok", text: `Updated ${target.email} role to ${nextRole}.` });
      router.refresh();
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Update failed.",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
          <Settings className="h-6 w-6 text-slate-700" />
          System Settings &amp; Administrator Roles
        </h1>
        <p className="text-sm text-slate-500">
          Configure publishing governance and manage OWNER / ADMIN / EDITOR / REVIEWER accounts.
        </p>
      </div>

      {!isOwner && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950">
          <Lock className="h-4 w-4 shrink-0" />
          Signed in as <strong>{profile.role}</strong>. System settings and user management are
          restricted to the <strong>OWNER</strong> role.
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

      {/* Workflow Settings */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
        <h2 className="text-sm font-bold text-slate-900">Workflow &amp; Validation Policies</h2>

        <label className="flex items-center justify-between rounded-xl border border-slate-200 p-3">
          <div>
            <div className="font-semibold text-slate-800">Allow ADMIN Direct Publish</div>
            <div className="text-slate-500">
              When disabled, ADMIN edits must go through REVIEWER approval before publishing.
            </div>
          </div>
          <input
            type="checkbox"
            disabled={!isOwner}
            checked={settings.allow_admin_direct_publish}
            onChange={(e) =>
              setSettings({ ...settings, allow_admin_direct_publish: e.target.checked })
            }
          />
        </label>

        <label className="flex items-center justify-between rounded-xl border border-slate-200 p-3">
          <div>
            <div className="font-semibold text-slate-800">Allow Authorized REVIEWER Publish</div>
            <div className="text-slate-500">
              Permits reviewers with direct publish flag to publish upon approving a change.
            </div>
          </div>
          <input
            type="checkbox"
            disabled={!isOwner}
            checked={settings.allow_reviewer_publish}
            onChange={(e) =>
              setSettings({ ...settings, allow_reviewer_publish: e.target.checked })
            }
          />
        </label>

        <label className="flex items-center justify-between rounded-xl border border-slate-200 p-3">
          <div>
            <div className="font-semibold text-slate-800">
              Require Valid Topology Geometry Before Publish
            </div>
            <div className="text-slate-500">
              Rejects self-intersecting polygons, unclosed rings, or out-of-bounds coordinates.
            </div>
          </div>
          <input
            type="checkbox"
            disabled={!isOwner}
            checked={settings.require_valid_geometry_for_publish}
            onChange={(e) =>
              setSettings({
                ...settings,
                require_valid_geometry_for_publish: e.target.checked,
              })
            }
          />
        </label>

        <label className="flex items-center justify-between rounded-xl border border-slate-200 p-3">
          <div>
            <div className="font-semibold text-slate-800">
              Allow ADMIN Discovery Approvals
            </div>
            <div className="text-slate-500">
              Default disabled (OWNER-only). Enable only when delegating candidate approval/merge.
            </div>
          </div>
          <input
            type="checkbox"
            disabled={!isOwner}
            checked={Boolean(settings.allow_admin_discovery_approve)}
            onChange={(e) =>
              setSettings({
                ...settings,
                allow_admin_discovery_approve: e.target.checked,
              })
            }
          />
        </label>

        <label className="flex items-center justify-between rounded-xl border border-slate-200 p-3">
          <div>
            <div className="font-semibold text-slate-800">
              Allow REVIEWER Discovery Approvals
            </div>
            <div className="text-slate-500">
              Default disabled (OWNER-only). Keeps candidate merge gated until explicitly allowed.
            </div>
          </div>
          <input
            type="checkbox"
            disabled={!isOwner}
            checked={Boolean(settings.allow_reviewer_discovery_approve)}
            onChange={(e) =>
              setSettings({
                ...settings,
                allow_reviewer_discovery_approve: e.target.checked,
              })
            }
          />
        </label>

        {isOwner && (
          <div className="pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={handleSaveSettings}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 font-semibold text-white hover:bg-blue-700"
            >
              <Save className="h-3.5 w-3.5" /> Save Settings
            </button>
          </div>
        )}
      </section>

      {/* Owner Administrator Management */}
      {isOwner && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 text-xs">
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <UserPlus className="h-4 w-4 text-blue-600" />
            Invite Administrator (Owner Only)
          </h2>

          <form onSubmit={handleInviteUser} className="grid gap-3 sm:grid-cols-4">
            <input
              type="email"
              required
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="colleague@manit.ac.in"
              className="rounded-lg border border-slate-300 px-3 py-2"
            />
            <input
              type="text"
              value={inviteName}
              onChange={(e) => setInviteName(e.target.value)}
              placeholder="Display Name"
              className="rounded-lg border border-slate-300 px-3 py-2"
            />
            <select
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as AdminRole)}
              className="rounded-lg border border-slate-300 px-3 py-2"
            >
              <option value="EDITOR">EDITOR</option>
              <option value="REVIEWER">REVIEWER</option>
              <option value="ADMIN">ADMIN</option>
              <option value="OWNER">OWNER</option>
            </select>
            <div className="flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-700">
                <input
                  type="checkbox"
                  checked={inviteCanPublish}
                  onChange={(e) => setInviteCanPublish(e.target.checked)}
                />
                Can Publish
              </label>
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-blue-600 px-3 py-2 font-semibold text-white hover:bg-blue-700"
              >
                Invite
              </button>
            </div>
          </form>

          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="px-3 py-2">Administrator</th>
                  <th className="px-3 py-2">Role</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Manage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {adminProfiles.map((adm) => (
                  <tr key={adm.user_id}>
                    <td className="px-3 py-2.5">
                      <div className="font-semibold text-slate-900">{adm.display_name}</div>
                      <div className="text-[11px] text-slate-500">{adm.email}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge tone="osm">{adm.role}</Badge>
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge tone={adm.is_active ? "verified" : "unavailable"}>
                        {adm.is_active ? "Active" : "Suspended"}
                      </Badge>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      {adm.user_id !== profile.user_id && (
                        <div className="inline-flex gap-2">
                          <select
                            value={adm.role}
                            onChange={(e) =>
                              handleRoleUpdate(
                                adm,
                                e.target.value as AdminRole,
                                adm.is_active,
                                adm.can_publish_directly
                              )
                            }
                            className="rounded border border-slate-300 px-2 py-1 text-[11px]"
                          >
                            <option value="EDITOR">EDITOR</option>
                            <option value="REVIEWER">REVIEWER</option>
                            <option value="ADMIN">ADMIN</option>
                            <option value="OWNER">OWNER</option>
                          </select>
                          <button
                            type="button"
                            onClick={() =>
                              handleRoleUpdate(
                                adm,
                                adm.role,
                                !adm.is_active,
                                adm.can_publish_directly
                              )
                            }
                            className="rounded border border-slate-300 px-2 py-1 text-[11px]"
                          >
                            {adm.is_active ? "Disable" : "Enable"}
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
