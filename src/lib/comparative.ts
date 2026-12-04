import { inIndonesia } from './firms.ts';
import { pointInGeometry } from './geo.ts';
import type { BmkgComparison, CitizenReport, RegionId, RegionsFile, SiPongiComparison } from './types.ts';

export interface RegionMeta {
  id: RegionId;
  name: string;
  mendagriId: string;
  bmkgAdm4: string;
  capital: string;
  center: [number, number]; // [lon, lat]
}

export const REGION_META: Record<RegionId, RegionMeta> = {
  kalteng: {
    id: 'kalteng',
    name: 'Kalimantan Tengah',
    mendagriId: '62',
    bmkgAdm4: '62.71.03.1001',
    capital: 'Palangka Raya',
    center: [113.9, -2.2],
  },
  riau: {
    id: 'riau',
    name: 'Riau',
    mendagriId: '14',
    bmkgAdm4: '14.71.08.1001',
    capital: 'Pekanbaru',
    center: [101.45, 0.51],
  },
  sumsel: {
    id: 'sumsel',
    name: 'Sumatera Selatan',
    mendagriId: '16',
    bmkgAdm4: '16.71.04.1001',
    capital: 'Palembang',
    center: [104.75, -2.99],
  },
  jambi: {
    id: 'jambi',
    name: 'Jambi',
    mendagriId: '15',
    bmkgAdm4: '15.71.01.1001',
    capital: 'Jambi',
    center: [103.61, -1.61],
  },
  kalbar: {
    id: 'kalbar',
    name: 'Kalimantan Barat',
    mendagriId: '61',
    bmkgAdm4: '61.71.01.1002',
    capital: 'Pontianak',
    center: [109.34, -0.02],
  },
  kalsel: {
    id: 'kalsel',
    name: 'Kalimantan Selatan',
    mendagriId: '63',
    bmkgAdm4: '63.71.01.1001',
    capital: 'Banjarmasin',
    center: [114.59, -3.32],
  },
  kaltim: {
    id: 'kaltim',
    name: 'Kalimantan Timur',
    mendagriId: '64',
    bmkgAdm4: '64.72.01.1001',
    capital: 'Samarinda',
    center: [117.15, -0.5],
  },
};

const MENDAGRI_TO_REGION = new Map<string, RegionId>(
  Object.values(REGION_META).map((m) => [m.mendagriId, m.id]),
);

/** Parse Indonesian-formatted numbers ("583.833,44" -> 583833.44) or numeric values. Returns null when blank/invalid. */
export function parseIndonesianNumber(raw: string | number | null | undefined): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '-' || trimmed === '—') return null;
  // Detect Indonesian thousands dot + decimal comma vs plain number
  const normalized = trimmed.includes(',')
    ? trimmed.replace(/\./g, '').replace(',', '.')
    : /^\d{1,3}(\.\d{3})+$/.test(trimmed)
      ? trimmed.replace(/\./g, '')
      : trimmed;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

interface SiPongiLuasItem {
  tahun?: string | number;
  luas?: string | number;
  total?: string | number;
}

interface SiPongiProvRow {
  id_mendagri?: string | number;
  nama_provinsi?: string;
  data_luas?: SiPongiLuasItem[];
}

interface SiPongiPayload {
  last?: string;
  tahun?: (string | number)[];
  total?: SiPongiLuasItem[];
  data?: SiPongiProvRow[];
}

/** Parse official SiPongi provincial burned-area JSON into a RegionId -> comparison map. */
export function parseSiPongiLuas(json: unknown, targetYear?: number): Map<RegionId, SiPongiComparison> {
  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    throw new Error('Respon SiPongi bukan objek JSON yang valid');
  }
  const payload = json as SiPongiPayload;
  if (!Array.isArray(payload.data)) {
    throw new Error('Respon SiPongi tidak memiliki daftar provinsi');
  }

  const yearsFromMeta = [
    ...(payload.tahun ?? []).map((y) => Number(y)),
    ...(payload.total ?? []).map((t) => Number(t.tahun)),
  ].filter((y) => Number.isFinite(y));
  const year = targetYear ?? (yearsFromMeta.length > 0 ? Math.max(...yearsFromMeta) : new Date().getUTCFullYear());
  const prevYear = year - 1;
  const periodLabel = typeof payload.last === 'string' && payload.last.trim() ? payload.last.trim() : String(year);

  const nationalRow = (payload.total ?? []).find((t) => Number(t.tahun) === year);
  const nationalTotalHa = nationalRow ? parseIndonesianNumber(nationalRow.total ?? nationalRow.luas) : null;

  const out = new Map<RegionId, SiPongiComparison>();
  for (const row of payload.data) {
    const rid = MENDAGRI_TO_REGION.get(String(row.id_mendagri ?? ''));
    if (!rid || !Array.isArray(row.data_luas)) continue;
    const cur = row.data_luas.find((d) => Number(d.tahun) === year);
    const prev = row.data_luas.find((d) => Number(d.tahun) === prevYear);
    out.set(rid, {
      year,
      areaHa: cur ? parseIndonesianNumber(cur.luas ?? cur.total) : null,
      prevYearHa: prev ? parseIndonesianNumber(prev.luas ?? prev.total) : null,
      periodLabel,
      nationalTotalHa,
    });
  }
  return out;
}

interface BmkgSlot {
  utc_datetime?: string;
  datetime?: string;
  local_datetime?: string;
  t?: number | null;
  hu?: number | null;
  tp?: number | null;
  ws?: number | null;
  weather_desc?: string;
}

interface BmkgPayload {
  lokasi?: { adm4?: string; kotkab?: string; desa?: string };
  data?: { cuaca?: BmkgSlot[][] }[];
}

/** Parse BMKG public adm4 forecast JSON, picking the 3-hourly slot nearest `nowMs`. */
export function parseBmkgForecast(json: unknown, adm4: string, nowMs = Date.now()): BmkgComparison {
  if (!json || typeof json !== 'object') {
    throw new Error('Respon BMKG tidak valid');
  }
  const payload = json as BmkgPayload;
  const slots = (payload.data?.[0]?.cuaca ?? []).flat().filter((s) => s && typeof s === 'object');
  if (!payload.lokasi || slots.length === 0) {
    throw new Error(`Respon BMKG untuk ${adm4} tidak memiliki slot cuaca`);
  }

  const slotMs = (s: BmkgSlot) => {
    const raw = s.datetime ?? (s.utc_datetime ? `${s.utc_datetime.replace(' ', 'T')}Z` : '');
    const t = Date.parse(raw);
    return Number.isFinite(t) ? t : Number.POSITIVE_INFINITY;
  };

  let best = slots[0]!;
  let bestDiff = Math.abs(slotMs(best) - nowMs);
  for (const s of slots.slice(1)) {
    const diff = Math.abs(slotMs(s) - nowMs);
    if (diff < bestDiff) {
      best = s;
      bestDiff = diff;
    }
  }

  const kotkab = payload.lokasi.kotkab?.trim() ?? '';
  const desa = payload.lokasi.desa?.trim() ?? '';
  const stationName = kotkab && desa ? `${kotkab} (${desa})` : kotkab || desa || adm4;
  const numOrNull = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

  return {
    stationName,
    adm4,
    localDatetime: String(best.local_datetime ?? best.utc_datetime ?? ''),
    tempC: numOrNull(best.t),
    humidityPct: numOrNull(best.hu),
    precipMm: numOrNull(best.tp),
    windKmh: numOrNull(best.ws),
    weatherDesc: typeof best.weather_desc === 'string' && best.weather_desc.trim() ? best.weather_desc.trim() : 'tidak tersedia',
  };
}

interface ReportProperties {
  pkey?: string | number;
  created_at?: string;
  title?: string;
  text?: string;
  status?: string;
}

interface TopoGeom {
  type?: string;
  coordinates?: unknown;
  properties?: ReportProperties;
}

interface GeoFeature {
  type?: string;
  geometry?: { type?: string; coordinates?: unknown };
  properties?: ReportProperties;
}

interface TopoTransform {
  scale?: [number, number];
  translate?: [number, number];
}

/** Parse PetaBencana.id GeoJSON or TopoJSON (quantized or raw) reports, keeping Indonesia points and province containment. */
export function parsePetaBencanaReports(
  json: unknown,
  disaster: 'fire' | 'haze',
  regions: Pick<RegionsFile['regions'][number], 'id' | 'geometry'>[],
): CitizenReport[] {
  if (!json || typeof json !== 'object') {
    throw new Error('Respon PetaBencana tidak valid');
  }
  const result = (json as {
    result?: {
      transform?: TopoTransform;
      features?: GeoFeature[];
      objects?: { output?: { geometries?: TopoGeom[] } };
    };
  }).result;

  const features = result?.features;
  const geometries = result?.objects?.output?.geometries;
  if (!Array.isArray(features) && !Array.isArray(geometries)) {
    throw new Error('Respon PetaBencana tidak memiliki daftar geometri');
  }

  const tf = !Array.isArray(features) ? result?.transform : undefined;
  const hasTransform =
    tf &&
    Array.isArray(tf.scale) &&
    Array.isArray(tf.translate) &&
    tf.scale.length >= 2 &&
    tf.translate.length >= 2 &&
    Number.isFinite(tf.scale[0]) &&
    Number.isFinite(tf.scale[1]) &&
    Number.isFinite(tf.translate[0]) &&
    Number.isFinite(tf.translate[1]);

  const items: TopoGeom[] = Array.isArray(features)
    ? features.map((f) => ({
        type: f?.geometry?.type,
        coordinates: f?.geometry?.coordinates,
        properties: f?.properties,
      }))
    : geometries!;

  const out: CitizenReport[] = [];
  for (const g of items) {
    if (g.type !== 'Point' || !Array.isArray(g.coordinates) || g.coordinates.length < 2) continue;
    let lon = Number(g.coordinates[0]);
    let lat = Number(g.coordinates[1]);
    if (hasTransform) {
      lon = lon * tf!.scale![0]! + tf!.translate![0]!;
      lat = lat * tf!.scale![1]! + tf!.translate![1]!;
    }
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !inIndonesia(lat, lon)) continue;

    let regionId: RegionId | null = null;
    for (const r of regions) {
      if (pointInGeometry([lon, lat], r.geometry)) {
        regionId = r.id;
        break;
      }
    }

    const p = g.properties ?? {};
    out.push({
      pkey: String(p.pkey ?? `${disaster}-${lat.toFixed(4)}-${lon.toFixed(4)}`),
      disaster,
      createdAt: String(p.created_at ?? ''),
      lat: Math.round(lat * 10_000) / 10_000,
      lon: Math.round(lon * 10_000) / 10_000,
      title: String(p.title ?? '').trim() || (disaster === 'fire' ? 'Laporan api' : 'Laporan kabut asap'),
      text: String(p.text ?? '').trim(),
      regionId,
      status: String(p.status ?? 'unverified').trim(),
    });
  }
  return out;
}
