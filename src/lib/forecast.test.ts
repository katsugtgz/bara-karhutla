import { describe, expect, it } from 'vitest';
import { projectCellForecast7d, summarizeRegionForecast7d } from './forecast.ts';

describe('projectCellForecast7d', () => {
  it('projects 7 days forward: climbs during dry hot days and drops after heavy rain', () => {
    const dryDates = ['2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'];
    const dryProj = projectCellForecast7d({
      lastKbdi: 350,
      lastPfvi: 120,
      recentPrecip30: [...Array(25).fill(2), 0, 0, 0, 0, 0],
      recentVpd7: Array(7).fill(1.6),
      peatFraction: 0.7,
      forecastDates: dryDates,
      forecastPrecip: Array(7).fill(0),
      forecastTempMax: Array(7).fill(34),
      forecastVpdMax: Array(7).fill(2.1),
    });

    expect(dryProj).toHaveLength(7);
    expect(dryProj[0]!.date).toBe('2026-12-05');
    expect(dryProj[6]!.kbdi!).toBeGreaterThan(dryProj[0]!.kbdi!);
    expect(dryProj[6]!.pfvi!).toBeGreaterThan(dryProj[0]!.pfvi!);
    expect(dryProj[6]!.preFireScore!).toBeGreaterThan(dryProj[0]!.preFireScore!);

    const wetProj = projectCellForecast7d({
      lastKbdi: 420,
      lastPfvi: 160,
      recentPrecip30: Array(30).fill(0),
      recentVpd7: Array(7).fill(2.0),
      peatFraction: 0.7,
      forecastDates: dryDates,
      forecastPrecip: [35, 35, 25, 20, 15, 10, 10],
      forecastTempMax: Array(7).fill(29),
      forecastVpdMax: Array(7).fill(0.9),
    });
    expect(wetProj[6]!.kbdi!).toBeLessThan(200);
    expect(wetProj[6]!.pfvi!).toBeLessThan(80);
    expect(wetProj[6]!.preFireScore!).toBeLessThan(35);
  });

  it('preserves null signals when forecast day inputs or initial drought states are null', () => {
    const proj = projectCellForecast7d({
      lastKbdi: null,
      lastPfvi: null,
      recentPrecip30: [],
      recentVpd7: [],
      peatFraction: null,
      forecastDates: ['2026-12-05', '2026-12-06'],
      forecastPrecip: [0, null],
      forecastTempMax: [32, null],
      forecastVpdMax: [1.5, null],
    });
    expect(proj).toHaveLength(2);
    expect(proj[0]!.kbdi).toBeNull();
    expect(proj[0]!.pfvi).toBeNull();
    expect(proj[1]!.rainMm).toBeNull();
    expect(proj[1]!.preFireScore).toBeNull();
  });

  it('uses recentPrecip60 for multi-month wet spell continuity and survives bounded missing gaps (<4 days)', () => {
    // 60 days of 0.1 mm/day = 6.0 mm cumulative (> 5.08 interception), whereas 30 days alone = 3.0 mm (< 5.08).
    // Passing recentPrecip60 avoids re-applying the remaining 2.08 mm interception penalty to a 4 mm forecast shower.
    const drizzle60 = Array(60).fill(0.1);
    const with60 = projectCellForecast7d({
      lastKbdi: 200,
      lastPfvi: 80,
      recentPrecip30: drizzle60.slice(-30),
      recentPrecip60: drizzle60,
      recentVpd7: Array(7).fill(1.3),
      peatFraction: 0.4,
      forecastDates: ['2026-12-05'],
      forecastPrecip: [4.0],
      forecastTempMax: [31],
      forecastVpdMax: [1.2],
    });
    const only30 = projectCellForecast7d({
      lastKbdi: 200,
      lastPfvi: 80,
      recentPrecip30: drizzle60.slice(-30),
      recentVpd7: Array(7).fill(1.3),
      peatFraction: 0.4,
      forecastDates: ['2026-12-05'],
      forecastPrecip: [4.0],
      forecastTempMax: [31],
      forecastVpdMax: [1.2],
    });
    expect(with60[0]!.kbdi!).toBeLessThan(only30[0]!.kbdi!);

    // Missing historical temperature breaks wetAccumMm just like computeKbdiSeries
    const tempWithMissing = Array(60).fill(31);
    tempWithMissing[55] = null; // leaves only 4 trailing days of 0.1 mm = 0.4 mm accum (< 5.08)
    const missingTempHist = projectCellForecast7d({
      lastKbdi: 200,
      lastPfvi: 80,
      recentPrecip30: drizzle60.slice(-30),
      recentPrecip60: drizzle60,
      recentTempMax60: tempWithMissing,
      recentVpd7: Array(7).fill(1.3),
      peatFraction: 0.4,
      forecastDates: ['2026-12-05'],
      forecastPrecip: [4.0],
      forecastTempMax: [31],
      forecastVpdMax: [1.2],
    });
    expect(missingTempHist[0]!.kbdi!).toBeGreaterThan(with60[0]!.kbdi!);

    // Bounded missing streak: day 2 missing -> day 3 recovers KBDI & PFVI; >=4 consecutive missing -> permanent null.
    const gap1 = projectCellForecast7d({
      lastKbdi: 300,
      lastPfvi: 110,
      recentPrecip30: Array(30).fill(0),
      recentVpd7: Array(7).fill(1.6),
      peatFraction: 0.5,
      forecastDates: ['2026-12-05', '2026-12-06', '2026-12-07'],
      forecastPrecip: [0, null, 0],
      forecastTempMax: [33, null, 33],
      forecastVpdMax: [1.8, null, 1.8],
    });
    expect(gap1[1]!.kbdi).toBeNull();
    expect(gap1[2]!.kbdi).not.toBeNull();
    expect(gap1[2]!.pfvi).not.toBeNull();

    const gap4 = projectCellForecast7d({
      lastKbdi: 300,
      lastPfvi: 110,
      recentPrecip30: Array(30).fill(0),
      recentVpd7: Array(7).fill(1.6),
      peatFraction: 0.5,
      forecastDates: ['d1', 'd2', 'd3', 'd4', 'd5'],
      forecastPrecip: [null, null, null, null, 0],
      forecastTempMax: [null, null, null, null, 33],
      forecastVpdMax: [null, null, null, null, 1.8],
    });
    expect(gap4[4]!.kbdi).toBeNull();
    expect(gap4[4]!.pfvi).toBeNull();
  });
});

describe('summarizeRegionForecast7d', () => {
  it('computes median rain/temp/kbdi/pfvi and p75 preFireScore per date across cells', () => {
    const mkCell = (kbdi: number, pfvi: number, pre: number) => [
      { date: '2026-12-05', rainMm: 0, tempMaxC: 33, kbdi, pfvi, preFireScore: pre },
      { date: '2026-12-06', rainMm: 10, tempMaxC: 31, kbdi: kbdi - 20, pfvi: pfvi - 5, preFireScore: pre - 10 },
    ];
    const reg = summarizeRegionForecast7d([
      mkCell(100, 40, 20),
      mkCell(200, 80, 40),
      mkCell(300, 120, 60),
      mkCell(400, 160, 80),
    ]);
    expect(reg).toHaveLength(2);
    expect(reg[0]).toEqual({
      date: '2026-12-05',
      rainMm: 0,
      tempMaxC: 33,
      kbdi: 250,
      pfvi: 100,
      preFireScore: 65,
    });
    expect(reg[1]!.date).toBe('2026-12-06');
  });

  it('returns empty array when no cells have forecast data', () => {
    expect(summarizeRegionForecast7d([])).toEqual([]);
  });
});
