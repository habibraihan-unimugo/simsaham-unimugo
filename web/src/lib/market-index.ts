import type { Stock } from "./types";

/** Indeks simulasi: rata-rata (harga ÷ harga awal sesi) × 1.000. Sama dengan get_index_series() di database. */
export function indexValue(stocks: readonly Stock[], pick: (s: Stock) => number = (s) => s.price): number | null {
  const valid = stocks.filter((s) => s.initial > 0);
  if (!valid.length) return null;
  return (1000 * valid.reduce((n, s) => n + pick(s) / s.initial, 0)) / valid.length;
}

const WIB = 25_200;
/** Awal candle 1h atau 1d (epoch detik) yang memuat waktu `iso`, dibulatkan menurut WIB. */
export function indexBucket(iso: string, timeframe: "1h" | "1d"): number {
  const size = timeframe === "1h" ? 3600 : 86_400;
  const t = Math.floor(Date.parse(iso) / 1000);
  return Math.floor((t + WIB) / size) * size - WIB;
}
