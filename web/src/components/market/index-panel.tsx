"use client";

import { createChart, LineSeries, type IChartApi, type ISeriesApi, type UTCTimestamp } from "lightweight-charts";
import { useEffect, useMemo, useRef, useState } from "react";
import { Panel } from "@/components/ui";
import { percentSigned, tone } from "@/lib/format";
import { indexBucket, indexValue } from "@/lib/market-index";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { SessionInfo, Stock } from "@/lib/types";

type Point = [number, number];
const fmt = new Intl.NumberFormat("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Indeks simulasi sesi: nilai sekarang, perubahan hari ini, dan grafik garis 1h/1d. */
export function IndexPanel({ session, stocks }: { session: SessionInfo; stocks: Stock[] }) {
  const [timeframe, setTimeframe] = useState<"1h" | "1d">("1d");
  const [loaded, setLoaded] = useState<{ key: string; points: Point[] } | null>(null);
  const value = indexValue(stocks);
  const prev = indexValue(stocks, (s) => s.prevClose);
  const change = value != null && prev ? (value / prev - 1) * 100 : 0;
  const bucket = indexBucket(session.simTime, timeframe);
  // Muat ulang tiap candle baru agar titik yang sudah lewat memakai nilai tersimpan.
  const key = `${session.id} ${session.runNo} ${timeframe} ${bucket}`;

  useEffect(() => {
    let current = true;
    void supabaseBrowser()
      .rpc("get_index_series", { p_session_id: session.id, p_timeframe: timeframe })
      .then(({ data }) => {
        if (current && data) setLoaded({ key, points: data as Point[] });
      });
    return () => {
      current = false;
    };
  }, [key, session.id, timeframe]);

  const points = useMemo(() => {
    const base = loaded?.points ?? [];
    if (value == null || session.seq === 0) return base;
    // Titik candle berjalan dihitung dari harga terkini di layar.
    return base.at(-1)?.[0] === bucket ? [...base.slice(0, -1), [bucket, value] as Point] : [...base, [bucket, value] as Point];
  }, [loaded, value, bucket, session.seq]);

  return (
    <Panel
      title="Indeks simulasi"
      action={
        <div role="group" aria-label="Rentang indeks" className="flex rounded-md border border-line">
          {(["1h", "1d"] as const).map((t) => (
            <button key={t} type="button" aria-pressed={t === timeframe} onClick={() => setTimeframe(t)}
              className="min-h-8 px-2.5 text-xs font-medium text-muted first:rounded-l-md last:rounded-r-md hover:bg-raised aria-pressed:bg-accent aria-pressed:text-accent-ink">
              {t}
            </button>
          ))}
        </div>
      }
    >
      <div className="flex items-baseline justify-between gap-2 px-4 pt-3">
        <span className="num text-lg font-semibold" data-testid="index-value">{value == null ? "—" : fmt.format(value)}</span>
        <span className={`num text-sm ${tone(change)}`}>{percentSigned(change)} hari ini</span>
      </div>
      <IndexChart points={points} daily={timeframe === "1d"} />
      <p className="px-4 pb-3 text-xs text-muted">
        Rata-rata perubahan {stocks.length} saham sesi ini terhadap harga awalnya (= 1.000). Bukan IHSG.
      </p>
    </Panel>
  );
}

function IndexChart({ points, daily }: { points: Point[]; daily: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const api = useRef<{ chart: IChartApi; line: ISeriesApi<"Line"> } | null>(null);

  useEffect(() => {
    const el = box.current!;
    const css = (name: string) => getComputedStyle(el).getPropertyValue(name).trim();
    const chart = createChart(el, {
      autoSize: true,
      handleScroll: false,
      handleScale: false,
      localization: { locale: "id-ID", priceFormatter: (p: number) => fmt.format(p) },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false, secondsVisible: false },
      crosshair: { horzLine: { visible: false } },
    });
    const line = chart.addSeries(LineSeries, { lineWidth: 2, priceLineVisible: false, lastValueVisible: false });
    const paint = () => {
      chart.applyOptions({
        layout: { background: { color: css("--surface") }, textColor: css("--muted"), fontFamily: getComputedStyle(el).fontFamily },
        grid: { vertLines: { visible: false }, horzLines: { color: css("--line") } },
      });
      line.applyOptions({ color: css("--accent") });
    };
    paint();
    const scheme = window.matchMedia("(prefers-color-scheme: dark)");
    scheme.addEventListener("change", paint);
    api.current = { chart, line };
    return () => {
      scheme.removeEventListener("change", paint);
      chart.remove();
      api.current = null;
    };
  }, []);

  useEffect(() => {
    api.current?.chart.applyOptions({ timeScale: { timeVisible: !daily } });
  }, [daily]);

  useEffect(() => {
    const a = api.current;
    if (!a) return;
    a.line.setData(points.map(([t, v]) => ({ time: (t + 25_200) as UTCTimestamp, value: v })));
    a.chart.timeScale().fitContent();
  }, [points]);

  return <div ref={box} role="img" aria-label="Grafik garis Indeks simulasi" className="h-36" />;
}
