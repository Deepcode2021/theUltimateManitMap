import { notFound } from "next/navigation";
import { requireAdminApiAuth } from "@/lib/admin/auth";
import { SupabaseCampusRepo } from "@/lib/admin/supabase-repo";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { BuildingWorkspaceClient } from "@/features/admin/BuildingWorkspaceClient";

export const dynamic = "force-dynamic";

export default async function AdminBuildingWorkspacePage({
  params,
}: {
  params: Promise<{ buildingId: string }>;
}) {
  const auth = await requireAdminApiAuth("view_admin");
  if (!auth.ok) return null;

  const { buildingId } = await params;
  const decodedId = decodeURIComponent(buildingId);

  const repo = new SupabaseCampusRepo();
  const snapshot = await repo.fetchFullAdminSnapshot(auth.session.profile);
  const building = snapshot.buildings.find((b) => b.building_id === decodedId);
  if (!building) {
    notFound();
  }

  const sb = await createSupabaseServerClient();
  const floorPlanPublicUrls: Record<string, string> = {};
  for (const fl of snapshot.floors) {
    if (fl.building_id === decodedId && fl.floor_plan_path) {
      const { data } = sb.storage.from("campus-assets").getPublicUrl(fl.floor_plan_path);
      floorPlanPublicUrls[fl.floor_id] = data.publicUrl;
    }
  }

  return (
    <BuildingWorkspaceClient
      profile={auth.session.profile}
      settings={snapshot.settings}
      building={building}
      allBuildings={snapshot.buildings}
      departments={snapshot.departments}
      hostels={snapshot.hostels}
      floors={snapshot.floors}
      rooms={snapshot.rooms}
      facilities={snapshot.facilities}
      entrances={snapshot.entrances}
      outdoorGeometries={snapshot.outdoorGeometries}
      indoorGeometries={snapshot.indoorGeometries}
      mapLabels={snapshot.mapLabels ?? []}
      changes={snapshot.changes}
      versions={snapshot.versions}
      auditLogs={snapshot.auditLogs}
      floorPlanPublicUrls={floorPlanPublicUrls}
    />
  );
}
