"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { supabaseBrowser } from "./supabase/client";

/** Watchlist akun yang sedang masuk; tersimpan di database sehingga sama di perangkat mana pun. */
export function useWatchlist() {
  const [symbols, setSymbols] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const current = useRef(symbols);
  useEffect(() => {
    current.current = symbols;
  }, [symbols]);

  useEffect(() => {
    let current = true;
    void supabaseBrowser()
      .from("watchlist")
      .select("symbol")
      .returns<{ symbol: string }[]>()
      .then(({ data }) => {
        if (current && data) setSymbols(new Set(data.map((r) => r.symbol)));
      });
    return () => {
      current = false;
    };
  }, []);

  const toggle = useCallback(async (symbol: string) => {
    // Updater setState baru dijalankan saat render, jadi arahnya ditentukan dari state yang sedang tampil.
    const watch = !current.current.has(symbol);
    setSymbols((old) => {
      const next = new Set(old);
      if (watch) next.add(symbol);
      else next.delete(symbol);
      return next;
    });
    setError(null);
    const { error } = await supabaseBrowser().rpc("set_watch", { p_symbol: symbol, p_watch: watch });
    if (error) {
      setError("Watchlist gagal disimpan. Coba lagi.");
      setSymbols((old) => {
        const next = new Set(old);
        if (watch) next.delete(symbol);
        else next.add(symbol);
        return next;
      });
    }
  }, []);

  return { symbols, toggle, error };
}
