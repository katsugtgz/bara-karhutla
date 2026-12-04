import { describe, expect, it } from 'vitest';
import {
  PEATFR_ATTRIBUTION,
  classifyPfvi,
  computeStationPfviSeries,
  computeWeatherPfviSeries,
  fitStationPfvi,
  linearImpute,
  peatfrDroughtFactor,
  peatfrObservedDroughtIndex,
  peatfrRainfallFactor,
  peatfrWaterTableFactor,
} from './peatfr.ts';

describe('PEATFR_ATTRIBUTION', () => {
  it('credits Dr. Adilan Widyawan Mahdiyasa (ITB), peatfr authors, MIT license, and Taufik et al. 2022', () => {
    expect(PEATFR_ATTRIBUTION.packageName).toBe('peatfr');
    expect(PEATFR_ATTRIBUTION.license).toBe('MIT');
    expect(PEATFR_ATTRIBUTION.repoUrl).toBe('https://github.com/mellygsln/peatfr');
    expect(PEATFR_ATTRIBUTION.authors).toContain('Dr. Adilan Widyawan Mahdiyasa (ITB)');
    expect(PEATFR_ATTRIBUTION.basePaper).toContain('Taufik et al. (2022)');
    expect(PEATFR_ATTRIBUTION.creditText).toContain('Dr. Adilan Widyawan Mahdiyasa');
  });
});

describe('peatfr core equations (R/Function Fire Predict.R)', () => {
  it('computes peatfrDroughtFactor matching the R exponential drought equation', () => {
    const expected =
      ((300 - 0) * (0.4982 * Math.exp(0.0905 * 32 + 1.6096) - 4.268) * 1 * 1e-3) /
      (1 + 10.88 * Math.exp(-0.00173582677165354 * 3000));
    expect(peatfrDroughtFactor(0, 32, 3000, 1)).toBeCloseTo(expected, 10);
    expect(peatfrDroughtFactor(300, 34, 3000, 1)).toBe(0);
    expect(peatfrDroughtFactor(0, 5, 3000, 1)).toBe(0);
    expect(peatfrDroughtFactor(100, 34)).toBeGreaterThan(peatfrDroughtFactor(100, 30));
  });

  it('applies 5.1 mm interception rule depending on previous day rainfall', () => {
    expect(peatfrRainfallFactor(4.0, null)).toBe(0);
    expect(peatfrRainfallFactor(5.1, 3.0)).toBe(0);
    expect(peatfrRainfallFactor(10.0, 5.1)).toBeCloseTo(4.9, 6);
    expect(peatfrRainfallFactor(4.0, 5.2)).toBe(4.0);
    expect(peatfrRainfallFactor(12.0, 10.0)).toBe(12.0);
    expect(peatfrRainfallFactor(-3, 10)).toBe(0);
  });

  it('computes van Genuchten Water Table Factor (WTF) and guards invalid parameters', () => {
    const params = { aH: 6, bH: 0.04, n: 1.6, alpha: 0.8 };
    // Flooded surface (WT >= 0 -> h = 0 -> theta = 1 -> WTF = aH)
    expect(peatfrWaterTableFactor(params, 0)).toBeCloseTo(6, 10);
    expect(peatfrWaterTableFactor(params, 0.25)).toBeCloseTo(6, 10);

    // Deeper water table reduces theta and WTF
    const wtfShallow = peatfrWaterTableFactor(params, -0.3);
    const wtfDeep = peatfrWaterTableFactor(params, -1.5);
    expect(wtfShallow).toBeLessThan(6);
    expect(wtfDeep).toBeLessThan(wtfShallow);

    expect(Number.isNaN(peatfrWaterTableFactor({ ...params, n: 1 }, -0.5))).toBe(true);
    expect(Number.isNaN(peatfrWaterTableFactor({ ...params, alpha: 0 }, -0.5))).toBe(true);
  });

  it('computes DIobs from volumetric soil moisture (%) with fc=40, sat=70', () => {
    expect(peatfrObservedDroughtIndex(70)).toBe(0);
    expect(peatfrObservedDroughtIndex(55)).toBe(150);
    expect(peatfrObservedDroughtIndex(40)).toBe(300);
    expect(peatfrObservedDroughtIndex(80)).toBe(0);
    expect(peatfrObservedDroughtIndex(25)).toBe(300);
    expect(peatfrObservedDroughtIndex(25, 40, 70, false)).toBe(450);
  });

  it('classifies PFVI 0..300 using exact Auto Peat Fire Risk thresholds', () => {
    expect(classifyPfvi(0)).toBe('rendah');
    expect(classifyPfvi(75)).toBe('rendah');
    expect(classifyPfvi(75.1)).toBe('sedang');
    expect(classifyPfvi(150)).toBe('sedang');
    expect(classifyPfvi(150.1)).toBe('tinggi');
    expect(classifyPfvi(225)).toBe('tinggi');
    expect(classifyPfvi(225.1)).toBe('ekstrem');
    expect(classifyPfvi(300)).toBe('ekstrem');
  });
});

describe('linearImpute', () => {
  it('linearly interpolates internal gaps and carries nearest edge values', () => {
    expect(linearImpute([10, null, 20])).toEqual({ values: [10, 15, 20], imputedCount: 1 });
    expect(linearImpute([null, 10, null, null, 40, null])).toEqual({
      values: [10, 10, 20, 30, 40, 40],
      imputedCount: 4,
    });
  });

  it('throws when no finite values exist', () => {
    expect(() => linearImpute([null, null])).toThrow();
  });
});

describe('computeWeatherPfviSeries (Mode B, WTF = 0)', () => {
  it('captures tropical drought progression, rain reset, and 5.1 mm interception', () => {
    expect(computeWeatherPfviSeries([], [])).toEqual([]);

    const dry30 = computeWeatherPfviSeries(Array(30).fill(0), Array(30).fill(33));
    expect(dry30.at(-1)!).toBeGreaterThan(200);
    expect(classifyPfvi(dry30.at(-1)!)).toBe('tinggi');

    const dry60 = computeWeatherPfviSeries(Array(60).fill(0), Array(60).fill(33));
    expect(dry60.at(-1)!).toBeGreaterThan(260);
    expect(classifyPfvi(dry60.at(-1)!)).toBe('ekstrem');

    const wet30 = computeWeatherPfviSeries(Array(30).fill(10), Array(30).fill(30));
    expect(wet30.at(-1)).toBe(0);

    const drizzle30 = computeWeatherPfviSeries(Array(30).fill(4), Array(30).fill(32));
    expect(drizzle30.at(-1)!).toBeGreaterThan(180);
  });

  it('returns null when trailing >= 4 days or > 20% of days are missing (never fabricates 0)', () => {
    const tailMissing = computeWeatherPfviSeries([...Array(25).fill(0), null, null, null, null], Array(29).fill(33));
    expect(tailMissing.at(-1)).toBeNull();

    const sparse = Array.from({ length: 30 }, (_, i) => (i % 3 === 0 ? null : 0));
    expect(computeWeatherPfviSeries(sparse, Array(30).fill(33)).at(-1)).toBeNull();
  });
});

describe('computeStationPfviSeries & fitStationPfvi (Mode A Nelder-Mead calibration)', () => {
  it('optimizes van Genuchten parameters on station data to low RMSE', () => {
    const trueParams = { aH: 6, bH: 0.04, n: 1.6, alpha: 0.8 };
    const rainMm = Array.from({ length: 30 }, (_, i) => (i === 12 ? 18 : i === 24 ? 12 : 0));
    const tempMaxC = Array.from({ length: 30 }, (_, i) => 31 + (i % 4) * 0.5);
    const waterTableM = Array.from({ length: 30 }, (_, i) => -0.35 - 0.025 * i + (i >= 12 ? 0.15 : 0));
    const seedSm = Array(30).fill(62);

    const truePfvi = computeStationPfviSeries(waterTableM, seedSm, rainMm, tempMaxC, trueParams, {
      annualRainMm: 3000,
      dt: 1,
      fc: 40,
      sat: 70,
    });
    // Back-compute exact consistent observed soil moisture (%) from DIobs formula: SM = fc + (sat - fc) * (1 - PFVI / 300)
    const soilMoisturePct = truePfvi.map((v) => 40 + 30 * (1 - v / 300));

    const fit = fitStationPfvi({
      waterTableM,
      soilMoisturePct,
      rainMm,
      tempMaxC,
      annualRainMm: 3000,
      dt: 1,
      fc: 40,
      sat: 70,
    });

    expect(fit.mode).toBe('station-calibrated');
    expect(fit.pfvi).toHaveLength(30);
    expect(fit.params.aH).toBeGreaterThan(0);
    expect(fit.params.bH).toBeGreaterThan(0);
    expect(fit.params.n).toBeGreaterThan(1.01);
    expect(fit.params.alpha).toBeGreaterThan(0);
    expect(fit.rmse).toBeLessThan(5);
    expect(fit.latest).toBeGreaterThanOrEqual(0);
    expect(fit.latest).toBeLessThanOrEqual(300);
    expect(fit.cls).toBe(classifyPfvi(fit.latest));
    expect(fit.attribution).toEqual(PEATFR_ATTRIBUTION);

    expect(() =>
      computeStationPfviSeries([-0.4, -0.5], [60], [0, 0], [32, 32], trueParams),
    ).toThrow(RangeError);
  });

  it('supports linear imputation when impute=true and rejects nulls or mismatched inputs cleanly', () => {
    const base = {
      waterTableM: [-0.4, null, -0.6, -0.7, -0.8, -0.9],
      soilMoisturePct: [60, 58, null, 53, 50, 48],
      rainMm: [0, 0, 2, null, 0, 0],
      tempMaxC: [32, 32.5, 33, 33, null, 33.5],
    };
    expect(() => fitStationPfvi(base)).toThrow(/missing|null/i);
    const imputed = fitStationPfvi({ ...base, impute: true });
    expect(imputed.imputedCounts).toEqual({ waterTableM: 1, soilMoisturePct: 1, rainMm: 1, tempMaxC: 1 });
    expect(() => fitStationPfvi({ ...base, impute: true, fc: 70, sat: 40 })).toThrow(/sat/i);
    expect(() =>
      fitStationPfvi({
        waterTableM: [-0.4, -0.5, -0.6, -0.7],
        soilMoisturePct: [60, 58, 56, 54],
        rainMm: [0, 0, 0, 0],
        tempMaxC: [32, 32, 32, 32],
      }),
    ).toThrow(/5/);
  });
});
