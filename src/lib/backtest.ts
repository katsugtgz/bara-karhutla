import { percentile, scoreCell, scoreCellV0 } from './risk.ts';
import type { BacktestMetrics, BacktestModelId } from './types.ts';

export const BACKTEST_CONFIG = {
  years: [2015, 2019, 2023],
  startMonthDay: '07-01',
  endMonthDay: '11-15',
  warmupStartMonthDay: '05-01',
  warningThreshold: 50,
  majorFireDailyHotspots: 50,
  episodeQuietGapDays: 7,
  leadWindowDays: 14,
  falseAlarmHorizonDays: 7,
} as const;

export const BACKTEST_MODELS: { id: BacktestModelId; label: string }[] = [
  { id: 'baseline-hotspot', label: 'Baseline titik panas saja' },
  { id: 'bara-v0', label: 'Skor Bara v0 (3 sinyal)' },
  { id: 'bara-v1', label: 'Skor Bara v1 (6 sinyal)' },
  { id: 'bara-v1-prefire', label: 'Bara v1 pra-api (cuaca + gambut saja)' },
  { id: 'peatfr-pfvi', label: 'PFVI adaptasi peatfr (cuaca, tanpa muka air)' },
];

export interface BacktestDayInput {
  hotspots24h: number | null;
  dryDays: number | null;
  rain30: number | null;
  kbdi: number | null;
  pfvi?: number | null;
  vpdMax7d: number | null;
  peatFraction: number | null;
}

export interface ProvinceBacktestDay {
  date: string;
  hotspots: number;
  models: Record<BacktestModelId, number | null>;
}

const p75OrNull = (xs: (number | null)[]): number | null => {
  const valid = xs.filter((x): x is number => x !== null && Number.isFinite(x));
  return valid.length === 0 ? null : Math.round(percentile(valid, 75) * 10) / 10;
};

/** Compute province-level p75 score for each benchmark model on a single historical day. */
export function scoreBacktestProvinceDay(cells: BacktestDayInput[]): Record<BacktestModelId, number | null> {
  const baseline: (number | null)[] = [];
  const v0: (number | null)[] = [];
  const v1: (number | null)[] = [];
  const v1Prefire: (number | null)[] = [];
  const pfvi: (number | null)[] = [];

  for (const c of cells) {
    baseline.push(scoreCell({ hotspots24h: c.hotspots24h, dryDays: null, rain30: null, anySourceStale: false }).score);
    v0.push(scoreCellV0({ hotspots24h: c.hotspots24h, dryDays: c.dryDays, rain30: c.rain30, anySourceStale: false }).score);
    const r1 = scoreCell({
      hotspots24h: c.hotspots24h,
      dryDays: c.dryDays,
      rain30: c.rain30,
      kbdi: c.kbdi,
      vpdMax7d: c.vpdMax7d,
      peatFraction: c.peatFraction,
      anySourceStale: false,
    });
    v1.push(r1.score);
    v1Prefire.push(r1.preFireScore);
    // Map 0–300 PFVI onto 0–100 so High threshold (PFVI >= 150) aligns with warningThreshold = 50.
    pfvi.push(c.pfvi == null ? null : Math.round((c.pfvi / 3) * 10) / 10);
  }

  return {
    'baseline-hotspot': p75OrNull(baseline),
    'bara-v0': p75OrNull(v0),
    'bara-v1': p75OrNull(v1),
    'bara-v1-prefire': p75OrNull(v1Prefire),
    'peatfr-pfvi': p75OrNull(pfvi),
  };
}

export function findEpisodeOnsets(
  days: Pick<ProvinceBacktestDay, 'hotspots'>[],
  majorFireDailyHotspots: number,
  quietGapDays: number,
): number[] {
  const onsets: number[] = [];
  let quietRun = quietGapDays;
  for (let i = 0; i < days.length; i++) {
    if (days[i]!.hotspots >= majorFireDailyHotspots) {
      if (quietRun >= quietGapDays) onsets.push(i);
      quietRun = 0;
    } else {
      quietRun++;
    }
  }
  return onsets;
}

const pct = (num: number, den: number): number | null => (den === 0 ? null : Math.round((num / den) * 1000) / 10);

/** Aggregate backtest metrics across one or more continuous province-year day sequences. */
export function aggregateBacktestMetrics(
  seriesList: ProvinceBacktestDay[][],
  config: Pick<
    typeof BACKTEST_CONFIG,
    'warningThreshold' | 'majorFireDailyHotspots' | 'episodeQuietGapDays' | 'leadWindowDays' | 'falseAlarmHorizonDays'
  > = BACKTEST_CONFIG,
): BacktestMetrics[] {
  return BACKTEST_MODELS.map(({ id, label }) => {
    let episodesTotal = 0;
    let episodesDetected = 0;
    let episodesMissed = 0;
    const leadDays: number[] = [];
    let warningDays = 0;
    let fireDays = 0;
    let recalledFireDays = 0;
    let falseAlarmDays = 0;

    for (const days of seriesList) {
      const onsets = findEpisodeOnsets(days, config.majorFireDailyHotspots, config.episodeQuietGapDays);
      episodesTotal += onsets.length;

      for (const onset of onsets) {
        const scoreAtOnset = days[onset]!.models[id];
        if (scoreAtOnset === null || scoreAtOnset < config.warningThreshold) {
          episodesMissed++;
          continue;
        }
        episodesDetected++;
        let lead = 0;
        for (let k = 1; k <= config.leadWindowDays; k++) {
          const idx = onset - k;
          if (idx < 0) break;
          const prev = days[idx]!.models[id];
          if (prev === null || prev < config.warningThreshold) break;
          lead = k;
        }
        // Exclude left-censored episode leads where the warning streak already reached day 0 of the evaluation slice.
        const isLeftCensored = onset < config.leadWindowDays && lead === onset;
        if (!isLeftCensored) leadDays.push(lead);
      }

      for (let i = 0; i < days.length; i++) {
        const d = days[i]!;
        const s = d.models[id];
        const isWarn = s !== null && s >= config.warningThreshold;
        const isFire = d.hotspots >= config.majorFireDailyHotspots;
        if (isFire) {
          fireDays++;
          if (isWarn) recalledFireDays++;
        }
        if (isWarn) {
          // Exclude right-censored warnings whose forward verification horizon extends past the series end.
          if (i + config.falseAlarmHorizonDays >= days.length) continue;
          warningDays++;
          const end = i + config.falseAlarmHorizonDays;
          let hasUpcomingFire = false;
          for (let j = i; j <= end; j++) {
            if (days[j]!.hotspots >= config.majorFireDailyHotspots) {
              hasUpcomingFire = true;
              break;
            }
          }
          if (!hasUpcomingFire) falseAlarmDays++;
        }
      }
    }

    return {
      model: id,
      label,
      episodesTotal,
      episodesDetected,
      episodesMissed,
      medianLeadDays: leadDays.length === 0 ? null : Math.round(percentile(leadDays, 50) * 10) / 10,
      maxLeadDays: leadDays.length === 0 ? null : Math.max(...leadDays),
      warningDays,
      fireDays,
      fireDayRecallPct: pct(recalledFireDays, fireDays),
      falseAlarmDays,
      falseAlarmRatePct: pct(falseAlarmDays, warningDays),
    };
  });
}

export function evaluateBacktestSeries(
  days: ProvinceBacktestDay[],
  config: Pick<
    typeof BACKTEST_CONFIG,
    'warningThreshold' | 'majorFireDailyHotspots' | 'episodeQuietGapDays' | 'leadWindowDays' | 'falseAlarmHorizonDays'
  > = BACKTEST_CONFIG,
): BacktestMetrics[] {
  return aggregateBacktestMetrics([days], config);
}
