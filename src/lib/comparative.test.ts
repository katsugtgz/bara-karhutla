import { describe, expect, it } from 'vitest';
import {
  REGION_META,
  parseBmkgForecast,
  parseIndonesianNumber,
  parsePetaBencanaReports,
  parseSiPongiLuas,
} from './comparative.ts';
import type { RegionsFile } from './types.ts';

describe('parseIndonesianNumber', () => {
  it('parses Indonesian thousand dots and decimal commas', () => {
    expect(parseIndonesianNumber('583.833,44')).toBe(583833.44);
    expect(parseIndonesianNumber('0,00')).toBe(0);
    expect(parseIndonesianNumber('12.226,72')).toBe(12226.72);
    expect(parseIndonesianNumber(0)).toBe(0);
    expect(parseIndonesianNumber(42.5)).toBe(42.5);
  });

  it('returns null for empty, dash, or unparseable values (never fabricates zero)', () => {
    expect(parseIndonesianNumber(null)).toBeNull();
    expect(parseIndonesianNumber(undefined)).toBeNull();
    expect(parseIndonesianNumber('')).toBeNull();
    expect(parseIndonesianNumber('-')).toBeNull();
    expect(parseIndonesianNumber('tidak ada')).toBeNull();
  });
});

describe('parseSiPongiLuas', () => {
  const sample = {
    last: 'Juli 2026',
    tahun: ['2024', '2025', '2026'],
    total: [
      { tahun: '2024', total: '376.805,05' },
      { tahun: 2025, total: '12.226,72' },
      { tahun: 2026, total: '202.010,96' },
    ],
    data: [
      {
        id_mendagri: '62',
        nama_provinsi: 'Kalimantan Tengah',
        data_luas: [
          { tahun: '2024', luas: '11.459,89' },
          { tahun: 2025, total: 0 }, // real SiPongi quirk: 0 uses `total` instead of `luas`
          { tahun: 2026, luas: '7.634,46' },
        ],
      },
      {
        id_mendagri: '14',
        nama_provinsi: 'Riau',
        data_luas: [
          { tahun: 2025, luas: '751,08' },
          { tahun: 2026, luas: '15.738,92' },
        ],
      },
    ],
  };

  it('extracts provincial and national burned areas handling both luas and total keys', () => {
    const res = parseSiPongiLuas(sample, 2026);
    expect(res.get('kalteng')).toEqual({
      year: 2026,
      areaHa: 7634.46,
      prevYearHa: 0,
      periodLabel: 'Juli 2026',
      nationalTotalHa: 202010.96,
    });
    expect(res.get('riau')).toEqual({
      year: 2026,
      areaHa: 15738.92,
      prevYearHa: 751.08,
      periodLabel: 'Juli 2026',
      nationalTotalHa: 202010.96,
    });
    expect(res.has('jambi')).toBe(false);
  });

  it('throws on malformed or HTML-wrapped payload', () => {
    expect(() => parseSiPongiLuas('<html>error</html>')).toThrow();
    expect(() => parseSiPongiLuas({ ok: false })).toThrow();
  });
});

describe('parseBmkgForecast', () => {
  const sample = {
    lokasi: {
      adm4: '62.71.03.1001',
      kotkab: 'Kota Palangkaraya',
      desa: 'Palangka',
    },
    data: [
      {
        cuaca: [
          [
            {
              utc_datetime: '2026-12-04 00:00:00',
              local_datetime: '2026-12-04 07:00:00',
              t: 27,
              hu: 85,
              tp: 1.2,
              ws: 3.5,
              weather_desc: 'Berawan',
            },
            {
              utc_datetime: '2026-12-04 06:00:00',
              local_datetime: '2026-12-04 13:00:00',
              t: 33,
              hu: 58,
              tp: 0,
              ws: 8.2,
              weather_desc: 'Cerah',
            },
          ],
        ],
      },
    ],
  };

  it('picks nearest forecast slot to nowMs and preserves station metadata', () => {
    const slot = parseBmkgForecast(sample, '62.71.03.1001', Date.parse('2026-12-04T05:30:00Z'));
    expect(slot.stationName).toBe('Kota Palangkaraya (Palangka)');
    expect(slot.adm4).toBe('62.71.03.1001');
    expect(slot.tempC).toBe(33);
    expect(slot.humidityPct).toBe(58);
    expect(slot.precipMm).toBe(0);
    expect(slot.windKmh).toBe(8.2);
    expect(slot.weatherDesc).toBe('Cerah');
    expect(slot.localDatetime).toBe('2026-12-04 13:00:00');
  });

  it('covers all 7 provinces in REGION_META with distinct BMKG codes', () => {
    const ids = Object.keys(REGION_META);
    expect(ids).toHaveLength(7);
    expect(new Set(Object.values(REGION_META).map((m) => m.bmkgAdm4)).size).toBe(7);
    expect(REGION_META.kalbar.bmkgAdm4).toBe('61.71.01.1002');
  });
});

describe('parsePetaBencanaReports', () => {
  const regions: RegionsFile['regions'] = [
    {
      id: 'kalteng',
      name: 'Kalimantan Tengah',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [111, -3.5],
            [116, -3.5],
            [116, 0],
            [111, 0],
            [111, -3.5],
          ],
        ],
      },
      cells: [],
    },
  ];

  it('parses TopoJSON reports, maps to containing province or null, and drops non-Indonesia coords', () => {
    const topo = {
      statusCode: 200,
      result: {
        objects: {
          output: {
            geometries: [
              {
                type: 'Point',
                coordinates: [113.9, -2.2],
                properties: {
                  pkey: '101',
                  created_at: '2026-12-04T01:00:00Z',
                  title: 'Kebakaran semak',
                  text: 'Asap tebal dekat kanal',
                  status: 'confirmed',
                },
              },
              {
                type: 'Point',
                coordinates: [106.8, -6.2], // Jakarta -> in Indonesia, outside our 7 regions -> regionId: null
                properties: { pkey: '102', created_at: '2026-12-04T02:00:00Z', title: 'Asap', text: 'Tipis', status: 'confirmed' },
              },
              {
                type: 'Point',
                coordinates: [10.0, 50.0], // Europe -> dropped
                properties: { pkey: '999', created_at: '2026-12-04T02:00:00Z', title: 'Other', text: '', status: 'confirmed' },
              },
            ],
          },
        },
      },
    };

    const reports = parsePetaBencanaReports(topo, 'fire', regions);
    expect(reports).toHaveLength(2);
    expect(reports[0]).toEqual({
      pkey: '101',
      disaster: 'fire',
      createdAt: '2026-12-04T01:00:00Z',
      lat: -2.2,
      lon: 113.9,
      title: 'Kebakaran semak',
      text: 'Asap tebal dekat kanal',
      regionId: 'kalteng',
      status: 'confirmed',
    });
    expect(reports[1]!.regionId).toBeNull();
  });

  it('decodes quantized TopoJSON transform and GeoJSON FeatureCollection', () => {
    const transformedTopo = {
      result: {
        transform: { scale: [0.001, 0.001], translate: [110, -5] },
        objects: {
          output: {
            geometries: [
              {
                type: 'Point',
                coordinates: [3900, 2800], // 110 + 3.9 = 113.9, -5 + 2.8 = -2.2
                properties: { pkey: '201', created_at: '2026-12-04T01:00:00Z', title: 'Gambut berasap', status: 'confirmed' },
              },
            ],
          },
        },
      },
    };
    const r1 = parsePetaBencanaReports(transformedTopo, 'haze', regions);
    expect(r1).toHaveLength(1);
    expect(r1[0]).toMatchObject({ pkey: '201', lat: -2.2, lon: 113.9, regionId: 'kalteng' });

    const geojson = {
      result: {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [113.9, -2.2] },
            properties: { pkey: '301', created_at: '2026-12-04T02:00:00Z', title: 'Api semak', status: 'confirmed' },
          },
        ],
      },
    };
    const r2 = parsePetaBencanaReports(geojson, 'fire', regions);
    expect(r2).toHaveLength(1);
    expect(r2[0]).toMatchObject({ pkey: '301', lat: -2.2, lon: 113.9, regionId: 'kalteng' });
  });
});
