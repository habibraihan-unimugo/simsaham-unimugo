"use client";

import {
  CandlestickSeries,
  createChart,
  HistogramSeries,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from "lightweight-charts";
import { useEffect, useRef } from "react";
import { tickSize } from "@/lib/trading";
import type { Candle } from "@/lib/types";

/** Lightweight Charts menampilkan UTC, jadi waktu digeser ke WIB (UTC+7) khusus untuk tampilan. */
const at = (epoch: number) => (epoch + 25_200) as UTCTimestamp;

interface Props {
  candles: Candle[];
  /** Berubah saat seluruh data diganti; bila tetap, hanya candle terbaru yang diperbarui. */
  version: number | string;
  daily: boolean;
  label: string;
  onNeedOlder?: () => void;
  className?: string;
}

export function PriceChart({ candles, version, daily, label, onNeedOlder, className = "h-[420px]" }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const api = useRef<{ chart: IChartApi; price: ISeriesApi<"Candlestick">; volume: ISeriesApi<"Histogram">; tint: (c: Candle) => string } | null>(null);
  const drawn = useRef<{ last: number; count: number } | null>(null);
  const older = useRef(onNeedOlder);
  useEffect(() => {
    older.current = onNeedOlder;
  }, [onNeedOlder]);

  useEffect(() => {
    const el = box.current!;
    const css = (name: string) => getComputedStyle(el).getPropertyValue(name).trim();
    const chart = createChart(el, {
      autoSize: true,
      localization: { locale: "id-ID", priceFormatter: (p: number) => Math.round(p).toLocaleString("id-ID") },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false, secondsVisible: false, rightOffset: 4 },
    });
    const price = chart.addSeries(CandlestickSeries, { priceFormat: { type: "price", precision: 0, minMove: 1 } });
    // Volume di panel sendiri agar tidak ada dua sumbu-Y pada satu bidang.
    const volume = chart.addSeries(HistogramSeries, { priceFormat: { type: "volume" }, priceLineVisible: false, lastValueVisible: false }, 1);
    chart.panes()[0]?.setStretchFactor(4);
    chart.panes()[1]?.setStretchFactor(1);

    const paint = () => {
      const up = css("--up"), down = css("--down"), line = css("--line");
      chart.applyOptions({
        layout: {
          background: { color: css("--surface") },
          textColor: css("--muted"),
          fontFamily: getComputedStyle(el).fontFamily,
          panes: { separatorColor: line, enableResize: false },
        },
        grid: { vertLines: { visible: false }, horzLines: { color: line } },
      });
      price.applyOptions({ upColor: up, downColor: down, wickUpColor: up, wickDownColor: down, borderVisible: false });
      volume.applyOptions({ color: css("--muted") });
    };
    paint();
    const scheme = window.matchMedia("(prefers-color-scheme: dark)");
    scheme.addEventListener("change", paint);

    chart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
      if (range && range.from < 10) older.current?.();
    });
    api.current = { chart, price, volume, tint: (c) => `${c[4] >= c[1] ? css("--up") : css("--down")}80` };
    drawn.current = null;
    return () => {
      scheme.removeEventListener("change", paint);
      chart.remove();
      api.current = null;
    };
  }, []);

  useEffect(() => {
    api.current?.chart.applyOptions({ timeScale: { timeVisible: !daily } });
  }, [daily]);

  const lastVersion = useRef<{ version: number | string; label: string } | null>(null);
  useEffect(() => {
    const a = api.current;
    if (!a) return;
    const bar = (c: Candle) => ({ time: at(c[0]), open: c[1], high: c[2], low: c[3], close: c[4] });
    const vol = (c: Candle) => ({ time: at(c[0]), value: c[5], color: a.tint(c) });
    const before = drawn.current;
    const replaced = !before?.count || lastVersion.current?.version !== version || lastVersion.current.label !== label;

    if (replaced) {
      const scale = a.chart.timeScale();
      const range = scale.getVisibleLogicalRange();
      a.price.setData(candles.map(bar));
      a.volume.setData(candles.map(vol));
      a.price.applyOptions({
        priceFormat: { type: "price", precision: 0, minMove: tickSize(candles.at(-1)?.[4] ?? 0) },
      });
      // Resync atau riwayat bertambah di kiri: pertahankan bagian yang sedang dilihat dengan
      // menyelaraskan candle terakhir yang lama ke posisinya yang baru.
      const same = before?.count && lastVersion.current?.label === label && range;
      const anchor = same ? candles.findLastIndex((c) => c[0] === before.last) : -1;
      if (same && anchor >= 0) {
        const shift = anchor - (before.count - 1);
        if (shift !== 0) scale.setVisibleLogicalRange({ from: range.from + shift, to: range.to + shift });
      } else if (!same || candles.length === 0 || before.last < candles[0]![0]) {
        a.price.priceScale().applyOptions({ autoScale: true });
        const bars = Math.min(120, Math.max(40, candles.length));
        scale.setVisibleLogicalRange({ from: candles.length - bars, to: candles.length + 3 });
      }
    } else {
      // Beberapa tick bisa tergabung dalam satu render; perbarui semua yang belum tergambar.
      let i = candles.length;
      while (i > 0 && candles[i - 1]![0] >= before.last) i--;
      for (const c of candles.slice(i)) {
        a.price.update(bar(c));
        a.volume.update(vol(c));
      }
    }
    lastVersion.current = { version, label };
    drawn.current = { last: candles.at(-1)?.[0] ?? 0, count: candles.length };
  }, [candles, version, label]);

  return (
    <div className={`relative ${className}`}>
      <div ref={box} role="img" aria-label={`Grafik candlestick dan volume ${label}`} className="absolute inset-0" />
      {candles.length === 0 && (
        <p className="pointer-events-none absolute inset-0 z-10 grid place-items-center text-sm text-muted">
          Belum ada pergerakan harga.
        </p>
      )}
    </div>
  );
}
