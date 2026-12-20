"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { supabaseBrowser } from "../supabase/client";
import { MarketConnection } from "./connection";

export function useMarket(sessionId: string) {
  const [market] = useState(() => new MarketConnection(supabaseBrowser(), sessionId));
  useEffect(() => {
    market.start();
    return () => market.stop();
  }, [market]);
  const state = useSyncExternalStore(market.subscribe, market.getState, market.getState);
  return { market, state };
}
