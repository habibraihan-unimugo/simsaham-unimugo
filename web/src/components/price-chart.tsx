"use client";

import {
  CandlestickSeries,
  createChart,
  createSeriesMarkers,
  HistogramSeries,
  LineSeries,
  LineStyle,
  type AutoscaleInfo,
  type IChartApi,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { useEffect, useRef } from "react";
import type { Line, MaPeriod, Technicals } from "@/lib/indicators";
import { tickSize } from "@/lib/trading";
import type { Candle } from "@/lib/types";
import type { IndicatorSettings } from "@/lib/use-indicator-settings";
import { CandleWicks } from "./candle-wicks";

/** Lightweight Charts menampilkan UTC, jadi waktu digeser ke WIB (UTC+7) khusus untuk tampilan. */
const WIB = 25_200;
const at = (epoch: number) => (epoch + WIB) as UTCTimestamp;
/** Tinggi tambahan untuk setiap panel indikator di bawah grafik. */
export const INDICATOR_PANE_HEIGHT = 140;

type LineKey = `ma${MaPeriod}` | "bbUpper" | "bbMid" | "bbLower" | "volumeMa" | "rsi" | "adx" | "plusDI" | "minusDI";

const LINES: Record<LineKey, { pane: number; color: string; width?: 1 | 2; style?: LineStyle; pick: (t: Technicals) => Line }> = {
  ma5: { pane: 0, color: "--ind-ma5", pick: (t) => t.ma[5] },
  ma20: { pane: 0, color: "--ind-ma20", pick: (t) => t.ma[20] },
  ma50: { pane: 0, color: "--ind-ma50", pick: (t) => t.ma[50] },
  ma100: { pane: 0, color: "--ind-ma100", pick: (t) => t.ma[100] },
  bbUpper: { pane: 0, color: "--ind-band", width: 1, style: LineStyle.Dashed, pick: (t) => t.bands.upper },
  bbMid: { pane: 0, color: "--ind-band", width: 1, style: LineStyle.Dotted, pick: (t) => t.bands.mid },
  bbLower: { pane: 0, color: "--ind-band", width: 1, style: LineStyle.Dashed, pick: (t) => t.bands.lower },
  volumeMa: { pane: 1, color: "--ind-ma100", width: 1, pick: (t) => t.volumeMa },
  rsi: { pane: 2, color: "--ind-rsi", pick: (t) => t.rsi },
  adx: { pane: 3, color: "--ind-adx", pick: (t) => t.dmi.adx },
  plusDI: { pane: 3, color: "--up", width: 1, pick: (t) => t.dmi.plusDI },
  minusDI: { pane: 3, color: "--down", width: 1, pick: (t) => t.dmi.minusDI },
};
const KEYS = Object.keys(LINES) as LineKey[];

function visibleLines(s: IndicatorSettings | null | undefined): Set<LineKey> {
  const on = new Set<LineKey>();
  if (!s) return on;
  for (const n of [5, 20, 50, 100] as const) if (s.ma[n]) on.add(`ma${n}`);
  if (s.bollinger) ["bbUpper", "bbMid", "bbLower"].forEach((k) => on.add(k as LineKey));
  on.add("volumeMa");
  if (s.rsi) on.add("rsi");
  if (s.adx) ["adx", "plusDI", "minusDI"].forEach((k) => on.add(k as LineKey));
  return on;
}

interface Props {
  candles: Candle[];
  /** Berubah saat seluruh data diganti; bila tetap, hanya candle terbaru yang diperbarui. */
  version: number | string;
  daily: boolean;
  label: string;
  /** Hasil `technicals(candles)`; harus dihitung dari array candle yang sama. */
  technicals?: Technicals | null;
  settings?: IndicatorSettings | null;
  onNeedOlder?: () => void;
  /** Waktu candle (epoch detik) di bawah kursor, atau null bila kursor keluar. */
  onHover?: (time: number | null) => void;
  /** Tinggi panel harga + volume dalam piksel. Panel RSI/ADX menambah tinggi masing-masing. */
  height?: number;
}

interface Api {
  chart: IChartApi;
  price: ISeriesApi<"Candlestick">;
  volume: ISeriesApi<"Histogram">;
  lines: Record<LineKey, ISeriesApi<"Line">>;
  markers: ISeriesMarkersPluginApi<Time>;
  wicks: CandleWicks;
  css: (name: string) => string;
}

export function PriceChart({ candles, version, daily, label, technicals, settings, onNeedOlder, onHover, height = 420 }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  const drawn = useRef<{ last: number; count: number; maType: string | null } | null>(null);
  const older = useRef(onNeedOlder);
  const hover = useRef(onHover);
  useEffect(() => {
    older.current = onNeedOlder;
    hover.current = onHover;
  }, [onNeedOlder, onHover]);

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
    const lines = {} as Record<LineKey, ISeriesApi<"Line">>;
    for (const key of KEYS) {
      const spec = LINES[key];
      lines[key] = chart.addSeries(LineSeries, {
        lineWidth: spec.width ?? 2,
        lineStyle: spec.style ?? LineStyle.Solid,
        priceLineVisible: false,
        lastValueVisible: key === "rsi" || key === "adx",
        crosshairMarkerVisible: false,
        visible: false,
        ...(spec.pane === 1 && { priceFormat: { type: "volume" as const } }),
        ...(spec.pane >= 2 && { priceFormat: { type: "price" as const, precision: 1, minMove: 0.1 } }),
      }, spec.pane);
    }
    lines.rsi.applyOptions({ autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }) });
    lines.adx.applyOptions({
      autoscaleInfoProvider: (base: () => AutoscaleInfo | null): AutoscaleInfo => {
        const r = base();
        return { priceRange: { minValue: 0, maxValue: Math.max(50, r?.priceRange?.maxValue ?? 50) } };
      },
    });
    for (const key of ["rsi", "adx"] as const) lines[key].priceScale().applyOptions({ scaleMargins: { top: 0.08, bottom: 0.04 } });
    const guides = [
      ...[70, 50, 30].map((p) => lines.rsi.createPriceLine({ price: p, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: p !== 50, title: "" })),
      ...[20, 25].map((p) => lines.adx.createPriceLine({ price: p, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: "" })),
    ];
    // Margin bawaan (20% atas) memendekkan candle; sisakan secukupnya untuk penanda GC/DC.
    price.priceScale().applyOptions({ scaleMargins: { top: 0.1, bottom: 0.08 } });
    const markers = createSeriesMarkers(price, []);
    const wicks = new CandleWicks(at);
    price.attachPrimitive(wicks);
    const panes = chart.panes();
    [4, 1, 1.6, 1.6].forEach((f, i) => panes[i]?.setStretchFactor(f));

    const paint = () => {
      const up = css("--up"), down = css("--down"), line = css("--line"), edge = css("--candle-edge");
      chart.applyOptions({
        layout: {
          background: { color: css("--surface") },
          textColor: css("--muted"),
          fontFamily: getComputedStyle(el).fontFamily,
          panes: { separatorColor: line, enableResize: false },
        },
        grid: { vertLines: { visible: false }, horzLines: { color: line } },
      });
      // Model buku ajar: badan bergaris tepi, sumbu tebal (digambar CandleWicks) berwarna sama dengan tepi.
      price.applyOptions({ upColor: up, downColor: down, wickVisible: false, borderVisible: true, borderUpColor: edge, borderDownColor: edge });
      wicks.setColor(edge);
      volume.applyOptions({ color: css("--muted") });
      for (const key of KEYS) lines[key].applyOptions({ color: css(LINES[key].color) });
      for (const g of guides) g.applyOptions({ color: css("--ind-band") });
    };
    paint();
    const scheme = window.matchMedia("(prefers-color-scheme: dark)");
    scheme.addEventListener("change", paint);

    chart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
      if (range && range.from < 10) older.current?.();
    });
    chart.subscribeCrosshairMove((p) => hover.current?.(typeof p.time === "number" ? p.time - WIB : null));
    api.current = { chart, price, volume, lines, markers, wicks, css };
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

  // Garis dan panel yang tampil.
  useEffect(() => {
    const a = api.current;
    if (!a) return;
    const on = visibleLines(settings);
    for (const key of KEYS) a.lines[key].applyOptions({ visible: on.has(key) });
    const panes = a.chart.panes();
    panes[2]?.setVisible(Boolean(settings?.rsi));
    panes[3]?.setVisible(Boolean(settings?.adx));
  }, [settings]);

  // Penanda golden cross / death cross MA-5 dan MA-20.
  useEffect(() => {
    const a = api.current;
    if (!a) return;
    const show = technicals && settings?.ma[5] && settings.ma[20];
    a.markers.setMarkers(
      show
        ? technicals.crosses
            .filter((c) => candles[c.index])
            .map((c) => ({
              time: at(candles[c.index]![0]),
              position: c.up ? ("belowBar" as const) : ("aboveBar" as const),
              shape: c.up ? ("arrowUp" as const) : ("arrowDown" as const),
              color: a.css(c.up ? "--up" : "--down"),
              text: c.up ? "GC" : "DC",
            }))
        : [],
    );
  }, [technicals, settings, candles]);

  const lastVersion = useRef<{ version: number | string; label: string } | null>(null);
  useEffect(() => {
    const a = api.current;
    if (!a) return;
    const bar = (c: Candle) => ({ time: at(c[0]), open: c[1], high: c[2], low: c[3], close: c[4] });
    const vol = (c: Candle) => ({ time: at(c[0]), value: c[5], color: `${c[4] >= c[1] ? a.css("--up") : a.css("--down")}80` });
    const before = drawn.current;
    const replaced = !before?.count || lastVersion.current?.version !== version || lastVersion.current.label !== label;
    const maType = technicals?.maType ?? null;

    const setLines = () => {
      for (const key of KEYS) {
        const values = technicals ? LINES[key].pick(technicals) : [];
        a.lines[key].setData(candles.flatMap((c, i) => (values[i] == null ? [] : [{ time: at(c[0]), value: values[i]! }])));
      }
    };

    if (replaced) {
      const scale = a.chart.timeScale();
      const range = scale.getVisibleLogicalRange();
      a.price.setData(candles.map(bar));
      a.volume.setData(candles.map(vol));
      setLines();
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
        // 60 candle awal: badan cukup lebar dan rentang harga cukup sempit agar sumbu high/low terbaca.
        // Riwayat lebih panjang tetap bisa dilihat dengan menggeser atau memperkecil grafik.
        const bars = Math.min(60, Math.max(40, candles.length));
        scale.setVisibleLogicalRange({ from: candles.length - bars, to: candles.length + 3 });
      }
    } else {
      // Beberapa tick bisa tergabung dalam satu render; perbarui semua yang belum tergambar.
      let i = candles.length;
      while (i > 0 && candles[i - 1]![0] >= before.last) i--;
      if (before.maType !== maType) setLines();
      for (let k = i; k < candles.length; k++) {
        const c = candles[k]!;
        a.price.update(bar(c));
        a.volume.update(vol(c));
        if (!technicals || before.maType !== maType) continue;
        for (const key of KEYS) {
          const v = LINES[key].pick(technicals)[k];
          if (v != null) a.lines[key].update({ time: at(c[0]), value: v });
        }
      }
    }
    a.wicks.setCandles(candles);
    lastVersion.current = { version, label };
    drawn.current = { last: candles.at(-1)?.[0] ?? 0, count: candles.length, maType };
  }, [candles, version, label, technicals]);

  const total = height + (settings?.rsi ? INDICATOR_PANE_HEIGHT : 0) + (settings?.adx ? INDICATOR_PANE_HEIGHT : 0);
  return (
    <div className="relative" style={{ height: total }}>
      <div ref={box} role="img" aria-label={`Grafik candlestick, volume, dan indikator ${label}`} className="absolute inset-0" />
      {candles.length === 0 && (
        <p className="pointer-events-none absolute inset-0 z-10 grid place-items-center text-sm text-muted">
          Belum ada pergerakan harga.
        </p>
      )}
    </div>
  );
}
