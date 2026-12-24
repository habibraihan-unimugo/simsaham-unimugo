"use client";

import { useState } from "react";
import { Empty, Panel } from "@/components/ui";
import { FINANCIALS, FUNDAMENTAL_SOURCE } from "@/lib/fundamental-data";
import { groupMedians, ratios } from "@/lib/fundamentals";
import type { Portfolio, SessionInfo, Stock } from "@/lib/types";
import { FairValue } from "./fair-value";
import { FundamentalNotes } from "./fundamental-notes";
import { PortfolioEval } from "./portfolio-eval";
import { RatioView } from "./ratio-view";
import { Screener, type Row } from "./screener";

const TABS = { ratio: "Rasio", screen: "Perbandingan", value: "Nilai wajar", portfolio: "Evaluasi portofolio", notes: "Materi" } as const;
type Tab = keyof typeof TABS;

/**
 * Analisis fundamental saham terpilih atas data ilustrasi dan harga simulasi sesi.
 * Tab evaluasi portofolio hanya muncul bila `portfolio` diberikan (halaman mahasiswa).
 */
export function FundamentalPanel({ stocks, selected, onSelect, portfolio }: {
  stocks: Stock[];
  selected: string | null;
  onSelect: (symbol: string) => void;
  portfolio?: { session: SessionInfo; me: Portfolio };
}) {
  const [tab, setTab] = useState<Tab>("ratio");
  // Dihitung ulang tiap tick: hanya harga yang berubah, dan jumlah sahamnya kecil.
  const rows: Row[] = stocks.flatMap((stock) => {
    const fin = FINANCIALS[stock.symbol];
    const r = fin && ratios(fin, stock.price);
    return r ? [{ stock, r }] : [];
  });
  const all = rows.map((x) => x.r);
  const current = rows.find((x) => x.stock.symbol === selected);
  const medians = current && groupMedians(all, current.r.bank);

  return (
    <Panel
      title="Analisis fundamental"
      action={<span className="rounded-full border border-warn px-2 py-0.5 text-xs text-warn">Data ilustrasi</span>}
    >
      <div role="group" aria-label="Tampilan fundamental" className="flex gap-1 overflow-x-auto border-b border-line px-2">
        {(Object.keys(TABS) as Tab[]).filter((t) => t !== "portfolio" || portfolio).map((t) => (
          <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)}
            className="min-h-11 border-b-2 border-transparent px-3 text-sm whitespace-nowrap text-muted aria-pressed:border-accent aria-pressed:font-semibold aria-pressed:text-ink">
            {TABS[t]}{(t === "ratio" || t === "value") && current && ` · ${selected}`}
          </button>
        ))}
      </div>
      <p className="border-b border-line bg-warn-bg px-4 py-2 text-xs text-warn">
        {FUNDAMENTAL_SOURCE} Laba, ekuitas, dan dividen tetap; harga mengikuti simulasi, jadi PER, PBV, dan dividend yield ikut bergerak.
      </p>
      {tab === "notes" ? <FundamentalNotes />
        : tab === "portfolio" && portfolio ? (
          <PortfolioEval session={portfolio.session} me={portfolio.me} stocks={stocks}
            ratiosOf={(symbol) => rows.find((x) => x.stock.symbol === symbol)?.r ?? null}
            onPick={(symbol) => { onSelect(symbol); setTab("ratio"); }} />
        )
        : tab === "screen" ? (
          <Screener rows={rows} selected={selected} onPick={(symbol) => { onSelect(symbol); setTab("ratio"); }} />
        )
        : !current || !medians ? <Empty>{selected ? `Data fundamental ${selected} belum tersedia.` : "Pilih saham di daftar."}</Empty>
        : tab === "ratio" ? <RatioView stock={current.stock} r={current.r} medians={medians} />
        : <FairValue key={selected} r={current.r} medians={medians} />}
    </Panel>
  );
}
