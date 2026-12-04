import { describe, expect, it } from 'vitest';
import { computeKbdiSeries, computeVpdKpa, reduceExtendedWeather } from './fireweather.ts';

describe('computeVpdKpa', () => {
  it('computes Magnus-Tetens vapour pressure deficit at tropical afternoon conditions', () => {
    const vpd = computeVpdKpa(32, 65);
    expect(vpd).toBeGreaterThan(1.6);
    expect(vpd).toBeLessThan(1.72);
  });

  it('returns 0 at 100% humidity and clamps invalid RH outside 0..100', () => {
    expect(computeVpdKpa(28, 100)).toBe(0);
    expect(computeVpdKpa(28, 120)).toBe(0);
    expect(computeVpdKpa(28, -10)).toBeCloseTo(computeVpdKpa(28, 0), 6);
  });
});

describe('computeKbdiSeries', () => {
  it('stays low during sustained tropical rainfall', () => {
    const precip = Array(30).fill(10);
    const temp = Array(30).fill(31);
    const series = computeKbdiSeries(precip, temp);
    expect(series.at(-1)).not.toBeNull();
    expect(series.at(-1)!).toBeLessThan(100);

    const heavyWet = computeKbdiSeries(Array(30).fill(20), temp);
    expect(heavyWet.at(-1)!).toBeLessThan(45);
  });

  it('climbs steadily under 14 and 30 consecutive dry hot days', () => {
    const dry14 = computeKbdiSeries(Array(14).fill(0), Array(14).fill(33));
    expect(dry14.at(-1)!).toBeGreaterThan(350);
    expect(dry14.at(-1)!).toBeLessThan(550);

    const dry30 = computeKbdiSeries(Array(30).fill(0), Array(30).fill(33));
    expect(dry30.at(-1)!).toBeGreaterThan(600);
    expect(dry30.at(-1)!).toBeLessThanOrEqual(800);
  });

  it('applies 5.08 mm rainfall interception: light shower does not lower KBDI, heavy rain does', () => {
    const dry14P = Array(14).fill(0);
    const dry14T = Array(14).fill(33);
    const beforeRain = computeKbdiSeries(dry14P, dry14T).at(-1)!;

    const afterLight = computeKbdiSeries([...dry14P, 3], [...dry14T, 33]).at(-1)!;
    // 3 mm < 5.08 mm canopy interception -> KBDI still ticks upward slightly
    expect(afterLight).toBeGreaterThanOrEqual(beforeRain);

    const afterHeavy = computeKbdiSeries([...dry14P, 50], [...dry14T, 30]).at(-1)!;
    // Effective rain = 44.92 mm (~1.77 in -> ~177 KBDI reduction)
    expect(afterHeavy).toBeLessThan(beforeRain - 120);
  });

  it('accumulates multi-day rain events past 5.08 mm interception and resets after a dry or missing day', () => {
    const baseP = Array(15).fill(0);
    const baseT = Array(15).fill(33);
    const qBase = computeKbdiSeries(baseP, baseT).at(-1)!;
    // Two consecutive 4 mm days = 8 mm cumulative (2.92 mm effective -> drop vs pure drying)
    const twoWet = computeKbdiSeries([...baseP, 4, 4], [...baseT, 33, 33]).at(-1)!;
    const twoDry = computeKbdiSeries([...baseP, 0, 0], [...baseT, 33, 33]).at(-1)!;
    expect(twoWet).toBeLessThan(twoDry);
    expect(twoWet).toBeLessThan(qBase + 50);

    // Dry day or missing day between 4 mm showers resets wetAccumMm, so the trailing 4 mm is freshly intercepted (<5.08 mm).
    const afterDryShower = computeKbdiSeries([...baseP, 4, 4, 0, 4], [...baseT, 33, 33, 33, 33]).at(-1)!;
    const afterDryNoRain = computeKbdiSeries([...baseP, 4, 4, 0, 0], [...baseT, 33, 33, 33, 33]).at(-1)!;
    const threeConsecutive = computeKbdiSeries([...baseP, 4, 4, 4], [...baseT, 33, 33, 33]).at(-1)!;
    const afterMissingShower = computeKbdiSeries([...baseP, 4, 4, null, 4], [...baseT, 33, 33, 33, 33]).at(-1)!;
    const afterMissingNoRain = computeKbdiSeries([...baseP, 4, 4, null, 0], [...baseT, 33, 33, 33, 33]).at(-1)!;
    expect(afterDryShower).toBe(afterDryNoRain);
    expect(threeConsecutive).toBeLessThan(afterDryShower);
    expect(afterMissingShower).toBe(afterMissingNoRain);
  });

  it('returns null when too many days or the trailing 5 days are missing', () => {
    const p = [...Array(25).fill(0), ...Array(5).fill(null)];
    const t = Array(30).fill(33);
    expect(computeKbdiSeries(p, t).at(-1)).toBeNull();

    const sparseP = Array.from({ length: 30 }, (_, i) => (i % 3 === 0 ? null : 0)); // 10/30 missing (> 20%)
    expect(computeKbdiSeries(sparseP, t).at(-1)).toBeNull();
  });
});

describe('reduceExtendedWeather', () => {
  it('reduces 60-day aligned arrays into rain30, dryDays, kbdi, vpdMax7d, tempMax7d, rhMin7d, windMax7d, et0Sum30', () => {
    const len = 60;
    const precip = Array.from({ length: len }, (_, i) => (i < 48 ? 8 : 0)); // last 12 days dry
    const tempMax = Array(len).fill(33);
    const rhMin = Array(len).fill(50);
    const windMax = Array(len).fill(14);
    const et0 = Array(len).fill(4.5);
    const vpdMax = Array(len).fill(2.1);

    const w = reduceExtendedWeather({ precip, tempMax, rhMin, windMax, et0, vpdMax });
    expect(w.dryDays).toBe(12);
    expect(w.rain30).toBe(18 * 8); // first 18 of last 30 days had 8 mm
    expect(w.daily).toHaveLength(30);
    expect(w.kbdi).toBeGreaterThan(250);
    expect(w.vpdMax7d).toBe(2.1);
    expect(w.tempMax7d).toBe(33);
    expect(w.rhMin7d).toBe(50);
    expect(w.windMax7d).toBe(14);
    expect(w.et0Sum30).toBe(135);
    expect(w.pfvi).toBeGreaterThan(100);
  });

  it('computes VPD from tempMax + rhMin when vpdMax is omitted or empty', () => {
    const len = 45;
    const base = {
      precip: Array(len).fill(0),
      tempMax: Array(len).fill(34),
      rhMin: Array(len).fill(45),
      windMax: Array(len).fill(12),
    };
    const omitted = reduceExtendedWeather(base);
    expect(omitted.vpdMax7d).not.toBeNull();
    expect(omitted.vpdMax7d!).toBeCloseTo(computeVpdKpa(34, 45), 2);
    expect(omitted.et0Sum30).toBeNull();

    const emptyVpd = reduceExtendedWeather({ ...base, vpdMax: [] });
    expect(emptyVpd.vpdMax7d).toBe(omitted.vpdMax7d);
  });

  it('preserves positional null slots in daily window for date-aligned sparklines', () => {
    const precip: (number | null)[] = Array(35).fill(2);
    precip[32] = null;
    const w = reduceExtendedWeather({ precip, tempMax: Array(35).fill(31) });
    expect(w.daily).toHaveLength(30);
    expect(w.daily[27]).toBeNull();
    expect(w.daily[28]).toBe(2);
  });

  it('returns null 7-day means when >=3 of last 7 days are missing without corrupting rain30', () => {
    const len = 40;
    const rhMin: (number | null)[] = Array(len).fill(60);
    rhMin[len - 1] = null;
    rhMin[len - 2] = null;
    rhMin[len - 3] = null;
    const w = reduceExtendedWeather({
      precip: Array(len).fill(2),
      tempMax: Array(len).fill(31),
      rhMin,
    });
    expect(w.rain30).toBe(60);
    expect(w.dryDays).toBe(0);
    expect(w.rhMin7d).toBeNull();
    expect(w.vpdMax7d).toBeNull();
  });

  it('returns nulls on empty series (never fabricates zero)', () => {
    const w = reduceExtendedWeather({ precip: [], tempMax: [] });
    expect(w).toEqual({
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
    });
  });
});
