import { NextResponse } from "next/server";
import { requireAdminApiAuth } from "@/lib/admin/auth";
import { parseImportFile, type ImportTargetHint } from "@/lib/admin/importer";
import { SupabaseCampusRepo } from "@/lib/admin/supabase-repo";

export async function POST(req: Request) {
  const auth = await requireAdminApiAuth("import_data");
  if (!auth.ok) return auth.response;

  try {
    const formData = await req.formData();
    const file = formData.get("file");
    const action = String(formData.get("action") ?? "preview");
    const targetHint = (String(formData.get("targetHint") ?? "auto") || "auto") as ImportTargetHint;

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Import file is required." }, { status: 400 });
    }
    if (file.size === 0 || file.size > 15 * 1024 * 1024) {
      return NextResponse.json(
        { error: "File size must be between 1 byte and 15 MB." },
        { status: 400 }
      );
    }

    const repo = new SupabaseCampusRepo();
    const snapshot = await repo.fetchFullAdminSnapshot(auth.session.profile);
    const buffer = Buffer.from(await file.arrayBuffer());
    const bundle = await parseImportFile({
      buffer,
      fileName: file.name,
      targetHint,
      existingState: snapshot,
    });

    if (action === "commit") {
      const result = await repo.commitImportBundle(auth.session.profile, bundle);
      return NextResponse.json({ ok: true, bundle, commitResult: result });
    }

    return NextResponse.json({ ok: true, bundle });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Import processing failed." },
      { status: 400 }
    );
  }
}
