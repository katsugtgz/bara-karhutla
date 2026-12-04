/**
 * Build public/data/regions.json and public/data/peat-cells.json from
 * Natural Earth admin-1 + Global Forest Watch Global Peatland Extent (v20230315).
 * - filter Indonesia, keep 7 priority peatland provinces
 * - mapshaper -simplify 8% keep-shapes
 * - snap each region bbox to the shared 0.5° grid, keep cells whose centre
 *   falls inside the (simplified) polygon
 * - sample GFW zoom-7 RGBA peatland tiles into each 0.5° cell + 0.125° peat-cells.json
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Feature, MultiPolygon, Polygon } from 'geojson';
import { makeGrid, pointInGeometry } from '../src/lib/geo.ts';
import { decodeRgbaPng, extractPeatGrid, samplePeatFractionForBbox, tilesForBbox, type TileMap } from '../src/lib/peat.ts';
import type { PeatCellsFile, RegionId, RegionsFile } from '../src/lib/types.ts';

const NE_URL =
  'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_1_states_provinces.geojson';
const GFW_PEAT_SOURCE = {
  name: 'Global Forest Watch — Global Peatland Extent v20230315 (WRI / CIFOR)',
  url: 'https://data.globalforestwatch.org/',
  license: 'CC BY 4.0',
  note: 'Fraksi tutupan gambut per sel dihitung dari raster zoom 7 GFW Peatlands (v20230315); tidak membuktikan kedalaman atau tinggi muka air terkini.',
};
const GFW_TILE_URL = (z: number, x: number, y: number) =>
  `https://tiles.globalforestwatch.org/gfw_peatlands/v20230315/is/${z}/${x}/${y}.png`;

const PEAT_ZOOM = 7;
const PEAT_STEP = 0.125;
const PEAT_MIN_FRAC = 0.15;

const CACHE = resolve(process.cwd(), '.cache');
const TILE_CACHE = resolve(CACHE, 'peat-tiles');
const RAW = resolve(CACHE, 'ne_10m_admin_1.geojson');
const PICKED = resolve(CACHE, 'id7.geojson');
const SIMPLIFIED = resolve(CACHE, 'id7-simplified.geojson');
const OUT = resolve(process.cwd(), 'public/data/regions.json');
const OUT_PEAT = resolve(process.cwd(), 'public/data/peat-cells.json');

const REGIONS: { id: RegionId; neName: string; name: string }[] = [
  { id: 'kalteng', neName: 'Kalimantan Tengah', name: 'Kalimantan Tengah' },
  { id: 'riau', neName: 'Riau', name: 'Riau' },
  { id: 'sumsel', neName: 'Sumatera Selatan', name: 'Sumatera Selatan' },
  { id: 'jambi', neName: 'Jambi', name: 'Jambi' },
  { id: 'kalbar', neName: 'Kalimantan Barat', name: 'Kalimantan Barat' },
  { id: 'kalsel', neName: 'Kalimantan Selatan', name: 'Kalimantan Selatan' },
  { id: 'kaltim', neName: 'Kalimantan Timur', name: 'Kalimantan Timur' },
];

const snap = (v: number, dir: 'floor' | 'ceil') => {
  const f = Math.floor(v * 2) / 2;
  return dir === 'floor' ? f : f === v ? v : f + 0.5;
};

function bboxOf(geom: Polygon | MultiPolygon): [number, number, number, number] {
  const rings = geom.type === 'Polygon' ? [geom.coordinates[0]!] : geom.coordinates.map((p) => p[0]!);
  let w = 180,
    s = 90,
    e = -180,
    n = -90;
  for (const ring of rings) {
    for (const [x, y] of ring) {
      w = Math.min(w, x!);
      s = Math.min(s, y!);
      e = Math.max(e, x!);
      n = Math.max(n, y!);
    }
  }
  return [w, s, e, n];
}

async function fetchTile(z: number, x: number, y: number): Promise<Buffer | null> {
  const cached = resolve(TILE_CACHE, `${z}_${x}_${y}.png`);
  const emptyMarker = resolve(TILE_CACHE, `${z}_${x}_${y}.empty`);
  if (existsSync(emptyMarker)) return null;
  if (existsSync(cached) && statSync(cached).size > 0) return readFileSync(cached);

  const url = GFW_TILE_URL(z, x, y);
  let lastErr: unknown;
  for (let attempt = 0; attempt <= 2; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      if (res.status === 404 || res.status === 204) {
        writeFileSync(emptyMarker, '');
        return null;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      writeFileSync(cached, buf);
      return buf;
    } catch (err) {
      lastErr = err;
      if (attempt < 2) await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
    }
  }
  throw lastErr;
}

async function main() {
  mkdirSync(CACHE, { recursive: true });
  mkdirSync(TILE_CACHE, { recursive: true });
  mkdirSync(resolve(OUT, '..'), { recursive: true });

  if (!existsSync(RAW)) {
    console.log(`downloading ${NE_URL} …`);
    const res = await fetch(NE_URL, { signal: AbortSignal.timeout(120_000) });
    if (!res.ok) throw new Error(`download failed: ${res.status}`);
    writeFileSync(RAW, Buffer.from(await res.arrayBuffer()));
  }

  type Admin1Props = { name?: string; admin?: string };
  const fc = JSON.parse(readFileSync(RAW, 'utf8')) as {
    features: Feature<MultiPolygon | Polygon, Admin1Props>[];
  };
  const picked = REGIONS.map((r) => {
    const f = fc.features.find(
      (feat) =>
        (feat.properties?.admin === 'Indonesia' || feat.properties?.admin === 'ID') &&
        (feat.properties?.name ?? '').toLowerCase() === r.neName.toLowerCase(),
    );
    if (!f) {
      const idNames = fc.features
        .filter((feat) => feat.properties?.admin === 'Indonesia')
        .map((feat) => feat.properties?.name)
        .join(', ');
      throw new Error(`region "${r.neName}" not found. Indonesia names: ${idNames}`);
    }
    return { ...f, properties: { name: r.neName, regionId: r.id } };
  });
  writeFileSync(PICKED, JSON.stringify({ type: 'FeatureCollection', features: picked }));

  console.log('simplifying with mapshaper …');
  const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  execFileSync(
    npxCmd,
    ['-y', 'mapshaper', PICKED, '-simplify', '8%', 'keep-shapes', '-clean', '-o', 'precision=0.001', 'format=geojson', SIMPLIFIED],
    { stdio: 'inherit', shell: process.platform === 'win32' },
  );

  const simp = JSON.parse(readFileSync(SIMPLIFIED, 'utf8')) as {
    features: Feature<MultiPolygon | Polygon, { regionId: string }>[];
  };

  // Build union bbox across all 7 provinces to fetch zoom-7 peatland PNG tiles once.
  let uw = 180,
    us = 90,
    ue = -180,
    un = -90;
  const regionGeoms = REGIONS.map((r) => {
    const f = simp.features.find((feat) => feat.properties.regionId === r.id)!;
    const [w, s, e, n] = bboxOf(f.geometry);
    const bbox: [number, number, number, number] = [snap(w, 'floor'), snap(s, 'floor'), snap(e, 'ceil'), snap(n, 'ceil')];
    uw = Math.min(uw, bbox[0]);
    us = Math.min(us, bbox[1]);
    ue = Math.max(ue, bbox[2]);
    un = Math.max(un, bbox[3]);
    return { r, geom: f.geometry, bbox };
  });

  const neededTiles = tilesForBbox([uw, us, ue, un], PEAT_ZOOM);
  console.log(`fetching ${neededTiles.length} GFW peatland tiles (z=${PEAT_ZOOM}) …`);
  const tileMap: TileMap = new Map();
  for (const { x, y } of neededTiles) {
    const buf = await fetchTile(PEAT_ZOOM, x, y);
    tileMap.set(`${x},${y}`, buf ? decodeRgbaPng(buf) : null);
  }

  const regionsOut: RegionsFile['regions'] = regionGeoms.map(({ r, geom, bbox }) => {
    const cells = makeGrid(r.id, bbox)
      .filter((c) => pointInGeometry(c.center, geom))
      .map(({ id, row, col, bbox: cbox, center }) => ({
        id,
        row,
        col,
        bbox: cbox,
        center,
        peatFraction: samplePeatFractionForBbox(cbox, tileMap, PEAT_ZOOM),
      }));
    const meanPeat = cells.reduce((s, c) => s + c.peatFraction, 0) / Math.max(1, cells.length);
    console.log(`${r.name}: ${cells.length} sel 0,5° (rata-rata gambut ${(meanPeat * 100).toFixed(1)}%)`);
    return {
      id: r.id,
      name: r.name,
      geometry: geom,
      cells,
    };
  });

  const out: RegionsFile = {
    source: {
      name: 'Natural Earth admin-1 states provinces (1:10m, simplified 8%)',
      url: NE_URL,
      license: 'Public domain (naturalearthdata.com)',
    },
    peatSource: GFW_PEAT_SOURCE,
    regions: regionsOut,
  };

  writeFileSync(OUT, JSON.stringify(out));
  console.log(`wrote ${OUT} (minified, ${Math.round(JSON.stringify(out).length / 1024)} kB)`);

  const peatGrid = extractPeatGrid(regionsOut, tileMap, PEAT_ZOOM, PEAT_STEP, PEAT_MIN_FRAC);
  const peatFile: PeatCellsFile = {
    source: {
      name: GFW_PEAT_SOURCE.name,
      url: GFW_PEAT_SOURCE.url,
      license: GFW_PEAT_SOURCE.license,
    },
    step: PEAT_STEP,
    cells: peatGrid,
  };
  writeFileSync(OUT_PEAT, JSON.stringify(peatFile));
  console.log(`wrote ${OUT_PEAT} (${peatGrid.length} sel ${PEAT_STEP}°, ${Math.round(JSON.stringify(peatFile).length / 1024)} kB)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
