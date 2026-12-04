import { reduceExtendedWeather } from './fireweather.ts';
import type { CellWeather } from './types.ts';

export const NASA_POWER_BASE = 'https://power.larc.nasa.gov/api/temporal/daily/point';

/** Build NASA POWER Agroclimatology daily endpoint URL for one coordinate and YYYYMMDD range. */
export function nasaPowerUrl(lon: number, lat: number, startYmd: string, endYmd: string): string {
  const params = new URLSearchParams({
    parameters: 'PRECTOTCORR,T2M_MAX,RH2M,WS10M',
    community: 'AG',
    longitude: String(lon),
    latitude: String(lat),
    start: startYmd,
    end: endYmd,
    format: 'JSON',
  });
  return `${NASA_POWER_BASE}?${params.toString()}`;
}

interface PowerPayload {
  properties?: {
    parameter?: {
      PRECTOTCORR?: Record<string, number>;
      T2M_MAX?: Record<string, number>;
      RH2M?: Record<string, number>;
      WS10M?: Record<string, number>;
    };
  };
}

const cleanPowerVal = (v: number | undefined): number | null =>
  v !== undefined && Number.isFinite(v) && v > -900 ? v : null;

/**
 * Parse NASA POWER JSON into CellWeather. Strips -999 NRT lag days from the tail
 * (never fabricates zero), converts WS10M m/s → km/h, and computes KBDI + VPD.
 */
export function parseNasaPowerWeather(json: unknown): CellWeather {
  if (!json || typeof json !== 'object') {
    throw new Error('Respon NASA POWER tidak valid');
  }
  const params = (json as PowerPayload).properties?.parameter;
  if (!params?.PRECTOTCORR || !params.T2M_MAX) {
    throw new Error('Respon NASA POWER tidak memiliki parameter PRECTOTCORR / T2M_MAX');
  }

  const dates = Object.keys(params.PRECTOTCORR).sort();
  // Trim trailing lag days where NASA POWER hasn't published PRECTOTCORR yet.
  while (dates.length > 0 && cleanPowerVal(params.PRECTOTCORR[dates[dates.length - 1]!]) === null) {
    dates.pop();
  }

  const windowDates = dates.slice(-60);
  const precip = windowDates.map((d) => cleanPowerVal(params.PRECTOTCORR![d]));
  const tempMax = windowDates.map((d) => cleanPowerVal(params.T2M_MAX![d]));
  const rhMin = windowDates.map((d) => cleanPowerVal(params.RH2M?.[d]));
  const windMax = windowDates.map((d) => {
    const ms = cleanPowerVal(params.WS10M?.[d]);
    return ms === null ? null : Math.round(ms * 3.6 * 10) / 10;
  });

  return reduceExtendedWeather({ precip, tempMax, rhMin, windMax });
}
