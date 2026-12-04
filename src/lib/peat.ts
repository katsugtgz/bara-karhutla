import { inflateSync } from 'node:zlib';
import { pointInGeometry } from './geo.ts';
import type { RegionsFile } from './types.ts';

export interface DecodedPng {
  width: number;
  height: number;
  rgba: Uint8Array;
}

export type TileMap = Map<string, DecodedPng | null>;

const PNG_SIG = [137, 80, 78, 71, 13, 10, 26, 10];

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of buf) {
    c ^= b;
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** Decode an 8-bit non-interlaced RGBA PNG buffer without external native deps, verifying chunk CRCs. */
export function decodeRgbaPng(bytes: Uint8Array): DecodedPng {
  if (bytes.length < 33 || PNG_SIG.some((v, i) => bytes[i] !== v)) {
    throw new Error('Berkas bukan PNG yang valid');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idats: Uint8Array[] = [];

  let pos = 8;
  while (pos + 12 <= bytes.length) {
    const len = view.getUint32(pos, false);
    const type = String.fromCharCode(bytes[pos + 4]!, bytes[pos + 5]!, bytes[pos + 6]!, bytes[pos + 7]!);
    const dataStart = pos + 8;
    const dataEnd = dataStart + len;
    if (dataEnd + 4 > bytes.length) break;
    const expectedCrc = view.getUint32(dataEnd, false);
    const actualCrc = crc32(bytes.subarray(pos + 4, dataEnd));
    if (actualCrc !== expectedCrc) {
      throw new Error(`CRC chunk PNG ${type} tidak cocok`);
    }

    if (type === 'IHDR' && len >= 13) {
      width = view.getUint32(dataStart, false);
      height = view.getUint32(dataStart + 4, false);
      bitDepth = bytes[dataStart + 8]!;
      colorType = bytes[dataStart + 9]!;
      interlace = bytes[dataStart + 12]!;
    } else if (type === 'IDAT') {
      idats.push(bytes.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      break;
    }
    pos = dataEnd + 4;
  }

  if (width <= 0 || height <= 0 || idats.length === 0) {
    throw new Error('PNG tidak memiliki IHDR atau IDAT yang lengkap');
  }
  if (bitDepth !== 8 || colorType !== 6 || interlace !== 0) {
    throw new Error(`Format PNG belum didukung (bit=${bitDepth}, color=${colorType}, interlace=${interlace})`);
  }

  const raw = inflateSync(Buffer.concat(idats));
  const bpp = 4;
  const stride = width * bpp;
  if (raw.length < height * (stride + 1)) {
    throw new Error('Data IDAT PNG terpotong');
  }

  const out = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const ft = raw[y * (stride + 1)]!;
    const rowIn = y * (stride + 1) + 1;
    const rowOut = y * stride;
    for (let x = 0; x < stride; x++) {
      const v = raw[rowIn + x]!;
      const a = x >= bpp ? out[rowOut + x - bpp]! : 0;
      const b = y > 0 ? out[rowOut - stride + x]! : 0;
      const c = x >= bpp && y > 0 ? out[rowOut - stride + x - bpp]! : 0;
      let val = v;
      if (ft === 1) val = (v + a) & 255;
      else if (ft === 2) val = (v + b) & 255;
      else if (ft === 3) val = (v + ((a + b) >> 1)) & 255;
      else if (ft === 4) val = (v + paeth(a, b, c)) & 255;
      else if (ft !== 0) throw new Error(`Filter scanline PNG tidak dikenal: ${ft}`);
      out[rowOut + x] = val;
    }
  }
  return { width, height, rgba: out };
}

/** Slippy-map Web Mercator tile coordinates for (lon, lat) at zoom z. */
export function lonLatToTile(lon: number, lat: number, z: number): { x: number; y: number } {
  const n = 2 ** z;
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const latRad = (clampedLat * Math.PI) / 180;
  const x = Math.max(0, Math.min(n - 1, Math.floor(((lon + 180) / 360) * n)));
  const y = Math.max(
    0,
    Math.min(n - 1, Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n)),
  );
  return { x, y };
}

/** Convert pixel center (px, py) within a tile back to [lon, lat]. */
export function tilePixelToLonLat(
  z: number,
  x: number,
  y: number,
  px: number,
  py: number,
  tileSize = 256,
): [number, number] {
  const n = 2 ** z;
  const lon = ((x + (px + 0.5) / tileSize) / n) * 360 - 180;
  const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + (py + 0.5) / tileSize)) / n)));
  const lat = (latRad * 180) / Math.PI;
  return [lon, lat];
}

function lonLatToTileFraction(lon: number, lat: number, z: number): { fx: number; fy: number } {
  const n = 2 ** z;
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const latRad = (clampedLat * Math.PI) / 180;
  const fx = ((lon + 180) / 360) * n;
  const fy = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return { fx, fy };
}

/** Enumerate all tiles intersecting bbox [w, s, e, n]. */
export function tilesForBbox(bbox: [number, number, number, number], z: number): { x: number; y: number }[] {
  const [w, s, e, n] = bbox;
  const tl = lonLatToTile(w, n, z);
  const br = lonLatToTile(e, s, z);
  const out: { x: number; y: number }[] = [];
  for (let y = tl.y; y <= br.y; y++) {
    for (let x = tl.x; x <= br.x; x++) {
      out.push({ x, y });
    }
  }
  return out;
}

/** Mean GFW peat fraction (0..1, alpha / 255) over pixels inside bbox [w, s, e, n]. */
export function samplePeatFractionForBbox(bbox: [number, number, number, number], tiles: TileMap, z = 7): number {
  const [w, s, e, n] = bbox;
  const needed = tilesForBbox(bbox, z);
  let sumAlpha = 0;
  let pixelCount = 0;

  for (const { x, y } of needed) {
    const tile = tiles.get(`${x},${y}`);
    if (!tile) {
      // Null / ocean tile: estimate pixel count proportionally so ocean-bordering cells aren't over-weighted.
      const fx0 = Math.max(0, lonLatToTileFraction(w, n, z).fx - x);
      const fx1 = Math.min(1, lonLatToTileFraction(e, s, z).fx - x);
      const fy0 = Math.max(0, lonLatToTileFraction(w, n, z).fy - y);
      const fy1 = Math.min(1, lonLatToTileFraction(e, s, z).fy - y);
      const est = Math.max(0, Math.round((fx1 - fx0) * 256)) * Math.max(0, Math.round((fy1 - fy0) * 256));
      pixelCount += est;
      continue;
    }

    const { width, height, rgba } = tile;
    const tlFrac = lonLatToTileFraction(w, n, z);
    const brFrac = lonLatToTileFraction(e, s, z);
    const px0 = Math.max(0, Math.floor((tlFrac.fx - x) * width));
    const px1 = Math.min(width - 1, Math.ceil((brFrac.fx - x) * width));
    const py0 = Math.max(0, Math.floor((tlFrac.fy - y) * height));
    const py1 = Math.min(height - 1, Math.ceil((brFrac.fy - y) * height));

    for (let py = py0; py <= py1; py++) {
      for (let px = px0; px <= px1; px++) {
        const [lon, lat] = tilePixelToLonLat(z, x, y, px, py, width);
        if (lon < w || lon > e || lat < s || lat > n) continue;
        sumAlpha += rgba[(py * width + px) * 4 + 3]!;
        pixelCount++;
      }
    }
  }

  if (pixelCount === 0) {
    // Fallback when bbox is smaller than 1 tile pixel: sample the single pixel at bbox center.
    const cx = (w + e) / 2;
    const cy = (s + n) / 2;
    const { x, y } = lonLatToTile(cx, cy, z);
    const tile = tiles.get(`${x},${y}`);
    if (!tile) return 0;
    const f = lonLatToTileFraction(cx, cy, z);
    const px = Math.max(0, Math.min(tile.width - 1, Math.floor((f.fx - x) * tile.width)));
    const py = Math.max(0, Math.min(tile.height - 1, Math.floor((f.fy - y) * tile.height)));
    return Math.round((tile.rgba[(py * tile.width + px) * 4 + 3]! / 255) * 1000) / 1000;
  }

  return Math.round((sumAlpha / (pixelCount * 255)) * 1000) / 1000;
}

/** Extract compact sub-cell peat bins [lonCenter, latCenter, fraction] inside monitored regions. */
export function extractPeatGrid(
  regions: RegionsFile['regions'],
  tiles: TileMap,
  z = 7,
  step = 0.125,
  minFraction = 0.15,
): [number, number, number][] {
  const seen = new Set<string>();
  const bins: [number, number, number][] = [];
  const round = (v: number) => Math.round(v * 10000) / 10000;

  for (const r of regions) {
    for (const c of r.cells) {
      const [cw, cs, ce, cn] = c.bbox;
      for (let y = cs; y < cn - 1e-9; y += step) {
        for (let x = cw; x < ce - 1e-9; x += step) {
          const cx = round(x + step / 2);
          const cy = round(y + step / 2);
          const key = `${cx},${cy}`;
          if (seen.has(key)) continue;
          seen.add(key);
          if (!pointInGeometry([cx, cy], r.geometry)) continue;
          const frac = samplePeatFractionForBbox([x, y, Math.min(ce, x + step), Math.min(cn, y + step)], tiles, z);
          if (frac >= minFraction) {
            bins.push([cx, cy, Math.round(frac * 100) / 100]);
          }
        }
      }
    }
  }
  bins.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  return bins;
}
