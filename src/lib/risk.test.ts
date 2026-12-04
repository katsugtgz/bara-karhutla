import { describe, expect, it } from 'vitest';
import {
  RISK_MODEL,
  RISK_MODEL_V0,
  classify,
  percentile,
  scoreCell,
  scoreCellV0,
  summarizeRegion,
} from './risk.ts';

describe('scoreCellV0 (preserved baseline v0)', () => {
  it('humid quiet cell scores 0 rendah and peak signals score 100', () => {
    const quiet = scoreCellV0({ hotspots24h: 0, dryDays: 0, rain30: 150, anySourceStale: false });
    expect(quiet.score).toBe(0);
    expect(quiet.cls).toBe('rendah');
    expect(quiet.confidence).toBe('tinggi');

    const peak = scoreCellV0({ hotspots24h: 20, dryDays: 14, rain30: 0, anySourceStale: false });
    expect(peak.score).toBe(100);
    expect(peak.cls).toBe('sangat-tinggi');
    expect(RISK_MODEL_V0.version).toBe('v0');
  });

  it('missing rain renormalises weights and widens range', () => {
    const r = scoreCellV0({ hotspots24h: 20, dryDays: 14, rain30: null, anySourceStale: false });
    expect(r.score).toBe(100);
    expect(r.missing).toEqual(['rain30']);
    expect(r.confidence).toBe('sedang');
    expect(r.range).toEqual([82, 100]);
  });
});

describe('scoreCell v1', () => {
  it('exposes v1 weights summing to 1', () => {
    expect(RISK_MODEL.version).toBe('v1');
    const sum = Object.values(RISK_MODEL.weights).reduce((s, w) => s + w, 0);
    expect(sum).toBeCloseTo(1, 8);
  });

  it('humid quiet cell scores 0 rendah even on deep peat (wet peat adds zero)', () => {
    const wetPeat = scoreCell({
      hotspots24h: 0,
      kbdi: 0,
      dryDays: 0,
      rain30: 200,
      vpdMax7d: 0.7,
      peatFraction: 1.0,
      anySourceStale: false,
    });
    expect(wetPeat.score).toBe(0);
    expect(wetPeat.preFireScore).toBe(0);
    expect(wetPeat.cls).toBe('rendah');
    expect(wetPeat.confidence).toBe('tinggi');
    expect(wetPeat.missing).toEqual([]);
  });

  it('peak signals score 100 sangat-tinggi', () => {
    const r = scoreCell({
      hotspots24h: 20,
      kbdi: 600,
      dryDays: 14,
      rain30: 0,
      vpdMax7d: 2.5,
      peatFraction: 1.0,
      anySourceStale: false,
    });
    expect(r.score).toBe(100);
    expect(r.preFireScore).toBe(100);
    expect(r.cls).toBe('sangat-tinggi');
    expect(r.range).toEqual([95, 100]); // u = 5
  });

  it('dry peatland yields tinggi risk & high preFireScore before any hotspot appears', () => {
    const dryPeatNoFire = scoreCell({
      hotspots24h: 0,
      kbdi: 550,
      dryDays: 14,
      rain30: 15,
      vpdMax7d: 2.2,
      peatFraction: 0.85,
      anySourceStale: false,
    });
    const dryMineralNoFire = scoreCell({
      hotspots24h: 0,
      kbdi: 550,
      dryDays: 14,
      rain30: 15,
      vpdMax7d: 2.2,
      peatFraction: 0,
      anySourceStale: false,
    });
    expect(dryPeatNoFire.preFireScore!).toBeGreaterThanOrEqual(80);
    expect(dryPeatNoFire.score!).toBeGreaterThanOrEqual(50);
    expect(dryPeatNoFire.cls).toBe('tinggi');
    expect(dryPeatNoFire.score!).toBeGreaterThan(dryMineralNoFire.score!);
  });

  it('class boundaries', () => {
    expect(classify(24.9)).toBe('rendah');
    expect(classify(25)).toBe('sedang');
    expect(classify(49.9)).toBe('sedang');
    expect(classify(50)).toBe('tinggi');
    expect(classify(74.9)).toBe('tinggi');
    expect(classify(75)).toBe('sangat-tinggi');
  });

  it('missing signals renormalise weights, widen range, and lower confidence stepwise', () => {
    const miss1 = scoreCell({
      hotspots24h: 20,
      kbdi: 600,
      dryDays: 14,
      rain30: 0,
      vpdMax7d: null,
      peatFraction: 1,
      anySourceStale: false,
    });
    expect(miss1.score).toBe(100);
    expect(miss1.missing).toEqual(['vpd']);
    expect(miss1.confidence).toBe('sedang'); // 1 missing -> drop 1 level
    expect(miss1.range).toEqual([87, 100]); // u = 5 + 8*1 = 13

    const miss3 = scoreCell({
      hotspots24h: 20,
      kbdi: null,
      dryDays: 14,
      rain30: 0,
      vpdMax7d: null,
      peatFraction: 1, // kbdi null forces peatDrought missing too
      anySourceStale: false,
    });
    expect(miss3.missing).toEqual(['kbdi', 'vpd', 'peatDrought']);
    expect(miss3.confidence).toBe('rendah'); // >=3 missing -> drop 2 levels
  });

  it('all signals missing gives null score/preFireScore and rendah confidence', () => {
    const r = scoreCell({
      hotspots24h: null,
      kbdi: null,
      dryDays: null,
      rain30: null,
      vpdMax7d: null,
      peatFraction: null,
      anySourceStale: false,
    });
    expect(r.score).toBeNull();
    expect(r.preFireScore).toBeNull();
    expect(r.range).toBeNull();
    expect(r.cls).toBeNull();
    expect(r.confidence).toBe('rendah');
    expect(r.missing).toEqual(['hotspots24h', 'kbdi', 'dryDays', 'rain30', 'vpd', 'peatDrought']);
  });

  it('hotspot-only input sets preFireScore to null', () => {
    const r = scoreCell({
      hotspots24h: 10,
      kbdi: null,
      dryDays: null,
      rain30: null,
      vpdMax7d: null,
      peatFraction: null,
      anySourceStale: false,
    });
    expect(r.score).toBeGreaterThan(0);
    expect(r.preFireScore).toBeNull();
  });

  it('stale sources lower confidence and widen range', () => {
    const clean = scoreCell({
      hotspots24h: 0,
      kbdi: 100,
      dryDays: 1,
      rain30: 150,
      vpdMax7d: 1.0,
      peatFraction: 0.2,
      anySourceStale: false,
    });
    const stale = scoreCell({
      hotspots24h: 0,
      kbdi: 100,
      dryDays: 1,
      rain30: 150,
      vpdMax7d: 1.0,
      peatFraction: 0.2,
      anySourceStale: true,
    });
    expect(clean.confidence).toBe('tinggi');
    expect(stale.confidence).toBe('sedang');
    expect(stale.range![1] - stale.range![0]).toBeGreaterThan(clean.range![1] - clean.range![0]);
  });
});

describe('percentile', () => {
  it('linear interpolation', () => {
    expect(percentile([10, 20, 30, 40], 75)).toBe(32.5);
    expect(percentile([10, 20, 30, 40], 50)).toBe(25);
    expect(percentile([7], 75)).toBe(7);
  });
});

describe('summarizeRegion', () => {
  const cell = (
    score: number,
    range: [number, number] = [score, score],
    confidence = 'tinggi',
    extra?: { kbdi?: number; pfvi?: number; vpd?: number; peat?: number; preFire?: number; daily?: number[] },
  ) => ({
    score,
    preFireScore: extra?.preFire ?? score,
    range,
    confidence: confidence as 'tinggi',
    hotspots24h: 1,
    hotspots7d: 2,
    peatFraction: extra?.peat ?? 0.2,
    weather: {
      rain30: 100,
      dryDays: 3,
      daily: extra?.daily ?? ([] as number[]),
      kbdi: extra?.kbdi ?? 200,
      pfvi: extra?.pfvi ?? 90,
      vpdMax7d: extra?.vpd ?? 1.4,
      tempMax7d: null,
      rhMin7d: null,
      windMax7d: null,
      et0Sum30: null,
    },
  });

  it('p75 of scores and preFireScore; sums, medians, meanPeatFraction, medianDaily30', () => {
    const dailyA = Array(30).fill(2);
    const dailyB = Array(30).fill(4);
    const dailyC = Array(30).fill(6);
    const dailyD = Array(30).fill(8);
    const s = summarizeRegion([
      cell(10, [4, 16], 'tinggi', { kbdi: 100, pfvi: 40, vpd: 1.0, peat: 0.1, preFire: 12, daily: dailyA }),
      cell(20, [14, 26], 'tinggi', { kbdi: 200, pfvi: 80, vpd: 1.4, peat: 0.2, preFire: 22, daily: dailyB }),
      cell(30, [24, 36], 'tinggi', { kbdi: 300, pfvi: 120, vpd: 1.8, peat: 0.3, preFire: 32, daily: dailyC }),
      cell(40, [34, 46], 'tinggi', { kbdi: 400, pfvi: 160, vpd: 2.2, peat: 0.4, preFire: 42, daily: dailyD }),
    ]);
    expect(s.score).toBe(32.5);
    expect(s.preFireScore).toBe(34.5);
    expect(s.range).toEqual([26.5, 38.5]);
    expect(s.cls).toBe('sedang');
    expect(s.hotspots24h).toBe(4);
    expect(s.hotspots7d).toBe(8);
    expect(s.medianDryDays).toBe(3);
    expect(s.medianRain30).toBe(100);
    expect(s.medianKbdi).toBe(250);
    expect(s.medianPfvi).toBe(100);
    expect(s.medianVpdMax7d).toBe(1.6);
    expect(s.meanPeatFraction).toBe(0.25);
    expect(s.medianDaily30).toHaveLength(30);
    expect(s.medianDaily30[0]).toBe(5); // median of [2,4,6,8]
  });

  it('confidence is most common, ties go lower', () => {
    const tied = summarizeRegion([
      cell(10, [10, 10], 'tinggi'),
      cell(20, [20, 20], 'tinggi'),
      cell(30, [30, 30], 'sedang'),
      cell(40, [40, 40], 'sedang'),
      cell(50, [50, 50], 'rendah'),
    ]);
    expect(tied.confidence).toBe('sedang');
    expect(
      summarizeRegion([
        cell(10, [10, 10], 'tinggi'),
        cell(20, [20, 20], 'sedang'),
        cell(30, [30, 30], 'rendah'),
      ]).confidence,
    ).toBe('rendah');
  });

  it('all-null cells give null scores and rendah', () => {
    const s = summarizeRegion([
      {
        score: null,
        preFireScore: null,
        range: null,
        confidence: 'rendah',
        hotspots24h: 0,
        hotspots7d: 0,
        peatFraction: null,
        weather: {
          rain30: null,
          dryDays: null,
          daily: [],
          kbdi: null,
          vpdMax7d: null,
          tempMax7d: null,
          rhMin7d: null,
          windMax7d: null,
          et0Sum30: null,
          pfvi: null,
        },
      },
    ]);
    expect(s.score).toBeNull();
    expect(s.preFireScore).toBeNull();
    expect(s.cls).toBeNull();
    expect(s.confidence).toBe('rendah');
    expect(s.medianDryDays).toBeNull();
    expect(s.medianKbdi).toBeNull();
    expect(s.medianPfvi).toBeNull();
    expect(s.medianDaily30).toEqual([]);
  });
});

describe('summarizeRegion hotspot totals', () => {
  const cell = (h: number | null) => ({
    score: 10,
    range: [4, 16] as [number, number],
    confidence: 'tinggi' as const,
    hotspots24h: h,
    hotspots7d: h,
    weather: {
      rain30: 100,
      dryDays: 1,
      daily: [],
      kbdi: null,
      vpdMax7d: null,
      tempMax7d: null,
      rhMin7d: null,
      windMax7d: null,
      et0Sum30: null,
      pfvi: null,
    },
  });
  it('sums known counts', () => {
    expect(summarizeRegion([cell(2), cell(3)]).hotspots24h).toBe(5);
  });
  it('is unknown, not smaller, when any cell count is unknown', () => {
    expect(summarizeRegion([cell(2), cell(null)]).hotspots24h).toBeNull();
  });
});
