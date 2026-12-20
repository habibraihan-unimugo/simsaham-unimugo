"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, type ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { NotFoundMessage } from "@/components/not-found-message";
import { Button, Empty, Notice } from "@/components/ui";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { Profile, Role } from "@/lib/types";
import { useLoad } from "@/lib/use-load";

export const homeOf = (role: Role) => (role === "lecturer" ? "/lecturer" : "/student");

/** Profil pengguna yang sedang masuk; data null bila belum masuk. */
async function loadProfile(): Promise<{ data: Profile | null; error: unknown }> {
  const supabase = supabaseBrowser();
  const { data } = await supabase.auth.getSession();
  if (!data.session) return { data: null, error: null };
  const result = await supabase
    .from("profiles").select("id, email, full_name, role").eq("id", data.session.user.id).maybeSingle<Profile>();
  // Akunnya sudah dihapus, tetapi browser ini masih menyimpan sesinya.
  if (!result.error && !result.data) await supabase.auth.signOut({ scope: "local" });
  return result;
}
export const useProfile = () => useLoad<Profile>(loadProfile);

/** Hanya mengarahkan navigasi. Keamanan data tetap dijaga RLS dan RPC di database. */
export function Guard({ role, wide, children }: { role?: Role; wide?: boolean; children: (profile: Profile) => ReactNode }) {
  const router = useRouter();
  const { data: profile, loaded, failed, reload } = useProfile();
  const allowed = profile && (!role || profile.role === role);
  useEffect(() => {
    if (!loaded || allowed) return;
    router.replace(profile ? homeOf(profile.role) : role === "lecturer" ? "/login/dosen" : "/login");
  }, [loaded, allowed, profile, role, router]);

  if (failed) return <main className="m-auto max-w-sm p-4"><LoadFailed retry={reload} /></main>;
  if (!allowed) return <main className="m-auto"><Empty>Memuat…</Empty></main>;
  return <AppShell profile={profile} wide={wide}>{children(profile)}</AppShell>;
}

export function LoadFailed({ retry }: { retry: () => void }) {
  return (
    <div className="space-y-3">
      <Notice tone="error">Data gagal dimuat. Periksa koneksi internet Anda.</Notice>
      <Button onClick={retry}>Coba lagi</Button>
    </div>
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Memuat satu baris menurut ?id= di alamat. Baris yang tidak boleh dilihat sama dengan tidak ada. */
export function ById<T>({ load, children }: {
  load: (id: string) => PromiseLike<{ data: T | null; error: unknown }>;
  children: (data: T, id: string, reload: () => void) => ReactNode;
}) {
  const id = useSearchParams().get("id") ?? "";
  const valid = UUID.test(id);
  const fetchRow = useCallback(() => (valid ? load(id) : Promise.resolve({ data: null, error: null })), [load, id, valid]);
  const { data, loaded, failed, reload } = useLoad<T>(fetchRow);
  if (data) return children(data, id, reload);
  if (failed) return <LoadFailed retry={reload} />;
  return loaded ? <NotFoundMessage /> : <Empty>Memuat…</Empty>;
}
