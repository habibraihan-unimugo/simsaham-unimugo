// Rumus indikator teknikal. Fungsi murni atas candle yang sudah tersimpan; tidak pernah membuat harga.
// Nilai null berarti datanya belum cukup untuk menghitung indikator pada candle itu.
import type { Candle } from "./types";

export type Line = (number | null)[];
export type MaType = "SMA" | "EMA";
export const MA_PERIODS = [5, 20, 50, 100] as const;
export type MaPeriod = (typeof MA_PERIODS)[number];

/** SMA-n = rata-rata n harga penutupan terakhir. */
export function sma(values: readonly number[], n: number): Line {
  const out: Line = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i]!;
    if (i >= n) sum -= values[i - n]!;
    if (i >= n - 1) out[i] = sum / n;
  }
  return out;
}

/** EMA dengan α = 2/(n+1), diawali SMA n candle pertama. */
export function ema(values: readonly number[], n: number): Line {
  const out: Line = new Array(values.length).fill(null);
  if (values.length < n) return out;
  const k = 2 / (n + 1);
  let e = 0;
  for (let i = 0; i < n; i++) e += values[i]!;
  e /= n;
  out[n - 1] = e;
  for (let i = n; i < values.length; i++) {
    e = values[i]! * k + e * (1 - k);
    out[i] = e;
  }
  return out;
}

export interface Bands {
  mid: Line;
  upper: Line;
  lower: Line;
  /** (close − bawah) ÷ (atas − bawah): 0 = band bawah, 1 = band atas. */
  percentB: Line;
  /** (atas − bawah) ÷ tengah, dalam persen. */
  bandwidth: Line;
}

/** Bollinger Bands: SMA-n ± k simpangan baku (populasi) n harga terakhir. */
export function bollinger(values: readonly number[], n = 20, k = 2): Bands {
  const mid = sma(values, n);
  const len = values.length;
  const b: Bands = { mid, upper: [], lower: [], percentB: [], bandwidth: [] };
  for (let i = 0; i < len; i++) {
    const m = mid[i];
    if (m == null) {
      for (const line of [b.upper, b.lower, b.percentB, b.bandwidth]) line.push(null);
      continue;
    }
    let sq = 0;
    for (let j = i - n + 1; j <= i; j++) sq += (values[j]! - m) ** 2;
    const sd = Math.sqrt(sq / n);
    const up = m + k * sd;
    const lo = m - k * sd;
    b.upper.push(up);
    b.lower.push(lo);
    b.percentB.push(up > lo ? (values[i]! - lo) / (up - lo) : 0.5);
    b.bandwidth.push(m ? ((up - lo) / m) * 100 : 0);
  }
  return b;
}

/** RSI metode Wilder. Nilai pertama ada pada candle ke-(n+1). */
export function rsi(values: readonly number[], n = 14): Line {
  const out: Line = new Array(values.length).fill(null);
  if (values.length <= n) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= n; i++) {
    const d = values[i]! - values[i - 1]!;
    gain += Math.max(d, 0);
    loss += Math.max(-d, 0);
  }
  gain /= n;
  loss /= n;
  const value = () => (loss === 0 ? (gain === 0 ? 50 : 100) : 100 - 100 / (1 + gain / loss));
  out[n] = value();
  for (let i = n + 1; i < values.length; i++) {
    const d = values[i]! - values[i - 1]!;
    gain = (gain * (n - 1) + Math.max(d, 0)) / n;
    loss = (loss * (n - 1) + Math.max(-d, 0)) / n;
    out[i] = value();
  }
  return out;
}

export interface Directional {
  adx: Line;
  plusDI: Line;
  minusDI: Line;
}

/** ADX, +DI, −DI metode Wilder. +DI/−DI mulai candle ke-(n+1), ADX mulai candle ke-2n. */
export function adx(candles: readonly Candle[], n = 14): Directional {
  const len = candles.length;
  const out: Directional = { adx: new Array(len).fill(null), plusDI: new Array(len).fill(null), minusDI: new Array(len).fill(null) };
  if (len < 2 * n) return out;
  const tr = [0], pdm = [0], mdm = [0];
  for (let i = 1; i < len; i++) {
    const [, , h, l] = candles[i]!;
    const [, , ph, pl, pc] = candles[i - 1]!;
    const up = h - ph;
    const down = pl - l;
    tr.push(Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc)));
    pdm.push(up > down && up > 0 ? up : 0);
    mdm.push(down > up && down > 0 ? down : 0);
  }
  let sTr = 0, sP = 0, sM = 0;
  for (let i = 1; i <= n; i++) {
    sTr += tr[i]!;
    sP += pdm[i]!;
    sM += mdm[i]!;
  }
  const dx: number[] = [];
  for (let i = n; i < len; i++) {
    if (i > n) {
      sTr = sTr - sTr / n + tr[i]!;
      sP = sP - sP / n + pdm[i]!;
      sM = sM - sM / n + mdm[i]!;
    }
    const p = sTr ? (100 * sP) / sTr : 0;
    const m = sTr ? (100 * sM) / sTr : 0;
    out.plusDI[i] = p;
    out.minusDI[i] = m;
    dx[i] = p + m ? (100 * Math.abs(p - m)) / (p + m) : 0;
  }
  let a = 0;
  for (let i = n; i < 2 * n; i++) a += dx[i]!;
  a /= n;
  out.adx[2 * n - 1] = a;
  for (let i = 2 * n; i < len; i++) {
    a = (a * (n - 1) + dx[i]!) / n;
    out.adx[i] = a;
  }
  return out;
}

export interface Cross {
  index: number;
  /** true = golden cross (cepat memotong lambat ke atas), false = death cross. */
  up: boolean;
}

/** Persilangan dua garis. Titik yang tepat bersinggungan tidak dihitung sebagai persilangan. */
export function crosses(fast: Line, slow: Line): Cross[] {
  const out: Cross[] = [];
  let side = 0;
  for (let i = 0; i < fast.length; i++) {
    const f = fast[i], s = slow[i];
    if (f == null || s == null) continue;
    const now = Math.sign(f - s);
    if (now === 0) continue;
    if (side !== 0 && now !== side) out.push({ index: i, up: now > 0 });
    side = now;
  }
  return out;
}

export interface Technicals {
  maType: MaType;
  ma: Record<MaPeriod, Line>;
  bands: Bands;
  rsi: Line;
  dmi: Directional;
  volumeMa: Line;
  /** Persilangan MA-5 dan MA-20. */
  crosses: Cross[];
}

export function technicals(candles: readonly Candle[], maType: MaType): Technicals {
  const close = candles.map((c) => c[4]);
  const avg = maType === "EMA" ? ema : sma;
  const ma = Object.fromEntries(MA_PERIODS.map((n) => [n, avg(close, n)])) as Record<MaPeriod, Line>;
  return {
    maType,
    ma,
    bands: bollinger(close),
    rsi: rsi(close),
    dmi: adx(candles),
    volumeMa: sma(candles.map((c) => c[5]), 20),
    crosses: crosses(ma[5], ma[20]),
  };
}

export interface Pattern {
  name: string;
  meaning: string;
}

/** Mengenali pola satu candle (dan dua candle untuk engulfing). */
export function candlePattern(c: Candle, prev?: Candle): Pattern {
  const [, o, h, l, cl] = c;
  const range = h - l;
  const body = Math.abs(cl - o);
  const top = h - Math.max(o, cl);
  const bottom = Math.min(o, cl) - l;
  const up = cl > o;
  const down = cl < o;

  if (range <= 0) return { name: "Flat", meaning: "Harga tidak bergerak sama sekali pada candle ini." };
  if (range / o < 0.0012) {
    return {
      name: "Candle sangat kecil",
      meaning: "Rentangnya hanya beberapa fraksi harga (kurang dari 0,12%), jadi polanya belum bermakna. Lihat timeframe yang lebih besar.",
    };
  }
  if (prev) {
    const [, po, , , pc] = prev;
    const prevBody = Math.abs(pc - po);
    if (up && pc < po && cl >= po && o <= pc && body > prevBody) {
      return { name: "Bullish engulfing", meaning: "Badan naik menelan badan turun sebelumnya: pembeli mengambil alih, potensi berbalik naik." };
    }
    if (down && pc > po && o >= pc && cl <= po && body > prevBody) {
      return { name: "Bearish engulfing", meaning: "Badan turun menelan badan naik sebelumnya: penjual mengambil alih, potensi berbalik turun." };
    }
  }
  if (body / range < 0.1) {
    if (bottom >= top * 2.5) {
      return { name: "Dragonfly doji", meaning: "Buka ≈ tutup di dekat harga tertinggi dengan ekor bawah panjang: tekanan jual ditolak. Potensi berbalik naik bila muncul setelah penurunan." };
    }
    if (top >= bottom * 2.5) {
      return { name: "Gravestone doji", meaning: "Buka ≈ tutup di dekat harga terendah dengan ekor atas panjang: tekanan beli ditolak. Potensi berbalik turun bila muncul setelah kenaikan." };
    }
    return { name: "Doji", meaning: "Buka ≈ tutup: pembeli dan penjual seimbang, pasar ragu-ragu. Maknanya bergantung pada tren sebelumnya." };
  }
  if (body / range >= 0.85) {
    return up
      ? { name: "Marubozu naik", meaning: "Badan penuh hampir tanpa sumbu: pembeli menguasai seluruh periode, momentum naik kuat." }
      : { name: "Marubozu turun", meaning: "Badan penuh hampir tanpa sumbu: penjual menguasai seluruh periode, momentum turun kuat." };
  }
  if (bottom >= body * 2 && top <= body * 0.6) {
    return { name: "Hammer / hanging man", meaning: "Ekor bawah panjang: harga sempat ditekan lalu didorong kembali. Disebut hammer bila muncul setelah penurunan, hanging man bila setelah kenaikan." };
  }
  if (top >= body * 2 && bottom <= body * 0.6) {
    return { name: "Shooting star / inverted hammer", meaning: "Ekor atas panjang: harga sempat naik lalu ditolak. Disebut shooting star bila muncul setelah kenaikan, inverted hammer bila setelah penurunan." };
  }
  return up
    ? { name: "Candle naik", meaning: "Tutup di atas buka: pembeli lebih dominan pada periode ini." }
    : { name: "Candle turun", meaning: "Tutup di bawah buka: penjual lebih dominan pada periode ini." };
}

/** Posisi nilai di antara nilai-nilai sebelumnya (0 = terkecil, 1 = terbesar). */
export function percentRank(values: Line, upTo: number, value: number): number {
  let n = 0, below = 0;
  for (let i = 0; i <= upTo; i++) {
    const x = values[i];
    if (x == null) continue;
    n++;
    if (x <= value) below++;
  }
  return n ? below / n : 0.5;
}
