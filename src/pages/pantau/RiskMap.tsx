import { useEffect, useRef, useState } from 'react';
import { Map as MlMap, NavigationControl, Popup, setWorkerUrl, type GeoJSONSource, type LngLatLike, type MapLayerMouseEvent, type MapMouseEvent } from 'maplibre-gl';
// MapLibre 6 locates its worker next to its own module, which breaks once bundled.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { formatWib } from '../../lib/time';
import type { CellRisk, CitizenReport, LiveData, PeatCellsFile, RegionsFile } from '../../lib/types';

setWorkerUrl(workerUrl);

const SKY_HEX: Record<string, string> = {
  rendah: '#CFDFE2',
  sedang: '#D9C79A',
  tinggi: '#C47F3A',
  'sangat-tinggi': '#9E3B25',
};
const NO_DATA = '#D3D3CF';
const TEA = '#6B4423';
const TEA_DARK = '#B08B6A';
const PEAT = '#2A1D15';
const INK_DARK = '#EADFD3';
const SEDGE = '#4F6B43';
const SEDGE_DARK = '#93B283';
const EMBER = '#F2611D';
const POSITRON = 'https://tiles.openfreemap.org/styles/positron';
const DARK = 'https://tiles.openfreemap.org/styles/dark';

/** MapLibre's control labels and screen-reader names, in Bahasa Indonesia. */
const LOCALE_ID: Record<string, string> = {
  'Map.Title': 'Peta',
  'Popup.Close': 'Tutup',
  'NavigationControl.ZoomIn': 'Perbesar',
  'NavigationControl.ZoomOut': 'Perkecil',
  'NavigationControl.ResetBearing': 'Kembalikan arah utara',
  'AttributionControl.ToggleAttribution': 'Tampilkan atau sembunyikan atribusi',
  'AttributionControl.MapFeedback': 'Masukan untuk peta',
  'CooperativeGesturesHandler.WindowsHelpText': 'Tekan Ctrl sambil menggulir untuk memperbesar peta',
  'CooperativeGesturesHandler.MacHelpText': 'Tekan ⌘ sambil menggulir untuk memperbesar peta',
  'CooperativeGesturesHandler.MobileHelpText': 'Geser peta dengan dua jari',
};

const fmt = new Intl.NumberFormat('id-ID');
const fmt1 = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });
const fmt2 = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 });
const n = (v: number | null | undefined) => (v === null || v === undefined ? 'tidak tersedia' : fmt.format(Math.round(v)));
const n1 = (v: number | null | undefined) => (v === null || v === undefined ? 'tidak tersedia' : fmt1.format(v));
const n2 = (v: number | null | undefined) => (v === null || v === undefined ? 'tidak tersedia' : fmt2.format(v));

const MISSING_LABEL: Record<string, string> = {
  hotspots24h: 'titik panas 24 jam',
  kbdi: 'indeks KBDI',
  dryDays: 'hari tanpa hujan',
  rain30: 'hujan 30 hari',
  vpd: 'tek. uap kering (VPD)',
  peatDrought: 'gambut kering',
};

type Region = RegionsFile['regions'][number];

interface Refs {
  live: LiveData | null;
  region: Region | null;
  selected: string | null;
  peatCells: PeatCellsFile | null;
  reports: CitizenReport[];
  hotspotWindow: '24h' | '7d';
  showPeat: boolean;
  showReports: boolean;
  onSelectCell: (id: string) => void;
  openPopup?: (id: string, lngLat?: LngLatLike) => void;
}

function addPara(parent: HTMLElement, text: string, bold = false) {
  const p = document.createElement('p');
  if (bold) {
    const strong = document.createElement('strong');
    strong.textContent = text;
    p.appendChild(strong);
  } else {
    p.textContent = text;
  }
  parent.appendChild(p);
}

/** Build cell popup DOM safely using textContent (no HTML interpolation). */
function buildCellPopupDom(cell: CellRisk): HTMLElement {
  const wrap = document.createElement('div');
  const missing = cell.missing.map((m) => MISSING_LABEL[m] ?? m);
  const skor =
    cell.score === null
      ? 'Skor tidak bisa dihitung'
      : `Skor ${fmt.format(cell.score)} — ${cell.cls?.replace('-', ' ')} (rentang ${fmt.format(cell.range![0])}–${fmt.format(cell.range![1])} dari 100, keyakinan ${cell.confidence})`;
  addPara(wrap, skor, true);
  addPara(wrap, `Titik panas 24 jam: ${n(cell.hotspots24h)} · 7 hari: ${n(cell.hotspots7d)}`);
  const pfviTxt = cell.weather.pfvi == null ? 'tidak tersedia' : `${n(cell.weather.pfvi)}/300`;
  addPara(wrap, `KBDI: ${n(cell.weather.kbdi)} · PFVI (peatfr): ${pfviTxt} · VPD 7 hari: ${n2(cell.weather.vpdMax7d)} kPa`);
  addPara(wrap, `Hari tanpa hujan: ${n(cell.weather.dryDays)} · Hujan 30 hari: ${n1(cell.weather.rain30)} mm`);
  addPara(
    wrap,
    `Tutupan gambut sel: ${cell.peatFraction == null ? 'tidak tersedia' : `${fmt.format(Math.round(cell.peatFraction * 100))}%`}`,
  );
  addPara(wrap, `Sinyal kurang: ${missing.length ? missing.join(', ') : 'tidak ada'}`);
  addPara(wrap, 'Sel 0,5° × 0,5°. Titik panas bukan kebakaran terkonfirmasi.');
  return wrap;
}

/** Build PetaBencana citizen report popup DOM safely using textContent (prevents XSS). */
function buildReportPopupDom(props: Record<string, unknown>): HTMLElement {
  const wrap = document.createElement('div');
  const disaster = props.disaster === 'haze' ? 'kabut asap' : 'kebakaran';
  addPara(wrap, `Laporan warga (${disaster}): ${String(props.title ?? '')}`, true);
  const text = String(props.text ?? '').trim();
  if (text) addPara(wrap, text);
  const created = String(props.createdAt ?? '');
  addPara(wrap, `Dilaporkan: ${created ? formatWib(created) : 'tidak tersedia'} · Status: ${String(props.status ?? '—')}`);
  addPara(wrap, 'Sumber: PetaBencana.id (laporan warga, bukan verifikasi resmi lapangan).');
  return wrap;
}

function cellFc(region: Region, cells: CellRisk[]) {
  const byId = new Map(cells.map((c) => [c.id, c]));
  return {
    type: 'FeatureCollection' as const,
    features: region.cells.map((c) => {
      const [w, s, e, nn] = c.bbox;
      return {
        type: 'Feature' as const,
        properties: { id: c.id, cls: byId.get(c.id)?.cls ?? '' },
        geometry: { type: 'Polygon' as const, coordinates: [[[w, s], [e, s], [e, nn], [w, nn], [w, s]]] },
      };
    }),
  };
}

function hotspotFc(live: LiveData) {
  const nowMs = Date.parse(live.generatedAt);
  return {
    type: 'FeatureCollection' as const,
    features: live.hotspots.map((h) => ({
      type: 'Feature' as const,
      properties: { low: h.conf === 'l', ageH: (nowMs - Date.parse(h.t)) / 3_600_000 },
      geometry: { type: 'Point' as const, coordinates: [h.lon, h.lat] },
    })),
  };
}

function peatFc(peatCells: PeatCellsFile | null) {
  if (!peatCells) return { type: 'FeatureCollection' as const, features: [] };
  const half = peatCells.step / 2;
  return {
    type: 'FeatureCollection' as const,
    features: peatCells.cells.map(([lon, lat, frac]) => ({
      type: 'Feature' as const,
      properties: { frac },
      geometry: {
        type: 'Polygon' as const,
        coordinates: [
          [
            [lon - half, lat - half],
            [lon + half, lat - half],
            [lon + half, lat + half],
            [lon - half, lat + half],
            [lon - half, lat - half],
          ],
        ],
      },
    })),
  };
}

function reportsFc(reports: CitizenReport[]) {
  return {
    type: 'FeatureCollection' as const,
    features: reports.map((r) => ({
      type: 'Feature' as const,
      properties: {
        pkey: r.pkey,
        disaster: r.disaster,
        title: r.title,
        text: r.text,
        createdAt: r.createdAt,
        status: r.status,
      },
      geometry: { type: 'Point' as const, coordinates: [r.lon, r.lat] },
    })),
  };
}

const ID_LABEL = ['coalesce', ['get', 'name:id'], ['get', 'name']];

function preferIndonesianLabels(map: MlMap) {
  for (const layer of map.getStyle().layers ?? []) {
    if (layer.type !== 'symbol') continue;
    const tf = (layer.layout as Record<string, unknown> | undefined)?.['text-field'];
    if (tf === undefined) continue;
    const text = JSON.stringify(tf);
    if (!/name/.test(text) || /ref|housenumber/.test(text) || text === JSON.stringify(ID_LABEL)) continue;
    map.setLayoutProperty(layer.id, 'text-field', ID_LABEL as never);
  }
}

const selectedFilter = (id: string | null) => ['==', ['get', 'id'], id ?? ''];

function syncLayerVisibility(map: MlMap, refs: Refs) {
  const setVis = (id: string, visible: boolean) => {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none');
  };
  setVis('peat-fill', refs.showPeat);
  setVis('hotspots-older', refs.hotspotWindow === '7d');
  setVis('citizen-reports', refs.showReports);
}

function upsertSource(map: MlMap, id: string, data: GeoJSON.FeatureCollection) {
  const existing = map.getSource(id) as GeoJSONSource | undefined;
  if (!existing) map.addSource(id, { type: 'geojson', data });
  else existing.setData(data);
}

/** Add layers once per style load; update existing sources with setData. */
function applySources(map: MlMap, refs: Refs, dark: boolean) {
  if (!refs.region || !refs.live) return;
  upsertSource(map, 'cells', cellFc(refs.region, refs.live.cells));
  upsertSource(map, 'peat-cells', peatFc(refs.peatCells));
  upsertSource(map, 'region', {
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: {}, geometry: refs.region.geometry }],
  });
  upsertSource(map, 'hotspots', hotspotFc(refs.live));
  upsertSource(map, 'citizen-reports', reportsFc(refs.reports));

  const layers: unknown[] = [
    {
      id: 'cells-fill',
      type: 'fill',
      source: 'cells',
      paint: {
        'fill-color': ['match', ['get', 'cls'], ...Object.entries(SKY_HEX).flat(), NO_DATA],
        'fill-opacity': ['case', ['==', ['get', 'cls'], ''], dark ? 0.3 : 0.4, dark ? 0.38 : 0.55],
      },
    },
    {
      id: 'peat-fill',
      type: 'fill',
      source: 'peat-cells',
      layout: { visibility: refs.showPeat ? 'visible' : 'none' },
      paint: {
        'fill-color': dark ? SEDGE_DARK : SEDGE,
        'fill-opacity': ['*', ['get', 'frac'], 0.45],
        'fill-outline-color': dark ? SEDGE_DARK : PEAT,
      },
    },
    {
      id: 'cells-outline',
      type: 'line',
      source: 'cells',
      paint: { 'line-color': dark ? INK_DARK : TEA, 'line-opacity': 0.35, 'line-width': 0.5 },
    },
    {
      id: 'cells-selected',
      type: 'line',
      source: 'cells',
      filter: selectedFilter(refs.selected),
      paint: { 'line-color': dark ? INK_DARK : PEAT, 'line-width': 3 },
    },
    {
      id: 'region-outline',
      type: 'line',
      source: 'region',
      paint: { 'line-color': dark ? INK_DARK : PEAT, 'line-width': 1.5 },
    },
    {
      id: 'hotspots-older',
      type: 'circle',
      source: 'hotspots',
      layout: { visibility: refs.hotspotWindow === '7d' ? 'visible' : 'none' },
      filter: ['all', ['!', ['get', 'low']], ['>', ['get', 'ageH'], 24]],
      paint: { 'circle-color': EMBER, 'circle-radius': 2, 'circle-opacity': 0.45 },
    },
    {
      id: 'hotspots-24h',
      type: 'circle',
      source: 'hotspots',
      filter: ['all', ['!', ['get', 'low']], ['<=', ['get', 'ageH'], 24]],
      paint: {
        'circle-color': EMBER,
        'circle-radius': 3.5,
        'circle-opacity': 0.95,
        'circle-stroke-width': 1,
        'circle-stroke-color': PEAT,
      },
    },
    {
      // Citizen reports use ink/tea markers — --ember stays strictly reserved for hotspots.
      id: 'citizen-reports',
      type: 'circle',
      source: 'citizen-reports',
      layout: { visibility: refs.showReports ? 'visible' : 'none' },
      paint: {
        'circle-color': dark ? PEAT : '#FBEFE6',
        'circle-radius': 6,
        'circle-stroke-width': 2.5,
        'circle-stroke-color': dark ? TEA_DARK : PEAT,
      },
    },
  ];
  for (const layer of layers as { id: string }[]) {
    if (!map.getLayer(layer.id)) map.addLayer(layer as never);
  }
  syncLayerVisibility(map, refs);
}

export interface RiskMapProps {
  live: LiveData | null;
  region: Region | null;
  regionName: string;
  selected: string | null;
  flyToken: number;
  hotspotWindow: '24h' | '7d';
  showPeat: boolean;
  showReports: boolean;
  peatCells: PeatCellsFile | null;
  reports: CitizenReport[];
  onSelectCell: (id: string) => void;
}

/** One MapLibre instance for the component's lifetime; layers re-attach after style loads. */
export function RiskMap({
  live,
  region,
  regionName,
  selected,
  flyToken,
  hotspotWindow,
  showPeat,
  showReports,
  peatCells,
  reports,
  onSelectCell,
}: RiskMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const [ready, setReady] = useState(false);
  const refs = useRef<Refs>({
    live,
    region,
    selected,
    peatCells,
    reports,
    hotspotWindow,
    showPeat,
    showReports,
    onSelectCell,
  });
  const darkRef = useRef(window.matchMedia('(prefers-color-scheme: dark)').matches);

  useEffect(() => {
    refs.current.live = live;
    refs.current.region = region;
    refs.current.selected = selected;
    refs.current.peatCells = peatCells;
    refs.current.reports = reports;
    refs.current.hotspotWindow = hotspotWindow;
    refs.current.showPeat = showPeat;
    refs.current.showReports = showReports;
    refs.current.onSelectCell = onSelectCell;
  }, [live, region, selected, peatCells, reports, hotspotWindow, showPeat, showReports, onSelectCell]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const styleUrl = window.matchMedia('(prefers-color-scheme: dark)').matches ? DARK : POSITRON;
    const phoneMq = window.matchMedia('(pointer: coarse) and (max-width: 959px)');
    const map = new MlMap({
      container,
      style: styleUrl,
      center: [113, -1.2],
      zoom: 4.3,
      attributionControl: { compact: true },
      locale: LOCALE_ID,
      cooperativeGestures: phoneMq.matches,
    });
    mapRef.current = map;
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right');

    const popup: { current: Popup | null } = { current: null };
    const openPopup = (id: string, lngLat?: LngLatLike) => {
      const cell = refs.current.live?.cells.find((c) => c.id === id);
      if (!cell) return;
      const center = refs.current.region?.cells.find((c) => c.id === id)?.center;
      popup.current?.remove();
      popup.current = new Popup({ closeButton: true, maxWidth: '300px' })
        .setLngLat(lngLat ?? { lng: center?.[0] ?? 0, lat: center?.[1] ?? 0 })
        .setDOMContent(buildCellPopupDom(cell))
        .addTo(map);
    };
    refs.current.openPopup = openPopup;

    const onStyleData = () => {
      if (map.isStyleLoaded()) {
        applySources(map, refs.current, darkRef.current);
        preferIndonesianLabels(map);
      }
    };
    const onLoad = () => {
      applySources(map, refs.current, darkRef.current);
      preferIndonesianLabels(map);
      setReady(true);
    };
    const onReportClick = (e: MapLayerMouseEvent) => {
      const feat = e.features?.[0];
      if (!feat) return;
      popup.current?.remove();
      popup.current = new Popup({ closeButton: true, maxWidth: '300px' })
        .setLngLat(e.lngLat)
        .setDOMContent(buildReportPopupDom((feat.properties ?? {}) as Record<string, unknown>))
        .addTo(map);
    };
    const onCellClick = (e: MapLayerMouseEvent) => {
      if (map.queryRenderedFeatures(e.point, { layers: ['citizen-reports'] }).length > 0) return;
      const id = e.features?.[0]?.properties?.id;
      if (typeof id === 'string') {
        refs.current.onSelectCell(id);
        openPopup(id, e.lngLat);
      }
    };
    const onMapClick = (e: MapMouseEvent) => {
      if (map.queryRenderedFeatures(e.point, { layers: ['cells-fill', 'citizen-reports'] }).length === 0) {
        popup.current?.remove();
      }
    };
    const onEnter = () => (map.getCanvas().style.cursor = 'pointer');
    const onLeave = () => (map.getCanvas().style.cursor = '');

    map.on('styledata', onStyleData);
    map.on('load', onLoad);
    map.on('click', 'citizen-reports', onReportClick);
    map.on('click', 'cells-fill', onCellClick);
    map.on('click', onMapClick);
    map.on('mouseenter', 'cells-fill', onEnter);
    map.on('mouseleave', 'cells-fill', onLeave);
    map.on('mouseenter', 'citizen-reports', onEnter);
    map.on('mouseleave', 'citizen-reports', onLeave);

    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onScheme = (e: MediaQueryListEvent) => {
      darkRef.current = e.matches;
      map.setStyle(e.matches ? DARK : POSITRON);
    };
    mq.addEventListener('change', onScheme);
    const onPhone = (e: MediaQueryListEvent) => {
      if (e.matches) map.cooperativeGestures.enable();
      else map.cooperativeGestures.disable();
    };
    phoneMq.addEventListener('change', onPhone);

    return () => {
      mq.removeEventListener('change', onScheme);
      phoneMq.removeEventListener('change', onPhone);
      map.off('styledata', onStyleData);
      map.off('load', onLoad);
      map.off('click', 'citizen-reports', onReportClick);
      map.off('click', 'cells-fill', onCellClick);
      map.off('click', onMapClick);
      map.off('mouseenter', 'cells-fill', onEnter);
      map.off('mouseleave', 'cells-fill', onLeave);
      map.off('mouseenter', 'citizen-reports', onEnter);
      map.off('mouseleave', 'citizen-reports', onLeave);
      popup.current?.remove();
      map.remove();
      mapRef.current = null;
      setReady(false);
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (map && ready && live) applySources(map, refs.current, darkRef.current);
  }, [ready, live, region, peatCells, reports]);

  useEffect(() => {
    const map = mapRef.current;
    if (map && ready) syncLayerVisibility(map, refs.current);
  }, [ready, hotspotWindow, showPeat, showReports]);

  useEffect(() => {
    const map = mapRef.current;
    if (map && ready && map.getLayer('cells-selected')) map.setFilter('cells-selected', selectedFilter(selected) as never);
  }, [ready, selected]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !region) return;
    let w = 180,
      s = 90,
      e = -180,
      nn = -90;
    for (const c of region.cells) {
      w = Math.min(w, c.bbox[0]);
      s = Math.min(s, c.bbox[1]);
      e = Math.max(e, c.bbox[2]);
      nn = Math.max(nn, c.bbox[3]);
    }
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    map.fitBounds(
      [
        [w, s],
        [e, nn],
      ],
      { padding: 24, duration: reduced ? 0 : 600 },
    );
  }, [ready, region]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !selected || !live) return;
    const cell = live.cells.find((c) => c.id === selected);
    if (!cell) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const [w, s, e, nn] = cell.bbox;
    map.fitBounds(
      [
        [w, s],
        [e, nn],
      ],
      { padding: 64, maxZoom: 8, duration: reduced ? 0 : 600 },
    );
    refs.current.openPopup?.(cell.id);
  }, [flyToken]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div
      id="pantau-map"
      ref={containerRef}
      className="map-el"
      role="application"
      aria-label={`Peta risiko dan titik panas, ${regionName}`}
    />
  );
}
