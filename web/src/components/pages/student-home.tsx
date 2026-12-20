"use client";

import { Guard, LoadFailed } from "@/components/guard";
import { SessionList, type SessionListItem } from "@/components/session-list";
import { Empty, Panel } from "@/components/ui";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useLoad } from "@/lib/use-load";

type ClassRow = { id: string; name: string; simulation_sessions: SessionListItem[] };

const loadClasses = () =>
  supabaseBrowser()
    .from("classes")
    .select("id, name, simulation_sessions(id, name, status, trading_days, sim_start_time)")
    .order("created_at", { ascending: false })
    .order("created_at", { referencedTable: "simulation_sessions", ascending: false })
    .returns<ClassRow[]>();

export function StudentHome() {
  return <Guard role="student">{() => <Classes />}</Guard>;
}

function Classes() {
  const { data, failed, reload } = useLoad<ClassRow[]>(loadClasses);
  return (
    <>
      <h1 className="text-2xl font-semibold">Kelas saya</h1>
      <div className="mt-5 space-y-5">
        {failed && <LoadFailed retry={reload} />}
        {!data && !failed && <Panel><Empty>Memuat…</Empty></Panel>}
        {data?.length === 0 && <Panel><Empty>Anda belum terdaftar di kelas mana pun. Hubungi dosen Anda.</Empty></Panel>}
        {data?.map((c) => (
          <Panel key={c.id} title={c.name}>
            <SessionList sessions={c.simulation_sessions} base="/student/session" empty="Dosen belum membuat sesi simulasi." />
          </Panel>
        ))}
      </div>
    </>
  );
}
