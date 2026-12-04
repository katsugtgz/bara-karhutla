import { PEATFR_ATTRIBUTION } from '../../lib/peatfr';

/** Data sources table, known limitations, and MIT peatfr / academic credit section. */
export function SourcesSection() {
  return (
    <>
      <section>
        <h2>Data yang dipakai</h2>
        <div className="table-scroll" role="region" aria-label="Tabel sumber data (bisa digeser mendatar)" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th scope="col">Sumber</th>
                <th scope="col">Dipakai untuk</th>
                <th scope="col">Pembaruan</th>
                <th scope="col">Catatan</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <a href="https://firms.modaps.eosdis.nasa.gov/data/active_fire/" target="_blank" rel="noopener noreferrer">
                    NASA FIRMS VIIRS S-NPP, NOAA-20, NOAA-21 (NRT)
                  </a>
                </td>
                <td>Titik panas 7 hari</td>
                <td className="num">~3 jam (near real-time); pipeline ini tiap 3 jam</td>
                <td>Data terbuka NASA Earth science. Lokasi unik ±1 km dihitung sekali walau terdeteksi beberapa satelit.</td>
              </tr>
              <tr>
                <td>
                  <a href="https://firms.modaps.eosdis.nasa.gov/data/active_fire/" target="_blank" rel="noopener noreferrer">
                    NASA FIRMS MODIS C6.1 (Terra &amp; Aqua)
                  </a>
                </td>
                <td>Titik panas 7 hari; arsip 2006–2025 untuk Kisah &amp; backtest</td>
                <td className="num">~3 jam (near real-time)</td>
                <td>Data terbuka NASA. Keyakinan 0–100 dipetakan ke rendah/nominal/tinggi.</td>
              </tr>
              <tr>
                <td>
                  <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">
                    Open-Meteo forecast API
                  </a>
                </td>
                <td>Hujan, suhu maks, RH min, angin, ET0, dan VPD (60 hari riwayat + prakiraan 7 hari)</td>
                <td className="num">model diperbarui berkala; pipeline ini tiap 3 jam</td>
                <td>
                  API gratis dibatasi untuk penggunaan non-komersial (data dasar model &amp; ERA5 mengikuti CC BY 4.0
                  dengan atribusi). Menghitung KBDI, PFVI, VPD, hari kering, hujan 30 hari, serta proyeksi H+1–H+7.
                </td>
              </tr>
              <tr>
                <td>
                  <a href="https://power.larc.nasa.gov/" target="_blank" rel="noopener noreferrer">
                    NASA POWER (Agroclimatology)
                  </a>
                </td>
                <td>Cadangan cuaca tingkat provinsi (hujan, suhu, RH, angin)</td>
                <td className="num">harian (jeda 2–4 hari)</td>
                <td>Otomatis aktif bila seluruh batch Open-Meteo gagal agar skor tetap tersedia tanpa menebak.</td>
              </tr>
              <tr>
                <td>
                  <a href="https://data.globalforestwatch.org/" target="_blank" rel="noopener noreferrer">
                    Global Forest Watch — Global Peatland Extent v20230315
                  </a>
                </td>
                <td>Fraksi tutupan lahan gambut per sel 0,5° dan lapisan peta gambut</td>
                <td className="num">berkas statis (2023)</td>
                <td>CC BY 4.0 (WRI / CIFOR). Hanya memetakan sebaran, bukan kedalaman atau tinggi muka air.</td>
              </tr>
              <tr>
                <td>
                  <a href={PEATFR_ATTRIBUTION.repoUrl} target="_blank" rel="noopener noreferrer">
                    peatfr (Dr. Adilan Widyawan Mahdiyasa, ITB dkk.)
                  </a>
                </td>
                <td>Indeks kerentanan gambut PFVI (0–300) pada Pantau, proyeksi 7 hari, backtest, dan MCP</td>
                <td className="num">tiap 3 jam (mode cuaca)</td>
                <td>
                  Lisensi MIT. Mode Pantau memakai hujan &amp; suhu (<span className="num">WTF = 0</span>); kalibrasi stasiun
                  penuh via CSV tersedia di MCP <span className="num">bara_calibrate_station_csv</span>.
                </td>
              </tr>
              <tr>
                <td>
                  <a href="https://www.bmkg.go.id/" target="_blank" rel="noopener noreferrer">
                    BMKG prakiraan cuaca publik
                  </a>
                </td>
                <td>Pembanding cuaca ibu kota 7 provinsi</td>
                <td className="num">tiap 3 jam (tersambung)</td>
                <td>Ditampilkan sebagai pembanding di Pantau; tidak masuk ke rumus skor sel.</td>
              </tr>
              <tr>
                <td>
                  <a href="https://sipongi.gakkum.kehutanan.go.id/indikasi-luas-kebakaran" target="_blank" rel="noopener noreferrer">
                    SiPongi (Kementerian Kehutanan)
                  </a>
                </td>
                <td>Luas indikatif terbakar resmi tahunan &amp; berjalan (pembanding + konteks backtest)</td>
                <td className="num">berkala (tersambung)</td>
                <td>Terhubung ke Pantau, backtest 2015/2019/2023, dan kronologi 2015–Juli 2026; bukan sinyal skor.</td>
              </tr>
              <tr>
                <td>
                  <a href="https://petabencana.id/" target="_blank" rel="noopener noreferrer">
                    PetaBencana.id
                  </a>
                </td>
                <td>Laporan warga api &amp; kabut asap 7 hari terakhir (pembanding)</td>
                <td className="num">near real-time (tersambung)</td>
                <td>Ditampilkan di peta sebagai konteks laporan lapangan, bukan verifikasi resmi.</td>
              </tr>
              <tr>
                <td>
                  <a href="https://open-meteo.com/en/docs/historical-weather-api" target="_blank" rel="noopener noreferrer">
                    Open-Meteo Historical Weather API (ERA5)
                  </a>
                </td>
                <td>Data cuaca historis 2015, 2019, 2023 untuk backtest</td>
                <td className="num">arsip statis (di-cache)</td>
                <td>Memungkinkan uji mundur model v1, v0, dan PFVI tanpa kebocoran data masa depan.</td>
              </tr>
              <tr>
                <td>Stasiun tinggi muka air gambut (SIPALAGA / BRGM)</td>
                <td>Tinggi muka air gambut live (belum tersambung)</td>
                <td>—</td>
                <td>Belum ada REST API publik stabil; unggahan CSV manual dapat dikalibrasi melalui MCP.</td>
              </tr>
              <tr>
                <td>
                  <a
                    href="https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_1_states_provinces.geojson"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Natural Earth admin-1
                  </a>
                </td>
                <td>Batas 7 provinsi dan grid sel 0,5°</td>
                <td className="num">sekali (berkas statis)</td>
                <td>Domain publik (natural-earth-vector di GitHub); disederhanakan 8% dengan mapshaper.</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p>
          Peta dasar memakai gaya Positron/Dark dari OpenFreeMap (data © OpenStreetMap kontributor), dengan atribusi tetap
          ditampilkan di peta.
        </p>
      </section>

      <section>
        <h2>Batasan yang harus diketahui</h2>
        <ul>
          <li>
            Titik panas satelit bukan kebakaran yang terkonfirmasi dan bukan bukti siapa penyebabnya. Data ini tidak boleh
            dipakai untuk menuduh pihak tertentu.
          </li>
          <li>
            Uji historis 2015, 2019, dan 2023 memakai titik panas MODIS sebagai proksi kejadian kebakaran (didampingi luas
            indikatif resmi SiPongi per tahun-provinsi); kalibrasi ambang bersama peneliti, BPBD, dan Manggala Agni tetap
            dibutuhkan.
          </li>
          <li>
            Deteksi near real-time memiliki alarm palsu; deteksi keyakinan rendah sengaja tidak dihitung ke dalam skor.
          </li>
          <li>
            Tinggi muka air gambut dari stasiun lapangan (faktor kapiler <span className="num">WTF</span>) belum tersambung
            ke pipeline live, sehingga PFVI adaptasi <span className="num">peatfr</span> di Pantau baru memakai cuaca
            hujan-suhu (<span className="num">WTF = 0</span>).
          </li>
        </ul>
      </section>

      <section id="kredit">
        <h2>Kredit &amp; atribusi</h2>
        <ul>
          <li>
            <strong>Model PFVI / paket peatfr (lisensi MIT):</strong>{' '}
            <a href={PEATFR_ATTRIBUTION.repoUrl} target="_blank" rel="noopener noreferrer">
              mellygsln/peatfr
            </a>{' '}
            oleh <strong>Dr. Adilan Widyawan Mahdiyasa (Institut Teknologi Bandung)</strong>, Melly, Udjianna Sekteria
            Pasaribu, Muh. Taufik, dan Bagus Putra Muljadi, membangun dari makalah{' '}
            <em>Taufik et al. (2022), Agricultural and Forest Meteorology 312, 108738</em>.
          </li>
          <li>
            <strong>Data terbuka &amp; peta dasar:</strong> NASA FIRMS, Open-Meteo, NASA POWER, Global Forest Watch
            Peatlands v20230315 (WRI / CIFOR, CC BY 4.0), BMKG, SiPongi Kementerian Kehutanan, PetaBencana.id, Natural
            Earth, dan OpenFreeMap / kontributor OpenStreetMap.
          </li>
        </ul>
      </section>
    </>
  );
}
