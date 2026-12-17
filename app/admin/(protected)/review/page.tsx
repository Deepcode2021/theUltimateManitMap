import { requireAdminApiAuth } from "@/lib/admin/auth";
import { SupabaseCampusRepo } from "@/lib/admin/supabase-repo";
import { ReviewQueueClient } from "@/features/admin/ReviewQueueClient";

export const dynamic = "force-dynamic";

export default async function AdminReviewPage() {
  const auth = await requireAdminApiAuth("view_admin");
  if (!auth.ok) return null;

  const repo = new SupabaseCampusRepo();
  const snapshot = await repo.fetchFullAdminSnapshot(auth.session.profile);

  return (
    <ReviewQueueClient
      profile={auth.session.profile}
      settings={snapshot.settings}
      changes={snapshot.changes}
    />
  );
}
