"use client";

import { useRef, useState } from "react";
import { Button, Field, Notice } from "@/components/ui";
import { num, ORDER_TYPE_LABEL, rupiah } from "@/lib/format";
import { supabaseBrowser } from "@/lib/supabase/client";
import { BUY_FEE, SELL_FEE, SHARES_PER_LOT, stepPrice, tickSize } from "@/lib/trading";
import type { Order, OrderType, Portfolio, Side, Stock } from "@/lib/types";

const HELP: Record<OrderType, string> = {
  MARKET: "Langsung dieksekusi pada harga server saat order diterima.",
  LIMIT: "Menunggu sampai harga pasar menyentuh harga limit Anda.",
  STOP_LOSS: "Menjual otomatis bila harga turun ke batas ini.",
  TAKE_PROFIT: "Menjual otomatis bila harga naik ke target ini.",
};

export function OrderForm({ sessionId, stock, me, blocked, onDone }: {
  sessionId: string;
  stock: Stock;
  me: Portfolio;
  /** Alasan order belum bisa dikirim, atau null bila bisa. */
  blocked: string | null;
  onDone: () => void;
}) {
  const [side, setSide] = useState<Side>("BUY");
  const [type, setType] = useState<OrderType>("MARKET");
  const [lots, setLots] = useState("1");
  const [price, setPrice] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  // Kunci idempotensi: dipertahankan bila pengiriman gagal di jaringan, supaya mencoba lagi tidak menggandakan order.
  const attempt = useRef<{ key: string; id: string } | null>(null);

  const types: OrderType[] = side === "BUY" ? ["MARKET", "LIMIT"] : ["MARKET", "LIMIT", "STOP_LOSS", "TAKE_PROFIT"];
  const lotCount = Number(lots);
  const target = Number(price);
  const unit = type === "MARKET" || !target ? stock.price : target;
  const gross = unit * lotCount * SHARES_PER_LOT;
  const fee = gross * (side === "BUY" ? BUY_FEE : SELL_FEE);

  const holding = me.holdings.find((h) => h.symbol === stock.symbol);
  const sellable = holding ? (type === "MARKET" || type === "LIMIT" ? holding.lots - holding.reservedLots : holding.lots) : 0;
  const affordable = Math.floor((me.cash - me.reservedCash) / (unit * SHARES_PER_LOT * (1 + BUY_FEE)));
  const max = side === "BUY" ? Math.max(0, affordable) : sellable;

  const problem =
    !Number.isInteger(lotCount) || lotCount < 1 ? "Isi jumlah lot dengan bilangan bulat mulai dari 1."
    : type !== "MARKET" && !(target >= 50) ? "Isi harga minimal Rp50."
    : type !== "MARKET" && target % tickSize(target) !== 0 ? `Harga harus kelipatan Rp${tickSize(target)}.`
    : null;

  const suggest = (t: OrderType, s: Side) =>
    String(stepPrice(stock.price, t === "TAKE_PROFIT" || (t === "LIMIT" && s === "SELL") ? 1 : -1));
  const changeSide = (s: Side) => {
    setSide(s);
    setResult(null);
    if (type === "LIMIT") setPrice(suggest("LIMIT", s));
    else if (s === "BUY") setType("MARKET");
  };
  const changeType = (t: OrderType) => {
    setType(t);
    setResult(null);
    if (t !== "MARKET") setPrice(suggest(t, side));
  };
  const nudge = (d: 1 | -1) => setPrice(String(stepPrice(target || stock.price, d)));

  async function submit() {
    if (problem) return setResult({ tone: "error", text: problem });
    setBusy(true);
    setResult(null);
    const key = JSON.stringify([stock.symbol, side, type, lotCount, type === "MARKET" ? null : target]);
    if (attempt.current?.key !== key) attempt.current = { key, id: crypto.randomUUID() };
    const common = { p_session_id: sessionId, p_symbol: stock.symbol, p_side: side, p_lots: lotCount, p_client_order_id: attempt.current.id };
    const { data, error } = await supabaseBrowser().rpc(
      type === "MARKET" ? "execute_market_order" : "place_conditional_order",
      type === "MARKET" ? common : { ...common, p_type: type, p_price_target: target },
    );
    setBusy(false);
    if (error) {
      const rejected = Boolean(error.code); // tanpa kode = jaringan putus, nasib order belum diketahui
      if (rejected) attempt.current = null;
      return setResult({
        tone: "error",
        text: rejected ? error.message : "Koneksi terputus saat mengirim. Tekan lagi; order yang sama tidak akan tereksekusi dua kali.",
      });
    }
    attempt.current = null;
    const o = data as Order;
    setResult(
      o.status === "FILLED"
        ? { tone: "ok", text: `${side === "BUY" ? "Membeli" : "Menjual"} ${num(o.filledLots)} lot ${o.symbol} di harga ${rupiah(o.executedPrice!)}, biaya ${rupiah(o.fee)}.` }
        : o.status === "PENDING"
          ? { tone: "ok", text: `Order ${ORDER_TYPE_LABEL[o.type].toLowerCase()} ${o.symbol} di ${rupiah(o.priceTarget!)} menunggu dieksekusi.` }
          : { tone: "error", text: `Order ditolak: ${o.reason}.` },
    );
    onDone();
  }

  return (
    <form className="space-y-4 p-4" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <div role="group" aria-label="Sisi order" className="grid grid-cols-2 gap-2">
        {(["BUY", "SELL"] as const).map((s) => (
          <Button key={s} aria-pressed={side === s} variant={side === s ? (s === "BUY" ? "buy" : "sell") : "secondary"} onClick={() => changeSide(s)}>
            {s === "BUY" ? "Beli" : "Jual"}
          </Button>
        ))}
      </div>
      <Field label="Tipe order" hint={HELP[type]}>
        <select className="field" value={type} onChange={(e) => changeType(e.target.value as OrderType)}>
          {types.map((t) => <option key={t} value={t}>{ORDER_TYPE_LABEL[t]}</option>)}
        </select>
      </Field>
      {type !== "MARKET" && (
        <div className="text-sm">
          <label htmlFor="order-price" className="mb-1 block font-medium">Harga {type === "LIMIT" ? "limit" : "pemicu"}</label>
          <div className="flex gap-1.5">
            <Button aria-label="Turunkan harga satu fraksi" onClick={() => nudge(-1)}>−</Button>
            <input id="order-price" className="field num text-right" inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value.replace(/\D/g, ""))} />
            <Button aria-label="Naikkan harga satu fraksi" onClick={() => nudge(1)}>+</Button>
          </div>
        </div>
      )}
      <div className="text-sm">
        <div className="mb-1 flex justify-between">
          <label htmlFor="order-lots" className="font-medium">Jumlah lot</label>
          <span className="num text-muted">maks. {num(max)}</span>
        </div>
        <input id="order-lots" className="field num text-right" inputMode="numeric" value={lots} onChange={(e) => setLots(e.target.value.replace(/\D/g, ""))} />
        <div className="mt-1.5 grid grid-cols-4 gap-1.5">
          {[25, 50, 75, 100].map((p) => (
            <button key={p} type="button" disabled={max < 1} aria-label={`Isi ${p}% dari maksimal`} onClick={() => setLots(String(Math.max(1, Math.floor((max * p) / 100))))}
              className="min-h-9 rounded-md border border-line text-xs text-muted hover:bg-raised disabled:opacity-45">
              {p}%
            </button>
          ))}
        </div>
      </div>
      <dl className="space-y-1 border-t border-line pt-3 text-sm">
        <Row label={`${num(lotCount * SHARES_PER_LOT)} lembar × ${num(unit)}`} value={rupiah(gross)} />
        <Row label={`Biaya ${side === "BUY" ? "0,15%" : "0,25%"}`} value={rupiah(fee)} />
        <Row strong label={side === "BUY" ? "Perkiraan bayar" : "Perkiraan diterima"} value={rupiah(side === "BUY" ? gross + fee : gross - fee)} />
      </dl>
      <Button type="submit" data-testid="submit-order" variant={side === "BUY" ? "buy" : "sell"} className="w-full" disabled={busy || blocked !== null}>
        {busy ? "Mengirim…" : `${side === "BUY" ? "Beli" : "Jual"} ${stock.symbol}`}
      </Button>
      {blocked && <p className="text-center text-xs text-muted">{blocked}</p>}
      {result && <Notice tone={result.tone}>{result.text}</Notice>}
    </form>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 ${strong ? "font-semibold" : "text-muted"}`}>
      <dt>{label}</dt>
      <dd className="num">{value}</dd>
    </div>
  );
}
