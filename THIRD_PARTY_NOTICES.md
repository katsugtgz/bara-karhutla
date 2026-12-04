# Third-Party Notices & Attributions

Bara mengintegrasikan algoritma serta data terbuka berikut dengan mematuhi lisensi masing-masing:

## 1. `peatfr` — Peat Fire Vulnerability Index (MIT License)

- **Sumber repositori:** <https://github.com/mellygsln/peatfr>
- **Penulis & peneliti:** **Dr. Adilan Widyawan Mahdiyasa** (Institut Teknologi Bandung — ITB), Melly, Udjianna Sekteria Pasaribu, Muh. Taufik, dan Bagus Putra Muljadi.
- **Landasan ilmiah:** Taufik, M., Widyastuti, M. T., Sulaiman, A., Murdiyarso, D., Santikayasa, I. P., & Minasny, B. (2022). *An improved drought-fire assessment for managing fire risks in tropical peatlands*. Agricultural and Forest Meteorology, 312, 108738. (<https://doi.org/10.1016/j.agrformet.2021.108738>)
- **Penerapan di Bara:** Diterjemahkan ke TypeScript murni di `src/lib/peatfr.ts` (fungsi faktor kekeringan `DF`, intersepsi hujan `RF`, faktor muka air van Genuchten `WTF`, optimisasi Nelder-Mead, serta klasifikasi PFVI 0–300) dengan kredit eksplisit di `/`, `/metode/#kredit`, tool MCP `bara_compute_peatfr_pfvi`, dan `public/data/backtest.json`.

```text
MIT License (mellygsln/peatfr — DESCRIPTION declares License: MIT)

Copyright (c) mellygsln/peatfr authors: Melly, Dr. Adilan Widyawan Mahdiyasa,
Udjianna Sekteria Pasaribu, Muh. Taufik, dan Bagus Putra Muljadi

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

> **Catatan cakupan & lisensi mengenai `MPeat`:** Repositori terpisah `multiform-UoN/MPeat` berlisensi **GNU GPL-3.0** dan memodelkan perkembangan mekanik–ekohidrologis gambut skala milenial; oleh sebab itu kode `MPeat` tidak disalin atau dijalankan ke dalam Bara. Hanya paket `peatfr` berlisensi **MIT** yang diadaptasi untuk peringatan dini harian karhutla gambut.

## 2. Data Terbuka & Peta Dasar

- **NASA FIRMS** (VIIRS S-NPP, NOAA-20, NOAA-21, dan arsip MODIS C6.1) — Domain publik / NASA Earth Science Open Data (<https://firms.modaps.eosdis.nasa.gov/>).
- **Open-Meteo** Forecast API & Historical Weather API — Penggunaan API gratis dibatasi untuk tujuan non-komersial sesuai ketentuan Open-Meteo (<https://open-meteo.com/en/terms>); data iklim dasar Copernicus/ERA5 berlisensi CC BY 4.0 dengan atribusi (<https://open-meteo.com/>).
- **NASA POWER** Agroclimatology Daily API — Domain publik / NASA Earth Science (<https://power.larc.nasa.gov/>).
- **Global Forest Watch — Global Peatland Extent v20230315** (WRI / CIFOR) — CC BY 4.0 (<https://data.globalforestwatch.org/>).
- **BMKG**, **SiPongi (Kementerian Kehutanan RI)**, dan **PetaBencana.id** — Sumber pembanding publik resmi & laporan warga.
- **Natural Earth** Admin-1 & Land Boundaries — Domain publik (<https://www.naturalearthdata.com/>).
- **OpenFreeMap & Kontributor OpenStreetMap** — Peta dasar Positron/Dark (<https://openfreemap.org/>).
