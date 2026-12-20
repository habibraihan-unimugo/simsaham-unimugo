import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { LecturerDesk } from "@/components/lecturer/lecturer-desk";
import { requireProfile, supabaseServer } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Kontrol sesi" };

export default async function LecturerSessionPage({ params }: PageProps<"/lecturer/sessions/[id]">) {
  const profile = await requireProfile("lecturer");
  const { id } = await params;
  const supabase = await supabaseServer();
  const { data } = await supabase.from("simulation_sessions").select("class_id").eq("id", id).maybeSingle<{ class_id: string }>();
  if (!data) notFound();
  return <AppShell profile={profile} wide><LecturerDesk sessionId={id} classId={data.class_id} /></AppShell>;
}
