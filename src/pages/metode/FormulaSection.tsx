import { Sourced } from '../../components/Sourced';
import { PEATFR_ATTRIBUTION } from '../../lib/peatfr';
import { RISK_MODEL } from '../../lib/risk';

const DIHITUNG = {
  name: 'Skor Bara v1',
  status: 'dihitung' as const,
  note: 'Model 6 sinyal (v1), teruji backtest 2015/2019/2023; menunggu kalibrasi & tinjauan ahli.',
};
const w = RISK_MODEL.weights;
const t = RISK_MODEL.thresholds;
const fmtWeight = new Intl.NumberFormat('id-ID', { minimumFractionDigits: 2 });

/** Risk scoring v1 formula, PFVI adaptation, thresholds, missing-data & uncertainty rules. */
export function FormulaSection() {
  return (
    <section>
      <h2>Apa yang dihitung (Model v1)</h2>
      <p>
        Tujuh provinsi rawan gambut (Kalimantan Tengah, Riau, Sumatera Selatan, Jambi, Kalimantan Barat,
        Kalimantan Selatan, Kalimantan Timur) dibagi ke sel grid <span className="num">0,5° × 0,5°</span>{' '}
        (sekitar <span className="num">55 × 55</span> km). Setiap sel diberi skor <span className="num">0–100</span>{' '}
        dari enam sinyal:
      </p>
      <code className="formula">
        <span className="term">skor = 100 × (</span>{' '}
        <span className="term">
          <Sourced value={fmtWeight.format(w.hotspots)} source={DIHITUNG} /> · h +
        </span>{' '}
        <span className="term">
          <Sourced value={fmtWeight.format(w.kbdi)} source={DIHITUNG} /> · k +
        </span>{' '}
        <span className="term">
          <Sourced value={fmtWeight.format(w.dryDays)} source={DIHITUNG} /> · d +
        </span>{' '}
        <span className="term">
          <Sourced value={fmtWeight.format(w.rain30)} source={DIHITUNG} /> · r +
        </span>{' '}
        <span className="term">
          <Sourced value={fmtWeight.format(w.vpd)} source={DIHITUNG} /> · v +
        </span>{' '}
        <span className="term">
          <Sourced value={fmtWeight.format(w.peatDrought)} source={DIHITUNG} /> · p )
        </span>
      </code>
      <p>
        <strong>h — titik panas 24 jam.</strong> Jumlah lokasi unik (dibulatkan ke sekitar{' '}
        <span className="num">1 km</span>) di dalam sel yang memiliki sedikitnya satu deteksi panas
        bukan-keyakinan-rendah dalam 24 jam terakhir, diskalakan dengan{' '}
        <span className="num">h = min(1, ln(1 + n) / ln(1 + 20))</span>. Satu api yang terlihat oleh beberapa satelit
        dihitung sekali. Titik panas adalah deteksi panas, bukan kebakaran terkonfirmasi.
      </p>
      <p>
        <strong>k — indeks kekeringan KBDI.</strong> Keetch-Byram Drought Index (<span className="num">0–800</span>,
        pemanasan 60 hari dari curah hujan dan suhu maksimum harian, intersepsi hujan{' '}
        <span className="num">5,08 mm</span>, acuan hujan tahunan tropis <span className="num">2.400 mm</span>),
        diskalakan <span className="num">k = clamp(KBDI / 600, 0, 1)</span>. Menangkap pengeringan lapisan organik yang
        lambat pulih oleh gerimis tipis.
      </p>
      <p>
        <strong>d — hari tanpa hujan.</strong> Hari berturut-turut dengan curah hujan di bawah{' '}
        <span className="num">1 mm</span> sampai kemarin, diskalakan <span className="num">d = min(1, hari / 14)</span>.
      </p>
      <p>
        <strong>r — defisit hujan 30 hari.</strong> Total curah hujan 30 hari terakhir dibandingkan{' '}
        <span className="num">150 mm</span>: <span className="num">r = clamp(1 − hujan / 150, 0, 1)</span>.
      </p>
      <p>
        <strong>v — tekanan kering udara (VPD 7 hari).</strong> Rata-rata 7 hari Vapour Pressure Deficit harian
        maksimum, diskalakan <span className="num">v = clamp((VPD − 0,8) / 1,7, 0, 1)</span>.
      </p>
      <p>
        <strong>p — lahan gambut yang mengering.</strong> Hasil kali fraksi tutupan gambut sel (GFW v20230315) dengan
        indeks kekeringan <span className="num">p = fraksi_gambut × k</span>. Gambut basah (<span className="num">k ≈ 0</span>)
        menyumbang nol.
      </p>
      <p>
        <strong>Skor pra-api &amp; proyeksi 7 hari.</strong> Kode juga menghitung <span className="num">preFireScore</span>{' '}
        (cuaca dan gambut tanpa titik panas) serta proyeksi 7 hari (<span className="num">src/lib/forecast.ts</span>)
        dari prakiraan Open-Meteo <span className="num">H+1..H+7</span>.
      </p>

      <h3>Kelas risiko</h3>
      <table>
        <thead>
          <tr>
            <th scope="col">Kelas</th>
            <th scope="col">Rentang skor</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Rendah</td>
            <td className="num">
              <Sourced value={`< ${t.rendah}`} source={DIHITUNG} />
            </td>
          </tr>
          <tr>
            <td>Sedang</td>
            <td className="num">
              <Sourced value={`${t.rendah} – < ${t.sedang}`} source={DIHITUNG} />
            </td>
          </tr>
          <tr>
            <td>Tinggi</td>
            <td className="num">
              <Sourced value={`${t.sedang} – < ${t.tinggi}`} source={DIHITUNG} />
            </td>
          </tr>
          <tr>
            <td>Sangat tinggi</td>
            <td className="num">
              <Sourced value={`≥ ${t.tinggi}`} source={DIHITUNG} />
            </td>
          </tr>
        </tbody>
      </table>

      <h3>Jika ada sinyal yang hilang</h3>
      <p>
        Sinyal yang tidak tersedia tidak dianggap nol: bobotnya dibuang, dan bobot sinyal tersisa dinormalisasi ulang
        ke total <span className="num">1</span>. Jika keenam sinyal hilang, skor, rentang, dan kelas tidak ditampilkan
        (tanpa data), bukan nol.
      </p>

      <h3>Ketidakpastian dan keyakinan</h3>
      <p>
        Rentang ketidakpastian:{' '}
        <span className="num">u = 5 + 8 × (jumlah sinyal hilang) + 6 (jika sumber skor basi/gagal)</span>, ditampilkan
        sebagai <span className="num">[skor − u, skor + u]</span> yang dipotong ke <span className="num">0–100</span>.
        Kegagalan sumber pembanding (BMKG, SiPongi, PetaBencana) tetap dicatat di Kesehatan data tanpa mengaburkan
        ketidakpastian skor cuaca-satelit.
      </p>
      <p>
        Keyakinan mulai dari <em>tinggi</em>, turun satu tingkat jika <span className="num">1–2</span> sinyal hilang
        (atau dua tingkat jika <span className="num">≥ 3</span> sinyal hilang), dan turun satu tingkat lagi jika ada
        sumber skor basi/gagal; terendah <em>rendah</em>. Skor wilayah memakai <span className="num">persentil ke-75</span>{' '}
        skor sel.
      </p>

      <h3>Indeks kerentanan gambut PFVI (adaptasi peatfr)</h3>
      <p>
        Selain skor gabungan v1, Bara juga menghitung{' '}
        <strong>Peat Fire Vulnerability Index (PFVI, skala 0–300)</strong> melalui terjemahan TypeScript murni{' '}
        (<span className="num">src/lib/peatfr.ts</span>) dari paket sumber terbuka berlisensi MIT{' '}
        <a href={PEATFR_ATTRIBUTION.repoUrl} target="_blank" rel="noopener noreferrer">
          peatfr
        </a>{' '}
        karya <strong>Dr. Adilan Widyawan Mahdiyasa (ITB)</strong>, Melly, Udjianna Sekteria Pasaribu, Muh. Taufik, dan
        Bagus Putra Muljadi, berdasarkan formulasi Taufik dkk. (2022).
      </p>
      <p>
        Persamaan harian PFVI berjalan pada{' '}
        <span className="num">PFVI_t = PFVI_&#123;t−1&#125; + DF_t − RF_t − WTF_t</span> dengan empat kelas (
        <span className="num">≤ 75</span> rendah, <span className="num">&gt; 75 – ≤ 150</span> sedang,{' '}
        <span className="num">&gt; 150 – ≤ 225</span> tinggi, <span className="num">&gt; 225 – ≤ 300</span> ekstrem), acuan
        hujan tahunan tropis <span className="num">R0 = 3.000 mm</span>, intersepsi hujan <span className="num">5,1 mm</span>,
        serta kurva retensi air van Genuchten (<span className="num">WTF</span>) dan optimisasi Nelder-Mead. Tampilan grid
        Pantau menjalankan mode cuaca (<span className="num">WTF = 0</span>) karena stasiun muka air publik SIPALAGA/BRGM
        belum menyediakan REST API terbuka; data ekspor CSV stasiun lapangan dapat dikalibrasi penuh via{' '}
        <span className="num">src/lib/station.ts</span> dan tool MCP <span className="num">bara_calibrate_station_csv</span>.
        Kode simulator gambut milenial <span className="num">MPeat</span> (GPL-3.0) tidak diterjemahkan ke Bara.
      </p>
    </section>
  );
}
