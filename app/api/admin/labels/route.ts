import { NextResponse } from "next/server";
import { requireAdminApiAuth } from "@/lib/admin/auth";
import { SupabaseCampusRepo, isMissingLabelsTableError } from "@/lib/admin/supabase-repo";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET() {
  const auth = await requireAdminApiAuth("view_admin");
  if (!auth.ok) return auth.response;

  try {
    const sb = await createSupabaseServerClient();
    const { error } = await sb.from("map_labels").select("label_id").limit(1);
    const repo = new SupabaseCampusRepo();
    const snapshot = await repo.fetchFullAdminSnapshot(auth.session.profile);
    return NextResponse.json({
      ok: true,
      tableReady: !isMissingLabelsTableError(error),
      labels: snapshot.mapLabels ?? [],
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to load labels.";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

export async function POST(req: Request) {
  const auth = await requireAdminApiAuth("edit_draft");
  if (!auth.ok) return auth.response;

  try {
    const body = (await req.json()) as {
      data?: unknown;
      mode?: "DRAFT" | "SUBMIT_REVIEW" | "PUBLISH";
    };
    const repo = new SupabaseCampusRepo();
    const saved = await repo.saveMapLabel(
      auth.session.profile,
      body.data ?? body,
      body.mode ?? "DRAFT"
    );
    return NextResponse.json({ ok: true, label: saved });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to save label.";
    const status = msg.startsWith("Forbidden") ? 403 : 400;
    return NextResponse.json({ error: msg }, { status });
  }
}

export async function PATCH(req: Request) {
  const auth = await requireAdminApiAuth("archive_restore");
  if (!auth.ok) return auth.response;

  try {
    const body = (await req.json()) as {
      label_id?: string;
      operation?: "ARCHIVE" | "RESTORE";
    };
    if (!body.label_id || !body.operation) {
      return NextResponse.json(
        { error: "label_id and operation ('ARCHIVE' | 'RESTORE') are required." },
        { status: 400 }
      );
    }
    const repo = new SupabaseCampusRepo();
    const result = await repo.archiveOrRestoreMapLabel(
      auth.session.profile,
      body.label_id,
      body.operation
    );
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Label archive/restore failed.";
    const status = msg.startsWith("Forbidden") ? 403 : 400;
    return NextResponse.json({ error: msg }, { status });
  }
}
