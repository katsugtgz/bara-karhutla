import { relativeId } from '../../lib/time';
import type { LiveData, SourceRecord } from '../../lib/types';

const fmt = new Intl.NumberFormat('id-ID');
const HEALTH_UNIT: Record<string, string> = {
  'open-meteo': 'sel cuaca',
  'nasa-power': 'provinsi',
  bmkg: 'stasiun',
  sipongi: 'provinsi',
  petabencana: 'laporan',
};

function HealthRow({ rec }: { rec: SourceRecord }) {
  const count = rec.rows === null ? null : fmt.format(rec.rows);
  const unit = HEALTH_UNIT[rec.id] ?? 'titik';
  let detail: string;
  if (rec.status === 'ok') {
    detail =
      count === null
        ? `jumlah tidak tersedia, ${relativeId(rec.fetchedAt)}`
        : `${count} ${unit}, ${relativeId(rec.fetchedAt)}`;
  } else if (rec.status === 'empty') {
    detail = `berkas kosong (0 ${unit}), ${relativeId(rec.fetchedAt)}`;
  } else if (rec.status === 'stale') {
    detail = `gagal, memakai snapshot ${relativeId(rec.fetchedAt)}`;
  } else {
    detail = 'gagal, tidak ada snapshot.';
  }
  const dot = rec.status === 'ok' ? 'dot' : rec.status === 'empty' ? 'dot dot-empty' : 'dot dot-failed';
  return (
    <p className="health-row">
      <span className={dot} aria-hidden="true" />
      <span>
        <span className="health-name">{rec.name}</span>
        <span className="health-detail">
          {detail}
          {rec.warning ? <strong className="health-warning"> Peringatan: {rec.warning}</strong> : null}
        </span>
      </span>
    </p>
  );
}

/** Source freshness & error status list in the lower Pantau panel. */
export function HealthPanel({ live }: { live: LiveData | null }) {
  return (
    <section aria-label="Kesehatan data">
      <h2>Kesehatan data</h2>
      {live === null ? <p>Memuat…</p> : live.sources.map((s) => <HealthRow key={s.id} rec={s} />)}
    </section>
  );
}
