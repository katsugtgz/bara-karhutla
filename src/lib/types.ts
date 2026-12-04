import type { MultiPolygon, Polygon } from 'geojson';

export type SourceStatus = 'ok' | 'empty' | 'failed' | 'stale';

export interface SourceRecord {
  id: string;
  name: string;
  url: string;
  status: SourceStatus; // empty = fetched fine, zero rows; failed = request error; stale = failed, using previous snapshot
  fetchedAt: string | null; // ISO time of the last successful fetch
  attemptedAt: string; // ISO time of this attempt
  rows: number | null; // rows after filter; null if unknown
  error?: string;
  note?: string; // optional pipeline note
  warning?: string; // data-quality warning to surface in the UI
}

export interface Hotspot {
  lat: number;
  lon: number;
  t: string; // ISO UTC acquisition time from acq_date + acq_time
  sat: 'N' | 'N20' | 'N21' | 'Terra' | 'Aqua' | string;
  conf: 'l' | 'n' | 'h'; // VIIRS low/nominal/high; MODIS 0–29 l, 30–79 n, 80–100 h
  frp: number; // MW
  src: string; // SourceRecord.id
}

export interface CellWeather {
  rain30: number | null; // mm, sum of last 30 complete days
  dryDays: number | null; // consecutive days ending yesterday with precip < 1 mm
  daily: (number | null)[]; // last 30 daily precip sums, oldest first (null = missing day)
  kbdi: number | null; // 0–800 Keetch-Byram Drought Index
  vpdMax7d: number | null; // kPa, 7-day mean daily max VPD
  tempMax7d: number | null; // °C, 7-day mean daily max temperature
  rhMin7d: number | null; // %, 7-day mean daily min relative humidity
  windMax7d: number | null; // km/h, 7-day mean daily max wind
  et0Sum30: number | null; // mm, 30-day ET0 sum
  pfvi: number | null; // 0–300 peatfr PFVI, weather-only mode without WT
}

export type PfviClass = 'rendah' | 'sedang' | 'tinggi' | 'ekstrem';

export type RiskClass = 'rendah' | 'sedang' | 'tinggi' | 'sangat-tinggi';
export type Confidence = 'tinggi' | 'sedang' | 'rendah';

export interface CellRisk {
  id: string; // `${regionId}:${row}:${col}`
  regionId: string;
  bbox: [number, number, number, number]; // [w, s, e, n]
  hotspots24h: number | null; // unique ~1 km locations with ≥1 non-low-confidence detection, last 24h; null = satellite data too old
  hotspots7d: number | null; // unique (location, UTC date) pairs, last 7 days; null = satellite data too old
  weather: CellWeather;
  peatFraction?: number | null; // 0–1 GFW peatland coverage in cell
  score: number | null; // 0–100
  preFireScore?: number | null; // 0–100 weather + peatland score without hotspots
  range: [number, number] | null;
  cls: RiskClass | null;
  confidence: Confidence;
  missing: string[]; // signal names that were unavailable
}

export type RegionId = 'kalteng' | 'riau' | 'sumsel' | 'jambi' | 'kalbar' | 'kalsel' | 'kaltim';

export interface BmkgComparison {
  stationName: string;
  adm4: string;
  localDatetime: string;
  tempC: number | null;
  humidityPct: number | null;
  precipMm: number | null;
  windKmh: number | null;
  weatherDesc: string;
}

export interface SiPongiComparison {
  year: number;
  areaHa: number | null;
  prevYearHa: number | null;
  periodLabel: string;
  nationalTotalHa: number | null;
}

export interface CitizenReport {
  pkey: string;
  disaster: 'fire' | 'haze';
  createdAt: string;
  lat: number;
  lon: number;
  title: string;
  text: string;
  regionId: RegionId | null;
  status: string;
}

export interface ForecastDay {
  date: string;
  rainMm: number | null;
  tempMaxC: number | null;
  kbdi: number | null;
  pfvi: number | null;
  preFireScore: number | null;
}

export interface RegionSummary {
  id: RegionId;
  name: string;
  score: number | null; // 75th percentile of cell scores
  preFireScore?: number | null; // 75th percentile of cell pre-fire scores
  range: [number, number] | null;
  cls: CellRisk['cls'];
  confidence: CellRisk['confidence'];
  hotspots24h: number | null;
  hotspots7d: number | null;
  medianDryDays: number | null;
  medianRain30: number | null;
  medianKbdi?: number | null;
  medianPfvi?: number | null;
  medianVpdMax7d?: number | null;
  meanPeatFraction?: number | null;
  medianDaily30?: (number | null)[];
  bmkg?: BmkgComparison | null;
  sipongi?: SiPongiComparison | null;
  citizenReports7d?: number | null;
  forecast7d?: ForecastDay[];
}

export interface LiveData {
  version: 1;
  modelVersion?: 'v0' | 'v1';
  generatedAt: string;
  sources: SourceRecord[];
  hotspots: Hotspot[]; // Indonesia bbox, last 7 days (all confidences)
  cells: CellRisk[];
  regions: RegionSummary[];
  reports?: CitizenReport[];
}

export interface RegionsFile {
  // public/data/regions.json
  source: { name: string; url: string; license: string };
  peatSource?: { name: string; url: string; license: string; note?: string };
  regions: {
    id: RegionSummary['id'];
    name: string;
    geometry: MultiPolygon | Polygon;
    cells: {
      id: string;
      row: number;
      col: number;
      bbox: [number, number, number, number];
      center: [number, number];
      peatFraction?: number;
    }[];
  }[];
}

export interface PeatCellsFile {
  // public/data/peat-cells.json
  source: { name: string; url: string; license: string };
  step: number;
  cells: [number, number, number][]; // [lonCenter, latCenter, peatFraction]
}

export interface HistoryFile {
  // public/data/history.json
  source: { name: string; url: string; note: string };
  years: {
    year: number;
    count: number; // MODIS detections conf >= 30 inside Indonesia
    bins: [number, number, number][]; // [lon, lat, count], 0.25° bins
  }[];
}

export type BacktestModelId = 'baseline-hotspot' | 'bara-v0' | 'bara-v1' | 'bara-v1-prefire' | 'peatfr-pfvi';

export interface BacktestMetrics {
  model: BacktestModelId;
  label: string;
  episodesTotal: number;
  episodesDetected: number;
  episodesMissed: number;
  medianLeadDays: number | null;
  maxLeadDays: number | null;
  warningDays: number;
  fireDays: number;
  fireDayRecallPct: number | null;
  falseAlarmDays: number;
  falseAlarmRatePct: number | null;
}

export interface BacktestYearBreakdown {
  year: number;
  regionId: RegionId;
  regionName: string;
  fireDays: number;
  episodesTotal: number;
  sipongiBurnedHa?: number | null;
  models: BacktestMetrics[];
}

export interface BacktestReport {
  version: 1;
  generatedAt: string;
  config: {
    years: number[];
    startMonthDay: string;
    endMonthDay: string;
    warmupStartMonthDay: string;
    warningThreshold: number;
    majorFireDailyHotspots: number;
    episodeQuietGapDays: number;
    leadWindowDays: number;
    falseAlarmHorizonDays: number;
  };
  sources: { name: string; url: string; note?: string }[];
  overall: BacktestMetrics[];
  byYearRegion: BacktestYearBreakdown[];
  note: string;
}

export interface DigestRegion {
  id: RegionId;
  name: string;
  score: number | null;
  range: [number, number] | null;
  cls: RiskClass | null;
  confidence: Confidence;
  hotspots24h: number | null;
  hotspots7d: number | null;
  medianDryDays: number | null;
  medianRain30: number | null;
  medianKbdi: number | null;
  medianPfvi: number | null;
  meanPeatFraction: number | null;
  sipongiAreaHa: number | null;
}

export interface DigestFile {
  version: 1;
  generatedAt: string;
  modelVersion: 'v0' | 'v1';
  siteUrl: string;
  alertRegions: RegionId[];
  regions: DigestRegion[];
  whatsappText: string;
  caveat: string;
}
