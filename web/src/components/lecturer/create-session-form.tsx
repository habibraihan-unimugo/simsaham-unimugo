"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Field, Notice } from "@/components/ui";
import { num } from "@/lib/format";
import { supabaseBrowser } from "@/lib/supabase/client";

export interface StockOption { symbol: string; name: string; sector: string; base_price: number }

const DEFAULTS = ["BBCA", "BBRI", "TLKM", "ASII", "ANTM", "UNVR", "KLBF", "GOTO"];
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());

export function CreateSessionForm({ classId, stocks }: { classId: string; stocks: StockOption[] }) {
  const router = useRouter();
  const [picked, setPicked] = useState(() => new Set(DEFAULTS));
  const [days, setDays] = useState(5);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sectors = Map.groupBy(stocks, (s) => s.sector);

  const toggle = (symbol: string) =>
    setPicked((old) => {
      const next = new Set(old);
      if (!next.delete(symbol)) next.add(symbol);
      return next;
    });

  return (
    <form
      className="space-y-4 p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        setBusy(true);
        setError(null);
        const { data, error } = await supabaseBrowser().rpc("create_session", {
          p_class_id: classId,
          p_name: form.get("name"),
          p_symbols: [...picked],
          p_start_date: form.get("start"),
          p_trading_days: days,
        });
        if (error) {
          setBusy(false);
          return setError(error.message);
        }
        router.push(`/lecturer/session?id=${data}`);
      }}
    >
      <Field label="Nama sesi">
        <input className="field" name="name" required maxLength={120} placeholder="Pertemuan 1" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Tanggal mulai simulasi">
          <input className="field" name="start" type="date" required defaultValue={today()} suppressHydrationWarning />
        </Field>
        <Field label="Durasi (hari bursa)">
          <input className="field" type="number" min={1} max={250} required value={days || ""} onChange={(e) => setDays(e.target.valueAsNumber || 0)} />
        </Field>
      </div>
      <p className="text-xs text-muted">
        {days > 0 && `Sekitar ${num(Math.max(1, Math.round(days * 5.5)))} menit nyata pada kecepatan 1x, atau ${num(Math.max(1, Math.round((days * 5.5) / 20)))} menit pada 20x. `}
        Tanggal akhir pekan dilewati otomatis.
      </p>
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Saham yang tersedia ({picked.size})</legend>
        <div className="space-y-3">
          {[...sectors].map(([sector, list]) => (
            <div key={sector}>
              <div className="mb-1 text-xs text-muted">{sector}</div>
              <div className="flex flex-wrap gap-1.5">
                {list.map((s) => (
                  <label key={s.symbol} title={`${s.name}, harga awal Rp${num(s.base_price)}`} className="cursor-pointer rounded-md border border-line px-2.5 py-1.5 font-mono text-sm has-checked:border-accent has-checked:bg-accent has-checked:text-accent-ink has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent">
                    <input type="checkbox" className="sr-only" checked={picked.has(s.symbol)} onChange={() => toggle(s.symbol)} />
                    {s.symbol}
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
      </fieldset>
      {error && <Notice tone="error">{error}</Notice>}
      <Button type="submit" variant="primary" disabled={busy || picked.size === 0 || days < 1}>Buat sesi</Button>
    </form>
  );
}
