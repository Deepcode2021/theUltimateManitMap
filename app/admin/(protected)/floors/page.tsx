import { requireAdminApiAuth } from "@/lib/admin/auth";
import { SupabaseCampusRepo } from "@/lib/admin/supabase-repo";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { FloorEditorClient } from "@/features/admin/FloorEditorClient";

export const dynamic = "force-dynamic";

export default async function AdminFloorsPage({
  searchParams,
}: {
  searchParams?: Promise<{ buildingId?: string; floorId?: string }>;
}) {
  const auth = await requireAdminApiAuth("view_admin");
  if (!auth.ok) return null;

  const sp = (await searchParams) ?? {};

  const repo = new SupabaseCampusRepo();
  const snapshot = await repo.fetchFullAdminSnapshot(auth.session.profile);
  const sb = await createSupabaseServerClient();

  const floorPlanPublicUrls: Record<string, string> = {};
  for (const fl of snapshot.floors) {
    if (fl.floor_plan_path) {
      const { data } = sb.storage.from("campus-assets").getPublicUrl(fl.floor_plan_path);
      floorPlanPublicUrls[fl.floor_id] = data.publicUrl;
    }
  }

  return (
    <FloorEditorClient
      profile={auth.session.profile}
      settings={snapshot.settings}
      buildings={snapshot.buildings}
      floors={snapshot.floors}
      rooms={snapshot.rooms}
      departments={snapshot.departments}
      indoorGeometries={snapshot.indoorGeometries}
      floorPlanPublicUrls={floorPlanPublicUrls}
      initialBuildingId={sp.buildingId}
      initialFloorId={sp.floorId}
    />
  );
}
