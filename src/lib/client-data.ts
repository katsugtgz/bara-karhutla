import { parseTrendJsonl, type TrendPoint } from './trend';
import type { BacktestReport, HistoryFile, LiveData, PeatCellsFile, RegionId, RegionsFile, SourceStatus } from './types';

export interface PantauBundle {
  live: LiveData;
  regionsFile: RegionsFile;
  peatCells: PeatCellsFile | null;
}

export interface MetodeLogLine {
  generatedAt: string;
  sources: { id: string; status: SourceStatus; rows: number | null; warning?: string }[];
}

export interface KisahBundle {
  history: HistoryFile;
  land: [number, number][];
  live: { generatedAt: string | null; hotspots: LiveData['hotspots'] } | null;
}

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

export async function loadPantauBundle(baseUrl: string, signal?: AbortSignal): Promise<PantauBundle> {
  const peatPromise = fetchJson<PeatCellsFile>(`${baseUrl}data/peat-cells.json`, signal).catch(() => null);
  const [live, regionsFile, peatCells] = await Promise.all([
    fetchJson<LiveData>(`${baseUrl}data/live.json`, signal),
    fetchJson<RegionsFile>(`${baseUrl}data/regions.json`, signal),
    peatPromise,
  ]);
  return { live, regionsFile, peatCells };
}

export async function loadRegionTrend(baseUrl: string, regionId: RegionId, signal?: AbortSignal): Promise<TrendPoint[]> {
  const res = await fetch(`${baseUrl}data/trend.jsonl`, { signal });
  if (!res.ok) return [];
  const text = await res.text();
  return parseTrendJsonl(text, regionId);
}

export async function loadBacktestReport(baseUrl: string, signal?: AbortSignal): Promise<BacktestReport> {
  return fetchJson<BacktestReport>(`${baseUrl}data/backtest.json`, signal);
}

const VALID_SOURCE_STATUS = new Set<string>(['ok', 'empty', 'failed', 'stale']);

export async function loadFetchLogLines(baseUrl: string, signal?: AbortSignal): Promise<MetodeLogLine[]> {
  const res = await fetch(`${baseUrl}data/fetch-log.jsonl`, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  const entries: MetodeLogLine[] = [];
  for (const line of text.split('\n').filter((l) => l.trim()).slice(-20)) {
    try {
      const parsed = JSON.parse(line) as MetodeLogLine;
      if (parsed && typeof parsed === 'object' && typeof parsed.generatedAt === 'string' && Array.isArray(parsed.sources)) {
        const validSources = parsed.sources.filter(
          (s): s is MetodeLogLine['sources'][number] =>
            Boolean(s) &&
            typeof s === 'object' &&
            typeof s.id === 'string' &&
            typeof s.status === 'string' &&
            VALID_SOURCE_STATUS.has(s.status) &&
            (s.rows === null || typeof s.rows === 'number'),
        );
        if (validSources.length > 0 || parsed.sources.length === 0) {
          entries.push({ generatedAt: parsed.generatedAt, sources: validSources });
        }
      }
    } catch {
      /* skip malformed JSONL line */
    }
  }
  return entries;
}

const SEVEN_DAYS_MS = 7 * 86_400_000;

export async function loadKisahBundle(baseUrl: string, signal?: AbortSignal): Promise<KisahBundle> {
  const historyP = fetchJson<HistoryFile>(`${baseUrl}data/history.json`, signal);
  const landP = fetchJson<{ points: [number, number][] }>(`${baseUrl}data/indonesia-land.json`, signal)
    .then((d) => d.points)
    .catch(() => [] as [number, number][]);

  const liveCtrl = new AbortController();
  const onAbort = () => liveCtrl.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  const liveTimer = window.setTimeout(() => liveCtrl.abort(), 4000);
  const liveP = fetchJson<{ generatedAt?: string; hotspots?: unknown[] }>(`${baseUrl}data/live.json`, liveCtrl.signal)
    .then((d) => {
      const ts = typeof d.generatedAt === 'string' ? Date.parse(d.generatedAt) : Number.NaN;
      const fresh = !Number.isNaN(ts) && Date.now() - ts <= SEVEN_DAYS_MS;
      return fresh && Array.isArray(d.hotspots) && d.hotspots.length > 0
        ? { generatedAt: d.generatedAt!, hotspots: d.hotspots as LiveData['hotspots'] }
        : null;
    })
    .catch(() => null)
    .finally(() => {
      window.clearTimeout(liveTimer);
      signal?.removeEventListener('abort', onAbort);
    });

  const [history, land, live] = await Promise.all([historyP, landP, liveP]);
  return { history, land, live };
}
