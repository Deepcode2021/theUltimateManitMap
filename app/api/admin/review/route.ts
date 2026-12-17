import { NextResponse } from "next/server";
import { requireAdminApiAuth } from "@/lib/admin/auth";
import { SupabaseCampusRepo } from "@/lib/admin/supabase-repo";
import type { WorkflowAction } from "@/lib/admin/workflow";

export async function POST(req: Request) {
  const auth = await requireAdminApiAuth("view_admin");
  if (!auth.ok) return auth.response;

  try {
    const body = (await req.json()) as {
      mode: "CHANGE_ACTION" | "RESTORE_VERSION";
      changeId?: string;
      action?: WorkflowAction;
      reviewComment?: string;
      versionId?: string;
    };

    const repo = new SupabaseCampusRepo();

    if (body.mode === "RESTORE_VERSION") {
      if (!body.versionId) {
        return NextResponse.json({ error: "versionId is required." }, { status: 400 });
      }
      const restored = await repo.restoreVersion(auth.session.profile, body.versionId);
      return NextResponse.json({ ok: true, restored });
    }

    if (!body.changeId || !body.action) {
      return NextResponse.json(
        { error: "changeId and action are required." },
        { status: 400 }
      );
    }

    const updated = await repo.transitionChange(
      auth.session.profile,
      body.changeId,
      body.action,
      body.reviewComment
    );
    return NextResponse.json({ ok: true, change: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Workflow action failed.";
    const status = msg.startsWith("Forbidden") || msg.includes("not permitted") || msg.includes("authorized") ? 403 : 400;
    return NextResponse.json({ error: msg }, { status });
  }
}
