import type { Metadata } from "next";
import Link from "next/link";
import { RegisterForm } from "@/components/auth/auth-forms";
import { AuthShell } from "@/components/auth/auth-shell";

export const metadata: Metadata = { title: "Daftar" };

export default function RegisterPage() {
  return (
    <AuthShell title="Buat akun" footer={<p>Sudah punya akun? <Link className="text-accent underline" href="/login">Masuk</Link></p>}>
      <RegisterForm />
    </AuthShell>
  );
}
