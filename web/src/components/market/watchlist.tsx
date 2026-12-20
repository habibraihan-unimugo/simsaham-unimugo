"use client";

import { num, percentSigned, short, tone } from "@/lib/format";
import type { Stock } from "@/lib/types";

export function Watchlist({ stocks, selected, onSelect }: { stocks: Stock[]; selected: string | null; onSelect: (symbol: string) => void }) {
  return (
    <ul className="max-h-[560px] divide-y divide-line overflow-y-auto">
      {stocks.map((s) => {
        const change = s.prevClose ? (s.price / s.prevClose - 1) * 100 : 0;
        return (
          <li key={s.symbol}>
            <button
              type="button"
              data-testid={`quote-${s.symbol}`}
              data-price={s.price}
              aria-pressed={s.symbol === selected}
              onClick={() => onSelect(s.symbol)}
              className="flex w-full items-center justify-between gap-3 px-4 py-2 text-left hover:bg-raised aria-pressed:bg-raised aria-pressed:shadow-[inset_2px_0_0_var(--accent)]"
            >
              <span className="min-w-0">
                <span className="block font-mono text-sm font-semibold">{s.symbol}</span>
                <span className="block truncate text-xs text-muted">{s.name}</span>
              </span>
              <span className="text-right">
                <span className="num block text-sm font-medium">{num(s.price)}</span>
                <span className={`num block text-xs ${tone(change)}`}>{percentSigned(change)}</span>
              </span>
              <span className="sr-only">Volume pasar {short(s.volume)} lembar</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
