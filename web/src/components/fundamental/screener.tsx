"use client";

import { useState } from "react";
import { th, thr } from "@/components/ui";
import { num, rupiah } from "@/lib/format";
import { fixed, PRESETS, RATE, type Preset, type Rated, type Ratios } from "@/lib/fundamentals";
import type { Stock } from "@/lib/types";
import { RATING_TEXT } from "./rating";

export interface Row { stock: Stock; r: Ratios }

type Key = "symbol" | "sector" | "price" | "eps" | "per" | "pbv" | "roe" | "npm" | "der" | "currentRatio" | "dividendYield" | "score";

const COLUMNS: { key: Key; label: string; text?: boolean }[] = [
  { key: "symbol", label: "Saham", text: true },
  { key: "sector", label: "Sektor", text: true },
  { key: "price", label: "Harga" },
  { key: "eps", label: "EPS" },
  { key: "per", label: "PER" },
  { key: "pbv", label: "PBV" },
  { key: "roe", label: "ROE %" },
  { key: "npm", label: "NPM %" },
  { key: "der", label: "DER" },
  { key: "currentRatio", label: "CR" },
  { key: "dividendYield", label: "DY %" },
  { key: "score", label: "Skor" },
];

const value = ({ stock, r }: Row, key: Key): string | number | null => {
  switch (key) {
    case "symbol": return stock.symbol;
    case "sector": return stock.sector;
    case "price": return stock.price;
    case "score": return r.score.points / r.score.max;
    default: return r[key];
  }
};

function Cell({ v, rated, d = 2 }: { v: number | null; rated: Rated; d?: number }) {
  return <td className={`px-3 py-2 text-right num ${RATING_TEXT[rated.rating]}`} title={rated.label}>{v == null ? "—" : fixed(v, d)}</td>;
}

/** Perbandingan saham dengan preset penyaring dan kolom yang bisa diurutkan. */
export function Screener({ rows, selected, onPick }: { rows: Row[]; selected: string | null; onPick: (symbol: string) => void }) {
  const [preset, setPreset] = useState<Preset>("all");
  const [sort, setSort] = useState<{ key: Key; dir: 1 | -1 }>({ key: "symbol", dir: 1 });

  const shown = rows.filter((row) => row.stock.price > 0 && PRESETS[preset].test(row.r));
  shown.sort((a, b) => {
    const A = value(a, sort.key), B = value(b, sort.key);
    if (A == null && B == null) return 0;
    if (A == null) return 1; // n/m selalu di bawah
    if (B == null) return -1;
    return (typeof A === "string" ? A.localeCompare(String(B)) : A - (B as number)) * sort.dir;
  });
  const sortBy = (key: Key, text?: boolean) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: text ? 1 : -1 }));

  return (
    <div className="space-y-3 p-4">
      <div role="group" aria-label="Preset penyaring" className="flex flex-wrap gap-1.5">
        {(Object.keys(PRESETS) as Preset[]).map((k) => (
          <button key={k} type="button" aria-pressed={preset === k} onClick={() => setPreset(k)}
            className="min-h-9 rounded-md border border-line px-3 text-xs hover:bg-raised aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-accent-ink">
            {PRESETS[k].label}
          </button>
        ))}
      </div>
      <p className="text-xs text-muted" aria-live="polite">{num(shown.length)} saham ditampilkan</p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-line">
            <tr>
              {COLUMNS.map((c) => (
                <th key={c.key} scope="col" className={`${c.text ? th : thr} ${c.key === "symbol" ? "sticky left-0 z-10 bg-surface" : ""}`}
                  aria-sort={sort.key === c.key ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
                  <button type="button" onClick={() => sortBy(c.key, c.text)} className="inline-flex min-h-8 items-center gap-1 hover:text-ink">
                    {c.label}
                    <span aria-hidden className="w-2">{sort.key === c.key ? (sort.dir === 1 ? "▲" : "▼") : ""}</span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map(({ stock, r }) => (
              <tr key={stock.symbol} className={`group border-b border-line last:border-0 hover:bg-raised ${stock.symbol === selected ? "bg-raised" : ""}`}>
                {/* Kode saham tetap terlihat saat tabel digeser di layar sempit. */}
                <td className={`sticky left-0 z-10 px-3 py-1 group-hover:bg-raised ${stock.symbol === selected ? "bg-raised" : "bg-surface"}`}>
                  <button type="button" onClick={() => onPick(stock.symbol)} className="min-h-8 font-semibold text-accent underline-offset-2 hover:underline"
                    aria-label={`Buka rasio ${stock.symbol}`}>
                    {stock.symbol}
                  </button>
                </td>
                <td className="max-w-40 truncate px-3 py-2 text-xs text-muted" title={stock.sector}>{stock.sector}</td>
                <td className="px-3 py-2 text-right num">{rupiah(stock.price)}</td>
                <td className={`px-3 py-2 text-right num ${RATING_TEXT[RATE.eps(r.eps).rating]}`}>{rupiah(r.eps)}</td>
                <Cell v={r.per} rated={RATE.per(r.per)} d={1} />
                <Cell v={r.pbv} rated={RATE.pbv(r.pbv)} />
                <Cell v={r.roe} rated={RATE.roe(r.roe)} d={1} />
                <Cell v={r.npm} rated={RATE.npm(r.npm)} d={1} />
                <Cell v={r.der} rated={RATE.der(r.der, r.bank)} />
                <Cell v={r.currentRatio} rated={RATE.currentRatio(r.currentRatio)} />
                <Cell v={r.dividendYield} rated={RATE.dividendYield(r.dividendYield)} />
                <td className="px-3 py-2 text-right num">{r.score.points}/{r.score.max}</td>
              </tr>
            ))}
            {!shown.length && (
              <tr><td colSpan={COLUMNS.length} className="px-3 py-8 text-center text-sm text-muted">Tidak ada saham yang memenuhi kriteria.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted">
        Klik kode saham untuk membuka rasionya. Warna mengikuti ambang di tab Materi; arahkan kursor ke angka untuk melihat labelnya.
        PER dan PBV ikut bergerak mengikuti harga simulasi, sedangkan laba dan ekuitas tetap (data tahunan).
      </p>
    </div>
  );
}
