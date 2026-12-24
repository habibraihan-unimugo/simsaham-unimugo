"use client";

import { useEffect, useState } from "react";
import { Button, Empty, th, thr } from "@/components/ui";
import { rupiah } from "@/lib/format";
import { fixed, RATE, type Rated, type Ratios } from "@/lib/fundamentals";
import { indexBucket, indexValue } from "@/lib/market-index";
import { nimOf } from "@/lib/nim";
import { evaluate, evaluationCsv, readPortfolio, RISK_FREE, WINDOW, type Evaluation } from "@/lib/portfolio-eval";
import { supabaseBrowser } from "@/lib/supabase/client";
import { INITIAL_CASH, valuePortfolio } from "@/lib/trading";
import type { Candle, Portfolio, SessionInfo, Stock } from "@/lib/types";
import { BackcastChart } from "./backcast-chart";
import { Card, RATING_TEXT } from "./rating";

type Point = [number, number];
interface Loaded { key: string; index: Point[]; closes: Record<string, Point[]> }

const opt = (v: number | null, d = 1, unit = "") => (v == null ? "n/m" : `${fixed(v, d)}${unit}`);
const signed = (v: number, d = 2, unit = "%") => `${v >= 0 ? "+" : "\u2212"}${fixed(Math.abs(v), d)}${unit}`;
const tag = (rating: Rated["rating"], label: string): Rated => ({ rating, label });

/** Evaluasi portofolio mahasiswa: ringkasan risiko dan valuasi, alokasi, back-cast, dan laporan CSV. */
export function PortfolioEval({ session, me, stocks, ratiosOf, onPick }: {
  session: SessionInfo;
  me: Portfolio;
  stocks: Stock[];
  ratiosOf: (symbol: string) => Ratios | null;
  onPick: (symbol: string) => void;
}) {
  const value = valuePortfolio(me, stocks);
  const held = value.positions.filter((p) => p.lots > 0);
  const symbols = held.map((p) => p.symbol).sort().join(",");
  const day = indexBucket(session.simTime, "1d");
  // Riwayat harian dimuat ulang saat isi portofolio atau hari simulasi berganti; hari berjalan memakai harga terkini.
  const key = `${session.id} ${session.runNo} ${day} ${symbols}`;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    const db = supabaseBrowser();
    const list = symbols ? symbols.split(",") : [];
    void Promise.all([
      db.rpc("get_index_series", { p_session_id: session.id, p_timeframe: "1d" }),
      ...list.map((s) => db.rpc("get_candles", { p_session_id: session.id, p_symbol: s, p_timeframe: "1d", p_run_no: session.runNo, p_limit: WINDOW + 5 })),
    ]).then(([index, ...candles]) => {
      if (!current) return;
      const failed = [index, ...candles].find((r) => r.error);
      if (failed) return setError("Riwayat harga gagal dimuat. Coba muat ulang halaman.");
      setError(null);
      setLoaded({
        key,
        index: index.data as Point[],
        closes: Object.fromEntries(list.map((s, i) => [s, (candles[i]!.data as Candle[]).map((c) => [c[0], c[4]] as Point)])),
      });
    });
    return () => {
      current = false;
    };
  }, [key, session.id, session.runNo, symbols]);

  const indexNow = indexValue(stocks);
  // Dihitung ulang tiap tick agar mengikuti harga terkini.
  const result: Evaluation | null = (() => {
    if (!loaded) return null;
    const live = new Map(stocks.map((s) => [s.symbol, s.price]));
    const withToday = (points: Point[], now: number | null | undefined): Point[] =>
      now == null || session.seq === 0 ? points : [...points.filter(([t]) => t !== day), [day, now]];
    return evaluate({
      positions: held.map((p) => ({
        symbol: p.symbol,
        sector: stocks.find((s) => s.symbol === p.symbol)?.sector ?? "Lainnya",
        value: p.value,
        cost: p.totalCost,
        ratios: ratiosOf(p.symbol),
        closes: new Map(withToday(loaded.closes[p.symbol] ?? [], live.get(p.symbol))),
      })),
      cash: me.cash,
      initialCash: INITIAL_CASH,
      index: withToday(loaded.index, indexNow),
      indexNow,
    });
  })();

  if (error) return <Empty>{error}</Empty>;
  if (!result) return <Empty>Memuat riwayat harga…</Empty>;

  const gap = result.benchmarkPct == null ? null : result.returnPct - result.benchmarkPct;
  const download = async () => {
    const db = supabaseBrowser();
    const { data: auth } = await db.auth.getUser();
    const { data: profile } = auth.user
      ? await db.from("profiles").select("full_name, email").eq("id", auth.user.id).maybeSingle()
      : { data: null };
    const csv = evaluationCsv(result, {
      name: profile?.full_name ?? "",
      nim: profile?.email ? nimOf(profile.email) : "",
      session: session.name,
      createdAt: new Date().toISOString(),
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `evaluasi-portofolio-${profile?.email ? nimOf(profile.email) : "mahasiswa"}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="space-y-4 p-4">
      <div className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4">
        <Card name="Total aset" value={rupiah(result.total)} rated={tag("mid", "Kas + saham")}
          hint={`Kas ${fixed(result.cashWeight, 0)}% · saham ${fixed(100 - result.cashWeight, 0)}%`} />
        <Card name="Return total" value={signed(result.returnPct)} rated={result.returnPct > 0 ? tag("good", "Untung") : result.returnPct < 0 ? tag("bad", "Rugi") : tag("mid", "Impas")}
          hint={`Terhadap modal awal ${rupiah(INITIAL_CASH)}, setelah biaya transaksi`} />
        <Card name="Return Indeks simulasi" value={result.benchmarkPct == null ? "n/m" : signed(result.benchmarkPct)} rated={tag("na", "Pembanding")}
          hint="Sejak sesi dimulai (indeks = 1.000)" />
        <Card name="Selisih terhadap indeks" value={gap == null ? "n/m" : signed(gap, 2, " poin")}
          rated={gap == null ? tag("na", "n/m") : gap >= 0 ? tag("good", "Di atas indeks") : tag("bad", "Di bawah indeks")}
          hint="Return portofolio − return indeks" />
      </div>

      {held.length > 0 && (
      <div className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4">
        <Card name="Jumlah efektif saham" value={fixed(result.effectiveN, 1)}
          rated={result.effectiveN >= 5 ? tag("good", "Terdiversifikasi") : result.effectiveN >= 3 ? tag("mid", "Sedang") : tag("bad", "Terkonsentrasi")}
          hint={`1 ÷ HHI · ${held.length} saham, ${result.sectors} sektor · terbesar ${fixed(result.largest * 100, 0)}%`} />
        <Card name="Beta portofolio" value={opt(result.beta, 2)}
          rated={result.beta == null ? tag("na", "n/m") : result.beta > 1.1 ? tag("bad", "Agresif") : result.beta < 0.9 ? tag("good", "Defensif") : tag("mid", "Setara pasar")}
          hint="Terhadap Indeks simulasi, termasuk porsi kas" />
        <Card name="Volatilitas tahunan" value={opt(result.volatility, 1, "%")} rated={tag("na", "Risiko")} hint="Simpangan baku return harian × √245" />
        <Card name="Sharpe ratio" value={opt(result.sharpe, 2)}
          rated={result.sharpe == null ? tag("na", "n/m") : result.sharpe >= 1 ? tag("good", "Baik") : result.sharpe >= 0 ? tag("mid", "Kurang efisien") : tag("bad", "Di bawah bunga bebas risiko")}
          hint={`Bunga bebas risiko ${fixed(RISK_FREE * 100, 0)}% per tahun`} />
        <Card name="Max drawdown" value={opt(result.drawdown, 1, "%")}
          rated={result.drawdown == null ? tag("na", "n/m") : result.drawdown > -5 ? tag("good", "Kecil") : result.drawdown > -10 ? tag("mid", "Sedang") : tag("bad", "Dalam")}
          hint="Penurunan terbesar dari puncak ke lembah" />
        <Card name="Manfaat diversifikasi" value={opt(result.diversification, 1, " poin")}
          rated={result.diversification == null ? tag("na", "n/m") : result.diversification > 0 ? tag("good", "Risiko berkurang") : tag("mid", "Minim")}
          hint={`Rata-rata vol. saham ${opt(result.weightedVolatility, 1, "%")} vs vol. gabungan ${opt(result.stockVolatility, 1, "%")}`} />
        <Card name="PER portofolio" value={opt(result.per, 1, "x")} rated={RATE.per(result.per)} hint="Dari earnings yield tertimbang; saham rugi menurunkannya" />
        <Card name="PBV portofolio" value={opt(result.pbv, 2, "x")} rated={RATE.pbv(result.pbv)} hint="Dari book yield tertimbang" />
        <Card name="ROE tertimbang" value={opt(result.roe, 1, "%")} rated={RATE.roe(result.roe)} hint="Rata-rata menurut bobot saham" />
        <Card name="Dividend yield" value={`${fixed(result.dividendYield)}%`} rated={RATE.dividendYield(result.dividendYield || null)} hint="Rata-rata menurut bobot saham" />
        <Card name="DER non-bank" value={opt(result.derNonBank, 2, "x")} rated={result.derNonBank == null ? tag("na", "n/a") : RATE.der(result.derNonBank, false)} hint="Rata-rata menurut bobot, tanpa bank" />
        <Card name="Skor kualitas" value={result.quality == null ? "n/m" : `${fixed(result.quality * 100, 0)}%`}
          rated={result.quality == null ? tag("na", "n/m") : result.quality >= 0.8 ? tag("good", "Kuat") : result.quality >= 0.5 ? tag("mid", "Sedang") : tag("bad", "Lemah")}
          hint="Rata-rata tertimbang skor tiap saham" />
      </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <section aria-label="Alokasi aset" className="rounded-md border border-line p-3">
          <h3 className="mb-2 text-sm font-semibold">Alokasi aset (nilai pasar)</h3>
          <Allocation result={result} />
        </section>
        <section aria-label="Back-cast" className="rounded-md border border-line p-3">
          <h3 className="mb-1 text-sm font-semibold">Back-cast {Math.max(result.dates.length - 1, 0)} hari: bobot saat ini dibanding Indeks simulasi (basis 100)</h3>
          {!held.length ? <p className="py-8 text-center text-xs text-muted">Beli beberapa saham, lalu kembali ke sini untuk melihat risiko portofolio dibanding Indeks simulasi.</p>
            : result.dates.length >= 3 ? <BackcastChart dates={result.dates} nav={result.nav} market={result.market} />
            : <p className="py-8 text-center text-xs text-muted">Riwayat harian belum cukup.</p>}
        </section>
      </div>

      {held.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">Rincian posisi</caption>
            <thead className="border-b border-line">
              <tr>
                <th scope="col" className={`${th} sticky left-0 z-10 bg-surface`}>Saham</th>
                <th scope="col" className={thr}>Bobot</th>
                <th scope="col" className={thr}>Nilai pasar</th>
                <th scope="col" className={thr}>L/R %</th>
                <th scope="col" className={thr}>PER</th>
                <th scope="col" className={thr}>PBV</th>
                <th scope="col" className={thr}>ROE %</th>
                <th scope="col" className={thr}>DER</th>
                <th scope="col" className={thr}>Beta</th>
                <th scope="col" className={thr}>Vol. tahunan %</th>
              </tr>
            </thead>
            <tbody>
              {result.positions.map((p) => (
                <tr key={p.symbol} className="border-b border-line last:border-0">
                  <td className="sticky left-0 z-10 bg-surface px-3 py-1">
                    <button type="button" onClick={() => onPick(p.symbol)} aria-label={`Buka rasio ${p.symbol}`}
                      className="min-h-8 font-semibold text-accent underline-offset-2 hover:underline">{p.symbol}</button>
                  </td>
                  <td className="px-3 py-2 text-right num">{fixed(p.weight * 100, 1)}%</td>
                  <td className="px-3 py-2 text-right num">{rupiah(p.value)}</td>
                  <td className={`px-3 py-2 text-right num ${p.pnlPct >= 0 ? "text-up" : "text-down"}`}>{signed(p.pnlPct, 1, "")}</td>
                  <td className="px-3 py-2 text-right num">{opt(p.ratios?.per ?? null, 1, "x")}</td>
                  <td className="px-3 py-2 text-right num">{opt(p.ratios?.pbv ?? null, 2, "x")}</td>
                  <td className="px-3 py-2 text-right num">{opt(p.ratios?.roe ?? null)}</td>
                  <td className="px-3 py-2 text-right num">{opt(p.ratios?.der ?? null, 2, "x")}</td>
                  <td className="px-3 py-2 text-right num">{opt(p.beta, 2)}</td>
                  <td className="px-3 py-2 text-right num">{opt(p.volatility)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <section aria-label="Evaluasi otomatis portofolio" className="rounded-md border border-line p-3">
        <h3 className="mb-2 text-sm font-semibold">Evaluasi otomatis</h3>
        <ul className="list-disc space-y-1 pl-5 text-xs leading-relaxed">
          {readPortfolio(result).map((line) => <li key={line}>{line}</li>)}
        </ul>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={() => void download()}>Unduh laporan evaluasi (CSV)</Button>
        <span className="text-xs text-muted">Bisa dikumpulkan sebagai tugas. Alat belajar atas harga simulasi, bukan rekomendasi investasi.</span>
      </div>
    </div>
  );
}

function Allocation({ result }: { result: Evaluation }) {
  const rows = [
    ...result.positions.map((p) => ({ label: p.symbol, value: p.value, cash: false })),
    { label: "Kas", value: result.cash, cash: true },
  ];
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <ul className="space-y-1.5 text-xs">
      {rows.map((r) => {
        const pct = result.total > 0 ? (r.value / result.total) * 100 : 0;
        return (
          <li key={r.label} className="grid grid-cols-[3.5rem_minmax(0,1fr)_3.5rem] items-center gap-2" title={`${r.label}: ${rupiah(r.value)}`}>
            <span className={r.cash ? "text-muted" : "font-medium"}>{r.label}</span>
            <span className="h-2.5 rounded-sm bg-raised">
              <span className="block h-full rounded-r-sm" style={{ width: `${(r.value / max) * 100}%`, background: r.cash ? "var(--muted)" : "var(--series-1)" }} />
            </span>
            <span className={`num text-right ${RATING_TEXT.mid}`}>{fixed(pct, 1)}%</span>
          </li>
        );
      })}
    </ul>
  );
}
