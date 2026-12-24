"use client";

import { useRef } from "react";
import { AnalysisChart } from "@/components/technical/analysis-chart";
import { Panel } from "@/components/ui";
import { num, percentSigned, short, tone } from "@/lib/format";
import type { MarketConnection, MarketState } from "@/lib/market/connection";
import type { Timeframe } from "@/lib/types";

const TIMEFRAMES: Timeframe[] = ["1m", "5m", "15m", "1h", "1d"];

export function TimeframePicker({ value, onChange }: { value: Timeframe; onChange: (t: Timeframe) => void }) {
  return (
    <div role="group" aria-label="Rentang candle" className="flex rounded-md border border-line">
      {TIMEFRAMES.map((t) => (
        <button key={t} type="button" aria-pressed={t === value} onClick={() => onChange(t)}
          className="min-h-9 px-3 text-xs font-medium text-muted first:rounded-l-md last:rounded-r-md hover:bg-raised aria-pressed:bg-accent aria-pressed:text-accent-ink">
          {t}
        </button>
      ))}
    </div>
  );
}

export function MarketChart({ market, state }: { market: MarketConnection; state: MarketState }) {
  const loading = useRef(false);
  const stock = state.stocks.find((s) => s.symbol === state.symbol);
  const change = stock ? stock.price - stock.prevClose : 0;
  return (
    <Panel>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-2">
        {stock ? (
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-3">
            <h2 className="font-mono text-lg font-semibold">{stock.symbol}</h2>
            <span className="num text-lg font-semibold" data-testid="last-price">{num(stock.price)}</span>
            <span className={`num text-sm ${tone(change)}`}>
              {change > 0 ? "+" : ""}{num(change)} ({percentSigned((change / stock.prevClose) * 100)})
            </span>
            <span className="text-xs text-muted tabular-nums">
              Buka {num(stock.dayOpen)} · Tinggi {num(stock.dayHigh)} · Rendah {num(stock.dayLow)} · Volume pasar {short(stock.volume)}
            </span>
          </div>
        ) : <span className="text-sm text-muted">Memuat harga…</span>}
        <TimeframePicker value={state.timeframe} onChange={(t) => state.symbol && market.setView(state.symbol, t)} />
      </div>
      <AnalysisChart
        candles={state.candles}
        version={state.candleVersion}
        label={`${state.symbol ?? ""} ${state.timeframe}`}
        daily={state.timeframe === "1d"}
        onNeedOlder={async () => {
          if (loading.current) return;
          loading.current = true;
          await market.loadOlder().catch(() => 0);
          loading.current = false;
        }}
      />
    </Panel>
  );
}
