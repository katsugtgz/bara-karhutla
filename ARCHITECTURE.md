# Bara — architecture and data contracts

Read DESIGN.md first. The product brief (Indonesian) is in docs/RENCANA.md.

## Stack (latest stable, pinned exact in package.json)

- Node 24+ LTS in CI (uses native TS type stripping for scripts: `node scripts/x.ts`)
- Vite 8, React 19.3, TypeScript (latest `typescript` on npm), `@vitejs/plugin-react`
- Multi-page app (no router): `index.html` (Pantau), `kisah/index.html` (Kisah),
  `metode/index.html` (Metode). Each page has its own entry in `src/pages/*/main.tsx`.
  Vite `base` comes from env `BASE_PATH` (default `/`); CI sets `/bara-karhutla/`.
- Plain modern CSS (no Tailwind): `src/styles/tokens.css`, `src/styles/base.css`,
  `@layer reset, tokens, base, components, pages;`, oklch allowed, container queries.
- Map: `maplibre-gl` v5+, basemap style `https://tiles.openfreemap.org/styles/positron`
  (dark mode: `.../styles/dark`), attribution kept.
- Story: `three`, `gsap` (ScrollTrigger), `lenis`.
- Tests: `vitest`. Lint: `oxlint`. React health: `react-doctor` in CI.
- Fonts: `@fontsource-variable/anybody`, `@fontsource-variable/atkinson-hyperlegible-next`.

## Directory layout

```
src/
  lib/risk.ts            pure risk scoring v1 + v0 (+ risk.test.ts)
  lib/fireweather.ts     KBDI (shared stepKbdi), Magnus-Tetens VPD, extended 60-day reduction (+ fireweather.test.ts)
  lib/peatfr.ts          MIT-licensed PFVI port (mellygsln/peatfr) + Nelder-Mead station calibrator (+ peatfr.test.ts)
  lib/forecast.ts        H+1..H+7 KBDI/PFVI/pre-fire projection + provincial p75 aggregation (+ forecast.test.ts)
  lib/trend.ts           trend.jsonl parser (+ trend.test.ts)
  lib/notifier.ts        cooldown alert selection, Telegram text & HMAC webhook signing (+ notifier.test.ts)
  lib/station.ts         SIPALAGA/station CSV importer with auto cm/m conversion (+ station.test.ts)
  lib/client-data.ts     shared browser data loaders for Pantau, Metode, and Kisah
  lib/peat.ts            pure PNG decoder + GFW peatland tile sampler (+ peat.test.ts)
  lib/backtest.ts        historical backtest evaluator (+ backtest.test.ts)
  lib/comparative.ts     BMKG, SiPongi, PetaBencana parsers (+ comparative.test.ts)
  lib/weather-fallback.ts NASA POWER daily fallback parser (+ weather-fallback.test.ts)
  lib/digest.ts          regional share text, digest JSON, Atom 1.0 alerts (+ digest.test.ts)
  lib/firms.ts           FIRMS CSV parse + Indonesia filter (+ firms.test.ts)
  lib/geo.ts             grid + point-in-polygon helpers (+ geo.test.ts)
  lib/time.ts            Indonesian relative time ("3 jam lalu"), WIB formatting
  lib/types.ts           shared types for every JSON contract below
  components/Sourced.tsx  value + popover with provenance
  components/SiteHeader.tsx
  pages/pantau/…  pages/kisah/…  pages/metode/…
  content/chronology.ts  story figures, each with source + verification status
mcp/
  server.ts              stdio MCP server entrypoint (stderr logs only)
  tools.ts               8 grounded MCP tools incl. bara_compute_peatfr_pfvi & bara_calibrate_station_csv (+ tools.test.ts)
  loader.ts, audit.ts    data loaders + JSONL audit log (.cache/mcp-audit.jsonl)
scripts/
  fetch-live.ts          run by CI every 3h → public/data/live.json + digest/alerts/trend
  notify-alerts.ts       optional Telegram/Webhook alert dispatcher with cooldown state
  build-regions.ts       one-off → public/data/regions.json + peat-cells.json (committed)
  build-history.ts       one-off → public/data/history.json + indonesia-land.json (committed)
  run-backtest.ts        one-off → public/data/backtest.json (+ SiPongi burned area context)
  e2e-smoke.ts           real-browser headless Chromium smoke test over dist/
public/data/*.json
```

## Data contracts (src/lib/types.ts must match exactly)

```ts
type SourceStatus = 'ok' | 'empty' | 'failed' | 'stale';

interface SourceRecord {
  id: string;               // 'firms-viirs-snpp' | 'firms-viirs-noaa20' | 'firms-viirs-noaa21' | 'firms-modis' | 'open-meteo'
  name: string;             // 'NASA FIRMS VIIRS S-NPP (NRT)'
  url: string;              // exact URL fetched
  status: SourceStatus;     // empty = fetched fine, zero rows; failed = request error; stale = failed, using previous snapshot
  fetchedAt: string | null; // ISO time of the last successful fetch
  attemptedAt: string;      // ISO time of this attempt
  rows: number | null;      // rows after Indonesia filter; null if unknown
  error?: string;
}

interface Hotspot {          // compact, one per detection
  lat: number; lon: number;
  t: string;                 // ISO UTC acquisition time from acq_date + acq_time
  sat: 'N' | 'N20' | 'N21' | 'Terra' | 'Aqua' | string;
  conf: 'l' | 'n' | 'h';     // VIIRS low/nominal/high; MODIS 0–29 l, 30–79 n, 80–100 h
  frp: number;               // MW
  src: string;               // SourceRecord.id
}

interface CellWeather {
  rain30: number | null;     // mm, sum of last 30 complete days
  dryDays: number | null;    // consecutive days ending yesterday with precip < 1 mm
  daily: (number | null)[];  // last 30 daily sums, oldest first (null preserves missing calendar slots)
  kbdi: number | null;       // 0–800 Keetch-Byram Drought Index (60-day warm-up, also via 65-day NASA POWER fallback)
  pfvi: number | null;       // 0–300 peatfr PFVI (weather-only mode without WT)
  vpdMax7d: number | null;   // kPa, 7-day mean daily max VPD (null under NASA POWER fallback without RH_MIN)
  tempMax7d: number | null;
  rhMin7d: number | null;
  windMax7d: number | null;
  et0Sum30: number | null;
}

interface CellRisk {
  id: string;                // `${regionId}:${row}:${col}`
  regionId: string;
  bbox: [number, number, number, number]; // [w, s, e, n]
  hotspots24h: number | null; // unique ~1 km (0.01°) locations with ≥1 non-low-confidence detection, last 24h; null = satellite data too old
  hotspots7d: number | null;  // unique (location, UTC date) pairs, last 7 days
  weather: CellWeather;
  peatFraction?: number | null; // 0–1 from GFW Global Peatland Extent v20230315
  score: number | null;      // 0–100
  preFireScore?: number | null; // 0–100 weather + peatland score without hotspots
  range: [number, number] | null;
  cls: 'rendah' | 'sedang' | 'tinggi' | 'sangat-tinggi' | null;
  confidence: 'tinggi' | 'sedang' | 'rendah';
  missing: string[];         // signal names that were unavailable
}

interface RegionSummary {
  id: 'kalteng' | 'riau' | 'sumsel' | 'jambi' | 'kalbar' | 'kalsel' | 'kaltim';
  name: string;
  score: number | null;      // 75th percentile of cell scores
  preFireScore?: number | null;
  range: [number, number] | null;
  cls: CellRisk['cls'];
  confidence: CellRisk['confidence'];
  hotspots24h: number | null; hotspots7d: number | null; // null if any cell is unknown
  medianDryDays: number | null; medianRain30: number | null;
  medianKbdi?: number | null; medianPfvi?: number | null; medianVpdMax7d?: number | null;
  meanPeatFraction?: number | null; medianDaily30?: (number | null)[];
  bmkg?: BmkgComparison | null; sipongi?: SiPongiComparison | null;
  citizenReports7d?: number | null;
  forecast7d?: ForecastDay[];
}

interface LiveData {
  version: 1;
  modelVersion?: 'v0' | 'v1';
  generatedAt: string;
  sources: SourceRecord[];
  hotspots: Hotspot[];       // Indonesia bbox, last 7 days (all confidences)
  cells: CellRisk[];
  regions: RegionSummary[];
  reports?: CitizenReport[];
}

interface RegionsFile {      // public/data/regions.json
  source: { name: string; url: string; license: string };
  regions: { id: RegionSummary['id']; name: string; geometry: GeoJSON.MultiPolygon | GeoJSON.Polygon;
             cells: { id: string; row: number; col: number; bbox: [number,number,number,number]; center: [number, number] }[] }[];
}

interface HistoryFile {      // public/data/history.json
  source: { name: string; url: string; note: string };
  years: { year: number; count: number;            // MODIS detections conf >= 30 inside Indonesia
           bins: [number, number, number][] }[];   // [lon, lat, count], 0.25° bins
}
```

## Risk score v1 (src/lib/risk.ts + src/lib/fireweather.ts). Transparent, documented on /metode/

Per grid cell of 0.5° across 7 peatland provinces (`kalteng`, `riau`, `sumsel`, `jambi`, `kalbar`, `kalsel`, `kaltim`):

```
h = min(1, ln(1 + hotspots24h) / ln(1 + 20))        // hotspot signal
k = clamp(kbdi / 600, 0, 1)                          // Keetch-Byram Drought Index (60-day warm-up)
d = min(1, dryDays / 14)                             // consecutive dry days (< 1 mm)
r = clamp(1 - rain30 / 150, 0, 1)                    // 30-day rainfall deficit
v = clamp((vpdMax7d - 0.8) / 1.7, 0, 1)              // 7-day mean daily max VPD (kPa)
p = clamp(peatFraction, 0, 1) * k                    // drought-gated peatland susceptibility
score = round(100 * (0.25 h + 0.25 k + 0.15 d + 0.15 r + 0.10 v + 0.10 p))
classes: <25 rendah, 25–<50 sedang, 50–<75 tinggi, >=75 sangat-tinggi
```

- `preFireScore`: renormalised score of the 5 non-hotspot terms (`k, d, r, v, p`) to measure preventive readiness before ignition.
- Missing signal: drop it, renormalise the remaining weights, add the signal to `missing`,
  and widen the uncertainty. If no signal is available, score, preFireScore, range and cls are null.
- Uncertainty half-width `u = 5 + 8 * missing.length + (scoringSourceStale ? 6 : 0)`.
  `range = [max(0, score - u), min(100, score + u)]`.
- Confidence: start at `'tinggi'`. Drop 1 level for 1–2 missing signals (2 levels for ≥3 missing),
  and 1 level if any scoring source (`firms-*`, `open-meteo`, `nasa-power`) is stale or failed. Floor at `'rendah'`.
- Preserved `scoreCellV0` and `RISK_MODEL_V0` for historical backtesting (`npm run backtest` → `public/data/backtest.json`).
- Exported as pure functions: `scoreCell(input)`, `scoreCellV0(input)`, `classify(score)`, `summarizeRegion(cells)`.
  `RISK_MODEL = { version: 'v1', weights, thresholds }` exported for display.
- **PFVI adaptation (`src/lib/peatfr.ts`):** Pure TypeScript port of the MIT-licensed [`peatfr`](https://github.com/mellygsln/peatfr) package (Dr. Adilan Widyawan Mahdiyasa, ITB et al.; Taufik et al. 2022) computing 0–300 Peat Fire Vulnerability Index (`DF`, `RF`, van Genuchten `WTF`, `DIobs`, linear imputation, and 4D Nelder-Mead optimization). Grid monitoring and `peatfr-pfvi` backtest use weather-only mode (`WTF = 0`) because live groundwater table stations are not connected yet; full station `(WT, SM, Rf, Temp)` calibration is available via `fitStationPfvi()` and MCP `bara_compute_peatfr_pfvi`. `multiform-UoN/MPeat` (GPL-3.0 millennial simulator) is excluded for both license and temporal-scope reasons (see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)).

## Live pipeline (scripts/fetch-live.ts)

1. Fetch 7-day FIRMS CSVs (with `ipv4first` + `setDefaultAutoSelectFamily(false)` for Node compatibility) and filter to Indonesia bbox.
2. Fetch Open-Meteo 61-day fire weather (`precipitation_sum,temperature_2m_max,relative_humidity_2m_min,wind_speed_10m_max,et0_fao_evapotranspiration,vapour_pressure_deficit_max`) per cell centre in 100-coordinate batches.
   If Open-Meteo fails, fall back to NASA POWER Agroclimatology across the 7 provincial centroids (marked `open-meteo: failed`, `nasa-power: ok`), or previous snapshot (`stale`).
3. Fetch comparative sources in parallel (never mixed into score): BMKG provincial capital forecasts (`api.bmkg.go.id`), SiPongi burned area (`opsroom.sipongidata.my.id`), and PetaBencana 7-day fire/haze reports (`data.petabencana.id`).
4. Compute cells and regions with `src/lib/risk.ts`. Write `public/data/live.json`, `digest.json`, `alerts.xml` (Atom 1.0), `fetch-log.jsonl` (last 500 lines), and `trend.jsonl` (last 240 lines, seeded from `PREVIOUS_TREND_URL` in CI).
5. Freshness: satellite data > 6 h and weather (Open-Meteo or NASA POWER) > 48 h count as missing signals (null).
6. Exit code 0 even if sources fail. Exit non-zero only on a programming error.

## CI/CD (.github/workflows)

- `ci.yml` (push and PR): `npm ci`, `npm run typecheck`, `npm run lint` (oxlint),
  `npm test`, `npx -y react-doctor@latest --yes --no-telemetry --blocking error`,
  `npm run build`, then `npm run test:e2e`.
- `deploy.yml` (push to main, `schedule: cron '17 */3 * * *'`, workflow_dispatch):
  checkout, setup-node 24, `npm ci`, `node scripts/fetch-live.ts` with
  `PREVIOUS_LIVE_URL` & `PREVIOUS_TREND_URL`, optional `node scripts/notify-alerts.ts`
  (reading `PREVIOUS_ALERT_STATE_URL` + optional Telegram/Webhook secrets),
  `npm test`, react-doctor gate, `BASE_PATH=/bara-karhutla/ npm run build`, then
  `actions/upload-pages-artifact` and `actions/deploy-pages`. Live data is not committed
  back to git; each deploy fetches fresh data.
- Use the latest major versions of the actions (`actions/checkout`,
  `actions/setup-node`, `actions/configure-pages`, `actions/upload-pages-artifact`,
  `actions/deploy-pages`). Check them with `gh api repos/actions/<name>/releases/latest`.
