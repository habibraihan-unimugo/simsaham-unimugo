import { dayProgress, MINUTES_PER_DAY } from './clock.js';
import { Rng } from './rng.js';

export interface StockState {
  symbol: string;
  /** Harga resmi terakhir (sudah dibulatkan ke fraksi). */
  price: number;
  prevClose: number;
  volatility: number;
  avgVolume: number;
}

export interface StockTick {
  s: string;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

const SUB_STEPS = 12;
const TRADING_DAYS = 252;
const MIN_PRICE = 50;

/** Fraksi harga BEI. Harus sama dengan private.tick_size() di database. */
export function tickSize(price: number): number {
  return price < 200 ? 1 : price < 500 ? 2 : price < 2000 ? 5 : price < 5000 ? 10 : 25;
}

const roundToTick = (p: number) => {
  const size = tickSize(p);
  return Math.max(MIN_PRICE, Math.round(p / size) * size);
};

/** Batas auto rejection harian: atas 35/25/20 % menurut harga, bawah 15 %. */
export function dailyLimits(prevClose: number): { min: number; max: number } {
  const up = prevClose <= 200 ? 0.35 : prevClose <= 5000 ? 0.25 : 0.2;
  const maxRaw = prevClose * (1 + up);
  const minRaw = prevClose * 0.85;
  return {
    max: Math.floor(maxRaw / tickSize(maxRaw)) * tickSize(maxRaw),
    min: Math.max(MIN_PRICE, Math.ceil(minRaw / tickSize(minRaw)) * tickSize(minRaw)),
  };
}

/** Ramai saat pembukaan dan penutupan, sepi di tengah hari; rata-rata sekitar 1. */
const intradayShape = (progress: number) => 0.7 + 3.6 * (progress - 0.5) ** 2;

/**
 * Satu tick (satu menit pasar) untuk seluruh saham sesi, dengan Geometric Brownian Motion
 * berfaktor pasar bersama sehingga saham cenderung bergerak searah seperti pasar nyata.
 *
 * Fungsi murni dari (seed, seq, state). Transaksi mahasiswa sengaja BUKAN masukan.
 */
export function generateTick(input: {
  seed: string;
  seq: number;
  bucket: number;
  newDay: boolean;
  stocks: readonly StockState[];
  latent: Readonly<Record<string, number>>;
}): { ticks: StockTick[]; latent: Record<string, number> } {
  const { seed, seq, bucket, newDay, stocks } = input;
  const dt = 1 / (TRADING_DAYS * MINUTES_PER_DAY * SUB_STEPS);
  const shape = intradayShape(dayProgress(bucket));

  const marketRng = new Rng(seed, seq, 'MARKET');
  const marketMoves = Array.from({ length: SUB_STEPS }, () => marketRng.normal());
  const marketGap = marketRng.normal();

  const latent: Record<string, number> = {};
  const ticks = stocks.map((stock): StockTick => {
    // Karakter saham selama satu run: arah jangka panjang dan korelasi dengan pasar.
    const traits = new Rng(seed, 'TRAITS', stock.symbol);
    const drift = 0.06 + 0.3 * traits.normal();
    const rho = 0.35 + 0.35 * traits.next();
    const own = Math.sqrt(1 - rho * rho);

    const rng = new Rng(seed, seq, stock.symbol);
    const { min, max } = dailyLimits(newDay ? stock.price : stock.prevClose);
    const clamp = (p: number) => Math.min(max, Math.max(min, p));

    let raw = input.latent[stock.symbol] ?? stock.price;
    let open = stock.price;
    if (newDay) {
      const overnight = 0.4 * stock.volatility * Math.sqrt(1 / TRADING_DAYS);
      raw = clamp(raw * Math.exp(overnight * (rho * marketGap + own * rng.normal())));
      open = clamp(roundToTick(raw));
    }

    let high = open;
    let low = open;
    let close = open;
    const start = raw;
    const sigma = stock.volatility * Math.sqrt(shape);
    // Kejutan berita: rata-rata sekali per beberapa hari bursa per saham.
    const newsStep = rng.next() < 1 / 1500 ? Math.floor(rng.next() * SUB_STEPS) : -1;
    for (let i = 0; i < SUB_STEPS; i++) {
      const z = rho * marketMoves[i]! + own * rng.normal();
      let move = (drift - sigma ** 2 / 2) * dt + sigma * Math.sqrt(dt) * z;
      if (i === newsStep) move += (rng.next() < 0.5 ? -1 : 1) * (0.008 + 0.017 * rng.next());
      raw = clamp(raw * Math.exp(move));
      close = clamp(roundToTick(raw));
      high = Math.max(high, close);
      low = Math.min(low, close);
    }
    latent[stock.symbol] = raw;

    // Volume pasar: pola intraday, acak log-normal, naik saat harga bergerak tajam.
    const surprise = Math.abs(Math.log(raw / start)) / (stock.volatility * Math.sqrt(dt * SUB_STEPS));
    const shares =
      (stock.avgVolume / MINUTES_PER_DAY) * shape * Math.exp(0.5 * rng.normal() - 0.125) * (0.6 + 0.5 * Math.min(surprise, 8));
    return { s: stock.symbol, o: open, h: high, l: low, c: close, v: Math.max(1, Math.round(shares / 100)) * 100 };
  });

  return { ticks, latent };
}
