"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Button, Notice } from "@/components/ui";
import { supabaseBrowser } from "@/lib/supabase/client";

/** Formulir kecil yang memanggil satu RPC database lalu menyegarkan halaman. */
export function RpcForm({ fn, param, submit, children }: { fn: string; param: string; submit: string; children: ReactNode }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="space-y-3 p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        setBusy(true);
        setError(null);
        const { error } = await supabaseBrowser().rpc(fn, { [param]: String(new FormData(form).get(param) ?? "") });
        setBusy(false);
        if (error) return setError(error.message);
        form.reset();
        router.refresh();
      }}
    >
      {children}
      {error && <Notice tone="error">{error}</Notice>}
      <Button type="submit" variant="primary" disabled={busy}>{submit}</Button>
    </form>
  );
}
