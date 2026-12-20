"use client";

import Link from "next/link";
import { Notice, StatusBadge } from "@/components/ui";
import { clockMs, num, simTime } from "@/lib/format";
import type { ConnectionState, MarketState } from "@/lib/market/connection";

const CONNECTION: Record<ConnectionState, { label: string; mark: string; className: string }> = {
  connecting: { label: "Menghubungkan…", mark: "○", className: "text-muted" },
  live: { label: "Terhubung", mark: "●", className: "text-up" },
  reconnecting: { label: "Terputus, menyambung ulang…", mark: "▲", className: "text-warn" },
  denied: { label: "Tidak terhubung", mark: "✕", className: "text-down" },
};

/** Baris status bersama untuk mahasiswa dan dosen. Nomor tick + waktu server bisa dibandingkan antar layar. */
export function MarketHeader({ state, back }: { state: MarketState; back: { href: string; label: string } }) {
  const { session, connection, presence, lastTickAt, error } = state;
  const c = CONNECTION[connection];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div className="min-w-0">
          <Link href={back.href} className="text-sm text-accent underline">{back.label}</Link>
          <h1 className="text-xl font-semibold text-balance">{session?.name ?? "Memuat sesi…"}</h1>
        </div>
        {session && (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
            <StatusBadge status={session.status} />
            <span className="num" data-testid="speed">{session.speed}x</span>
            <span className="num" data-testid="sim-time">{simTime(session.simTime)} WIB</span>
            <span className="num text-muted">
              Tick <span data-testid="tick-seq">{num(session.seq)}</span>
              {lastTickAt && <> pukul <span data-testid="server-time">{clockMs(lastTickAt)}</span></>}
            </span>
            <span className="num text-muted">{presence.online} mahasiswa online</span>
            <span role="status" data-testid="connection" data-state={connection} className={`inline-flex items-center gap-1.5 ${c.className}`}>
              <span aria-hidden className="text-[0.65rem]">{c.mark}</span>{c.label}
            </span>
          </div>
        )}
      </div>
      {connection === "reconnecting" && (
        <Notice tone="warn">Koneksi ke pasar terputus. Harga di layar akan diperbarui begitu tersambung kembali.</Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}
