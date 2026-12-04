# Bara

Bara adalah pemantau peringatan dini kebakaran hutan dan lahan gambut (karhutla) di
Indonesia. Namanya dari fakta inti kebakaran gambut: bara tetap menyala di bawah tanah
walau permukaan terlihat aman.

[![Bara dilihat dari orbit: satelit mengamatinya Bumi, teks "Dari orbit ke gambut — peringatan dini karhutla Indonesia"](public/media/bara-readme.gif)](https://katsugtgz.github.io/bara-karhutla/)

[Buka aplikasi Bara](https://katsugtgz.github.io/bara-karhutla/) · [Tonton cuplikan videonya (MP4, 15 detik)](public/media/bara-showcase.mp4)

Aturan keras:

- Titik panas satelit bukan kebakaran terkonfirmasi, dan bukan bukti siapa penyebabnya.
- Setiap angka memakai komponen sumber: nama sumber, waktu pengambilan, dan status
  verifikasi. Data yang tidak ada ditulis "tidak tersedia", bukan nol.
- Skor risiko dihitung oleh kode murni yang teruji (`src/lib/risk.ts`, model **v1** 6 sinyal:
  titik panas, KBDI, hari tanpa hujan, hujan 30 hari, VPD, dan gambut mengering). Bara juga
  menghitung indeks **PFVI** (0–300) dari paket MIT [`peatfr`](https://github.com/mellygsln/peatfr)
  karya Dr. Adilan Widyawan Mahdiyasa (ITB) dkk. (`src/lib/peatfr.ts`). Hasil uji historis
  (backtesting 2015, 2019, 2023 termasuk `peatfr-pfvi`) tersedia di `/metode/` dan
  `public/data/backtest.json`; kalibrasi lapangan bersama ahli dan petugas tetap dibutuhkan.

Menjalankan lokal (Node 24+):

```sh
npm install
npm run dev            # halaman dev
npm run fetch:live     # pipeline live: FIRMS + Open-Meteo 8d (proyeksi H+1–H+7 + cadangan NASA POWER) + BMKG/SiPongi/PetaBencana
npm run notify:alerts  # dispatcher peringatan Telegram & Webhook berjadwal/opsional (mendukung --dry-run)
npm run backtest       # uji historis 2015, 2019, 2023 + konteks luas SiPongi → public/data/backtest.json
npm run mcp            # server MCP stdio (8 tool + CSV kalibrasi stasiun + audit JSONL; lihat mcp/README.md)
npm test               # vitest
npm run test:e2e       # smoke test browser nyata (playwright-core) atas dist/
npm run typecheck      # tsc --noEmit
npm run lint           # oxlint
npm run build          # BASE_PATH=/bara-karhutla/ npm run build untuk GitHub Pages
```

Pipeline live (`scripts/fetch-live.ts`, dijalankan CI tiap 3 jam untuk 7 provinsi gambut utama):

- Sumber skor: NASA FIRMS (4 umpan CSV 7 hari), Open-Meteo (60 hari riwayat + prakiraan 7 hari,
  100 koordinat per batch) dengan cadangan otomatis NASA POWER per provinsi bila Open-Meteo gagal,
  serta fraksi gambut GFW (`public/data/regions.json`).
- Antarmuka `/pantau` menampilkan matriks perbandingan 7 provinsi, proyeksi risiko & PFVI `H+1..H+7`,
  serta grafik tren historis dari `trend.jsonl`.
- Pengirim peringatan opsional (`scripts/notify-alerts.ts`): membaca `digest.json` + cooldown state
  (`alert-state.json`) lalu mengirim Telegram (`TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID`) atau Webhook
  bertanda tangan HMAC-SHA256 (`ALERT_WEBHOOK_URL`, `ALERT_WEBHOOK_SECRET`) saat ada provinsi kelas
  `tinggi` / `sangat-tinggi`.
- Sumber pembanding (tidak masuk ke skor): BMKG prakiraan publik, SiPongi luas indikatif terbakar,
  dan laporan warga PetaBencana.id.
- Snapshot sebelumnya dicari dengan urutan: `PREVIOUS_LIVE_URL` **dulu** (di CI berkas
  `live.json` lokal tidak ada/tidak tepercaya), lalu `public/data/live.json` lokal. Jika
  keduanya tidak ada, pipeline tetap berjalan — sumber gagal ditandai `failed` dan sinyalnya
  `null`, tidak pernah nol.
- Respon FIRMS tanpa header CSV yang valid dianggap gagal, bukan berkas kosong.
- Hasil ditulis ke `public/data/live.json` (minified), `digest.json`, `alerts.xml` (Atom 1.0),
  `fetch-log.jsonl` (500 baris terakhir), dan `trend.jsonl` (240 baris terakhir).
- Kegagalan sumber tidak mengubah kode keluar; eksekusi gagal (exit 1) hanya untuk
  kesalahan pemrograman.
- `FIRMS_BASE_OVERRIDE` dan `OPEN_METEO_BASE_OVERRIDE` dapat dipakai untuk menguji kegagalan sumber.

Sumber data & atribusi: NASA FIRMS, Open-Meteo, NASA POWER (cadangan), Global Forest Watch Peatlands
v20230315, [`peatfr`](https://github.com/mellygsln/peatfr) (lisensi MIT — Dr. Adilan Widyawan
Mahdiyasa, ITB dkk.; lihat [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)), BMKG, SiPongi
(Kementerian Kehutanan), dan PetaBencana.id (lihat [docs/RENCANA.md](docs/RENCANA.md)).

> Catatan lisensi: `peatfr` berlisensi **MIT** dan diintegrasikan penuh dengan atribusi; repositori
> `MPeat` berlisensi **GPL-3.0** (simulasi gambut skala milenial) dan sengaja tidak disalin ke Bara.

MCP server: [mcp/README.md](mcp/README.md). Desain: [DESIGN.md](DESIGN.md). Arsitektur dan kontrak data:
[ARCHITECTURE.md](ARCHITECTURE.md).
