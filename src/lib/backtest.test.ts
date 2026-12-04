import { describe, expect, it } from 'vitest';
import {
  BACKTEST_CONFIG,
  aggregateBacktestMetrics,
  evaluateBacktestSeries,
  scoreBacktestProvinceDay,
  type BacktestDayInput,
} from './backtest.ts';

describe('evaluateBacktestSeries', () => {
  it('measures 0 lead days for reactive hotspot-only baseline vs positive lead days for early weather warning', () => {
    // 25-day sequence: quiet days 0..14, major fire episode days 15..19 (hotspots=80), quiet 20..24.
    // Early model crosses threshold (>=50) on day 10 -> 5 days lead time!
    // Baseline crosses threshold only on day 15 -> 0 days lead time.
    const days = Array.from({ length: 25 }, (_, i) => {
      const hotspots = i >= 15 && i <= 19 ? 80 : 3;
      return {
        date: `2015-09-${String(i + 1).padStart(2, '0')}`,
        hotspots,
        models: {
          'baseline-hotspot': hotspots >= 50 ? 90 : 10,
          'bara-v0': i >= 14 && i <= 19 ? 55 : 20,
          'bara-v1': i >= 10 && i <= 19 ? 65 : 20,
          'bara-v1-prefire': i >= 10 && i <= 19 ? 60 : 20,
          'peatfr-pfvi': i >= 11 && i <= 19 ? 58 : 20,
        },
      };
    });

    const metrics = evaluateBacktestSeries(days, BACKTEST_CONFIG);
    const byModel = new Map(metrics.map((m) => [m.model, m]));

    expect(byModel.get('baseline-hotspot')!.episodesTotal).toBe(1);
    expect(byModel.get('baseline-hotspot')!.episodesDetected).toBe(1);
    expect(byModel.get('baseline-hotspot')!.medianLeadDays).toBe(0);
    expect(byModel.get('baseline-hotspot')!.falseAlarmDays).toBe(0);

    expect(byModel.get('bara-v0')!.medianLeadDays).toBe(1);
    expect(byModel.get('bara-v1')!.episodesDetected).toBe(1);
    expect(byModel.get('bara-v1')!.medianLeadDays).toBe(5);
    expect(byModel.get('bara-v1')!.fireDayRecallPct).toBe(100);
    expect(byModel.get('bara-v1')!.falseAlarmDays).toBe(0); // days 10..14 all within 7d of day 15 fire!
    expect(byModel.get('bara-v1-prefire')!.medianLeadDays).toBe(5);
    expect(byModel.get('peatfr-pfvi')!.medianLeadDays).toBe(4);
  });

  it('honestly counts missed episodes and false alarm days when weather spikes without fire', () => {
    // Warning spikes on days 0..4 (no fire within 7d -> 5 false alarms).
    // Fire episode on days 20..22 with NO warning -> 1 missed episode, 0% recall.
    const days = Array.from({ length: 25 }, (_, i) => ({
      date: `2019-08-${String(i + 1).padStart(2, '0')}`,
      hotspots: i >= 20 && i <= 22 ? 60 : 0,
      models: {
        'baseline-hotspot': 0,
        'bara-v0': i < 5 ? 55 : 10,
        'bara-v1': i < 5 ? 60 : 10,
        'bara-v1-prefire': i < 5 ? 60 : 10,
        'peatfr-pfvi': i < 5 ? 55 : 10,
      },
    }));

    const v1 = evaluateBacktestSeries(days, BACKTEST_CONFIG).find((m) => m.model === 'bara-v1')!;
    expect(v1.episodesTotal).toBe(1);
    expect(v1.episodesDetected).toBe(0);
    expect(v1.episodesMissed).toBe(1);
    expect(v1.medianLeadDays).toBeNull();
    expect(v1.fireDayRecallPct).toBe(0);
    expect(v1.warningDays).toBe(5);
    expect(v1.falseAlarmDays).toBe(5);
    expect(v1.falseAlarmRatePct).toBe(100);
  });

  it('separates distinct episodes only after >= 7 quiet days', () => {
    const fire = new Set([5, 6, 10, 11, 22, 23]); // gap 6->10 is 3 quiet days (same episode); gap 11->22 is 10 quiet days (new episode)
    const days = Array.from({ length: 26 }, (_, i) => ({
      date: `2023-09-${String(i + 1).padStart(2, '0')}`,
      hotspots: fire.has(i) ? 70 : 2,
      models: {
        'baseline-hotspot': fire.has(i) ? 80 : 0,
        'bara-v0': fire.has(i) ? 80 : 10,
        'bara-v1': fire.has(i) ? 80 : 10,
        'bara-v1-prefire': 20,
        'peatfr-pfvi': 20,
      },
    }));

    const base = evaluateBacktestSeries(days, BACKTEST_CONFIG).find((m) => m.model === 'baseline-hotspot')!;
    expect(base.episodesTotal).toBe(2);
    expect(base.episodesDetected).toBe(2);
  });

  it('aggregates across multiple series preserving episode medians and rates', () => {
    const mk = (lead: number) =>
      Array.from({ length: 20 }, (_, i) => ({
        date: `2015-09-${String(i + 1).padStart(2, '0')}`,
        hotspots: i === 15 ? 80 : 0,
        models: {
          'baseline-hotspot': i === 15 ? 80 : 0,
          'bara-v0': i >= 15 - lead && i <= 15 ? 60 : 10,
          'bara-v1': i >= 15 - lead && i <= 15 ? 60 : 10,
          'bara-v1-prefire': i >= 15 - lead && i <= 15 ? 60 : 10,
          'peatfr-pfvi': i >= 15 - lead && i <= 15 ? 55 : 10,
        },
      }));

    const agg = aggregateBacktestMetrics([mk(2), mk(6), mk(4)], BACKTEST_CONFIG);
    const v1 = agg.find((m) => m.model === 'bara-v1')!;
    expect(v1.episodesTotal).toBe(3);
    expect(v1.episodesDetected).toBe(3);
    expect(agg.find((m) => m.model === 'bara-v1')!.medianLeadDays).toBe(4);
    expect(v1.maxLeadDays).toBe(6);
  });

  it('excludes right-censored trailing warnings from falseAlarmDays/warningDays and left-censored boundary leads', () => {
    // Episode 1 at day 2 with continuous warnings from day 0 (onset < 14 && lead === onset -> left-censored).
    // Episode 2 at day 22 with exact 3-day lead (uncensored; day 22 + horizon 7 = 29 < 30).
    // Warning on last 5 days (days 25..29 in a 30-day series, within falseAlarmHorizonDays=7 -> right-censored).
    const days = Array.from({ length: 30 }, (_, i) => {
      const fire = i === 2 || i === 22;
      const warn = i <= 2 || (i >= 19 && i <= 22) || i >= 25;
      return {
        date: `2015-07-${String(i + 1).padStart(2, '0')}`,
        hotspots: fire ? 80 : 0,
        models: {
          'baseline-hotspot': fire ? 80 : 0,
          'bara-v0': warn ? 60 : 10,
          'bara-v1': warn ? 60 : 10,
          'bara-v1-prefire': warn ? 60 : 10,
          'peatfr-pfvi': warn ? 60 : 10,
        },
      };
    });

    const v1 = evaluateBacktestSeries(days, BACKTEST_CONFIG).find((m) => m.model === 'bara-v1')!;
    expect(v1.episodesDetected).toBe(2);
    // Only uncensored episode 2 lead (3 days) enters medianLeadDays
    expect(v1.medianLeadDays).toBe(3);
    // Days 0..2 and 19..22 all precede fire within 7d; days 25..29 are right-censored so excluded!
    expect(v1.warningDays).toBe(7);
    expect(v1.falseAlarmDays).toBe(0);
  });
});

describe('scoreBacktestProvinceDay', () => {
  it('computes 75th percentile scores for all 5 models across province cells', () => {
    const cells: BacktestDayInput[] = [
      { hotspots24h: 0, dryDays: 14, rain30: 5, kbdi: 540, pfvi: 210, vpdMax7d: 2.1, peatFraction: 0.8 },
      { hotspots24h: 2, dryDays: 12, rain30: 15, kbdi: 480, pfvi: 180, vpdMax7d: 1.9, peatFraction: 0.5 },
      { hotspots24h: 0, dryDays: 10, rain30: 25, kbdi: 420, pfvi: 120, vpdMax7d: 1.7, peatFraction: 0.2 },
      { hotspots24h: 0, dryDays: 8, rain30: 40, kbdi: 350, pfvi: 90, vpdMax7d: 1.5, peatFraction: 0.1 },
    ];
    const scores = scoreBacktestProvinceDay(cells);
    expect(scores['baseline-hotspot']).toBeLessThan(25);
    expect(scores['bara-v1']!).toBeGreaterThan(50);
    expect(scores['bara-v1-prefire']!).toBeGreaterThan(50);
    expect(scores['bara-v0']!).toBeGreaterThan(25);
    expect(scores['peatfr-pfvi']!).toBe(62.5); // 75th percentile of [30, 40, 60, 70]
  });

  it('preserves null peatfr-pfvi when PFVI inputs are null', () => {
    const scores = scoreBacktestProvinceDay([
      { hotspots24h: 0, dryDays: 5, rain30: 60, kbdi: 200, pfvi: null, vpdMax7d: 1.2, peatFraction: 0.2 },
    ]);
    expect(scores['peatfr-pfvi']).toBeNull();
  });
});
