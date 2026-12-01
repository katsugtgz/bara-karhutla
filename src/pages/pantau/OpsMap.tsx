import { Component, lazy, Suspense, useState, type ReactNode } from 'react';
import type { CellRisk, LiveData, RegionsFile } from '../../lib/types';
import type { RiskMapProps } from './RiskMap';

const RiskMap = lazy(() => import('./RiskMap').then((m) => ({ default: m.RiskMap })));
type Region = RegionsFile['regions'][number];
type Status = 'loading' | 'ready' | 'unavailable';

class MapBoundary extends Component<{ onUnavailable: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  componentDidCatch() { this.props.onUnavailable(); }

  render() { return this.state.failed ? null : this.props.children; }
}

const SKY: Record<NonNullable<CellRisk['cls']>, number> = { rendah: 1, sedang: 2, tinggi: 3, 'sangat-tinggi': 4 };

const fmt = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });
const latLabel = (lat: number) => `${fmt.format(Math.abs(lat))}° ${lat < 0 ? 'LS' : 'LU'}`;

function RegionPlan({ region, live, selected }: { region: Region; live: LiveData; selected: string | null }) {
  const west = Math.min(...region.cells.map((c) => c.bbox[0])) - 0.3;
  const south = Math.min(...region.cells.map((c) => c.bbox[1])) - 0.3;
  const east = Math.max(...region.cells.map((c) => c.bbox[2])) + 0.3;
  const north = Math.max(...region.cells.map((c) => c.bbox[3])) + 0.3;
  const width = east - west;
  const height = north - south;
  const xy = (lon: number, lat: number) => [lon - west, north - lat];
  const polygons = region.geometry.type === 'Polygon' ? [region.geometry.coordinates] : region.geometry.coordinates;
  const paths = polygons.flatMap((polygon) =>
    polygon.map((ring) => ring.map(([lon, lat], i) => `${i === 0 ? 'M' : 'L'}${xy(lon!, lat!).join(' ')}`).join(' ') + 'Z'),
  ).join(' ');
  const classes = new Map(live.cells.filter((c) => c.regionId === region.id).map((c) => [c.id, c.cls]));
  return (
    <svg className="ops-plan" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <defs>
        <pattern id="ops-missing-cell" width=".12" height=".12" patternUnits="userSpaceOnUse">
          <rect width=".12" height=".12" fill="var(--sky-0)" />
          <path d="M0 .12L.12 0" stroke="var(--peat)" strokeOpacity=".4" strokeWidth=".012" />
        </pattern>
      </defs>
      {region.cells.map(({ id, bbox: [w, s, e, n] }) => {
        const [x, y] = xy(w, n);
        const cls = classes.get(id);
        return (
          <rect
            key={id} x={x} y={y} width={e - w} height={n - s}
            fill={cls ? `var(--sky-${SKY[cls]})` : 'url(#ops-missing-cell)'}
            stroke="var(--peat)" strokeOpacity={id === selected ? '.95' : '.28'}
            strokeWidth={id === selected ? '.030' : '.012'}
          />
        );
      })}
      <path d={paths} fill="none" stroke="var(--ink)" strokeWidth=".014" strokeLinejoin="round" />
      <title>{`Peta skematis antara ${latLabel(south)} dan ${latLabel(north)}`}</title>
    </svg>
  );
}

export function OpsMap(props: Omit<RiskMapProps, 'showHotspots' | 'onStatusChange'>) {
  const [status, setStatus] = useState<Status>('loading');
  const [showHotspots, setShowHotspots] = useState(true);
  const { live, region, selected, regionName } = props;
  return (
    <section className="ops-map-card" aria-labelledby="peta" id="peta-kawasan">
      <div className="ops-card-heading">
        <div>
          <span className="ops-tag">01 / Pantau lokasi</span>
          <h2 id="peta">Peta risiko</h2>
          <p>{regionName} · Grid pemantauan 0,5°</p>
        </div>
        <button
          type="button"
          className="ops-map-toggle"
          aria-pressed={showHotspots}
          disabled={status !== 'ready'}
          onClick={() => setShowHotspots((prev) => !prev)}
        >
          <span className="ops-hot-dot" aria-hidden="true" />
          Titik panas
        </button>
      </div>
      <div className="map-wrap" data-map-state={status}>
        {status !== 'ready' && (
          <div className="ops-map-placeholder">
            {live && region && <RegionPlan region={region} live={live} selected={selected} />}
            <p role="status">
              {status === 'unavailable'
                ? 'Peta interaktif tidak tersedia. Grid ringkas dan daftar sel tetap bisa dibaca.'
                : 'Memuat peta interaktif…'}
            </p>
          </div>
        )}
        {live && region && (
          <MapBoundary onUnavailable={() => setStatus('unavailable')}>
            <Suspense fallback={null}>
              <div className="ops-map-interactive" inert={status !== 'ready'} aria-hidden={status !== 'ready'}>
                <RiskMap {...props} showHotspots={showHotspots} onStatusChange={setStatus} />
              </div>
            </Suspense>
          </MapBoundary>
        )}
      </div>
      <div className="ops-map-key" aria-label="Legenda peta">
        <div className="ops-risk-key">
          <strong>Risiko</strong>
          {(['Rendah', 'Sedang', 'Tinggi', 'Sangat tinggi', 'Tanpa data'] as const).map((name, i) => (
            <span key={name}><i className={i === 4 ? 'sky-hatch' : ''} style={{ backgroundColor: `var(--sky-${i === 4 ? 0 : i + 1})` }} />{name}</span>
          ))}
        </div>
        <div className="ops-hot-key">
          <span><i className="ops-hot-dot" /> &lt; 24 jam</span>
          <span><i className="ops-hot-dot ops-hot-old" /> 1–7 hari</span>
        </div>
      </div>
    </section>
  );
}
