import { describe, expect, it } from 'vitest';
import { parseStationCsv } from './station.ts';

describe('parseStationCsv', () => {
  it('parses Indonesian SIPALAGA headers, auto-converts cm to meters, and preserves nulls (never zero)', () => {
    const csv = [
      'tanggal,tma_cm,kelembapan_tanah,curah_hujan,suhu_maks',
      '2026-08-01,-45,62.5,0,32.1',
      '2026-08-02,-52,NA,4.2,33.0',
      '2026-08-03,-60,58.0,-,33.4',
      '2026-08-04,,56.2,12.5,31.8',
    ].join('\n');

    const parsed = parseStationCsv(csv);
    expect(parsed.waterTableUnitDetected).toBe('cm');
    expect(parsed.rows).toBe(4);
    expect(parsed.dates).toEqual(['2026-08-01', '2026-08-02', '2026-08-03', '2026-08-04']);
    expect(parsed.waterTableM).toEqual([-0.45, -0.52, -0.6, null]);
    expect(parsed.soilMoisturePct).toEqual([62.5, null, 58.0, 56.2]);
    expect(parsed.rainMm).toEqual([0, 4.2, null, 12.5]);
    expect(parsed.tempMaxC).toEqual([32.1, 33.0, 33.4, 31.8]);
  });

  it('auto-detects cm from large magnitude values (>5) even without cm in header and respects meters override', () => {
    const csv = ['date,wt,sm,rf,temp', 'd1,-35,60,0,32', 'd2,-42,58,0,33', 'd3,-50,55,2,33'].join('\n');
    const auto = parseStationCsv(csv);
    expect(auto.waterTableUnitDetected).toBe('cm');
    expect(auto.waterTableM).toEqual([-0.35, -0.42, -0.5]);

    const metersCsv = ['date,wt,sm,rf,temp', 'd1,-0.35,60,0,32', 'd2,-0.42,58,0,33'].join('\n');
    const meters = parseStationCsv(metersCsv);
    expect(meters.waterTableUnitDetected).toBe('m');
    expect(meters.waterTableM).toEqual([-0.35, -0.42]);
  });

  it('supports semicolon CSV with Indonesian decimal commas and rejects missing required columns', () => {
    const semi = ['tanggal;tma;sm;hujan;suhu', '2026-08-01;-0,45;61,2;3,5;32,8'].join('\n');
    const res = parseStationCsv(semi, { waterTableUnit: 'm' });
    expect(res.waterTableM).toEqual([-0.45]);
    expect(res.soilMoisturePct).toEqual([61.2]);
    expect(res.rainMm).toEqual([3.5]);
    expect(res.tempMaxC).toEqual([32.8]);

    expect(() => parseStationCsv('tanggal,rain,temp\n2026-08-01,0,32')).toThrow(/kolom|wajib/i);
  });
});
