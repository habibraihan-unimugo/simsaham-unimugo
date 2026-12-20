# Engine SIMSAHAM

Berjalan di Cloudflare Workers dan Durable Objects. Worker yang sama menyajikan web statis dari `web/out`. Langkah pemasangan ada di [docs/DEPLOYMENT.md](../docs/DEPLOYMENT.md).

## Cara kerja

- Satu Durable Object untuk satu sesi. Cloudflare menjamin hanya ada satu objek per sesi.
- Loop pasar berjalan di dalam alarm yang tersimpan, jadi pasar tetap maju tanpa browser dan lanjut sendiri setelah objek mati.
- Setiap tick disimpan ke database dulu, baru disiarkan.
- Database dipanggil lewat HTTPS dengan secret key, memakai fungsi `engine_*` yang hanya terbuka untuk `service_role`.
- Order yang berubah ditampung di `engine.order_events`, lalu dikirim ke pemiliknya dan dosen bersama tick berikutnya.
- Rumus harga dan jam bursa diambil dari `simulation-engine/src/market`.

## API

| Alamat | Fungsi |
|---|---|
| `POST /auth/nim` | Menukar NIM terdaftar dengan sesi Supabase |
| `GET /ws?session=<id>` | WebSocket: tick, status sesi, order, dan mahasiswa online |
| `POST /sessions/<id>/control` | Perintah dosen pemilik kelas |
| `GET /sessions/<id>/stats` | Angka pengukuran, khusus dosen pemilik kelas |
| `GET /health` | Tanda engine hidup |

## Pengujian

Supabase lokal harus berjalan dan `npm run dev:engine` harus mati, karena keduanya memakai port 8787.

```powershell
npm test
```

Uji memakai akun sekali pakai yang dihapus di akhir. Data lokal lain tidak disentuh.
