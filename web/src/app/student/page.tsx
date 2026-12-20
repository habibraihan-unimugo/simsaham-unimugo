import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { RpcForm } from "@/components/rpc-form";
import { SessionList, type SessionListItem } from "@/components/session-list";
import { Empty, Field, Panel } from "@/components/ui";
import { requireProfile, supabaseServer } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Kelas saya" };

type ClassRow = { id: string; name: string; simulation_sessions: SessionListItem[] };

export default async function StudentHome() {
  const profile = await requireProfile("student");
  const supabase = await supabaseServer();
  const { data, error } = await supabase
    .from("classes")
    .select("id, name, simulation_sessions(id, name, status, trading_days, sim_start_time)")
    .order("created_at", { ascending: false })
    .order("created_at", { referencedTable: "simulation_sessions", ascending: false })
    .returns<ClassRow[]>();
  if (error) throw new Error(error.message);

  return (
    <AppShell profile={profile}>
      <h1 className="text-2xl font-semibold">Kelas saya</h1>
      <div className="mt-5 grid items-start gap-5 md:grid-cols-[1fr_280px]">
        <div className="space-y-5">
          {data.length === 0 && (
            <Panel><Empty>Anda belum bergabung ke kelas mana pun. Masukkan kode kelas dari dosen Anda.</Empty></Panel>
          )}
          {data.map((c) => (
            <Panel key={c.id} title={c.name}>
              <SessionList sessions={c.simulation_sessions} base="/student/sessions" empty="Dosen belum membuat sesi simulasi." />
            </Panel>
          ))}
        </div>
        <Panel title="Gabung kelas">
          <RpcForm fn="join_class" param="p_code" submit="Gabung">
            <Field label="Kode kelas" hint="8 huruf dan angka, huruf besar/kecil tidak berpengaruh.">
              <input className="field font-mono tracking-widest uppercase" name="p_code" required maxLength={12} autoComplete="off" />
            </Field>
          </RpcForm>
        </Panel>
      </div>
    </AppShell>
  );
}
