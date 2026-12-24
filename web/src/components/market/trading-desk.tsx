"use client";

import Link from "next/link";
import { useState } from "react";
import { FundamentalPanel } from "@/components/fundamental/fundamental-panel";
import { Empty, Panel, Stat } from "@/components/ui";
import { percentSigned, rupiah, rupiahSigned, tone } from "@/lib/format";
import { useMarket } from "@/lib/market/use-market";
import { valuePortfolio } from "@/lib/trading";
import { MarketChart } from "./market-chart";
import { MarketHeader } from "./market-header";
import { OrderForm } from "./order-form";
import { IndexPanel } from "./index-panel";
import { HoldingsTable, OrdersTable } from "./portfolio-tables";
import { Watchlist } from "./watchlist";

const TABS = { holdings: "Portofolio", pending: "Order menunggu", history: "Riwayat order" } as const;
type Tab = keyof typeof TABS;

export function TradingDesk({ sessionId }: { sessionId: string }) {
  const { market, state } = useMarket(sessionId);
  const [tab, setTab] = useState<Tab>("holdings");
  const { session, me, stocks, connection } = state;
  const stock = stocks.find((s) => s.symbol === state.symbol);
  const value = me && valuePortfolio(me, stocks);
  const finished = session?.status === "ENDED" || session?.status === "ARCHIVED";
  const blocked =
    connection !== "live" ? "Menunggu koneksi ke pasar."
    : session?.status === "RUNNING" ? null
    : finished ? "Sesi sudah berakhir."
    : "Order dibuka saat pasar berjalan.";
  const select = (symbol: string) => market.setView(symbol, state.timeframe);
  const refresh = () => market.refreshPortfolio();
  const pending = me?.orders.filter((o) => o.status === "PENDING") ?? [];

  return (
    <div className="space-y-4">
      <MarketHeader state={state} back={{ href: "/student", label: "Kelas saya" }} />
      {finished && (
        <p className="text-sm">
          Sesi ini sudah selesai. <Link className="text-accent underline" href={`/replay?id=${sessionId}`}>Tinjau ulang pergerakan harga</Link>
        </p>
      )}
      {value && me && (
        <Panel>
          <div className="grid grid-cols-2 divide-line md:grid-cols-4 md:divide-x">
            <Stat label="Total ekuitas" testId="equity" value={rupiah(value.equity)} detail={<span className={tone(value.returnPct)}>{percentSigned(value.returnPct)} dari modal awal</span>} />
            <Stat label="Kas tersedia" testId="cash" value={rupiah(value.available)} detail={me.reservedCash > 0 && <span className="text-muted">{rupiah(me.reservedCash)} ditahan order</span>} />
            <Stat label="Belum direalisasi" value={<span className={tone(value.unrealized)}>{rupiahSigned(value.unrealized)}</span>} />
            <Stat label="Sudah direalisasi" value={<span className={tone(me.realizedPnl)}>{rupiahSigned(me.realizedPnl)}</span>} />
          </div>
        </Panel>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-[240px_minmax(0,1fr)_300px]">
        <div className="space-y-4 max-lg:order-2">
          {session && stocks.length > 0 && <IndexPanel session={session} stocks={stocks} />}
          <Panel title="Saham">
            <Watchlist stocks={stocks} selected={state.symbol} onSelect={select} />
          </Panel>
        </div>
        <div className="min-w-0 max-lg:order-1"><MarketChart market={market} state={state} /></div>
        <Panel title="Order" className="max-lg:order-3">
          {stock && me
            ? <OrderForm key={stock.symbol} sessionId={sessionId} stock={stock} me={me} blocked={blocked} onDone={refresh} />
            : session && !me
              ? <Empty>{finished ? "Sesi sudah berakhir." : "Anda belum punya portofolio di sesi ini. Hubungi dosen Anda."}</Empty>
              : <Empty>Memuat…</Empty>}
        </Panel>
      </div>
      <Panel>
        <div role="group" aria-label="Tampilan portofolio" className="flex gap-1 overflow-x-auto border-b border-line px-2">
          {(Object.keys(TABS) as Tab[]).map((t) => (
            <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)}
              className="min-h-11 border-b-2 border-transparent px-3 text-sm whitespace-nowrap text-muted aria-pressed:border-accent aria-pressed:font-semibold aria-pressed:text-ink">
              {TABS[t]}{t === "pending" && pending.length > 0 && ` (${pending.length})`}
            </button>
          ))}
        </div>
        {tab === "holdings" && <HoldingsTable positions={value?.positions ?? []} onSelect={select} />}
        {tab === "pending" && <OrdersTable key="pending" orders={pending} canCancel={!finished} onChanged={refresh} empty="Tidak ada order yang menunggu." />}
        {tab === "history" && <OrdersTable key="history" orders={me?.orders.filter((o) => o.status !== "PENDING") ?? []} canCancel={false} onChanged={refresh} empty="Belum ada order." />}
      </Panel>
      {stocks.length > 0 && (
        <FundamentalPanel stocks={stocks} selected={state.symbol} onSelect={select} portfolio={session && me ? { session, me } : undefined} />
      )}
    </div>
  );
}
