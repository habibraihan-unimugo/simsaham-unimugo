import type { Financials } from "./fundamental-data.ts";

/**
 * Rasio fundamental dari data tahunan (tetap) dan harga simulasi (bergerak).
 * Semua fungsi murni; tidak ada yang dihitung bila penyebutnya nol atau tidak bermakna (null = n/m).
 */

export type Rating = "good" | "mid" | "bad" | "na";
export interface Rated { rating: Rating; label: string }

export interface Score { points: number; max: number; items: { label: string; ok: boolean }[] }

export interface Ratios {
  fin: Financials;
  bank: boolean;
  price: number;
  liabilities: number;
  /** Rp per lembar. */
  eps: number;
  bvps: number;
  /** Rp miliar. */
  marketCap: number;
  per: number | null;
  pbv: number | null;
  roe: number | null;
  roa: number | null;
  npm: number | null;
  der: number | null;
  currentRatio: number | null;
  dividendYield: number | null;
  payout: number | null;
  earningsYield: number | null;
  assetTurnover: number | null;
  equityMultiplier: number | null;
  growth: number | null;
  peg: number | null;
  score: Score;
}

const div = (a: number, b: number) => (b > 0 ? a / b : null);

export function ratios(fin: Financials, price: number): Ratios | null {
  if (!(fin.shares > 0)) return null;
  const p = price > 0 ? price : 0;
  const eps = (fin.netIncome * 1000) / fin.shares;
  const bvps = (fin.equity * 1000) / fin.shares;
  const liabilities = fin.assets - fin.equity;
  const pct = (v: number | null) => (v == null ? null : v * 100);
  const per = p > 0 && eps > 0 ? p / eps : null;
  const growth = fin.netIncomePrev != null && fin.netIncomePrev > 0 ? (fin.netIncome / fin.netIncomePrev - 1) * 100 : null;
  const r: Omit<Ratios, "score"> = {
    fin,
    bank: fin.bank,
    price: p,
    liabilities,
    eps,
    bvps,
    marketCap: (p * fin.shares) / 1000,
    per,
    pbv: p > 0 && bvps > 0 ? p / bvps : null,
    roe: pct(div(fin.netIncome, fin.equity)),
    roa: pct(div(fin.netIncome, fin.assets)),
    npm: pct(div(fin.netIncome, fin.revenue)),
    der: div(liabilities, fin.equity),
    currentRatio: fin.bank || fin.currentAssets == null || fin.currentLiabilities == null ? null : div(fin.currentAssets, fin.currentLiabilities),
    dividendYield: p > 0 && fin.dps > 0 ? (fin.dps / p) * 100 : null,
    payout: eps > 0 && fin.dps > 0 ? (fin.dps / eps) * 100 : null,
    earningsYield: p > 0 ? (eps / p) * 100 : null,
    assetTurnover: div(fin.revenue, fin.assets),
    equityMultiplier: div(fin.assets, fin.equity),
    growth,
    peg: per != null && growth != null && growth > 0 ? per / growth : null,
  };
  return { ...r, score: score(r) };
}

const rate = (rating: Rating, label: string): Rated => ({ rating, label });

/** Ambang pedoman umum yang dipakai simulasi; tiap sektor sebenarnya berbeda. */
export const RATE = {
  per: (v: number | null) => v == null ? rate("na", "n/m") : v < 10 ? rate("good", "Murah relatif") : v <= 20 ? rate("mid", "Wajar") : rate("bad", "Mahal relatif"),
  pbv: (v: number | null) => v == null ? rate("na", "n/m") : v < 1 ? rate("good", "Di bawah buku") : v <= 3 ? rate("mid", "Wajar") : rate("bad", "Premium tinggi"),
  roe: (v: number | null) => v == null ? rate("na", "n/m") : v >= 15 ? rate("good", "Tinggi") : v >= 8 ? rate("mid", "Sedang") : rate("bad", "Rendah"),
  roa: (v: number | null, bank: boolean) => v == null ? rate("na", "n/m")
    : bank ? (v >= 2 ? rate("good", "Tinggi") : v >= 1 ? rate("mid", "Sedang") : rate("bad", "Rendah"))
    : v >= 5 ? rate("good", "Tinggi") : v >= 2 ? rate("mid", "Sedang") : rate("bad", "Rendah"),
  npm: (v: number | null) => v == null ? rate("na", "n/m") : v >= 10 ? rate("good", "Tebal") : v >= 5 ? rate("mid", "Sedang") : rate("bad", "Tipis"),
  der: (v: number | null, bank: boolean) => v == null ? rate("bad", "Ekuitas ≤ 0")
    : bank ? (v <= 8 ? rate("good", "Wajar untuk bank") : v <= 11 ? rate("mid", "Tinggi") : rate("bad", "Sangat tinggi"))
    : v <= 1 ? rate("good", "Konservatif") : v <= 2 ? rate("mid", "Moderat") : rate("bad", "Tinggi"),
  currentRatio: (v: number | null) => v == null ? rate("na", "Tidak berlaku") : v >= 1.5 ? rate("good", "Likuid") : v >= 1 ? rate("mid", "Cukup") : rate("bad", "Ketat"),
  dividendYield: (v: number | null) => v == null ? rate("na", "Tidak bayar") : v >= 3 ? rate("good", "Menarik") : rate("mid", "Kecil"),
  eps: (v: number) => v > 0 ? rate("good", "Laba") : rate("bad", "Rugi"),
  bvps: (v: number) => v > 0 ? rate("good", "Positif") : rate("bad", "Negatif"),
  earningsYield: (v: number | null) => v == null ? rate("na", "n/m") : v > 0 ? rate("mid", "Laba ÷ harga") : rate("bad", "Rugi"),
  growth: (v: number | null) => v == null ? rate("na", "n/m") : v >= 10 ? rate("good", "Tumbuh") : v >= 0 ? rate("mid", "Stagnan") : rate("bad", "Turun"),
};

function score(r: Omit<Ratios, "score">): Score {
  const items = [
    { label: "Laba bersih positif", ok: r.fin.netIncome > 0 },
    { label: "ROE ≥ 15%", ok: r.roe != null && r.roe >= 15 },
    { label: "NPM ≥ 10%", ok: r.npm != null && r.npm >= 10 },
    { label: "DER tidak berisiko", ok: RATE.der(r.der, r.bank).rating !== "bad" },
    ...(r.bank ? [] : [{ label: "Current ratio ≥ 1", ok: r.currentRatio != null && r.currentRatio >= 1 }]),
  ];
  return { points: items.filter((i) => i.ok).length, max: items.length, items };
}

export const scoreRating = (s: Score): Rating =>
  s.points >= s.max - 1 ? "good" : s.points >= Math.ceil(s.max / 2) ? "mid" : "bad";

export function median(values: (number | null)[]): number | null {
  const a = values.filter((v): v is number => v != null && Number.isFinite(v)).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m]! : (a[m - 1]! + a[m]!) / 2;
}

export interface Medians { count: number; per: number | null; pbv: number | null; roe: number | null; npm: number | null; der: number | null; currentRatio: number | null; dividendYield: number | null }

/** Median kelompok bank atau non-bank, dari saham yang ada di sesi. */
export function groupMedians(all: Ratios[], bank: boolean): Medians {
  const rs = all.filter((r) => r.bank === bank && r.price > 0);
  const m = (k: keyof Medians) => median(rs.map((r) => r[k as keyof Ratios] as number | null));
  return { count: rs.length, per: m("per"), pbv: m("pbv"), roe: m("roe"), npm: m("npm"), der: m("der"), currentRatio: m("currentRatio"), dividendYield: m("dividendYield") };
}

export const PRESETS = {
  all: { label: "Semua", test: () => true },
  value: { label: "Value (PER < 12 dan PBV < 1,5)", test: (r: Ratios) => r.per != null && r.per < 12 && r.pbv != null && r.pbv < 1.5 },
  quality: {
    label: "Kualitas (ROE ≥ 15%, NPM ≥ 10%, DER konservatif)",
    test: (r: Ratios) => r.roe != null && r.roe >= 15 && r.npm != null && r.npm >= 10 && r.der != null && (r.bank ? r.der <= 8 : r.der <= 1),
  },
  dividend: { label: "Dividen (DY ≥ 3%)", test: (r: Ratios) => r.dividendYield != null && r.dividendYield >= 3 },
  warning: {
    label: "Waspada (rugi, ekuitas negatif, likuiditas ketat, DER tinggi)",
    test: (r: Ratios) => r.fin.netIncome < 0 || r.fin.equity <= 0
      || (!r.bank && r.currentRatio != null && r.currentRatio < 1) || (!r.bank && r.der != null && r.der > 2),
  },
} as const;
export type Preset = keyof typeof PRESETS;

// ------------------------------------------------------------- nilai wajar --

export interface Assumptions {
  /** PER target (x). */
  per: number;
  /** PBV target (x). */
  pbv: number;
  /** Required return r, desimal (0,12 = 12%). */
  r: number;
  /** Pertumbuhan dividen g, desimal. */
  g: number;
}

export interface Method { name: string; formula: string; value: number | null; reason: string }

export interface Valuation {
  methods: Method[];
  /** Rata-rata metode yang dapat dihitung. */
  fair: number | null;
  /** (nilai wajar − harga) ÷ nilai wajar, dalam persen. */
  marginOfSafety: number | null;
  warnings: string[];
}

const f = (n: number, d = 2) => new Intl.NumberFormat("id-ID", { minimumFractionDigits: d, maximumFractionDigits: d }).format(n).replace("-", "\u2212");
const rp = (n: number) => `${n < 0 ? "\u2212" : ""}Rp${new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 }).format(Math.abs(n))}`;
const money = (miliar: number) => {
  const a = Math.abs(miliar);
  return `${miliar < 0 ? "\u2212" : ""}Rp${a >= 1000 ? `${f(a / 1000, 1)} T` : `${f(a, 0)} M`}`;
};
/** Angka desimal gaya Indonesia dengan tanda minus tipografis. */
export const fixed = f;
/** Uang dalam Rp miliar, diringkas menjadi "Rp1,2 T" atau "Rp850 M". */
export const formatMoney = money;

/** Nilai awal asumsi: median kelompok, dibulatkan agar mudah diubah. */
export function defaultAssumptions(m: Medians): Assumptions {
  return {
    per: m.per != null ? Math.round(m.per * 2) / 2 : 10,
    pbv: m.pbv != null ? Math.round(m.pbv * 10) / 10 : 1,
    r: 0.12,
    g: 0.05,
  };
}

export function valuation(r: Ratios, a: Assumptions): Valuation {
  const { eps, bvps } = r;
  const dps = r.fin.dps;
  const methods: Method[] = [
    { name: "PER wajar", formula: `EPS ${rp(eps)} × PER target ${f(a.per, 1)}x`, value: eps > 0 && a.per > 0 ? eps * a.per : null, reason: "EPS ≤ 0, tidak dapat dihitung" },
    { name: "PBV wajar", formula: `BVPS ${rp(bvps)} × PBV target ${f(a.pbv)}x`, value: bvps > 0 && a.pbv > 0 ? bvps * a.pbv : null, reason: "BVPS ≤ 0, tidak dapat dihitung" },
    { name: "Graham number", formula: "√(22,5 × EPS × BVPS)", value: eps > 0 && bvps > 0 ? Math.sqrt(22.5 * eps * bvps) : null, reason: "Butuh EPS dan BVPS positif" },
    {
      name: "Gordon growth (DDM)",
      formula: `DPS ${rp(dps)} × (1 + ${f(a.g * 100, 1)}%) ÷ (${f(a.r * 100, 1)}% − ${f(a.g * 100, 1)}%)`,
      value: dps > 0 && a.r > a.g ? (dps * (1 + a.g)) / (a.r - a.g) : null,
      reason: dps > 0 ? "Syarat r > g tidak terpenuhi" : "Tidak membayar dividen",
    },
  ];
  const values = methods.map((m) => m.value).filter((v): v is number => v != null);
  const fair = values.length ? values.reduce((s, v) => s + v, 0) / values.length : null;
  const warnings: string[] = [];
  if (dps > 0 && a.r > a.g && a.r - a.g < 0.03) warnings.push("r − g sangat kecil, sehingga hasil DDM sangat sensitif terhadap asumsi.");
  if (values.length > 1 && Math.max(...values) / Math.min(...values) > 2) warnings.push("Rentang antarmetode lebar (lebih dari 2x): hasil sangat bergantung pada asumsi.");
  return { methods, fair, marginOfSafety: fair != null && r.price > 0 ? ((fair - r.price) / fair) * 100 : null, warnings };
}

export const verdict = (mos: number): { rating: Rating; text: string } =>
  mos >= 20 ? { rating: "good", text: "harga jauh di bawah nilai wajar menurut asumsi ini (diskon besar)." }
  : mos >= -10 ? { rating: "mid", text: "harga mendekati nilai wajar menurut asumsi ini." }
  : { rating: "bad", text: "harga di atas nilai wajar menurut asumsi ini (relatif mahal)." };

// --------------------------------------------------------- interpretasi --

/** Kalimat interpretasi otomatis untuk satu saham, dibandingkan dengan median kelompoknya. */
export function readFundamentals(r: Ratios, m: Medians, watchBoard: boolean): string[] {
  const lines: string[] = [];
  const fin = r.fin;
  const group = r.bank ? "bank" : "non-bank";
  if (watchBoard) lines.push("Saham ini berada di papan pemantauan khusus, yang biasanya berkaitan dengan kondisi keuangan atau likuiditas yang bermasalah. Baca fundamentalnya dengan ekstra hati-hati.");
  if (fin.netIncome < 0) {
    lines.push(`Perusahaan mencatat rugi (EPS ${rp(r.eps)}), sehingga PER tidak dapat dihitung, dan ROE serta NPM yang negatif tidak bisa dipakai untuk membandingkan valuasi.`);
  } else {
    const growth = r.growth == null ? "Pertumbuhan laba tidak dapat dihitung."
      : `Laba ${r.growth >= 0 ? "tumbuh" : "turun"} ${f(Math.abs(r.growth), 1)}% dari tahun lalu${r.peg != null ? `, PEG ${f(r.peg)} (${r.peg < 1 ? "murah" : "tidak murah"} relatif terhadap pertumbuhan).` : "."}`;
    lines.push(`Laba bersih ${money(fin.netIncome)} menghasilkan EPS ${rp(r.eps)}. ${growth}`);
  }
  if (fin.equity <= 0) {
    lines.push("Ekuitas negatif (liabilitas melebihi aset): PBV, ROE, dan DER kehilangan makna, dan ini tanda bahaya solvabilitas.");
  } else if (r.roe != null) {
    const driver = r.bank ? `leverage (pengganda ekuitas ${f(r.equityMultiplier ?? 0, 1)}x) yang memang melekat pada bisnis bank`
      : (r.npm ?? 0) >= 15 ? "margin laba yang tebal"
      : (r.assetTurnover ?? 0) >= 1 ? `perputaran aset yang cepat (${f(r.assetTurnover ?? 0)}x)`
      : (r.equityMultiplier ?? 0) >= 3 ? `penggunaan utang (pengganda ekuitas ${f(r.equityMultiplier ?? 0, 1)}x)`
      : "kombinasi margin, perputaran aset, dan utang";
    lines.push(`ROE ${f(r.roe, 1)}% (${RATE.roe(r.roe).label.toLowerCase()}), terutama didorong oleh ${driver}. Lihat DuPont.`);
  }
  if (r.per != null) {
    const d = m.per ? (r.per / m.per - 1) * 100 : null;
    lines.push(`PER ${f(r.per, 1)}x${d != null ? ` dibanding median ${group} ${f(m.per!, 1)}x: ${d >= 0 ? "lebih mahal" : "lebih murah"} ${f(Math.abs(d), 0)}%` : ""}. Perbedaan PER sebaiknya dijelaskan oleh pertumbuhan dan kualitas laba.`);
  }
  if (r.pbv != null && r.roe != null && r.per != null) {
    const note = r.pbv < 1 ? " PBV di bawah 1 berarti pasar menilai aset lebih rendah dari nilai bukunya." : r.pbv > 3 ? " PBV tinggi hanya sehat bila ROE juga tinggi dan bertahan." : "";
    lines.push(`PBV ${f(r.pbv)}x sesuai dengan PBV = ROE × PER (${f(r.roe, 1)}% × ${f(r.per, 1)} = ${f((r.roe / 100) * r.per)}x).${note}`);
  }
  if (r.der != null) {
    lines.push(`DER ${f(r.der)}x (${RATE.der(r.der, r.bank).label.toLowerCase()}). ${r.bank
      ? "Pada bank, liabilitas utamanya dana pihak ketiga, sehingga DER tinggi adalah hal wajar."
      : "Semakin tinggi DER, semakin besar beban bunga dan risiko saat laba turun."}`);
  }
  if (r.currentRatio != null) {
    lines.push(`Current ratio ${f(r.currentRatio)}x: ${r.currentRatio < 1 ? "aset lancar tidak cukup menutup liabilitas lancar (risiko likuiditas)."
      : r.currentRatio < 1.5 ? "cukup untuk menutup kewajiban jangka pendek." : "likuiditas jangka pendek longgar."}`);
  }
  lines.push(r.dividendYield != null
    ? `Dividen ${rp(fin.dps)} per saham: yield ${f(r.dividendYield)}%${r.payout != null ? `, payout ${f(r.payout, 0)}% dari laba.` : "."}`
    : "Tidak ada dividen pada data ini.");
  return lines;
}
