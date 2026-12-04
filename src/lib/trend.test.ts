import { describe, expect, it } from 'vitest';
import { parseTrendJsonl } from './trend.ts';

describe('parseTrendJsonl', () => {
  it('parses valid JSONL snapshots, handles legacy lines without pfvi, skips malformed lines, and sorts ascending', () => {
    const raw = [
      JSON.stringify({
        generatedAt: '2026-12-03T12:00:00Z',
        regions: [{ id: 'kalteng', score: 34, cls: 'sedang', hotspots24h: 12, kbdi: 210, pfvi: 75.5 }],
      }),
      'null',
      '{"broken": ',
      JSON.stringify({
        generatedAt: '2026-12-02T09:00:00Z',
        regions: [{ id: 'kalteng', score: 28, cls: 'sedang', hotspots24h: 5, kbdi: 180 }],
      }),
      '',
    ].join('\n');

    const pts = parseTrendJsonl(raw, 'kalteng');
    expect(pts).toHaveLength(2);
    expect(pts[0]).toEqual({
      generatedAt: '2026-12-02T09:00:00Z',
      score: 28,
      cls: 'sedang',
      hotspots24h: 5,
      kbdi: 180,
      pfvi: null,
    });
    expect(pts[1]).toEqual({
      generatedAt: '2026-12-03T12:00:00Z',
      score: 34,
      cls: 'sedang',
      hotspots24h: 12,
      kbdi: 210,
      pfvi: 75.5,
    });
  });

  it('returns empty array when region is absent or input is empty', () => {
    expect(parseTrendJsonl('', 'riau')).toEqual([]);
    expect(
      parseTrendJsonl(
        JSON.stringify({ generatedAt: '2026-12-03T12:00:00Z', regions: [{ id: 'kalteng', score: 10 }] }),
        'riau',
      ),
    ).toEqual([]);
  });
});
