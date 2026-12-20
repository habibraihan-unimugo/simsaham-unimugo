"use client";

import { useState } from "react";
import { Empty, td, tdr, th, thr } from "@/components/ui";
import { num, ORDER_STATUS_LABEL, ORDER_TYPE_LABEL, percentSigned, rupiah, rupiahSigned, simTimeShort, tone } from "@/lib/format";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { valuePortfolio } from "@/lib/trading";
import type { Order } from "@/lib/types";

export function HoldingsTable({ positions, onSelect }: { positions: ReturnType<typeof valuePortfolio>["positions"]; onSelect: (s: string) => void }) {
  if (!positions.length) return <Empty>Belum ada saham. Beli saham pertama Anda lewat formulir order.</Empty>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="border-b border-line">
          <tr>
            <th className={th}>Saham</th><th className={thr}>Lot</th><th className={thr}>Harga rata-rata (dengan biaya)</th>
            <th className={thr}>Harga kini</th><th className={thr}>Nilai</th><th className={thr}>Untung/rugi</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {positions.map((p) => (
            <tr key={p.symbol}>
              <td className={td}><button type="button" className="font-mono font-semibold text-accent underline" onClick={() => onSelect(p.symbol)}>{p.symbol}</button></td>
              <td className={tdr}>{num(p.lots)}{p.reservedLots > 0 && <span className="text-muted"> ({num(p.reservedLots)} ditahan)</span>}</td>
              <td className={tdr}>{num(p.avgPrice)}</td>
              <td className={tdr}>{num(p.last)}</td>
              <td className={tdr}>{rupiah(p.value)}</td>
              <td className={`${tdr} ${tone(p.pnl)}`}>{rupiahSigned(p.pnl)} ({percentSigned(p.pnlPct)})</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const STATUS_TONE = { FILLED: "text-up", PENDING: "text-warn", CANCELLED: "text-muted", REJECTED: "text-down" } as const;

export function OrdersTable({ orders, canCancel, onChanged, empty }: { orders: Order[]; canCancel: boolean; onChanged: () => void; empty: string }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function cancel(id: string) {
    setBusy(id);
    const { error } = await supabaseBrowser().rpc("cancel_order", { p_order_id: id });
    setBusy(null);
    setError(error?.message ?? null);
    onChanged();
  }

  return (
    <>
      {error && <p role="alert" className="px-4 pt-3 text-sm text-down">{error}</p>}
      {orders.length === 0 && <Empty>{empty}</Empty>}
      {orders.length > 0 && (
        <div className="max-h-96 overflow-auto">
          <table className="w-full text-sm" data-testid="orders">
            <thead className="sticky top-0 border-b border-line bg-surface">
              <tr>
                <th className={th}>Saham</th><th className={th}>Order</th><th className={thr}>Lot</th><th className={thr}>Harga target</th>
                <th className={thr}>Harga eksekusi</th><th className={thr}>Biaya</th><th className={thr}>Untung/rugi</th><th className={th}>Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {orders.map((o) => (
                <tr key={o.id}>
                  <td className={`${td} font-mono font-semibold`}>{o.symbol}</td>
                  <td className={`${td} whitespace-nowrap`}>{o.side === "BUY" ? "Beli" : "Jual"} · {ORDER_TYPE_LABEL[o.type]}</td>
                  <td className={tdr}>{num(o.status === "FILLED" ? o.filledLots : o.lotQuantity)}</td>
                  <td className={tdr}>{o.priceTarget ? num(o.priceTarget) : "–"}</td>
                  <td className={tdr}>{o.executedPrice ? num(o.executedPrice) : "–"}</td>
                  <td className={tdr}>{o.fee ? rupiah(o.fee) : "–"}</td>
                  <td className={`${tdr} ${tone(o.realizedPnl ?? 0)}`}>{o.realizedPnl === null ? "–" : rupiahSigned(o.realizedPnl)}</td>
                  <td className={td}>
                    <span className={`font-medium ${STATUS_TONE[o.status]}`}>{ORDER_STATUS_LABEL[o.status]}</span>
                    {o.status === "PENDING" && canCancel && (
                      <button type="button" disabled={busy === o.id} className="ml-3 text-accent underline disabled:opacity-45" onClick={() => void cancel(o.id)}>Batalkan</button>
                    )}
                    {(o.reason || o.executedSimTime) && <span className="block text-xs text-muted">{o.reason ?? simTimeShort(o.executedSimTime!)}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
