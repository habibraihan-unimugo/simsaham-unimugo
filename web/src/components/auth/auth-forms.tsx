"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button, Field, Notice } from "@/components/ui";
import { supabaseBrowser } from "@/lib/supabase/client";

const MESSAGES: Record<string, string> = {
  invalid_credentials: "Email atau kata sandi salah.",
  email_not_confirmed: "Email belum dikonfirmasi. Buka tautan yang kami kirim ke email Anda.",
  weak_password: "Kata sandi terlalu lemah. Gunakan minimal 8 karakter.",
  same_password: "Kata sandi baru harus berbeda dari yang lama.",
  over_email_send_rate_limit: "Terlalu banyak email dikirim. Coba lagi beberapa saat lagi.",
  over_request_rate_limit: "Terlalu banyak percobaan. Coba lagi beberapa saat lagi.",
};
const explain = (e: { code?: string }) => MESSAGES[e.code ?? ""] ?? "Permintaan gagal. Periksa koneksi lalu coba lagi.";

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
        setError(explain(err as { code?: string }));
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

export function LoginForm() {
  const router = useRouter();
  const f = useSubmit(async (form) => {
    const { error } = await supabaseBrowser().auth.signInWithPassword({ email: text(form, "email"), password: String(form.get("password")) });
    if (error) throw error;
    router.replace("/");
    router.refresh();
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

export function RegisterForm() {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const router = useRouter();
  const f = useSubmit(async (form) => {
    const email = text(form, "email");
    const { data, error } = await supabaseBrowser().auth.signUp({
      email,
      password: String(form.get("password")),
      options: { data: { full_name: text(form, "full_name") }, emailRedirectTo: `${location.origin}/auth/callback` },
    });
    if (error) throw error;
    if (data.session) {
      router.replace("/");
      router.refresh();
    } else setSentTo(email);
  });
  if (sentTo) {
    return <Notice tone="ok">Tautan konfirmasi sudah dikirim ke {sentTo}. Buka tautan itu untuk mengaktifkan akun.</Notice>;
  }
  return (
    <form onSubmit={f.onSubmit} className="space-y-4">
      <Field label="Nama lengkap" hint="Nama ini dilihat dosen di daftar peserta dan peringkat.">
        <input className="field" name="full_name" autoComplete="name" maxLength={120} required />
      </Field>
      <Email />
      <Password isNew />
      {f.error && <Notice tone="error">{f.error}</Notice>}
      <Button type="submit" variant="primary" className="w-full" disabled={f.busy}>{f.busy ? "Mendaftar…" : "Daftar"}</Button>
    </form>
  );
}

export function ForgotForm() {
  const [sent, setSent] = useState(false);
  const f = useSubmit(async (form) => {
    const { error } = await supabaseBrowser().auth.resetPasswordForEmail(text(form, "email"), {
      redirectTo: `${location.origin}/auth/callback?next=/reset-password`,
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
  const f = useSubmit(async (form) => {
    const { error } = await supabaseBrowser().auth.updateUser({ password: String(form.get("password")) });
    if (error) throw error;
    router.replace("/");
  });
  return (
    <form onSubmit={f.onSubmit} className="space-y-4">
      <Password isNew label="Kata sandi baru" />
      {f.error && <Notice tone="error">{f.error}</Notice>}
      <Button type="submit" variant="primary" className="w-full" disabled={f.busy}>Simpan kata sandi</Button>
    </form>
  );
}

export function LogoutButton() {
  return (
    <Button
      onClick={async () => {
        await supabaseBrowser().auth.signOut({ scope: "local" });
        // Muat penuh (bukan router) agar seluruh state milik akun ini terbuang.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        location.assign("/login");
      }}
    >
      Keluar
    </Button>
  );
}
