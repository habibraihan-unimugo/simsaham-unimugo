"use client";

import { useState } from "react";
import { th, thr } from "@/components/ui";
import { rupiah } from "@/lib/format";
import { defaultAssumptions, fixed, valuation, verdict, type Assumptions, type Medians, type Ratios } from "@/lib/fundamentals";
import { RATING_TEXT } from "./rating";

const input = "num min-h-10 w-full rounded-md border border-line bg-surface px-3 text-sm";

/** Nilai wajar dengan empat metode; asumsi bisa diubah mahasiswa. Pasang dengan key per saham agar asumsi diisi ulang. */
export function FairValue({ r, medians }: { r: Ratios; medians: Medians }) {
  const initial = defaultAssumptions(medians);
  // Disimpan sebagai teks agar kolom boleh kosong sementara diketik.
  const [form, setForm] = useState({ per: String(initial.per), pbv: String(initial.pbv), r: "12", g: "5" });
  const n = (s: string) => {
    const v = Number(s.replace(",", "."));
    return Number.isFinite(v) ? v : 0;
  };
  const a: Assumptions = { per: n(form.per), pbv: n(form.pbv), r: n(form.r) / 100, g: n(form.g) / 100 };
  const v = valuation(r, a);
  const scale = Math.max(r.price, ...v.methods.map((m) => m.value ?? 0), 1);
  const field = (key: keyof typeof form, label: string, step: string) => (
    <label className="block text-xs">
      <span className="mb-1 block font-medium">{label}</span>
      <input className={input} type="number" inputMode="decimal" step={step} value={form[key]}
        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} />
    </label>
  );
  const group = r.bank ? "bank" : "non-bank";

  if (!(r.price > 0)) return <p className="p-4 text-sm text-muted">Harga simulasi belum tersedia.</p>;

  return (
    <div className="space-y-3 p-4">
      <p className="text-xs text-muted">
        Nilai wajar (intrinsik) dihitung dengan empat pendekatan. Ubah asumsi lalu amati bagaimana kesimpulannya berubah: valuasi selalu
        bergantung pada asumsi. PER dan PBV target awalnya diisi median kelompok {group} di sesi ini.
      </p>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {field("per", "PER target (x)", "0.5")}
        {field("pbv", "PBV target (x)", "0.1")}
        {field("r", "Required return r (%)", "0.5")}
        {field("g", "Pertumbuhan dividen g (%)", "0.5")}
      </div>
      <button type="button" className="text-xs text-accent underline"
        onClick={() => setForm({ per: String(initial.per), pbv: String(initial.pbv), r: "12", g: "5" })}>
        Kembalikan asumsi awal
      </button>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-line">
            <tr>
              <th scope="col" className={th}>Metode</th>
              <th scope="col" className={th}>Asumsi</th>
              <th scope="col" className={thr}>Nilai wajar</th>
              <th scope="col" className={thr}>Selisih terhadap harga</th>
              <th scope="col" className={th}>Nilai wajar dan harga</th>
            </tr>
          </thead>
          <tbody>
            {v.methods.map((m) => {
              if (m.value == null) {
                return (
                  <tr key={m.name} className="border-b border-line last:border-0">
                    <td className="px-3 py-2 font-medium">{m.name}</td>
                    <td className="min-w-48 px-3 py-2 text-xs">{m.formula}</td>
                    <td colSpan={3} className="px-3 py-2 text-xs text-muted">{m.reason}</td>
                  </tr>
                );
              }
              const diff = (m.value / r.price - 1) * 100;
              return (
                <tr key={m.name} className="border-b border-line last:border-0">
                  <td className="px-3 py-2 font-medium whitespace-nowrap">{m.name}</td>
                  <td className="min-w-48 px-3 py-2 text-xs">{m.formula}</td>
                  <td className="px-3 py-2 text-right num">{rupiah(m.value)}</td>
                  <td className={`px-3 py-2 text-right num ${diff >= 0 ? "text-up" : "text-down"}`}>{diff >= 0 ? "+" : "\u2212"}{fixed(Math.abs(diff), 1)}%</td>
                  <td className="px-3 py-2">
                    <div className="relative h-3 min-w-28 rounded-sm bg-raised" aria-hidden>
                      <div className="h-full rounded-sm bg-accent/60" style={{ width: `${(m.value / scale) * 100}%` }} />
                      <div className="absolute -top-0.5 -bottom-0.5 w-0.5 bg-ink" style={{ left: `${(r.price / scale) * 100}%` }} />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted">Batang: nilai wajar. Garis tegak: harga simulasi sekarang.</p>
      <div className="rounded-md border border-line p-3 text-sm" aria-live="polite">
        {v.fair == null || v.marginOfSafety == null ? (
          <p>
            Tidak ada metode yang dapat dihitung untuk saham ini, karena laba dan ekuitasnya tidak positif. Harga {rupiah(r.price)} tidak
            dapat dibenarkan oleh fundamental pada data ini.
          </p>
        ) : (
          <>
            <p>
              Rata-rata nilai wajar dari {v.methods.filter((m) => m.value != null).length} metode: <b className="num">{rupiah(v.fair)}</b>,
              dibanding harga {rupiah(r.price)}. Margin of safety{" "}
              <b className={`num ${RATING_TEXT[verdict(v.marginOfSafety).rating]}`}>{fixed(v.marginOfSafety, 1)}%</b>: {verdict(v.marginOfSafety).text}
            </p>
            {v.warnings.map((w) => <p key={w} className="mt-1 text-warn">Perhatian: {w}</p>)}
          </>
        )}
        <p className="mt-2 text-xs text-muted">Alat belajar atas data ilustrasi dan harga simulasi, bukan rekomendasi investasi.</p>
      </div>
    </div>
  );
}
