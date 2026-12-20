"use client";

import { useMemo, useState } from "react";
import { Button, Empty, Field, Notice } from "@/components/ui";
import { num } from "@/lib/format";
import { parseStudents } from "@/lib/nim";
import { supabaseBrowser } from "@/lib/supabase/client";

export interface RosterEntry {
  /** NIM, atau email untuk akun lama. */
  id: string;
  name: string;
  joined: boolean;
  removable: boolean;
}

export function AddStudentsForm({ classId, onDone }: { classId: string; onDone: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ tone: "ok" | "error"; message: string } | null>(null);
  const { students, invalid } = useMemo(() => parseStudents(text), [text]);

  return (
    <form
      className="space-y-3 border-b border-line p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setResult(null);
        const { data, error } = await supabaseBrowser().rpc("add_students", { p_class_id: classId, p_students: students });
        setBusy(false);
        if (error) return setResult({ tone: "error", message: error.message });
        setText("");
        setResult({ tone: "ok", message: `${num(data as number)} mahasiswa tersimpan. Mereka bisa langsung masuk dengan NIM.` });
        onDone();
      }}
    >
      <Field label="Tambah mahasiswa" hint="Satu baris per mahasiswa: NIM lalu nama. Dua kolom dari Excel bisa langsung ditempel.">
        <textarea className="field min-h-28 font-mono" rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder={"2401001 Siti Rahma\n2401002 Budi Santoso"} spellCheck={false} />
      </Field>
      {invalid.length > 0 && (
        <Notice tone="warn">
          {num(invalid.length)} baris belum terbaca: {invalid.slice(0, 3).map((l) => `"${l.slice(0, 40)}"`).join(", ")}{invalid.length > 3 && ", …"}. Tulis NIM, spasi, lalu nama.
        </Notice>
      )}
      {result && <Notice tone={result.tone}>{result.message}</Notice>}
      <Button type="submit" variant="primary" disabled={busy || students.length === 0 || invalid.length > 0}>
        {students.length ? `Simpan ${num(students.length)} mahasiswa` : "Simpan"}
      </Button>
    </form>
  );
}

export function Roster({ classId, students, onChanged }: { classId: string; students: RosterEntry[]; onChanged: () => void }) {
  const [confirming, setConfirming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!students.length) return <Empty>Belum ada mahasiswa di kelas ini.</Empty>;

  const remove = async (nim: string) => {
    const { error } = await supabaseBrowser().rpc("remove_student", { p_class_id: classId, p_nim: nim });
    setConfirming(null);
    setError(error?.message ?? null);
    if (!error) onChanged();
  };
  return (
    <>
      {error && <div className="p-4"><Notice tone="error">{error}</Notice></div>}
      <ul className="max-h-[480px] divide-y divide-line overflow-y-auto text-sm" data-testid="roster">
        {students.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2">
            <span className="min-w-0">
              <span className="block truncate font-medium">{s.name}</span>
              <span className="text-xs text-muted"><span className="font-mono">{s.id}</span>{!s.joined && " · belum pernah masuk"}</span>
            </span>
            {s.removable && (confirming === s.id ? (
              <span className="flex items-center gap-2">
                <span className="text-xs text-muted">Keluarkan dari kelas?</span>
                <Button variant="danger" onClick={() => remove(s.id)}>Keluarkan</Button>
                <Button onClick={() => setConfirming(null)}>Batal</Button>
              </span>
            ) : (
              <Button aria-label={`Keluarkan ${s.name}`} onClick={() => setConfirming(s.id)}>Keluarkan…</Button>
            ))}
          </li>
        ))}
      </ul>
    </>
  );
}
