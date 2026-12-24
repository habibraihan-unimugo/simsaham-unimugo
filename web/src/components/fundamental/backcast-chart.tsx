"use client";

import { createChart, LineSeries, LineStyle, type IChartApi, type ISeriesApi, type UTCTimestamp } from "lightweight-charts";
import { useEffect, useRef, useState } from "react";
import { date } from "@/lib/format";

const fmt = new Intl.NumberFormat("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const WIB = 25_200;

/** Nilai portofolio (back-cast) dan Indeks simulasi, keduanya dimulai dari 100. Satu sumbu, basis yang sama. */
export function BackcastChart({ dates, nav, market }: { dates: number[]; nav: number[]; market: number[] }) {
  const box = useRef<HTMLDivElement>(null);
  const api = useRef<{ chart: IChartApi; nav: ISeriesApi<"Line">; market: ISeriesApi<"Line"> } | null>(null);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = box.current!;
    const css = (name: string) => getComputedStyle(el).getPropertyValue(name).trim();
    const chart = createChart(el, {
      autoSize: true,
      handleScroll: false,
      handleScale: false,
      localization: { locale: "id-ID", priceFormatter: (p: number) => fmt.format(p) },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false },
      crosshair: { horzLine: { visible: false } },
    });
    const nav = chart.addSeries(LineSeries, { lineWidth: 2, priceLineVisible: false, title: "Portofolio" });
    const market = chart.addSeries(LineSeries, { lineWidth: 2, lineStyle: LineStyle.Dashed, priceLineVisible: false, title: "Indeks" });
    const paint = () => {
      chart.applyOptions({
        layout: { background: { color: css("--surface") }, textColor: css("--muted"), fontFamily: getComputedStyle(el).fontFamily },
        grid: { vertLines: { visible: false }, horzLines: { color: css("--line") } },
      });
      nav.applyOptions({ color: css("--series-1") });
      market.applyOptions({ color: css("--series-2") });
    };
    paint();
    const scheme = window.matchMedia("(prefers-color-scheme: dark)");
    scheme.addEventListener("change", paint);
    chart.subscribeCrosshairMove((p) => setHover(p.time == null ? null : (p.time as number) - WIB));
    api.current = { chart, nav, market };
    return () => {
      scheme.removeEventListener("change", paint);
      chart.remove();
      api.current = null;
    };
  }, []);

  useEffect(() => {
    const a = api.current;
    if (!a) return;
    const points = (values: number[]) => values.map((value, i) => ({ time: (dates[i]! + WIB) as UTCTimestamp, value }));
    a.nav.setData(points(nav));
    a.market.setData(points(market));
    a.chart.timeScale().fitContent();
  }, [dates, nav, market]);

  const found = hover == null ? -1 : dates.indexOf(hover);
  const i = found >= 0 ? found : dates.length - 1;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 pb-2 text-xs" aria-live="off">
        <span className="text-muted">{dates[i] != null ? date(new Date(dates[i]! * 1000).toISOString()) : "—"}</span>
        <span className="inline-flex items-center gap-1.5">
          <svg width="18" height="6" aria-hidden><line x1="0" y1="3" x2="18" y2="3" stroke="var(--series-1)" strokeWidth="2" /></svg>
          Portofolio <b className="num">{nav[i] != null ? fmt.format(nav[i]!) : "—"}</b>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <svg width="18" height="6" aria-hidden><line x1="0" y1="3" x2="18" y2="3" stroke="var(--series-2)" strokeWidth="2" strokeDasharray="4 3" /></svg>
          Indeks simulasi <b className="num">{market[i] != null ? fmt.format(market[i]!) : "—"}</b>
        </span>
      </div>
      <div ref={box} role="img" className="h-56"
        aria-label={`Grafik back-cast ${Math.max(dates.length - 1, 0)} hari: portofolio berakhir di ${fmt.format(nav.at(-1) ?? 100)}, Indeks simulasi di ${fmt.format(market.at(-1) ?? 100)}, keduanya dimulai dari 100.`} />
    </div>
  );
}
