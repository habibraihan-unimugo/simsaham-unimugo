# Daftar periksa verifikasi

## Apa yang dijamin

Engine mengubah setiap tick menjadi teks satu kali, lalu mengirim teks yang sama ke semua browser. Karena itu isi, nomor tick, dan waktu server (sampai milidetik) selalu identik.

Waktu **tiba** di setiap layar tetap bergantung pada jaringan masing-masing, dan tidak ada sistem yang bisa menyamakannya persis. Pada pengujian di satu komputer selisihnya di bawah 1 ms. Lewat internet, selisihnya mengikuti perbedaan latensi tiap mahasiswa. Nomor tick adalah pembanding yang tepat: pada nomor tick yang sama, semua harga pasti sama.

## Otomatis

```powershell
npm test
npm run build
npm run test:e2e
```

Uji browser membuka tiga proses browser terpisah, membandingkan seluruh tick yang diterima, mematikan engine secara paksa, lalu menutup semua browser selagi pasar berjalan. Ringkasan selisih waktu tiba dicetak di layar.

## Manual

Siapkan dua browser berbeda, misalnya Edge dan Chrome, masing-masing dengan NIM yang berbeda. Buka sesi yang sama, dan buka dasbor dosen di jendela ketiga.

### Satu pasar bersama

- [ ] Dosen menekan **Mulai pasar**. Status berubah menjadi "Berjalan" di semua jendela.
- [ ] Dosen menekan **Jeda**. Nomor tick, waktu server, waktu simulasi, dan harga semua saham sama persis di ketiga jendela.
- [ ] Dosen menekan **Maju 1 tick**. Nomor tick bertambah satu di semua jendela.
- [ ] Dosen mengubah kecepatan. Angka kecepatan berubah di semua jendela.

Pembanding dari database:

```sql
select symbol, price, market_volume, server_time
from price_ticks
where session_id = '<id sesi>' and run_no = 1 and seq = <nomor tick>
order by symbol;
```

### Pasar tidak bergantung pada browser

- [ ] Saat pasar berjalan, catat nomor tick lalu tutup **semua** browser.
- [ ] Tunggu satu menit, lalu buka kembali. Pada 1x, nomor tick bertambah sekitar 60.

### Pemulihan

- [ ] Matikan Wi-Fi satu mahasiswa. Dalam sekitar 15 detik muncul "Terputus", dan tombol order terkunci.
- [ ] Nyalakan kembali. Status menjadi "Terhubung", dan harga serta grafiknya sama dengan jendela lain.
- [ ] Di komputer sendiri: hentikan `npm run dev:engine`, lalu nyalakan lagi. Pasar melanjutkan dari tick terakhir, dan catatan audit memuat "Mesin pulih setelah gangguan".

Memastikan tidak ada tick yang hilang atau ganda (hasil `jumlah` dan `terakhir` harus sama):

```sql
select symbol, count(*) as jumlah, max(seq) as terakhir
from price_ticks
where session_id = '<id sesi>' and run_no = 1
group by symbol;
```

### Transaksi

- [ ] Mahasiswa A membeli saham. Order muncul di dasbor dosen, dan portofolio mahasiswa B tidak berubah.
- [ ] Beli melebihi saldo. Order ditolak dengan alasan yang jelas.
- [ ] Jeda pasar. Tombol order mahasiswa terkunci.
- [ ] Pasang limit beli sedikit di bawah harga pasar, lalu tunggu. Order tereksekusi saat harga menyentuhnya.

### Hak akses

- [ ] NIM yang tidak ada di daftar kelas ditolak saat masuk.
- [ ] Akun mahasiswa yang membuka `/lecturer` dialihkan ke halamannya sendiri.
- [ ] Mahasiswa dari kelas lain yang membuka tautan sesi mendapat "Halaman tidak ditemukan".
