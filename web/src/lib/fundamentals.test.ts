import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FINANCIALS, type Financials } from "./fundamental-data.ts";
import { groupMedians, median, PRESETS, RATE, ratios, readFundamentals, valuation, verdict } from "./fundamentals.ts";

const close = (a: number | null, b: number, eps = 1e-9) => {
  assert.ok(a != null, `diharapkan ${b}, didapat null`);
  assert.ok(Math.abs(a - b) < eps, `diharapkan ${b}, didapat ${a}`);
};

// Angka bulat agar mudah dihitung tangan: EPS 1.000, BVPS 5.000, harga 5.000.
const BASE: Financials = {
  bank: false, revenue: 1000, netIncome: 100, netIncomePrev: 80, equity: 500, assets: 1000,
  currentAssets: 300, currentLiabilities: 200, shares: 100, dps: 300,
};

describe("rasio", () => {
  it("dihitung tangan", () => {
    const r = ratios(BASE, 5000)!;
    close(r.eps, 1000); close(r.bvps, 5000); close(r.marketCap, 500);
    close(r.per, 5); close(r.pbv, 1); close(r.earningsYield, 20);
    close(r.roe, 20); close(r.roa, 10); close(r.npm, 10);
    close(r.der, 1); close(r.currentRatio, 1.5);
    close(r.dividendYield, 6); close(r.payout, 30);
    close(r.assetTurnover, 1); close(r.equityMultiplier, 2);
    close(r.growth, 25); close(r.peg, 0.2);
    assert.deepEqual([r.score.points, r.score.max], [5, 5]);
  });

  it("DuPont dan PBV = ROE × PER berlaku untuk semua data", () => {
    for (const [symbol, fin] of Object.entries(FINANCIALS)) {
      const r = ratios(fin, 1000)!;
      if (r.roe != null && r.npm != null) close(r.npm * r.assetTurnover! * r.equityMultiplier!, r.roe, 1e-6);
      if (r.roe != null && r.per != null && r.pbv != null) close((r.roe / 100) * r.per, r.pbv, 1e-6);
      assert.ok(fin.assets >= Math.max(fin.equity, 0), `${symbol}: aset harus ≥ ekuitas`);
    }
  });

  it("rugi dan ekuitas negatif: rasio yang tidak bermakna menjadi null", () => {
    const r = ratios({ ...BASE, netIncome: -50, netIncomePrev: -20, equity: -100, dps: 0 }, 5000)!;
    assert.equal(r.per, null); assert.equal(r.pbv, null); assert.equal(r.roe, null);
    assert.equal(r.der, null); assert.equal(r.peg, null); assert.equal(r.growth, null);
    assert.equal(r.dividendYield, null); assert.equal(r.payout, null);
    assert.equal(RATE.der(r.der, false).rating, "bad");
    assert.equal(r.score.points, 1); // hanya current ratio ≥ 1
    assert.ok(PRESETS.warning.test(r));
  });

  it("bank: current ratio tidak berlaku dan DER tinggi masih wajar", () => {
    const r = ratios({ ...BASE, bank: true, assets: 3500, currentAssets: null, currentLiabilities: null }, 5000)!;
    close(r.der, 6);
    assert.equal(r.currentRatio, null);
    assert.equal(RATE.der(r.der, true).rating, "good");
    assert.equal(RATE.der(r.der, false).rating, "bad");
    assert.equal(r.score.max, 4);
    assert.ok(!PRESETS.warning.test(r));
  });

  it("tanpa harga atau tanpa saham beredar", () => {
    assert.equal(ratios({ ...BASE, shares: 0 }, 5000), null);
    const r = ratios(BASE, 0)!;
    assert.equal(r.per, null); assert.equal(r.dividendYield, null); assert.equal(r.marketCap, 0);
  });
});

describe("perbandingan", () => {
  it("median mengabaikan null", () => {
    assert.equal(median([3, null, 1, 2]), 2);
    assert.equal(median([4, 1, 3, 2]), 2.5);
    assert.equal(median([null]), null);
  });

  it("median dihitung per kelompok bank dan non-bank", () => {
    const rs = [ratios(BASE, 5000)!, ratios(BASE, 7000)!, ratios({ ...BASE, bank: true }, 2000)!];
    const non = groupMedians(rs, false);
    assert.equal(non.count, 2); close(non.per, 6);
    const bank = groupMedians(rs, true);
    assert.equal(bank.count, 1); close(bank.per, 2);
  });

  it("preset", () => {
    const r = ratios(BASE, 5000)!; // PER 5, PBV 1, ROE 20, NPM 10, DER 1, DY 6
    assert.ok(PRESETS.value.test(r) && PRESETS.quality.test(r) && PRESETS.dividend.test(r));
    assert.ok(!PRESETS.warning.test(r));
    const mahal = ratios(BASE, 20000)!; // PER 20, PBV 4, DY 1,5
    assert.ok(!PRESETS.value.test(mahal) && !PRESETS.dividend.test(mahal));
  });
});

describe("nilai wajar", () => {
  it("empat metode dihitung tangan", () => {
    const v = valuation(ratios(BASE, 5000)!, { per: 10, pbv: 1.5, r: 0.12, g: 0.05 });
    const [perFair, pbvFair, graham, ddm] = v.methods.map((m) => m.value);
    close(perFair!, 10000); close(pbvFair!, 7500);
    close(graham!, Math.sqrt(22.5 * 1000 * 5000));
    close(ddm!, (300 * 1.05) / 0.07, 1e-6);
    const fair = (10000 + 7500 + Math.sqrt(112_500_000) + 4500) / 4;
    close(v.fair, fair, 1e-6);
    close(v.marginOfSafety, ((fair - 5000) / fair) * 100, 1e-6);
    assert.equal(v.warnings.length, 1); // rentang 4.500 sampai 10.607 lebih dari 2x
    assert.equal(verdict(v.marginOfSafety!).rating, "good");
  });

  it("DDM butuh r > g dan dividen; rugi tidak punya nilai wajar", () => {
    const r = ratios(BASE, 5000)!;
    assert.equal(valuation(r, { per: 10, pbv: 1, r: 0.05, g: 0.05 }).methods[3]!.value, null);
    assert.match(valuation(r, { per: 10, pbv: 1, r: 0.07, g: 0.05 }).warnings.join(" "), /r − g sangat kecil/);
    const rugi = valuation(ratios({ ...BASE, netIncome: -1, equity: -1, dps: 0 }, 5000)!, { per: 10, pbv: 1, r: 0.12, g: 0.05 });
    assert.equal(rugi.fair, null); assert.equal(rugi.marginOfSafety, null);
  });
});

describe("data ilustrasi", () => {
  it("mencakup ke-35 saham simulasi", () => {
    const symbols = "BBCA BBRI BMRI BBNI BRIS TLKM ASII UNTR ICBP INDF UNVR MYOR CPIN AMRT MAPI KLBF SIDO HEAL ADRO PTBA PGAS ANTM MDKA NCKL SMGR KRAS PGEO JSMR WIKA WSKT BSDE CTRA GOTO BUKA MINA".split(" ");
    assert.equal(symbols.length, 35);
    assert.deepEqual(Object.keys(FINANCIALS).sort(), [...symbols].sort());
    assert.deepEqual(Object.entries(FINANCIALS).filter(([, f]) => f.bank).map(([s]) => s).sort(), ["BBCA", "BBNI", "BBRI", "BMRI", "BRIS"]);
  });

  it("interpretasi menyebut rugi dan papan pemantauan", () => {
    const r = ratios(FINANCIALS.WSKT!, 202)!;
    const lines = readFundamentals(r, groupMedians([r], false), true).join(" ");
    assert.match(lines, /papan pemantauan khusus/);
    assert.match(lines, /rugi/);
    assert.match(lines, /Ekuitas negatif/);
  });
});
