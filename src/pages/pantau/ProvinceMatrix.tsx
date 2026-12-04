import { SKY_CLASS_WORD, SKY_NUM } from '../../lib/sky';
import type { RegionId, RegionSummary } from '../../lib/types';

const fmt = new Intl.NumberFormat('id-ID');

export interface ProvinceMatrixProps {
  regions: RegionSummary[];
  activeId: RegionId;
  onSelectRegion: (id: RegionId) => void;
}

/** Interactive 7-province risk matrix sorted highest score first for quick comparison. */
export function ProvinceMatrix({ regions, activeId, onSelectRegion }: ProvinceMatrixProps) {
  if (regions.length === 0) return null;
  const sorted = [...regions].sort((a, b) => (b.score ?? -1) - (a.score ?? -1));

  return (
    <section aria-label="Ringkasan tujuh provinsi">
      <h2>Ringkasan 7 provinsi</h2>
      <ol className="matrix-list">
        {sorted.map((r) => {
          const sky = r.cls ? (SKY_NUM[r.cls] ?? 0) : 0;
          const scoreTxt =
            r.score === null
              ? 'tanpa data'
              : `${fmt.format(Math.round(r.score))}/100 (${SKY_CLASS_WORD[r.cls ?? ''] ?? '—'})`;
          const hs = r.hotspots24h === null ? 't/a' : `${fmt.format(r.hotspots24h)} titik`;
          const kbdi = r.medianKbdi == null ? 't/a' : fmt.format(Math.round(r.medianKbdi));
          const pfvi = r.medianPfvi == null ? 't/a' : `${fmt.format(Math.round(r.medianPfvi))}/300`;
          return (
            <li key={r.id}>
              <button
                type="button"
                className="matrix-btn"
                aria-current={r.id === activeId ? 'true' : undefined}
                onClick={() => onSelectRegion(r.id)}
              >
                <span className="topcell-swatch" style={{ background: `var(--sky-${sky})` }} aria-hidden="true" />
                <span className="matrix-main">
                  <span className="matrix-name">{r.name}</span>
                  <span className="matrix-meta">
                    {hs} · KBDI {kbdi} · PFVI {pfvi}
                  </span>
                </span>
                <span className="matrix-score">{scoreTxt}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
