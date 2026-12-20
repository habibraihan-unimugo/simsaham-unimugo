# SIMSAHAM

Simulasi perdagangan saham untuk kelas. Semua mahasiswa dalam satu sesi melihat satu pasar yang sama, dan pasar itu dijalankan oleh server, bukan oleh browser.

Ticker yang dipakai adalah ticker BEI, tetapi harga dan volumenya buatan komputer. Harga awal hanya perkiraan.

## Susunan

| Folder | Isi |
|---|---|
| [supabase/](supabase/) | Skema PostgreSQL, fungsi transaksi atomik, dan RLS |
| [simulation-engine/](simulation-engine/) | Layanan Node.js yang terus berjalan: pembuat harga, pencocokan order, WebSocket, dan API kontrol dosen |
| [web/](web/) | Aplikasi Next.js untuk mahasiswa dan dosen |
| [e2e/](e2e/) | Uji dengan beberapa browser sungguhan |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Langkah pemasangan di produksi |
| [docs/VERIFIKASI.md](docs/VERIFIKASI.md) | Daftar periksa untuk membuktikan pasar benar-benar bersama |

```
Browser mahasiswa/dosen ──RPC order, snapshot──► Supabase (PostgreSQL + Auth)
        ▲    │                                      ▲            │
        │    └──────perintah dosen (REST)──┐        │ commit     │ notifikasi
        │                                  ▼        │ tick       ▼ order
        └──────────tick (WebSocket)────── simulation-engine ◄────┘
```

Engine menyimpan setiap tick ke database lebih dulu, baru menyiarkannya. Harga yang pernah dilihat mahasiswa karena itu tidak pernah hilang saat engine mati.

## Menjalankan di komputer sendiri

Perlu Node.js 22 atau lebih baru dan Docker Desktop yang sedang berjalan.

```powershell
npm install           # alat di folder utama
npm run setup         # dependensi engine dan web
npm run db:start      # Supabase lokal; unduhan pertama beberapa GB
npm run env           # membuat web/.env.local dan simulation-engine/.env
npm run demo:seed     # akun, kelas, dan sesi contoh
```

Lalu buka dua terminal:

```powershell
npm run dev:engine    # http://localhost:4000
npm run dev:web       # http://localhost:3000
```

Akun contoh, kata sandi `demo12345`:

- Dosen: `dosen@demo.test`
- Mahasiswa: `mahasiswa1@demo.test`, `mahasiswa2@demo.test`, `mahasiswa3@demo.test`

Email yang dikirim aplikasi secara lokal (konfirmasi akun, atur ulang kata sandi) muncul di http://127.0.0.1:54324.

Untuk menambah dosen sungguhan:

```powershell
npm run lecturer:add -- nama@kampus.ac.id
```

## Aturan simulasi

**Waktu.** Satu tick sama dengan satu menit pasar. Pada 1x, satu tick berlangsung satu detik, sehingga satu hari bursa (330 menit) selesai dalam 5,5 menit. Jam pasar 09.00–12.00 dan 13.30–16.00 WIB, Senin sampai Jumat. Hari libur bursa tidak diperhitungkan.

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
npm test              # generator harga, transaksi, RLS, dan pemulihan engine
npm run build
npm run test:e2e      # tiga browser terpisah; memakai Microsoft Edge di Windows
```

Supabase lokal harus berjalan dan engine pengembangan harus dimatikan dulu, karena hanya satu engine yang boleh aktif pada satu database. Jalankan `npm test` dari PowerShell; dari Git Bash, Vitest gagal memuat modulnya di Windows.
