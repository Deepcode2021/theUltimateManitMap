import { createBrowserClient } from "@supabase/ssr";
import { getSupabasePublicConfig } from "@/lib/supabase/config";

export const createClient = () => {
  const { url, anonKey } = getSupabasePublicConfig();
  return createBrowserClient(url, anonKey);
};
