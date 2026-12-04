import type { PfviClass } from './types.ts';

export const PEATFR_ATTRIBUTION = {
  packageName: 'peatfr',
  license: 'MIT',
  repoUrl: 'https://github.com/mellygsln/peatfr',
  authors: 'Dr. Adilan Widyawan Mahdiyasa (ITB), Melly, Udjianna Sekteria Pasaribu, Muh. Taufik, Bagus Putra Muljadi',
  basePaper: 'Taufik et al. (2022), Agricultural and Forest Meteorology 312, 108738',
  creditText:
    'Algoritma PFVI diadaptasi dari paket peatfr (lisensi MIT) oleh Dr. Adilan Widyawan Mahdiyasa (ITB), Melly, Udjianna Sekteria Pasaribu, Muh. Taufik, dan Bagus Putra Muljadi, mengacu pada Taufik dkk. (2022).',
} as const;

export interface VanGenuchtenWtfParams {
  aH: number;
  bH: number;
  n: number;
  alpha: number;
}

export interface WeatherPfviOptions {
  annualRainMm?: number;
  dt?: number;
  initialPfvi?: number;
}

export interface StationPfviOptions {
  annualRainMm?: number;
  dt?: number;
  fc?: number;
  sat?: number;
}

export interface FitStationPfviInput extends StationPfviOptions {
  waterTableM: (number | null)[];
  soilMoisturePct: (number | null)[];
  rainMm: (number | null)[];
  tempMaxC: (number | null)[];
  impute?: boolean;
}

export interface FitStationPfviResult {
  mode: 'station-calibrated';
  pfvi: number[];
  diObs: number[];
  params: VanGenuchtenWtfParams;
  rmse: number;
  latest: number;
  cls: PfviClass;
  imputedCounts: {
    waterTableM: number;
    soilMoisturePct: number;
    rainMm: number;
    tempMaxC: number;
  };
  attribution: typeof PEATFR_ATTRIBUTION;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round1 = (v: number) => Math.round(v * 10) / 10;
const round4 = (v: number) => Math.round(v * 10_000) / 10_000;

/**
 * Peat Fire Vulnerability Index daily Drought Factor (DF),
 * ported from R/Function Fire Predict.R (mellygsln/peatfr, MIT License).
 */
export function peatfrDroughtFactor(pfvi: number, tempC: number, annualRainMm = 3000, dt = 1): number {
  const x0 = clamp(pfvi, 0, 300);
  const r0 = Math.max(1, annualRainMm);
  const denom = 1 + 10.88 * Math.exp(-0.00173582677165354 * r0);
  const numer = (300 - x0) * (0.4982 * Math.exp(0.0905 * tempC + 1.6096) - 4.268) * dt * 1e-3;
  return Math.max(0, numer / denom);
}

/**
 * Peatfr daily Rainfall Factor (RF) with 5.1 mm interception after dry or <=5.1 mm days.
 * Note: uses physically causal previous-day rainfall rain[i - 1] (fixing R script's shifted vector).
 */
export function peatfrRainfallFactor(rainMm: number, prevRainMm: number | null): number {
  const r = Math.max(0, rainMm);
  if (prevRainMm === null || !Number.isFinite(prevRainMm) || prevRainMm <= 5.1) {
    return r < 5.1 ? 0 : r - 5.1;
  }
  return r;
}

/**
 * Van Genuchten Water Table Factor (WTF), ported from R/Function Fire Predict.R.
 * Positive or zero water table (flooded surface) yields h = 0 and theta = 1.
 */
export function peatfrWaterTableFactor(params: VanGenuchtenWtfParams, waterTableM: number): number {
  const { aH, bH, n, alpha } = params;
  if (
    !Number.isFinite(aH) ||
    !Number.isFinite(bH) ||
    !Number.isFinite(n) ||
    !Number.isFinite(alpha) ||
    !Number.isFinite(waterTableM) ||
    n <= 1 ||
    alpha <= 0
  ) {
    return Number.NaN;
  }
  const h = waterTableM > 0 ? 0 : -waterTableM;
  const m = 1 - 1 / n;
  const theta = h === 0 ? 1 : (1 + (h / alpha) ** n) ** -m;
  return aH - bH * ((1 - theta) * 300);
}

/** Observed drought index DIobs from volumetric peat soil moisture (%). */
export function peatfrObservedDroughtIndex(soilMoisturePct: number, fc = 40, sat = 70, clampOutput = true): number {
  if (sat <= fc) throw new RangeError('sat must be strictly greater than fc');
  const raw = 300 * (1 - (soilMoisturePct - fc) / (sat - fc));
  return clampOutput ? clamp(raw, 0, 300) : raw;
}

/** Classify 0–300 PFVI matching R/Function Auto Peat Fire Risk.R (low <=75, mod <=150, high <=225, extreme >225). */
export function classifyPfvi(pfvi: number): PfviClass {
  if (pfvi <= 75) return 'rendah';
  if (pfvi <= 150) return 'sedang';
  if (pfvi <= 225) return 'tinggi';
  return 'ekstrem';
}

/** Linear interpolation for internal missing gaps + nearest-endpoint edge carry (ports linear_interpolation). */
export function linearImpute(values: (number | null)[]): { values: number[]; imputedCount: number } {
  if (values.length === 0) throw new RangeError('Cannot impute an empty array');
  const validIndices: number[] = [];
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v !== null && Number.isFinite(v)) validIndices.push(i);
  }
  if (validIndices.length === 0) {
    throw new RangeError('Cannot impute an array with zero finite values');
  }

  const out = Array.from<number>({ length: values.length });
  let imputedCount = 0;

  const firstIdx = validIndices[0]!;
  const lastIdx = validIndices.at(-1)!;
  for (let i = 0; i < firstIdx; i++) {
    out[i] = values[firstIdx]!;
    imputedCount++;
  }
  for (let k = 0; k < validIndices.length; k++) {
    const idx = validIndices[k]!;
    out[idx] = values[idx]!;
    if (k + 1 < validIndices.length) {
      const nextIdx = validIndices[k + 1]!;
      const span = nextIdx - idx;
      if (span > 1) {
        const startVal = values[idx]!;
        const endVal = values[nextIdx]!;
        for (let j = 1; j < span; j++) {
          out[idx + j] = startVal + ((endVal - startVal) * j) / span;
          imputedCount++;
        }
      }
    }
  }
  for (let i = lastIdx + 1; i < values.length; i++) {
    out[i] = values[lastIdx]!;
    imputedCount++;
  }

  return { values: out, imputedCount };
}

/**
 * Mode B — Operational weather-only PFVI (0–300) for regional grids without live groundwater stations.
 * Uses peatfr DF + RF with WTF = 0, and Bara's missing-data guard (never fabricates 0).
 */
export function computeWeatherPfviSeries(
  dailyPrecipMm: (number | null)[],
  dailyTempMaxC: (number | null)[],
  opts: WeatherPfviOptions = {},
): (number | null)[] {
  const n = Math.min(dailyPrecipMm.length, dailyTempMaxC.length);
  if (n === 0) return [];

  const annualRainMm = opts.annualRainMm ?? 3000;
  const dt = opts.dt ?? 1;
  let x = clamp(opts.initialPfvi ?? 0, 0, 300);
  let prevRain: number | null = null;
  let missingCount = 0;
  let missingStreak = 0;
  const out: (number | null)[] = [];

  for (let i = 0; i < n; i++) {
    const p = dailyPrecipMm[i];
    const t = dailyTempMaxC[i];
    if (p == null || !Number.isFinite(p) || t == null || !Number.isFinite(t)) {
      missingCount++;
      missingStreak++;
      const tooManyMissing = missingStreak >= 4 || missingCount / (i + 1) > 0.2;
      out.push(tooManyMissing ? null : round1(x));
      prevRain = null;
      continue;
    }

    missingStreak = 0;
    const rain = Math.max(0, p);
    const df = peatfrDroughtFactor(x, t, annualRainMm, dt);
    const rf = peatfrRainfallFactor(rain, prevRain);
    x = clamp(x + df - rf, 0, 300);
    prevRain = rain;

    const tooManyMissing = missingCount / (i + 1) > 0.2;
    out.push(tooManyMissing ? null : round1(x));
  }

  return out;
}

/**
 * Compute full daily PFVI series when station Water Table (WT), Soil Moisture (SM),
 * Rainfall (Rf), and Temperature (Temp) are available along with van Genuchten WTF params.
 */
export function computeStationPfviSeries(
  waterTableM: number[],
  soilMoisturePct: number[],
  rainMm: number[],
  tempMaxC: number[],
  params: VanGenuchtenWtfParams,
  opts: StationPfviOptions = {},
  clampOutput = true,
): number[] {
  const len = waterTableM.length;
  if (
    soilMoisturePct.length !== len ||
    rainMm.length !== len ||
    tempMaxC.length !== len
  ) {
    throw new RangeError('All station series (waterTableM, soilMoisturePct, rainMm, tempMaxC) must have the same length');
  }
  if (len === 0) return [];
  const annualRainMm = opts.annualRainMm ?? 3000;
  const dt = opts.dt ?? 1;
  const fc = opts.fc ?? 40;
  const sat = opts.sat ?? 70;

  let x = peatfrObservedDroughtIndex(soilMoisturePct[0]!, fc, sat, true);
  const out: number[] = [];

  for (let i = 0; i < len; i++) {
    const x0 = clamp(x, 0, 300);
    const df = peatfrDroughtFactor(x0, tempMaxC[i]!, annualRainMm, dt);
    const rf = peatfrRainfallFactor(rainMm[i]!, i === 0 ? null : rainMm[i - 1]!);
    const wtf = peatfrWaterTableFactor(params, waterTableM[i]!);
    if (!Number.isFinite(wtf)) return Array<number>(len).fill(Number.NaN);
    x = x0 + df - rf - wtf;
    out.push(clampOutput ? clamp(x, 0, 300) : x);
  }

  return out;
}

/** Deterministic N-dimensional Nelder-Mead simplex optimizer (ports stats::optim default). */
export function nelderMeadMinimize(
  fn: (vec: number[]) => number,
  start: number[],
  maxIter = 350,
  tol = 1e-6,
): { x: number[]; value: number } {
  const dim = start.length;
  const simplex: { x: number[]; fx: number }[] = [{ x: [...start], fx: fn(start) }];

  for (let i = 0; i < dim; i++) {
    const v = [...start];
    const step = v[i] !== 0 ? 0.1 * Math.abs(v[i]!) : 0.05;
    v[i] = v[i]! + step;
    simplex.push({ x: v, fx: fn(v) });
  }

  const centroid = (pts: { x: number[] }[]) =>
    Array.from({ length: dim }, (_, d) => pts.slice(0, dim).reduce((s, p) => s + p.x[d]!, 0) / dim);

  const combine = (a: number[], b: number[], alpha: number) =>
    a.map((av, d) => av + alpha * (b[d]! - av));

  for (let iter = 0; iter < maxIter; iter++) {
    simplex.sort((a, b) => a.fx - b.fx);
    const best = simplex[0]!;
    const worst = simplex[dim]!;
    const secondWorst = simplex[dim - 1]!;

    if (!Number.isFinite(best.fx)) break;
    if (Number.isFinite(worst.fx) && Math.abs(worst.fx - best.fx) < tol) {
      const spread = simplex.slice(1).reduce((mx, p) => {
        const d = Math.max(...p.x.map((xi, idx) => Math.abs(xi - best.x[idx]!)));
        return Math.max(mx, d);
      }, 0);
      if (spread < tol) break;
    }

    const mid = centroid(simplex);
    const xr = combine(mid, worst.x, -1); // reflect: mid + (mid - worst)
    const fr = fn(xr);

    if (fr < secondWorst.fx && fr >= best.fx) {
      simplex[dim] = { x: xr, fx: fr };
      continue;
    }

    if (fr < best.fx) {
      const xe = combine(mid, xr, 2); // expand: mid + 2*(xr - mid)
      const fe = fn(xe);
      simplex[dim] = fe < fr ? { x: xe, fx: fe } : { x: xr, fx: fr };
      continue;
    }

    // Contract outside or inside
    const xc = fr < worst.fx ? combine(mid, xr, 0.5) : combine(mid, worst.x, 0.5);
    const fcVal = fn(xc);
    if (fcVal < Math.min(fr, worst.fx)) {
      simplex[dim] = { x: xc, fx: fcVal };
      continue;
    }

    // Shrink toward best
    for (let i = 1; i <= dim; i++) {
      const shrunk = combine(best.x, simplex[i]!.x, 0.5);
      simplex[i] = { x: shrunk, fx: fn(shrunk) };
    }
  }

  simplex.sort((a, b) => a.fx - b.fx);
  return { x: simplex[0]!.x, value: simplex[0]!.fx };
}

function validateAndPrepareSeries(
  input: FitStationPfviInput,
): {
  waterTableM: number[];
  soilMoisturePct: number[];
  rainMm: number[];
  tempMaxC: number[];
  imputedCounts: FitStationPfviResult['imputedCounts'];
} {
  const len = input.waterTableM.length;
  if (
    input.soilMoisturePct.length !== len ||
    input.rainMm.length !== len ||
    input.tempMaxC.length !== len
  ) {
    throw new RangeError('All station series (waterTableM, soilMoisturePct, rainMm, tempMaxC) must have the same length');
  }
  if (len < 5) {
    throw new RangeError('At least 5 observations are required to calibrate station PFVI parameters');
  }

  const imputeOne = (arr: (number | null)[], label: string): { values: number[]; imputedCount: number } => {
    const hasMissing = arr.some((v) => v === null || !Number.isFinite(v));
    if (hasMissing && !input.impute) {
      throw new RangeError(`Missing/null values found in ${label}; pass impute=true to interpolate`);
    }
    if (!hasMissing) return { values: arr as number[], imputedCount: 0 };
    return linearImpute(arr);
  };

  const wt = imputeOne(input.waterTableM, 'waterTableM');
  const sm = imputeOne(input.soilMoisturePct, 'soilMoisturePct');
  const rf = imputeOne(input.rainMm, 'rainMm');
  const tp = imputeOne(input.tempMaxC, 'tempMaxC');

  return {
    waterTableM: wt.values,
    soilMoisturePct: sm.values,
    rainMm: rf.values,
    tempMaxC: tp.values,
    imputedCounts: {
      waterTableM: wt.imputedCount,
      soilMoisturePct: sm.imputedCount,
      rainMm: rf.imputedCount,
      tempMaxC: tp.imputedCount,
    },
  };
}

/**
 * Mode A — Full station PFVI calibration (optimizing van Genuchten aH, bH, n, alpha
 * via Nelder-Mead against DIobs) ported from R/Function Fire Predict.R (MIT).
 */
export function fitStationPfvi(input: FitStationPfviInput): FitStationPfviResult {
  const fc = input.fc ?? 40;
  const sat = input.sat ?? 70;
  if (sat <= fc) throw new RangeError('sat must be strictly greater than fc');
  const annualRainMm = input.annualRainMm ?? 3000;
  const dt = input.dt ?? 1;

  const { waterTableM, soilMoisturePct, rainMm, tempMaxC, imputedCounts } = validateAndPrepareSeries(input);
  const diObsUnclamped = soilMoisturePct.map((s) => peatfrObservedDroughtIndex(s, fc, sat, false));
  const diObs = soilMoisturePct.map((s) => round1(peatfrObservedDroughtIndex(s, fc, sat, true)));

  const mseLoss = (vec: number[]): number => {
    const [aH, bH, n, alpha] = vec as [number, number, number, number];
    if (!Number.isFinite(aH) || !Number.isFinite(bH) || !Number.isFinite(n) || !Number.isFinite(alpha)) {
      return Number.POSITIVE_INFINITY;
    }
    if (aH <= 0 || aH > 50 || bH <= 0 || bH > 2 || n <= 1.01 || n > 8 || alpha <= 1e-4 || alpha > 20) {
      return Number.POSITIVE_INFINITY;
    }
    const pred = computeStationPfviSeries(
      waterTableM,
      soilMoisturePct,
      rainMm,
      tempMaxC,
      { aH, bH, n, alpha },
      { annualRainMm, dt, fc, sat },
      false,
    );
    let sqErr = 0;
    for (let i = 0; i < pred.length; i++) {
      const p = pred[i]!;
      if (!Number.isFinite(p)) return Number.POSITIVE_INFINITY;
      const diff = p - diObsUnclamped[i]!;
      sqErr += diff * diff;
    }
    return sqErr / pred.length;
  };

  // Compact physically plausible multi-start grid in tropical peat van Genuchten space
  const starts: [number, number, number, number][] = [];
  for (const aH of [2, 6, 10]) {
    for (const bH of [0.02, 0.06, 0.1]) {
      for (const n of [1.4, 2.0]) {
        for (const alpha of [0.4, 1.2]) {
          starts.push([aH, bH, n, alpha]);
        }
      }
    }
  }

  let best = { x: [6, 0.04, 1.6, 0.8], value: mseLoss([6, 0.04, 1.6, 0.8]) };
  for (const s of starts) {
    const res = nelderMeadMinimize(mseLoss, s, 260, 1e-5);
    if (res.value < best.value) best = res;
  }
  const polished = nelderMeadMinimize(mseLoss, best.x, 400, 1e-7);
  if (polished.value < best.value) best = polished;

  const params: VanGenuchtenWtfParams = {
    aH: round4(best.x[0]!),
    bH: round4(best.x[1]!),
    n: round4(best.x[2]!),
    alpha: round4(best.x[3]!),
  };
  const pfviRaw = computeStationPfviSeries(
    waterTableM,
    soilMoisturePct,
    rainMm,
    tempMaxC,
    params,
    { annualRainMm, dt, fc, sat },
    true,
  );
  const pfvi = pfviRaw.map(round1);
  const latest = pfvi.at(-1)!;
  const rmse = round1(Math.sqrt(Math.max(0, best.value)));

  return {
    mode: 'station-calibrated',
    pfvi,
    diObs,
    params,
    rmse,
    latest,
    cls: classifyPfvi(latest),
    imputedCounts,
    attribution: PEATFR_ATTRIBUTION,
  };
}
