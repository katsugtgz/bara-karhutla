import { missingWeather, reduceWeather } from './live.ts';
import { computeWeatherPfviSeries } from './peatfr.ts';
import type { CellWeather } from './types.ts';

export interface DailyWeatherWindow {
  precip: (number | null)[];
  tempMax: (number | null)[];
  rhMin?: (number | null)[];
  windMax?: (number | null)[];
  et0?: (number | null)[];
  vpdMax?: (number | null)[];
}

export interface KbdiOptions {
  annualRainMm?: number;
  initialKbdi?: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round1 = (v: number) => Math.round(v * 10) / 10;
const round2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Vapour Pressure Deficit (kPa) from air temperature (°C) and relative humidity (%)
 * using the Magnus-Tetens saturation vapour pressure equation.
 */
export function computeVpdKpa(tempC: number, rhPct: number): number {
  const es = 0.6108 * Math.exp((17.27 * tempC) / (tempC + 237.3));
  const rh = clamp(rhPct, 0, 100);
  return Math.max(0, es * (1 - rh / 100));
}

export interface KbdiState {
  q: number;
  wetAccumMm: number;
}

/** Advance KBDI state by one valid daily rainfall and max temperature observation. */
export function stepKbdi(
  state: KbdiState,
  precipMm: number,
  tempMaxC: number,
  annualRainMm = 2400,
): KbdiState {
  const annualRainIn = Math.max(1, annualRainMm / 25.4);
  const denom = 1 + 10.88 * Math.exp(-0.0441 * annualRainIn);
  let q = clamp(state.q, 0, 800);
  let wetAccumMm = state.wetAccumMm;

  const rainMm = Math.max(0, precipMm);
  if (rainMm < 0.1) {
    wetAccumMm = 0;
  } else {
    const prevExcess = Math.max(0, wetAccumMm - 5.08);
    wetAccumMm += rainMm;
    const newExcess = Math.max(0, wetAccumMm - 5.08);
    const effRainIn = (newExcess - prevExcess) / 25.4;
    if (effRainIn > 0) q = Math.max(0, q - 100 * effRainIn);
  }

  const tF = 1.8 * tempMaxC + 32;
  if (tF > 50) {
    const dq = ((800 - q) * (0.968 * Math.exp(0.0486 * tF) - 8.3) * 1e-3) / denom;
    if (dq > 0) q = clamp(q + dq, 0, 800);
  }

  return { q, wetAccumMm };
}

/**
 * Keetch-Byram Drought Index (0..800) daily time series (Keetch & Byram 1968).
 * - Default mean annual rainfall: 2400 mm (humid tropical Sumatra/Kalimantan).
 * - Interception rule: consecutive wet days (>= 0.1 mm) accumulate rain; the first
 *   5.08 mm (0.20 in) of a rain event is intercepted before reducing KBDI.
 * - Missing-data guard: carries forward up to 3 consecutive missing days, returns null
 *   on days where trailing missing streak >= 4 or cumulative missing fraction > 20%.
 */
export function computeKbdiSeries(
  dailyPrecipMm: (number | null)[],
  dailyTempMaxC: (number | null)[],
  opts: KbdiOptions = {},
): (number | null)[] {
  const n = Math.min(dailyPrecipMm.length, dailyTempMaxC.length);
  if (n === 0) return [];

  let state: KbdiState = { q: clamp(opts.initialKbdi ?? 0, 0, 800), wetAccumMm: 0 };
  let missingCount = 0;
  let missingStreak = 0;
  const out: (number | null)[] = [];

  for (let i = 0; i < n; i++) {
    const p = dailyPrecipMm[i];
    const tC = dailyTempMaxC[i];
    if (p == null || !Number.isFinite(p) || tC == null || !Number.isFinite(tC)) {
      missingCount++;
      missingStreak++;
      state = { q: state.q, wetAccumMm: 0 };
      const tooManyMissing = missingStreak >= 4 || missingCount / (i + 1) > 0.2;
      out.push(tooManyMissing ? null : Math.round(state.q));
      continue;
    }

    missingStreak = 0;
    state = stepKbdi(state, p, tC, opts.annualRainMm);
    const tooManyMissing = missingCount / (i + 1) > 0.2;
    out.push(tooManyMissing ? null : Math.round(state.q));
  }

  return out;
}

function meanRecent(values: (number | null)[] | undefined, days: number, minValid: number, decimals: 1 | 2): number | null {
  if (!values || values.length === 0) return null;
  const slice = values.slice(-days).filter((v): v is number => v !== null && Number.isFinite(v));
  if (slice.length < minValid) return null;
  const avg = slice.reduce((s, v) => s + v, 0) / slice.length;
  return decimals === 2 ? round2(avg) : round1(avg);
}

/**
 * Reduce aligned daily fire-weather arrays (oldest first, up to 60 days for KBDI warm-up)
 * into a CellWeather summary. Missing days never become zeros.
 */
export function reduceExtendedWeather(series: DailyWeatherWindow): CellWeather {
  const { precip, tempMax, rhMin, windMax, et0, vpdMax } = series;
  if (precip.length === 0) {
    return {
      ...missingWeather(),
      kbdi: null,
      vpdMax7d: null,
      tempMax7d: null,
      rhMin7d: null,
      windMax7d: null,
      et0Sum30: null,
      pfvi: null,
    };
  }

  const last30P = precip.slice(-30);
  const { rain30, dryDays } = reduceWeather(last30P);
  // Keep positional alignment across all 30 calendar days (null = missing observation).
  const daily: (number | null)[] =
    rain30 === null ? [] : last30P.map((v) => (v !== null && Number.isFinite(v) ? round1(v) : null));

  const kbdiSeries = computeKbdiSeries(precip, tempMax);
  const kbdi = kbdiSeries.at(-1) ?? null;
  const pfvi = computeWeatherPfviSeries(precip, tempMax).at(-1) ?? null;

  const hasUsableVpd = Boolean(vpdMax && vpdMax.some((v) => v !== null && Number.isFinite(v)));
  let vpdSeries = hasUsableVpd ? vpdMax : undefined;
  if (!vpdSeries && rhMin) {
    const n = Math.min(tempMax.length, rhMin.length);
    vpdSeries = Array.from({ length: n }, (_, i) => {
      const t = tempMax[i];
      const rh = rhMin[i];
      return t != null && rh != null && Number.isFinite(t) && Number.isFinite(rh) ? computeVpdKpa(t, rh) : null;
    });
  }

  const et0Last30 = et0?.slice(-30).filter((v): v is number => v !== null && Number.isFinite(v)) ?? [];
  const et0Sum30 = et0Last30.length >= 25 ? round1(et0Last30.reduce((s, v) => s + v, 0)) : null;

  return {
    rain30,
    dryDays,
    daily,
    kbdi,
    vpdMax7d: meanRecent(vpdSeries, 7, 5, 2),
    tempMax7d: meanRecent(tempMax, 7, 5, 1),
    rhMin7d: meanRecent(rhMin, 7, 5, 1),
    windMax7d: meanRecent(windMax, 7, 5, 1),
    et0Sum30,
    pfvi,
  };
}
