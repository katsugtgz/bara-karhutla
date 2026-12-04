/**
 * Live pipeline (runs in CI every 3 h):
 * - Fetch NASA FIRMS 7-day CSVs (4 feeds)
 * - Fetch Open-Meteo 61-day fire weather (or NASA POWER 7-province fallback if Open-Meteo fails)
 * - Fetch comparative sources: BMKG, SiPongi, PetaBencana (failures never corrupt scores)
 * - Score cells with src/lib/risk.ts v1 + GFW peatFraction
 * - Write live.json, fetch-log.jsonl, digest.json, alerts.xml, trend.jsonl
 *
 * Exit code 0 even when external sources fail; exit 1 only on programming errors.
 */
import { setDefaultResultOrder } from 'node:dns';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { setDefaultAutoSelectFamily } from 'node:net';
import { resolve } from 'node:path';
import {
  REGION_META,
  parseBmkgForecast,
  parsePetaBencanaReports,
  parseSiPongiLuas,
} from '../src/lib/comparative.ts';
import { buildAlertsAtomXml, buildDigest } from '../src/lib/digest.ts';
import { reduceExtendedWeather } from '../src/lib/fireweather.ts';
import { parseFirmsCsv } from '../src/lib/firms.ts';
import { projectCellForecast7d, summarizeRegionForecast7d } from '../src/lib/forecast.ts';
import {
  OPEN_METEO_BASE,
  anyScoringSourceStale,
  assignHotspotsToCells,
  missingWeather,
  openMeteoUrls,
  pickCompleteWindow,
  pickForecastWindow,
  reusePrevLive,
  roundHotspot,
  signalFreshness,
  suddenDropWarning,
} from '../src/lib/live.ts';
import { scoreCell, summarizeRegion } from '../src/lib/risk.ts';
import type {
  BmkgComparison,
  CellRisk,
  CellWeather,
  CitizenReport,
  ForecastDay,
  Hotspot,
  LiveData,
  RegionId,
  RegionSummary,
  RegionsFile,
  SiPongiComparison,
  SourceRecord,
} from '../src/lib/types.ts';
import { nasaPowerUrl, parseNasaPowerWeather } from '../src/lib/weather-fallback.ts';

setDefaultResultOrder('ipv4first');
setDefaultAutoSelectFamily(false);

const FIRMS_DEFAULT = 'https://firms.modaps.eosdis.nasa.gov/data/active_fire/';
const FIRMS_SOURCES = [
  { id: 'firms-viirs-snpp', name: 'NASA FIRMS VIIRS S-NPP (NRT)', path: 'suomi-npp-viirs-c2/csv/SUOMI_VIIRS_C2_SouthEast_Asia_7d.csv' },
  { id: 'firms-viirs-noaa20', name: 'NASA FIRMS VIIRS NOAA-20 (NRT)', path: 'noaa-20-viirs-c2/csv/J1_VIIRS_C2_SouthEast_Asia_7d.csv' },
  { id: 'firms-viirs-noaa21', name: 'NASA FIRMS VIIRS NOAA-21 (NRT)', path: 'noaa-21-viirs-c2/csv/J2_VIIRS_C2_SouthEast_Asia_7d.csv' },
  { id: 'firms-modis', name: 'NASA FIRMS MODIS C6.1 (NRT)', path: 'modis-c6.1/csv/MODIS_C6_1_SouthEast_Asia_7d.csv' },
] as const;

const OPEN_METEO = { id: 'open-meteo', name: 'Open-Meteo forecast API' };
const NASA_POWER = { id: 'nasa-power', name: 'NASA POWER (cadangan cuaca provinsi)' };
const BMKG = { id: 'bmkg', name: 'BMKG prakiraan cuaca publik' };
const SIPONGI = { id: 'sipongi', name: 'SiPongi (Kementerian Kehutanan)' };
const PETABENCANA = { id: 'petabencana', name: 'PetaBencana.id (laporan warga)' };

const SIPONGI_LUAS_URL = 'https://opsroom.sipongidata.my.id/api/list/luas-kebakaran/provinsi?tahunAwal=2015&tahunAkhir=2026';
const BMKG_URL = (adm4: string) => `https://api.bmkg.go.id/publik/prakiraan-cuaca?adm4=${adm4}`;
const PETABENCANA_URL = (disaster: 'fire' | 'haze') =>
  `https://data.petabencana.id/reports?disaster=${disaster}&timeperiod=604800&geoformat=geojson`;

const DATA = resolve(process.cwd(), 'public/data');
const LIVE = resolve(DATA, 'live.json');
const LOG = resolve(DATA, 'fetch-log.jsonl');
const DIGEST = resolve(DATA, 'digest.json');
const ALERTS = resolve(DATA, 'alerts.xml');
const TREND = resolve(DATA, 'trend.jsonl');
const REGIONS = resolve(DATA, 'regions.json');

const TIMEOUT_MS = 30_000;
const RETRIES = 2;

async function fetchText(url: string, headers?: Record<string, string>): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (err) {
      if (attempt >= RETRIES) throw err;
      await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt));
    }
  }
}

async function loadPrevLive(): Promise<LiveData | null> {
  const tryParse = (text: string): LiveData | null => {
    try {
      const j = JSON.parse(text);
      return j?.version === 1 && Array.isArray(j?.sources) ? (j as LiveData) : null;
    } catch {
      return null;
    }
  };
  const url = process.env.PREVIOUS_LIVE_URL;
  if (url) {
    try {
      console.log(`memuat snapshot sebelumnya dari ${url} …`);
      const fromUrl = tryParse(await fetchText(url));
      if (fromUrl) return fromUrl;
      console.log('snapshot sebelumnya dari URL tidak valid, mencoba berkas lokal …');
    } catch (err) {
      console.log(`snapshot sebelumnya tidak bisa diambil (${String(err)}), mencoba berkas lokal …`);
    }
  }
  try {
    if (existsSync(LIVE)) return tryParse(readFileSync(LIVE, 'utf8'));
  } catch {
    /* fall through */
  }
  return null;
}

async function loadExistingLines(localPath: string, remoteUrl?: string): Promise<string[]> {
  try {
    if (existsSync(localPath)) {
      return readFileSync(localPath, 'utf8').split('\n').filter((l) => l.trim());
    }
  } catch {
    /* fall through */
  }
  if (remoteUrl) {
    try {
      const text = await fetchText(remoteUrl);
      return text.split('\n').filter((l) => l.trim());
    } catch {
      /* ignore missing remote seed */
    }
  }
  return [];
}

interface OpenMeteoLoc {
  daily?: {
    time?: string[];
    precipitation_sum?: (number | null)[];
    temperature_2m_max?: (number | null)[];
    relative_humidity_2m_min?: (number | null)[];
    wind_speed_10m_max?: (number | null)[];
    et0_fao_evapotranspiration?: (number | null)[];
    vapour_pressure_deficit_max?: (number | null)[];
  };
}

interface SourceResult {
  record: SourceRecord;
  hotspots: Hotspot[];
  weatherByCell?: Map<string, CellWeather>;
}

async function fetchNasaPowerFallback(
  regions: RegionsFile['regions'],
  nowMs: number,
  generatedAt: string,
): Promise<{ record: SourceRecord; weatherByCell: Map<string, CellWeather> } | null> {
  const end = new Date(nowMs).toISOString().slice(0, 10).replace(/-/g, '');
  // Fetch 65 days so a 2–4 day NASA POWER NRT lag still leaves a full 60-day KBDI warm-up.
  const start = new Date(nowMs - 65 * 86_400_000).toISOString().slice(0, 10).replace(/-/g, '');
  const byRegion = new Map<RegionId, CellWeather>();
  let sampleUrl = nasaPowerUrl(REGION_META.kalteng.center[0], REGION_META.kalteng.center[1], start, end);

  const settled = await Promise.all(
    regions.map(async (r) => {
      const meta = REGION_META[r.id];
      const url = nasaPowerUrl(meta.center[0], meta.center[1], start, end);
      if (r.id === regions[0]?.id) sampleUrl = url;
      try {
        const text = await fetchText(url);
        return { id: r.id, weather: parseNasaPowerWeather(JSON.parse(text)) };
      } catch (err) {
        return { id: r.id, error: String(err) };
      }
    }),
  );

  for (const item of settled) {
    if ('weather' in item && item.weather) byRegion.set(item.id, item.weather);
  }
  if (byRegion.size === 0) return null;

  const weatherByCell = new Map<string, CellWeather>();
  for (const r of regions) {
    const rw = byRegion.get(r.id) ?? missingWeather();
    for (const c of r.cells) weatherByCell.set(c.id, rw);
  }
  return {
    weatherByCell,
    record: {
      id: NASA_POWER.id,
      name: NASA_POWER.name,
      url: sampleUrl,
      status: 'ok',
      fetchedAt: generatedAt,
      attemptedAt: generatedAt,
      rows: byRegion.size,
      note: `Cadangan tingkat provinsi saat Open-Meteo gagal (${byRegion.size}/${regions.length} provinsi).`,
    },
  };
}

async function fetchBmkgAll(
  regions: RegionsFile['regions'],
  nowMs: number,
  generatedAt: string,
  prev: LiveData | null,
): Promise<{ record: SourceRecord; byRegion: Map<RegionId, BmkgComparison> }> {
  const byRegion = new Map<RegionId, BmkgComparison>();
  const errors: string[] = [];

  await Promise.all(
    regions.map(async (r) => {
      const meta = REGION_META[r.id];
      try {
        const text = await fetchText(BMKG_URL(meta.bmkgAdm4), { 'User-Agent': 'Bara-Karhutla/1.0' });
        byRegion.set(r.id, parseBmkgForecast(JSON.parse(text), meta.bmkgAdm4, nowMs));
      } catch (err) {
        errors.push(`${r.id}: ${String(err)}`);
      }
    }),
  );

  const sampleUrl = BMKG_URL(REGION_META[regions[0]?.id ?? 'kalteng'].bmkgAdm4);
  if (byRegion.size > 0) {
    return {
      byRegion,
      record: {
        id: BMKG.id,
        name: BMKG.name,
        url: sampleUrl,
        status: 'ok',
        fetchedAt: generatedAt,
        attemptedAt: generatedAt,
        rows: byRegion.size,
        note: `${byRegion.size}/${regions.length} ibu kota provinsi`,
        warning: errors.length > 0 ? `${errors.length} stasiun gagal: ${errors[0]}` : undefined,
      },
    };
  }

  const prevRec = prev?.sources.find((s) => s.id === BMKG.id);
  const prevMap = new Map<RegionId, BmkgComparison>();
  for (const r of prev?.regions ?? []) if (r.bmkg) prevMap.set(r.id, r.bmkg);
  if (prevRec && prevRec.status !== 'failed' && prevMap.size > 0) {
    return {
      byRegion: prevMap,
      record: {
        id: BMKG.id,
        name: BMKG.name,
        url: sampleUrl,
        status: 'stale',
        fetchedAt: prevRec.fetchedAt,
        attemptedAt: generatedAt,
        rows: prevMap.size,
        error: `pengambilan gagal (${errors[0] ?? 'unknown'}), memakai snapshot sebelumnya`,
      },
    };
  }
  return {
    byRegion,
    record: {
      id: BMKG.id,
      name: BMKG.name,
      url: sampleUrl,
      status: 'failed',
      fetchedAt: null,
      attemptedAt: generatedAt,
      rows: null,
      error: errors[0] ?? 'semua stasiun BMKG gagal',
    },
  };
}

async function fetchSiPongiAll(
  generatedAt: string,
  prev: LiveData | null,
): Promise<{ record: SourceRecord; byRegion: Map<RegionId, SiPongiComparison> }> {
  try {
    const text = await fetchText(SIPONGI_LUAS_URL, { Accept: 'application/json' });
    const byRegion = parseSiPongiLuas(JSON.parse(text));
    return {
      byRegion,
      record: {
        id: SIPONGI.id,
        name: SIPONGI.name,
        url: SIPONGI_LUAS_URL,
        status: byRegion.size > 0 ? 'ok' : 'empty',
        fetchedAt: generatedAt,
        attemptedAt: generatedAt,
        rows: byRegion.size,
        note: 'Luas indikatif terbakar resmi (bukan sinyal skor)',
      },
    };
  } catch (err) {
    const prevRec = prev?.sources.find((s) => s.id === SIPONGI.id);
    const prevMap = new Map<RegionId, SiPongiComparison>();
    for (const r of prev?.regions ?? []) if (r.sipongi) prevMap.set(r.id, r.sipongi);
    if (prevRec && prevRec.status !== 'failed' && prevMap.size > 0) {
      return {
        byRegion: prevMap,
        record: {
          id: SIPONGI.id,
          name: SIPONGI.name,
          url: SIPONGI_LUAS_URL,
          status: 'stale',
          fetchedAt: prevRec.fetchedAt,
          attemptedAt: generatedAt,
          rows: prevMap.size,
          error: `pengambilan gagal (${String(err)}), memakai snapshot sebelumnya`,
        },
      };
    }
    return {
      byRegion: new Map(),
      record: {
        id: SIPONGI.id,
        name: SIPONGI.name,
        url: SIPONGI_LUAS_URL,
        status: 'failed',
        fetchedAt: null,
        attemptedAt: generatedAt,
        rows: null,
        error: String(err),
      },
    };
  }
}

async function fetchPetaBencanaAll(
  regions: RegionsFile['regions'],
  generatedAt: string,
  prev: LiveData | null,
): Promise<{ record: SourceRecord; reports: CitizenReport[] }> {
  const url = PETABENCANA_URL('fire');
  try {
    const [fireJson, hazeJson] = await Promise.all([
      fetchText(PETABENCANA_URL('fire')).then((t) => JSON.parse(t)),
      fetchText(PETABENCANA_URL('haze')).then((t) => JSON.parse(t)),
    ]);
    const reports = [
      ...parsePetaBencanaReports(fireJson, 'fire', regions),
      ...parsePetaBencanaReports(hazeJson, 'haze', regions),
    ];
    return {
      reports,
      record: {
        id: PETABENCANA.id,
        name: PETABENCANA.name,
        url,
        status: reports.length > 0 ? 'ok' : 'empty',
        fetchedAt: generatedAt,
        attemptedAt: generatedAt,
        rows: reports.length,
        note: 'Laporan api & kabut asap 7 hari (konfirmasi warga)',
      },
    };
  } catch (err) {
    const prevRec = prev?.sources.find((s) => s.id === PETABENCANA.id);
    if (prevRec && prevRec.status !== 'failed' && Array.isArray(prev?.reports)) {
      return {
        reports: prev.reports,
        record: {
          id: PETABENCANA.id,
          name: PETABENCANA.name,
          url,
          status: 'stale',
          fetchedAt: prevRec.fetchedAt,
          attemptedAt: generatedAt,
          rows: prev.reports.length,
          error: `pengambilan gagal (${String(err)}), memakai snapshot sebelumnya`,
        },
      };
    }
    return {
      reports: [],
      record: {
        id: PETABENCANA.id,
        name: PETABENCANA.name,
        url,
        status: 'failed',
        fetchedAt: null,
        attemptedAt: generatedAt,
        rows: null,
        error: String(err),
      },
    };
  }
}

async function main(): Promise<void> {
  const generatedAt = new Date().toISOString();
  const nowMs = Date.parse(generatedAt);

  const regionsFile: RegionsFile = JSON.parse(readFileSync(REGIONS, 'utf8'));
  const allCells = regionsFile.regions.flatMap((r) => r.cells);

  const results: SourceResult[] = [];
  const prev = await loadPrevLive();
  const prevRec = (id: string): SourceRecord | null => prev?.sources.find((s) => s.id === id) ?? null;

  const firmsBase = process.env.FIRMS_BASE_OVERRIDE?.replace(/\/$/, '') || FIRMS_DEFAULT;

  for (const src of FIRMS_SOURCES) {
    const url = `${firmsBase}/${src.path}`;
    const base = { id: src.id, name: src.name, url, attemptedAt: generatedAt };
    try {
      const text = await fetchText(url);
      const hotspots = parseFirmsCsv(text, src.id).map(roundHotspot);
      const hasRows = text.split(/\r?\n/).filter((l) => l.trim()).length > 1;
      results.push({
        hotspots,
        record: {
          ...base,
          status: hasRows ? 'ok' : 'empty',
          fetchedAt: generatedAt,
          rows: hotspots.length,
          warning: suddenDropWarning(prevRec(src.id)?.rows ?? null, prevRec(src.id)?.status ?? '', hotspots.length) ?? undefined,
        },
      });
    } catch (err) {
      const reused = reusePrevLive(prev, src.id);
      if (reused.record) {
        results.push({
          hotspots: reused.hotspots.map(roundHotspot),
          record: {
            ...base,
            status: 'stale',
            fetchedAt: reused.record.fetchedAt,
            rows: reused.hotspots.length,
            error: `pengambilan gagal (${String(err)}), memakai snapshot sebelumnya`,
          },
        });
      } else {
        results.push({
          hotspots: [],
          record: { ...base, status: 'failed', fetchedAt: null, rows: null, error: String(err) },
        });
      }
    }
  }

  // Open-Meteo (primary 60-day fire weather) with NASA POWER 7-province fallback.
  const omBase = process.env.OPEN_METEO_BASE_OVERRIDE?.replace(/\/$/, '') || OPEN_METEO_BASE;
  const urls = openMeteoUrls(
    allCells.map((c) => c.center),
    100,
    omBase,
  );
  let weatherByCell = new Map<string, CellWeather>();
  const forecastByCell = new Map<string, ForecastDay[]>();
  try {
    if (urls.length === 0) throw new Error('tidak ada sel dalam regions.json');
    const todayJakarta = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(nowMs);
    const texts = await Promise.all(urls.map((u) => fetchText(u)));
    const parsed = texts.flatMap((text) => {
      const j = JSON.parse(text);
      return Array.isArray(j) ? j : [j];
    }) as OpenMeteoLoc[];
    if (parsed.length < allCells.length) {
      throw new Error(`Open-Meteo mengembalikan ${parsed.length} dari ${allCells.length} lokasi`);
    }
    for (let i = 0; i < allCells.length; i++) {
      const d = parsed[i]?.daily;
      if (
        !Array.isArray(d?.time) ||
        d.time.length === 0 ||
        !Array.isArray(d.precipitation_sum) ||
        d.precipitation_sum.length === 0
      ) {
        throw new Error(`Open-Meteo tidak menyertakan deret harian pada sel ${allCells[i]!.id}`);
      }
      const time = d.time;
      const precip = pickCompleteWindow(time, d.precipitation_sum, todayJakarta, 60);
      const tempMax = pickCompleteWindow(time, d.temperature_2m_max ?? [], todayJakarta, 60);
      const vpdMax = pickCompleteWindow(time, d.vapour_pressure_deficit_max ?? [], todayJakarta, 60);
      const w = reduceExtendedWeather({
        precip,
        tempMax,
        rhMin: pickCompleteWindow(time, d.relative_humidity_2m_min ?? [], todayJakarta, 60),
        windMax: pickCompleteWindow(time, d.wind_speed_10m_max ?? [], todayJakarta, 60),
        et0: pickCompleteWindow(time, d.et0_fao_evapotranspiration ?? [], todayJakarta, 60),
        vpdMax,
      });
      weatherByCell.set(allCells[i]!.id, w);

      const fcPrecip = pickForecastWindow(time, d.precipitation_sum, todayJakarta, 7);
      const fcTemp = pickForecastWindow(time, d.temperature_2m_max ?? [], todayJakarta, 7);
      const fcVpd = pickForecastWindow(time, d.vapour_pressure_deficit_max ?? [], todayJakarta, 7);
      if (fcPrecip.dates.length > 0) {
        forecastByCell.set(
          allCells[i]!.id,
          projectCellForecast7d({
            lastKbdi: w.kbdi,
            lastPfvi: w.pfvi,
            recentPrecip30: precip.slice(-30),
            recentPrecip60: precip,
            recentTempMax60: tempMax,
            recentVpd7: vpdMax.slice(-7),
            peatFraction: allCells[i]!.peatFraction ?? null,
            forecastDates: fcPrecip.dates,
            forecastPrecip: fcPrecip.values,
            forecastTempMax: fcTemp.values,
            forecastVpdMax: fcVpd.values,
          }),
        );
      }
    }
    results.push({
      hotspots: [],
      weatherByCell,
      record: {
        id: OPEN_METEO.id,
        name: OPEN_METEO.name,
        url: urls[0]!,
        status: 'ok',
        fetchedAt: generatedAt,
        attemptedAt: generatedAt,
        rows: weatherByCell.size,
        note: urls.length > 1 ? `${urls.length} batch URL per 100 sel` : undefined,
      },
    });
  } catch (err) {
    const fallback = await fetchNasaPowerFallback(regionsFile.regions, nowMs, generatedAt);
    if (fallback) {
      weatherByCell = fallback.weatherByCell;
      results.push({
        hotspots: [],
        record: {
          id: OPEN_METEO.id,
          name: OPEN_METEO.name,
          url: urls[0] ?? omBase,
          status: 'failed',
          fetchedAt: prevRec(OPEN_METEO.id)?.fetchedAt ?? null,
          attemptedAt: generatedAt,
          rows: null,
          error: `pengambilan gagal (${String(err)}), beralih ke cadangan NASA POWER`,
        },
      });
      results.push({ hotspots: [], weatherByCell, record: fallback.record });
    } else {
      const reusedOm = reusePrevLive(prev, OPEN_METEO.id);
      const reusedPower = reusePrevLive(prev, NASA_POWER.id);
      const omRec = reusedOm.record && reusedOm.record.fetchedAt !== null && reusedOm.record.status !== 'failed' ? reusedOm.record : null;
      const pwrRec = reusedPower.record && reusedPower.record.fetchedAt !== null && reusedPower.record.status !== 'failed' ? reusedPower.record : null;
      const preferPower =
        pwrRec !== null &&
        (omRec === null || Date.parse(pwrRec.fetchedAt!) >= Date.parse(omRec.fetchedAt!));

      if (preferPower && pwrRec && reusedPower.weatherByCell.size > 0) {
        weatherByCell = reusedPower.weatherByCell;
        results.push({
          hotspots: [],
          record: {
            id: OPEN_METEO.id,
            name: OPEN_METEO.name,
            url: urls[0] ?? omBase,
            status: 'failed',
            fetchedAt: prevRec(OPEN_METEO.id)?.fetchedAt ?? null,
            attemptedAt: generatedAt,
            rows: null,
            error: `pengambilan gagal (${String(err)}), cadangan NASA POWER terbaru juga gagal`,
          },
        });
        results.push({
          hotspots: [],
          weatherByCell,
          record: {
            id: NASA_POWER.id,
            name: NASA_POWER.name,
            url: pwrRec.url,
            status: 'stale',
            fetchedAt: pwrRec.fetchedAt,
            attemptedAt: generatedAt,
            rows: pwrRec.rows ?? reusedPower.weatherByCell.size,
            error: 'pengambilan gagal, memakai snapshot NASA POWER sebelumnya',
          },
        });
      } else if (omRec && reusedOm.weatherByCell.size > 0) {
        weatherByCell = reusedOm.weatherByCell;
        results.push({
          hotspots: [],
          weatherByCell,
          record: {
            id: OPEN_METEO.id,
            name: OPEN_METEO.name,
            url: urls[0] ?? omBase,
            status: 'stale',
            fetchedAt: omRec.fetchedAt,
            attemptedAt: generatedAt,
            rows: reusedOm.weatherByCell.size,
            error: `pengambilan gagal (${String(err)}), memakai snapshot sebelumnya`,
          },
        });
      } else {
        for (const c of allCells) weatherByCell.set(c.id, missingWeather());
        results.push({
          hotspots: [],
          weatherByCell,
          record: {
            id: OPEN_METEO.id,
            name: OPEN_METEO.name,
            url: urls[0] ?? omBase,
            status: 'failed',
            fetchedAt: null,
            attemptedAt: generatedAt,
            rows: null,
            error: String(err),
          },
        });
      }
    }
  }

  // Comparative sources run in parallel; failures never affect score computation.
  const [bmkgRes, sipongiRes, petaRes] = await Promise.all([
    fetchBmkgAll(regionsFile.regions, nowMs, generatedAt, prev),
    fetchSiPongiAll(generatedAt, prev),
    fetchPetaBencanaAll(regionsFile.regions, generatedAt, prev),
  ]);
  results.push(
    { hotspots: [], record: bmkgRes.record },
    { hotspots: [], record: sipongiRes.record },
    { hotspots: [], record: petaRes.record },
  );

  const hotspots: Hotspot[] = results.flatMap((r) => r.hotspots);
  const countsByCell = assignHotspotsToCells(hotspots, allCells, nowMs);
  const allRecords = results.map((r) => r.record);
  const stale = anyScoringSourceStale(allRecords);
  const usable = signalFreshness(allRecords, nowMs);
  if (!usable.hotspots) console.log('data titik panas terlalu lama atau tidak ada: sinyal titik panas dihitung hilang');
  if (!usable.weather) console.log('data cuaca terlalu lama atau tidak ada: sinyal cuaca dihitung hilang');

  const cells: CellRisk[] = [];
  for (const region of regionsFile.regions) {
    for (const cell of region.cells) {
      const found = countsByCell.get(cell.id) ?? { hotspots24h: 0, hotspots7d: 0 };
      const counts = usable.hotspots ? found : { hotspots24h: null, hotspots7d: null };
      const weather = usable.weather ? (weatherByCell.get(cell.id) ?? missingWeather()) : missingWeather();
      const peatFraction = cell.peatFraction ?? null;
      const scored = scoreCell({
        hotspots24h: counts.hotspots24h,
        kbdi: weather.kbdi ?? null,
        dryDays: weather.dryDays,
        rain30: weather.rain30,
        vpdMax7d: weather.vpdMax7d ?? null,
        peatFraction,
        anySourceStale: stale,
      });
      cells.push({
        id: cell.id,
        regionId: region.id,
        bbox: cell.bbox,
        hotspots24h: counts.hotspots24h,
        hotspots7d: counts.hotspots7d,
        weather,
        peatFraction,
        ...scored,
      });
    }
  }

  const petaHealthy = petaRes.record.status !== 'failed';
  const regions: RegionSummary[] = regionsFile.regions.map((r) => {
    const base = summarizeRegion(cells.filter((c) => c.regionId === r.id));
    const citizenReports7d = petaHealthy ? petaRes.reports.filter((rep) => rep.regionId === r.id).length : null;
    const cellForecasts = usable.weather
      ? r.cells.map((c) => forecastByCell.get(c.id)).filter((f): f is ForecastDay[] => !!f && f.length > 0)
      : [];
    const forecast7d = summarizeRegionForecast7d(cellForecasts);
    return {
      id: r.id as RegionId,
      name: r.name,
      ...base,
      bmkg: bmkgRes.byRegion.get(r.id) ?? null,
      sipongi: sipongiRes.byRegion.get(r.id) ?? null,
      citizenReports7d,
      ...(forecast7d.length > 0 ? { forecast7d } : {}),
    };
  });

  const live: LiveData = {
    version: 1,
    modelVersion: 'v1',
    generatedAt,
    sources: allRecords,
    hotspots,
    cells,
    regions,
    reports: petaRes.reports,
  };
  writeFileSync(LIVE, JSON.stringify(live));

  const siteUrl = process.env.SITE_URL || 'https://katsugtgz.github.io/bara-karhutla/';
  writeFileSync(DIGEST, JSON.stringify(buildDigest(live, siteUrl)));
  writeFileSync(ALERTS, buildAlertsAtomXml(live, siteUrl));

  // fetch-log.jsonl: last 500 lines
  const logLine = JSON.stringify({
    generatedAt,
    sources: allRecords.map((rec) => ({ id: rec.id, status: rec.status, rows: rec.rows, warning: rec.warning })),
  });
  let logLines = await loadExistingLines(LOG);
  if (logLines.length === 0 && prev) {
    logLines = [
      JSON.stringify({
        generatedAt: prev.generatedAt,
        sources: prev.sources.map((s) => ({ id: s.id, status: s.status, rows: s.rows })),
      }),
    ];
  }
  logLines.push(logLine);
  writeFileSync(LOG, logLines.slice(-500).join('\n') + '\n');

  // trend.jsonl: last 240 lines (~30 days of 3h snapshots)
  const trendLines = await loadExistingLines(TREND, process.env.PREVIOUS_TREND_URL);
  trendLines.push(
    JSON.stringify({
      generatedAt,
      regions: regions.map((r) => ({
        id: r.id,
        score: r.score,
        cls: r.cls,
        hotspots24h: r.hotspots24h,
        kbdi: r.medianKbdi ?? null,
        pfvi: r.medianPfvi ?? null,
      })),
    }),
  );
  writeFileSync(TREND, trendLines.slice(-240).join('\n') + '\n');

  const fmt = (n: number) => new Intl.NumberFormat('id-ID').format(n);
  for (const rec of allRecords) {
    const rows = rec.rows === null ? 'jumlah tidak diketahui' : `${fmt(rec.rows)} baris`;
    console.log(
      `${rec.name}: ${rec.status} (${rows})${rec.error ? ` — ${rec.error}` : ''}${rec.warning ? ` — PERINGATAN: ${rec.warning}` : ''}`,
    );
  }
  for (const r of regions) {
    const skor =
      r.score === null
        ? 'tidak bisa dihitung'
        : `${Math.round(r.score)} (${r.cls}), rentang ${Math.round(r.range![0])}–${Math.round(r.range![1])}, keyakinan ${r.confidence}`;
    console.log(
      `${r.name}: skor ${skor}, ${r.hotspots24h === null ? 'tidak diketahui' : fmt(r.hotspots24h)} titik panas 24 jam, KBDI ${r.medianKbdi ?? 't/a'}, PFVI ${r.medianPfvi ?? 't/a'}`,
    );
  }
  console.log(`total: ${fmt(hotspots.length)} titik panas, ${fmt(cells.length)} sel, ${petaRes.reports.length} laporan → ${LIVE}`);
}

main().catch((err) => {
  console.error('kesalahan program (pipeline):', err);
  process.exit(1);
});
