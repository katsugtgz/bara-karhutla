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
