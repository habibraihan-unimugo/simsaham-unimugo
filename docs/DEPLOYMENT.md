# Pemasangan di produksi

Ada tiga bagian yang dipasang berurutan: database (Supabase Cloud), engine (server yang selalu menyala), lalu web (Vercel).

## 1. Supabase

1. Buat proyek di [supabase.com](https://supabase.com). Pilih region terdekat, misalnya Singapura.
2. Terapkan migrasi dari folder utama proyek ini:

   ```powershell
   npx supabase login
   npx supabase link --project-ref <ref-proyek>
   npx supabase db push
   ```

3. Atur **Authentication** di dashboard:

   | Pengaturan | Nilai | Alasan |
   |---|---|---|
   | Confirm email | **Aktif** | Wajib. Peran dosen diberikan berdasarkan email. Tanpa konfirmasi, siapa pun bisa mendaftar memakai email dosen. |
   | Site URL | `https://alamat-web-anda` | Dipakai tautan di dalam email |
   | Redirect URLs | `https://alamat-web-anda/**` | Agar tautan konfirmasi diterima |
   | Custom SMTP | Server email kampus atau layanan email | Email bawaan Supabase dibatasi sangat ketat dan tidak cocok untuk satu kelas |
   | Rate limits, sign up dan sign in | Naikkan, misalnya 300 per 5 menit | Batasnya dihitung per alamat IP, dan satu kelas di Wi-Fi kampus biasanya berbagi satu IP |

4. Catat nilai berikut untuk langkah selanjutnya:
   - Project URL dan **publishable key** (Project Settings > API Keys).
   - Connection string **Session pooler**, port 5432 (tombol Connect). Jangan memakai Transaction pooler di port 6543, karena engine membutuhkan advisory lock dan LISTEN.
   - Sertifikat CA (Database > Settings > SSL), agar koneksi engine terverifikasi.

Proyek Supabase gratis dijeda setelah sekitar seminggu tidak dipakai. Bukalah beberapa hari sebelum kuliah, atau gunakan paket berbayar selama semester.

## 2. Simulation engine

Engine tidak bisa dipasang di Vercel karena harus berjalan terus. Gunakan layanan yang menjalankan container tanpa henti, seperti Railway, Render, Fly.io, atau VPS kampus. Folder [simulation-engine/](../simulation-engine/) sudah memiliki `Dockerfile`.

Variabel lingkungan:

| Variabel | Isi |
|---|---|
| `DATABASE_URL` | Connection string Session pooler |
| `DATABASE_SSL` | `true` |
| `DATABASE_CA_CERT` | Isi sertifikat CA. Bila kosong, koneksi tetap terenkripsi tetapi identitas server tidak diverifikasi. |
| `SUPABASE_URL` | Project URL |
| `SUPABASE_JWT_SECRET` | Hanya untuk proyek lama yang JWT-nya masih HS256 |
| `WEB_ORIGINS` | `https://alamat-web-anda`, dipisah koma bila lebih dari satu |
| `PORT` | Sesuai penyedia, bawaan 4000 |

Setelan penyedia:

- **Satu instance.** Instance kedua hanya menunggu sebagai cadangan dan menolak koneksi, jadi jangan menyeimbangkan beban ke beberapa instance.
- **Matikan fitur tidur otomatis.** Pasar berhenti selama engine tidur.
- **Satu region dengan database.** Pada 20x ada satu commit setiap 50 ms. Bila jarak ke database jauh, pasar melambat.
- **Health check** ke `GET /health`.
- **HTTPS wajib**, karena browser menolak WebSocket tanpa enkripsi dari halaman HTTPS.

Contoh di VPS:

```bash
docker build -t simsaham-engine ./simulation-engine
docker run -d --name simsaham-engine --restart unless-stopped \
  --env-file engine.env -p 127.0.0.1:4000:4000 simsaham-engine
```

Letakkan Caddy atau Nginx di depannya untuk HTTPS, dan pastikan header `Upgrade` diteruskan.

`docker run --env-file` tidak mendukung nilai lebih dari satu baris. Tulis sertifikat CA dalam satu baris dengan `\n` sebagai pengganti baris baru.

## 3. Web

1. Impor repositori ini ke Vercel dan setel **Root Directory** ke `web`.
2. Isi variabel lingkungan:

   | Variabel | Isi |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | Project URL |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publishable key, **bukan** secret key |
   | `NEXT_PUBLIC_ENGINE_URL` | `https://alamat-engine-anda` |

3. Setelah alamat web final diketahui, perbarui `WEB_ORIGINS` di engine serta Site URL dan Redirect URLs di Supabase.

Ketiga variabel itu ditanam saat build, jadi setiap perubahan memerlukan deploy ulang.

## 4. Mendaftarkan dosen

Arahkan `simulation-engine/.env` ke database produksi, lalu:

```powershell
npm run lecturer:add -- nama@kampus.ac.id
```

Bisa dilakukan sebelum atau sesudah dosen membuat akun. Untuk mencabutnya, hapus baris di tabel `lecturer_allowlist` lewat SQL Editor; peran akun itu langsung kembali menjadi mahasiswa.

## Operasional

**Memperbarui engine.** Engine boleh dimatikan kapan saja. Sesi yang berjalan dilanjutkan dari tick terakhir saat engine menyala kembali, dan browser menyambung ulang sendiri. Selama terputus, order ditolak, sehingga tidak ada transaksi pada harga yang membeku.

**Ukuran data.** Dalam uji beban, 23.024 baris tick beserta candle-nya memakan sekitar 17,5 MB. Dengan angka itu, sesi 5 hari bursa dengan 8 saham (13.200 baris) membutuhkan kira-kira 10 MB.

**Menghapus sesi lama.** Tabel `audit_logs` menolak penghapusan, termasuk dari pemilik database, sehingga sesi yang punya catatan audit tidak bisa dihapus begitu saja. Untuk mengosongkan ruang, hapus baris `price_ticks` dan `market_candles` dengan timeframe `1m` milik sesi yang sudah diarsipkan.
