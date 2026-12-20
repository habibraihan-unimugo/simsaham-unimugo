import type { Metadata } from "next";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { RpcForm } from "@/components/rpc-form";
import { Empty, Field, Panel } from "@/components/ui";
import { requireProfile, supabaseServer } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Kelas" };

type Row = { id: string; name: string; join_code: string; class_members: { count: number }[]; simulation_sessions: { count: number }[] };

export default async function LecturerHome() {
  const profile = await requireProfile("lecturer");
  const supabase = await supabaseServer();
  const { data, error } = await supabase
    .from("classes")
    .select("id, name, join_code, class_members(count), simulation_sessions(count)")
    .order("created_at", { ascending: false })
    .returns<Row[]>();
  if (error) throw new Error(error.message);

  return (
    <AppShell profile={profile}>
      <h1 className="text-2xl font-semibold">Kelas</h1>
      <div className="mt-5 grid items-start gap-5 md:grid-cols-[1fr_280px]">
        <Panel>
          {data.length === 0 && <Empty>Belum ada kelas. Buat kelas pertama Anda untuk mendapatkan kode undangan.</Empty>}
          <ul className="divide-y divide-line">
            {data.map((c) => (
              <li key={c.id}>
                <Link href={`/lecturer/classes/${c.id}`} className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-raised">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{c.name}</span>
                    <span className="text-xs text-muted">{c.class_members[0]?.count ?? 0} mahasiswa, {c.simulation_sessions[0]?.count ?? 0} sesi</span>
                  </span>
                  <span className="font-mono text-sm tracking-widest text-muted">{c.join_code}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="Kelas baru">
          <RpcForm fn="create_class" param="p_name" submit="Buat kelas">
            <Field label="Nama kelas">
              <input className="field" name="p_name" required maxLength={120} placeholder="Manajemen Investasi A" />
            </Field>
          </RpcForm>
        </Panel>
      </div>
    </AppShell>
  );
}
