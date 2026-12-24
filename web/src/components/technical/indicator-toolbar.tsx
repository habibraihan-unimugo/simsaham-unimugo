"use client";

import { MA_PERIODS } from "@/lib/indicators";
import type { IndicatorSettings } from "@/lib/use-indicator-settings";

const toggle = "inline-flex min-h-9 items-center gap-1.5 rounded-md border border-line px-2.5 text-xs font-medium text-muted hover:bg-raised aria-pressed:border-accent aria-pressed:text-ink";

function Swatch({ color, dashed }: { color: string; dashed?: boolean }) {
  return <span aria-hidden className="inline-block w-3.5 border-t-2" style={{ borderColor: `var(${color})`, borderStyle: dashed ? "dashed" : "solid" }} />;
}

/** Tombol indikator. Garis warna di tiap tombol sekaligus menjadi legenda grafik. */
export function IndicatorToolbar({ settings, onChange }: {
  settings: IndicatorSettings;
  onChange: (change: (s: IndicatorSettings) => IndicatorSettings) => void;
}) {
  return (
    <div role="group" aria-label="Indikator teknikal" className="flex flex-wrap items-center gap-1.5 border-b border-line px-4 py-2">
      {MA_PERIODS.map((n) => (
        <button key={n} type="button" className={toggle} aria-pressed={settings.ma[n]}
          onClick={() => onChange((s) => ({ ...s, ma: { ...s.ma, [n]: !s.ma[n] } }))}>
          <Swatch color={`--ind-ma${n}`} />{settings.maType}-{n}
        </button>
      ))}
      <button type="button" className={toggle} aria-pressed={settings.bollinger} onClick={() => onChange((s) => ({ ...s, bollinger: !s.bollinger }))}>
        <Swatch color="--ind-band" dashed />Bollinger
      </button>
      <button type="button" className={toggle} aria-pressed={settings.rsi} onClick={() => onChange((s) => ({ ...s, rsi: !s.rsi }))}>
        <Swatch color="--ind-rsi" />RSI
      </button>
      <button type="button" className={toggle} aria-pressed={settings.adx} onClick={() => onChange((s) => ({ ...s, adx: !s.adx }))}>
        <Swatch color="--ind-adx" />ADX
      </button>
      <label className="ml-auto flex items-center gap-2 text-xs text-muted">
        Jenis MA
        <select className="field min-h-9 w-auto py-1 text-xs" value={settings.maType}
          onChange={(e) => onChange((s) => ({ ...s, maType: e.target.value as IndicatorSettings["maType"] }))}>
          <option value="SMA">SMA</option>
          <option value="EMA">EMA</option>
        </select>
      </label>
    </div>
  );
}
