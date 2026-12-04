/**
 * Story figures for /kisah/.
 * - Annual burned-area totals 2015–Juli 2026 were verified directly against the
 *   official SiPongi API (`opsroom.sipongidata.my.id/api/list/luas-kebakaran/provinsi`).
 * - Pre-2015 figures (2006–2012, 2014) and secondary estimates (economic loss,
 *   ISPA cases, peat-only breakdown, Oct 2026 estimates) come from search
 *   summaries and remain marked `belum diverifikasi`. 2013 is omitted rather
 *   than fabricated.
 */

export type VerifyStatus = 'terverifikasi' | 'belum diverifikasi' | 'dihitung';

export interface StorySource {
  name: string;
  url?: string;
  period: string;
  status: VerifyStatus;
  note?: string;
}

export interface StoryFigure {
  id: string;
  year: number;
  label: string;
  /** Display-ready Indonesian value, or null when there is no number to show. */
  value: string | null;
  unit?: string;
  source: StorySource;
}

const SIPONGI_LUAS_URL = 'https://sipongi.gakkum.kehutanan.go.id/indikasi-luas-kebakaran';

export const sources = {
  klhkDuaDasawarsa: {
    name: 'Ringkasan laporan KLHK "Dua Dasawarsa Pemantauan Karhutla" (2006–2014)',
    url: 'https://sipongi.gakkum.kehutanan.go.id/indikasi-luas-kebakaran',
    period: '2006–2014',
    status: 'belum diverifikasi',
    note: 'Diambil dari ringkasan pencarian publikasi KLHK; PDF penuh belum diverifikasi langsung.',
  },
  sipongiResmi: {
    name: 'SiPongi (Kementerian Kehutanan)',
    url: SIPONGI_LUAS_URL,
    period: '2015–Juli 2026',
    status: 'terverifikasi',
    note: 'Diverifikasi langsung dari API resmi SiPongi (opsroom.sipongidata.my.id), pembaruan data sampai Juli 2026.',
  },
  datasatu2015: {
    name: 'SiPongi via Datasatu',
    url: 'https://datasatu.com/lingkungan/2820839/rekor-karhutla-2015-lahan-indonesia-terbakar-hingga-jutaan-hektare',
    period: '2015',
    status: 'belum diverifikasi',
  },
  pantauGambut: {
    name: 'Pantau Gambut',
    url: 'https://pantaugambut.id/pelajari/sejarah',
    period: '2016–2019',
    status: 'belum diverifikasi',
  },
  kompas2023: {
    name: 'Kompaspedia',
    url: 'https://kompaspedia.kompas.id/baca/paparan-topik/jejak-kebakaran-hutan-dan-lahan-di-indonesia',
    period: '2023',
    status: 'belum diverifikasi',
    note: 'Konteks kejadian El Niño 2023 (kawasan Gunung Arjuno).',
  },
  zonaUtara2026: {
    name: 'Zona Utara mengutip CELIOS',
    url: 'https://zonautara.com/2026/11/04/tagihan-karhutla-2026-hingga-rp565-triliun-dari-hutan-terbakar-sampai-biaya-berobat/',
    period: 's.d. Okt 2026',
    status: 'belum diverifikasi',
  },
  mediaKompeten: {
    name: 'Media Kompeten via SiPongi',
    url: 'https://www.mediakompeten.co.id/luas-kebakaran-hutan-indonesia',
    period: '2015–Okt 2026',
    status: 'belum diverifikasi',
    note: 'Belum dipastikan metode hitungnya sama dengan angka tahunan SiPongi.',
  },
  bpkDki: {
    name: 'BPK RI (luas Provinsi DKI Jakarta)',
    url: 'https://jakarta.bpk.go.id/pemerintah-provinsi-dki-jakarta/',
    period: '2015 (perbandingan)',
    status: 'dihitung',
    note: 'Perhitungan sendiri: 2.611.411 ha = 26.114 km²; DKI Jakarta 661,52 km² → ≈ 39 kali.',
  },
} satisfies Record<string, StorySource>;

const sipongiYear = (period: string, note?: string): StorySource => ({
  ...sources.sipongiResmi,
  period,
  note: note ?? sources.sipongiResmi.note,
});

const klhkUnverified = (period: string): StorySource => ({
  ...sources.klhkDuaDasawarsa,
  period,
});

export const figures = {
  luas2006: { id: 'luas-2006', year: 2006, label: 'Luas terbakar 2006', value: '3.881.992', unit: 'ha', source: klhkUnverified('2006') },
  luas2007: { id: 'luas-2007', year: 2007, label: 'Luas terbakar 2007', value: '593.289', unit: 'ha', source: klhkUnverified('2007') },
  luas2008: { id: 'luas-2008', year: 2008, label: 'Luas terbakar 2008', value: '397.674', unit: 'ha', source: klhkUnverified('2008') },
  luas2009: { id: 'luas-2009', year: 2009, label: 'Luas terbakar 2009', value: '1.117.854', unit: 'ha', source: klhkUnverified('2009') },
  luas2010: { id: 'luas-2010', year: 2010, label: 'Luas terbakar 2010', value: '231.022', unit: 'ha', source: klhkUnverified('2010') },
  luas2011: { id: 'luas-2011', year: 2011, label: 'Luas terbakar 2011', value: '614.141', unit: 'ha', source: klhkUnverified('2011') },
  luas2012: { id: 'luas-2012', year: 2012, label: 'Luas terbakar 2012', value: '1.077.541', unit: 'ha', source: klhkUnverified('2012') },
  luas2014: { id: 'luas-2014', year: 2014, label: 'Luas terbakar 2014', value: '1.777.576', unit: 'ha', source: klhkUnverified('2014') },

  luas2015: {
    id: 'luas-2015',
    year: 2015,
    label: 'Luas indikatif terbakar 2015',
    value: '2,61 juta',
    unit: 'ha',
    source: sipongiYear('2015', 'Angka persis API resmi SiPongi: 2.611.411,44 ha.'),
  },
  luas2016: { id: 'luas-2016', year: 2016, label: 'Luas indikatif terbakar 2016', value: '438.363', unit: 'ha', source: sipongiYear('2016') },
  luas2017: { id: 'luas-2017', year: 2017, label: 'Luas indikatif terbakar 2017', value: '165.484', unit: 'ha', source: sipongiYear('2017') },
  luas2018: { id: 'luas-2018', year: 2018, label: 'Luas indikatif terbakar 2018', value: '529.267', unit: 'ha', source: sipongiYear('2018') },
  luas2019: {
    id: 'luas-2019',
    year: 2019,
    label: 'Luas indikatif terbakar 2019',
    value: '1.649.258',
    unit: 'ha',
    source: sipongiYear('2019', 'Diverifikasi dari API resmi SiPongi (1.649.258,00 ha).'),
  },
  luas2020: { id: 'luas-2020', year: 2020, label: 'Luas indikatif terbakar 2020', value: '296.942', unit: 'ha', source: sipongiYear('2020') },
  luas2021: { id: 'luas-2021', year: 2021, label: 'Luas indikatif terbakar 2021', value: '358.867', unit: 'ha', source: sipongiYear('2021') },
  luas2022: { id: 'luas-2022', year: 2022, label: 'Luas indikatif terbakar 2022', value: '204.894', unit: 'ha', source: sipongiYear('2022') },
  luas2023: {
    id: 'luas-2023',
    year: 2023,
    label: 'Luas indikatif terbakar 2023',
    value: '1.161.193',
    unit: 'ha',
    source: sipongiYear('2023', 'Diverifikasi dari API resmi SiPongi (1.161.192,90 ha).'),
  },
  luas2024: { id: 'luas-2024', year: 2024, label: 'Luas indikatif terbakar 2024', value: '376.805', unit: 'ha', source: sipongiYear('2024') },
  luas2025: {
    id: 'luas-2025',
    year: 2025,
    label: 'Luas indikatif terbakar 2025',
    value: '12.227',
    unit: 'ha',
    source: sipongiYear(
      '2025',
      'Angka persis API resmi SiPongi (opsroom.sipongidata.my.id) per Juli 2026: 12.226,72 ha. Sebagian ringkasan media lain mencatat angka berbeda sebelum/sesudah pembaruan.',
    ),
  },
  rugi2015: {
    id: 'rugi-2015',
    year: 2015,
    label: 'Perkiraan kerugian ekonomi 2015',
    value: 'Rp220 triliun',
    source: sources.datasatu2015,
  },
  ispa2015: {
    id: 'ispa-2015',
    year: 2015,
    label: 'Kasus ISPA akibat asap 2015',
    value: '504.000',
    unit: 'kasus',
    source: sources.datasatu2015,
  },
  skala2015: {
    id: 'skala-2015',
    year: 2015,
    label: 'Skala 2,61 juta ha',
    value: '≈ 39 kali',
    unit: 'luas DKI Jakarta',
    source: sources.bpkDki,
  },
  gambut2019Pg: {
    id: 'gambut-2019-pg',
    year: 2019,
    label: 'Luas gambut terbakar 2019',
    value: '711.927',
    unit: 'ha',
    source: sources.pantauGambut,
  },
  luas2026Jul: {
    id: 'luas-2026-jul',
    year: 2026,
    label: 'Luas terbakar Jan–Jul 2026',
    value: '202.011',
    unit: 'ha',
    source: sipongiYear('Jan–Jul 2026', 'Diverifikasi dari API resmi SiPongi (202.010,96 ha sampai Juli 2026).'),
  },
  luas2026Okt: {
    id: 'luas-2026-okt',
    year: 2026,
    label: 'Luas terbakar sampai Oktober 2026',
    value: '≈ 1,92 juta',
    unit: 'ha',
    source: sources.zonaUtara2026,
  },
  rugi2026: {
    id: 'rugi-2026',
    year: 2026,
    label: 'Perkiraan kerugian 2026',
    value: 'Rp565 triliun',
    source: sources.zonaUtara2026,
  },
  akumulasi: {
    id: 'akumulasi-2015-2026',
    year: 2026,
    label: 'Akumulasi 2015–Oktober 2026',
    value: '≈ 8,35 juta',
    unit: 'ha',
    source: sources.mediaKompeten,
  },
} satisfies Record<string, StoryFigure>;

/**
 * Figures whose main value is an annual burned area — used by the 20-year timeline.
 * 2013 is omitted because no verified annual figure is available.
 */
export const areaFiguresByYear: Record<number, StoryFigure> = {
  2006: figures.luas2006,
  2007: figures.luas2007,
  2008: figures.luas2008,
  2009: figures.luas2009,
  2010: figures.luas2010,
  2011: figures.luas2011,
  2012: figures.luas2012,
  2014: figures.luas2014,
  2015: figures.luas2015,
  2016: figures.luas2016,
  2017: figures.luas2017,
  2018: figures.luas2018,
  2019: figures.luas2019,
  2020: figures.luas2020,
  2021: figures.luas2021,
  2022: figures.luas2022,
  2023: figures.luas2023,
  2024: figures.luas2024,
  2025: figures.luas2025,
};
