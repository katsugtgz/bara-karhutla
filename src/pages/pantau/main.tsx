import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { createRoot } from 'react-dom/client';
import { StrictMode } from 'react';
import '@fontsource-variable/anybody/wdth.css';
import '@fontsource-variable/atkinson-hyperlegible-next';
import '../../styles/tokens.css';
import '../../styles/base.css';
import './vendor-maplibre.css';
import './monitor.css';
import { SiteHeader } from '../../components/SiteHeader';
import { Sourced } from '../../components/Sourced';
import { relativeId, formatWib } from '../../lib/time';
import type { LiveData, RegionId, RegionsFile, SourceRecord } from '../../lib/types';
import { OpsMap } from './OpsMap';

const SKY_CLASS: Record<string, string> = {
  rendah: 'sky-1',
  sedang: 'sky-2',
  tinggi: 'sky-3',
  'sangat-tinggi': 'sky-4',
};
const SKY_N: Record<string, number> = { rendah: 1, sedang: 2, tinggi: 3, 'sangat-tinggi': 4 };
const CLASS_WORD: Record<string, string> = {
  rendah: 'rendah',
  sedang: 'sedang',
  tinggi: 'tinggi',
  'sangat-tinggi': 'sangat tinggi',
};
const SIGNAL_WORD: Record<string, string> = {
  hotspots24h: 'titik panas 24 jam',
  dryDays: 'hari tanpa hujan',
  rain30: 'hujan 30 hari',
};

const fmt = new Intl.NumberFormat('id-ID');
const fmt1 = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });
const HOTSPOT_NOTE =
  'Lokasi unik ±1 km dengan sedikitnya satu deteksi bukan-keyakinan-rendah dari satelit mana pun. Satu api bisa terdeteksi beberapa satelit; dihitung sekali.';
const METODE_URL = `${import.meta.env.BASE_URL}metode/`;
const SCORE_SOURCE = {
  name: 'Skor Bara v0',
  url: METODE_URL,
  status: 'dihitung' as const,
  note: 'Bobot dan ambang masih draf, menunggu kalibrasi ahli.',
};

function readInitialRegion(regions: RegionsFile | null): RegionId {
  try {
    const v = new URLSearchParams(window.location.search).get('wilayah');
    if (v && regions?.regions.some((r) => r.id === v)) return v as RegionId;
  } catch {
    /* private mode etc. — fall through to default */
  }
  return 'kalteng';
}

const byId = <T extends { id: string }>(rows: T[]) => new Map(rows.map((r) => [r.id, r]));

function cellLabel(cell: { center: [number, number] }, score: number | null, cls: string | null) {
  const [lon, lat] = cell.center;
  const pos = `Sel ${fmt1.format(Math.abs(lat))}° ${lat < 0 ? 'LS' : 'LU'} ${fmt1.format(lon)}° BT`;
  const skor = score === null ? 'skor tidak bisa dihitung' : `skor ${fmt.format(Math.round(score))}, ${CLASS_WORD[cls ?? ''] ?? 'tanpa kelas'}`;
  return { pos, skor };
}

export function Pantau() {
  const [live, setLive] = useState<LiveData | null>(null);
  const [regionsFile, setRegionsFile] = useState<RegionsFile | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [regionId, setRegionId] = useState<RegionId>('kalteng');
  const [selected, setSelected] = useState<string | null>(null);
  const [flyToken, setFlyToken] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const base = import.meta.env.BASE_URL;
    // Abort on unmount or a newer retry, so a late response never lands.
    const ctrl = new AbortController();
    const { signal } = ctrl;
    Promise.all([
      fetch(`${base}data/live.json`, { signal }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))))),
      fetch(`${base}data/regions.json`, { signal }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))))),
    ])
      .then(([jLive, jRegions]: [LiveData, RegionsFile]) => {
        if (signal.aborted) return;
        setLive(jLive);
        setRegionsFile(jRegions);
        setRegionId(readInitialRegion(jRegions));
      })
      .catch(() => {
        if (!signal.aborted) setError(true);
      });
    return () => ctrl.abort();
  }, [attempt]);

  const retry = () => {
    setError(false);
    setAttempt((a) => a + 1);
    // The retry button unmounts with the error state; keep keyboard focus in
    // the page by moving it to the new main once React has committed.
    requestAnimationFrame(() => document.getElementById('konten')?.focus());
  };

  const region = regionsFile?.regions.find((r) => r.id === regionId) ?? null;
  const summary = live?.regions.find((r) => r.id === regionId) ?? null;

  const chooseRegion = (id: RegionId) => {
    setRegionId(id);
    setSelected(null);
    try {
      history.replaceState(null, '', `${window.location.pathname}?wilayah=${id}`);
    } catch {
      /* ignore */
    }
  };

  const chooseCell = (id: string) => {
    setSelected(id);
    setFlyToken((t) => t + 1);
  };

  const topCells = useMemo(() => {
    if (!live || !region) return [];
    const cellById = byId(region.cells);
    return live.cells
      .filter((c) => c.regionId === regionId && c.score !== null)
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || (b.hotspots24h ?? 0) - (a.hotspots24h ?? 0))
      .slice(0, 5)
      .map((c) => ({ cell: c, meta: cellById.get(c.id) }));
  }, [live, region, regionId]);

  const firms = live?.sources.filter((s) => s.id.startsWith('firms')) ?? [];
  const firmsFetchedAt = firms.reduce<string | null>(
    (acc, s) => (s.fetchedAt && (!acc || s.fetchedAt > acc) ? s.fetchedAt : acc),
    null,
  );
  const om = live?.sources.find((s) => s.id === 'open-meteo') ?? null;
  const firmsSource = {
    name: 'NASA FIRMS (VIIRS S-NPP, NOAA-20, NOAA-21, MODIS C6.1)',
    url: 'https://firms.modaps.eosdis.nasa.gov/',
    fetchedAt: firmsFetchedAt,
  };
  const omSource = { name: 'Open-Meteo forecast API', url: 'https://open-meteo.com/', fetchedAt: om?.fetchedAt ?? null };

  const missingSignals = useMemo(() => {
    if (!live || !summary || summary.score !== null) return [];
    const set = new Set<string>();
    for (const c of live.cells) if (c.regionId === regionId) for (const m of c.missing) set.add(m);
    return [...set].map((m) => SIGNAL_WORD[m] ?? m);
  }, [live, summary, regionId]);

  const stale = live ? nowMs - Date.parse(live.generatedAt) > 6 * 3_600_000 : false;
  const sourceNotes = live?.sources.filter((s) => s.warning || s.status === 'failed' || s.status === 'stale').length ?? 0;
  const picked = selected ? live?.cells.find((c) => c.id === selected) ?? null : null;

  return (
    <div className="ops-shell">
      <SiteHeader current="pantau" />
      {error ? (
        <main className="load-error" id="konten" tabIndex={-1}>
          <section className="hero sky-panel sky-hatch">
            <p className="ops-tag">Pemantauan / Gangguan data</p>
            <h1 className="risk-sentence">Data live belum bisa dimuat.</h1>
            <p className="risk-range">
              Risiko tidak ditampilkan karena Bara tidak menebak tanpa data. Periksa sambungan internet, lalu coba lagi.
            </p>
            <p className="load-error-actions">
              <button type="button" className="load-error-retry" onClick={retry}>Coba lagi</button>
              <a href={`${METODE_URL}#kesehatan`}>Lihat log pengambilan data</a>
            </p>
          </section>
        </main>
      ) : (
        <main className="monitor" id="konten" tabIndex={-1}>
          <section className="ops-mast">
            <div>
              <p className="ops-tag"><span className="ops-index" aria-hidden="true">B</span> Observatorium karhutla</p>
              <h1>Pantau karhutla</h1>
              <p className="ops-intro">Titik panas satelit, cuaca, dan risiko kebakaran hutan serta lahan gambut.</p>
            </div>
            <div className="ops-snapshot" data-stale={stale || undefined}>
              <p className="ops-tag">Pembaruan data</p>
              <p className="ops-snapshot-age">
                <span className="ops-status-dot" aria-hidden="true" />
                {live ? (stale ? `Lebih dari 6 jam · ${relativeId(live.generatedAt, nowMs)}` : relativeId(live.generatedAt, nowMs)) : 'Memuat…'}
              </p>
              {live && <time dateTime={live.generatedAt}>{formatWib(live.generatedAt)}</time>}
              {(stale || sourceNotes > 0) && (
                <a href="#kesehatan-data">
                  {sourceNotes > 0 ? `${fmt.format(sourceNotes)} sumber perlu dicek` : 'Periksa kesehatan sumber'}
                </a>
              )}
            </div>
          </section>

          <fieldset className="ops-region">
            <legend>Wilayah pantauan</legend>
            <div className="ops-region-options">
              {(regionsFile?.regions ?? [{ id: 'kalteng' as const, name: 'Kalimantan Tengah' }]).map((r) => (
                <label key={r.id}>
                  <input type="radio" name="wilayah" value={r.id} checked={regionId === r.id} onChange={() => chooseRegion(r.id)} />
                  <span>{r.name}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="ops-stage">
            <RiskSummary summary={summary} regionName={region?.name} missingSignals={missingSignals} />
            <OpsMap
              live={live}
              region={region}
              regionName={region?.name ?? 'Indonesia'}
              selected={selected}
              flyToken={flyToken}
              onSelectCell={setSelected}
            />
            <section className="ops-alerts" aria-labelledby="judul-sel">
              <div className="ops-card-heading">
                <div>
                  <span className="ops-tag">02 / Prioritas sel</span>
                  <h2 id="judul-sel">Sel paling berisiko</h2>
                </div>
              </div>
              {topCells.length === 0 ? (
                <p className="ops-empty">{live ? 'Belum ada sel dengan skor untuk wilayah ini.' : 'Menunggu data wilayah…'}</p>
              ) : (
                <ol className="topcell-list">
                  {topCells.map(({ cell, meta }, i) => {
                    const { pos, skor } = cellLabel(
                      meta ?? { center: [(cell.bbox[0] + cell.bbox[2]) / 2, (cell.bbox[1] + cell.bbox[3]) / 2] },
                      cell.score,
                      cell.cls,
                    );
                    return (
                      <li key={cell.id}>
                        <button type="button" className="topcell-btn" aria-pressed={selected === cell.id} onClick={() => chooseCell(cell.id)}>
                          <span className="ops-rank" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
                          <span>{pos}</span>
                          <span className="topcell-score">
                            <span className="topcell-swatch" style={{ background: `var(--sky-${cell.cls ? SKY_N[cell.cls] : 0})` }} aria-hidden="true" />
                            {skor}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              )}
              <div className="ops-cell-detail" aria-live="polite">
                {picked ? (
                  <>
                    <b>Sel terpilih</b>
                    <p>{cellLabel({ center: [(picked.bbox[0] + picked.bbox[2]) / 2, (picked.bbox[1] + picked.bbox[3]) / 2] }, picked.score, picked.cls).pos} · {picked.score === null ? 'skor tidak bisa dihitung' : `skor ${fmt.format(picked.score)}/100`}</p>
                    <p>Titik panas 24 jam: {picked.hotspots24h === null ? 'tidak tersedia' : fmt.format(picked.hotspots24h)}.</p>
                    <a href="#peta-kawasan">Lihat di peta ↑</a>
                  </>
                ) : <p>Pilih sel untuk melihat rincian dan lokasinya.</p>}
              </div>
            </section>
          </div>

          <p className="disclaimer">
            <strong>Cara membaca:</strong> Titik panas adalah deteksi panas satelit, bukan kebakaran yang terkonfirmasi atau bukti penyebab.
          </p>

          <div className="ops-evidence">
            <section className="ops-evidence-card" aria-labelledby="judul-sinyal">
              <span className="ops-tag">03 / Pembentuk skor</span>
              <Signals summary={summary} firmsSource={firmsSource} omSource={omSource} />
            </section>
            <section className="ops-evidence-card" id="kesehatan-data" aria-labelledby="judul-sumber">
              <span className="ops-tag">04 / Status sumber</span>
              <h2 id="judul-sumber">Kesehatan data</h2>
              {live === null ? <p>Memuat…</p> : live.sources.map((s) => <HealthRow key={s.id} rec={s} />)}
            </section>
          </div>

          <Showcase />
        </main>
      )}
    </div>
  );
}

function Showcase() {
  const [opened, setOpened] = useState(false);
  return (
    <details className="ops-showcase" onToggle={(e) => setOpened(e.currentTarget.open)}>
      <summary>Cuplikan Bara: dari orbit ke gambut <span>15 detik · tanpa suara</span></summary>
      {opened && (
        <video src={`${import.meta.env.BASE_URL}media/bara-showcase.mp4`} controls muted loop playsInline preload="none" aria-label="Cuplikan Bara dari orbit ke gambut" />
      )}
    </details>
  );
}

function RiskSummary({
  summary, regionName, missingSignals,
}: {
  summary: LiveData['regions'][number] | null;
  regionName?: string;
  missingSignals: string[];
}) {
  const skyNum = summary?.cls ? SKY_N[summary.cls] : 0;
  const skyClass = summary?.cls ? SKY_CLASS[summary.cls] : 'sky-hatch';
  const scored = !!summary && summary.score !== null;
  return (
    <section className={`ops-risk sky-panel ${skyClass}`} style={{ '--sky': `var(--sky-${skyNum})` } as CSSProperties} aria-label="Ringkasan risiko wilayah">
      <div>
        <p className="ops-tag">Risiko wilayah · {regionName ?? 'memuat'}</p>
        <h2>{scored ? CLASS_WORD[summary?.cls ?? ''] ?? 'Tanpa kelas' : summary ? 'Belum terhitung' : 'Memuat risiko…'}</h2>
      </div>
      {scored && summary.range ? (
        <div className="ops-risk-range">
          <Sourced value={`Skor ${fmt.format(Math.round(summary.score!))}/100`} source={SCORE_SOURCE} />
          <p>Rentang {fmt.format(Math.round(summary.range[0]))}–{fmt.format(Math.round(summary.range[1]))} · keyakinan {summary.confidence}</p>
        </div>
      ) : summary && <p>Data {missingSignals.join(' dan ') || 'sinyal'} tidak tersedia.</p>}
      {summary && (
        <dl className="ops-risk-meters">
          <div>
            <dt>Titik panas 24 jam</dt>
            <dd>{summary.hotspots24h === null ? '—' : fmt.format(summary.hotspots24h)}</dd>
          </div>
          <div>
            <dt>Hari kering · median</dt>
            <dd>{summary.medianDryDays === null ? '—' : fmt1.format(summary.medianDryDays)}</dd>
          </div>
        </dl>
      )}
    </section>
  );
}

interface SignalsProps {
  summary: LiveData['regions'][number] | null;
  firmsSource: { name: string; url: string; fetchedAt: string | null };
  omSource: { name: string; url: string; fetchedAt: string | null };
}

function Signals({ summary, firmsSource, omSource }: SignalsProps) {
  return (
    <>
      <h2 id="judul-sinyal">Sinyal yang dihitung</h2>
      <dl>
        <div className="signal-row">
          <dt>Titik panas 24 jam</dt>
          <dd>
            <Sourced
              value={summary && summary.hotspots24h !== null ? fmt.format(summary.hotspots24h) : null}
              unit="titik"
              source={{
                ...firmsSource,
                period: '24 jam terakhir, semua satelit, dalam sel wilayah ini',
                note: HOTSPOT_NOTE,
              }}
            />
          </dd>
        </div>
        <div className="signal-row">
          <dt>Titik panas 7 hari</dt>
          <dd>
            <Sourced
              value={summary && summary.hotspots7d !== null ? fmt.format(summary.hotspots7d) : null}
              unit="titik"
              source={{ ...firmsSource, period: '7 hari terakhir, lokasi–tanggal unik', note: HOTSPOT_NOTE }}
            />
          </dd>
        </div>
        <div className="signal-row">
          <dt>Hari tanpa hujan (median sel)</dt>
          <dd>
            <Sourced
              value={summary?.medianDryDays == null ? null : fmt.format(Math.round(summary.medianDryDays))}
              unit="hari"
              source={{ ...omSource, period: '30 hari terakhir' }}
            />
          </dd>
        </div>
        <div className="signal-row">
          <dt>Hujan 30 hari (median sel)</dt>
          <dd>
            <Sourced
              value={summary?.medianRain30 == null ? null : fmt1.format(summary.medianRain30)}
              unit="mm"
              source={{ ...omSource, period: '30 hari terakhir' }}
            />
          </dd>
        </div>
        <div className="signal-row">
          <dt>Kekeringan gambut (tinggi muka air)</dt>
          <dd>
            <Sourced
              value="belum tersedia"
              source={{ name: 'Stasiun tinggi muka air gambut', note: 'Data stasiun tinggi muka air gambut belum tersambung.' }}
            />
          </dd>
        </div>
        <div className="signal-row">
          <dt>Prediksi model MPeat</dt>
          <dd>
            <Sourced
              value="belum tersedia"
              source={{ name: 'MPeat / peatfr (Dr. Adilan Mahdiyasa)', note: 'Menunggu izin dan lisensi dari pemilik kode.' }}
            />
          </dd>
        </div>
      </dl>
    </>
  );
}

function HealthRow({ rec }: { rec: SourceRecord }) {
  const count = rec.rows === null ? null : fmt.format(rec.rows);
  const unit = rec.id === 'open-meteo' ? 'sel cuaca' : 'titik';
  let detail: string;
  if (rec.status === 'ok') detail = `${count} ${unit}, ${relativeId(rec.fetchedAt)}`;
  else if (rec.status === 'empty') detail = `berkas kosong (0 ${unit}), ${relativeId(rec.fetchedAt)}`;
  else if (rec.status === 'stale') detail = `gagal, memakai snapshot ${relativeId(rec.fetchedAt)}`;
  else detail = 'gagal, tidak ada snapshot.';
  const dot = rec.status === 'ok' ? 'dot' : rec.status === 'empty' ? 'dot dot-empty' : 'dot dot-failed';
  // Name on its own line, status underneath: five sources scan as a list
  // instead of five run-on sentences that wrap mid-figure.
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

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Pantau />
  </StrictMode>,
);
