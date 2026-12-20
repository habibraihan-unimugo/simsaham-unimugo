"use client";

import Link from "next/link";
import { Guard, LoadFailed } from "@/components/guard";
import { RpcForm } from "@/components/rpc-form";
import { Empty, Field, Panel } from "@/components/ui";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useLoad } from "@/lib/use-load";

type Row = { id: string; name: string; class_roster: { count: number }[]; class_members: { count: number }[]; simulation_sessions: { count: number }[] };

const loadClasses = () =>
  supabaseBrowser()
    .from("classes")
    .select("id, name, class_roster(count), class_members(count), simulation_sessions(count)")
    .order("created_at", { ascending: false })
    .returns<Row[]>();

export function LecturerHome() {
  return <Guard role="lecturer">{() => <Classes />}</Guard>;
}

function Classes() {
  const { data, failed, reload } = useLoad<Row[]>(loadClasses);
  return (
    <>
      <h1 className="text-2xl font-semibold">Kelas</h1>
      <div className="mt-5 grid items-start gap-5 md:grid-cols-[1fr_280px]">
        <Panel>
          {failed && <div className="p-4"><LoadFailed retry={reload} /></div>}
          {!data && !failed && <Empty>Memuat…</Empty>}
          {data?.length === 0 && <Empty>Belum ada kelas. Buat kelas pertama Anda, lalu isi daftar mahasiswanya.</Empty>}
          <ul className="divide-y divide-line">
            {data?.map((c) => (
              <li key={c.id}>
                <Link href={`/lecturer/class?id=${c.id}`} className="block px-4 py-3 hover:bg-raised">
                  <span className="block truncate font-medium">{c.name}</span>
                  <span className="text-xs text-muted">
                    {Math.max(c.class_roster[0]?.count ?? 0, c.class_members[0]?.count ?? 0)} mahasiswa, {c.simulation_sessions[0]?.count ?? 0} sesi
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="Kelas baru">
          <RpcForm fn="create_class" param="p_name" submit="Buat kelas" onDone={reload}>
            <Field label="Nama kelas">
              <input className="field" name="p_name" required maxLength={120} placeholder="Manajemen Investasi A" />
            </Field>
          </RpcForm>
        </Panel>
      </div>
    </>
  );
}
