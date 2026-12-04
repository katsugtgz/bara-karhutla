import { useEffect, useState, type ReactNode } from 'react';
import { Sourced, type SourcedSource } from '../../components/Sourced';
import { loadBacktestReport } from '../../lib/client-data';
import type { BacktestMetrics, BacktestReport, BacktestYearBreakdown } from '../../lib/types';

const fmt = new Intl.NumberFormat('id-ID');
const fmt1 = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });

function pickModel(models: BacktestMetrics[], id: BacktestMetrics['model']): BacktestMetrics | undefined {
  return models.find((m) => m.model === id);
}

function fmtPair(m?: BacktestMetrics): string {
  if (!m) return '—';
  const lead = m.medianLeadDays === null ? 't/a' : `${fmt1.format(m.medianLeadDays)}h`;
  const rec = m.fireDayRecallPct === null ? 't/a' : `${fmt1.format(m.fireDayRecallPct)}%`;
  return `${lead} / ${rec}`;
}

function overallCells(m: BacktestMetrics): { key: string; value: string | null; unit?: string }[] {
  return [
    { key: 'ep', value: `${m.episodesDetected} dari ${m.episodesTotal}` },
    { key: 'lead', value: m.medianLeadDays === null ? null : fmt1.format(m.medianLeadDays), unit: m.medianLeadDays === null ? undefined : 'hari' },
    { key: 'recall', value: m.fireDayRecallPct === null ? null : `${fmt1.format(m.fireDayRecallPct)}%` },
    {
      key: 'fa',
      value:
        m.falseAlarmRatePct === null
          ? null
          : `${fmt1.format(m.falseAlarmRatePct)}% (${fmt.format(m.falseAlarmDays)}/${fmt.format(m.warningDays)})`,
    },
  ];
}

function yearCells(row: BacktestYearBreakdown): { key: string; val: string }[] {
  return [
    { key: 'episodes', val: String(row.episodesTotal) },
    {
      key: 'sipongi',
      val: row.sipongiBurnedHa == null ? 'tidak tersedia' : fmt.format(Math.round(row.sipongiBurnedHa)),
    },
    { key: 'base', val: fmtPair(pickModel(row.models, 'baseline-hotspot')) },
    { key: 'v1', val: fmtPair(pickModel(row.models, 'bara-v1')) },
    { key: 'prefire', val: fmtPair(pickModel(row.models, 'bara-v1-prefire')) },
    { key: 'pfvi', val: fmtPair(pickModel(row.models, 'peatfr-pfvi')) },
  ];
}

function ScrollTable({
  captionId,
  caption,
  headers,
  children,
}: {
  captionId: string;
  caption: string;
  headers: string[];
  children: ReactNode;
}) {
  return (
    <div className="table-scroll" role="region" aria-labelledby={captionId} tabIndex={0}>
      <table>
        <caption id={captionId} className="sourced-meta">
          {caption}
        </caption>
        <thead>
          <tr>
            {headers.map((h) => (
              <th scope="col" key={h}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function BacktestTables({ report, btSource }: { report: BacktestReport; btSource: SourcedSource }) {
  return (
    <>
      <p>
        Sistem diuji ulang pada musim kemarau Juli–November 2015, 2019, dan 2023 di Kalimantan Tengah, Riau, dan
        Sumatera Selatan dengan ambang peringatan skor <span className="num">≥ {report.config.warningThreshold}</span> dan
        definisi episode kebakaran besar <span className="num">≥ {report.config.majorFireDailyHotspots}</span> titik panas
        unik MODIS/hari setelah jeda minimal <span className="num">{report.config.episodeQuietGapDays}</span> hari.
      </p>

      <ScrollTable
        captionId="bt-overall-cap"
        caption={`Perbandingan model pada semua provinsi dan tahun uji (${report.config.years.join(', ')}).`}
        headers={['Model', 'Episode terdeteksi', 'Median hari lebih awal', 'Recall hari api', 'Alarm palsu (hari)']}
      >
        {report.overall.map((m) => (
          <tr key={m.model}>
            <th scope="row">{m.label}</th>
            {overallCells(m).map((cell) => (
              <td key={cell.key} className="num">
                <Sourced value={cell.value} unit={cell.unit} source={btSource} />
              </td>
            ))}
          </tr>
        ))}
      </ScrollTable>

      <ScrollTable
        captionId="bt-year-cap"
        caption="Rincian per tahun dan provinsi: median hari lebih awal (lead time) serta recall hari api."
        headers={[
          'Tahun & provinsi',
          'Episode',
          'Luas SiPongi (ha)',
          'Baseline (lead / recall)',
          'Bara v1 (lead / recall)',
          'Bara v1 pra-api (lead / recall)',
          'PFVI peatfr (lead / recall)',
        ]}
      >
        {report.byYearRegion.map((row) => (
          <tr key={`${row.year}-${row.regionId}`}>
            <th scope="row">
              {row.year} — {row.regionName}
            </th>
            {yearCells(row).map((c) => (
              <td key={c.key} className="num">
                {c.val}
              </td>
            ))}
          </tr>
        ))}
      </ScrollTable>

      <p>
        Catatan penting: titik panas MODIS dipakai sebagai proksi kejadian kebakaran untuk uji mundur, disandingkan
        dengan luas indikatif terbakar resmi SiPongi/KLHK. Kalibrasi ambang di tiap daerah tetap memerlukan tinjauan ahli
        dan pengalaman petugas lapangan.
      </p>
      {report.sources.length > 0 ? (
        <ul className="sourced-meta">
          {report.sources.map((src) => (
            <li key={src.name}>
              <a href={src.url} target="_blank" rel="noopener noreferrer">
                {src.name}
              </a>
              {src.note ? ` — ${src.note}` : ''}
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

/** Historical validation tables (2015, 2019, 2023) comparing Bara v1 against v0, hotspot baseline, and PFVI. */
export function BacktestSection() {
  const [report, setReport] = useState<BacktestReport | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const ctrl = new AbortController();
    loadBacktestReport(import.meta.env.BASE_URL, ctrl.signal)
      .then((d) => {
        if (!cancelled) setReport(d);
      })
      .catch(() => {
        if (!cancelled) setMissing(true);
      });
    return () => {
      cancelled = true;
      ctrl.abort();
    };
  }, []);

  const btSource: SourcedSource | null = report
    ? {
        name: 'Uji historis Bara (MODIS 6.1 + Open-Meteo ERA5 + GFW Peatlands + SiPongi)',
        url: 'https://firms.modaps.eosdis.nasa.gov/download/',
        period: 'Jul–Nov 2015, 2019, 2023 (Kalteng, Riau, Sumsel)',
        fetchedAt: report.generatedAt,
        status: 'dihitung',
        note: report.note,
      }
    : null;

  return (
    <section>
      <h2>Hasil uji historis (backtesting 2015, 2019, 2023)</h2>
      {report && btSource ? (
        <BacktestTables report={report} btSource={btSource} />
      ) : (
        <p>{missing ? 'Berkas hasil backtesting belum tersedia di lingkungan ini.' : 'Memuat hasil uji historis…'}</p>
      )}
    </section>
  );
}
