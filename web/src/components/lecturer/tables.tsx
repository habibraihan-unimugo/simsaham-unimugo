"use client";

import { Empty, td, tdr, th, thr } from "@/components/ui";
import { clock, num, ORDER_STATUS_LABEL, ORDER_TYPE_LABEL, percentSigned, rupiah, rupiahSigned, simTimeShort, tone } from "@/lib/format";
import { nimOf } from "@/lib/nim";
import type { AuditRow, FeedOrder, LeaderboardRow } from "@/lib/types";

export function Leaderboard({ rows, online }: { rows: LeaderboardRow[]; online: Set<string> }) {
  if (!rows.length) return <Empty>Belum ada peserta di kelas ini.</Empty>;
  return (
    <div className="max-h-[480px] overflow-auto">
      <table className="w-full text-sm" data-testid="leaderboard">
        <thead className="sticky top-0 border-b border-line bg-surface">
          <tr>
            <th className={thr}>#</th><th className={th}>Mahasiswa</th><th className={thr}>Total ekuitas</th><th className={thr}>Imbal hasil</th>
            <th className={thr}>Belum direalisasi</th><th className={thr}>Sudah direalisasi</th><th className={thr}>Transaksi</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((r) => (
            <tr key={r.studentId}>
              <td className={tdr}>{r.rank}</td>
              <td className={td}>
                <span className="font-medium">{r.name}</span>
                <span className="block text-xs text-muted"><span className="font-mono">{nimOf(r.email)}</span> · {online.has(r.studentId) ? "● Online" : "○ Offline"}</span>
              </td>
              <td className={`${tdr} font-semibold`}>{rupiah(r.equity)}</td>
              <td className={`${tdr} ${tone(r.returnPct)}`}>{percentSigned(r.returnPct)}</td>
              <td className={`${tdr} ${tone(r.unrealizedPnl)}`}>{rupiahSigned(r.unrealizedPnl)}</td>
              <td className={`${tdr} ${tone(r.realizedPnl)}`}>{rupiahSigned(r.realizedPnl)}</td>
              <td className={tdr}>{num(r.trades)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function TradeFeed({ orders }: { orders: FeedOrder[] }) {
  if (!orders.length) return <Empty>Belum ada transaksi.</Empty>;
  return (
    <ul className="max-h-[480px] divide-y divide-line overflow-y-auto text-sm" data-testid="trade-feed">
      {orders.map((o) => {
        const price = o.executedPrice ?? o.priceTarget;
        return (
          <li key={o.id} className="px-4 py-2">
            <div className="flex justify-between gap-3">
              <span className="truncate font-medium">{o.studentName}</span>
              <span className="num text-xs text-muted">{clock(o.executedAt ?? o.createdAt)}</span>
            </div>
            <div className="tabular-nums">
              {o.side === "BUY" ? "Beli" : "Jual"} {num(o.status === "FILLED" ? o.filledLots : o.lotQuantity)} lot <span className="font-mono font-semibold">{o.symbol}</span>
              {price !== null && <> di {num(price)}</>}
              <span className="text-muted"> · {ORDER_TYPE_LABEL[o.type]} · {ORDER_STATUS_LABEL[o.status]}{o.reason && ` (${o.reason})`}</span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

const ACTION: Record<string, string> = {
  SESSION_CREATED: "Membuat sesi", START: "Memulai pasar", RESUME: "Melanjutkan pasar", PAUSE: "Menjeda pasar", STEP: "Maju 1 tick",
  SET_SPEED: "Mengubah kecepatan", RESET: "Mereset sesi", END: "Mengakhiri sesi", ARCHIVE: "Mengarsipkan sesi",
  SESSION_COMPLETED: "Simulasi mencapai tanggal akhir", ENGINE_RECOVERED: "Mesin pulih setelah gangguan",
};

export function AuditLog({ rows }: { rows: AuditRow[] }) {
  if (!rows.length) return <Empty>Belum ada catatan.</Empty>;
  return (
    <ul className="max-h-[490px] divide-y divide-line overflow-y-auto text-sm" data-testid="audit">
      {rows.map((r) => {
        const p = r.payload_json as { speed?: number; toSpeed?: number; simTime?: string; clearHistory?: boolean };
        return (
          <li key={r.id} className="px-4 py-2">
            <div className="flex justify-between gap-3">
              <span>
                {ACTION[r.action] ?? r.action}
                {r.action === "SET_SPEED" && ` dari ${p.speed}x ke ${p.toSpeed}x`}
                {r.action === "RESET" && (p.clearHistory ? " dan menghapus riwayat" : " dengan riwayat disimpan")}
              </span>
              <span className="num text-xs text-muted">{clock(r.created_at)}</span>
            </div>
            <div className="text-xs text-muted">{r.actor_name}{p.simTime && `, waktu simulasi ${simTimeShort(p.simTime)}`}</div>
          </li>
        );
      })}
    </ul>
  );
}
