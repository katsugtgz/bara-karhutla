import { useEffect, useRef } from 'react';

export interface MapToolbarProps {
  hotspotWindow: '24h' | '7d';
  onHotspotWindow: (w: '24h' | '7d') => void;
  showPeat: boolean;
  onTogglePeat: () => void;
  showReports: boolean;
  onToggleReports: () => void;
}

/**
 * Map layer toolbar following modern-web-guidance `toolbar`:
 * native `focusgroup="toolbar wrap"` with a roving-tabindex fallback only where unsupported,
 * `aria-pressed` on toggle controls, and `aria-controls="pantau-map"`.
 */
export function MapToolbar({
  hotspotWindow,
  onHotspotWindow,
  showPeat,
  onTogglePeat,
  showReports,
  onToggleReports,
}: MapToolbarProps) {
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const bar = barRef.current;
    if (!bar || 'focusGroup' in HTMLElement.prototype) return;

    const getItems = () => Array.from(bar.querySelectorAll<HTMLButtonElement>('button'));
    const items = getItems();
    items.forEach((b, i) => {
      b.tabIndex = i === 0 ? 0 : -1;
    });

    const onFocusIn = (e: FocusEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target || target.tagName !== 'BUTTON') return;
      for (const b of getItems()) b.tabIndex = b === target ? 0 : -1;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const list = getItems();
      const idx = list.indexOf(document.activeElement as HTMLButtonElement);
      if (idx < 0) return;

      const rtl = getComputedStyle(bar).direction === 'rtl';
      let next = -1;
      if (e.key === 'ArrowRight') next = (idx + (rtl ? -1 : 1) + list.length) % list.length;
      else if (e.key === 'ArrowLeft') next = (idx + (rtl ? 1 : -1) + list.length) % list.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = list.length - 1;
      else return;

      e.preventDefault();
      list[next]?.focus();
    };

    bar.addEventListener('focusin', onFocusIn);
    bar.addEventListener('keydown', onKeyDown);
    return () => {
      bar.removeEventListener('focusin', onFocusIn);
      bar.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  return (
    <div
      ref={barRef}
      className="map-toolbar"
      role="toolbar"
      aria-label="Kontrol lapisan peta"
      aria-controls="pantau-map"
      {...({ focusgroup: 'toolbar wrap' } as Record<string, string>)}
    >
      <div className="toolbar-group" role="group" aria-label="Rentang titik panas">
        <button
          type="button"
          className="toolbar-btn"
          aria-pressed={hotspotWindow === '24h'}
          onClick={() => onHotspotWindow('24h')}
        >
          24 jam
        </button>
        <button
          type="button"
          className="toolbar-btn"
          aria-pressed={hotspotWindow === '7d'}
          onClick={() => onHotspotWindow('7d')}
        >
          7 hari
        </button>
      </div>
      <span className="toolbar-sep" role="separator" aria-orientation="vertical" />
      <div className="toolbar-group" role="group" aria-label="Lapisan tambahan">
        <button type="button" className="toolbar-btn" aria-pressed={showPeat} onClick={onTogglePeat}>
          Lahan gambut
        </button>
        <button type="button" className="toolbar-btn" aria-pressed={showReports} onClick={onToggleReports}>
          Laporan warga
        </button>
      </div>
    </div>
  );
}
