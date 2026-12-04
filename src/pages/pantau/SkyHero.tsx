import type { CSSProperties } from 'react';
import { Sourced } from '../../components/Sourced';
import { SKY_CLASS, SKY_CLASS_WORD, SKY_NUM } from '../../lib/sky';
import { formatWib, relativeId } from '../../lib/time';
import type { LiveData, RegionId, RegionsFile } from '../../lib/types';

const fmt = new Intl.NumberFormat('id-ID');
const SCORE_SOURCE = {
  name: 'Skor Bara v1',
  url: `${import.meta.env.BASE_URL}metode/`,
  status: 'dihitung' as const,
  note: 'Model v1 (6 sinyal, teruji backtest 2015/2019/2023); menunggu validasi lapangan ahli.',
};

export interface SkyHeroProps {
  regionsFile: RegionsFile | null;
  regionId: RegionId;
  onChooseRegion: (id: RegionId) => void;
  live: LiveData | null;
  summary: LiveData['regions'][number] | null;
  nowMs: number;
  missingSignals: string[];
}

/** Primary sky banner with region selector, risk headline, range/confidence provenance, and staleness guard. */
export function SkyHero({ regionsFile, regionId, onChooseRegion, live, summary, nowMs, missingSignals }: SkyHeroProps) {
  const stale = live ? nowMs - Date.parse(live.generatedAt) > 6 * 3_600_000 : false;
  const skyNum = summary?.cls ? (SKY_NUM[summary.cls] ?? 0) : 0;
  const skyClass = summary?.cls ? SKY_CLASS[summary.cls] : null;
  return (
    <section
      className={`hero sky-panel ${skyClass ?? 'sky-hatch'}`}
      style={{ '--sky': `var(--sky-${skyNum})` } as CSSProperties}
    >
      <div className="region-row">
        <label className="region-label">
          Wilayah{' '}
          <select
            className="region-select"
            value={regionId}
            onChange={(e) => onChooseRegion(e.target.value as RegionId)}
            aria-label="Pilih wilayah"
          >
            {(regionsFile?.regions ?? [{ id: 'kalteng' as const, name: 'Kalimantan Tengah' }]).map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {summary === null ? (
        <>
          <h1 className="risk-sentence">Memuat data risiko…</h1>
          <p className="risk-fetch">Data diambil dari NASA FIRMS dan Open-Meteo.</p>
        </>
      ) : summary.score === null ? (
        <>
          <h1 className="risk-sentence">Risiko belum bisa dihitung.</h1>
          <p className="risk-range">Data {missingSignals.join(' dan ') || 'sinyal'} tidak tersedia.</p>
        </>
      ) : (
        <>
          <h1 className="risk-sentence">Risiko kebakaran hari ini {SKY_CLASS_WORD[summary.cls ?? '']}.</h1>
          <p className="risk-range">
            <Sourced
              value={`Rentang ${fmt.format(Math.round(summary.range![0]))}–${fmt.format(
                Math.round(summary.range![1]),
              )} dari\u00A0100, keyakinan ${summary.confidence}.`}
              source={SCORE_SOURCE}
            />
          </p>
        </>
      )}
      {live ? (
        <p className="risk-fetch">
          Data diambil {relativeId(live.generatedAt, nowMs)} ({formatWib(live.generatedAt)}).
        </p>
      ) : null}
      {stale && live ? (
        <p className="risk-stale">
          Data ini sudah lebih dari 6 jam. Pembaruan terjadwal mungkin gagal; cek Kesehatan data di bawah.
        </p>
      ) : null}
    </section>
  );
}
