import type { OrderStatus, OrderType, SessionStatus } from "./types";

const int = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat("id-ID", { notation: "compact", maximumFractionDigits: 1 });
const pct = new Intl.NumberFormat("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const MINUS = "\u2212";
const sign = (n: number) => (n > 0 ? "+" : n < 0 ? MINUS : "");

export const num = (n: number) => int.format(n).replace("-", MINUS);
export const rupiah = (n: number) => `${n < 0 ? MINUS : ""}Rp${int.format(Math.abs(n))}`;
export const rupiahSigned = (n: number) => `${sign(Math.round(n))}Rp${int.format(Math.abs(n))}`;
export const percentSigned = (n: number) => `${sign(Number(n.toFixed(2)))}${pct.format(Math.abs(n))}%`;
export const short = (n: number) => compact.format(n);

/** Kelas warna naik/turun. Selalu dipakai bersama tanda +/−, tidak pernah warna saja. */
export const tone = (n: number) => (n > 0 ? "text-up" : n < 0 ? "text-down" : "text-muted");

const wib = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", ...options });
const simFmt = wib({ weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const dayFmt = wib({ day: "numeric", month: "short", year: "numeric" });
const clockFmt = wib({ hour: "2-digit", minute: "2-digit", second: "2-digit" });
const shortSimFmt = wib({ day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export const simTime = (iso: string) => simFmt.format(new Date(iso));
export const simTimeShort = (iso: string) => shortSimFmt.format(new Date(iso));
export const date = (iso: string) => dayFmt.format(new Date(iso));
export const clock = (iso: string) => clockFmt.format(new Date(iso));
export const clockMs = (iso: string) =>
  `${clock(iso)},${String(new Date(iso).getMilliseconds()).padStart(3, "0")}`;

export const STATUS_LABEL: Record<SessionStatus, string> = {
  IDLE: "Belum mulai",
  RUNNING: "Berjalan",
  PAUSED: "Dijeda",
  ENDED: "Selesai",
  ARCHIVED: "Diarsipkan",
};
export const ORDER_TYPE_LABEL: Record<OrderType, string> = {
  MARKET: "Market",
  LIMIT: "Limit",
  STOP_LOSS: "Stop loss",
  TAKE_PROFIT: "Take profit",
};
export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  PENDING: "Menunggu",
  FILLED: "Tereksekusi",
  CANCELLED: "Dibatalkan",
  REJECTED: "Ditolak",
};
