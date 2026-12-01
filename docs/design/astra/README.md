# Bara · Atlas lapangan
Varian Astra untuk dibandingkan dengan cabang Sol. Basis: `8c94b1e2dd42db29172a5d581b29a23999e76ae9`. Hanya tampilan Pantau; skor, umpan data, jadwal, Kisah dan Metode tetap sama.

![Pantau, desktop](desktop.png)

[Contoh seluler](mobile.png)

## Apa yang berubah
- Sebelum: ringkasan dan video berdampingan dengan peta WebGL yang langsung aktif. Sesudah: baca wilayah, kelas risiko, rentang, kualitas data dan waktu pengambilan terlebih dahulu. Sinyal dan prioritas mendahului video.
- Atlas awal dibuat dari geometrinya sendiri (Natural Earth, `regions.json`) dan snapshot risiko yang sama. Warna mengacu pada kelas per sel. Titik di pusat sel menandai adanya deteksi 24 jam, **bukan** koordinat kejadian atau ukuran kebakaran. Bintik latar menunjukkan ketiadaan data grid. Indeks Indonesia disederhanakan dari mask darat Natural Earth di repositori.
- Pilih wilayah lewat kontrol asli; pilih sel pada daftar prioritas untuk menandainya. Klik **Jelajahi peta detail** untuk basemap, penggeseran, zoom dan pop-up, lalu kembali ke atlas tanpa memuat ulang. Status menjelaskan kegagalan WebGL/basemap.
- Tidak ada dependensi tambahan. Tidak perlu Three.js atau GSAP untuk proyeksi 2D; animasi singkat dinonaktifkan jika pengunjung memilih reduced motion. Pengalaman cerita yang sudah ada tetap tersedia lewat Kisah.

## Bukti uji
Chrome headless, kedua build produksi lokal menggunakan snapshot publik identik (2026-12-01 05:48 UTC). Permintaan pihak ketiga diblokir untuk menguji atlas tanpa ubin eksternal. Ini bukan tes latency produksi.
- Ukuran gzip JS entri Pantau + JS bersama menurut Vite (sebelum worker/media/data): **366,94 → 76,57 kB**, turun sekitar **79%**. Worker peta 519,37 kB mentah yang sebelumnya diminta saat buka halaman baru diminta saat memilih detail.
- Pada buka pertama Chrome: tanpa unduhan modul peta, worker peta, permintaan basemap maupun MP4. JSON data nasional masih utuh; angka di atas **bukan** total transfer halaman.
- Desktop 1440 px, tablet gelap 1024 px, seluler 390 dan 320 px: tidak ada konten melebar. Uji ganti wilayah, tab/Enter untuk memilih sel, membuka sumber, membuka/menutup peta, reduced motion, serta fallback perangkat tanpa WebGL lulus.
- `npm run typecheck`, `npm run lint`, `npm test` (65 tes), dan `npm run build` lulus. Tiga tes khusus memeriksa proyeksi dan batas seluruh provinsi.
- Batas: uji ini tidak memverifikasi ketersediaan layanan ubin eksternal. Vite masih memperingatkan ukuran chunk opsional Kisah/peta. Tanpa JavaScript halaman aplikasi tidak dirender.

## Jalankan lokal
Ikuti README proyek. Checkout baru tidak menyertakan `public/data/live.json`: salin snapshot deployment ke lokasi itu atau gunakan pipeline data proyek, lalu `npm ci && npm run dev`. Tidak ada perubahan pada produksi.
