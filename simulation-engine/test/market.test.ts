import { describe, expect, it } from 'vitest';
import { dayProgress, isNewDay, MINUTES_PER_DAY, minutesOn, nextBucket } from '../src/market/clock.js';
import { dailyLimits, generateTick, tickSize, type StockState } from '../src/market/generator.js';

const wib = (s: string) => Date.parse(`${s}+07:00`);

describe('jam pasar', () => {
  it('melompati istirahat siang, malam, dan akhir pekan', () => {
    expect(nextBucket(wib('2027-01-04T09:00'))).toBe(wib('2027-01-04T09:00'));
    expect(nextBucket(wib('2027-01-04T12:00'))).toBe(wib('2027-01-04T13:30'));
    expect(nextBucket(wib('2027-01-04T16:00'))).toBe(wib('2027-01-05T09:00'));
    expect(nextBucket(wib('2027-01-08T16:00'))).toBe(wib('2027-01-11T09:00')); // Jumat -> Senin
  });
  const minutes = (day: string, next: string) => {
    let t = wib(`${day}T09:00`);
    let n = 0;
    for (let b = nextBucket(t); b < wib(`${next}T00:00`); b = nextBucket(t)) (t = b + 60_000), n++;
    return n;
  };
  it('Senin-Kamis 330 menit, Jumat 270 menit', () => {
    expect(minutes('2027-01-04', '2027-01-05')).toBe(330);
    expect(minutes('2027-01-08', '2027-01-09')).toBe(270);
    expect(MINUTES_PER_DAY).toBe(330);
    expect([0, 1, 4, 5, 6].map(minutesOn)).toEqual([0, 330, 330, 270, 0]);
  });
  it('istirahat Jumat 11.30-14.00', () => {
    expect(nextBucket(wib('2027-01-08T11:29'))).toBe(wib('2027-01-08T11:29'));
    expect(nextBucket(wib('2027-01-08T11:30'))).toBe(wib('2027-01-08T14:00'));
    expect(nextBucket(wib('2027-01-07T11:30'))).toBe(wib('2027-01-07T11:30')); // Kamis tetap buka
  });
  it('kemajuan hari mengikuti jadwal hari itu', () => {
    expect(dayProgress(wib('2027-01-08T09:00'))).toBe(0);
    expect(dayProgress(wib('2027-01-08T14:00'))).toBeCloseTo(150 / 270);
    expect(dayProgress(wib('2027-01-04T13:30'))).toBeCloseTo(180 / 330);
  });
});

/** Menjalankan pasar selama n tick, boleh "di-restart" (state lewat JSON) di titik tertentu. */
function run(seed: string, n: number, restartAt = -1) {
  let stocks: StockState[] = [
    { symbol: 'BBCA', price: 8500, prevClose: 8500, volatility: 0.22, avgVolume: 9e7 },
    { symbol: 'GOTO', price: 60, prevClose: 60, volatility: 0.55, avgVolume: 2.5e9 },
    { symbol: 'KLBF', price: 1400, prevClose: 1400, volatility: 0.31, avgVolume: 4e7 },
  ];
  let latent: Record<string, number> = {};
  let sim = wib('2027-01-04T09:00');
  const out = [];
  for (let seq = 1; seq <= n; seq++) {
    if (seq === restartAt) ({ stocks, latent, sim } = JSON.parse(JSON.stringify({ stocks, latent, sim })));
    const bucket = nextBucket(sim);
    const newDay = isNewDay(bucket, sim);
    const r = generateTick({ seed, seq, bucket, newDay, stocks, latent });
    stocks = stocks.map((s, i) => ({ ...s, price: r.ticks[i]!.c, prevClose: newDay ? s.price : s.prevClose }));
    latent = r.latent;
    sim = bucket + 60_000;
    out.push({ seq, newDay, prevClose: stocks.map((s) => s.prevClose), ticks: r.ticks });
  }
  return out;
}

describe('generator harga', () => {
  it('menghasilkan rangkaian identik setelah restart, dan berbeda untuk seed berbeda', () => {
    const a = run('seed-a', 700);
    expect(run('seed-a', 700, 333)).toEqual(a);
    expect(run('seed-b', 700)).not.toEqual(a);
  });

  it('OHLC valid, sesuai fraksi, kontinu, dan di dalam batas harian selama 60 hari bursa', () => {
    const series = run('panjang', 330 * 60);
    let prev: number[] | null = null;
    for (const { ticks, newDay, prevClose } of series) {
      ticks.forEach((t, i) => {
        expect(t.l <= Math.min(t.o, t.c) && t.h >= Math.max(t.o, t.c)).toBe(true);
        for (const p of [t.o, t.h, t.l, t.c]) if (p % tickSize(p) !== 0) throw new Error(`fraksi salah ${p}`);
        const { min, max } = dailyLimits(prevClose[i]!);
        if (t.l < min || t.h > max) throw new Error(`di luar batas harian ${JSON.stringify(t)}`);
        if (prev && !newDay && t.o !== prev[i]) throw new Error('harga buka tidak menyambung');
        if (t.v <= 0 || t.v % 100 !== 0) throw new Error('volume tidak valid');
      });
      prev = ticks.map((t) => t.c);
    }
  });

  it('volatilitas hasil simulasi mendekati parameter saham', () => {
    const days = 200;
    const s = run('vol', 330 * days);
    // Harga tutup = tick terakhir sebelum hari baru (Jumat lebih pendek dari hari lain).
    const closes = s.filter((_, i) => s[i + 1]?.newDay).map((t) => t.ticks[2]!.c);
    const r = closes.slice(1).map((c, i) => Math.log(c / closes[i]!));
    const mean = r.reduce((a, b) => a + b, 0) / r.length;
    const annual = Math.sqrt((r.reduce((a, b) => a + (b - mean) ** 2, 0) / r.length) * 252);
    expect(annual).toBeGreaterThan(0.31 * 0.75);
    expect(annual).toBeLessThan(0.31 * 1.5);
  });
});
