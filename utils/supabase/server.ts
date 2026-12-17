import { createServerClient, type CookieOptions } from "@supabase/ssr";
import type { cookies } from "next/headers";
import { getSupabasePublicConfig } from "@/lib/supabase/config";

export const createClient = (cookieStore: Awaited<ReturnType<typeof cookies>>) => {
  const { url, anonKey } = getSupabasePublicConfig();

  return createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(
        cookiesToSet: Array<{ name: string; value: string; options?: CookieOptions }>
      ) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          );
        } catch {
          // Called from a Server Component; middleware refreshes user sessions.
        }
      },
    },
  });
};
