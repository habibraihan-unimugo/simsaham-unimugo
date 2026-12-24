// Jalankan: npm --prefix web test  (Node 24 menjalankan TypeScript langsung)
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { adx, bollinger, candlePattern, crosses, ema, rsi, sma, technicals } from "./indicators.ts";
import type { Candle } from "./types.ts";

const close = (n: number) => Array.from({ length: n }, (_, i) => 100 + i);
const candle = (o: number, h: number, l: number, c: number, t = 0): Candle => [t, o, h, l, c, 1000];
const near = (actual: number | null | undefined, expected: number) =>
  assert.ok(actual != null && Math.abs(actual - expected) < 1e-9, `${actual} ≠ ${expected}`);

describe("rata-rata bergerak", () => {
  it("SMA menunggu n candle lalu merata-rata n harga terakhir", () => {
    assert.deepEqual(sma([1, 2, 3, 4, 5], 3), [null, null, 2, 3, 4]);
  });
  it("EMA diawali SMA lalu memakai α = 2/(n+1)", () => {
    assert.deepEqual(ema([1, 2, 3, 4, 5], 3), [null, null, 2, 3, 4]);
    const e = ema([10, 10, 10, 20], 3); // α = 0,5: 20·0,5 + 10·0,5
    near(e[3], 15);
  });
});

describe("Bollinger Bands", () => {
  it("harga datar: band rapat, %B di tengah, bandwidth nol", () => {
    const b = bollinger(new Array(25).fill(500));
    near(b.upper[24], 500);
    near(b.lower[24], 500);
    near(b.percentB[24], 0.5);
    near(b.bandwidth[24], 0);
    assert.equal(b.mid[18], null);
  });
  it("memakai simpangan baku populasi", () => {
    // 1..20: rata-rata 10,5; σ populasi = √((20² − 1)/12)
    const b = bollinger(Array.from({ length: 20 }, (_, i) => i + 1));
    const sd = Math.sqrt((20 ** 2 - 1) / 12);
    near(b.upper[19], 10.5 + 2 * sd);
    near(b.lower[19], 10.5 - 2 * sd);
  });
});

describe("RSI Wilder", () => {
  it("dihitung tangan untuk n = 2", () => {
    const r = rsi([10, 11, 10, 11], 2);
    assert.equal(r[1], null);
    near(r[2], 50); // rata-rata naik 0,5 dan turun 0,5
    near(r[3], 75); // naik (0,5·1 + 1)/2 = 0,75; turun 0,25 → RS 3
  });
  it("selalu naik = 100, datar = 50", () => {
    near(rsi(close(30)).at(-1), 100);
    near(rsi(new Array(30).fill(100)).at(-1), 50);
  });
});

describe("ADX", () => {
  it("tren naik sempurna: +DI dominan, −DI nol, ADX 100", () => {
    const rising = Array.from({ length: 40 }, (_, i) => candle(100 + i, 101 + i, 99 + i, 100.5 + i, i));
    const d = adx(rising);
    assert.equal(d.adx[26], null);
    near(d.adx[27], 100);
    near(d.minusDI[39], 0);
    assert.ok(d.plusDI[39]! > 0);
  });
  it("data kurang dari 2n candle: semua null", () => {
    const d = adx(Array.from({ length: 20 }, (_, i) => candle(100, 101, 99, 100, i)));
    assert.ok(d.adx.every((v) => v == null));
  });
});

describe("persilangan", () => {
  it("golden dan death cross, titik singgung tidak dihitung", () => {
    const fast = [1, 2, 3, 4, 2, 1];
    const slow = [3, 3, 3, 3, 3, 3];
    assert.deepEqual(crosses(fast, slow), [{ index: 3, up: true }, { index: 4, up: false }]);
  });
  it("menyentuh lalu kembali ke sisi yang sama bukan persilangan", () => {
    assert.deepEqual(crosses([1, 3, 1], [2, 3, 2]), []);
  });
});

describe("pola candle", () => {
  it("mengenali doji, marubozu, dan engulfing", () => {
    assert.equal(candlePattern(candle(1000, 1020, 980, 1001)).name, "Doji");
    assert.equal(candlePattern(candle(1000, 1050, 1000, 1050)).name, "Marubozu naik");
    assert.equal(candlePattern(candle(990, 1030, 985, 1025), candle(1010, 1015, 995, 1000)).name, "Bullish engulfing");
    assert.equal(candlePattern(candle(1000, 1000, 1000, 1000)).name, "Flat");
  });
});

it("technicals menghitung semua indikator dengan panjang yang sama", () => {
  const cs = Array.from({ length: 120 }, (_, i) => candle(100 + Math.sin(i / 5) * 10, 112 + i % 3, 88, 100 + Math.cos(i / 7) * 10, i * 60));
  for (const type of ["SMA", "EMA"] as const) {
    const t = technicals(cs, type);
    for (const line of [t.ma[5], t.ma[100], t.bands.upper, t.rsi, t.dmi.adx, t.volumeMa]) assert.equal(line.length, cs.length);
    assert.ok(t.ma[100][99] != null && t.ma[100][98] == null);
  }
});
