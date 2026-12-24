"use client";

import { date, num, percentSigned, short, simTimeShort, tone } from "@/lib/format";
import { candlePattern, type Technicals } from "@/lib/indicators";
import { readTechnicals } from "@/lib/technical-reading";
import type { Candle } from "@/lib/types";

/** Panel pembacaan indikator untuk candle di bawah kursor, atau candle terakhir. */
export function TechnicalReading({ candles, technicals, hover, daily }: {
  candles: Candle[];
  technicals: Technicals;
  hover: number | null;
  daily: boolean;
}) {
  if (!candles.length) return null;
  const found = hover == null ? -1 : candles.findIndex((c) => c[0] === hover);
  const i = found >= 0 ? found : candles.length - 1;
  const c = candles[i]!;
  const [time, open, high, low, close, volume] = c;
  const change = open ? (close / open - 1) * 100 : 0;
  const pattern = candlePattern(c, candles[i - 1]);
  const { cards, conclusion } = readTechnicals(candles, technicals, i);
  const when = new Date(time * 1000).toISOString();

  return (
    <section aria-label="Pembacaan indikator" className="space-y-3 border-t border-line p-4">
      <div className="rounded-md border border-line bg-raised px-3 py-2 text-sm">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 tabular-nums">
          <span className="font-medium">{found >= 0 ? "Candle di kursor" : "Candle terakhir"}: {daily ? date(when) : simTimeShort(when)}</span>
          <span><span className="text-muted">B</span> {num(open)}</span>
          <span><span className="text-muted">T</span> {num(high)}</span>
          <span><span className="text-muted">R</span> {num(low)}</span>
          <span><span className="text-muted">Tutup</span> {num(close)}</span>
          <span className={tone(change)}>{percentSigned(change)}</span>
          <span><span className="text-muted">Vol</span> {short(volume)}</span>
          <span className="rounded-full border border-line px-2 text-xs">{pattern.name}</span>
        </div>
        <p className="mt-1 text-xs text-muted">{pattern.meaning}</p>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {cards.map((card) => (
          <div key={card.title} className="rounded-md border border-line p-3">
            <h3 className="mb-1.5 flex items-center justify-between gap-2 text-sm font-semibold">
              <span>{card.title}</span>
              {card.badge && (
                <span className={`num text-xs font-medium ${card.badge.tone === "up" ? "text-up" : card.badge.tone === "down" ? "text-down" : "text-muted"}`}>
                  {card.badge.text}
                </span>
              )}
            </h3>
            <ul className="space-y-1 text-xs leading-relaxed">
              {card.lines.map((line) => <li key={line}>{line}</li>)}
            </ul>
          </div>
        ))}
      </div>
      {conclusion && (
        <div className="rounded-md border border-line p-3 text-xs leading-relaxed">
          <h3 className="mb-1 text-sm font-semibold">Kesimpulan edukasi</h3>
          <p>{conclusion}</p>
        </div>
      )}
      <p className="text-xs text-muted">
        Dihitung dari {num(candles.length)} candle yang sudah dimuat pada timeframe ini. Geser grafik ke kiri untuk memuat yang lebih lama.
        Pembacaan otomatis ini alat bantu belajar atas harga simulasi, bukan rekomendasi investasi.
      </p>
    </section>
  );
}
