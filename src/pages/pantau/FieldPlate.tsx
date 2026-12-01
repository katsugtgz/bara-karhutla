import { useMemo } from 'react';
import type { LiveData, RegionsFile, RiskClass } from '../../lib/types';

type Region = RegionsFile['regions'][number];
const ink: Record<RiskClass, string> = { rendah: '#cfdfe2', sedang: '#d9c79a', tinggi: '#c47f3a', 'sangat-tinggi': '#9e3b25' };
const names: Record<RiskClass, string> = { rendah: 'Rendah', sedang: 'Sedang', tinggi: 'Tinggi', 'sangat-tinggi': 'Sangat tinggi' };

/** Equirectangular locator near the equator. Scale the two axes together, preserve islands/holes. */
export function makePlate(region: Region) {
  const polygons = region.geometry.type === 'Polygon' ? [region.geometry.coordinates] : region.geometry.coordinates;
  const points = polygons.flat(2);
  const west = Math.min(...points.map(p => p[0]!)), east = Math.max(...points.map(p => p[0]!));
  const north = Math.max(...points.map(p => p[1]!)), south = Math.min(...points.map(p => p[1]!));
  const scale = Math.min(490 / (east - west || 1), 260 / (north - south || 1));
  const x = (lon: number) => (lon - (east + west) / 2) * scale + 340;
  const y = (lat: number) => ((north + south) / 2 - lat) * scale + 156;
  const path = polygons.map(poly => poly.map(ring => ring.map((p, i) => (i ? 'L' : 'M') + x(p[0]!).toFixed(1) + ' ' + y(p[1]!).toFixed(1)).join(' ') + 'Z').join(' ')).join(' ');
  return { x, y, path, west, east, north, south };
}
export function FieldPlate({ region, live, selected }: { region: Region; live: LiveData; selected: string | null }) {
  const p = useMemo(() => makePlate(region), [region]);
  const cells = useMemo(() => live.cells.filter(c => c.regionId === region.id), [live, region]);
  const current = cells.find(c => c.id === selected);
  const fmt = (n: number) => n.toLocaleString('id-ID', { maximumFractionDigits: 1 });
  return <div className="field-plate">
    <div className="plate-head"><span className="eyebrow">Lembar peta / {String(live.regions.findIndex(r => r.id === region.id) + 1).padStart(2, '0')}</span><span aria-hidden="true">N ↑</span></div>
    <h2>{region.name}</h2>
    <svg key={region.id} className="plate-art" viewBox="0 0 680 314" role="img" aria-label={'Peta kelas risiko per sel di ' + region.name + '. Daftar sel tersedia di bawah.'}>
      <defs><pattern id="plate-dots" width="8" height="8" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="#8aa092"/></pattern><clipPath id="plate-shape"><path d={p.path} clipRule="evenodd"/></clipPath></defs>
      {Array.from({ length: 15 }, (_, i) => Math.floor(p.west) - 4 + i).map(lon => <g key={lon}><path d={'M'+p.x(lon)+' 10v288'} className="graticule"/><text x={p.x(lon)+4} y="304">{lon}°</text></g>)}
      {Array.from({ length: 11 }, (_, i) => Math.floor(p.south) - 3 + i).map(lat => <g key={lat}><path d={'M16 '+p.y(lat)+'h648'} className="graticule"/><text x="18" y={p.y(lat)-4}>{Math.abs(lat)}° {lat < 0 ? 'LS' : 'LU'}</text></g>)}
      <path d={p.path} fill="url(#plate-dots)" fillRule="evenodd"/>
      <g clipPath="url(#plate-shape)">{cells.map(c => { const [w,s,e,n] = c.bbox; return <rect key={c.id} x={p.x(w)} y={p.y(n)} width={p.x(e)-p.x(w)} height={p.y(s)-p.y(n)} fill={c.cls ? ink[c.cls] : 'url(#plate-dots)'} stroke="#244138" strokeWidth=".9"/>; })}</g>
      <g clipPath="url(#plate-shape)" aria-hidden="true">{cells.filter(c => c.hotspots24h !== null && c.hotspots24h > 0).map(c => <circle key={c.id} cx={p.x((c.bbox[0]+c.bbox[2])/2)} cy={p.y((c.bbox[1]+c.bbox[3])/2)} r="4.8" fill="#f2611d" stroke="#271d13" strokeWidth="1.6" />)}</g>
      <path d={p.path} fill="none" stroke="#d7e8ce" strokeWidth="2" />
      {current && <g transform={'translate('+p.x((current.bbox[0]+current.bbox[2])/2)+' '+p.y((current.bbox[1]+current.bbox[3])/2)+')'}><circle r="8" fill="#18372c" stroke="white" strokeWidth="2"/><path d="M-3 0h6m-3-3v6" stroke="white"/></g>}
    </svg>
    <div className="plate-key" aria-label="Legenda kelas risiko">{(Object.keys(ink) as RiskClass[]).map(k => <span key={k}><i style={{ background: ink[k] }}/>{names[k]}</span>)}<span><i className="empty-key"/>Tanpa data</span><span><i className="hot-key"/>Sel dengan titik panas 24 jam</span></div>
    <p className="plate-note">{current ? 'Sel dipilih · '+ (current.score === null ? 'Tanpa skor' : 'Skor '+fmt(current.score)+'/100') : 'Grid 0,5° · Titik menandai sel, bukan lokasi persis. Batas: Natural Earth'}</p>
  </div>;
}
