import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { Replay } from "@/components/market/replay";
import { requireProfile, supabaseServer } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Tinjau ulang" };

export default async function ReplayPage({ params }: PageProps<"/sessions/[id]/replay">) {
  const profile = await requireProfile();
  const { id } = await params;
  const supabase = await supabaseServer();
  const { data } = await supabase
    .from("simulation_sessions")
    .select("name, run_no, session_stocks(symbol)")
    .eq("id", id)
    .maybeSingle<{ name: string; run_no: number; session_stocks: { symbol: string }[] }>();
  if (!data) notFound();
  return (
    <AppShell profile={profile} wide>
      <Link href={`/${profile.role}/sessions/${id}`} className="text-sm text-accent underline">Kembali ke sesi</Link>
      <h1 className="mb-4 text-xl font-semibold text-balance">Tinjau ulang: {data.name}</h1>
      <Replay sessionId={id} runNo={data.run_no} symbols={data.session_stocks.map((s) => s.symbol).sort()} />
    </AppShell>
  );
}
