import { rupiah } from "@/lib/format";
import { fixed, formatMoney, RATE, readFundamentals, scoreRating, type Medians, type Ratios } from "@/lib/fundamentals";
import type { Stock } from "@/lib/types";
import { Card, RATING_TEXT } from "./rating";

const x = (v: number | null, d = 2, unit = "x") => (v == null ? "n/m" : `${fixed(v, d)}${unit}`);
const p = (v: number | null, d = 1) => x(v, d, "%");

function Pair({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3 border-b border-line py-1.5">
      <dt className="text-muted">{label}</dt>
      <dd className="num">{value}</dd>
    </div>
  );
}

/** Rasio satu saham: data laporan, kartu rasio, DuPont, dan interpretasi otomatis. */
export function RatioView({ stock, r, medians }: { stock: Stock; r: Ratios; medians: Medians }) {
  const fin = r.fin;
  const group = r.bank ? "bank" : "non-bank";
  const med = (v: number | null, d: number, unit: string) => `Median ${group}: ${v == null ? "n/m" : `${fixed(v, d)}${unit}`}`;
  const lines = readFundamentals(r, medians, stock.category === "Pemantauan Khusus");
  const scoreTone = scoreRating(r.score);

  return (
    <div className="space-y-4 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold">{stock.symbol} · {stock.name}</h3>
          <p className="text-xs text-muted">{stock.sector}{r.bank && " (bank)"} · kapitalisasi pasar {formatMoney(r.marketCap)}</p>
        </div>
        <div className="text-right">
          <div className="text-xs text-muted">Harga simulasi</div>
          <div className="num font-semibold">{rupiah(stock.price)}</div>
        </div>
      </div>

      <dl className="grid gap-x-6 rounded-md border border-line px-3 py-1 text-xs sm:grid-cols-2">
        <Pair label="Pendapatan" value={formatMoney(fin.revenue)} />
        <Pair label="Laba bersih" value={formatMoney(fin.netIncome)} />
        <Pair label="Laba tahun lalu" value={fin.netIncomePrev == null ? "—" : formatMoney(fin.netIncomePrev)} />
        <Pair label="Total aset" value={formatMoney(fin.assets)} />
        <Pair label="Total liabilitas" value={formatMoney(r.liabilities)} />
        <Pair label="Ekuitas" value={formatMoney(fin.equity)} />
        <Pair label="Aset lancar" value={r.bank || fin.currentAssets == null ? "—" : formatMoney(fin.currentAssets)} />
        <Pair label="Liabilitas lancar" value={r.bank || fin.currentLiabilities == null ? "—" : formatMoney(fin.currentLiabilities)} />
        <Pair label="Saham beredar" value={`${fixed(fin.shares, 0)} juta`} />
        <Pair label="Dividen per saham" value={rupiah(fin.dps)} />
      </dl>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card name="EPS" value={rupiah(r.eps)} rated={RATE.eps(r.eps)} hint="Laba bersih ÷ saham beredar" />
        <Card name="BVPS" value={rupiah(r.bvps)} rated={RATE.bvps(r.bvps)} hint="Ekuitas ÷ saham beredar" />
        <Card name="PER" value={x(r.per, 1)} rated={RATE.per(r.per)} hint={`Harga ÷ EPS · ${med(medians.per, 1, "x")}`} />
        <Card name="PBV" value={x(r.pbv)} rated={RATE.pbv(r.pbv)} hint={`Harga ÷ BVPS · ${med(medians.pbv, 2, "x")}`} />
        <Card name="ROE" value={p(r.roe)} rated={RATE.roe(r.roe)} hint={`Laba ÷ ekuitas · ${med(medians.roe, 1, "%")}`} />
        <Card name="ROA" value={p(r.roa)} rated={RATE.roa(r.roa, r.bank)} hint="Laba ÷ total aset" />
        <Card name="NPM" value={p(r.npm)} rated={RATE.npm(r.npm)} hint={`Laba ÷ pendapatan · ${med(medians.npm, 1, "%")}`} />
        <Card name="DER" value={x(r.der)} rated={RATE.der(r.der, r.bank)} hint={`Liabilitas ÷ ekuitas · ${med(medians.der, 2, "x")}`} />
        <Card name="Current ratio" value={r.currentRatio == null ? "—" : x(r.currentRatio)} rated={RATE.currentRatio(r.currentRatio)}
          hint={r.bank ? "Tidak berlaku untuk bank" : `Aset lancar ÷ liabilitas lancar · ${med(medians.currentRatio, 2, "x")}`} />
        <Card name="Dividend yield" value={r.dividendYield == null ? "—" : p(r.dividendYield, 2)} rated={RATE.dividendYield(r.dividendYield)}
          hint={`DPS ÷ harga${r.payout != null ? ` · payout ${fixed(r.payout, 0)}%` : ""}`} />
        <Card name="Earnings yield" value={p(r.earningsYield, 2)} rated={RATE.earningsYield(r.earningsYield)} hint="EPS ÷ harga (kebalikan PER)" />
        <Card name="Pertumbuhan laba" value={r.growth == null ? "n/m" : `${r.growth >= 0 ? "+" : ""}${fixed(r.growth, 1)}%`} rated={RATE.growth(r.growth)}
          hint={`Dibanding tahun lalu${r.peg != null ? ` · PEG ${fixed(r.peg)}` : ""}`} />
      </div>

      {r.roe != null && (
        <section aria-label="Analisis DuPont" className="rounded-md border border-line p-3">
          <h3 className="mb-2 text-sm font-semibold">Analisis DuPont: dari mana ROE berasal?</h3>
          <div className="num flex flex-wrap items-center gap-2 text-sm">
            <Term label="NPM" value={p(r.npm)} />
            <span aria-hidden>×</span>
            <Term label="Perputaran aset" value={x(r.assetTurnover)} />
            <span aria-hidden>×</span>
            <Term label="Pengganda ekuitas" value={x(r.equityMultiplier, 1)} />
            <span aria-hidden>=</span>
            <Term label="ROE" value={p(r.roe)} strong />
            {r.per != null && (
              <>
                <span aria-hidden className="mx-1 text-muted">|</span>
                <Term label="PBV = ROE × PER" value={x((r.roe / 100) * r.per)} />
              </>
            )}
          </div>
        </section>
      )}

      <section aria-label="Interpretasi fundamental" className="rounded-md border border-line p-3">
        <h3 className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm font-semibold">
          <span>Interpretasi otomatis</span>
          <span className={`text-xs ${RATING_TEXT[scoreTone]}`}>Skor kualitas {r.score.points}/{r.score.max}</span>
        </h3>
        <ul className="mb-2 flex flex-wrap gap-1.5 text-xs">
          {r.score.items.map((i) => (
            <li key={i.label} className={`rounded-full border border-line px-2 py-0.5 ${i.ok ? "text-up" : "text-muted"}`}>
              <span aria-hidden>{i.ok ? "✓ " : "✗ "}</span>
              <span className="sr-only">{i.ok ? "Terpenuhi: " : "Tidak terpenuhi: "}</span>
              {i.label}
            </li>
          ))}
        </ul>
        <ul className="list-disc space-y-1 pl-5 text-xs leading-relaxed">
          {lines.map((line) => <li key={line}>{line}</li>)}
        </ul>
      </section>
    </div>
  );
}

function Term({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="rounded-md bg-raised px-2.5 py-1.5">
      <div className="text-xs text-muted">{label}</div>
      <div className={strong ? "font-semibold" : ""}>{value}</div>
    </div>
  );
}
