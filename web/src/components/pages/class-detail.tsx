"use client";

import Link from "next/link";
import { ById, Guard } from "@/components/guard";
import { CreateSessionForm, type StockOption } from "@/components/lecturer/create-session-form";
import { AddStudentsForm, Roster, type RosterEntry } from "@/components/lecturer/roster";
import { SessionList, type SessionListItem } from "@/components/session-list";
import { Panel } from "@/components/ui";
import { nimOf } from "@/lib/nim";
import { supabaseBrowser } from "@/lib/supabase/client";

type ClassRow = {
  name: string;
  simulation_sessions: SessionListItem[];
  class_roster: { nim: string; full_name: string }[];
  class_members: { profiles: { full_name: string; email: string } }[];
};

async function loadClass(id: string) {
  const supabase = supabaseBrowser();
  const [detail, stocks] = await Promise.all([
    supabase
      .from("classes")
      .select("name, simulation_sessions(id, name, status, trading_days, sim_start_time), class_roster(nim, full_name), class_members(profiles(full_name, email))")
      .eq("id", id)
      .order("created_at", { referencedTable: "simulation_sessions", ascending: false })
      .maybeSingle<ClassRow>(),
    supabase.from("stocks").select("symbol, name, sector, category, base_price").order("sector").order("symbol").returns<StockOption[]>(),
  ]);
  return { data: detail.data && { ...detail.data, stocks: stocks.data ?? [] }, error: detail.error ?? stocks.error };
}

/** Gabungan daftar NIM dan anggota yang akunnya sudah ada. */
function rosterOf(c: ClassRow): RosterEntry[] {
  const joined = new Set(c.class_members.map((m) => nimOf(m.profiles.email)));
  const listed = new Set(c.class_roster.map((r) => r.nim));
  return [
    ...c.class_roster.map((r) => ({ id: r.nim, name: r.full_name, joined: joined.has(r.nim), removable: true })),
    // Akun lama yang bergabung dengan email, sebelum ada login NIM.
    ...c.class_members
      .map((m) => ({ id: nimOf(m.profiles.email), name: m.profiles.full_name, joined: true, removable: false }))
      .filter((m) => !listed.has(m.id)),
  ].sort((a, b) => a.name.localeCompare(b.name, "id"));
}

export function ClassDetail() {
  return (
    <Guard role="lecturer">
      {() => (
        <ById load={loadClass}>
          {(c, id, reload) => {
            const students = rosterOf(c);
            return (
              <>
                <Link href="/lecturer" className="text-sm text-accent underline">Semua kelas</Link>
                <h1 className="mt-2 text-2xl font-semibold text-balance">{c.name}</h1>
                <div className="mt-5 grid items-start gap-5 lg:grid-cols-[1fr_400px]">
                  <div className="space-y-5">
                    <Panel title="Sesi simulasi">
                      <SessionList sessions={c.simulation_sessions} base="/lecturer/session" empty="Belum ada sesi. Buat sesi pertama lewat formulir di halaman ini." />
                    </Panel>
                    <Panel title={`Mahasiswa (${students.length})`}>
                      <AddStudentsForm classId={id} onDone={reload} />
                      <Roster classId={id} students={students} onChanged={reload} />
                    </Panel>
                  </div>
                  <Panel title="Sesi baru">
                    <CreateSessionForm classId={id} stocks={c.stocks} />
                  </Panel>
                </div>
              </>
            );
          }}
        </ById>
      )}
    </Guard>
  );
}
