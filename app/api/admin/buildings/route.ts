import { NextResponse } from "next/server";
import { requireAdminApiAuth } from "@/lib/admin/auth";
import { SupabaseCampusRepo } from "@/lib/admin/supabase-repo";

export async function POST(req: Request) {
  const auth = await requireAdminApiAuth("edit_draft");
  if (!auth.ok) return auth.response;

  try {
    const body = (await req.json()) as {
      data?: unknown;
      mode?: "DRAFT" | "SUBMIT_REVIEW" | "PUBLISH";
    };
    const repo = new SupabaseCampusRepo();
    const result = await repo.saveBuilding(
      auth.session.profile,
      body.data ?? body,
      body.mode ?? "DRAFT"
    );
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to save building.";
    const status = msg.startsWith("Forbidden") ? 403 : 400;
    return NextResponse.json({ error: msg }, { status });
  }
}

export async function PATCH(req: Request) {
  const auth = await requireAdminApiAuth("archive_restore");
  if (!auth.ok) return auth.response;

  try {
    const body = (await req.json()) as {
      building_id?: string;
      operation?: "ARCHIVE" | "RESTORE";
    };
    if (!body.building_id || !body.operation) {
      return NextResponse.json(
        { error: "building_id and operation ('ARCHIVE' | 'RESTORE') are required." },
        { status: 400 }
      );
    }
    const repo = new SupabaseCampusRepo();
    await repo.archiveOrRestoreBuilding(
      auth.session.profile,
      body.building_id,
      body.operation
    );
    return NextResponse.json({ ok: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Building operation failed.";
    const status = msg.startsWith("Forbidden") ? 403 : 400;
    return NextResponse.json({ error: msg }, { status });
  }
}
