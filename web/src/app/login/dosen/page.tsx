import type { Metadata } from "next";
import Link from "next/link";
import { LoginForm } from "@/components/auth/auth-forms";
import { AuthShell } from "@/components/auth/auth-shell";
import { HomeRedirect } from "@/components/pages/home-redirect";

export const metadata: Metadata = { title: "Masuk dosen" };

export default function LecturerLoginPage() {
  return (
    <AuthShell
      title="Masuk sebagai dosen"
      footer={
        <>
          <p><Link className="text-accent underline" href="/login">Masuk dengan NIM</Link></p>
          <p><Link className="text-accent underline" href="/forgot-password">Lupa kata sandi</Link></p>
        </>
      }
    >
      <HomeRedirect quiet />
      <LoginForm />
    </AuthShell>
  );
}
