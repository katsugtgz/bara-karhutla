import { createHmac } from 'node:crypto';
import { MANDATORY_CAVEAT } from './digest.ts';
import { formatWib } from './time.ts';
import type { DigestFile, DigestRegion, RegionId } from './types.ts';

export interface AlertRecord {
  cls: 'tinggi' | 'sangat-tinggi';
  sentAt: string;
}

export interface AlertState {
  version: 1;
  sent: Partial<Record<RegionId, AlertRecord>>;
}

export interface AlertDecision {
  region: DigestRegion;
  reason: 'new' | 'escalated' | 'cooldown-expired';
}

const fmt = new Intl.NumberFormat('id-ID');
const isAlertClass = (cls: DigestRegion['cls']): cls is 'tinggi' | 'sangat-tinggi' =>
  cls === 'tinggi' || cls === 'sangat-tinggi';

/** Determine which high-risk provinces warrant an alert given anti-spam cooldown & escalations. */
export function selectAlertsToSend(
  digest: DigestFile,
  state: AlertState,
  nowMs: number,
  cooldownHours = 12,
): AlertDecision[] {
  const cooldownMs = Math.max(0, cooldownHours) * 3_600_000;
  const out: AlertDecision[] = [];

  for (const r of digest.regions) {
    if (!isAlertClass(r.cls) || r.score === null) continue;
    const prev = state.sent[r.id];
    if (!prev) {
      out.push({ region: r, reason: 'new' });
      continue;
    }
    if (prev.cls === 'tinggi' && r.cls === 'sangat-tinggi') {
      out.push({ region: r, reason: 'escalated' });
      continue;
    }
    const prevMs = Date.parse(prev.sentAt);
    if (Number.isNaN(prevMs) || nowMs - prevMs >= cooldownMs) {
      out.push({ region: r, reason: 'cooldown-expired' });
    }
  }

  return out;
}

/** Record sent alerts into AlertState and clear provinces that cooled below 'tinggi'. */
export function applySentAlerts(
  prevState: AlertState,
  sent: AlertDecision[],
  nowIso: string,
  currentDigest?: DigestFile,
): AlertState {
  const nextSent: Partial<Record<RegionId, AlertRecord>> = { ...prevState.sent };
  if (currentDigest) {
    for (const r of currentDigest.regions) {
      // Preserve cooldown state when a region's class is null (unavailable data != cooled below tinggi).
      if (r.cls !== null && !isAlertClass(r.cls)) delete nextSent[r.id];
    }
  }
  for (const d of sent) {
    if (isAlertClass(d.region.cls)) {
      nextSent[d.region.id] = { cls: d.region.cls, sentAt: nowIso };
    }
  }
  return { version: 1, sent: nextSent };
}

/** Build grounded plain-Indonesian Telegram alert message with WIB time, PFVI, URL, and caveat. */
export function buildTelegramAlertText(region: DigestRegion, digest: DigestFile): string {
  const base = digest.siteUrl.endsWith('/') ? digest.siteUrl : `${digest.siteUrl}/`;
  const clsWord = region.cls === 'sangat-tinggi' ? 'sangat tinggi' : 'tinggi';
  const rangeStr = region.range
    ? `${fmt.format(Math.round(region.range[0]))}–${fmt.format(Math.round(region.range[1]))}/100`
    : 'tidak tersedia';
  const hsStr = region.hotspots24h === null ? 'tidak tersedia' : `${fmt.format(region.hotspots24h)} lokasi`;
  const kbdiStr = region.medianKbdi === null ? 'tidak tersedia' : `${fmt.format(Math.round(region.medianKbdi))}/800`;
  const pfviStr = region.medianPfvi === null ? 'tidak tersedia' : `${fmt.format(Math.round(region.medianPfvi))}/300`;

  return [
    `Peringatan Bara — ${region.name}: risiko ${clsWord} (${rangeStr}, keyakinan ${region.confidence})`,
    `Pembaruan: ${formatWib(digest.generatedAt)}`,
    `- Titik panas 24 jam: ${hsStr}`,
    `- Indeks KBDI (median): ${kbdiStr}`,
    `- PFVI (peatfr, mode cuaca): ${pfviStr}`,
    `Peta & sumber: ${base}?wilayah=${region.id}`,
    MANDATORY_CAVEAT,
  ].join('\n');
}

/** Structured JSON payload for external webhooks. */
export function buildWebhookPayload(regions: DigestRegion[], digest: DigestFile) {
  const base = digest.siteUrl.endsWith('/') ? digest.siteUrl : `${digest.siteUrl}/`;
  return {
    version: 1 as const,
    generatedAt: digest.generatedAt,
    modelVersion: digest.modelVersion,
    alerts: regions.map((r) => ({
      ...r,
      url: `${base}?wilayah=${r.id}`,
    })),
    caveat: MANDATORY_CAVEAT,
  };
}

/** Sign webhook JSON body using HMAC-SHA256 (`sha256=<hex>`). */
export function signWebhookBody(body: string, secret: string): string {
  return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
}
