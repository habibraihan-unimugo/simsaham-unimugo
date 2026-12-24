import type { Ratios } from "./fundamentals.ts";

/**
 * Evaluasi portofolio mahasiswa. Angka risiko memakai back-cast: bobot saat ini diterapkan pada
 * return harian simulasi (riwayat 140 hari sebelum sesi + hari sesi), bukan riwayat transaksi.
 */

/** Hari bursa per tahun untuk anualisasi. */
export const TRADING_DAYS = 245;
/** Bunga bebas risiko per tahun untuk Sharpe ratio. */
export const RISK_FREE = 0.06;
/** Jumlah return harian yang dipakai back-cast. */
export const WINDOW = 120;

export const mean = (a: readonly number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);

/** Kovarians sampel (pembagi n − 1). */
export function cov(a: readonly number[], b: readonly number[]): number {
  const n = Math.min(a.length, b.length);
  if (n < 2) return 0;
  const ma = mean(a.slice(0, n)), mb = mean(b.slice(0, n));
  let s = 0;
  for (let i = 0; i < n; i++) s += (a[i]! - ma) * (b[i]! - mb);
  return s / (n - 1);
}
export const sd = (a: readonly number[]) => Math.sqrt(cov(a, a));

/** Return sederhana; harga yang hilang dianggap tidak berubah (return 0). */
export function returns(prices: readonly (number | undefined)[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < prices.length; i++) {
    const a = prices[i - 1], b = prices[i];
    out.push(a != null && b != null && a > 0 ? b / a - 1 : 0);
  }
  return out;
}

/** Penurunan terbesar dari puncak ke lembah, dalam persen (≤ 0). */
export function maxDrawdown(nav: readonly number[]): number {
  let peak = -Infinity, worst = 0;
  for (const v of nav) {
    peak = Math.max(peak, v);
    worst = Math.min(worst, v / peak - 1);
  }
  return worst * 100;
}

export interface PositionInput {
  symbol: string;
  sector: string;
  /** Nilai pasar sekarang (Rp). */
  value: number;
  /** Biaya perolehan termasuk fee (Rp). */
  cost: number;
  ratios: Ratios | null;
  /** Harga tutup harian per epoch detik. */
  closes: ReadonlyMap<number, number>;
}

export interface EvalInput {
  positions: PositionInput[];
  cash: number;
  initialCash: number;
  /** Indeks simulasi harian [epoch detik, nilai], urut waktu. */
  index: readonly (readonly [number, number])[];
  /** Nilai Indeks simulasi sekarang; 1.000 = awal sesi. */
  indexNow: number | null;
}

export interface PositionEval extends PositionInput {
  /** Bobot terhadap total aset (termasuk kas). */
  weight: number;
  /** Bobot terhadap porsi saham saja. */
  stockWeight: number;
  pnlPct: number;
  beta: number | null;
  /** Volatilitas tahunan, persen. */
  volatility: number | null;
}

export interface Evaluation {
  positions: PositionEval[];
  total: number;
  invested: number;
  cash: number;
  cashWeight: number;
  /** Return total terhadap modal awal, persen. */
  returnPct: number;
  /** Return Indeks simulasi sejak awal sesi, persen. */
  benchmarkPct: number | null;
  hhi: number;
  effectiveN: number;
  largest: number;
  sectors: number;
  /** Tanggal back-cast (epoch detik), nilai portofolio dan indeks dengan basis 100. */
  dates: number[];
  nav: number[];
  market: number[];
  beta: number | null;
  volatility: number | null;
  stockVolatility: number | null;
  weightedVolatility: number | null;
  diversification: number | null;
  sharpe: number | null;
  drawdown: number | null;
  per: number | null;
  pbv: number | null;
  roe: number | null;
  dividendYield: number;
  derNonBank: number | null;
  /** Rata-rata tertimbang skor kualitas, 0–1. */
  quality: number | null;
  /** Porsi saham pada emiten yang merugi, 0–1. */
  lossShare: number;
}

export function evaluate(input: EvalInput): Evaluation {
  const invested = input.positions.reduce((s, p) => s + p.value, 0);
  const total = invested + input.cash;
  const window = input.index.slice(-(WINDOW + 1));
  const dates = window.map(([t]) => t);
  const rm = returns(window.map(([, v]) => v));
  const varM = cov(rm, rm);
  const enough = rm.length >= 2;

  const rets = input.positions.map((p) => returns(dates.map((t) => p.closes.get(t))));
  const positions: PositionEval[] = input.positions.map((p, i) => {
    const r = rets[i]!;
    return {
      ...p,
      weight: total > 0 ? p.value / total : 0,
      stockWeight: invested > 0 ? p.value / invested : 0,
      pnlPct: p.cost > 0 ? (p.value / p.cost - 1) * 100 : 0,
      beta: enough && varM > 0 ? cov(r, rm) / varM : null,
      volatility: enough ? sd(r) * Math.sqrt(TRADING_DAYS) * 100 : null,
    };
  });
  const series = (pick: (p: PositionEval) => number) =>
    rm.map((_, t) => positions.reduce((s, p, i) => s + pick(p) * rets[i]![t]!, 0));
  const rp = series((p) => p.weight);
  const rpStocks = series((p) => p.stockWeight);
  const grow = (rs: number[]) => rs.reduce<number[]>((acc, r) => [...acc, acc.at(-1)! * (1 + r)], [100]);
  const nav = grow(rp);
  const market = grow(rm);

  const annualVol = (rs: number[]) => (enough ? sd(rs) * Math.sqrt(TRADING_DAYS) * 100 : null);
  const volatility = annualVol(rp);
  const stockVolatility = annualVol(rpStocks);
  const weightedVolatility = enough && positions.length ? positions.reduce((s, p) => s + p.stockWeight * (p.volatility ?? 0), 0) : null;
  const hhi = positions.reduce((s, p) => s + p.stockWeight ** 2, 0);

  const withRatios = positions.filter((p) => p.ratios);
  const weighted = (pick: (r: Ratios) => number | null, among = withRatios) => {
    const used = among.filter((p) => pick(p.ratios!) != null);
    const w = used.reduce((s, p) => s + p.stockWeight, 0);
    return w > 0 ? used.reduce((s, p) => s + p.stockWeight * pick(p.ratios!)!, 0) / w : null;
  };
  const earningsYield = withRatios.reduce((s, p) => s + p.stockWeight * ((p.ratios!.earningsYield ?? 0) / 100), 0);
  const bookYield = withRatios.reduce((s, p) => s + p.stockWeight * (p.ratios!.bvps > 0 && p.ratios!.price > 0 ? p.ratios!.bvps / p.ratios!.price : 0), 0);

  return {
    positions: [...positions].sort((a, b) => b.value - a.value),
    total,
    invested,
    cash: input.cash,
    cashWeight: total > 0 ? (input.cash / total) * 100 : 100,
    returnPct: (total / input.initialCash - 1) * 100,
    benchmarkPct: input.indexNow != null ? (input.indexNow / 1000 - 1) * 100 : null,
    hhi,
    effectiveN: hhi > 0 ? 1 / hhi : 0,
    largest: positions.reduce((m, p) => Math.max(m, p.stockWeight), 0),
    sectors: new Set(positions.map((p) => p.sector)).size,
    dates,
    nav,
    market,
    beta: enough && varM > 0 ? positions.reduce((s, p) => s + p.weight * (p.beta ?? 0), 0) : null,
    volatility,
    stockVolatility,
    weightedVolatility,
    diversification: weightedVolatility != null && stockVolatility != null ? weightedVolatility - stockVolatility : null,
    sharpe: volatility ? (mean(rp) * TRADING_DAYS - RISK_FREE) / (volatility / 100) : null,
    drawdown: enough ? maxDrawdown(nav) : null,
    per: earningsYield > 0 ? 1 / earningsYield : null,
    pbv: bookYield > 0 ? 1 / bookYield : null,
    roe: weighted((r) => r.roe),
    dividendYield: withRatios.reduce((s, p) => s + p.stockWeight * (p.ratios!.dividendYield ?? 0), 0),
    derNonBank: weighted((r) => r.der, withRatios.filter((p) => !p.ratios!.bank)),
    quality: weighted((r) => r.score.points / r.score.max),
    lossShare: withRatios.filter((p) => p.ratios!.fin.netIncome < 0).reduce((s, p) => s + p.stockWeight, 0),
  };
}

// ----------------------------------------------------------- interpretasi --

const f = (n: number, d = 1) => new Intl.NumberFormat("id-ID", { minimumFractionDigits: d, maximumFractionDigits: d }).format(n).replace("-", "\u2212");

export function readPortfolio(e: Evaluation): string[] {
  if (!e.positions.length) return ["Portofolio masih 100% kas. Risiko pasarnya nol, tetapi tidak ada peluang imbal hasil."];
  const lines: string[] = [];
  lines.push(e.cashWeight > 60 ? `Kas masih ${f(e.cashWeight, 0)}% dari total aset: risiko pasar rendah, tetapi imbal hasil ikut terbatas (biaya peluang).`
    : e.cashWeight < 5 ? "Hampir seluruh dana sudah diinvestasikan, sehingga tidak ada cadangan kas untuk peluang atau penurunan pasar."
    : `Kas ${f(e.cashWeight, 0)}% memberi ruang gerak tanpa terlalu banyak dana menganggur.`);
  lines.push(`Konsentrasi: jumlah efektif ${f(e.effectiveN)} saham dari ${e.positions.length} posisi; posisi terbesar ${f(e.largest * 100, 0)}% dari porsi saham${e.largest > 0.4 ? " (terlalu dominan, risiko spesifik perusahaan tinggi)" : ""}. Portofolio mencakup ${e.sectors} sektor${e.sectors === 1 ? " saja, jadi tidak ada diversifikasi sektor" : ""}.`);
  if (e.beta != null && e.volatility != null) {
    lines.push(`Beta ${f(e.beta, 2)}: portofolio ${e.beta > 1.1 ? "lebih agresif dari Indeks simulasi (naik dan turun lebih besar)" : e.beta < 0.9 ? "lebih defensif dari Indeks simulasi (bergerak lebih kecil dari pasar)" : "bergerak searah dan sebesar pasar"}. Volatilitas tahunan ${f(e.volatility)}%.`);
  }
  if (e.diversification != null && e.diversification > 0.3) {
    lines.push(`Diversifikasi menurunkan volatilitas porsi saham ${f(e.diversification)} poin di bawah rata-rata volatilitas masing-masing saham: contoh nyata bahwa risiko portofolio lebih kecil daripada rata-rata risiko asetnya.`);
  }
  if (e.sharpe != null && e.drawdown != null) {
    lines.push(`Sharpe ${f(e.sharpe, 2)}: ${e.sharpe < 0 ? `imbal hasil back-cast lebih rendah dari bunga bebas risiko ${f(RISK_FREE * 100, 0)}%` : e.sharpe < 1 ? "imbal hasil per unit risiko masih kurang efisien" : "imbal hasil per unit risiko tergolong baik"}. Drawdown terdalam ${f(e.drawdown)}%.`);
  }
  if (e.per != null || e.pbv != null) {
    lines.push(`Valuasi gabungan: PER ${e.per == null ? "n/m" : `${f(e.per)}x`}, PBV ${e.pbv == null ? "n/m" : `${f(e.pbv, 2)}x`}, ROE tertimbang ${e.roe == null ? "n/m" : `${f(e.roe)}%`}. Bila PBV tinggi tetapi ROE rendah, portofolio membayar premi yang belum dibenarkan oleh profitabilitas.`);
  }
  if (e.lossShare > 0) lines.push(`${f(e.lossShare * 100, 0)}% porsi saham ada pada perusahaan yang merugi. PER portofolio tidak sepenuhnya mencerminkan hal ini, jadi tinjau tiap emiten.`);
  if (e.benchmarkPct != null) {
    const gap = e.returnPct - e.benchmarkPct;
    lines.push(`Return ${gap >= 0 ? "di atas" : "di bawah"} Indeks simulasi sebesar ${f(Math.abs(gap), 2)} poin. Pertanyaan evaluasi: apakah selisih ini berasal dari pemilihan saham, risiko (beta) yang lebih tinggi, atau kebetulan?`);
  }
  lines.push(`Catatan: beta, volatilitas, Sharpe, dan drawdown memakai back-cast, yaitu bobot saat ini diterapkan pada ${WINDOW} hari data simulasi terakhir, bukan riwayat transaksi sebenarnya.`);
  return lines;
}

// ------------------------------------------------------------------- CSV --

const q = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
const n2 = (v: number | null) => (v == null ? "" : v.toFixed(2));

/** Laporan evaluasi sebagai CSV (dibuka Excel dengan BOM UTF-8). */
export function evaluationCsv(e: Evaluation, meta: { name: string; nim: string; session: string; createdAt: string }): string {
  const rows: (string | number)[][] = [
    ["Laporan evaluasi portofolio SIMSAHAM"],
    ["Nama", meta.name], ["NIM", meta.nim], ["Sesi", meta.session], ["Dibuat", meta.createdAt],
    ["Data fundamental", "Ilustrasi untuk belajar, bukan laporan resmi emiten"],
    [],
    ["Metrik", "Nilai"],
    ["Total aset (Rp)", Math.round(e.total)],
    ["Kas (Rp)", Math.round(e.cash)],
    ["Return total (%)", n2(e.returnPct)],
    ["Return Indeks simulasi (%)", n2(e.benchmarkPct)],
    ["Jumlah efektif saham", n2(e.effectiveN)],
    ["Beta", n2(e.beta)],
    ["Volatilitas tahunan (%)", n2(e.volatility)],
    ["Sharpe", n2(e.sharpe)],
    ["Max drawdown (%)", n2(e.drawdown)],
    ["Manfaat diversifikasi (poin)", n2(e.diversification)],
    ["PER portofolio", n2(e.per)],
    ["PBV portofolio", n2(e.pbv)],
    ["ROE tertimbang (%)", n2(e.roe)],
    ["Dividend yield (%)", n2(e.dividendYield)],
    [],
    ["Saham", "Bobot (%)", "Nilai (Rp)", "L/R (%)", "PER", "PBV", "ROE (%)", "DER", "Beta", "Vol tahunan (%)"],
    ...e.positions.map((p) => [
      p.symbol, n2(p.weight * 100), Math.round(p.value), n2(p.pnlPct),
      n2(p.ratios?.per ?? null), n2(p.ratios?.pbv ?? null), n2(p.ratios?.roe ?? null), n2(p.ratios?.der ?? null),
      n2(p.beta), n2(p.volatility),
    ]),
  ];
  return "\uFEFF" + rows.map((r) => r.map(q).join(",")).join("\r\n");
}
