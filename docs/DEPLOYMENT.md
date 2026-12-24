# Pemasangan di produksi

SIMSAHAM memakai dua layanan, dan keduanya cukup dengan paket gratis:

- **Supabase**: database dan akun.
- **Cloudflare Workers**: web dan engine, dipasang bersama di satu alamat.

## Pemasangan pertama

### 1. Supabase

1. Buat proyek di [supabase.com](https://supabase.com) dengan region Singapura.
2. Terapkan migrasi dari folder utama proyek ini:

   ```powershell
   npx supabase login
   npx supabase link --project-ref REF-PROYEK
   npx supabase db push --remote
   ```

   `REF-PROYEK` adalah bagian awal Project URL, `https://REF-PROYEK.supabase.co`. Tanpa `--remote`, perintah terakhir mengisi database di komputer sendiri.

3. Atur **Authentication** di dashboard:

   | Pengaturan | Nilai | Alasan |
   |---|---|---|
   | Allow new users to sign up | **Mati** | Akun mahasiswa dibuat engine dari daftar NIM, akun dosen dibuat lewat dashboard |
   | Confirm email | **Aktif** | Peran dosen diberikan berdasarkan email yang sudah terkonfirmasi |
   | Site URL dan Redirect URLs | `https://ALAMAT-APLIKASI` dan `https://ALAMAT-APLIKASI/**` | Dipakai tautan atur ulang kata sandi dosen |
   | Rate limits, sign up dan sign in | 300 per 5 menit | Satu kelas masuk hampir bersamaan |

### 2. Cloudflare

```powershell
cd cloudflare-engine
npm install
npx wrangler login
copy .env.bench.example .env.bench
```

Isi `SUPABASE_URL` dan `SUPABASE_PUBLISHABLE_KEY` di `.env.bench`. Dari folder utama:

```powershell
npm run deploy
```

Pada pemasangan pertama, pasang juga dua rahasia engine dari folder `cloudflare-engine`:

```powershell
npx wrangler secret put SUPABASE_URL
npx wrangler secret put SUPABASE_SECRET_KEY
```

Secret key (`sb_secret_...`) membuka seluruh database. Tempel hanya di terminal itu, jangan di berkas mana pun.

### 3. Akun dosen

1. Dashboard Supabase > **Authentication > Users > Add user**, dengan **Auto Confirm User** aktif. Lakukan setelah migrasi terpasang.
2. **SQL Editor**:

   ```sql
   insert into public.lecturer_allowlist (email) values ('nama@kampus.ac.id');
   ```

Untuk mencabut peran dosen, hapus baris itu; akunnya langsung kembali menjadi akun biasa.

Dosen masuk di `https://ALAMAT-APLIKASI/login/dosen`, mahasiswa di `https://ALAMAT-APLIKASI`.

## Memperbarui aplikasi

```powershell
npx supabase db push --remote
npm run deploy
```

Baris pertama hanya perlu bila ada berkas baru di `supabase/migrations/`, dan harus dijalankan lebih dulu. Lakukan di luar jam kuliah. Sesi yang sedang berjalan dilanjutkan dari tick terakhir.

## Login dengan NIM

Mahasiswa masuk hanya dengan NIM, tanpa kata sandi dan dari perangkat mana pun. Artinya, siapa pun yang tahu NIM orang lain bisa masuk dan bertransaksi atas nama orang itu. Pertimbangkan hal ini bila hasil simulasi dinilai.

NIM harus ada di daftar mahasiswa salah satu kelas. Mengeluarkan mahasiswa dari kelas mencabut aksesnya ke kelas itu; order yang sudah dibuat tetap tersimpan.

## Batas paket gratis

| Batas | Perkiraan pemakaian |
|---|---|
| Durable Objects: 13.000 GB-detik per hari | Sekitar 28 jam pasar berjalan per hari, dijumlahkan dari semua sesi |
| Durable Objects: 100.000 permintaan per hari | Perintah dosen, ping koneksi (20 ping dihitung satu), dan satu alarm per 20 tick. Halaman web tidak dihitung. |
| Supabase: database 500 MB | Sekitar 10 MB untuk sesi 5 hari bursa dengan 8 saham, ditambah sekitar 1,5 MB riwayat 140 hari (sekitar 6 MB bila memakai 35 saham) |
| Supabase: dijeda setelah seminggu tidak aktif | Buka dashboard beberapa hari sebelum kuliah dan aktifkan kembali bila perlu |

Batas harian Cloudflare dihitung ulang pukul 07.00 WIB. Bila terlampaui, engine berhenti melayani sampai saat itu; data yang sudah tersimpan tidak hilang.

## Operasional

**Mengukur kecepatan.** `npm run bench` di folder `cloudflare-engine` membuat kelas "Uji kecepatan Cloudflare" lalu mengukur 1x sampai 20x dengan 30 koneksi. Perlu `LECTURER_EMAIL` dan `LECTURER_PASSWORD` di `.env.bench`.

**Melihat log engine.** Dashboard Cloudflare > Workers > `simsaham-engine` > Logs.

**Menghapus sesi lama.** Tabel `audit_logs` menolak penghapusan, termasuk dari pemilik database, sehingga sesi yang punya catatan audit tidak bisa dihapus begitu saja. Untuk mengosongkan ruang, hapus baris `price_ticks` dan `market_candles` dengan timeframe `1m` milik sesi yang sudah diarsipkan.
