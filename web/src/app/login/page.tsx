import type { Metadata } from "next";
import Link from "next/link";
import { NimForm } from "@/components/auth/auth-forms";
import { AuthShell } from "@/components/auth/auth-shell";
import { HomeRedirect } from "@/components/pages/home-redirect";

export const metadata: Metadata = { title: "Masuk" };

export default function LoginPage() {
  return (
    <AuthShell title="Masuk ke simulasi" footer={<Link className="text-accent underline" href="/login/dosen">Masuk sebagai dosen</Link>}>
      <HomeRedirect quiet />
      <NimForm />
    </AuthShell>
  );
}
