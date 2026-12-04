import { Sourced, type SourcedSource } from '../../components/Sourced';
import { PEATFR_ATTRIBUTION, classifyPfvi } from '../../lib/peatfr';
import type { CellRisk, LiveData, PfviClass } from '../../lib/types';
import { RainSparkline } from './RainSparkline';

const PFVI_CLASS_WORD: Record<PfviClass, string> = {
  rendah: 'rendah',
  sedang: 'sedang',
  tinggi: 'tinggi',
  ekstrem: 'ekstrem',
};
const fmt = new Intl.NumberFormat('id-ID');
const fmt1 = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });
const fmt2 = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 });
const HOTSPOT_NOTE =
  'Lokasi unik ±1 km dengan sedikitnya satu deteksi bukan-keyakinan-rendah dari satelit mana pun. Satu api bisa terdeteksi beberapa satelit; dihitung sekali.';

interface SignalEntry {
  label: string;
  value: string | null;
  unit?: string;
  source: SourcedSource;
}

export interface SignalsPanelProps {
  summary: LiveData['regions'][number] | null;
  regionName: string;
  selectedCell: CellRisk | null;
  firmsSource: { name: string; url: string; fetchedAt: string | null };
  weatherSource: { name: string; url: string; fetchedAt: string | null };
  peatSourceUrl: string;
}

function buildHeadRows(
  summary: LiveData['regions'][number] | null,
  firmsSource: SignalsPanelProps['firmsSource'],
  weatherSource: SignalsPanelProps['weatherSource'],
): SignalEntry[] {
  const nFmt = (v: number | null | undefined, f: Intl.NumberFormat) => (v == null ? null : f.format(v));
  return [
    {
      label: 'Titik panas 24 jam',
      value: nFmt(summary?.hotspots24h, fmt),
      unit: 'titik',
      source: { ...firmsSource, period: '24 jam terakhir, semua satelit, dalam sel wilayah ini', note: HOTSPOT_NOTE },
    },
    {
      label: 'Titik panas 7 hari',
      value: nFmt(summary?.hotspots7d, fmt),
      unit: 'titik',
      source: { ...firmsSource, period: '7 hari terakhir, lokasi–tanggal unik', note: HOTSPOT_NOTE },
    },
    {
      label: 'Indeks kekeringan KBDI (median sel)',
      value: summary?.medianKbdi == null ? null : fmt.format(Math.round(summary.medianKbdi)),
      unit: 'dari 800',
      source: {
        ...weatherSource,
        period: 'pemanasan 60 hari',
        status: 'dihitung',
        note: 'Keetch-Byram Drought Index (0 basah jenuh, 800 kering ekstrem) dihitung dari hujan dan suhu maksimum harian.',
      },
    },
    {
      label: 'Hari tanpa hujan (median sel)',
      value: summary?.medianDryDays == null ? null : fmt.format(Math.round(summary.medianDryDays)),
      unit: 'hari',
      source: { ...weatherSource, period: '30 hari terakhir' },
    },
    {
      label: 'Hujan 30 hari (median sel)',
      value: nFmt(summary?.medianRain30, fmt1),
      unit: 'mm',
      source: { ...weatherSource, period: '30 hari terakhir' },
    },
  ];
}

function buildTailRows(
  summary: LiveData['regions'][number] | null,
  weatherSource: SignalsPanelProps['weatherSource'],
  peatSourceUrl: string,
): SignalEntry[] {
  const pfvi = summary?.medianPfvi;
  return [
    {
      label: 'Tekanan kering udara / VPD (7 hari)',
      value: summary?.medianVpdMax7d == null ? null : fmt2.format(summary.medianVpdMax7d),
      unit: 'kPa',
      source: {
        ...weatherSource,
        period: '7 hari terakhir (median sel)',
        note: 'Vapour Pressure Deficit maksimum harian; nilai tinggi berarti udara sangat mengeringkan bahan bakar.',
      },
    },
    {
      label: 'Tutupan lahan gambut (rata-rata sel)',
      value: summary?.meanPeatFraction == null ? null : fmt.format(Math.round(summary.meanPeatFraction * 100)),
      unit: '%',
      source: {
        name: 'Global Forest Watch — Global Peatland Extent v20230315',
        url: peatSourceUrl,
        period: 'peta statis (2023)',
        status: 'dihitung',
        note: 'Fraksi area gambut per sel 0,5°. Dalam skor v1, bobot gambut hanya aktif saat KBDI naik (gambut basah bernilai nol).',
      },
    },
    {
      label: 'Kerentanan gambut PFVI (adaptasi peatfr)',
      value: pfvi == null ? null : `${fmt.format(Math.round(pfvi))} (${PFVI_CLASS_WORD[classifyPfvi(pfvi)]})`,
      unit: 'dari 300',
      source: {
        name: 'Adaptasi paket peatfr (MIT) — Dr. Adilan Widyawan Mahdiyasa (ITB) dkk.',
        url: PEATFR_ATTRIBUTION.repoUrl,
        fetchedAt: weatherSource.fetchedAt,
        period: 'pemanasan 60 hari (mode cuaca, tanpa tinggi muka air)',
        status: 'dihitung',
        note: 'Diadaptasi dari peatfr (lisensi MIT) oleh Dr. Adilan Widyawan Mahdiyasa (ITB), Melly, Udjianna S. Pasaribu, Muh. Taufik, dan Bagus P. Muljadi, mengacu pada Taufik dkk. (2022). Menggunakan hujan dan suhu harian (WTF = 0) karena stasiun tinggi muka air lapangan belum tersambung.',
      },
    },
    {
      label: 'Kekeringan gambut (tinggi muka air)',
      value: 'belum tersedia',
      source: {
        name: 'Stasiun tinggi muka air gambut',
        note: 'Data stasiun tinggi muka air gambut belum tersambung sehingga faktor kapiler WTF pada PFVI belum aktif di pantauan live.',
      },
    },
  ];
}

function SignalRows({ rows }: { rows: SignalEntry[] }) {
  return (
    <>
      {rows.map((r) => (
        <div className="signal-row" key={r.label}>
          <dt>{r.label}</dt>
          <dd>
            <Sourced value={r.value} unit={r.unit} source={r.source} />
          </dd>
        </div>
      ))}
    </>
  );
}

/** Computed meteorological, hotspot, peatland, and PFVI (peatfr MIT) signal rows with provenance popovers. */
export function SignalsPanel({
  summary,
  regionName,
  selectedCell,
  firmsSource,
  weatherSource,
  peatSourceUrl,
}: SignalsPanelProps) {
  const sparkDaily = selectedCell ? selectedCell.weather.daily : (summary?.medianDaily30 ?? []);
  const sparkLabel = selectedCell ? 'sel terpilih' : regionName;
  const sparkDry = selectedCell ? selectedCell.weather.dryDays : (summary?.medianDryDays ?? null);
  const sparkRain = selectedCell ? selectedCell.weather.rain30 : (summary?.medianRain30 ?? null);

  return (
    <>
      <h2>Sinyal yang dihitung</h2>
      <dl>
        <SignalRows rows={buildHeadRows(summary, firmsSource, weatherSource)} />
        <RainSparkline daily={sparkDaily} label={sparkLabel} dryDays={sparkDry} rain30={sparkRain} />
        <SignalRows rows={buildTailRows(summary, weatherSource, peatSourceUrl)} />
      </dl>
    </>
  );
}
