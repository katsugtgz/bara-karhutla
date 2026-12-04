import { SKY_CLASS, SKY_CLASS_WORD, SKY_NUM } from '../../lib/sky';

export interface LegendBoxProps {
  wide: boolean;
  hotspotWindow: '24h' | '7d';
  showPeat: boolean;
  showReports: boolean;
}

/** Map legend disclosure panel adapting open state to desktop/mobile breakpoints. */
export function LegendBox({ wide, hotspotWindow, showPeat, showReports }: LegendBoxProps) {
  return (
    <details className="legend" key={wide ? 'wide' : 'narrow'} open={wide}>
      <summary>Legenda</summary>
      <p className="legend-head">Risiko per sel 0,5°</p>
      {(['rendah', 'sedang', 'tinggi', 'sangat-tinggi'] as const).map((cls) => (
        <div className="legend-row" key={cls}>
          <span className={`swatch ${SKY_CLASS[cls]}`} style={{ backgroundColor: `var(--sky-${SKY_NUM[cls]})` }} />
          <span>{SKY_CLASS_WORD[cls]}</span>
        </div>
      ))}
      <div className="legend-row">
        <span className="swatch sky-hatch" style={{ backgroundColor: 'var(--sky-0)' }} />
        <span>tanpa data</span>
      </div>
      <p className="legend-head">Titik panas &amp; lapisan</p>
      <div className="legend-row">
        <span className="swatch hot-24" />
        <span>titik panas 24 jam</span>
      </div>
      {hotspotWindow === '7d' ? (
        <div className="legend-row">
          <span className="swatch hot-old" />
          <span>1–7 hari lalu</span>
        </div>
      ) : null}
      {showPeat ? (
        <div className="legend-row">
          <span className="swatch peat-swatch" />
          <span>lahan gambut (GFW)</span>
        </div>
      ) : null}
      {showReports ? (
        <div className="legend-row">
          <span className="swatch report-swatch" />
          <span>laporan warga</span>
        </div>
      ) : null}
    </details>
  );
}
