/**
 * Lightweight real-browser E2E smoke test using playwright-core + system Chrome/Edge.
 * Serves built `dist/` over localhost:4174, intercepts missing live/trend artifacts on clean
 * CI checkouts with a deterministic fixture based on public/data/regions.json, and asserts
 * /, /metode/, and /kisah/ render cleanly with zero uncaught page errors.
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import type { RegionsFile } from '../src/lib/types.ts';

const PORT = 4174;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const DIST_INDEX = resolve(process.cwd(), 'dist/index.html');
const REGIONS_PATH = resolve(process.cwd(), 'public/data/regions.json');

function resolveFromPath(commands: string[]): string | null {
  const pathEnv = process.env.PATH ?? '';
  const dirs = pathEnv.split(delimiter).filter(Boolean);
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', ''] : [''];
  for (const dir of dirs) {
    for (const cmd of commands) {
      for (const ext of exts) {
        const candidate = join(dir, `${cmd}${ext}`);
        if (existsSync(candidate)) return candidate;
      }
    }
  }
  return null;
}

function resolveBrowserExecutable(): string {
  const candidates = [
    process.env.CHROME_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter((c): c is string => Boolean(c));

  for (const path of candidates) {
    if (existsSync(path)) return path;
  }
  const fromPath = resolveFromPath(['google-chrome', 'chromium', 'chromium-browser', 'msedge', 'chrome']);
  if (fromPath) return fromPath;
  throw new Error(`Browser Chrome/Edge tidak ditemukan di PATH atau lokasi standar: ${candidates.join(', ')}`);
}

function buildOfflineFixtures() {
  const regionsFile = JSON.parse(readFileSync(REGIONS_PATH, 'utf8')) as RegionsFile;
  const generatedAt = '2026-12-04T03:00:00.000Z';
  const liveFixture = {
    version: 1,
    modelVersion: 'v1',
    generatedAt,
    sources: [
      { id: 'firms-viirs-noaa20', name: 'NASA FIRMS VIIRS NOAA-20 (NRT)', url: 'https://firms.modaps.eosdis.nasa.gov/', status: 'ok', fetchedAt: generatedAt, attemptedAt: generatedAt, rows: 12 },
      { id: 'open-meteo', name: 'Open-Meteo forecast API', url: 'https://open-meteo.com/', status: 'ok', fetchedAt: generatedAt, attemptedAt: generatedAt, rows: 250 },
    ],
    hotspots: [],
    cells: regionsFile.regions.flatMap((r) => {
      const c = r.cells[0]!;
      return [
        {
          id: c.id,
          regionId: r.id,
          bbox: c.bbox,
          hotspots24h: 2,
          hotspots7d: 5,
          weather: {
            rain30: 120,
            dryDays: 3,
            daily: Array(30).fill(4),
            kbdi: 180,
            pfvi: 68,
            vpdMax7d: 1.4,
            tempMax7d: 32.5,
            rhMin7d: 58,
            windMax7d: 12,
            et0Sum30: 110,
          },
          peatFraction: c.peatFraction ?? 0.3,
          score: 32,
          preFireScore: 30,
          range: [27, 37],
          cls: 'sedang',
          confidence: 'tinggi',
          missing: [],
        },
      ];
    }),
    regions: regionsFile.regions.map((r, i) => ({
      id: r.id,
      name: r.name,
      score: 20 + i * 4,
      preFireScore: 18 + i * 4,
      range: [15 + i * 4, 25 + i * 4],
      cls: i > 3 ? 'sedang' : 'rendah',
      confidence: 'tinggi',
      hotspots24h: i + 1,
      hotspots7d: (i + 1) * 3,
      medianDryDays: 3,
      medianRain30: 120,
      medianKbdi: 140 + i * 20,
      medianPfvi: 40 + i * 15,
      medianVpdMax7d: 1.4,
      meanPeatFraction: 0.3,
      medianDaily30: Array(30).fill(4),
      forecast7d: [
        { date: '2026-12-05', rainMm: 2.5, tempMaxC: 32.5, kbdi: 145, pfvi: 44, preFireScore: 28 },
        { date: '2026-12-06', rainMm: 0.0, tempMaxC: 33.2, kbdi: 162, pfvi: 55, preFireScore: 34 },
      ],
    })),
    reports: [],
  };

  const trendFixture = ['2026-12-02T03:00:00Z', '2026-12-03T03:00:00Z', '2026-12-04T03:00:00Z']
    .map((ts, idx) =>
      JSON.stringify({
        generatedAt: ts,
        regions: regionsFile.regions.map((r, rIdx) => ({
          id: r.id,
          score: 18 + idx * 4 + rIdx,
          cls: 'rendah',
          hotspots24h: idx + 1,
          kbdi: 120 + idx * 15,
          pfvi: 35 + idx * 10,
        })),
      }),
    )
    .join('\n');

  return { liveJson: JSON.stringify(liveFixture), trendText: trendFixture };
}

async function waitForServer(url: string, timeoutMs = 15_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      /* retry until ready */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Vite preview timeout di ${url}`);
}

async function assertTextIncludes(page: import('playwright-core').Page, expected: string[]) {
  const text = await page.locator('body').innerText();
  for (const needle of expected) {
    if (!text.includes(needle)) {
      throw new Error(`Teks wajib tidak ditemukan di ${page.url()}: "${needle}"`);
    }
  }
}

async function main() {
  if (!existsSync(DIST_INDEX)) {
    throw new Error('dist/index.html belum ada; jalankan `npm run build` sebelum `npm run test:e2e`.');
  }

  const executablePath = resolveBrowserExecutable();
  const viteBin = resolve(process.cwd(), 'node_modules/vite/bin/vite.js');
  const server = spawn(process.execPath, [viteBin, 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], {
    stdio: 'ignore',
  });

  try {
    await waitForServer(BASE_URL);
    const { liveJson, trendText } = buildOfflineFixtures();
    const hasDistLive = existsSync(resolve(process.cwd(), 'dist/data/live.json'));
    const hasDistTrend = existsSync(resolve(process.cwd(), 'dist/data/trend.jsonl'));
    const hasDistLog = existsSync(resolve(process.cwd(), 'dist/data/fetch-log.jsonl'));
    const browser = await chromium.launch({
      executablePath,
      headless: true,
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });

    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
      const pageErrors: string[] = [];
      page.on('pageerror', (err) => pageErrors.push(err.message));

      // Offline-CI fallback when dist/data lacks live artifacts (or on 404 / HTML SPA fallback)
      await page.route('**/data/**', async (route) => {
        const reqUrl = route.request().url();
        if (!hasDistLive && reqUrl.endsWith('/live.json')) {
          await route.fulfill({ status: 200, contentType: 'application/json', body: liveJson });
          return;
        }
        if (!hasDistTrend && reqUrl.endsWith('/trend.jsonl')) {
          await route.fulfill({ status: 200, contentType: 'text/plain', body: trendText });
          return;
        }
        if (!hasDistLog && reqUrl.endsWith('/fetch-log.jsonl')) {
          await route.fulfill({ status: 200, contentType: 'text/plain', body: '' });
          return;
        }
        const res = await route.fetch();
        const ct = res.headers()['content-type'] ?? '';
        const isMissing = res.status() === 404 || ct.includes('text/html');
        if (isMissing && reqUrl.endsWith('/live.json')) {
          await route.fulfill({ status: 200, contentType: 'application/json', body: liveJson });
          return;
        }
        if (isMissing && reqUrl.endsWith('/trend.jsonl')) {
          await route.fulfill({ status: 200, contentType: 'text/plain', body: trendText });
          return;
        }
        if (isMissing && reqUrl.endsWith('/fetch-log.jsonl')) {
          await route.fulfill({ status: 200, contentType: 'text/plain', body: '' });
          return;
        }
        await route.fulfill({ response: res });
      });

      // 1. Pantau (/) — wait until regions.json & live.json finish hydrating
      await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('select.region-select option:nth-child(7)', { state: 'attached', timeout: 10_000 });
      await page.waitForSelector('text=Risiko kebakaran hari ini', { timeout: 10_000 });
      await page.waitForSelector('text=Ringkasan 7 provinsi', { timeout: 10_000 });
      const optCount = await page.locator('select.region-select option').count();
      if (optCount !== 7) throw new Error(`Diharapkan 7 provinsi di selector, terbaca ${optCount}`);
      await assertTextIncludes(page, [
        'Kerentanan gambut PFVI (adaptasi peatfr)',
        'Proyeksi 7 hari',
        'Ringkasan 7 provinsi',
        'Tren riwayat snapshot',
        'Dr. Adilan Widyawan Mahdiyasa',
      ]);

      await page.selectOption('select.region-select', 'riau');
      await page.waitForURL((u) => u.searchParams.get('wilayah') === 'riau', { timeout: 5_000 });

      // 2. Metode (/metode/) — wait until backtest.json finishes hydrating
      await page.goto(`${BASE_URL}/metode/`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('text=Hasil uji historis', { timeout: 10_000 });
      await page.waitForSelector('text=Luas SiPongi (ha)', { timeout: 10_000 });
      await assertTextIncludes(page, [
        'Apa yang dihitung (Model v1)',
        'Indeks kerentanan gambut PFVI (adaptasi peatfr)',
        'Luas SiPongi (ha)',
        'Kredit & atribusi',
        'Dr. Adilan Widyawan Mahdiyasa',
      ]);

      // 3. Kisah (/kisah/)
      await page.goto(`${BASE_URL}/kisah/`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('text=Dua dekade karhutla', { timeout: 10_000 });
      await assertTextIncludes(page, ['Dua dekade karhutla', '2015: puncak angka terverifikasi']);

      if (pageErrors.length > 0) {
        throw new Error(`Uncaught pageerror di browser E2E:\n${pageErrors.join('\n')}`);
      }
      console.log('E2E smoke passed: /, /metode/, /kisah/ (0 pageerrors, 7 provinces, PFVI, forecast7d, trend, credit)');
    } finally {
      await browser.close();
    }
  } finally {
    server.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
