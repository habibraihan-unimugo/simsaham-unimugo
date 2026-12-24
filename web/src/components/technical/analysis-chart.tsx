"use client";

import { useMemo, useState, type ReactNode } from "react";
import { PriceChart } from "@/components/price-chart";
import { technicals } from "@/lib/indicators";
import type { Candle } from "@/lib/types";
import { useIndicatorSettings } from "@/lib/use-indicator-settings";
import { IndicatorToolbar } from "./indicator-toolbar";
import { TeachingNotes } from "./teaching-notes";
import { TechnicalReading } from "./technical-reading";

/** Grafik harga beserta indikator, pembacaan otomatis, dan materi ajar. */
export function AnalysisChart({ candles, version, label, daily, onNeedOlder, height, children }: {
  candles: Candle[];
  version: number | string;
  label: string;
  daily: boolean;
  onNeedOlder?: () => void;
  height?: number;
  /** Ditampilkan tepat di bawah grafik, sebelum pembacaan indikator. */
  children?: ReactNode;
}) {
  const [settings, setSettings] = useIndicatorSettings();
  const [hover, setHover] = useState<number | null>(null);
  const ta = useMemo(() => technicals(candles, settings.maType), [candles, settings.maType]);

  return (
    <>
      <IndicatorToolbar settings={settings} onChange={setSettings} />
      <PriceChart
        candles={candles}
        version={version}
        label={label}
        daily={daily}
        technicals={ta}
        settings={settings}
        onNeedOlder={onNeedOlder}
        onHover={setHover}
        height={height}
      />
      {children}
      <TechnicalReading candles={candles} technicals={ta} hover={hover} daily={daily} />
      <TeachingNotes />
    </>
  );
}
