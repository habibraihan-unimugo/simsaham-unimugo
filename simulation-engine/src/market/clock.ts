/**
 * Jam pasar simulasi (WIB), mengikuti jadwal BEI:
 *   Senin-Kamis 09.00-12.00 dan 13.30-16.00 (330 menit)
 *   Jumat       09.00-11.30 dan 14.00-16.00 (270 menit)
 * Di luar jam itu waktu dilompati. Hari libur bursa tidak diperhitungkan.
 * Jadwal yang sama dipakai private.trading_hours() di database untuk riwayat harga.
 */
const MIN = 60_000;
const DAY = 86_400_000;
const WIB = 7 * 3_600_000;
const REGULAR = [
  [9 * 60, 12 * 60],
  [13 * 60 + 30, 16 * 60],
] as const;
const FRIDAY = [
  [9 * 60, 11 * 60 + 30],
  [14 * 60, 16 * 60],
] as const;

export const TICK_SIM_MS = MIN;

const wibDay = (ms: number) => Math.floor((ms + WIB) / DAY);
/** 0 = Minggu ... 6 = Sabtu. 1 Januari 1970 adalah Kamis. */
const weekdayOf = (day: number) => (((day + 4) % 7) + 7) % 7;

export function sessionsOn(weekday: number): readonly (readonly [number, number])[] {
  return weekday === 5 ? FRIDAY : weekday >= 1 && weekday <= 4 ? REGULAR : [];
}
const minutesOf = (sessions: readonly (readonly [number, number])[]) => sessions.reduce((n, [a, b]) => n + b - a, 0);

/** Menit bursa hari biasa (Senin-Kamis). Dipakai sebagai satuan volatilitas dan volume per menit. */
export const MINUTES_PER_DAY = minutesOf(REGULAR);
/** Menit bursa pada hari tertentu (0 = Minggu). */
export const minutesOn = (weekday: number) => minutesOf(sessionsOn(weekday));

export const isNewDay = (bucket: number, simTime: number) => wibDay(bucket) !== wibDay(simTime);

/** Menit bursa berikutnya pada atau setelah `simTime`. */
export function nextBucket(simTime: number): number {
  const day = wibDay(simTime);
  const dayStart = day * DAY - WIB;
  const minute = Math.ceil((simTime - dayStart) / MIN);
  for (const [open, close] of sessionsOn(weekdayOf(day))) {
    if (minute < close) return dayStart + Math.max(minute, open) * MIN;
  }
  return nextBucket(dayStart + DAY);
}

/** Posisi menit di dalam hari bursa, 0 (pembukaan) sampai 1 (penutupan). */
export function dayProgress(bucket: number): number {
  const day = wibDay(bucket);
  const minute = (bucket + WIB - day * DAY) / MIN;
  const sessions = sessionsOn(weekdayOf(day));
  let elapsed = 0;
  for (const [open, close] of sessions) elapsed += Math.min(Math.max(minute - open, 0), close - open);
  return elapsed / Math.max(1, minutesOf(sessions));
}
