import { useEffect, useRef, useState } from 'react';
import { buildRegionShareText } from '../../lib/digest';
import type { LiveData, RegionSummary } from '../../lib/types';

export interface ShareDigestProps {
  region: RegionSummary | null;
  live: LiveData | null;
}

function legacyCopy(text: string): boolean {
  const prev = document.activeElement as HTMLElement | null;
  const field = Object.assign(document.createElement('textarea'), { value: text });
  field.setAttribute('readonly', '');
  field.style.cssText = 'position:fixed;inset-block-start:0;opacity:0';
  document.body.append(field);
  field.select();
  try {
    return document.execCommand('copy');
  } finally {
    field.remove();
    prev?.focus({ preventScroll: true });
  }
}

/**
 * Operational digest share block following modern-web-guidance `copy-button`:
 * live status sits outside the button, never disables on feedback, uses \u00A0
 * deduplication so repeated announcements are still read by VoiceOver.
 */
export function ShareDigest({ region, live }: ShareDigestProps) {
  const [state, setState] = useState<'idle' | 'ok' | 'failed'>('idle');
  const [statusMsg, setStatusMsg] = useState('');
  const lastMsgRef = useRef('');
  const timerRef = useRef<number | undefined>(undefined);
  const base = import.meta.env.BASE_URL;

  useEffect(() => {
    return () => {
      if (timerRef.current !== undefined) window.clearTimeout(timerRef.current);
    };
  }, []);

  const report = (ok: boolean) => {
    window.clearTimeout(timerRef.current);
    let msg = ok ? 'Ringkasan tersalin' : 'Gagal menyalin';
    if (msg === lastMsgRef.current) msg += '\u00A0';
    lastMsgRef.current = msg;
    setState(ok ? 'ok' : 'failed');
    setStatusMsg('');
    requestAnimationFrame(() => setStatusMsg(msg));
    timerRef.current = window.setTimeout(() => {
      setState('idle');
      setStatusMsg('');
    }, 2500);
  };

  const handleCopy = async () => {
    if (!region || !live) {
      report(false);
      return;
    }
    const text = buildRegionShareText(region, live, window.location.href);
    try {
      await navigator.clipboard.writeText(text);
      report(true);
    } catch {
      report(legacyCopy(text));
    }
  };

  return (
    <section className="share-digest" aria-label="Ringkasan dan feed peringatan">
      <h2>Bagikan &amp; feed harian</h2>
      <div className="share-row">
        <button type="button" className="share-btn" data-state={state} onClick={() => void handleCopy()}>
          Salin ringkasan wilayah
        </button>
        <span className="copy-status" role="status" data-state={state}>
          {statusMsg}
        </span>
      </div>
      <p className="share-links">
        <a href={`${base}data/alerts.xml`}>Feed peringatan (Atom)</a>
        {' · '}
        <a href={`${base}data/digest.json`}>Ringkasan JSON</a>
      </p>
    </section>
  );
}
