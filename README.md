# SIMSAHAM

Simulasi perdagangan saham untuk kelas. Semua mahasiswa dalam satu sesi melihat satu pasar yang sama, dan pasar itu dijalankan oleh server, bukan oleh browser.

Ticker yang dipakai adalah ticker BEI, tetapi harga dan volumenya buatan komputer. Harga awal hanya perkiraan.

## Susunan

| Folder | Isi |
|---|---|
| [supabase/](supabase/) | Skema PostgreSQL, fungsi transaksi atomik, dan RLS |
| [cloudflare-engine/](cloudflare-engine/) | Engine di Cloudflare: jadwal pasar, WebSocket, login NIM, dan API kontrol dosen |
| [web/](web/) | Aplikasi Next.js untuk mahasiswa dan dosen, diekspor menjadi berkas statis |
| [simulation-engine/](simulation-engine/) | Rumus harga dan jam bursa yang dipakai engine, beserta uji databasenya. Engine Node.js lama di dalamnya tidak dipakai lagi oleh web. |
| [e2e/](e2e/) | Uji dengan beberapa browser sungguhan |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Langkah pemasangan di produksi |
| [docs/VERIFIKASI.md](docs/VERIFIKASI.md) | Daftar periksa untuk membuktikan pasar benar-benar bersama |

```
Browser mahasiswa/dosen ──RPC order, snapshot──► Supabase (PostgreSQL + Auth)
        ▲    │                                      ▲            │
        │    └──────perintah dosen (REST)──┐        │ commit     │ notifikasi
        │                                  ▼        │ tick       ▼ order
        └──────────tick (WebSocket)────── cloudflare-engine ◄────┘
```

Engine menyimpan setiap tick ke database lebih dulu, baru menyiarkannya. Harga yang pernah dilihat mahasiswa karena itu tidak pernah hilang saat engine mati.

## Menjalankan di komputer sendiri

Perlu Node.js 22 atau lebih baru dan Docker Desktop yang sedang berjalan.

```powershell
npm install           # alat di folder utama
npm run setup         # dependensi engine dan web
npm run db:start      # Supabase lokal; unduhan pertama beberapa GB
npm run env           # membuat web/.env.local dan cloudflare-engine/.dev.vars
npm run demo:seed     # akun, kelas, dan sesi contoh
```

Lalu buka dua terminal:

```powershell
npm run dev:engine    # http://localhost:8787
npm run dev:web       # http://localhost:3000
```

Akun contoh:

- Mahasiswa, di http://localhost:3000: NIM `2401001`, `2401002`, atau `2401003`, tanpa kata sandi
- Dosen, di http://localhost:3000/login/dosen: `dosen@demo.test`, kata sandi `demo12345`

Email yang dikirim aplikasi secara lokal (atur ulang kata sandi dosen) muncul di http://127.0.0.1:54324.

## Menyiapkan kelas

1. Dosen membuat kelas, lalu menempelkan daftar NIM dan nama di halaman kelas. Dua kolom dari Excel bisa langsung ditempel.
2. Dosen membuat sesi simulasi.
3. Mahasiswa membuka alamat aplikasi dan mengetik NIM. Tidak ada pendaftaran maupun kata sandi.

## Aturan simulasi

**Waktu.** Satu tick sama dengan satu menit pasar. Pada 1x, satu tick berlangsung satu detik. Jam pasar mengikuti BEI: Senin–Kamis 09.00–12.00 dan 13.30–16.00 WIB (330 menit, 5,5 menit nyata), Jumat 09.00–11.30 dan 14.00–16.00 WIB (270 menit). Hari libur bursa tidak diperhitungkan.

**Saham.** 35 ticker BEI dalam empat kategori: LQ45, KOMPAS100, Non-LQ45, dan Pemantauan Khusus. Kategori hanya pengelompokan untuk belajar; keanggotaan indeks asli berubah berkala, dan aturan papan pemantauan khusus (harga minimum Rp1, lelang berkala) tidak disimulasikan. Mahasiswa dan dosen bisa menandai saham ke watchlist yang tersimpan per akun.

**Riwayat dan indeks.** Saat sesi dibuat, database membuat riwayat 140 hari bursa sebelum tanggal mulai untuk grafik 1h dan 1d, berakhir tepat di harga awal sesi, agar indikator jangka panjang langsung bisa dibaca. Riwayat ini tidak ikut terhapus saat reset. Indeks simulasi adalah rata-rata (harga ÷ harga awal sesi) semua saham sesi dikali 1.000; ini bukan IHSG.

**Analisis teknikal.** Grafik menyediakan MA-5/20/50/100 (SMA atau EMA), Bollinger Bands, RSI, ADX, penanda golden/death cross, pengenalan pola candle, tafsiran otomatis, dan materi ajar. Semuanya dihitung di browser dari candle tersimpan dan tidak memengaruhi harga.

**Analisis fundamental.** Panel di bawah grafik berisi rasio saham terpilih (EPS, BVPS, PER, PBV, ROE, ROA, NPM, DER, current ratio, dividend yield, earnings yield, pertumbuhan laba, PEG), DuPont, skor kualitas, interpretasi otomatis, perbandingan saham dengan preset penyaring, nilai wajar (PER, PBV, Graham number, Gordon growth) dengan asumsi yang bisa diubah, dan materi ajar. Laporan keuangannya **data ilustrasi** di [web/src/lib/fundamental-data.ts](web/src/lib/fundamental-data.ts), bukan laporan resmi emiten; harganya memakai harga simulasi, jadi PER, PBV, dan dividend yield ikut bergerak.

**Evaluasi portofolio.** Di halaman mahasiswa, panel yang sama punya tab Evaluasi portofolio: bobot dan alokasi, jumlah efektif saham (1 ÷ HHI), beta terhadap Indeks simulasi, volatilitas tahunan, Sharpe (bunga bebas risiko 6%), max drawdown, manfaat diversifikasi, valuasi gabungan, evaluasi otomatis, dan laporan CSV untuk tugas. Angka risiko memakai back-cast: bobot saat ini diterapkan pada 120 hari harga simulasi terakhir, bukan riwayat transaksi.

**Harga.** Geometric Brownian Motion dengan faktor pasar bersama, celah harga antar hari, dan sesekali kejutan berita. Harga mengikuti fraksi BEI serta batas harian (naik 35/25/20% menurut harga, turun 15%). Order mahasiswa bukan masukan bagi pembuat harga.

**Order.**

| Tipe | Kapan dieksekusi | Harga eksekusi |
|---|---|---|
| Market | Seketika | Harga terakhir di server |
| Limit | Saat harga menyentuh target | Harga target, atau lebih baik bila pasar melompatinya |
| Stop loss | Saat harga turun ke target | Harga target, atau lebih buruk bila pasar melompatinya |
| Take profit | Saat harga naik ke target | Harga target, atau lebih baik bila pasar melompatinya |

- Biaya beli 0,15%, biaya jual 0,25%, satu lot 100 lembar, modal awal Rp100.000.000 per sesi.
- Order limit menahan saldo atau lot sampai tereksekusi atau dibatalkan. Stop loss dan take profit tidak menahan lot, sehingga keduanya bisa dipasang untuk saham yang sama.
- Bila stop loss dan take profit tersentuh pada menit yang sama, stop loss didahulukan.
- Stop loss dan take profit dibatalkan otomatis saat posisinya habis.
- Harga rata-rata sudah memuat biaya beli, sehingga ekuitas dikurangi modal awal selalu sama dengan untung/rugi terealisasi ditambah yang belum.

**Reset.** Harga, waktu, dan semua portofolio kembali ke awal, lalu dimulai putaran baru dengan rangkaian harga yang berbeda. Dosen memilih apakah riwayat harga dan order lama ikut dihapus. Catatan audit tidak pernah terhapus.

## Pengujian

```powershell
npm test              # rumus indikator, fundamental, dan evaluasi portofolio, generator harga, transaksi, RLS, login NIM, dan pemulihan engine
npm run build
npm run test:e2e      # beberapa browser terpisah; memakai Edge atau Chrome di Windows
```

Supabase lokal harus berjalan dan engine pengembangan harus dimatikan dulu, karena ujinya memakai port yang sama. Jalankan `npm test` dari PowerShell; dari Git Bash, Vitest gagal memuat modulnya di Windows.
