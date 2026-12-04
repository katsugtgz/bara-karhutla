import { setDefaultResultOrder } from 'node:dns';
import { existsSync, readFileSync } from 'node:fs';
import { setDefaultAutoSelectFamily } from 'node:net';
import { resolve } from 'node:path';
import type { BacktestReport, HistoryFile, LiveData, RegionsFile, SourceStatus } from '../src/lib/types.ts';

setDefaultResultOrder('ipv4first');
setDefaultAutoSelectFamily(false);

const DEFAULT_LIVE_URL = 'https://katsugtgz.github.io/bara-karhutla/data/live.json';

function dataDir(): string {
  return process.env.BARA_DATA_DIR || resolve(process.cwd(), 'public/data');
}

export interface FetchLogEntry {
  generatedAt: string;
  sources: { id: string; status: SourceStatus; rows: number | null; warning?: string }[];
}

export async function loadLiveData(): Promise<LiveData> {
  const local = resolve(dataDir(), 'live.json');
  if (existsSync(local)) {
    try {
      const parsed = JSON.parse(readFileSync(local, 'utf8')) as LiveData;
      if (parsed?.version === 1 && Array.isArray(parsed.sources)) return parsed;
    } catch {
      /* corrupt or partially written local snapshot; fall through to remote */
    }
  }
  const url = process.env.BARA_LIVE_URL || DEFAULT_LIVE_URL;
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Gagal memuat live.json (${url}: HTTP ${res.status})`);
  const parsed = (await res.json()) as LiveData;
  if (parsed?.version !== 1 || !Array.isArray(parsed.sources)) {
    throw new Error('Format live.json tidak valid');
  }
  return parsed;
}

export async function loadRegionsData(): Promise<RegionsFile> {
  const p = resolve(dataDir(), 'regions.json');
  return JSON.parse(readFileSync(p, 'utf8')) as RegionsFile;
}

export async function loadHistoryData(): Promise<HistoryFile | null> {
  const p = resolve(dataDir(), 'history.json');
  if (!existsSync(p)) return null;
  return JSON.parse(readFileSync(p, 'utf8')) as HistoryFile;
}

export async function loadBacktestData(): Promise<BacktestReport | null> {
  const p = resolve(dataDir(), 'backtest.json');
  if (!existsSync(p)) return null;
  return JSON.parse(readFileSync(p, 'utf8')) as BacktestReport;
}

const VALID_SOURCE_STATUS = new Set<string>(['ok', 'empty', 'failed', 'stale']);

export async function loadFetchLog(): Promise<FetchLogEntry[]> {
  const p = resolve(dataDir(), 'fetch-log.jsonl');
  if (!existsSync(p)) return [];
  const entries: FetchLogEntry[] = [];
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed) as FetchLogEntry;
      if (parsed && typeof parsed === 'object' && typeof parsed.generatedAt === 'string' && Array.isArray(parsed.sources)) {
        const validSources = parsed.sources.filter(
          (s): s is FetchLogEntry['sources'][number] =>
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
      /* skip truncated or malformed JSONL line */
    }
  }
  return entries;
}
