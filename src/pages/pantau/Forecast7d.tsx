import { Sourced } from '../../components/Sourced';
import { PEATFR_ATTRIBUTION, classifyPfvi } from '../../lib/peatfr';
import { classify } from '../../lib/risk';
import type { ForecastDay } from '../../lib/types';

const fmt = new Intl.NumberFormat('id-ID');
const fmt1 = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });
const dateFmt = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function shortDate(iso: string): string {
  const ms = Date.parse(`${iso}T00:00:00Z`);
  return Number.isNaN(ms) ? iso : dateFmt.format(new Date(ms));
}

export interface Forecast7dProps {
  forecast: ForecastDay[];
  regionName: string;
  fetchedAt: string | null;
}

/** 7-day deterministic drought & pre-fire projection from Open-Meteo Forecast + peatfr PFVI (WTF = 0). */
export function Forecast7d({ forecast, regionName, fetchedAt }: Forecast7dProps) {
  const source = {
    name: 'Proyeksi H+1–H+7 Open-Meteo & PFVI peatfr (MIT)',
    url: PEATFR_ATTRIBUTION.repoUrl,
    fetchedAt,
    period: '7 hari ke depan (mode cuaca tanpa muka air)',
    status: 'dihitung' as const,
    note: 'Memperpanjang KBDI, PFVI (peatfr), dan skor pra-api menggunakan prakiraan hujan serta suhu harian Open-Meteo.',
  };

  return (
    <section aria-label="Proyeksi risiko 7 hari">
      <h2>
        Proyeksi 7 hari{' '}
        <Sourced value="" source={source} />
      </h2>
      {forecast.length === 0 ? (
        <p className="sourced-meta">
          Proyeksi 7 hari belum tersedia (mode cadangan atau snapshot belum memuat prakiraan harian).
        </p>
      ) : (
        <div className="panel-table-scroll" role="region" aria-labelledby="fc7-cap" tabIndex={0}>
          <table className="fc-table">
            <caption id="fc7-cap" className="sourced-meta">
              Prakiraan harian {regionName} (hujan, KBDI, PFVI peatfr, dan skor pra-api persentil ke-75).
            </caption>
            <thead>
              <tr>
                <th scope="col">Tanggal</th>
                <th scope="col">Hujan</th>
                <th scope="col">KBDI</th>
                <th scope="col">PFVI</th>
                <th scope="col">Pra-api</th>
              </tr>
            </thead>
            <tbody>
              {forecast.map((d) => {
                const pre =
                  d.preFireScore === null ? 't/a' : `${fmt.format(d.preFireScore)} (${classify(d.preFireScore)})`;
                const pfviTxt =
                  d.pfvi === null ? 't/a' : `${fmt.format(Math.round(d.pfvi))} (${classifyPfvi(d.pfvi)})`;
                return (
                  <tr key={d.date}>
                    <th scope="row">{shortDate(d.date)}</th>
                    <td className="num">{d.rainMm === null ? 't/a' : `${fmt1.format(d.rainMm)} mm`}</td>
                    <td className="num">{d.kbdi === null ? 't/a' : fmt.format(d.kbdi)}</td>
                    <td className="num">{pfviTxt}</td>
                    <td className="num">{pre}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
