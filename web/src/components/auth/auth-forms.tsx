"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Button, Field, Notice } from "@/components/ui";
import { engineUrl } from "@/lib/env";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { Role } from "@/lib/types";

const MESSAGES: Record<string, string> = {
  invalid_credentials: "Email atau kata sandi salah.",
  email_not_confirmed: "Email belum dikonfirmasi. Buka tautan yang kami kirim ke email Anda.",
  weak_password: "Kata sandi terlalu lemah. Gunakan minimal 8 karakter.",
  same_password: "Kata sandi baru harus berbeda dari yang lama.",
  over_email_send_rate_limit: "Terlalu banyak email dikirim. Coba lagi beberapa saat lagi.",
  over_request_rate_limit: "Terlalu banyak percobaan. Coba lagi beberapa saat lagi.",
};
const explain = (e: unknown) =>
  e instanceof LoginError ? e.message : (MESSAGES[(e as { code?: string }).code ?? ""] ?? "Permintaan gagal. Periksa koneksi lalu coba lagi.");

/** Penolakan dari engine dengan pesan yang siap ditampilkan. */
class LoginError extends Error {}

function useSubmit(action: (form: FormData) => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return {
    busy,
    error,
    async onSubmit(e: FormEvent<HTMLFormElement>) {
      e.preventDefault();
      setBusy(true);
      setError(null);
      try {
        await action(new FormData(e.currentTarget));
      } catch (err) {
        setError(explain(err));
      } finally {
        setBusy(false);
      }
    },
  };
}

const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

const Email = () => (
  <Field label="Email">
    <input className="field" name="email" type="email" autoComplete="email" required />
  </Field>
);
const Password = ({ isNew, label = "Kata sandi" }: { isNew?: boolean; label?: string }) => (
  <Field label={label} hint={isNew ? "Minimal 8 karakter." : undefined}>
    <input className="field" name="password" type="password" autoComplete={isNew ? "new-password" : "current-password"} minLength={isNew ? 8 : undefined} required />
  </Field>
);

/** Mahasiswa masuk dengan NIM saja. Engine memeriksa daftar kelas lalu mengembalikan sesi Supabase. */
export function NimForm() {
  const router = useRouter();
  const f = useSubmit(async (form) => {
    const res = await fetch(`${engineUrl()}/auth/nim`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nim: text(form, "nim") }),
    });
    const reply = (await res.json()) as { access_token: string; refresh_token: string; error?: string };
    if (!res.ok) throw new LoginError(reply.error ?? "Gagal masuk. Coba lagi sebentar lagi.");
    const { error } = await supabaseBrowser().auth.setSession(reply);
    if (error) throw error;
    router.replace("/student");
  });
  return (
    <form onSubmit={f.onSubmit} className="space-y-4">
      <Field label="NIM">
        <input className="field font-mono uppercase" name="nim" autoComplete="username" autoCapitalize="characters" spellCheck={false} minLength={3} maxLength={30} required autoFocus />
      </Field>
      {f.error && <Notice tone="error">{f.error}</Notice>}
      <Button type="submit" variant="primary" className="w-full" disabled={f.busy}>{f.busy ? "Memeriksa…" : "Masuk"}</Button>
    </form>
  );
}

export function LoginForm() {
  const router = useRouter();
  const f = useSubmit(async (form) => {
    const { error } = await supabaseBrowser().auth.signInWithPassword({ email: text(form, "email"), password: String(form.get("password")) });
    if (error) throw error;
    router.replace("/");
  });
  return (
    <form onSubmit={f.onSubmit} className="space-y-4">
      <Email />
      <Password />
      {f.error && <Notice tone="error">{f.error}</Notice>}
      <Button type="submit" variant="primary" className="w-full" disabled={f.busy}>{f.busy ? "Memeriksa…" : "Masuk"}</Button>
    </form>
  );
}

export function ForgotForm() {
  const [sent, setSent] = useState(false);
  const f = useSubmit(async (form) => {
    const { error } = await supabaseBrowser().auth.resetPasswordForEmail(text(form, "email"), {
      redirectTo: `${location.origin}/reset-password`,
    });
    if (error) throw error;
    setSent(true);
  });
  if (sent) return <Notice tone="ok">Bila email itu terdaftar, tautan untuk mengatur ulang kata sandi sudah dikirim.</Notice>;
  return (
    <form onSubmit={f.onSubmit} className="space-y-4">
      <Email />
      {f.error && <Notice tone="error">{f.error}</Notice>}
      <Button type="submit" variant="primary" className="w-full" disabled={f.busy}>Kirim tautan</Button>
    </form>
  );
}

export function ResetForm() {
  const router = useRouter();
  // Tautan dari email membawa kode yang ditukar otomatis menjadi sesi oleh klien Supabase.
  const [ready, setReady] = useState<boolean | null>(null);
  useEffect(() => {
    void supabaseBrowser().auth.getSession().then(({ data }) => setReady(!!data.session));
  }, []);
  const f = useSubmit(async (form) => {
    const { error } = await supabaseBrowser().auth.updateUser({ password: String(form.get("password")) });
    if (error) throw error;
    router.replace("/");
  });
  if (ready === false) {
    return <Notice tone="warn">Tautan ini sudah dipakai, kedaluwarsa, atau dibuka di browser lain. Minta tautan baru lewat halaman lupa kata sandi.</Notice>;
  }
  return (
    <form onSubmit={f.onSubmit} className="space-y-4">
      <Password isNew label="Kata sandi baru" />
      {f.error && <Notice tone="error">{f.error}</Notice>}
      <Button type="submit" variant="primary" className="w-full" disabled={f.busy}>Simpan kata sandi</Button>
    </form>
  );
}

export function LogoutButton({ role }: { role: Role }) {
  return (
    <Button
      onClick={async () => {
        await supabaseBrowser().auth.signOut({ scope: "local" });
        // Muat penuh (bukan router) agar seluruh state milik akun ini terbuang.
        location.assign(role === "lecturer" ? "/login/dosen" : "/login");
      }}
    >
      Keluar
    </Button>
  );
}
