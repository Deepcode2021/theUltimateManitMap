import { NextResponse } from "next/server";
import { requireAdminApiAuth } from "@/lib/admin/auth";
import { validateUploadMetadata } from "@/lib/admin/validation";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function POST(req: Request) {
  const auth = await requireAdminApiAuth("upload_assets");
  if (!auth.ok) return auth.response;

  try {
    const formData = await req.formData();
    const file = formData.get("file");
    const buildingId = String(formData.get("building_id") ?? "").trim();
    const floorId = String(formData.get("floor_id") ?? "").trim();

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "A valid file upload is required." }, { status: 400 });
    }
    if (!buildingId || !floorId) {
      return NextResponse.json(
        { error: "building_id and floor_id are required to attach a floor plan." },
        { status: 400 }
      );
    }

    const check = validateUploadMetadata(file.type, file.size);
    if (!check.valid) {
      return NextResponse.json({ error: check.error }, { status: 400 });
    }

    const safeName = file.name.replace(/[^A-Za-z0-9._-]/g, "_");
    const storagePath = `floor-plans/${buildingId}/${floorId}/${Date.now()}-${safeName}`;
    const bytes = Buffer.from(await file.arrayBuffer());

    const sb = await createSupabaseServerClient();
    const { error: upErr } = await sb.storage
      .from("campus-assets")
      .upload(storagePath, bytes, { contentType: file.type, upsert: true });
    if (upErr) {
      return NextResponse.json({ error: upErr.message }, { status: 400 });
    }

    await sb
      .from("floors")
      .update({
        floor_plan_path: storagePath,
        floor_plan_mime: file.type,
        floor_plan_size_bytes: file.size,
        updated_by: auth.session.userId,
      })
      .eq("floor_id", floorId)
      .eq("building_id", buildingId);

    await sb.from("audit_logs").insert({
      actor_id: auth.session.userId,
      actor_email: auth.session.profile.email,
      actor_role: auth.session.profile.role,
      entity_type: "floor",
      entity_id: floorId,
      action: "UPLOAD",
      new_values: { storagePath, mimeType: file.type, sizeBytes: file.size },
    });

    const { data: urlData } = sb.storage.from("campus-assets").getPublicUrl(storagePath);
    return NextResponse.json({
      ok: true,
      storagePath,
      publicUrl: urlData.publicUrl,
      mimeType: file.type,
      sizeBytes: file.size,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Upload failed." },
      { status: 500 }
    );
  }
}
