import { useEffect, useState } from 'react';
import { loadKisahBundle, type KisahBundle } from '../../lib/client-data';
import { uniqueLocations } from '../../lib/unique';

export interface KisahLoaded extends KisahBundle {
  liveCount: number | null;
}

export function useKisahData() {
  const [bundle, setBundle] = useState<KisahLoaded | null>(null);
  const [dataFailed, setDataFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const ctrl = new AbortController();
    loadKisahBundle(import.meta.env.BASE_URL, ctrl.signal)
      .then((res) => {
        if (cancelled) return;
        setBundle({
          ...res,
          liveCount: res.live ? uniqueLocations(res.live.hotspots, Date.now(), 168) : null,
        });
      })
      .catch(() => {
        if (!cancelled) setDataFailed(true);
      });
    return () => {
      cancelled = true;
      ctrl.abort();
    };
  }, []);

  return { bundle, dataFailed };
}
