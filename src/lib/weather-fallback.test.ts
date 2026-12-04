import { describe, expect, it } from 'vitest';
import { nasaPowerUrl, parseNasaPowerWeather } from './weather-fallback.ts';

describe('nasaPowerUrl', () => {
  it('builds NASA POWER AG daily endpoint URL using extrema/supported parameters only', () => {
    const url = nasaPowerUrl(113.75, -2.25, '20261020', '20261204');
    const u = new URL(url);
    expect(u.hostname).toBe('power.larc.nasa.gov');
    expect(u.searchParams.get('parameters')).toBe('PRECTOTCORR,T2M_MAX,WS10M_MAX');
    expect(u.searchParams.get('longitude')).toBe('113.75');
    expect(u.searchParams.get('latitude')).toBe('-2.25');
    expect(u.searchParams.get('start')).toBe('20261020');
    expect(u.searchParams.get('end')).toBe('20261204');
  });
});

describe('parseNasaPowerWeather', () => {
  it('filters -999 fill values, converts WS10M_MAX m/s to km/h, and keeps unsupported RH/VPD null', () => {
    const PRECTOTCORR: Record<string, number> = {};
    const T2M_MAX: Record<string, number> = {};
    const WS10M_MAX: Record<string, number> = {};
    const base = Date.parse('2026-10-01T00:00:00Z');
    for (let i = 0; i < 65; i++) {
      const k = new Date(base + i * 86_400_000).toISOString().slice(0, 10).replace(/-/g, '');
      // Last 3 days have -999 NRT lag (must be stripped, not treated as zero rain!)
      if (i >= 62) {
        PRECTOTCORR[k] = -999;
        T2M_MAX[k] = -999;
        WS10M_MAX[k] = -999;
      } else {
        PRECTOTCORR[k] = i >= 52 ? 0 : 5; // 10 dry days ending at last valid day
        T2M_MAX[k] = 33;
        WS10M_MAX[k] = 3; // 3 m/s = 10.8 km/h
      }
    }

    const w = parseNasaPowerWeather({ properties: { parameter: { PRECTOTCORR, T2M_MAX, WS10M_MAX } } });
    expect(w.dryDays).toBe(10);
    expect(w.rain30).toBe(20 * 5); // 20 wet days in last 30 valid days
    expect(w.kbdi).toBeGreaterThan(200);
    expect(w.pfvi).toBeGreaterThan(50);
    expect(w.windMax7d).toBe(10.8);
    expect(w.rhMin7d).toBeNull();
    expect(w.vpdMax7d).toBeNull();
  });

  it('throws on invalid payload without parameter map', () => {
    expect(() => parseNasaPowerWeather({ message: 'error' })).toThrow();
  });
});
