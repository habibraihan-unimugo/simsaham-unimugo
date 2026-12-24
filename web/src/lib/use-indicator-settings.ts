"use client";

import { useCallback, useState } from "react";
import type { MaPeriod, MaType } from "./indicators";

export interface IndicatorSettings {
  ma: Record<MaPeriod, boolean>;
  maType: MaType;
  bollinger: boolean;
  rsi: boolean;
  adx: boolean;
}

const KEY = "simsaham.indikator.v1";
const DEFAULTS: IndicatorSettings = {
  ma: { 5: true, 20: true, 50: false, 100: false },
  maType: "SMA",
  bollinger: true,
  rsi: true,
  adx: false,
};

function load(): IndicatorSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<IndicatorSettings> | null;
    return saved ? { ...DEFAULTS, ...saved, ma: { ...DEFAULTS.ma, ...saved.ma } } : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
}

/** Pilihan indikator yang tampil. Hanya preferensi tampilan, jadi cukup disimpan di browser ini. */
export function useIndicatorSettings() {
  const [settings, setSettings] = useState<IndicatorSettings>(() => (typeof window === "undefined" ? DEFAULTS : load()));
  const update = useCallback((change: (s: IndicatorSettings) => IndicatorSettings) => {
    setSettings((old) => {
      const next = change(old);
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        // Penyimpanan penuh atau diblokir: pilihan tetap berlaku sampai halaman ditutup.
      }
      return next;
    });
  }, []);
  return [settings, update] as const;
}
