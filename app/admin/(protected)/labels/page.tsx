import { requireAdminApiAuth } from "@/lib/admin/auth";
import { SupabaseCampusRepo, isMissingLabelsTableError } from "@/lib/admin/supabase-repo";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { LabelEditorClient } from "@/features/admin/LabelEditorClient";

export const dynamic = "force-dynamic";

export default async function AdminLabelsPage({
  searchParams,
}: {
  searchParams?: Promise<{ buildingId?: string }>;
}) {
  const auth = await requireAdminApiAuth("view_admin");
  if (!auth.ok) return null;

  const sp = (await searchParams) ?? {};
  const sb = await createSupabaseServerClient();
  const { error } = await sb.from("map_labels").select("label_id").limit(1);

  const repo = new SupabaseCampusRepo();
  const snapshot = await repo.fetchFullAdminSnapshot(auth.session.profile);

  return (
    <LabelEditorClient
      profile={auth.session.profile}
      settings={snapshot.settings}
      labels={snapshot.mapLabels ?? []}
      tableReady={!isMissingLabelsTableError(error)}
      buildings={snapshot.buildings}
      departments={snapshot.departments}
      hostels={snapshot.hostels}
      facilities={snapshot.facilities}
      floors={snapshot.floors}
      rooms={snapshot.rooms}
      entrances={snapshot.entrances}
      initialBuildingId={sp.buildingId}
    />
  );
}
