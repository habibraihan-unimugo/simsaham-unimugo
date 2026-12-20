import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { CreateSessionForm } from "@/components/lecturer/create-session-form";
import { SessionList, type SessionListItem } from "@/components/session-list";
import { Empty, Panel } from "@/components/ui";
import { requireProfile, supabaseServer } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Detail kelas" };

type ClassRow = {
  id: string;
  name: string;
  join_code: string;
  simulation_sessions: SessionListItem[];
  class_members: { student_id: string; profiles: { full_name: string; email: string } }[];
};

export default async function ClassPage({ params }: PageProps<"/lecturer/classes/[id]">) {
  const profile = await requireProfile("lecturer");
  const { id } = await params;
  const supabase = await supabaseServer();
  const [{ data: c }, { data: stocks }] = await Promise.all([
    supabase
      .from("classes")
      .select("id, name, join_code, simulation_sessions(id, name, status, trading_days, sim_start_time), class_members(student_id, profiles(full_name, email))")
      .eq("id", id)
      .order("created_at", { referencedTable: "simulation_sessions", ascending: false })
      .maybeSingle<ClassRow>(),
    supabase.from("stocks").select("symbol, name, sector, base_price").order("sector").order("symbol"),
  ]);
  if (!c) notFound();
  const members = c.class_members.toSorted((a, b) => a.profiles.full_name.localeCompare(b.profiles.full_name, "id"));

  return (
    <AppShell profile={profile}>
      <Link href="/lecturer" className="text-sm text-accent underline">Semua kelas</Link>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-2xl font-semibold text-balance">{c.name}</h1>
        <p className="text-sm text-muted">
          Kode undangan{" "}
          <span data-testid="join-code" className="ml-1 rounded-md border border-line bg-surface px-3 py-1.5 font-mono text-lg font-semibold tracking-widest text-ink select-all">{c.join_code}</span>
        </p>
      </div>
      <div className="mt-5 grid items-start gap-5 lg:grid-cols-[1fr_400px]">
        <div className="space-y-5">
          <Panel title="Sesi simulasi">
            <SessionList sessions={c.simulation_sessions} base="/lecturer/sessions" empty="Belum ada sesi. Buat sesi pertama lewat formulir di halaman ini." />
          </Panel>
          <Panel title={`Mahasiswa (${members.length})`}>
            {members.length === 0 ? (
              <Empty>Belum ada mahasiswa. Bagikan kode undangan di atas.</Empty>
            ) : (
              <ul className="divide-y divide-line text-sm">
                {members.map((m) => (
                  <li key={m.student_id} className="flex flex-wrap justify-between gap-x-4 px-4 py-2">
                    <span>{m.profiles.full_name}</span>
                    <span className="text-muted">{m.profiles.email}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
        <Panel title="Sesi baru">
          <CreateSessionForm classId={c.id} stocks={stocks ?? []} />
        </Panel>
      </div>
    </AppShell>
  );
}
