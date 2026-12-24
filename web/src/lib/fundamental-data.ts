/**
 * Data laporan keuangan ILUSTRASI untuk belajar analisis fundamental.
 * Angkanya dibuat mendekati skala dan karakter tiap emiten, tetapi BUKAN laporan resmi
 * dan tidak boleh dikutip sebagai data emiten. Harga yang dipakai rasio adalah harga simulasi.
 *
 * Satuan: uang dalam Rp miliar, saham beredar dalam juta lembar, dividen dalam Rp per lembar.
 * Total liabilitas = total aset − ekuitas.
 */
export interface Financials {
  /** Bank: DER tinggi wajar dan current ratio tidak berlaku. */
  bank: boolean;
  revenue: number;
  netIncome: number;
  netIncomePrev: number | null;
  equity: number;
  assets: number;
  currentAssets: number | null;
  currentLiabilities: number | null;
  shares: number;
  dps: number;
}

export const FUNDAMENTAL_SOURCE = "Data ilustrasi untuk belajar, bukan laporan keuangan resmi emiten.";

type Row = [revenue: number, netIncome: number, netIncomePrev: number | null, equity: number, assets: number,
  currentAssets: number | null, currentLiabilities: number | null, shares: number, dps: number];

const BANK: Record<string, Row> = {
  BBCA: [105000, 54000, 48000, 230000, 1400000, null, null, 123275, 270],
  BBRI: [190000, 54000, 60000, 300000, 2000000, null, null, 151560, 230],
  BMRI: [140000, 56000, 55000, 270000, 2200000, null, null, 93333, 330],
  BBNI: [70000, 21000, 20900, 160000, 1100000, null, null, 37297, 280],
  BRIS: [20000, 7000, 5700, 35000, 380000, null, null, 46130, 30],
};

const NON_BANK: Record<string, Row> = {
  TLKM: [150000, 22000, 24000, 150000, 290000, 40000, 60000, 99062, 150],
  ASII: [330000, 34000, 33000, 240000, 460000, 150000, 110000, 40484, 450],
  UNTR: [130000, 20000, 23000, 100000, 140000, 70000, 30000, 3730, 2500],
  ICBP: [70000, 7000, 6000, 60000, 120000, 40000, 25000, 11662, 300],
  INDF: [115000, 8500, 7600, 95000, 200000, 75000, 50000, 8780, 270],
  UNVR: [35000, 3400, 4800, 3000, 16000, 7000, 11000, 38150, 90],
  MYOR: [38000, 2400, 2600, 17000, 25000, 15000, 7000, 22360, 30],
  CPIN: [65000, 3700, 2300, 35000, 45000, 25000, 8000, 16398, 110],
  AMRT: [110000, 3400, 3000, 18000, 40000, 22000, 20000, 41500, 20],
  MAPI: [40000, 2200, 1700, 12000, 30000, 16000, 13000, 16600, 15],
  KLBF: [35000, 3200, 3000, 24000, 29000, 18000, 4500, 46875, 40],
  SIDO: [4000, 1000, 950, 3500, 4200, 2500, 700, 30000, 30],
  HEAL: [6000, 600, 500, 5500, 8000, 1500, 1500, 14900, 5],
  ADRO: [90000, 15000, 25000, 100000, 140000, 50000, 20000, 30760, 150],
  PTBA: [38000, 5000, 6300, 21000, 38000, 15000, 10000, 11520, 220],
  PGAS: [58000, 5000, 4300, 55000, 110000, 35000, 20000, 24241, 120],
  ANTM: [70000, 3500, 3800, 40000, 55000, 18000, 12000, 24031, 60],
  MDKA: [30000, -600, -300, 30000, 75000, 15000, 18000, 24450, 0],
  NCKL: [40000, 6000, 5000, 30000, 50000, 15000, 14000, 63100, 30],
  SMGR: [38000, 1000, 2200, 48000, 80000, 18000, 16000, 6751, 40],
  KRAS: [15000, -1500, -1000, 2000, 25000, 10000, 14000, 19350, 0],
  PGEO: [4500, 2000, 1800, 24000, 38000, 6000, 3000, 41400, 25],
  JSMR: [20000, 3000, 2500, 30000, 120000, 12000, 18000, 7257, 120],
  WIKA: [15000, -2500, -1200, 8000, 60000, 30000, 35000, 8970, 0],
  WSKT: [10000, -5000, -4000, -3000, 85000, 25000, 45000, 33000, 0],
  BSDE: [12000, 1500, 2800, 38000, 65000, 30000, 9000, 21170, 0],
  CTRA: [12000, 1500, 1400, 21000, 45000, 25000, 8000, 18530, 10],
  GOTO: [16000, -2000, -5000, 40000, 50000, 25000, 9000, 1150000, 0],
  BUKA: [3500, -500, -1000, 24000, 27000, 22000, 2500, 103000, 0],
  MINA: [150, -10, -8, 400, 700, 200, 250, 3000, 0],
};

const build = (bank: boolean, [revenue, netIncome, netIncomePrev, equity, assets, currentAssets, currentLiabilities, shares, dps]: Row): Financials =>
  ({ bank, revenue, netIncome, netIncomePrev, equity, assets, currentAssets, currentLiabilities, shares, dps });

export const FINANCIALS: Readonly<Record<string, Financials>> = Object.freeze({
  ...Object.fromEntries(Object.entries(BANK).map(([s, r]) => [s, build(true, r)])),
  ...Object.fromEntries(Object.entries(NON_BANK).map(([s, r]) => [s, build(false, r)])),
});
