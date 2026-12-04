import { useCallback, useEffect, useState } from 'react';
import { loadPantauBundle, type PantauBundle } from '../../lib/client-data';
import type { RegionId, RegionsFile } from '../../lib/types';

function readInitialRegion(regions: RegionsFile | null): RegionId {
  try {
    const v = new URLSearchParams(window.location.search).get('wilayah');
    if (v && regions?.regions.some((r) => r.id === v)) return v as RegionId;
  } catch {
    /* private mode etc. */
  }
  return 'kalteng';
}

export function usePantauData() {
  const [bundle, setBundle] = useState<PantauBundle | null>(null);
  const [regionId, setRegionId] = useState<RegionId>('kalteng');
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const ctrl = new AbortController();
    loadPantauBundle(import.meta.env.BASE_URL, ctrl.signal)
      .then((res) => {
        if (cancelled) return;
        setBundle(res);
        setRegionId(readInitialRegion(res.regionsFile));
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
      ctrl.abort();
    };
  }, [attempt]);

  const retry = useCallback(() => {
    setError(false);
    setAttempt((a) => a + 1);
    requestAnimationFrame(() => document.getElementById('konten')?.focus());
  }, []);

  return {
    live: bundle?.live ?? null,
    regionsFile: bundle?.regionsFile ?? null,
    peatCells: bundle?.peatCells ?? null,
    regionId,
    setRegionId,
    error,
    retry,
  };
}
