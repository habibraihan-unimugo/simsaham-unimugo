import Link from "next/link";
import { Empty, StatusBadge } from "@/components/ui";
import { date } from "@/lib/format";
import type { SessionStatus } from "@/lib/types";

export interface SessionListItem {
  id: string;
  name: string;
  status: SessionStatus;
  trading_days: number;
  sim_start_time: string;
}

export function SessionList({ sessions, base, empty }: { sessions: SessionListItem[]; base: string; empty: string }) {
  if (!sessions.length) return <Empty>{empty}</Empty>;
  return (
    <ul className="divide-y divide-line">
      {sessions.map((s) => (
        <li key={s.id}>
          <Link href={`${base}?id=${s.id}`} className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-raised">
            <span className="min-w-0">
              <span className="block truncate font-medium">{s.name}</span>
              <span className="text-xs text-muted">{s.trading_days} hari bursa, mulai {date(s.sim_start_time)}</span>
            </span>
            <StatusBadge status={s.status} />
          </Link>
        </li>
      ))}
    </ul>
  );
}
