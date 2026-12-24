"use client";

import { useState } from "react";
import { num, percentSigned, short, tone } from "@/lib/format";
import { CATEGORIES, type Category, type Stock } from "@/lib/types";
import { useWatchlist } from "@/lib/use-watchlist";

type Filter = "ALL" | "WATCH" | Category;

export function Watchlist({ stocks, selected, onSelect }: { stocks: Stock[]; selected: string | null; onSelect: (symbol: string) => void }) {
  const watch = useWatchlist();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("ALL");
  const q = query.trim().toLowerCase();
  const shown = stocks.filter(
    (s) =>
      (filter === "ALL" || (filter === "WATCH" ? watch.symbols.has(s.symbol) : s.category === filter)) &&
      (!q || s.symbol.toLowerCase().includes(q) || s.name.toLowerCase().includes(q)),
  );
  const present = CATEGORIES.filter((c) => stocks.some((s) => s.category === c));

  return (
    <div>
      <div className="grid gap-2 border-b border-line p-2">
        <input className="field min-h-9 py-1 text-sm" type="search" aria-label="Cari saham" placeholder="Cari kode/nama" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select className="field min-h-9 py-1 text-sm" aria-label="Kelompok saham" value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>
          <option value="ALL">Semua ({stocks.length})</option>
          <option value="WATCH">Watchlist ({stocks.filter((s) => watch.symbols.has(s.symbol)).length})</option>
          {present.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </div>
      {watch.error && <p role="alert" className="px-4 py-2 text-xs text-down">{watch.error}</p>}
      <ul className="max-h-[560px] divide-y divide-line overflow-y-auto">
        {shown.map((s) => {
          const change = s.prevClose ? (s.price / s.prevClose - 1) * 100 : 0;
          const starred = watch.symbols.has(s.symbol);
          return (
            <li key={s.symbol} className="flex items-stretch">
              <button
                type="button"
                data-testid={`quote-${s.symbol}`}
                data-price={s.price}
                aria-pressed={s.symbol === selected}
                onClick={() => onSelect(s.symbol)}
                className="flex min-w-0 flex-1 items-center justify-between gap-3 py-2 pl-4 text-left hover:bg-raised aria-pressed:bg-raised aria-pressed:shadow-[inset_2px_0_0_var(--accent)]"
              >
                <span className="min-w-0">
                  <span className="block font-mono text-sm font-semibold">{s.symbol}</span>
                  <span className="block truncate text-xs text-muted">{s.name}</span>
                  <span className="block truncate text-[0.7rem] text-muted">{s.category} · {s.sector}</span>
                </span>
                <span className="text-right">
                  <span className="num block text-sm font-medium">{num(s.price)}</span>
                  <span className={`num block text-xs ${tone(change)}`}>{percentSigned(change)}</span>
                </span>
                <span className="sr-only">Volume pasar {short(s.volume)} lembar</span>
              </button>
              <button
                type="button"
                aria-pressed={starred}
                aria-label={`${starred ? "Hapus" : "Tambahkan"} ${s.symbol} ${starred ? "dari" : "ke"} watchlist`}
                onClick={() => void watch.toggle(s.symbol)}
                className={`min-w-11 px-2 text-base hover:bg-raised ${starred ? "text-warn" : "text-muted"}`}
              >
                {starred ? "★" : "☆"}
              </button>
            </li>
          );
        })}
        {!shown.length && (
          <li className="px-4 py-6 text-center text-sm text-muted">
            {filter === "WATCH" && !q ? "Watchlist masih kosong. Tekan ☆ di samping saham untuk menambahkannya." : "Tidak ada saham yang cocok."}
          </li>
        )}
      </ul>
    </div>
  );
}
