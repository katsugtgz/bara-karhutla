import { useEffect, useState } from 'react';
import { loadFetchLogLines, type MetodeLogLine } from '../../lib/client-data';
import type { SourceStatus } from '../../lib/types';

const STATUS_WORD: Record<SourceStatus, string> = {
  ok: 'ok',
  empty: 'kosong',
  stale: 'basi',
  failed: 'gagal',
};
const STATUS_DOT: Record<SourceStatus, string> = {
  ok: 'dot',
  empty: 'dot dot-empty',
  stale: 'dot dot-failed',
  failed: 'dot dot-failed',
};
const wibShort = new Intl.DateTimeFormat('id-ID', {
  day: 'numeric',
  month: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Asia/Jakarta',
});
const SOURCE_ORDER = [
  'firms-viirs-snpp',
  'firms-viirs-noaa20',
  'firms-viirs-noaa21',
  'firms-modis',
  'open-meteo',
  'nasa-power',
  'bmkg',
  'sipongi',
  'petabencana',
];
const SOURCE_SHORT: Record<string, string> = {
  'firms-viirs-snpp': 'VIIRS S-NPP',
  'firms-viirs-noaa20': 'VIIRS NOAA-20',
  'firms-viirs-noaa21': 'VIIRS NOAA-21',
  'firms-modis': 'MODIS',
  'open-meteo': 'Open-Meteo',
  'nasa-power': 'NASA POWER',
  bmkg: 'BMKG',
  sipongi: 'SiPongi',
  petabencana: 'PetaBencana',
};

function shortWib(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${wibShort.format(d).replace(':', '.').replace(', ', ', ')} WIB`;
}

/** Last 20 pipeline runs from fetch-log.jsonl. */
export function LogTable() {
  const [lines, setLines] = useState<MetodeLogLine[] | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const ctrl = new AbortController();
    loadFetchLogLines(import.meta.env.BASE_URL, ctrl.signal)
      .then((rows) => {
        if (!cancelled) setLines(rows);
      })
      .catch(() => {
        if (!cancelled) setMissing(true);
      });
    return () => {
      cancelled = true;
      ctrl.abort();
    };
  }, []);

  if (missing) {
    return <p>Berkas log pengambilan data tidak ditemukan. Pipeline live belum pernah dijalankan di lingkungan ini.</p>;
  }
  if (!lines) return <p>Memuat log…</p>;

  const cols = SOURCE_ORDER.filter((id) => lines.some((l) => l.sources.some((s) => s.id === id)));
  const warnings = [...lines]
    .reverse()
    .flatMap((l) =>
      l.sources
        .map((s) => (s.warning ? `${shortWib(l.generatedAt)} — ${SOURCE_SHORT[s.id] ?? s.id}: ${s.warning}` : null))
        .filter((w): w is string => w !== null),
    );

  return (
    <>
      <div className="table-scroll" role="region" aria-labelledby="log-caption" tabIndex={0}>
        <table className="log-table">
          <caption id="log-caption" className="sourced-meta">
            20 baris terakhir berkas <span className="num">data/fetch-log.jsonl</span>. Status per sumber pada saat
            pengambilan.
          </caption>
          <thead>
            <tr>
              <th scope="col">Waktu (WIB)</th>
              {cols.map((c) => (
                <th scope="col" key={c}>
                  {SOURCE_SHORT[c] ?? c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.generatedAt}>
                <td className="num">{shortWib(l.generatedAt)}</td>
                {cols.map((c) => {
                  const s = l.sources.find((x) => x.id === c);
                  return (
                    <td key={c} className="log-status" title={s?.warning ?? undefined}>
                      {s ? (
                        <>
                          <span className={STATUS_DOT[s.status]} aria-hidden="true" />
                          {STATUS_WORD[s.status]}
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {warnings.length > 0 ? (
        <ul className="log-warnings">
          {warnings.map((w) => (
            <li key={w}>
              <strong>Peringatan:</strong> {w}
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}
