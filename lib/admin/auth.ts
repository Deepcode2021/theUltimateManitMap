import { NextResponse } from "next/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { AdminProfile } from "./types";
import { hasAdminPermission, type AdminPermission } from "./permissions";

export interface AuthenticatedAdminContext {
  profile: AdminProfile;
  userId: string;
}

export async function getCurrentAdminSession(): Promise<{
  configured: boolean;
  session: AuthenticatedAdminContext | null;
  error?: string;
}> {
  if (!isSupabaseConfigured()) {
    return {
      configured: false,
      session: null,
      error: "Supabase backend is not configured in environment variables.",
    };
  }

  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
      error: userErr,
    } = await supabase.auth.getUser();

    if (userErr || !user) {
      return { configured: true, session: null };
    }

    const { data: profile, error: profErr } = await supabase
      .from("admin_profiles")
      .select("user_id, email, display_name, role, can_publish_directly, is_active, created_at")
      .eq("user_id", user.id)
      .maybeSingle();

    if (profErr || !profile || !profile.is_active) {
      return {
        configured: true,
        session: null,
        error: "Authenticated user is not an active MANIT Campus Map administrator.",
      };
    }

    return {
      configured: true,
      session: {
        userId: user.id,
        profile: profile as AdminProfile,
      },
    };
  } catch (err) {
    return {
      configured: true,
      session: null,
      error: err instanceof Error ? err.message : "Failed to verify session.",
    };
  }
}

export async function requireAdminApiAuth(permission?: AdminPermission): Promise<
  | { ok: true; session: AuthenticatedAdminContext }
  | { ok: false; response: NextResponse }
> {
  const authState = await getCurrentAdminSession();

  if (!authState.configured) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error:
            "Unauthorized / Backend Unconfigured: Supabase authentication is required for admin operations.",
          code: "SUPABASE_NOT_CONFIGURED",
        },
        { status: 401 }
      ),
    };
  }

  if (!authState.session) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: authState.error ?? "Authentication required.",
          code: "UNAUTHORIZED",
        },
        { status: 401 }
      ),
    };
  }

  if (permission && !hasAdminPermission(authState.session.profile, permission)) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: `Forbidden: role '${authState.session.profile.role}' cannot perform '${permission}'.`,
          code: "FORBIDDEN",
        },
        { status: 403 }
      ),
    };
  }

  return { ok: true, session: authState.session };
}
