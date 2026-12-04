const fmt1 = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });

export interface RainSparklineProps {
  daily: number[];
  label: string;
  dryDays: number | null;
  rain30: number | null;
}

/**
 * 30-day daily rainfall bar sparkline in --sedge (wet >= 1 mm) and --tea (dry < 1 mm).
 * Includes a concise aria-label plus a visually hidden semantic data table.
 */
export function RainSparkline({ daily, label, dryDays, rain30 }: RainSparklineProps) {
  if (daily.length === 0) return null;

  const w = daily.length * 8 + 2;
  const h = 44;
  const maxMm = Math.max(10, ...daily);
  const wetDays = daily.filter((v) => v >= 1).length;
  const thresholdY = h - 4 - Math.round((1 / maxMm) * (h - 8));
  const totalText = rain30 === null ? `${fmt1.format(daily.reduce((s, v) => s + v, 0))} mm` : `${fmt1.format(rain30)} mm`;
  const dryText = dryDays === null ? 'tidak tersedia' : `${dryDays} hari kering beruntun`;
  const points = daily.map((mm, idx) => ({ daysAgo: daily.length - idx, x: 1 + idx * 8, mm }));

  return (
    <figure className="rain-spark">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label={`Grafik curah hujan harian ${daily.length} hari terakhir (${label}): total ${totalText}, ${wetDays} hari hujan minimal 1 mm, maksimum harian ${fmt1.format(Math.max(...daily))} mm, ${dryText}.`}
      >
        <line x1="0" y1={thresholdY} x2={w} y2={thresholdY} className="rain-spark-rule" />
        {points.map((pt) => {
          const barH = pt.mm <= 0 ? 1 : Math.max(2, Math.round((pt.mm / maxMm) * (h - 8)));
          const wet = pt.mm >= 1;
          return (
            <rect
              key={pt.daysAgo}
              x={pt.x}
              y={h - 4 - barH}
              width="6"
              height={barH}
              className={wet ? 'rain-bar-wet' : 'rain-bar-dry'}
            />
          );
        })}
      </svg>
      <figcaption className="rain-spark-cap">
        Hujan harian ({label}, {daily.length} hari; garis putus = 1 mm)
      </figcaption>
      <div className="visually-hidden">
        <table>
          <caption>Curah hujan harian {label} ({daily.length} hari terakhir)</caption>
          <thead>
            <tr>
              <th scope="col">Urutan hari</th>
              <th scope="col">Curah hujan (mm)</th>
            </tr>
          </thead>
          <tbody>
            {points.map((pt) => (
              <tr key={pt.daysAgo}>
                <th scope="row">Hari -{pt.daysAgo}</th>
                <td>{fmt1.format(pt.mm)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
