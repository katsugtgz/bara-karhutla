import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  decodeRgbaPng,
  extractPeatGrid,
  lonLatToTile,
  samplePeatFractionForBbox,
  tilePixelToLonLat,
  tilesForBbox,
  type DecodedPng,
} from './peat.ts';

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of buf) {
    c ^= b;
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 4, 'ascii');
  Buffer.from(data).copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

function buildRgbaPng(
  width: number,
  height: number,
  pixels: Uint8Array,
  filterType: 0 | 1 | 2 | 3 | 4 = 0,
): Buffer {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const bpp = 4;
  const stride = width * bpp;
  const raw = Buffer.alloc(height * (stride + 1));

  const paeth = (a: number, b: number, c: number) => {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };

  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = filterType;
    for (let x = 0; x < stride; x++) {
      const cur = pixels[y * stride + x]!;
      const a = x >= bpp ? pixels[y * stride + x - bpp]! : 0;
      const b = y > 0 ? pixels[(y - 1) * stride + x]! : 0;
      const c = x >= bpp && y > 0 ? pixels[(y - 1) * stride + x - bpp]! : 0;
      let enc = cur;
      if (filterType === 1) enc = (cur - a) & 255;
      else if (filterType === 2) enc = (cur - b) & 255;
      else if (filterType === 3) enc = (cur - ((a + b) >> 1)) & 255;
      else if (filterType === 4) enc = (cur - paeth(a, b, c)) & 255;
      raw[y * (stride + 1) + 1 + x] = enc;
    }
  }
  const idat = deflateSync(raw);
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

describe('peat tile math', () => {
  it('maps Palangka Raya coordinates at z=7 to tile (104, 64)', () => {
    expect(lonLatToTile(113.9, -2.2, 7)).toEqual({ x: 104, y: 64 });
  });

  it('tilePixelToLonLat round-trips inside tile bounds', () => {
    const [lon, lat] = tilePixelToLonLat(7, 104, 64, 128, 128, 256);
    expect(lon).toBeGreaterThan(112);
    expect(lon).toBeLessThan(116);
    expect(lat).toBeLessThan(0);
    expect(lat).toBeGreaterThan(-3);
    expect(lonLatToTile(lon, lat, 7)).toEqual({ x: 104, y: 64 });
  });

  it('tilesForBbox enumerates the exact 6 tiles overlapping a bounding box', () => {
    const tiles = tilesForBbox([112.0, -3.5, 115.5, -0.5], 7);
    expect(tiles).toEqual([
      { x: 103, y: 64 },
      { x: 104, y: 64 },
      { x: 105, y: 64 },
      { x: 103, y: 65 },
      { x: 104, y: 65 },
      { x: 105, y: 65 },
    ]);
  });
});

describe('decodeRgbaPng', () => {
  const sample = new Uint8Array([
    104, 114, 181, 0, 104, 114, 181, 128, 104, 114, 181, 255,
    104, 114, 181, 64, 104, 114, 181, 192, 104, 114, 181, 255,
  ]);

  it.each([0, 1, 2, 3, 4] as const)('decodes 3x2 RGBA PNG with filter type %i', (ft) => {
    const png = buildRgbaPng(3, 2, sample, ft);
    const decoded = decodeRgbaPng(png);
    expect(decoded.width).toBe(3);
    expect(decoded.height).toBe(2);
    expect(Array.from(decoded.rgba)).toEqual(Array.from(sample));
  });

  it('rejects non-PNG input and corrupt chunk CRC', () => {
    expect(() => decodeRgbaPng(Buffer.from('<html>error</html>'))).toThrow();
    const valid = buildRgbaPng(3, 2, sample, 0);
    const corrupted = Buffer.from(valid);
    // Flip a byte inside IDAT CRC/payload without updating CRC -> must throw CRC mismatch
    corrupted[valid.length - 18]! ^= 0xff;
    expect(() => decodeRgbaPng(corrupted)).toThrow(/CRC/i);
  });
});

describe('samplePeatFractionForBbox and extractPeatGrid', () => {
  const makeUniformTile = (alpha: number): DecodedPng => {
    const rgba = new Uint8Array(4 * 4 * 4);
    for (let i = 0; i < 16; i++) {
      rgba[i * 4] = 104;
      rgba[i * 4 + 1] = 114;
      rgba[i * 4 + 2] = 181;
      rgba[i * 4 + 3] = alpha;
    }
    return { width: 4, height: 4, rgba };
  };

  it('computes mean alpha/255 across mixed-alpha pixels inside bbox', () => {
    const rgba = new Uint8Array(4 * 4 * 4);
    for (let py = 0; py < 4; py++) {
      for (let px = 0; px < 4; px++) {
        const i = py * 4 + px;
        rgba[i * 4] = 104;
        rgba[i * 4 + 1] = 114;
        rgba[i * 4 + 2] = 181;
        // Checkerboard: half 0, half 204 (204/255 = 0.8) -> exact mean across 16 pixels = 0.4
        rgba[i * 4 + 3] = (px + py) % 2 === 0 ? 0 : 204;
      }
    }
    const tiles = new Map<string, DecodedPng | null>([['104,64', { width: 4, height: 4, rgba }]]);
    const [w, n] = tilePixelToLonLat(7, 104, 64, 0, 0, 4);
    const [e, s] = tilePixelToLonLat(7, 104, 64, 3, 3, 4);
    const frac = samplePeatFractionForBbox([w - 0.1, s - 0.1, e + 0.1, n + 0.1], tiles, 7);
    expect(frac).toBe(0.4);
  });

  it('treats missing/null ocean tiles as 0 peat', () => {
    const tiles = new Map<string, DecodedPng | null>([['104,64', null]]);
    expect(samplePeatFractionForBbox([113, -2.5, 113.5, -2.0], tiles, 7)).toBe(0);
  });

  it('extractPeatGrid clips sub-cells to non-rectangular polygon boundaries', () => {
    const tiles = new Map<string, DecodedPng | null>([['104,64', makeUniformTile(128)]]); // ~0.502 peat
    // L-shaped polygon: [113.0..113.5, -2.5..-2.0] minus NE quadrant [113.25..113.5, -2.25..-2.0]
    const regions = [
      {
        id: 'kalteng' as const,
        name: 'Kalimantan Tengah',
        geometry: {
          type: 'Polygon' as const,
          coordinates: [
            [
              [113.0, -2.5],
              [113.5, -2.5],
              [113.5, -2.25],
              [113.25, -2.25],
              [113.25, -2.0],
              [113.0, -2.0],
              [113.0, -2.5],
            ],
          ],
        },
        cells: [
          {
            id: 'kalteng:0:0',
            row: 0,
            col: 0,
            bbox: [113.0, -2.5, 113.5, -2.0] as [number, number, number, number],
            center: [113.25, -2.25] as [number, number],
          },
        ],
      },
    ];
    const bins = extractPeatGrid(regions, tiles, 7, 0.25, 0.15);
    expect(bins).toEqual([
      [113.125, -2.375, 0.5],
      [113.375, -2.375, 0.5],
      [113.125, -2.125, 0.5],
    ]);
    expect(extractPeatGrid(regions, tiles, 7, 0.25, 0.9)).toEqual([]);
  });
});
