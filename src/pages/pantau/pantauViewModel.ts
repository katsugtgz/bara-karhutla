import { SKY_CLASS_WORD, SKY_NUM } from '../../lib/sky';
import type { LiveData, RegionId, RegionsFile } from '../../lib/types';

const SIGNAL_WORD: Record<string, string> = {
  hotspots24h: 'titik panas 24 jam',
  kbdi: 'indeks KBDI',
  dryDays: 'hari tanpa hujan',
  rain30: 'hujan 30 hari',
  vpd: 'tek. uap kering (VPD)',
  peatDrought: 'gambut kering',
};

const fmt = new Intl.NumberFormat('id-ID');
const fmt1 = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });
const byId = <T extends { id: string }>(rows: T[]) => new Map(rows.map((r) => [r.id, r]));

export function derivePantauViewModel(live: LiveData | null, regionsFile: RegionsFile | null, regionId: RegionId) {
  const region = regionsFile?.regions.find((r) => r.id === regionId) ?? null;
  const summary = live?.regions.find((r) => r.id === regionId) ?? null;

  const topCells = !live || !region
    ? []
    : (() => {
        const cellById = byId(region.cells);
        return live.cells
          .filter((c) => c.regionId === regionId && c.score !== null)
          .sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || (b.hotspots24h ?? 0) - (a.hotspots24h ?? 0))
          .slice(0, 5)
          .map((c) => {
            const meta = cellById.get(c.id);
            const [lon, lat] = meta?.center ?? [(c.bbox[0] + c.bbox[2]) / 2, (c.bbox[1] + c.bbox[3]) / 2];
            const pos = `Sel ${fmt1.format(Math.abs(lat))}° ${lat < 0 ? 'LS' : 'LU'} ${fmt1.format(lon)}° BT`;
            const skor =
              c.score === null
                ? 'skor tidak bisa dihitung'
                : `skor ${fmt.format(Math.round(c.score))}, ${SKY_CLASS_WORD[c.cls ?? ''] ?? 'tanpa kelas'}`;
            const sky = c.cls ? (SKY_NUM[c.cls] ?? 0) : 0;
            return { id: c.id, pos, skor, sky };
          });
      })();

  const firms = live?.sources.filter((s) => s.id.startsWith('firms')) ?? [];
  const firmsFetchedAt = firms.reduce<string | null>(
    (acc, s) => (s.fetchedAt && (!acc || s.fetchedAt > acc) ? s.fetchedAt : acc),
    null,
  );
  const om = live?.sources.find((s) => s.id === 'open-meteo') ?? null;
  const nasaPower = live?.sources.find((s) => s.id === 'nasa-power') ?? null;
  const weatherRec = om?.status === 'ok' || om?.status === 'stale' ? om : (nasaPower ?? om);

  const firmsSource = {
    name: 'NASA FIRMS (VIIRS S-NPP, NOAA-20, NOAA-21, MODIS C6.1)',
    url: 'https://firms.modaps.eosdis.nasa.gov/',
    fetchedAt: firmsFetchedAt,
  };
  const weatherSource = {
    name: weatherRec?.id === 'nasa-power' ? 'NASA POWER (cadangan provinsi)' : 'Open-Meteo forecast API',
    url: weatherRec?.id === 'nasa-power' ? 'https://power.larc.nasa.gov/' : 'https://open-meteo.com/',
    fetchedAt: weatherRec?.fetchedAt ?? null,
  };

  const missingSignals: string[] = [];
  if (live && summary && summary.score === null) {
    const set = new Set<string>();
    for (const c of live.cells) if (c.regionId === regionId) for (const m of c.missing) set.add(m);
    for (const m of set) missingSignals.push(SIGNAL_WORD[m] ?? m);
  }

  return { region, summary, topCells, firmsSource, weatherSource, missingSignals };
}
