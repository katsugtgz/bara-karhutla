import { describe, expect, it } from 'vitest';
import { MANDATORY_CAVEAT, buildAlertsAtomXml, buildDigest, buildRegionShareText } from './digest.ts';
import type { LiveData, RegionSummary } from './types.ts';

const regionHigh: RegionSummary = {
  id: 'kalteng',
  name: 'Kalimantan Tengah',
  score: 64,
  preFireScore: 58,
  range: [55, 73],
  cls: 'tinggi',
  confidence: 'sedang',
  hotspots24h: 42,
  hotspots7d: 180,
  medianDryDays: 9,
  medianRain30: 28.4,
  medianKbdi: 482,
  medianPfvi: 192,
  medianVpdMax7d: 1.85,
  meanPeatFraction: 0.24,
  sipongi: { year: 2026, areaHa: 7634.46, prevYearHa: 149.06, periodLabel: 'Juli 2026', nationalTotalHa: 202010.96 },
};

const regionLow: RegionSummary = {
  id: 'riau',
  name: 'Riau',
  score: 18,
  preFireScore: 15,
  range: [12, 24],
  cls: 'rendah',
  confidence: 'tinggi',
  hotspots24h: 0,
  hotspots7d: 2,
  medianDryDays: 1,
  medianRain30: 185,
  medianKbdi: 65,
  medianPfvi: 24,
  meanPeatFraction: 0.458,
};

const sampleLive: LiveData = {
  version: 1,
  modelVersion: 'v1',
  generatedAt: '2026-12-04T02:00:00Z',
  sources: [],
  hotspots: [],
  cells: [],
  regions: [regionLow, regionHigh],
};

describe('buildRegionShareText', () => {
  it('formats Bahasa Indonesia summary with score, signals, caveat, and URL', () => {
    const text = buildRegionShareText(regionHigh, sampleLive, 'https://example.test/?wilayah=kalteng');
    expect(text).toContain('Kalimantan Tengah');
    expect(text).toContain('tinggi');
    expect(text).toContain('55–73');
    expect(text).toContain('42');
    expect(text).toContain('KBDI 482');
    expect(text).toContain('192/300');
    expect(text).toContain(MANDATORY_CAVEAT);
    expect(text).toContain('https://example.test/?wilayah=kalteng');
  });

  it('writes tidak tersedia when score or counts are null (never zero)', () => {
    const nullReg: RegionSummary = {
      ...regionLow,
      score: null,
      range: null,
      cls: null,
      hotspots24h: null,
      medianDryDays: null,
      medianRain30: null,
      medianKbdi: null,
      medianPfvi: null,
    };
    const text = buildRegionShareText(nullReg, sampleLive, 'https://example.test/');
    expect(text).toContain('Risiko Riau: belum bisa dihitung');
    expect(text).toContain('- Titik panas 24 jam: tidak tersedia');
    expect(text).toContain('- Hari tanpa hujan (median sel): tidak tersedia');
    expect(text).toContain('- Hujan 30 hari (median sel): tidak tersedia');
    expect(text).toContain('- Indeks kekeringan KBDI: tidak tersedia');
    expect(text).toContain('- Kerentanan gambut PFVI (peatfr): tidak tersedia');
    expect(text).not.toMatch(/:\s*0(?:\s|\/|$)/);
  });
});

describe('buildDigest and buildAlertsAtomXml', () => {
  it('sorts provinces highest risk first and flags tinggi/sangat-tinggi alertRegions', () => {
    const d = buildDigest(sampleLive, 'https://katsugtgz.github.io/bara-karhutla/');
    expect(d.alertRegions).toEqual(['kalteng']);
    expect(d.regions[0]!.id).toBe('kalteng');
    expect(d.regions[0]!.medianPfvi).toBe(192);
    expect(d.whatsappText).toContain('Kalimantan Tengah');
    expect(d.whatsappText).toContain(MANDATORY_CAVEAT);
  });

  it('generates valid Atom XML escaping special characters', () => {
    const xml = buildAlertsAtomXml(
      {
        ...sampleLive,
        regions: [{ ...regionHigh, name: 'Test & <Province>' }],
      },
      'https://katsugtgz.github.io/bara-karhutla/',
    );
    expect(xml).toContain('<?xml version="1.0" encoding="utf-8"?>');
    expect(xml).toContain('<feed xmlns="http://www.w3.org/2005/Atom">');
    expect(xml).toContain('Test &amp; &lt;Province&gt;');
    expect(xml).not.toContain('Test & <Province>');
  });

  it('emits a single calm status entry when no region is tinggi or sangat-tinggi', () => {
    const xml = buildAlertsAtomXml({ ...sampleLive, regions: [regionLow] }, 'https://katsugtgz.github.io/bara-karhutla/');
    expect(xml).toContain('Tidak ada provinsi pada kelas risiko tinggi atau sangat tinggi');
  });
});
