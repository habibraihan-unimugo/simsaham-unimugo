/**
 * Jam pasar simulasi (WIB, Senin-Jumat): 09.00-12.00 dan 13.30-16.00.
 * Di luar jam itu waktu dilompati, sehingga satu hari bursa = 330 tick.
 */
const MIN = 60_000;
const DAY = 86_400_000;
const WIB = 7 * 3_600_000;
const SESSIONS = [
  [9 * 60, 12 * 60],
  [13 * 60 + 30, 16 * 60],
] as const;

export const TICK_SIM_MS = MIN;
export const MINUTES_PER_DAY = SESSIONS.reduce((n, [a, b]) => n + b - a, 0);

const wibDay = (ms: number) => Math.floor((ms + WIB) / DAY);

export const isNewDay = (bucket: number, simTime: number) => wibDay(bucket) !== wibDay(simTime);

/** Menit bursa berikutnya pada atau setelah `simTime`. */
export function nextBucket(simTime: number): number {
  const day = wibDay(simTime);
  const dayStart = day * DAY - WIB;
  const weekday = (((day + 4) % 7) + 7) % 7; // 1 Januari 1970 = Kamis; 0 = Minggu
  if (weekday >= 1 && weekday <= 5) {
    const minute = Math.ceil((simTime - dayStart) / MIN);
    for (const [open, close] of SESSIONS) {
      if (minute < close) return dayStart + Math.max(minute, open) * MIN;
    }
  }
  return nextBucket(dayStart + DAY);
}

/** Posisi menit di dalam hari bursa, 0 (pembukaan) sampai 1 (penutupan). */
export function dayProgress(bucket: number): number {
  const minute = (bucket + WIB - wibDay(bucket) * DAY) / MIN;
  let elapsed = 0;
  for (const [open, close] of SESSIONS) elapsed += Math.min(Math.max(minute - open, 0), close - open);
  return elapsed / MINUTES_PER_DAY;
}
