import type { Metadata } from "next";
import { ResetForm } from "@/components/auth/auth-forms";
import { AuthShell } from "@/components/auth/auth-shell";
import { requireProfile } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Kata sandi baru" };

export default async function ResetPage() {
  await requireProfile();
  return (
    <AuthShell title="Buat kata sandi baru">
      <ResetForm />
    </AuthShell>
  );
}
