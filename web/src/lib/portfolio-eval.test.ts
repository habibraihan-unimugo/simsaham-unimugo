import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Financials } from "./fundamental-data.ts";
import { ratios } from "./fundamentals.ts";
import { cov, evaluate, evaluationCsv, maxDrawdown, readPortfolio, returns, RISK_FREE, sd, TRADING_DAYS, type PositionInput } from "./portfolio-eval.ts";

const close = (a: number | null, b: number, eps = 1e-9) => {
  assert.ok(a != null, `diharapkan ${b}, didapat null`);
  assert.ok(Math.abs(a - b) < eps, `diharapkan ${b}, didapat ${a}`);
};
const ANNUAL = Math.sqrt(TRADING_DAYS) * 100;
const closes = (...v: number[]) => new Map(v.map((c, i) => [i + 1, c]));
const pos = (symbol: string, value: number, c: Map<number, number>, extra: Partial<PositionInput> = {}): PositionInput =>
  ({ symbol, sector: `Sektor ${symbol}`, value, cost: value, ratios: null, closes: c, ...extra });

// Indeks 1.000 → 1.100 → 990: return pasar +10% lalu −10%.
const INDEX = [[1, 1000], [2, 1100], [3, 990]] as const;

describe("statistik dasar", () => {
  it("return, kovarians sampel, drawdown", () => {
    assert.deepEqual(returns([100, 110, 99]).map((r) => +r.toFixed(10)), [0.1, -0.1]);
    assert.deepEqual(returns([100, undefined, 110]), [0, 0]);
    close(cov([1, 2, 3], [2, 4, 6]), 2);
    close(sd([0.2, -0.2]), Math.sqrt(0.08));
    close(maxDrawdown([100, 120, 90, 130, 117]), -25);
    assert.equal(maxDrawdown([100, 101, 102]), 0);
  });
});

describe("evaluasi portofolio", () => {
  it("dihitung tangan: bobot, beta, volatilitas, Sharpe, drawdown, konsentrasi", () => {
    const e = evaluate({
      positions: [pos("A", 60, closes(100, 120, 96)), pos("B", 20, closes(50, 50, 50))], // A: +20%, −20% (beta 2); B datar
      cash: 20, initialCash: 100, index: INDEX, indexNow: 990,
    });
    close(e.total, 100); close(e.invested, 80); close(e.cashWeight, 20);
    close(e.returnPct, 0); close(e.benchmarkPct, -1);
    const [a, b] = e.positions;
    close(a!.weight, 0.6); close(a!.stockWeight, 0.75); close(a!.beta, 2); close(a!.volatility, Math.sqrt(0.08) * ANNUAL);
    close(b!.beta, 0); close(b!.volatility, 0);
    close(e.beta, 1.2); // 0,6 × 2 + 0,2 × 0; kas berbeta nol
    close(e.volatility, sd([0.12, -0.12]) * ANNUAL);
    close(e.sharpe, (0 * TRADING_DAYS - RISK_FREE) / (sd([0.12, -0.12]) * Math.sqrt(TRADING_DAYS)));
    assert.deepEqual(e.nav.map((v) => +v.toFixed(6)), [100, 112, 98.56]);
    assert.deepEqual(e.market.map((v) => +v.toFixed(6)), [100, 110, 99]);
    close(e.drawdown, (98.56 / 112 - 1) * 100, 1e-9);
    close(e.hhi, 0.625); close(e.effectiveN, 1.6); close(e.largest, 0.75);
    assert.equal(e.sectors, 2);
    close(e.diversification, 0, 1e-9); // B tidak bergerak, jadi tidak ada yang saling meredam
  });

  it("dua saham yang bergerak berlawanan saling meredam risiko", () => {
    const e = evaluate({
      positions: [pos("A", 50, closes(100, 110, 99)), pos("B", 50, closes(100, 90, 99))],
      cash: 0, initialCash: 100, index: INDEX, indexNow: 1000,
    });
    close(e.stockVolatility, 0, 1e-9);
    close(e.diversification, sd([0.1, -0.1]) * ANNUAL, 1e-9);
    close(e.effectiveN, 2);
  });

  it("valuasi gabungan memakai earnings yield dan book yield tertimbang", () => {
    const fin: Financials = { bank: false, revenue: 1000, netIncome: 100, netIncomePrev: 80, equity: 500, assets: 1000, currentAssets: 300, currentLiabilities: 200, shares: 100, dps: 300 };
    const e = evaluate({
      positions: [
        pos("A", 50, closes(1, 1, 1), { ratios: ratios(fin, 5000) }), // EY 20%, BVPS/harga 1, DY 6%
        pos("B", 50, closes(1, 1, 1), { ratios: ratios(fin, 10000) }), // EY 10%, BVPS/harga 0,5, DY 3%
      ],
      cash: 0, initialCash: 100, index: INDEX, indexNow: null,
    });
    close(e.per, 1 / 0.15); close(e.pbv, 1 / 0.75); close(e.roe, 20); close(e.dividendYield, 4.5);
    close(e.derNonBank, 1); close(e.quality, 1); assert.equal(e.lossShare, 0);
    assert.equal(e.benchmarkPct, null);
  });

  it("tanpa posisi dan tanpa riwayat", () => {
    const e = evaluate({ positions: [], cash: 100, initialCash: 100, index: [[1, 1000]], indexNow: 1000 });
    assert.equal(e.cashWeight, 100); assert.equal(e.beta, null); assert.equal(e.volatility, null); assert.equal(e.sharpe, null);
    assert.deepEqual(readPortfolio(e), ["Portofolio masih 100% kas. Risiko pasarnya nol, tetapi tidak ada peluang imbal hasil."]);
  });

  it("interpretasi menyebut konsentrasi dan pembanding indeks", () => {
    const e = evaluate({ positions: [pos("A", 90, closes(100, 120, 96))], cash: 10, initialCash: 100, index: INDEX, indexNow: 990 });
    const text = readPortfolio(e).join(" ");
    assert.match(text, /terlalu dominan/);
    assert.match(text, /1 sektor saja/);
    assert.match(text, /di atas Indeks simulasi sebesar 1,00 poin/);
  });

  it("CSV: BOM, kutip ganda di-escape, satu baris per saham", () => {
    const e = evaluate({ positions: [pos("A", 60, closes(100, 120, 96))], cash: 40, initialCash: 100, index: INDEX, indexNow: 990 });
    const csv = evaluationCsv(e, { name: 'Siti "Nur"', nim: "123", session: "Pertemuan 1", createdAt: "2026-12-24" });
    assert.ok(csv.startsWith("\uFEFF"));
    assert.match(csv, /"Nama","Siti ""Nur"""/);
    assert.match(csv, /\r\n"A","60.00","60","0.00"/);
  });
});
