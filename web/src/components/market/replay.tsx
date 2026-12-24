"use client";

import { useEffect, useState } from "react";
import { AnalysisChart } from "@/components/technical/analysis-chart";
import { Button, Field, Notice, Panel } from "@/components/ui";
import { num, short, simTime } from "@/lib/format";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { Candle, Timeframe } from "@/lib/types";
import { TimeframePicker } from "./market-chart";

const PAGE = 5_000;

async function loadAll(sessionId: string, symbol: string, timeframe: Timeframe, runNo: number): Promise<Candle[]> {
  let all: Candle[] = [];
  for (;;) {
    const { data, error } = await supabaseBrowser().rpc("get_candles", {
      p_session_id: sessionId,
      p_symbol: symbol,
      p_timeframe: timeframe,
      p_run_no: runNo,
      p_limit: PAGE,
      p_before: all[0] ? new Date(all[0][0] * 1000).toISOString() : null,
    });
    if (error) throw new Error(error.message);
    const page = data as Candle[];
    all = [...page, ...all];
    if (page.length < PAGE) return all;
  }
}

/** Menampilkan candle TERSIMPAN sampai titik yang dipilih. Tidak ada harga yang dibuat di sini. */
export function Replay({ sessionId, symbols, runNo }: { sessionId: string; symbols: string[]; runNo: number }) {
  const [symbol, setSymbol] = useState(symbols[0]!);
  const [timeframe, setTimeframe] = useState<Timeframe>("5m");
  const [run, setRun] = useState(runNo);
  const [loaded, setLoaded] = useState<{ key: string; candles: Candle[] } | null>(null);
  const [position, setPosition] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const key = `${symbol} ${timeframe} ${run}`;

  useEffect(() => {
    let current = true;
    loadAll(sessionId, symbol, timeframe, run).then(
      (candles) => {
        if (!current) return;
        setLoaded({ key, candles });
        setPosition(candles.length);
        setError(null);
      },
      () => current && setError("Riwayat gagal dimuat. Muat ulang halaman untuk mencoba lagi."),
    );
    return () => {
      current = false;
    };
  }, [sessionId, symbol, timeframe, run, key]);

  const candles = loaded?.key === key ? loaded.candles : [];
  const visible = candles.slice(0, position);
  const last = visible.at(-1);
  const move = (d: number) => setPosition((p) => Math.min(candles.length, Math.max(1, p + d)));

  return (
    <Panel>
      <div className="flex flex-wrap items-end gap-4 border-b border-line p-4">
        <div className="w-32">
          <Field label="Saham">
            <select className="field" value={symbol} onChange={(e) => setSymbol(e.target.value)}>
              {symbols.map((s) => <option key={s}>{s}</option>)}
            </select>
          </Field>
        </div>
        {runNo > 1 && (
          <div className="w-44">
            <Field label="Putaran">
              <select className="field" value={run} onChange={(e) => setRun(Number(e.target.value))}>
                {Array.from({ length: runNo }, (_, i) => runNo - i).map((n) => <option key={n} value={n}>{n === runNo ? `${n} (terakhir)` : n}</option>)}
              </select>
            </Field>
          </div>
        )}
        <TimeframePicker value={timeframe} onChange={setTimeframe} />
        {last && (
          <p className="text-sm text-muted tabular-nums md:ml-auto">
            {simTime(new Date(last[0] * 1000).toISOString())} · Buka {num(last[1])} · Tinggi {num(last[2])} · Rendah {num(last[3])} · Tutup <span className="font-semibold text-ink">{num(last[4])}</span> · Volume {short(last[5])}
          </p>
        )}
      </div>
      {error && <div className="p-4"><Notice tone="error">{error}</Notice></div>}
      <AnalysisChart candles={visible} version={`${key} ${position}`} label={key} daily={timeframe === "1d"} height={520}>
        <div className="flex items-center gap-3 border-t border-line p-4">
          <Button aria-label="Mundur satu candle" disabled={position <= 1} onClick={() => move(-1)}>−1</Button>
          <input type="range" aria-label="Posisi waktu" className="w-full accent-accent" min={1} max={Math.max(1, candles.length)} value={Math.max(1, position)} disabled={!candles.length} onChange={(e) => setPosition(e.target.valueAsNumber)} />
          <Button aria-label="Maju satu candle" disabled={position >= candles.length} onClick={() => move(1)}>+1</Button>
          <span className="num text-sm text-muted">{num(visible.length)}/{num(candles.length)}</span>
        </div>
      </AnalysisChart>
    </Panel>
  );
}
