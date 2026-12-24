"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MarketChart } from "@/components/market/market-chart";
import { IndexPanel } from "@/components/market/index-panel";
import { FundamentalPanel } from "@/components/fundamental/fundamental-panel";
import { MarketHeader } from "@/components/market/market-header";
import { Watchlist } from "@/components/market/watchlist";
import { Empty, Panel, Stat } from "@/components/ui";
import { num, percentSigned, tone } from "@/lib/format";
import { useMarket } from "@/lib/market/use-market";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { AuditRow, FeedOrder, LeaderboardRow } from "@/lib/types";
import { ControlPanel } from "./control-panel";
import { AuditLog, Leaderboard, TradeFeed } from "./tables";

const FEED_LIMIT = 200;

/** Menjalankan `fn` paling sering sekali per `ms`, dengan panggilan terakhir selalu terlaksana. */
function useThrottled(fn: () => void, ms: number) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const last = useRef(0);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    },
    [],
  );
  return useCallback(() => {
    if (timer.current) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      last.current = Date.now();
      fn();
    }, Math.max(0, last.current + ms - Date.now()));
  }, [fn, ms]);
}

export function LecturerDesk({ sessionId, classId }: { sessionId: string; classId: string }) {
  const { market, state } = useMarket(sessionId);
  const [board, setBoard] = useState<LeaderboardRow[]>([]);
  const [feed, setFeed] = useState<FeedOrder[]>([]);
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const { session, presence, connection } = state;

  const loadBoard = useCallback(async () => {
    const { data } = await supabaseBrowser().rpc("get_leaderboard", { p_session_id: sessionId });
    if (data) setBoard(data as LeaderboardRow[]);
  }, [sessionId]);
  const refreshBoard = useThrottled(loadBoard, 2_000);

  // Setiap tick, setiap order, dan mahasiswa yang baru masuk dapat mengubah peringkat.
  const seq = session?.seq;
  useEffect(() => {
    if (seq !== undefined) refreshBoard();
  }, [seq, presence.online, refreshBoard]);

  // Muat ulang feed saat tersambung kembali (bisa ada yang terlewat) dan setelah reset.
  const runNo = session?.runNo;
  useEffect(() => {
    let current = true;
    void supabaseBrowser()
      .rpc("get_trade_feed", { p_session_id: sessionId, p_limit: FEED_LIMIT })
      .then(({ data }) => {
        if (current && data) setFeed(data as FeedOrder[]);
      });
    const off = market.onOrder((o) => {
      setFeed((old) => [o, ...old.filter((x) => x.id !== o.id)].slice(0, FEED_LIMIT));
      refreshBoard();
    });
    return () => {
      current = false;
      off();
    };
  }, [market, sessionId, runNo, connection, refreshBoard]);

  // STEP tidak mengubah status, jadi nomor tick saat dijeda ikut menjadi pemicu.
  const status = session?.status;
  const speed = session?.speed;
  const stepKey = status === "PAUSED" ? seq : 0;
  useEffect(() => {
    let current = true;
    void supabaseBrowser()
      .from("audit_logs")
      .select("id, actor_name, action, payload_json, created_at")
      .eq("session_id", sessionId)
      .order("id", { ascending: false })
      .limit(100)
      .returns<AuditRow[]>()
      .then(({ data }) => {
        if (current && data) setAudit(data);
      });
    return () => {
      current = false;
    };
  }, [sessionId, status, speed, runNo, stepKey, connection]);

  const online = useMemo(() => new Set(presence.students.map((s) => s.id)), [presence.students]);
  const average = board.length ? board.reduce((n, r) => n + r.returnPct, 0) / board.length : 0;
  const trades = board.reduce((n, r) => n + r.trades, 0);

  return (
    <div className="space-y-4">
      <MarketHeader state={state} back={{ href: `/lecturer/class?id=${classId}`, label: "Kembali ke kelas" }} />
      {session && (
        <Panel title="Kontrol pasar" action={<Link className="text-sm text-accent underline" href={`/replay?id=${sessionId}`}>Tinjau ulang riwayat</Link>}>
          <ControlPanel session={session} />
        </Panel>
      )}
      <Panel>
        <div className="grid grid-cols-3 divide-x divide-line">
          <Stat label="Mahasiswa online" testId="online" value={`${num(presence.online)} dari ${num(board.length)}`} />
          <Stat label="Transaksi tereksekusi" value={num(trades)} />
          <Stat label="Rata-rata imbal hasil" value={<span className={tone(average)}>{percentSigned(average)}</span>} />
        </div>
      </Panel>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Panel title="Peringkat portofolio"><Leaderboard rows={board} online={online} /></Panel>
        <Panel title="Transaksi langsung"><TradeFeed orders={feed} /></Panel>
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[240px_minmax(0,1fr)] xl:grid-cols-[240px_minmax(0,1fr)_380px]">
        <div className="space-y-4">
          {session && state.stocks.length > 0 && <IndexPanel session={session} stocks={state.stocks} />}
          <Panel title="Saham">
            {state.stocks.length
              ? <Watchlist stocks={state.stocks} selected={state.symbol} onSelect={(s) => market.setView(s, state.timeframe)} />
              : <Empty>Memuat…</Empty>}
          </Panel>
        </div>
        <MarketChart market={market} state={state} />
        <Panel title="Catatan audit" className="lg:max-xl:col-span-2"><AuditLog rows={audit} /></Panel>
      </div>
      {state.stocks.length > 0 && (
        <FundamentalPanel stocks={state.stocks} selected={state.symbol} onSelect={(s) => market.setView(s, state.timeframe)} />
      )}
    </div>
  );
}
