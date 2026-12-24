// Tafsiran otomatis indikator untuk satu candle. Alat bantu belajar, bukan rekomendasi.
import { num, percentSigned } from "./format";
import { percentRank, type Technicals } from "./indicators";
import type { Candle } from "./types";

export interface ReadingCard {
  title: string;
  /** Ringkasan singkat di pojok kartu. `tone` hanya untuk arah naik/turun. */
  badge: { text: string; tone?: "up" | "down" } | null;
  lines: string[];
}

const one = new Intl.NumberFormat("id-ID", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const f1 = (n: number) => one.format(n).replace("-", "\u2212");
const notEnough = (need: number, have: number) => `Butuh minimal ${need} candle; saat ini baru ${have}.`;

function movingAverage(t: Technicals, i: number, close: number): ReadingCard {
  const name = (n: number) => `${t.maType}-${n}`;
  const at = (n: 5 | 20 | 50 | 100) => t.ma[n][i] ?? null;
  const known = ([5, 20, 50, 100] as const).filter((n) => at(n) != null);
  const card: ReadingCard = { title: `Moving average (${t.maType})`, badge: null, lines: [] };
  if (!known.length) {
    card.lines.push(notEnough(5, i + 1));
    return card;
  }
  const above = known.filter((n) => close > at(n)!).map(name);
  const below = known.filter((n) => close <= at(n)!).map(name);
  card.lines.push(`Harga di atas: ${above.join(", ") || "tidak ada"}. Di bawah: ${below.join(", ") || "tidak ada"}.`);

  const [m5, m20, m50] = [at(5), at(20), at(50)];
  if (m5 != null && m20 != null && m50 != null) {
    if (m5 > m20 && m20 > m50) {
      card.badge = { text: "Naik searah", tone: "up" };
      card.lines.push(`${name(5)} > ${name(20)} > ${name(50)}: tren naik searah pada jangka pendek, menengah, dan panjang.`);
    } else if (m5 < m20 && m20 < m50) {
      card.badge = { text: "Turun searah", tone: "down" };
      card.lines.push(`${name(5)} < ${name(20)} < ${name(50)}: tren turun searah pada jangka pendek, menengah, dan panjang.`);
    } else {
      card.badge = { text: "Campuran" };
      card.lines.push("Urutan MA bercampur: arah belum searah, biasanya fase transisi atau sideways.");
    }
  }
  const before = t.ma[20][i - 3];
  if (m20 != null && before != null) {
    const slope = (m20 / before - 1) * 100;
    const word = Math.abs(slope) < 0.03 ? "mendatar" : slope > 0 ? "naik" : "turun";
    card.lines.push(`Kemiringan ${name(20)} selama 3 candle: ${word} (${percentSigned(slope)}).`);
  }
  if (m20 != null) {
    const gap = (close / m20 - 1) * 100;
    card.lines.push(`Jarak harga ke ${name(20)}: ${percentSigned(gap)}${Math.abs(gap) > 3 ? ", cukup jauh dari rata-ratanya sehingga rawan kembali mendekat." : "."}`);
  }
  const last = t.crosses.filter((c) => c.index <= i && c.index > i - 20).at(-1);
  if (last) {
    const ago = i - last.index;
    card.lines.push(`${last.up ? "Golden cross" : "Death cross"} ${name(5)}/${name(20)} terjadi ${ago ? `${ago} candle lalu` : "pada candle ini"}.`);
  }
  return card;
}

function bands(t: Technicals, i: number): ReadingCard {
  const b = t.bands;
  const [up, mid, lo, pb, bw] = [b.upper[i], b.mid[i], b.lower[i], b.percentB[i], b.bandwidth[i]];
  const card: ReadingCard = { title: "Bollinger Bands (20, 2σ)", badge: null, lines: [] };
  if (up == null || mid == null || lo == null || pb == null || bw == null) {
    card.lines.push(notEnough(20, i + 1));
    return card;
  }
  card.lines.push(`Atas ${num(up)} · tengah ${num(mid)} · bawah ${num(lo)}.`);
  card.lines.push(`%B ${f1(pb * 100)}% (0% = band bawah, 100% = band atas) · bandwidth ${f1(bw)}%.`);
  if (pb > 1) {
    card.badge = { text: "Di atas band" };
    card.lines.push("Tutup di atas band atas (lebih dari +2σ). Saat sideways harga sering kembali ke tengah; saat tren kuat harga bisa terus menyusuri band.");
  } else if (pb < 0) {
    card.badge = { text: "Di bawah band" };
    card.lines.push("Tutup di bawah band bawah (kurang dari −2σ). Saat sideways harga sering memantul ke tengah; saat tren turun kuat harga bisa terus menyusuri band.");
  } else if (pb > 0.8) {
    card.badge = { text: "Dekat atas" };
    card.lines.push("Harga mendekati band atas: tekanan beli kuat, area jenuh beli relatif.");
  } else if (pb < 0.2) {
    card.badge = { text: "Dekat bawah" };
    card.lines.push("Harga mendekati band bawah: tekanan jual kuat, area jenuh jual relatif.");
  } else {
    card.badge = { text: "Dalam band" };
    card.lines.push("Harga bergerak wajar di sekitar garis tengah (SMA-20).");
  }
  const walk = [0, 1, 2].map((k) => b.percentB[i - k]);
  if (walk.every((v) => v != null && v >= 0.9)) {
    card.lines.push("Tiga candle terakhir menempel band atas (band walk): tanda tren naik kuat, bukan otomatis sinyal jual.");
  } else if (walk.every((v) => v != null && v <= 0.1)) {
    card.lines.push("Tiga candle terakhir menempel band bawah (band walk): tanda tren turun kuat, bukan otomatis sinyal beli.");
  }
  const rank = percentRank(b.bandwidth, i, bw);
  card.lines.push(
    rank <= 0.15
      ? "Squeeze: bandwidth termasuk 15% tersempit dari candle yang dimuat. Volatilitas mengecil dan sering diikuti pergerakan besar; arahnya belum diketahui."
      : rank >= 0.85
        ? "Band melebar: bandwidth termasuk 15% terlebar. Volatilitas tinggi; waspadai kelelahan tren."
        : "Lebar band dalam kisaran normal.",
  );
  return card;
}

function strength(t: Technicals, i: number): ReadingCard {
  const v = t.rsi[i];
  const card: ReadingCard = { title: "RSI (14)", badge: null, lines: [] };
  if (v == null) {
    card.lines.push(notEnough(15, i + 1));
    return card;
  }
  card.badge = { text: f1(v) };
  card.lines.push(
    v >= 70
      ? "Jenuh beli (≥ 70): kenaikan sudah cepat, peluang koreksi atau konsolidasi meningkat. Pada tren kuat RSI bisa bertahan di atas 70 cukup lama."
      : v <= 30
        ? "Jenuh jual (≤ 30): penurunan sudah cepat, peluang pantulan meningkat. Pada tren turun kuat RSI bisa bertahan di bawah 30 cukup lama."
        : v >= 50
          ? "Netral cenderung naik (50–70): momentum beli lebih dominan."
          : "Netral cenderung turun (30–50): momentum jual lebih dominan.",
  );
  const before = t.rsi[i - 3];
  if (before != null) {
    const d = v - before;
    card.lines.push(`Perubahan 3 candle: ${d >= 0 ? "+" : "\u2212"}${f1(Math.abs(d))} poin (${d >= 0 ? "momentum menguat" : "momentum melemah"}).`);
  }
  return card;
}

function trend(t: Technicals, i: number): { card: ReadingCard; conclusion: string | null } {
  const [a, p, m] = [t.dmi.adx[i], t.dmi.plusDI[i], t.dmi.minusDI[i]];
  const card: ReadingCard = { title: "ADX (14)", badge: null, lines: [] };
  if (a == null || p == null || m == null) {
    card.lines.push(notEnough(28, i + 1));
    return { card, conclusion: null };
  }
  const rising = p > m;
  const label = a < 20 ? "Tren lemah / sideways" : a < 25 ? "Tren mulai terbentuk" : a < 40 ? "Tren kuat" : "Tren sangat kuat";
  card.badge = { text: f1(a) };
  card.lines.push(`${label} (ADX ${f1(a)}). +DI ${f1(p)} ${rising ? ">" : "<"} −DI ${f1(m)}: tekanan ${rising ? "beli" : "jual"} lebih dominan.`);
  const before = t.dmi.adx[i - 3];
  if (before != null) {
    const d = a - before;
    card.lines.push(`ADX ${d > 0.3 ? "naik: tren menguat" : d < -0.3 ? "turun: tren mengendur" : "datar"} dalam 3 candle.`);
  }
  card.lines.push("ADX hanya mengukur kekuatan tren, bukan arahnya. Arah dibaca dari +DI dan −DI.");
  const conclusion =
    a < 20
      ? "ADX di bawah 20: pasar sideways. Persilangan MA cenderung memberi sinyal palsu (whipsaw); RSI dan Bollinger lebih berguna untuk membaca pantulan dari area ekstrem."
      : a >= 25
        ? rising
          ? "ADX minimal 25 dan +DI di atas −DI: tren naik yang kuat. Sinyal MA lebih dapat dipercaya; koreksi RSI ke area 40–50 sering dianggap koreksi sehat, dan RSI di atas 70 tidak otomatis berarti jual."
          : "ADX minimal 25 dan −DI di atas +DI: tren turun yang kuat. Sinyal MA lebih dapat dipercaya; pantulan RSI ke area 50–60 sering hanya sementara, dan RSI di bawah 30 tidak otomatis berarti beli."
        : "ADX antara 20 dan 25: tren sedang terbentuk. Tunggu ADX menembus 25 sebagai konfirmasi sebelum mempercayai sinyal MA.";
  return { card, conclusion };
}

export function readTechnicals(candles: readonly Candle[], t: Technicals, i: number): { cards: ReadingCard[]; conclusion: string | null } {
  const close = candles[i]![4];
  const adx = trend(t, i);
  return { cards: [movingAverage(t, i, close), bands(t, i), strength(t, i), adx.card], conclusion: adx.conclusion };
}
