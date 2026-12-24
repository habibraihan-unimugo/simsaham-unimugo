import type { ReactNode } from "react";
import { FUNDAMENTAL_SOURCE } from "@/lib/fundamental-data";

function Topic({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </div>
  );
}

const list = "list-disc space-y-1 pl-5";

/** Materi ajar analisis fundamental: rumus, ambang, nilai wajar, dan latihan kelas. */
export function FundamentalNotes() {
  return (
    <div className="space-y-4 p-4 text-xs leading-relaxed">
      <Topic title="Per saham">
        <ul className={list}>
          <li><b>EPS</b> = Laba bersih ÷ Saham beredar. Laba yang menjadi hak tiap lembar saham.</li>
          <li><b>BVPS</b> = Ekuitas ÷ Saham beredar. Nilai buku per lembar.</li>
          <li><b>DPS</b> = dividen per saham. <b>Payout</b> = DPS ÷ EPS. <b>Dividend yield</b> = DPS ÷ Harga.</li>
        </ul>
      </Topic>
      <Topic title="Valuasi">
        <ul className={list}>
          <li><b>PER</b> = Harga ÷ EPS: berapa kali laba tahunan yang dibayar investor. Tidak bermakna bila EPS ≤ 0. Bandingkan dengan perusahaan sejenis dan dengan pertumbuhan labanya.</li>
          <li><b>PBV</b> = Harga ÷ BVPS. Di bawah 1 berarti harga lebih murah dari nilai buku, tetapi penyebabnya bisa kualitas aset atau profitabilitas yang buruk.</li>
          <li><b>Earnings yield</b> = EPS ÷ Harga (kebalikan PER). <b>PEG</b> = PER ÷ pertumbuhan laba (%); di bawah 1 sering dianggap murah relatif terhadap pertumbuhan.</li>
          <li>Hubungan penting: <b>PBV = ROE × PER</b>. PBV tinggi masuk akal bila ROE tinggi.</li>
        </ul>
      </Topic>
      <Topic title="Profitabilitas">
        <ul className={list}>
          <li><b>ROE</b> = Laba bersih ÷ Ekuitas (imbal hasil bagi pemegang saham). <b>ROA</b> = Laba bersih ÷ Total aset. <b>NPM</b> = Laba bersih ÷ Pendapatan.</li>
          <li><b>DuPont</b>: ROE = NPM × Perputaran aset (Pendapatan ÷ Aset) × Pengganda ekuitas (Aset ÷ Ekuitas). Menunjukkan apakah ROE berasal dari margin, efisiensi aset, atau utang.</li>
        </ul>
      </Topic>
      <Topic title="Solvabilitas dan likuiditas">
        <ul className={list}>
          <li><b>DER</b> = Total liabilitas ÷ Ekuitas. Pada bank, DER 5 sampai 9 kali wajar karena dana pihak ketiga tercatat sebagai liabilitas, jadi jangan dibandingkan langsung dengan perusahaan non-bank.</li>
          <li><b>Current ratio</b> = Aset lancar ÷ Liabilitas lancar. Di bawah 1 berarti kewajiban jangka pendek melebihi aset lancar. Tidak berlaku untuk bank.</li>
        </ul>
      </Topic>
      <Topic title="Ambang yang dipakai simulasi (pedoman umum, tiap sektor berbeda)">
        <ul className={list}>
          <li>PER: di bawah 10 murah relatif, 10 sampai 20 wajar, di atas 20 mahal relatif. PBV: di bawah 1 di bawah nilai buku, 1 sampai 3 wajar, di atas 3 premium.</li>
          <li>ROE: 15% ke atas tinggi, 8 sampai 15% sedang. NPM: 10% ke atas tebal, 5 sampai 10% sedang.</li>
          <li>DER non-bank: sampai 1 konservatif, 1 sampai 2 moderat, di atas 2 tinggi. DER bank: sampai 8 wajar. Current ratio: 1,5 ke atas likuid, 1 sampai 1,5 cukup, di bawah 1 ketat.</li>
          <li>Skor kualitas menghitung syarat yang terpenuhi: laba positif, ROE ≥ 15%, NPM ≥ 10%, DER tidak berisiko, dan (untuk non-bank) current ratio ≥ 1.</li>
        </ul>
      </Topic>
      <Topic title="Nilai wajar">
        <ul className={list}>
          <li><b>PER wajar</b> = EPS × PER target. <b>PBV wajar</b> = BVPS × PBV target.</li>
          <li><b>Graham number</b> = √(22,5 × EPS × BVPS), batas harga wajar bagi investor defensif.</li>
          <li><b>Gordon growth (DDM)</b> = DPS × (1 + g) ÷ (r − g). Hanya berlaku bila r &gt; g, dan sangat sensitif bila r − g kecil.</li>
          <li><b>Margin of safety</b> = (Nilai wajar − Harga) ÷ Nilai wajar.</li>
        </ul>
      </Topic>
      <Topic title="Evaluasi portofolio (halaman mahasiswa)">
        <ul className={list}>
          <li><b>Bobot</b> = nilai pasar posisi ÷ total aset (termasuk kas). <b>HHI</b> = Σ bobot² porsi saham; <b>jumlah efektif saham</b> = 1 ÷ HHI.</li>
          <li><b>Beta</b> = Cov(return portofolio, return indeks) ÷ Var(return indeks), terhadap Indeks simulasi. Beta di atas 1 berarti lebih agresif dari pasar; kas berbeta nol.</li>
          <li><b>Volatilitas tahunan</b> = simpangan baku return harian × √245. <b>Sharpe</b> = (return tahunan − bunga bebas risiko 6%) ÷ volatilitas tahunan.</li>
          <li><b>Maximum drawdown</b> = penurunan terbesar dari puncak ke lembah. <b>Manfaat diversifikasi</b> = rata-rata tertimbang volatilitas tiap saham − volatilitas gabungan porsi saham.</li>
          <li>PER portofolio = 1 ÷ Σ (bobot × earnings yield); PBV portofolio dihitung dengan cara yang sama dari book yield. ROE, dividend yield, dan DER memakai rata-rata tertimbang.</li>
          <li>Angka risiko memakai <i>back-cast</i>: bobot saat ini diterapkan pada 120 hari data simulasi terakhir, bukan riwayat transaksi sebenarnya.</li>
        </ul>
      </Topic>
      <Topic title="Latihan kelas">
        <ul className={list}>
          <li>Bandingkan BBCA, UNTR, dan TLKM di tab Perbandingan. Mengapa DER bank tidak boleh dibandingkan dengan UNTR?</li>
          <li>Buka DuPont pada BBCA, UNVR, dan ANTM. ROE masing-masing didorong oleh margin, perputaran aset, atau utang?</li>
          <li>Amati saat pasar berjalan: PER dan PBV berubah, padahal EPS dan BVPS tetap. Apa artinya bagi valuasi?</li>
          <li>Pilih preset Waspada. Mengapa PER dan ROE tidak bermakna pada saham yang rugi atau berekuitas negatif?</li>
          <li>Di tab Nilai wajar, ubah r dan g sampai r − g sangat kecil. Apa yang terjadi pada nilai DDM?</li>
          <li>Bentuk dua portofolio, satu terkonsentrasi dan satu terdiversifikasi, lalu bandingkan jumlah efektif saham, beta, volatilitas, dan Sharpe di tab Evaluasi portofolio. Unduh laporannya sebagai tugas.</li>
        </ul>
      </Topic>
      <Topic title="Sumber data">
        <p>
          {FUNDAMENTAL_SOURCE} Angkanya dibuat mendekati skala dan karakter tiap emiten (misalnya bank berleverage tinggi, emiten konstruksi
          di papan pemantauan merugi) agar latihan terasa nyata, tetapi tidak boleh dikutip sebagai data perusahaan. Satuan: uang dalam
          Rp miliar, saham beredar dalam juta lembar, dividen dalam rupiah per lembar. Harga yang dipakai rasio adalah harga simulasi.
        </p>
      </Topic>
    </div>
  );
}
