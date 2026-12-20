import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/auth/auth-forms";
import { AuthShell } from "@/components/auth/auth-shell";
import { Notice } from "@/components/ui";
import { currentProfile } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Masuk" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  if (await currentProfile()) redirect("/");
  const { pesan } = await searchParams;
  return (
    <AuthShell
      title="Masuk ke simulasi"
      footer={
        <>
          <p>Belum punya akun? <Link className="text-accent underline" href="/register">Daftar</Link></p>
          <p><Link className="text-accent underline" href="/forgot-password">Lupa kata sandi</Link></p>
        </>
      }
    >
      {pesan === "tautan" && (
        <div className="mb-4">
          <Notice tone="warn">Tautan dibuka di perangkat lain atau sudah dipakai. Bila baru mendaftar, email Anda sudah terkonfirmasi dan Anda bisa langsung masuk.</Notice>
        </div>
      )}
      <LoginForm />
    </AuthShell>
  );
}
