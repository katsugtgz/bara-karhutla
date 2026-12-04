import type { RegionId, RiskClass } from './types.ts';

export interface TrendPoint {
  generatedAt: string;
  score: number | null;
  cls: RiskClass | null;
  hotspots24h: number | null;
  kbdi: number | null;
  pfvi: number | null;
}

interface RawTrendRow {
  generatedAt?: unknown;
  regions?: {
    id?: unknown;
    score?: unknown;
    cls?: unknown;
    hotspots24h?: unknown;
    kbdi?: unknown;
    pfvi?: unknown;
  }[];
}

const numOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * Parse public/data/trend.jsonl entries for a single province.
 * Resilient to blank/malformed lines and legacy entries without `pfvi`.
 */
export function parseTrendJsonl(text: string, regionId: RegionId): TrendPoint[] {
  if (!text.trim()) return [];
  const byTime = new Map<string, TrendPoint>();

  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let parsed: RawTrendRow | null;
    try {
      parsed = JSON.parse(trimmed) as RawTrendRow | null;
    } catch {
      continue;
    }
    if (
      parsed === null ||
      typeof parsed !== 'object' ||
      typeof parsed.generatedAt !== 'string' ||
      !Array.isArray(parsed.regions)
    ) {
      continue;
    }
    const ms = Date.parse(parsed.generatedAt);
    if (Number.isNaN(ms)) continue;

    const match = parsed.regions.find((r) => r && r.id === regionId);
    if (!match) continue;

    byTime.set(parsed.generatedAt, {
      generatedAt: parsed.generatedAt,
      score: numOrNull(match.score),
      cls:
        match.cls === 'rendah' || match.cls === 'sedang' || match.cls === 'tinggi' || match.cls === 'sangat-tinggi'
          ? match.cls
          : null,
      hotspots24h: numOrNull(match.hotspots24h),
      kbdi: numOrNull(match.kbdi),
      pfvi: numOrNull(match.pfvi),
    });
  }

  return [...byTime.values()].sort((a, b) => Date.parse(a.generatedAt) - Date.parse(b.generatedAt));
}
