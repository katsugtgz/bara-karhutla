/**
 * Alert dispatcher (runs optionally after fetch-live.ts in CI):
 * Reads public/data/digest.json + prior alert-state.json, evaluates cooldown & escalation
 * rules, dispatches Telegram / signed webhook notifications if configured, and writes
 * updated public/data/alert-state.json.
 *
 * Always exits 0 unless --dry-run / file handling encounters a programmer bug.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  applySentAlerts,
  buildTelegramAlertText,
  buildWebhookPayload,
  selectAlertsToSend,
  signWebhookBody,
  type AlertDecision,
  type AlertState,
} from '../src/lib/notifier.ts';
import type { DigestFile } from '../src/lib/types.ts';

const DATA = resolve(process.cwd(), 'public/data');
const DIGEST_PATH = resolve(DATA, 'digest.json');
const STATE_PATH = resolve(DATA, 'alert-state.json');

async function loadPrevState(remoteUrl?: string): Promise<AlertState> {
  const tryParse = (txt: string): AlertState | null => {
    try {
      const j = JSON.parse(txt) as AlertState;
      return j?.version === 1 && j.sent && typeof j.sent === 'object' ? j : null;
    } catch {
      return null;
    }
  };
  if (remoteUrl) {
    try {
      const r = await fetch(remoteUrl, { signal: AbortSignal.timeout(10_000) });
      if (r.ok) {
        const parsed = tryParse(await r.text());
        if (parsed) return parsed;
      }
    } catch {
      /* ignore missing seed */
    }
  }
  if (existsSync(STATE_PATH)) {
    const parsed = tryParse(readFileSync(STATE_PATH, 'utf8'));
    if (parsed) return parsed;
  }
  return { version: 1, sent: {} };
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  if (!existsSync(DIGEST_PATH)) {
    console.log('notify-alerts: digest.json belum ada; dilewati.');
    return;
  }
  const digest = JSON.parse(readFileSync(DIGEST_PATH, 'utf8')) as DigestFile;
  const nowIso = new Date().toISOString();
  const nowMs = Date.parse(nowIso);
  const cooldownHours = Number(process.env.ALERT_COOLDOWN_HOURS ?? 12) || 12;

  const prevState = await loadPrevState(process.env.PREVIOUS_ALERT_STATE_URL);
  const due = selectAlertsToSend(digest, prevState, nowMs, cooldownHours);

  if (due.length === 0) {
    const nextState = applySentAlerts(prevState, [], nowIso, digest);
    if (!dryRun) writeFileSync(STATE_PATH, JSON.stringify(nextState));
    console.log(`notify-alerts: tidak ada provinsi kelas tinggi/sangat-tinggi yang perlu dikirim (${dryRun ? 'dry-run' : 'state diperbarui'}).`);
    return;
  }

  const tgToken = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
  const tgChat = process.env.TELEGRAM_CHAT_ID?.trim() || '';
  const webhookUrl = process.env.ALERT_WEBHOOK_URL?.trim() || '';
  const webhookSecret = process.env.ALERT_WEBHOOK_SECRET?.trim() || '';

  if (dryRun || (!tgToken && !webhookUrl)) {
    console.log(`notify-alerts (${dryRun ? 'dry-run' : 'tanpa kanal aktif'}): ${due.length} peringatan siap:`);
    for (const d of due) {
      console.log(`--- [${d.reason}] ${d.region.id} ---\n${buildTelegramAlertText(d.region, digest)}`);
    }
    if (!dryRun) writeFileSync(STATE_PATH, JSON.stringify(applySentAlerts(prevState, [], nowIso, digest)));
    return;
  }

  const succeeded = new Set<AlertDecision>();

  if (tgToken && tgChat) {
    for (const d of due) {
      try {
        const res = await fetch(`https://api.telegram.org/bot${tgToken}/sendMessage`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            chat_id: tgChat,
            text: buildTelegramAlertText(d.region, digest),
            disable_web_page_preview: true,
          }),
          signal: AbortSignal.timeout(15_000),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        succeeded.add(d);
      } catch (err) {
        console.error(`notify-alerts telegram (${d.region.id}) gagal:`, String(err));
      }
    }
  }

  if (webhookUrl) {
    try {
      const body = JSON.stringify(buildWebhookPayload(due.map((d) => d.region), digest));
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      if (webhookSecret) headers['x-bara-signature-256'] = signWebhookBody(body, webhookSecret);
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers,
        body,
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      for (const d of due) succeeded.add(d);
    } catch (err) {
      console.error('notify-alerts webhook gagal:', String(err));
    }
  }

  const nextState = applySentAlerts(prevState, [...succeeded], nowIso, digest);
  writeFileSync(STATE_PATH, JSON.stringify(nextState));
  console.log(`notify-alerts: ${succeeded.size}/${due.length} peringatan terkirim.`);
}

main().catch((err) => {
  console.error('kesalahan notify-alerts:', err);
  process.exit(1);
});
