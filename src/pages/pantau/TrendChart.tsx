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

interface TrendSegment {
  key: string;
  points: { x: number; y: number }[];
}

function buildSegments(
  points: TrendPoint[],
  width: number,
  height: number,
  valueOf: (p: TrendPoint) => number | null,
): TrendSegment[] {
  const n = Math.max(1, points.length - 1);
  const padX = 6;
  const padY = 8;
  const usableW = width - 2 * padX;
  const usableH = height - 2 * padY;
  const segments: TrendSegment[] = [];
  let current: TrendSegment | null = null;

  for (let i = 0; i < points.length; i++) {
    const pt = points[i]!;
    const val = valueOf(pt);
    if (val === null) {
      if (current && current.points.length > 0) segments.push(current);
      current = null;
      continue;
    }
    const x = Math.round((padX + (i / n) * usableW) * 10) / 10;
    const clamped = Math.min(100, Math.max(0, val));
    const y = Math.round((padY + (1 - clamped / 100) * usableH) * 10) / 10;
    if (!current) current = { key: pt.generatedAt, points: [] };
    current.points.push({ x, y });
  }
  if (current && current.points.length > 0) segments.push(current);
  return segments;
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
  const scoreSegments = buildSegments(points, w, h, (p) => p.score);
  const pfviSegments = buildSegments(points, w, h, (p) => (p.pfvi === null ? null : p.pfvi / 3));
  const y50 = 8 + (1 - 0.5) * (h - 16);
  const validScores = points.map((p) => p.score).filter((v): v is number => v !== null && Number.isFinite(v));
  const scoreSummary =
    validScores.length === 0
      ? 'skor tidak tersedia'
      : `skor berkisar ${fmt.format(Math.round(Math.min(...validScores)))} hingga ${fmt.format(Math.round(Math.max(...validScores)))}`;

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
            aria-label={`Grafik tren ${points.length} snapshot untuk ${regionName}: ${scoreSummary}.`}
          >
            <line x1="6" y1={y50} x2={w - 6} y2={y50} className="rain-spark-rule" />
            {pfviSegments.map((seg) =>
              seg.points.length >= 2 ? (
                <polyline
                  key={`pfvi-${seg.key}`}
                  points={seg.points.map((pt) => `${pt.x},${pt.y}`).join(' ')}
                  fill="none"
                  className="trend-pfvi-line"
                />
              ) : (
                <circle key={`pfvi-${seg.key}`} cx={seg.points[0]!.x} cy={seg.points[0]!.y} r="1.5" className="trend-pfvi-line" />
              ),
            )}
            {scoreSegments.map((seg) =>
              seg.points.length >= 2 ? (
                <polyline
                  key={`score-${seg.key}`}
                  points={seg.points.map((pt) => `${pt.x},${pt.y}`).join(' ')}
                  fill="none"
                  className="trend-score-line"
                />
              ) : (
                <circle key={`score-${seg.key}`} cx={seg.points[0]!.x} cy={seg.points[0]!.y} r="1.8" className="trend-score-line" />
              ),
            )}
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
