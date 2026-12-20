import { createBrowserClient } from "@supabase/ssr";
import { SUPABASE_KEY, SUPABASE_URL } from "../env";

/** Satu instance per tab (di-cache oleh @supabase/ssr). */
export const supabaseBrowser = () => createBrowserClient(SUPABASE_URL, SUPABASE_KEY);
