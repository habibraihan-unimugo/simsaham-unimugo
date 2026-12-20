import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { TradingDesk } from "@/components/market/trading-desk";
import { requireProfile, supabaseServer } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Perdagangan" };

export default async function StudentSessionPage({ params }: PageProps<"/student/sessions/[id]">) {
  const profile = await requireProfile("student");
  const { id } = await params;
  const supabase = await supabaseServer();
  const { data } = await supabase.from("simulation_sessions").select("id").eq("id", id).maybeSingle();
  if (!data) notFound();
  return <AppShell profile={profile} wide><TradingDesk sessionId={id} /></AppShell>;
}
