"use client";

import Link from "next/link";
import { ById, Guard } from "@/components/guard";
import { LecturerDesk } from "@/components/lecturer/lecturer-desk";
import { Replay } from "@/components/market/replay";
import { TradingDesk } from "@/components/market/trading-desk";
import { supabaseBrowser } from "@/lib/supabase/client";

type SessionRow = { class_id: string; name: string; run_no: number; session_stocks: { symbol: string }[] };

const loadSession = (id: string) =>
  supabaseBrowser().from("simulation_sessions").select("class_id, name, run_no, session_stocks(symbol)").eq("id", id).maybeSingle<SessionRow>();

export function StudentSession() {
  return <Guard role="student" wide>{() => <ById load={loadSession}>{(_, id) => <TradingDesk key={id} sessionId={id} />}</ById>}</Guard>;
}

export function LecturerSession() {
  return (
    <Guard role="lecturer" wide>
      {() => <ById load={loadSession}>{(s, id) => <LecturerDesk key={id} sessionId={id} classId={s.class_id} />}</ById>}
    </Guard>
  );
}

export function ReplaySession() {
  return (
    <Guard wide>
      {(profile) => (
        <ById load={loadSession}>
          {(s, id) => (
            <>
              <Link href={`/${profile.role}/session?id=${id}`} className="text-sm text-accent underline">Kembali ke sesi</Link>
              <h1 className="mb-4 text-xl font-semibold text-balance">Tinjau ulang: {s.name}</h1>
              <Replay key={id} sessionId={id} runNo={s.run_no} symbols={s.session_stocks.map((k) => k.symbol).sort()} />
            </>
          )}
        </ById>
      )}
    </Guard>
  );
}
