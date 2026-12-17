import { requireAdminApiAuth } from "@/lib/admin/auth";
import { SupabaseCampusRepo } from "@/lib/admin/supabase-repo";
import { BuildingCreationWizard } from "@/features/admin/BuildingCreationWizard";

export const dynamic = "force-dynamic";

export default async function NewBuildingWizardPage() {
  const auth = await requireAdminApiAuth("edit_draft");
  if (!auth.ok) return null;

  const repo = new SupabaseCampusRepo();
  const snapshot = await repo.fetchFullAdminSnapshot(auth.session.profile);

  return (
    <BuildingCreationWizard
      profile={auth.session.profile}
      settings={snapshot.settings}
      buildings={snapshot.buildings}
      departments={snapshot.departments}
    />
  );
}
