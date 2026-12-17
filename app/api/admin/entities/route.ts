import { NextResponse } from "next/server";
import { requireAdminApiAuth } from "@/lib/admin/auth";
import { SupabaseCampusRepo } from "@/lib/admin/supabase-repo";

export async function POST(req: Request) {
  const auth = await requireAdminApiAuth("edit_draft");
  if (!auth.ok) return auth.response;

  try {
    const body = (await req.json()) as {
      entityType: "department" | "hostel" | "floor" | "room" | "facility" | "entrance";
      data: unknown;
      mode?: "DRAFT" | "SUBMIT_REVIEW" | "PUBLISH";
      archiveAction?: "ARCHIVE" | "RESTORE";
    };

    const repo = new SupabaseCampusRepo();
    const result = await repo.saveEntity(
      auth.session.profile,
      body.entityType,
      body.data,
      body.mode ?? "DRAFT",
      body.archiveAction
    );
    return NextResponse.json({ ok: true, data: result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to save entity.";
    const status = msg.startsWith("Forbidden") ? 403 : 400;
    return NextResponse.json({ error: msg }, { status });
  }
}
