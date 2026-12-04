import { stepKbdi, type KbdiState } from './fireweather.ts';
import { reduceWeather } from './live.ts';
import { peatfrDroughtFactor, peatfrRainfallFactor } from './peatfr.ts';
import { percentile, scoreCell } from './risk.ts';
import type { ForecastDay } from './types.ts';

export interface CellForecastInput {
  lastKbdi: number | null;
  lastPfvi: number | null;
  recentPrecip30: (number | null)[];
  /** Full 60-day history (when available) so >30-day wet spells keep accurate KBDI wetAccumMm state. */
  recentPrecip60?: (number | null)[];
  /** Aligned temperature history for recentPrecip60/30 so missing temp days also break KBDI wetAccumMm. */
  recentTempMax60?: (number | null)[];
  recentVpd7: (number | null)[];
  peatFraction: number | null;
  forecastDates: string[];
  forecastPrecip: (number | null)[];
  forecastTempMax: (number | null)[];
  forecastVpdMax?: (number | null)[];
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round1 = (v: number) => Math.round(v * 10) / 10;

function initialWetAccum(recentPrecip: (number | null)[], recentTempMax?: (number | null)[]): number {
  let accum = 0;
  for (let i = recentPrecip.length - 1; i >= 0; i--) {
    const p = recentPrecip[i];
    if (p === null || p === undefined || !Number.isFinite(p) || p < 0.1) break;
    if (recentTempMax && i < recentTempMax.length) {
      const t = recentTempMax[i];
      if (t === null || t === undefined || !Number.isFinite(t)) break;
    }
    accum += p;
  }
  return accum;
}

/**
 * Project daily fire weather and pre-fire risk 1..7 days ahead from today's drought states.
 * Reuses stepKbdi, peatfr DF/RF, reduceWeather, and scoreCell without duplicating equations.
 */
export function projectCellForecast7d(input: CellForecastInput): ForecastDay[] {
  const n = Math.min(input.forecastDates.length, input.forecastPrecip.length, input.forecastTempMax.length);
  if (n === 0) return [];

  const warmPrecip = input.recentPrecip60 ?? input.recentPrecip30;
  const warmTemp = input.recentTempMax60;
  let kbdiState: KbdiState | null =
    input.lastKbdi === null || !Number.isFinite(input.lastKbdi)
      ? null
      : { q: clamp(input.lastKbdi, 0, 800), wetAccumMm: initialWetAccum(warmPrecip, warmTemp) };
  let pfviState: number | null =
    input.lastPfvi === null || !Number.isFinite(input.lastPfvi) ? null : clamp(input.lastPfvi, 0, 300);
  let prevRain: number | null = warmPrecip.at(-1) ?? null;
  let missingStreak = 0;

  const precipHistory = [...input.recentPrecip30];
  const vpdHistory = [...input.recentVpd7];
  const out: ForecastDay[] = [];

  for (let i = 0; i < n; i++) {
    const date = input.forecastDates[i]!;
    const rawRain = input.forecastPrecip[i];
    const rawTemp = input.forecastTempMax[i];
    const rawVpd = input.forecastVpdMax?.[i];

    const rainMm = rawRain !== null && rawRain !== undefined && Number.isFinite(rawRain) ? round1(Math.max(0, rawRain)) : null;
    const tempMaxC = rawTemp !== null && rawTemp !== undefined && Number.isFinite(rawTemp) ? round1(rawTemp) : null;
    const vpdVal = rawVpd !== null && rawVpd !== undefined && Number.isFinite(rawVpd) ? Math.max(0, rawVpd) : null;

    precipHistory.push(rainMm);
    vpdHistory.push(vpdVal);

    if (rainMm === null || tempMaxC === null) {
      missingStreak++;
      prevRain = null;
      if (missingStreak >= 4) {
        kbdiState = null;
        pfviState = null;
      } else if (kbdiState !== null) {
        kbdiState = { q: kbdiState.q, wetAccumMm: 0 };
      }
      out.push({ date, rainMm, tempMaxC, kbdi: null, pfvi: null, preFireScore: null });
      continue;
    }

    missingStreak = 0;

    let kbdi: number | null = null;
    if (kbdiState !== null) {
      kbdiState = stepKbdi(kbdiState, rainMm, tempMaxC);
      kbdi = Math.round(kbdiState.q);
    }

    let pfvi: number | null = null;
    if (pfviState !== null) {
      const df = peatfrDroughtFactor(pfviState, tempMaxC, 3000, 1);
      const rf = peatfrRainfallFactor(rainMm, prevRain);
      pfviState = clamp(pfviState + df - rf, 0, 300);
      pfvi = round1(pfviState);
    }
    prevRain = rainMm;

    const { rain30, dryDays } = reduceWeather(precipHistory.slice(-30));
    const vpdValid = vpdHistory.slice(-7).filter((v): v is number => v !== null && Number.isFinite(v));
    const vpdMax7d = vpdValid.length >= 5 ? vpdValid.reduce((s, v) => s + v, 0) / vpdValid.length : null;

    const preFireScore = scoreCell({
      hotspots24h: null,
      kbdi,
      dryDays,
      rain30,
      vpdMax7d,
      peatFraction: input.peatFraction,
      anySourceStale: false,
    }).preFireScore;

    out.push({ date, rainMm, tempMaxC, kbdi, pfvi, preFireScore });
  }

  return out;
}

const medianOrNull = (vals: (number | null)[]): number | null => {
  const v = vals.filter((x): x is number => x !== null && Number.isFinite(x));
  return v.length === 0 ? null : percentile(v, 50);
};

const p75OrNull = (vals: (number | null)[]): number | null => {
  const v = vals.filter((x): x is number => x !== null && Number.isFinite(x));
  return v.length === 0 ? null : Math.round(percentile(v, 75));
};

/** Aggregate cell-level 7-day projections into regional medians (weather/PFVI) and 75th-percentile risk. */
export function summarizeRegionForecast7d(cellForecasts: ForecastDay[][]): ForecastDay[] {
  if (cellForecasts.length === 0) return [];
  const len = Math.min(...cellForecasts.map((c) => c.length));
  if (len === 0) return [];

  const out: ForecastDay[] = [];
  for (let i = 0; i < len; i++) {
    const dayRows = cellForecasts.map((c) => c[i]!);
    const rain = medianOrNull(dayRows.map((d) => d.rainMm));
    const temp = medianOrNull(dayRows.map((d) => d.tempMaxC));
    const kbdi = medianOrNull(dayRows.map((d) => d.kbdi));
    const pfvi = medianOrNull(dayRows.map((d) => d.pfvi));

    out.push({
      date: dayRows[0]!.date,
      rainMm: rain === null ? null : round1(rain),
      tempMaxC: temp === null ? null : round1(temp),
      kbdi: kbdi === null ? null : Math.round(kbdi),
      pfvi: pfvi === null ? null : round1(pfvi),
      preFireScore: p75OrNull(dayRows.map((d) => d.preFireScore)),
    });
  }
  return out;
}
