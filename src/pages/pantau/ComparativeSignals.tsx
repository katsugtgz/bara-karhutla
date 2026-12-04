import { Sourced } from '../../components/Sourced';
import type { BmkgComparison, RegionSummary, SiPongiComparison, SourceRecord } from '../../lib/types';

const fmt = new Intl.NumberFormat('id-ID');
const fmt1 = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });

export interface ComparativeSignalsProps {
  summary: RegionSummary | null;
  bmkgSource: SourceRecord | null;
  sipongiSource: SourceRecord | null;
  petaSource: SourceRecord | null;
}

function formatBmkg(bmkg: BmkgComparison | null): string | null {
  if (!bmkg) return null;
  const temp = bmkg.tempC === null ? '—' : `${fmt1.format(bmkg.tempC)} °C`;
  const rh = bmkg.humidityPct === null ? '—' : `${fmt.format(Math.round(bmkg.humidityPct))}%`;
  return `${temp}, RH ${rh}, ${bmkg.weatherDesc}`;
}

function sipongiNote(sipongi: SiPongiComparison | null): string {
  if (sipongi && sipongi.prevYearHa !== null) {
    return `Pembanding luas terbakar resmi (bukan sinyal skor). Tahun sebelumnya (${sipongi.year - 1}): ${fmt1.format(sipongi.prevYearHa)} ha.`;
  }
  return 'Pembanding luas terbakar resmi Kementerian Kehutanan (tidak masuk ke skor risiko).';
}

function petaSourceMeta(petaSource: SourceRecord | null) {
  const status = petaSource?.status;
  if (status === 'failed') {
    return {
      name: 'PetaBencana.id (api & kabut asap)',
      url: 'https://petabencana.id/',
      fetchedAt: petaSource?.fetchedAt ?? null,
      note: 'Pengambilan laporan warga PetaBencana gagal; data tidak tersedia.',
    };
  }
  if (status === 'stale') {
    return {
      name: 'PetaBencana.id (api & kabut asap)',
      url: 'https://petabencana.id/',
      period: 'Snapshot sebelumnya (pengambilan terkini gagal, bisa berisi laporan lebih dari 7 hari lalu)',
      fetchedAt: petaSource?.fetchedAt ?? null,
      status: 'belum diverifikasi' as const,
      note: 'Pengambilan live PetaBencana gagal; menampilkan snapshot terakhir yang berhasil (bukan konfirmasi kejadian).',
    };
  }
  return {
    name: 'PetaBencana.id (api & kabut asap)',
    url: 'https://petabencana.id/',
    period: '7 hari terakhir di provinsi ini',
    fetchedAt: petaSource?.fetchedAt ?? null,
    note: 'Konfirmasi warga yang masuk lewat PetaBencana.id; bukan verifikasi resmi kejadian.',
  };
}

/** Official & citizen comparative indicators (kept strictly separate from risk model inputs). */
export function ComparativeSignals({ summary, bmkgSource, sipongiSource, petaSource }: ComparativeSignalsProps) {
  const sipongi = summary?.sipongi ?? null;
  const bmkg = summary?.bmkg ?? null;

  return (
    <section aria-label="Pembanding resmi dan laporan warga">
      <h2>Pembanding resmi &amp; lapangan</h2>
      <dl>
        <div className="signal-row">
          <dt>Luas indikatif terbakar (SiPongi)</dt>
          <dd>
            <Sourced
              value={sipongi && sipongi.areaHa !== null ? fmt1.format(sipongi.areaHa) : null}
              unit="ha"
              source={{
                name: 'SiPongi (Kementerian Kehutanan)',
                url: 'https://sipongi.gakkum.kehutanan.go.id/indikasi-luas-kebakaran',
                period: sipongi ? `Tahun ${sipongi.year} (s.d. ${sipongi.periodLabel})` : undefined,
                fetchedAt: sipongiSource?.fetchedAt ?? null,
                status: 'terverifikasi',
                note: sipongiNote(sipongi),
              }}
            />
          </dd>
        </div>
        <div className="signal-row">
          <dt>Cuaca ibu kota provinsi (BMKG)</dt>
          <dd>
            <Sourced
              value={formatBmkg(bmkg)}
              source={{
                name: 'BMKG prakiraan cuaca publik',
                url: 'https://www.bmkg.go.id/',
                period: bmkg ? `${bmkg.stationName}, ${bmkg.localDatetime}` : undefined,
                fetchedAt: bmkgSource?.fetchedAt ?? null,
                note: bmkg
                  ? `Kode wilayah ${bmkg.adm4}. Pembanding stasiun resmi terhadap Open-Meteo (belum dipakai dalam skor).`
                  : 'Data prakiraan BMKG untuk provinsi ini belum tersedia.',
              }}
            />
          </dd>
        </div>
        <div className="signal-row">
          <dt>Laporan warga (PetaBencana)</dt>
          <dd>
            <Sourced
              value={summary?.citizenReports7d != null ? fmt.format(summary.citizenReports7d) : null}
              unit="laporan"
              source={petaSourceMeta(petaSource)}
            />
          </dd>
        </div>
      </dl>
    </section>
  );
}
