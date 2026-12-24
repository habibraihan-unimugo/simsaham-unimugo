import type { ReactNode } from "react";

function Topic({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </div>
  );
}

const list = "list-disc space-y-1 pl-5";

/** Materi ajar indikator teknikal: rumus dan cara membacanya. */
export function TeachingNotes() {
  return (
    <details className="group border-t border-line">
      <summary className="flex min-h-11 items-center px-4 text-sm font-semibold hover:bg-raised">
        Materi ajar: rumus dan cara membaca indikator
      </summary>
      <div className="space-y-4 px-4 pb-4 text-xs leading-relaxed">
        <Topic title="Candlestick">
          <p>
            Setiap candle merangkum satu periode: buka, tertinggi, terendah, dan tutup. Badan adalah jarak buka sampai tutup
            (warna naik bila tutup di atas buka, warna turun bila sebaliknya); sumbu menunjukkan harga ekstrem di luar badan.
            Panel pembacaan mengenali doji, hammer/hanging man, shooting star, marubozu, dan engulfing.
          </p>
        </Topic>
        <Topic title="Moving average (MA)">
          <ul className={list}>
            <li>SMA-n = (C<sub>t</sub> + C<sub>t−1</sub> + … + C<sub>t−n+1</sub>) ÷ n.</li>
            <li>EMA<sub>t</sub> = α·C<sub>t</sub> + (1 − α)·EMA<sub>t−1</sub> dengan α = 2 ÷ (n + 1). Bobot harga terbaru lebih besar, jadi EMA lebih cepat bereaksi daripada SMA.</li>
            <li>MA-5 jangka pendek, MA-20 menengah, MA-50 dan MA-100 panjang. MA-5 memotong MA-20 ke atas disebut golden cross (GC di grafik); ke bawah disebut death cross (DC).</li>
            <li>Kelemahannya: terlambat (lagging) dan sering memberi sinyal palsu saat pasar sideways.</li>
          </ul>
        </Topic>
        <Topic title="Bollinger Bands (20, 2)">
          <ul className={list}>
            <li>Tengah = SMA-20; atas = SMA-20 + 2σ; bawah = SMA-20 − 2σ, dengan σ simpangan baku 20 harga tutup terakhir.</li>
            <li>%B = (tutup − bawah) ÷ (atas − bawah). Bandwidth = (atas − bawah) ÷ tengah.</li>
            <li>Squeeze (band menyempit) berarti volatilitas rendah dan sering mendahului pergerakan besar. Band walk (harga menempel band) muncul saat tren kuat.</li>
          </ul>
        </Topic>
        <Topic title="RSI (14), metode Wilder">
          <ul className={list}>
            <li>RS = rata-rata kenaikan ÷ rata-rata penurunan selama 14 candle; RSI = 100 − 100 ÷ (1 + RS).</li>
            <li>Rata-rata awal adalah rata-rata biasa 14 candle; selanjutnya Avg<sub>t</sub> = (Avg<sub>t−1</sub> × 13 + nilai<sub>t</sub>) ÷ 14.</li>
            <li>Di atas 70 jenuh beli, di bawah 30 jenuh jual, 50 batas bias momentum. Pada tren kuat RSI bisa bertahan di zona ekstrem.</li>
          </ul>
        </Topic>
        <Topic title="ADX (14), +DI, −DI">
          <ul className={list}>
            <li>+DM = H<sub>t</sub> − H<sub>t−1</sub> dan −DM = L<sub>t−1</sub> − L<sub>t</sub> (hanya yang lebih besar dan positif). TR = maks(H − L, |H − C<sub>t−1</sub>|, |L − C<sub>t−1</sub>|).</li>
            <li>+DI = 100 × (+DM terhaluskan ÷ TR terhaluskan); −DI serupa. DX = 100 × |+DI − −DI| ÷ (+DI + −DI). ADX = rata-rata Wilder 14 dari DX.</li>
            <li>ADX di bawah 20 tren lemah atau sideways; 20–25 mulai terbentuk; 25–40 kuat; di atas 40 sangat kuat. ADX tidak menunjukkan arah; arah dibaca dari +DI dan −DI.</li>
          </ul>
        </Topic>
        <Topic title="Latihan kelas">
          <ul className={list}>
            <li>Pada timeframe 5m, catat beberapa golden cross saat ADX di bawah 20 dan saat ADX di atas 25. Mana yang lebih sering diikuti kenaikan?</li>
            <li>Cari squeeze Bollinger pada timeframe 1h, lalu amati arah breakout berikutnya.</li>
            <li>Ganti jenis MA dari SMA ke EMA. MA mana yang lebih cepat berbalik arah?</li>
            <li>Setelah sesi selesai, buka halaman Tinjau ulang dan putar candle satu per satu. Putuskan beli atau jual sebelum melihat candle berikutnya.</li>
          </ul>
        </Topic>
        <Topic title="Dari mana harga simulasi berasal">
          <p>
            Harga dibuat server dengan Geometric Brownian Motion yang memakai faktor pasar bersama, sehingga saham cenderung
            bergerak searah. Volatilitas dan volume lebih ramai saat pembukaan dan penutupan, ada celah harga antar hari dan
            sesekali kejutan berita, serta mengikuti fraksi harga dan batas harian BEI. Order mahasiswa tidak memengaruhi harga.
            Hasilnya tetap data buatan, bukan kuotasi BEI.
          </p>
        </Topic>
      </div>
    </details>
  );
}
