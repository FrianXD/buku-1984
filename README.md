# ARSIP PRIBADI 1984

Buku pribadi berbasis web dengan tampilan hitam-putih era 1984. Bisa ditulis kapan saja, disimpan otomatis, dan dilengkapi ruang kontrol admin untuk melihat siapa yang mendaftar/masuk serta menambah buku.

Tanpa dependensi. Cukup Node.js 20 atau lebih baru.

## Menjalankan

```bash
cd /home/chiko/buku-1984
npm start
```

Lalu buka:

- Situs: <http://127.0.0.1:1984>
- Admin: <http://127.0.0.1:1984/admin>

Untuk pengembangan (auto-restart saat berkas berubah):

```bash
npm run dev
```

## Akun admin pertama

Saat pertama kali dijalankan, sistem membuat akun admin:

- Username: `fabrian`
- Password: `fabrian`

Segera ubah sandi melalui menu **AKUN → UBAH SANDI** setelah masuk pertama kali.

Jika ingin menentukan sandi awal lain sebelum menjalankan:

```bash
ADMIN_PASSWORD='sandi-kamu' npm start
```

Cara lain: hapus berkas `data/arsip.json`, lalu jalankan ulang dengan `ADMIN_PASSWORD` yang diinginkan.

## Fitur

- **Buku pribadi**: dibuat otomatis saat mendaftar; dapat membuat buku lain kapan saja.
- **Editor autosave**: menulis lembar baru atau mengubah lembar; tersimpan otomatis setelah berhenti mengetik, `Ctrl/⌘ + S`, atau tombol **SIMPAN & TUTUP**.
- **Akses**: buku pribadi hanya bisa dibaca pemilik dan admin. Buku bisa diubah menjadi publik (semua pengguna terdaftar bisa membaca, hanya pemilik/admin yang menulis).
- **Akun**: sandi di-hash dengan scrypt, sesi berupa cookie HttpOnly berlaku 30 hari, perlindungan CSRF dan pembatasan percobaan masuk.
- **Ruang kontrol admin** di `/admin`:
  - Ikhtisar: jumlah pengguna, buku, catatan, log masuk, kegagalan akses, sesi aktif, serta grafik aktivitas 14 hari.
  - **PENGGUNA**: daftar semua akun, jumlah masuk, buku, catatan, serta detail per akun (termasuk jejak masuk perangkat dan IP).
  - **LOG MASUK**: siapa masuk/daftar/keluar, kapan, alamat IP, dan perangkat; bisa difilter. Termasuk percobaan gagal.
  - **BUKU**: menambah buku untuk pengguna mana pun, mengubah judul/keterangan/pemilik/akses, menambah atau menghapus catatan, dan menghapus buku.

## Deploy agar bisa diakses publik

Aplikasi ini butuh proses Node yang jalan terus dan penyimpanan file yang **persisten**. Jangan pakai Vercel untuk versi ini, karena filesystem serverless tidak cocok untuk `data/arsip.json`.

### Railway (paling gampang)

1. Push repo ke GitHub.
2. Railway → **New Project** → **Deploy from GitHub Repo**.
3. Isi **Variables**:

   | Variabel | Nilai |
   | --- | --- |
   | `HOST` | `0.0.0.0` |
   | `DATA_DIR` | `/data` |
   | `COOKIE_SECURE` | `1` |
   | `TRUST_PROXY` | `1` |
   | `ADMIN_PASSWORD` | opsional, sandi admin awal saat data pertama dibuat |

4. Tambahkan **Volume** dan mount ke `/data`. Ini wajib agar akun/buku/catatan tidak hilang saat restart.
5. **Settings → Networking → Generate Domain** untuk mendapat URL publik.

Setelah live, buka `/admin`, login sebagai `fabrian`, lalu **langsung ganti sandi**.

### Render / Fly.io / VPS

Prinsipnya sama: jalankan `npm start`, set `HOST=0.0.0.0`, pakai HTTPS, set `COOKIE_SECURE=1` dan `TRUST_PROXY=1`, lalu mount volume persisten ke `DATA_DIR`. Di Render, pastikan memakai Persistent Disk (bukan free tier tanpa disk) kalau data harus tetap ada.

## Opsi lingkungan

| Variabel | Default | Fungsi |
| --- | --- | --- |
| `PORT` | `1984` | Port server. |
| `HOST` | `127.0.0.1` | Alamat bind. Gunakan `0.0.0.0` untuk diakses dari perangkat lain di jaringan. |
| `DATA_DIR` | `data/` di dalam folder proyek | Lokasi berkas `arsip.json`. |
| `ADMIN_PASSWORD` | `fabrian` | Sandi admin saat pertama kali dibuat. |
| `COOKIE_SECURE` | `0` | Set `1` jika di belakang HTTPS agar cookie hanya dikirim lewat HTTPS. |
| `TRUST_PROXY` | `0` | Set `1` jika di belakang reverse proxy dan ingin mencatat IP dari `X-Forwarded-For`. |

Contoh:

```bash
HOST=0.0.0.0 PORT=1984 npm start
```

## Penyimpanan data

Seluruh data tersimpan di satu berkas JSON: `data/arsip.json` (atau sesuai `DATA_DIR`). Penulisan dilakukan secara atomik dengan berkas sementara. Berkas ini sengaja tidak ikut version control.

Cadangkan berkas tersebut secara berkala jika datanya penting.

Keamanan tambahan yang disarankan untuk produksi:

- Jalankan di belakang HTTPS dan set `COOKIE_SECURE=1`.
- Batasi akses ke jaringan lokal atau gunakan reverse proxy dengan autentikasi tambahan.

## Struktur

```text
buku-1984/
├── server.js          # routing dan logika aplikasi
├── src/
│   ├── access.js      # aturan akses buku/catatan
│   ├── auth.js        # sesi, sandi, log, CSRF, rate limit
│   ├── db.js          # penyimpanan JSON dan seed admin
│   ├── security.js    # hash scrypt, token, perbandingan aman
│   └── views.js       # semua halaman HTML
├── public/
│   ├── app.js         # jam, menu responsif, konfirmasi hapus
│   ├── editor.js      # autosave editor
│   ├── favicon.svg
│   └── style.css      # tema monokrom 1984 + CRT
└── data/              # dibuat otomatis saat pertama kali jalan
    └── arsip.json
```

## Catatan

Antarmuka seluruhnya berbahasa Indonesia. Warna yang digunakan hanya hitam, putih, dan gradasi abu-abu. Tidak ada iklan, pelacakan, atau permintaan ke layanan pihak ketiga.
