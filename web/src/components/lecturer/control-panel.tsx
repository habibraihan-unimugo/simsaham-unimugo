"use client";

import { useRef, useState, type ReactNode, type RefObject } from "react";
import { Button, Notice } from "@/components/ui";
import { sendCommand, type Command } from "@/lib/market/control";
import type { SessionInfo } from "@/lib/types";

const SPEEDS = [1, 2, 5, 10, 20];

export function ControlPanel({ session }: { session: SessionInfo }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [clearHistory, setClearHistory] = useState(false);
  const resetDialog = useRef<HTMLDialogElement>(null);
  const endDialog = useRef<HTMLDialogElement>(null);
  const { status } = session;
  const active = status === "IDLE" || status === "RUNNING" || status === "PAUSED";

  async function run(command: Command) {
    setBusy(true);
    setError(null);
    try {
      await sendCommand(session.id, command);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        {status === "IDLE" && <Button variant="primary" disabled={busy} onClick={() => run({ action: "START" })}>Mulai pasar</Button>}
        {status === "PAUSED" && <Button variant="primary" disabled={busy} onClick={() => run({ action: "RESUME" })}>Lanjutkan</Button>}
        {status === "RUNNING" && <Button variant="primary" disabled={busy} onClick={() => run({ action: "PAUSE" })}>Jeda</Button>}
        {active && (
          <>
            <Button disabled={busy || status !== "PAUSED"} title="Maju satu menit pasar. Hanya saat dijeda." onClick={() => run({ action: "STEP" })}>Maju 1 tick</Button>
            <div role="group" aria-label="Kecepatan simulasi" className="flex rounded-md border border-line">
              {SPEEDS.map((s) => (
                <button key={s} type="button" disabled={busy} aria-pressed={session.speed === s} onClick={() => run({ action: "SET_SPEED", speed: s })}
                  className="min-h-10 px-3 text-sm font-medium text-muted first:rounded-l-md last:rounded-r-md hover:bg-raised aria-pressed:bg-accent aria-pressed:text-accent-ink">
                  {s}x
                </button>
              ))}
            </div>
          </>
        )}
        <span className="ml-auto flex flex-wrap gap-2">
          {status !== "ARCHIVED" && <Button disabled={busy} onClick={() => resetDialog.current?.showModal()}>Reset…</Button>}
          {active && <Button variant="danger" disabled={busy} onClick={() => endDialog.current?.showModal()}>Akhiri sesi…</Button>}
          {status === "ENDED" && <Button disabled={busy} onClick={() => run({ action: "ARCHIVE" })}>Arsipkan</Button>}
        </span>
      </div>
      {error && <Notice tone="error">{error}</Notice>}

      <Confirm dialog={resetDialog} title="Reset sesi ini?" confirm="Reset sesi" onConfirm={() => run({ action: "RESET", clearHistory })}>
        <p>Harga dan waktu kembali ke awal. Portofolio semua mahasiswa kembali ke Rp100.000.000 tanpa saham.</p>
        <label className="mt-3 flex items-start gap-2">
          <input type="checkbox" className="mt-1" checked={clearHistory} onChange={(e) => setClearHistory(e.target.checked)} />
          <span>Hapus juga riwayat harga dan order. Tindakan ini tidak bisa dibatalkan. Bila tidak dicentang, riwayat harga lama tetap bisa ditinjau.</span>
        </label>
      </Confirm>
      <Confirm dialog={endDialog} title="Akhiri sesi ini?" confirm="Akhiri sesi" onConfirm={() => run({ action: "END" })}>
        <p>Pasar berhenti dan semua order yang menunggu dibatalkan. Peringkat dan riwayat tetap tersimpan.</p>
      </Confirm>
    </div>
  );
}

function Confirm({ dialog, title, confirm, onConfirm, children }: {
  dialog: RefObject<HTMLDialogElement | null>;
  title: string;
  confirm: string;
  onConfirm: () => void;
  children: ReactNode;
}) {
  return (
    <dialog ref={dialog} aria-label={title} className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-lg border border-line bg-surface p-5 text-sm text-ink backdrop:bg-black/50">
      <h3 className="mb-2 text-base font-semibold">{title}</h3>
      {children}
      <div className="mt-5 flex justify-end gap-2">
        <Button onClick={() => dialog.current?.close()}>Batal</Button>
        <Button variant="danger" onClick={() => { dialog.current?.close(); onConfirm(); }}>{confirm}</Button>
      </div>
    </dialog>
  );
}
