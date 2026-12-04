import { useEffect, useState } from 'react';
import { loadRegionTrend } from '../../lib/client-data';
import { formatWib } from '../../lib/time';
import type { TrendPoint } from '../../lib/trend';
import type { RegionId } from '../../lib/types';

const fmt = new Intl.NumberFormat('id-ID');

export interface TrendChartProps {
  regionId: RegionId;
  regionName: string;
}

function buildPolyline(points: TrendPoint[], width: number, height: number, valueOf: (p: TrendPoint) => number | null): string {
  const n = Math.max(1, points.length - 1);
  const padX = 6;
  const padY = 8;
  const usableW = width - 2 * padX;
  const usableH = height - 2 * padY;
  const coords: string[] = [];
  for (let i = 0; i < points.length; i++) {
    const val = valueOf(points[i]!);
    if (val === null) continue;
    const x = padX + (i / n) * usableW;
    const clamped = Math.min(100, Math.max(0, val));
    const y = padY + (1 - clamped / 100) * usableH;
    coords.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return coords.join(' ');
}

/** Accessible trend SVG plotting historical snapshots of risk score and PFVI/3 from trend.jsonl. */
export function TrendChart({ regionId, regionName }: TrendChartProps) {
  const [state, setState] = useState<{ regionId: RegionId; points: TrendPoint[] }>({
    regionId,
    points: [],
  });

  useEffect(() => {
    const ctrl = new AbortController();
    let mounted = true;
    loadRegionTrend(import.meta.env.BASE_URL, regionId, ctrl.signal)
      .then((points) => {
        if (mounted) setState({ regionId, points });
      })
      .catch(() => {
        if (mounted) setState({ regionId, points: [] });
      });
    return () => {
      mounted = false;
      ctrl.abort();
    };
  }, [regionId]);

  const points = state.regionId === regionId ? state.points : [];
  const w = 320;
  const h = 76;
  const scoreLine = buildPolyline(points, w, h, (p) => p.score);
  const pfviLine = buildPolyline(points, w, h, (p) => (p.pfvi === null ? null : p.pfvi / 3));
  const y50 = 8 + (1 - 0.5) * (h - 16);

  return (
    <section aria-label="Tren snapshot">
      <h2>Tren riwayat snapshot</h2>
      {points.length < 2 ? (
        <p className="sourced-meta">
          Belum cukup riwayat ({points.length} snapshot tersimpan di{' '}
          <span className="num">trend.jsonl</span>; grafik muncul setelah minimal 2 pembaruan).
        </p>
      ) : (
        <figure className="rain-spark">
          <svg
            viewBox={`0 0 ${w} ${h}`}
            role="img"
            aria-label={`Grafik tren ${points.length} snapshot untuk ${regionName}: skor berkisar ${fmt.format(
              Math.round(Math.min(...points.map((p) => p.score ?? 100))),
            )} hingga ${fmt.format(Math.round(Math.max(...points.map((p) => p.score ?? 0))))}.`}
          >
            <line x1="6" y1={y50} x2={w - 6} y2={y50} className="rain-spark-rule" />
            {pfviLine ? <polyline points={pfviLine} fill="none" className="trend-pfvi-line" /> : null}
            {scoreLine ? <polyline points={scoreLine} fill="none" className="trend-score-line" /> : null}
          </svg>
          <figcaption className="rain-spark-cap">
            {points.length} snapshot ({regionName}; garis tegas = skor 0–100, garis putus hijau = PFVI/3, garis batas = 50)
          </figcaption>
          <div className="visually-hidden">
            <table>
              <caption>Riwayat snapshot {regionName}</caption>
              <thead>
                <tr>
                  <th scope="col">Waktu (WIB)</th>
                  <th scope="col">Skor</th>
                  <th scope="col">PFVI</th>
                </tr>
              </thead>
              <tbody>
                {points.slice(-20).map((p) => (
                  <tr key={p.generatedAt}>
                    <th scope="row">{formatWib(p.generatedAt)}</th>
                    <td>{p.score === null ? 't/a' : fmt.format(Math.round(p.score))}</td>
                    <td>{p.pfvi === null ? 't/a' : fmt.format(Math.round(p.pfvi))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </figure>
      )}
    </section>
  );
}
