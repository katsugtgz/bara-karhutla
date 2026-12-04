/**
 * Historical backtesting runner (2015, 2019, 2023) across Kalteng, Riau, and Sumsel.
 * Uses NASA FIRMS MODIS 6.1 yearly country archives + Open-Meteo ERA5 Historical Archive
 * + GFW Peatlands (from regions.json), caching raw downloads in .cache/.
 * Writes public/data/backtest.json.
 */
import { createHash } from 'node:crypto';
import { setDefaultResultOrder } from 'node:dns';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { setDefaultAutoSelectFamily } from 'node:net';
import { resolve } from 'node:path';

setDefaultResultOrder('ipv4first');
setDefaultAutoSelectFamily(false);
import {
  BACKTEST_CONFIG,
  aggregateBacktestMetrics,
  evaluateBacktestSeries,
  scoreBacktestProvinceDay,
  type BacktestDayInput,
  type ProvinceBacktestDay,
} from '../src/lib/backtest.ts';
import { computeKbdiSeries } from '../src/lib/fireweather.ts';
import { computeWeatherPfviSeries } from '../src/lib/peatfr.ts';
import { parseSiPongiLuas } from '../src/lib/comparative.ts';
import { parseFirmsCsv } from '../src/lib/firms.ts';
import { reduceWeather } from '../src/lib/live.ts';
import type { BacktestReport, BacktestYearBreakdown, RegionId, RegionsFile } from '../src/lib/types.ts';

const PILOT_REGIONS: RegionId[] = ['kalteng', 'riau', 'sumsel'];
const CACHE = resolve(process.cwd(), '.cache');
const REGIONS_PATH = resolve(process.cwd(), 'public/data/regions.json');
const OUT_PATH = resolve(process.cwd(), 'public/data/backtest.json');

const ARCHIVE_BASE = 'https://archive-api.open-meteo.com/v1/archive';
const SIPONGI_LUAS_URL =
  'https://opsroom.sipongidata.my.id/api/list/luas-kebakaran/provinsi?tahunAwal=2015&tahunAkhir=2026';
const MODIS_URL = (year: number) =>
  `https://firms.modaps.eosdis.nasa.gov/data/country/modis/${year}/modis_${year}_Indonesia.csv`;

async function loadSiPongiCached(): Promise<unknown | null> {
  const cached = resolve(CACHE, 'sipongi-luas.json');
  if (existsSync(cached) && statSync(cached).size > 0) {
    try {
      return JSON.parse(readFileSync(cached, 'utf8'));
    } catch {
      /* ignore corrupt cache */
    }
  }
  try {
    console.log('fetching SiPongi luas kebakaran 2015–2026 …');
    const text = await fetchTextWithRetry(SIPONGI_LUAS_URL, 30_000, 1);
    const parsed = JSON.parse(text);
    writeFileSync(cached, text);
    return parsed;
  } catch (err) {
    console.log(`SiPongi gagal diambil (${String(err)}), kolom luas terbakar resmi ditandai null.`);
    return null;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fetchTextWithRetry(url: string, timeoutMs = 90_000, retries = 3): Promise<string> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (err) {
      lastErr = err;
      if (attempt < retries) await sleep(2000 * 2 ** attempt);
    }
  }
  throw lastErr;
}

async function loadModisYear(year: number): Promise<string> {
  const cached = resolve(CACHE, `modis_${year}_Indonesia.csv`);
  if (existsSync(cached) && statSync(cached).size > 0) {
    return readFileSync(cached, 'utf8');
  }
  console.log(`fetching MODIS ${year} …`);
  const text = await fetchTextWithRetry(MODIS_URL(year));
  writeFileSync(cached, text);
  return text;
}

interface ArchiveLoc {
  daily?: {
    time?: string[];
    precipitation_sum?: (number | null)[];
    temperature_2m_max?: (number | null)[];
    vapour_pressure_deficit_max?: (number | null)[];
  };
}

async function loadArchiveBatch(
  year: number,
  batchIdx: number,
  centers: [number, number][],
): Promise<ArchiveLoc[]> {
  const reqHash = createHash('sha256')
    .update(
      JSON.stringify({
        year,
        warmupStartMonthDay: BACKTEST_CONFIG.warmupStartMonthDay,
        endMonthDay: BACKTEST_CONFIG.endMonthDay,
        daily: 'precipitation_sum,temperature_2m_max,vapour_pressure_deficit_max',
        centers,
      }),
    )
    .digest('hex')
    .slice(0, 12);
  const cached = resolve(CACHE, `archive-${year}-b${batchIdx}-${reqHash}.json`);
  if (existsSync(cached) && statSync(cached).size > 0) {
    const j = JSON.parse(readFileSync(cached, 'utf8'));
    return Array.isArray(j) ? j : [j];
  }
  const url =
    `${ARCHIVE_BASE}?start_date=${year}-${BACKTEST_CONFIG.warmupStartMonthDay}` +
    `&end_date=${year}-${BACKTEST_CONFIG.endMonthDay}` +
    `&daily=precipitation_sum,temperature_2m_max,vapour_pressure_deficit_max` +
    `&timezone=Asia%2FJakarta` +
    `&latitude=${centers.map((c) => c[1]).join(',')}&longitude=${centers.map((c) => c[0]).join(',')}`;

  console.log(`fetching Open-Meteo archive ${year} batch ${batchIdx} (${centers.length} sel) …`);
  const text = await fetchTextWithRetry(url, 90_000, 3);
  const parsed = JSON.parse(text);
  if (parsed?.error) throw new Error(`Open-Meteo archive error: ${parsed.reason ?? JSON.stringify(parsed)}`);
  writeFileSync(cached, text);
  await sleep(600);
  return Array.isArray(parsed) ? parsed : [parsed];
}

async function main() {
  mkdirSync(CACHE, { recursive: true });
  const regionsFile = JSON.parse(readFileSync(REGIONS_PATH, 'utf8')) as RegionsFile;
  const targetRegions = regionsFile.regions.filter((r) => PILOT_REGIONS.includes(r.id));
  const allCells = targetRegions.flatMap((r) => r.cells);
  const sipongiJson = await loadSiPongiCached();

  const batches: { start: number; centers: [number, number][] }[] = [];
  const BATCH_SIZE = 25;
  for (let i = 0; i < allCells.length; i += BATCH_SIZE) {
    batches.push({ start: i, centers: allCells.slice(i, i + BATCH_SIZE).map((c) => c.center) });
  }

  const allSeries: ProvinceBacktestDay[][] = [];
  const byYearRegion: BacktestYearBreakdown[] = [];

  for (const year of BACKTEST_CONFIG.years) {
    const csv = await loadModisYear(year);
    const hotspots = parseFirmsCsv(csv, 'firms-modis');

    // Map unique ~1 km locations (conf >= 30) to (cellId, WIB date).
    const cellDaySpots = new Map<string, Map<string, Set<string>>>();
    const evalStart = `${year}-${BACKTEST_CONFIG.startMonthDay}`;
    const evalEnd = `${year}-${BACKTEST_CONFIG.endMonthDay}`;

    for (const h of hotspots) {
      if (h.conf === 'l') continue;
      const ms = Date.parse(h.t);
      if (Number.isNaN(ms)) continue;
      const wibDate = new Date(ms + 7 * 3_600_000).toISOString().slice(0, 10);
      if (wibDate < evalStart || wibDate > evalEnd) continue;

      for (const c of allCells) {
        const [w, s, e, n] = c.bbox;
        if (h.lon < w || h.lon > e || h.lat < s || h.lat > n) continue;
        let byDate = cellDaySpots.get(c.id);
        if (!byDate) cellDaySpots.set(c.id, (byDate = new Map()));
        let spots = byDate.get(wibDate);
        if (!spots) byDate.set(wibDate, (spots = new Set()));
        spots.add(`${Math.round(h.lat * 100)}:${Math.round(h.lon * 100)}`);
        break;
      }
    }

    const weatherByCellId = new Map<
      string,
      {
        dates: string[];
        precip: (number | null)[];
        kbdi: (number | null)[];
        pfvi: (number | null)[];
        vpd: (number | null)[];
      }
    >();

    for (let bIdx = 0; bIdx < batches.length; bIdx++) {
      const batch = batches[bIdx]!;
      const locs = await loadArchiveBatch(year, bIdx, batch.centers);
      if (locs.length < batch.centers.length) {
        throw new Error(`Archive batch ${year}/${bIdx} mengembalikan ${locs.length} dari ${batch.centers.length}`);
      }
      for (let j = 0; j < batch.centers.length; j++) {
        const cell = allCells[batch.start + j]!;
        const daily = locs[j]?.daily;
        const dates = daily?.time ?? [];
        const precip = daily?.precipitation_sum ?? [];
        const tempMax = daily?.temperature_2m_max ?? [];
        const vpd = daily?.vapour_pressure_deficit_max ?? [];
        weatherByCellId.set(cell.id, {
          dates,
          precip,
          kbdi: computeKbdiSeries(precip, tempMax),
          pfvi: computeWeatherPfviSeries(precip, tempMax),
          vpd,
        });
      }
    }

    for (const region of targetRegions) {
      const firstCellW = weatherByCellId.get(region.cells[0]!.id)!;
      const dates = firstCellW.dates;
      const series: ProvinceBacktestDay[] = [];

      for (let idx = 0; idx < dates.length; idx++) {
        const date = dates[idx]!;
        if (date < evalStart || date > evalEnd) continue;

        let provHotspots = 0;
        const inputs: BacktestDayInput[] = region.cells.map((c) => {
          const hs = cellDaySpots.get(c.id)?.get(date)?.size ?? 0;
          provHotspots += hs;
          const cw = weatherByCellId.get(c.id)!;
          // Causal boundary: weather signals end yesterday (idx - 1).
          const p30 = cw.precip.slice(Math.max(0, idx - 30), idx);
          const { rain30, dryDays } = reduceWeather(p30);
          const kbdi = idx > 0 ? (cw.kbdi[idx - 1] ?? null) : null;
          const pfvi = idx > 0 ? (cw.pfvi[idx - 1] ?? null) : null;
          const vpdSlice = cw.vpd.slice(Math.max(0, idx - 7), idx).filter((v): v is number => v !== null);
          const vpdMax7d = vpdSlice.length >= 5 ? vpdSlice.reduce((s, v) => s + v, 0) / vpdSlice.length : null;
          return {
            hotspots24h: hs,
            dryDays,
            rain30,
            kbdi,
            pfvi,
            vpdMax7d,
            peatFraction: c.peatFraction ?? null,
          };
        });

        series.push({
          date,
          hotspots: provHotspots,
          models: scoreBacktestProvinceDay(inputs),
        });
      }

      const models = evaluateBacktestSeries(series, BACKTEST_CONFIG);
      const ref = models[0]!;
      let sipongiBurnedHa: number | null = null;
      if (sipongiJson) {
        try {
          sipongiBurnedHa = parseSiPongiLuas(sipongiJson, year).get(region.id)?.areaHa ?? null;
        } catch {
          sipongiBurnedHa = null;
        }
      }
      byYearRegion.push({
        year,
        regionId: region.id,
        regionName: region.name,
        fireDays: ref.fireDays,
        episodesTotal: ref.episodesTotal,
        sipongiBurnedHa,
        models,
      });
      allSeries.push(series);
    }
  }

  const overall = aggregateBacktestMetrics(allSeries, BACKTEST_CONFIG);
  const report: BacktestReport = {
    version: 1,
    generatedAt: new Date().toISOString(),
    config: {
      years: [...BACKTEST_CONFIG.years],
      startMonthDay: BACKTEST_CONFIG.startMonthDay,
      endMonthDay: BACKTEST_CONFIG.endMonthDay,
      warmupStartMonthDay: BACKTEST_CONFIG.warmupStartMonthDay,
      warningThreshold: BACKTEST_CONFIG.warningThreshold,
      majorFireDailyHotspots: BACKTEST_CONFIG.majorFireDailyHotspots,
      episodeQuietGapDays: BACKTEST_CONFIG.episodeQuietGapDays,
      leadWindowDays: BACKTEST_CONFIG.leadWindowDays,
      falseAlarmHorizonDays: BACKTEST_CONFIG.falseAlarmHorizonDays,
    },
    sources: [
      {
        name: 'NASA FIRMS MODIS C6.1 (arsip tahunan 2015, 2019, 2023)',
        url: 'https://firms.modaps.eosdis.nasa.gov/download/',
        note: 'Deteksi kepercayaan >= 30, lokasi unik ~1 km per sel per hari WIB. Proksi titik panas bukan area terbakar terverifikasi.',
      },
      {
        name: 'Open-Meteo Historical Weather API (ERA5)',
        url: 'https://open-meteo.com/en/docs/historical-weather-api',
        note: 'Hujan, suhu maksimum, dan VPD maksimum harian (1 Mei–15 November tiap tahun uji).',
      },
      {
        name: 'Global Forest Watch — Global Peatland Extent v20230315',
        url: 'https://data.globalforestwatch.org/',
        note: 'Fraksi tutupan gambut statis per sel 0,5°.',
      },
      {
        name: 'Paket peatfr (PFVI, lisensi MIT) — Dr. Adilan Widyawan Mahdiyasa (ITB) dkk.',
        url: 'https://github.com/mellygsln/peatfr',
        note: 'Mode cuaca tanpa tinggi muka air (WTF = 0; PFVI 0–300 diskalakan PFVI/3 agar kelas Tinggi ≥ 150 sejajar ambang peringatan ≥ 50).',
      },
      {
        name: 'SiPongi (Kementerian Kehutanan) — Luas indikatif terbakar provinsi',
        url: 'https://sipongi.gakkum.kehutanan.go.id/indikasi-luas-kebakaran',
        note: 'Konteks luas terbakar resmi (ha) tahunan per provinsi (2015, 2019, 2023) di rincian uji historis.',
      },
    ],
    overall,
    byYearRegion,
    note:
      'Episode kebakaran besar didefinisikan sebagai hari dengan >= 50 lokasi unik titik panas MODIS (kepercayaan >= 30) per provinsi setelah jeda tenang minimal 7 hari. Peringatan pada 7 hari terakhir jendela uji (right-censored) dan lead time episode yang menyentuh batas awal jendela tidak ikut dihitung karena keterbatasan observasi.',
  };

  writeFileSync(OUT_PATH, JSON.stringify(report));
  console.log(`\nwrote ${OUT_PATH} (${Math.round(statSync(OUT_PATH).size / 1024)} kB)\n`);
  console.log('=== Ringkasan Backtest 2015, 2019, 2023 (Kalteng, Riau, Sumsel) ===');
  for (const m of overall) {
    console.log(
      `${m.label.padEnd(40)} | ep ${m.episodesDetected}/${m.episodesTotal} | lead med=${m.medianLeadDays ?? '—'}h max=${m.maxLeadDays ?? '—'}h | recall=${m.fireDayRecallPct ?? '—'}% | FA=${m.falseAlarmRatePct ?? '—'}% (${m.falseAlarmDays}/${m.warningDays})`,
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
