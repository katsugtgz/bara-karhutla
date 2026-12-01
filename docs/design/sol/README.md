# Bara / Sol: Dasbor operasional

Varian Pantau dari baseline `8c94b1e`. Skor, sumber data, dan halaman Kisah serta Metode tidak berubah.

| Desktop, 1440 × 900 | Mobile, 390 × 844 |
| --- | --- |
| ![Pantau di desktop: peta dan daftar sel prioritas](desktop.png) | ![Pantau di ponsel: wilayah, kesegaran data, skor dan peta](mobile.png) |

[Lihat mode gelap dengan peta interaktif tidak tersedia](mobile-fallback.png).

- **Desain:** umur snapshot, peta, skor, dan lima sel prioritas ditampilkan sebelum cuplikan video. Pilihan wilayah memakai radio native; peta mempunyai cadangan SVG.
- **Verifikasi:** typecheck, lint, 62 tes, build Pages, dan smoke Chromium desktop/mobile lulus. Uji interaksi mencakup panah keyboard, layer titik panas, pilih sel, buka video, retry HTTP 503, data basi, tile diblokir, dan reduced motion.
- **Ukuran awal:** JavaScript yang dideklarasikan di HTML, gzip: 362.497 → 75.347 byte. MapLibre tetap dimuat setelah data tersedia. Tidak ada dependensi baru; cuplikan tidak dimuat pada kunjungan awal.
- **Fixture:** snapshot publik 1 Desember 2026, 05.48 UTC. Waktu browser ditetapkan pada 06.00 UTC untuk perbandingan dan 14.00 UTC untuk simulasi data basi.
