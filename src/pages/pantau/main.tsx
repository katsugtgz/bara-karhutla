import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/anybody/wdth.css';
import '@fontsource-variable/atkinson-hyperlegible-next';
import '../../styles/tokens.css';
import '../../styles/base.css';
import './vendor-maplibre.css';
import './monitor.css';
import { SiteHeader } from '../../components/SiteHeader';
import { PEATFR_ATTRIBUTION } from '../../lib/peatfr';
import type { LiveData, PeatCellsFile, RegionId, RegionsFile } from '../../lib/types';
import { ComparativeSignals } from './ComparativeSignals';
import { Forecast7d } from './Forecast7d';
import { HealthPanel } from './HealthPanel';
import { LegendBox } from './LegendBox';
import { MapToolbar } from './MapToolbar';
import { derivePantauViewModel } from './pantauViewModel';
import { ProvinceMatrix } from './ProvinceMatrix';
import { RiskMap } from './RiskMap';
import { ShareDigest } from './ShareDigest';
import { SignalsPanel } from './SignalsPanel';
import { SkyHero } from './SkyHero';
import { TrendChart } from './TrendChart';
import { usePantauData } from './usePantauData';

const METODE_URL = `${import.meta.env.BASE_URL}metode/`;

function useMediaWide() {
  const [wide, setWide] = useState(() => window.matchMedia('(min-width: 960px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 960px)');
    const on = (e: MediaQueryListEvent) => setWide(e.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return wide;
}

function LoadErrorView({ onRetry }: { onRetry: () => void }) {
  return (
    <main className="load-error" id="konten" tabIndex={-1}>
      <section className="hero sky-panel sky-hatch">
        <h1 className="risk-sentence">Data live belum bisa dimuat.</h1>
        <p className="risk-range">
          Risiko hari ini tidak ditampilkan, karena Bara tidak menebak tanpa data. Periksa sambungan internet, lalu coba
          lagi.
        </p>
        <p className="load-error-actions">
          <button type="button" className="load-error-retry" onClick={onRetry}>
            Coba lagi
          </button>
          <a href={`${METODE_URL}#kesehatan`}>Lihat log pengambilan data</a>
        </p>
      </section>
    </main>
  );
}

function TopCellsList({
  cells,
  selected,
  onSelect,
}: {
  cells: { id: string; pos: string; skor: string; sky: number }[];
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <>
      <h2>Sel paling berisiko</h2>
      {cells.length === 0 ? (
        <p>Belum ada sel dengan skor. Data live mungkin belum termuat.</p>
      ) : (
        <ol className="topcell-list">
          {cells.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                className="topcell-btn"
                aria-current={selected === c.id ? 'true' : undefined}
                onClick={() => onSelect(c.id)}
              >
                <span className="topcell-swatch" style={{ background: `var(--sky-${c.sky})` }} aria-hidden="true" />
                <span>{c.pos}</span>
                <span className="topcell-score">{c.skor}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}

function MonitorView({
  live,
  regionsFile,
  peatCells,
  regionId,
  onChooseRegion,
  nowMs,
}: {
  live: LiveData | null;
  regionsFile: RegionsFile | null;
  peatCells: PeatCellsFile | null;
  regionId: RegionId;
  onChooseRegion: (id: RegionId) => void;
  nowMs: number;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [flyToken, setFlyToken] = useState(0);
  const [hotspotWindow, setHotspotWindow] = useState<'24h' | '7d'>('7d');
  const [showPeat, setShowPeat] = useState(true);
  const [showReports, setShowReports] = useState(true);
  const wide = useMediaWide();

  const { region, summary, topCells, firmsSource, weatherSource, missingSignals } = derivePantauViewModel(
    live,
    regionsFile,
    regionId,
  );
  const selectedCell = selected && live ? (live.cells.find((c) => c.id === selected) ?? null) : null;

  const selectRegion = (id: RegionId) => {
    setSelected(null);
    onChooseRegion(id);
  };

  const chooseCell = (id: string) => {
    setSelected(id);
    setFlyToken((t) => t + 1);
  };

  return (
    <main className="monitor" id="konten" tabIndex={-1}>
      <SkyHero
        regionsFile={regionsFile}
        regionId={regionId}
        onChooseRegion={selectRegion}
        live={live}
        summary={summary}
        nowMs={nowMs}
        missingSignals={missingSignals}
      />

      <div className="map-wrap">
        <MapToolbar
          hotspotWindow={hotspotWindow}
          onHotspotWindow={setHotspotWindow}
          showPeat={showPeat}
          onTogglePeat={() => setShowPeat((v) => !v)}
          showReports={showReports}
          onToggleReports={() => setShowReports((v) => !v)}
        />
        <div className="map-stage">
          <RiskMap
            live={live}
            region={region}
            regionName={region?.name ?? 'Indonesia'}
            selected={selected}
            flyToken={flyToken}
            hotspotWindow={hotspotWindow}
            showPeat={showPeat}
            showReports={showReports}
            peatCells={peatCells}
            reports={live?.reports ?? []}
            onSelectCell={setSelected}
          />
          <LegendBox wide={wide} hotspotWindow={hotspotWindow} showPeat={showPeat} showReports={showReports} />
        </div>
      </div>

      <section className="panel">
        <SignalsPanel
          summary={summary}
          regionName={region?.name ?? 'wilayah'}
          selectedCell={selectedCell}
          firmsSource={firmsSource}
          weatherSource={weatherSource}
          peatSourceUrl={regionsFile?.peatSource?.url ?? 'https://data.globalforestwatch.org/'}
        />

        <Forecast7d
          forecast={summary?.forecast7d ?? []}
          regionName={region?.name ?? 'wilayah'}
          fetchedAt={weatherSource.fetchedAt}
        />

        <ProvinceMatrix regions={live?.regions ?? []} activeId={regionId} onSelectRegion={selectRegion} />

        <TrendChart regionId={regionId} regionName={region?.name ?? 'wilayah'} />

        <ComparativeSignals
          summary={summary}
          bmkgSource={live?.sources.find((s) => s.id === 'bmkg') ?? null}
          sipongiSource={live?.sources.find((s) => s.id === 'sipongi') ?? null}
          petaSource={live?.sources.find((s) => s.id === 'petabencana') ?? null}
        />

        <TopCellsList cells={topCells} selected={selected} onSelect={chooseCell} />

        <ShareDigest region={summary} live={live} />

        <HealthPanel live={live} />

        <section className="showcase" aria-label="Cuplikan Bara">
          <h2>Cuplikan: dari orbit ke gambut</h2>
          <video
            className="showcase-video"
            src={`${import.meta.env.BASE_URL}media/bara-showcase.mp4`}
            controls
            muted
            loop
            playsInline
            preload="metadata"
          />
          <p className="showcase-caption">
            15 detik: satelit memantau titik panas, lalu peta risiko dan sumber datanya. Tanpa suara.
          </p>
        </section>

        <p className="disclaimer">
          Titik panas adalah deteksi panas satelit, bukan kebakaran yang terkonfirmasi, dan bukan bukti siapa penyebabnya.
        </p>
        <p className="credit">
          Indeks PFVI diadaptasi dari paket{' '}
          <a href={PEATFR_ATTRIBUTION.repoUrl} target="_blank" rel="noopener noreferrer">
            peatfr (MIT)
          </a>{' '}
          karya Dr. Adilan Widyawan Mahdiyasa (ITB) dkk. <a href={`${METODE_URL}#kredit`}>Atribusi dan sumber lengkap</a>.
        </p>
      </section>
    </main>
  );
}

export function Pantau() {
  const { live, regionsFile, peatCells, regionId, setRegionId, error, retry } = usePantauData();
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  const chooseRegion = (id: RegionId) => {
    setRegionId(id);
    try {
      history.replaceState(null, '', `${window.location.pathname}?wilayah=${id}`);
    } catch {
      /* ignore */
    }
  };

  return (
    <>
      <SiteHeader current="pantau" />
      {error ? (
        <LoadErrorView onRetry={retry} />
      ) : (
        <MonitorView
          live={live}
          regionsFile={regionsFile}
          peatCells={peatCells}
          regionId={regionId}
          onChooseRegion={chooseRegion}
          nowMs={nowMs}
        />
      )}
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Pantau />
  </StrictMode>,
);
