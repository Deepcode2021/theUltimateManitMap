import Link from "next/link";
import {
  Building2,
  CheckCircle2,
  CheckSquare,
  Clock,
  DoorOpen,
  FileSpreadsheet,
  GraduationCap,
  Layers,
  Map as MapIcon,
  ShieldAlert,
  Wrench,
} from "lucide-react";
import { requireAdminApiAuth } from "@/lib/admin/auth";
import { SupabaseCampusRepo } from "@/lib/admin/supabase-repo";
import { AdminCampusService } from "@/lib/admin/service";
import { Badge } from "@/components/ui/Badge";

export const dynamic = "force-dynamic";

export default async function AdminDashboardPage() {
  const auth = await requireAdminApiAuth("view_admin");
  if (!auth.ok) return null;

  const repo = new SupabaseCampusRepo();
  const snapshot = await repo.fetchFullAdminSnapshot(auth.session.profile);
  const service = new AdminCampusService(snapshot);
  const metrics = service.getDashboardMetrics();

  const statCards = [
    {
      label: "Total Buildings",
      value: metrics.totalBuildings,
      href: "/admin/buildings",
      icon: Building2,
      tone: "text-blue-600 bg-blue-50",
    },
    {
      label: "Departments & Centres",
      value: metrics.totalDepartments,
      href: "/admin/departments",
      icon: GraduationCap,
      tone: "text-teal-600 bg-teal-50",
    },
    {
      label: "Mapped Floors",
      value: metrics.totalMappedFloors,
      href: "/admin/floors",
      icon: Layers,
      tone: "text-indigo-600 bg-indigo-50",
    },
    {
      label: "Mapped Rooms",
      value: metrics.totalMappedRooms,
      href: "/admin/rooms",
      icon: DoorOpen,
      tone: "text-amber-600 bg-amber-50",
    },
    {
      label: "Facilities & POIs",
      value: metrics.totalFacilities,
      href: "/admin/facilities",
      icon: Wrench,
      tone: "text-emerald-600 bg-emerald-50",
    },
    {
      label: "Pending Changes",
      value: metrics.pendingChanges,
      href: "/admin/review",
      icon: Clock,
      tone: "text-orange-600 bg-orange-50",
    },
  ];

  const completenessItems = [
    {
      label: "Buildings linked to OSM footprint",
      pct: metrics.completeness.buildingsWithOsmFootprintPct,
    },
    {
      label: "Departments assigned to a building",
      pct: metrics.completeness.departmentsWithBuildingPct,
    },
    {
      label: "Buildings with floor records",
      pct: metrics.completeness.buildingsWithFloorsPct,
    },
    {
      label: "Rooms linked to a verified floor",
      pct: metrics.completeness.roomsWithFloorPct,
    },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Campus Map Overview</h1>
          <p className="text-sm text-slate-500">
            Live record metrics computed from stored PostgreSQL / PostGIS records.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/admin/map"
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-blue-700"
          >
            <MapIcon className="h-4 w-4" />
            Open Map Editor
          </Link>
          <Link
            href="/admin/data-import"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FileSpreadsheet className="h-4 w-4" />
            Import / Export Data
          </Link>
        </div>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {statCards.map((card) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.label}
              href={card.href}
              className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs transition hover:border-blue-300 hover:shadow-sm"
            >
              <div>
                <div className="text-xs font-medium text-slate-500">{card.label}</div>
                <div className="mt-1 text-2xl font-bold text-slate-900">{card.value}</div>
              </div>
              <div className={`rounded-xl p-3 ${card.tone}`}>
                <Icon className="h-5 w-5" />
              </div>
            </Link>
          );
        })}
      </div>

      {/* Verification Breakdown & Completeness */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            Verification Status Breakdown
          </h2>
          <div className="mt-4 grid grid-cols-3 gap-3">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
              <div className="text-[11px] font-medium text-emerald-800">Verified</div>
              <div className="mt-1 text-xl font-bold text-emerald-950">
                {metrics.verifiedRecords}
              </div>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3">
              <div className="text-[11px] font-medium text-amber-800">Partially Verified</div>
              <div className="mt-1 text-xl font-bold text-amber-950">
                {metrics.partiallyVerifiedRecords}
              </div>
            </div>
            <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3">
              <div className="text-[11px] font-medium text-rose-800">Unverified / Missing</div>
              <div className="mt-1 text-xl font-bold text-rose-950">
                {metrics.unverifiedRecords}
              </div>
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs">
            <span className="text-slate-600">
              Active drafts awaiting submission: <strong>{metrics.draftChanges}</strong>
            </span>
            <Link
              href="/admin/review"
              className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:underline"
            >
              <CheckSquare className="h-3.5 w-3.5" />
              Review Queue ({metrics.pendingChanges})
            </Link>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <ShieldAlert className="h-4 w-4 text-blue-600" />
            Data Completeness Indicators
          </h2>
          <div className="mt-4 space-y-3">
            {completenessItems.map((item) => (
              <div key={item.label}>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700">{item.label}</span>
                  <span className="font-bold text-slate-900">{item.pct}%</span>
                </div>
                <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-blue-600 transition-all"
                    style={{ width: `${item.pct}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Recent Audit Activity */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">Recent Administrative Activity</h2>
          <Link href="/admin/history" className="text-xs font-semibold text-blue-600 hover:underline">
            Full Audit Log
          </Link>
        </div>

        {metrics.recentActivity.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
            No administrative operations recorded yet. Create or update a record to log activity.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-[11px] font-semibold text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Time</th>
                  <th className="py-2 pr-3">Actor</th>
                  <th className="py-2 pr-3">Action</th>
                  <th className="py-2 pr-3">Entity</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {metrics.recentActivity.map((log) => (
                  <tr key={log.log_id}>
                    <td className="py-2 pr-3 text-slate-500">
                      {new Date(log.created_at).toLocaleString("en-IN", {
                        timeZone: "Asia/Kolkata",
                      })}
                    </td>
                    <td className="py-2 pr-3 font-medium text-slate-800">
                      {log.actor_email} ({log.actor_role})
                    </td>
                    <td className="py-2 pr-3">
                      <Badge tone="osm">{log.action}</Badge>
                    </td>
                    <td className="py-2 pr-3 font-mono text-slate-700">
                      {log.entity_type}:{log.entity_id}
                    </td>
                    <td className="py-2">{log.publish_status ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
