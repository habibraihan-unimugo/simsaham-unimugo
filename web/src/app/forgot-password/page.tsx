import type { Metadata } from "next";
import Link from "next/link";
import { ForgotForm } from "@/components/auth/auth-forms";
import { AuthShell } from "@/components/auth/auth-shell";

export const metadata: Metadata = { title: "Lupa kata sandi" };

export default function ForgotPage() {
  return (
    <AuthShell title="Atur ulang kata sandi" footer={<Link className="text-accent underline" href="/login/dosen">Kembali ke halaman masuk</Link>}>
      <ForgotForm />
    </AuthShell>
  );
}
