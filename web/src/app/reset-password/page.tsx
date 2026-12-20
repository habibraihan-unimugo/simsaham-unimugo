import type { Metadata } from "next";
import { ResetForm } from "@/components/auth/auth-forms";
import { AuthShell } from "@/components/auth/auth-shell";

export const metadata: Metadata = { title: "Kata sandi baru" };

export default function ResetPage() {
  return (
    <AuthShell title="Buat kata sandi baru">
      <ResetForm />
    </AuthShell>
  );
}
