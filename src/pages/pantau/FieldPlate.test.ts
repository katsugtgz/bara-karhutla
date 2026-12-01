import { describe, expect, it } from 'vitest';
import regionFile from '../../../public/data/regions.json';
import { makePlate } from './FieldPlate';
import type { RegionsFile } from '../../lib/types';
const regions = (regionFile as RegionsFile).regions;
describe('regional locator', () => {
  it.each(regions)('fits the entire $name outline in its plate facing north', region => {
    const p = makePlate(region);
    expect(p.path).not.toMatch(/NaN|Infinity/);
    expect(p.x(p.west)).toBeGreaterThanOrEqual(90);
    expect(p.x(p.east)).toBeLessThanOrEqual(590);
    expect(p.y(p.north)).toBeLessThan(p.y(p.south));
    expect(p.y(p.north)).toBeGreaterThanOrEqual(25);
    expect(p.y(p.south)).toBeLessThanOrEqual(287);
    expect(p.path).toContain('Z');
  });
});
