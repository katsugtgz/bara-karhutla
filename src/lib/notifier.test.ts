import { describe, expect, it } from 'vitest';
import { MANDATORY_CAVEAT } from './digest.ts';
import {
  applySentAlerts,
  buildTelegramAlertText,
  buildWebhookPayload,
  selectAlertsToSend,
  signWebhookBody,
  type AlertState,
} from './notifier.ts';
import type { DigestFile, DigestRegion } from './types.ts';

const region = (
  id: DigestRegion['id'],
  name: string,
  cls: DigestRegion['cls'],
  score: number | null,
): DigestRegion => ({
  id,
  name,
  score,
  range: score === null ? null : [Math.max(0, score - 5), Math.min(100, score + 5)],
  cls,
  confidence: 'tinggi',
  hotspots24h: 15,
  hotspots7d: 48,
  medianDryDays: 9,
  medianRain30: 25,
  medianKbdi: 420,
  medianPfvi: 165,
  meanPeatFraction: 0.4,
  sipongiAreaHa: 1234.5,
});

const digest: DigestFile = {
  version: 1,
  generatedAt: '2026-12-04T03:00:00Z',
  modelVersion: 'v1',
  siteUrl: 'https://katsugtgz.github.io/bara-karhutla/',
  alertRegions: ['kalteng', 'riau'],
  regions: [
    region('kalteng', 'Kalimantan Tengah', 'tinggi', 62),
    region('riau', 'Riau', 'sangat-tinggi', 79),
    region('sumsel', 'Sumatera Selatan', 'sedang', 38),
  ],
  whatsappText: 'summary',
  caveat: MANDATORY_CAVEAT,
};

describe('selectAlertsToSend & applySentAlerts', () => {
  const nowMs = Date.parse('2026-12-04T03:00:00Z');

  it('sends tinggi/sangat-tinggi never sent before, skips below tinggi, respects cooldown unless escalated', () => {
    const emptyState: AlertState = { version: 1, sent: {} };
    const first = selectAlertsToSend(digest, emptyState, nowMs, 12);
    expect(first.map((d) => d.region.id)).toEqual(['kalteng', 'riau']);

    const afterSend = applySentAlerts(emptyState, first, '2026-12-04T03:00:00Z');
    // 3 hours later: same classes -> both blocked by 12h cooldown
    const threeHoursLater = selectAlertsToSend(digest, afterSend, nowMs + 3 * 3_600_000, 12);
    expect(threeHoursLater).toEqual([]);

    // Escalation kalteng tinggi -> sangat-tinggi bypasses cooldown!
    const escalated: DigestFile = {
      ...digest,
      regions: [
        region('kalteng', 'Kalimantan Tengah', 'sangat-tinggi', 78),
        region('riau', 'Riau', 'sangat-tinggi', 80),
        region('sumsel', 'Sumatera Selatan', 'sedang', 38),
      ],
    };
    const escDecisions = selectAlertsToSend(escalated, afterSend, nowMs + 3 * 3_600_000, 12);
    expect(escDecisions.map((d) => ({ id: d.region.id, reason: d.reason }))).toEqual([
      { id: 'kalteng', reason: 'escalated' },
    ]);

    // 13 hours later: cooldown expired -> sends again
    const cooled = selectAlertsToSend(digest, afterSend, nowMs + 13 * 3_600_000, 12);
    expect(cooled.map((d) => d.region.id)).toEqual(['kalteng', 'riau']);
  });

  it('clears state entry when a previously alerted province cools below tinggi', () => {
    const cooledDigest: DigestFile = {
      ...digest,
      alertRegions: ['riau'],
      regions: [
        region('kalteng', 'Kalimantan Tengah', 'sedang', 42),
        region('riau', 'Riau', 'sangat-tinggi', 79),
      ],
    };
    const state: AlertState = {
      version: 1,
      sent: {
        kalteng: { cls: 'tinggi', sentAt: '2026-12-04T00:00:00Z' },
        riau: { cls: 'tinggi', sentAt: '2026-12-03T00:00:00Z' },
      },
    };
    const next = applySentAlerts(state, selectAlertsToSend(cooledDigest, state, nowMs, 12), '2026-12-04T03:00:00Z', cooledDigest);
    expect(next.sent.kalteng).toBeUndefined();
    expect(next.sent.riau?.cls).toBe('sangat-tinggi');
  });

  it('preserves alert state during temporary data outages when cls is null', () => {
    const outageDigest: DigestFile = {
      ...digest,
      alertRegions: [],
      regions: [region('kalteng', 'Kalimantan Tengah', null, null)],
    };
    const state: AlertState = {
      version: 1,
      sent: { kalteng: { cls: 'tinggi', sentAt: '2026-12-04T01:00:00Z' } },
    };
    const next = applySentAlerts(state, selectAlertsToSend(outageDigest, state, nowMs, 12), '2026-12-04T03:00:00Z', outageDigest);
    expect(next.sent.kalteng).toEqual({ cls: 'tinggi', sentAt: '2026-12-04T01:00:00Z' });
  });
});

describe('Telegram formatting & Webhook signing', () => {
  it('formats Telegram message with WIB time, PFVI, link, and mandatory caveat', () => {
    const msg = buildTelegramAlertText(digest.regions[0]!, digest);
    expect(msg).toContain('Kalimantan Tengah');
    expect(msg).toContain('10.00 WIB');
    expect(msg).toContain('tinggi');
    expect(msg).toContain('PFVI');
    expect(msg).toContain('165/300');
    expect(msg).toContain('https://katsugtgz.github.io/bara-karhutla/?wilayah=kalteng');
    expect(msg).toContain(MANDATORY_CAVEAT);
  });

  it('builds structured Webhook payload and HMAC-SHA256 signature', () => {
    const payload = buildWebhookPayload([digest.regions[0]!], digest);
    expect(payload.caveat).toBe(MANDATORY_CAVEAT);
    expect(payload.alerts).toHaveLength(1);
    const sig = signWebhookBody(JSON.stringify(payload), 'secret-key');
    expect(sig).toBe('sha256=2feaa5e21c8d0ca22cd66592afe54f1be38478c48c38cb4c3803fbfdf5d76989');
  });
});
