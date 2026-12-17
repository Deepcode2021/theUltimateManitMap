import { NextResponse } from "next/server";
import { requireAdminApiAuth } from "@/lib/admin/auth";
import { SupabaseCampusRepo } from "@/lib/admin/supabase-repo";
import type { AdminRole, SystemSettingsState } from "@/lib/admin/types";

export async function POST(req: Request) {
  const auth = await requireAdminApiAuth("manage_settings");
  if (!auth.ok) return auth.response;

  try {
    const body = (await req.json()) as {
      section: "settings" | "user";
      settings?: Partial<SystemSettingsState>;
      user?: {
        action: "CREATE" | "UPDATE_ROLE";
        email?: string;
        display_name?: string;
        user_id?: string;
        role: AdminRole;
        can_publish_directly: boolean;
        is_active: boolean;
      };
    };

    const repo = new SupabaseCampusRepo();
    if (body.section === "user" && body.user) {
      const userRes = await repo.manageAdminUser(auth.session.profile, body.user);
      return NextResponse.json({ ok: true, user: userRes });
    }

    if (body.section === "settings" && body.settings) {
      await repo.updateSettings(auth.session.profile, body.settings);
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Invalid settings payload." }, { status: 400 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Settings update failed.";
    const status = msg.startsWith("Forbidden") ? 403 : 400;
    return NextResponse.json({ error: msg }, { status });
  }
}
