import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { SUPABASE_KEY, SUPABASE_URL } from "../env";
import type { Profile, Role } from "../types";

export async function supabaseServer() {
  const store = await cookies();
  return createServerClient(SUPABASE_URL, SUPABASE_KEY, {
    cookies: {
      getAll: () => store.getAll(),
      setAll(list) {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // Server Component tidak boleh menulis cookie; proxy.ts yang memperbarui token.
        }
      },
    },
  });
}

export const currentProfile = cache(async (): Promise<Profile | null> => {
  const supabase = await supabaseServer();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return null;
  const { data: profile } = await supabase
    .from("profiles")
    .select("id, email, full_name, role")
    .eq("id", data.user.id)
    .single<Profile>();
  return profile;
});

/** Hanya untuk mengarahkan navigasi; keamanan data tetap dijaga RLS dan RPC di database. */
export async function requireProfile(role?: Role): Promise<Profile> {
  const profile = await currentProfile();
  if (!profile) redirect("/login");
  if (role && profile.role !== role) redirect("/");
  return profile;
}
