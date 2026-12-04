import type { CellRisk, Confidence, RiskClass } from './types.ts';

export const RISK_MODEL_V0 = {
  version: 'v0',
  weights: { hotspots: 0.45, dryDays: 0.3, rain30: 0.25 },
  thresholds: { rendah: 25, sedang: 50, tinggi: 75 },
} as const;

export const RISK_MODEL = {
  version: 'v1',
  weights: {
    hotspots: 0.25,
    kbdi: 0.25,
    dryDays: 0.15,
    rain30: 0.15,
    vpd: 0.1,
    peatDrought: 0.1,
  },
  thresholds: { rendah: 25, sedang: 50, tinggi: 75 },
} as const;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

interface WeightedTerm {
  weight: number;
  value: number;
}

function weightedScore(terms: WeightedTerm[]): number {
  const weightSum = terms.reduce((s, t) => s + t.weight, 0);
  const raw = terms.reduce((s, t) => s + (t.weight / weightSum) * t.value, 0);
  return Math.round(100 * raw);
}

export function classify(score: number): RiskClass {
  if (score < 25) return 'rendah';
  if (score < 50) return 'sedang';
  if (score < 75) return 'tinggi';
  return 'sangat-tinggi';
}

export interface ScoreInputV0 {
  hotspots24h: number | null;
  dryDays: number | null;
  rain30: number | null;
  anySourceStale: boolean;
}

export interface ScoreInput extends ScoreInputV0 {
  kbdi?: number | null;
  vpdMax7d?: number | null;
  peatFraction?: number | null;
}

export interface ScoreResult {
  score: number | null;
  preFireScore: number | null;
  range: [number, number] | null;
  cls: RiskClass | null;
  confidence: Confidence;
  missing: string[];
}

/** Preserved risk score v0 (used as backtesting benchmark alongside hotspot-only baseline). */
export function scoreCellV0(input: ScoreInputV0): Omit<ScoreResult, 'preFireScore'> {
  const missing: string[] = [];
  const terms: WeightedTerm[] = [];
  const { hotspots24h, dryDays, rain30, anySourceStale } = input;

  if (hotspots24h === null) missing.push('hotspots24h');
  else {
    terms.push({
      weight: RISK_MODEL_V0.weights.hotspots,
      value: Math.min(1, Math.log1p(Math.max(0, hotspots24h)) / Math.log1p(20)),
    });
  }
  if (dryDays === null) missing.push('dryDays');
  else terms.push({ weight: RISK_MODEL_V0.weights.dryDays, value: Math.min(1, Math.max(0, dryDays) / 14) });

  if (rain30 === null) missing.push('rain30');
  else terms.push({ weight: RISK_MODEL_V0.weights.rain30, value: clamp(1 - Math.max(0, rain30) / 150, 0, 1) });

  const level = Math.max(0, 2 - missing.length - (anySourceStale ? 1 : 0));
  const confidence: Confidence = level === 2 ? 'tinggi' : level === 1 ? 'sedang' : 'rendah';

  if (terms.length === 0) return { score: null, range: null, cls: null, confidence, missing };

  const score = weightedScore(terms);
  const u = 6 + 12 * missing.length + (anySourceStale ? 6 : 0);
  return {
    score,
    range: [Math.max(0, score - u), Math.min(100, score + u)],
    cls: classify(score),
    confidence,
    missing,
  };
}

/**
 * Risk score v1 (see /metode/): 6-signal fire risk combining satellite hotspots,
 * Keetch-Byram drought index (KBDI), dry-day streak, 30-day rain deficit, VPD,
 * and drought-gated peatland susceptibility. Missing signals are never zeroed.
 */
export function scoreCell(input: ScoreInput): ScoreResult {
  const missing: string[] = [];
  const preFireTerms: WeightedTerm[] = [];
  const allTerms: WeightedTerm[] = [];
  const { hotspots24h, dryDays, rain30, anySourceStale } = input;
  const kbdi = input.kbdi ?? null;
  const vpdMax7d = input.vpdMax7d ?? null;
  const peatFraction = input.peatFraction ?? null;
  const w = RISK_MODEL.weights;

  if (hotspots24h === null) {
    missing.push('hotspots24h');
  } else {
    allTerms.push({
      weight: w.hotspots,
      value: Math.min(1, Math.log1p(Math.max(0, hotspots24h)) / Math.log1p(20)),
    });
  }

  let kbdiNorm: number | null = null;
  if (kbdi === null) {
    missing.push('kbdi');
  } else {
    kbdiNorm = clamp(kbdi / 600, 0, 1);
    const t = { weight: w.kbdi, value: kbdiNorm };
    allTerms.push(t);
    preFireTerms.push(t);
  }

  if (dryDays === null) {
    missing.push('dryDays');
  } else {
    const t = { weight: w.dryDays, value: Math.min(1, Math.max(0, dryDays) / 14) };
    allTerms.push(t);
    preFireTerms.push(t);
  }

  if (rain30 === null) {
    missing.push('rain30');
  } else {
    const t = { weight: w.rain30, value: clamp(1 - Math.max(0, rain30) / 150, 0, 1) };
    allTerms.push(t);
    preFireTerms.push(t);
  }

  if (vpdMax7d === null) {
    missing.push('vpd');
  } else {
    const t = { weight: w.vpd, value: clamp((vpdMax7d - 0.8) / 1.7, 0, 1) };
    allTerms.push(t);
    preFireTerms.push(t);
  }

  if (peatFraction === null || kbdiNorm === null) {
    missing.push('peatDrought');
  } else {
    // Peatland hazard activates only as peat dries out (wet peat adds 0).
    const t = { weight: w.peatDrought, value: clamp(peatFraction, 0, 1) * kbdiNorm };
    allTerms.push(t);
    preFireTerms.push(t);
  }

  const missingDrop = missing.length >= 3 ? 2 : missing.length >= 1 ? 1 : 0;
  const level = Math.max(0, 2 - missingDrop - (anySourceStale ? 1 : 0));
  const confidence: Confidence = level === 2 ? 'tinggi' : level === 1 ? 'sedang' : 'rendah';

  if (allTerms.length === 0) {
    return { score: null, preFireScore: null, range: null, cls: null, confidence, missing };
  }

  const score = weightedScore(allTerms);
  const preFireScore = preFireTerms.length === 0 ? null : weightedScore(preFireTerms);
  const u = 5 + 8 * missing.length + (anySourceStale ? 6 : 0);
  return {
    score,
    preFireScore,
    range: [Math.max(0, score - u), Math.min(100, score + u)],
    cls: classify(score),
    confidence,
    missing,
  };
}

/** Linear-interpolation percentile of a list of numbers (values sorted internally). */
export function percentile(values: number[], p: number): number {
  if (values.length === 0) throw new RangeError('percentile of empty list');
  const sorted = [...values].sort((a, b) => a - b);
  const rank = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (rank - lo);
}

const CONF_ORDER: Confidence[] = ['rendah', 'sedang', 'tinggi'];

export interface RegionStats {
  score: number | null;
  preFireScore: number | null;
  range: [number, number] | null;
  cls: RiskClass | null;
  confidence: Confidence;
  hotspots24h: number | null;
  hotspots7d: number | null;
  medianDryDays: number | null;
  medianRain30: number | null;
  medianKbdi: number | null;
  medianPfvi: number | null;
  medianVpdMax7d: number | null;
  meanPeatFraction: number | null;
  medianDaily30: (number | null)[];
}

/** Region summary: 75th percentile of cell scores; medians of weather; sums of hotspots. */
export function summarizeRegion(
  cells: Pick<CellRisk, 'score' | 'preFireScore' | 'range' | 'confidence' | 'hotspots24h' | 'hotspots7d' | 'weather' | 'peatFraction'>[],
): RegionStats {
  const scored = cells.filter((c) => c.score !== null);
  const preFireScored = cells.map((c) => c.preFireScore ?? null).filter((s): s is number => s !== null);
  const lows = scored.map((c) => c.range![0]);
  const highs = scored.map((c) => c.range![1]);

  let confidence: Confidence = 'rendah';
  if (cells.length > 0) {
    // Most common cell confidence; ties go to the lower level.
    const counts = new Map<Confidence, number>();
    for (const c of cells) counts.set(c.confidence, (counts.get(c.confidence) ?? 0) + 1);
    let best = 0;
    for (const conf of CONF_ORDER) {
      const n = counts.get(conf) ?? 0;
      if (n > best) {
        best = n;
        confidence = conf;
      }
    }
  }

  const median = (xs: (number | null | undefined)[]) => {
    const v = xs.filter((x): x is number => x !== null && x !== undefined && Number.isFinite(x));
    return v.length === 0 ? null : percentile(v, 50);
  };

  // A total is unknown (null), not smaller, when any cell's count is unknown.
  const total = (xs: (number | null)[]) =>
    xs.some((x) => x === null) ? null : xs.reduce<number>((s, x) => s + (x as number), 0);

  const peats = cells.map((c) => c.peatFraction).filter((x): x is number => x !== null && x !== undefined && Number.isFinite(x));
  const meanPeatFraction = peats.length === 0 ? null : Math.round((peats.reduce((s, x) => s + x, 0) / peats.length) * 1000) / 1000;

  const fullDailies = cells.map((c) => c.weather.daily).filter((d) => d.length === 30);
  const dailies = fullDailies.length > 0 ? fullDailies : cells.map((c) => c.weather.daily).filter((d) => d.length > 0);
  const medianDaily30: (number | null)[] = [];
  if (dailies.length > 0) {
    const len = Math.min(...dailies.map((d) => d.length));
    for (let i = 0; i < len; i++) {
      const vals = dailies.map((d) => d[i]).filter((v): v is number => v !== null && v !== undefined && Number.isFinite(v));
      medianDaily30.push(vals.length === 0 ? null : Math.round(percentile(vals, 50) * 10) / 10);
    }
  }

  const score = scored.length === 0 ? null : percentile(scored.map((c) => c.score!), 75);
  const preFireScore = preFireScored.length === 0 ? null : percentile(preFireScored, 75);
  const rawKbdi = median(cells.map((c) => c.weather.kbdi));
  const rawPfvi = median(cells.map((c) => c.weather.pfvi));
  const rawVpd = median(cells.map((c) => c.weather.vpdMax7d));

  return {
    score,
    preFireScore,
    range: scored.length === 0 ? null : [percentile(lows, 75), percentile(highs, 75)],
    cls: score === null ? null : classify(score),
    confidence,
    hotspots24h: total(cells.map((c) => c.hotspots24h)),
    hotspots7d: total(cells.map((c) => c.hotspots7d)),
    medianDryDays: median(cells.map((c) => c.weather.dryDays)),
    medianRain30: median(cells.map((c) => c.weather.rain30)),
    medianKbdi: rawKbdi === null ? null : Math.round(rawKbdi),
    medianPfvi: rawPfvi === null ? null : Math.round(rawPfvi * 10) / 10,
    medianVpdMax7d: rawVpd === null ? null : Math.round(rawVpd * 100) / 100,
    meanPeatFraction,
    medianDaily30,
  };
}
