import { formatWib } from './time.ts';
import type { DigestFile, DigestRegion, LiveData, RegionSummary, RiskClass } from './types.ts';

export const MANDATORY_CAVEAT =
  'Titik panas satelit bukan kebakaran yang terkonfirmasi dan bukan bukti siapa penyebabnya.';

const CLASS_LABEL: Record<RiskClass, string> = {
  rendah: 'rendah',
  sedang: 'sedang',
  tinggi: 'tinggi',
  'sangat-tinggi': 'sangat tinggi',
};

const fmt = new Intl.NumberFormat('id-ID');
const fmt1 = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });

const numStr = (v: number | null | undefined, unit = ''): string => {
  if (v === null || v === undefined || !Number.isFinite(v)) return 'tidak tersedia';
  return `${fmt.format(Math.round(v))}${unit ? ` ${unit}` : ''}`;
};

const rainStr = (v: number | null | undefined): string => {
  if (v === null || v === undefined || !Number.isFinite(v)) return 'tidak tersedia';
  return `${fmt1.format(v)} mm`;
};

/** Format one province's live risk briefing for WhatsApp / clipboard sharing. */
export function buildRegionShareText(region: RegionSummary, live: LiveData, pageUrl: string): string {
  const statusLine =
    region.score === null || region.cls === null || !region.range
      ? `Risiko ${region.name}: belum bisa dihitung`
      : `Risiko karhutla ${region.name}: ${CLASS_LABEL[region.cls]} (rentang ${fmt.format(Math.round(region.range[0]))}–${fmt.format(Math.round(region.range[1]))} dari 100, keyakinan ${region.confidence})`;

  const lines = [
    statusLine,
    `Pembaruan: ${formatWib(live.generatedAt)} (model ${live.modelVersion ?? 'v1'})`,
    `- Titik panas 24 jam: ${numStr(region.hotspots24h, 'lokasi unik ±1 km')}`,
    `- Hari tanpa hujan (median sel): ${numStr(region.medianDryDays, 'hari')}`,
    `- Hujan 30 hari (median sel): ${rainStr(region.medianRain30)}`,
    `- Indeks kekeringan KBDI: ${region.medianKbdi == null ? 'tidak tersedia' : `KBDI ${fmt.format(Math.round(region.medianKbdi))}`}`,
    `- Kerentanan gambut PFVI (peatfr): ${region.medianPfvi == null ? 'tidak tersedia' : `${fmt.format(Math.round(region.medianPfvi))}/300`}`,
  ];

  if (region.sipongi && region.sipongi.areaHa !== null) {
    lines.push(
      `- Luas indikatif terbakar SiPongi (${region.sipongi.periodLabel}): ${fmt1.format(region.sipongi.areaHa)} ha`,
    );
  }
  lines.push(`Peta & sumber: ${pageUrl}`, MANDATORY_CAVEAT);
  return lines.join('\n');
}

function toDigestRegion(r: RegionSummary): DigestRegion {
  return {
    id: r.id,
    name: r.name,
    score: r.score,
    range: r.range,
    cls: r.cls,
    confidence: r.confidence,
    hotspots24h: r.hotspots24h,
    hotspots7d: r.hotspots7d,
    medianDryDays: r.medianDryDays,
    medianRain30: r.medianRain30,
    medianKbdi: r.medianKbdi ?? null,
    medianPfvi: r.medianPfvi ?? null,
    meanPeatFraction: r.meanPeatFraction ?? null,
    sipongiAreaHa: r.sipongi?.areaHa ?? null,
  };
}

/** Build structured digest JSON + plain-Indonesian WhatsApp briefing sorted highest risk first. */
export function buildDigest(live: LiveData, siteUrl: string): DigestFile {
  const base = siteUrl.endsWith('/') ? siteUrl : `${siteUrl}/`;
  const sorted = [...live.regions].sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  const alertRegions = sorted.filter((r) => r.cls === 'tinggi' || r.cls === 'sangat-tinggi').map((r) => r.id);

  const lines = [
    `Ringkasan Bara (${formatWib(live.generatedAt)}, model ${live.modelVersion ?? 'v1'})`,
    ...sorted.map((r) => {
      const clsWord = r.cls ? CLASS_LABEL[r.cls] : 'tanpa data';
      const rng = r.range ? `${fmt.format(Math.round(r.range[0]))}–${fmt.format(Math.round(r.range[1]))}` : 'tidak tersedia';
      const hs = r.hotspots24h === null ? 'tidak tersedia' : `${fmt.format(r.hotspots24h)} titik`;
      const kbdi = r.medianKbdi == null ? 'KBDI t/a' : `KBDI ${fmt.format(Math.round(r.medianKbdi))}`;
      return `- ${r.name}: ${clsWord} (${rng}/100), ${hs} 24 jam, ${kbdi}`;
    }),
    `Pantau lengkap: ${base}`,
    MANDATORY_CAVEAT,
  ];

  return {
    version: 1,
    generatedAt: live.generatedAt,
    modelVersion: live.modelVersion ?? 'v1',
    siteUrl: base,
    alertRegions,
    regions: sorted.map(toDigestRegion),
    whatsappText: lines.join('\n'),
    caveat: MANDATORY_CAVEAT,
  };
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Generate valid Atom 1.0 feed for regions at tinggi / sangat-tinggi risk (or one calm status entry). */
export function buildAlertsAtomXml(live: LiveData, siteUrl: string): string {
  const base = siteUrl.endsWith('/') ? siteUrl : `${siteUrl}/`;
  const alerts = live.regions.filter((r) => r.cls === 'tinggi' || r.cls === 'sangat-tinggi');

  const entries =
    alerts.length > 0
      ? alerts.map((r) => {
          const url = `${base}?wilayah=${r.id}`;
          const title = `Bara: risiko ${CLASS_LABEL[r.cls!]} di ${r.name} (skor ${fmt.format(Math.round(r.score!))})`;
          const summary = buildRegionShareText(r, live, url);
          return [
            '  <entry>',
            `    <id>${escapeXml(`${url}#${live.generatedAt}`)}</id>`,
            `    <title>${escapeXml(title)}</title>`,
            `    <updated>${escapeXml(live.generatedAt)}</updated>`,
            `    <link rel="alternate" href="${escapeXml(url)}" />`,
            `    <summary type="text">${escapeXml(summary)}</summary>`,
            '  </entry>',
          ].join('\n');
        })
      : [
          [
            '  <entry>',
            `    <id>${escapeXml(`${base}#calm-${live.generatedAt}`)}</id>`,
            `    <title>${escapeXml('Bara: Tidak ada provinsi pada kelas risiko tinggi atau sangat tinggi')}</title>`,
            `    <updated>${escapeXml(live.generatedAt)}</updated>`,
            `    <link rel="alternate" href="${escapeXml(base)}" />`,
            `    <summary type="text">${escapeXml(
              `Pembaruan ${formatWib(live.generatedAt)}: ${live.regions.length} provinsi pantauan berada di kelas rendah/sedang atau menunggu data. ${MANDATORY_CAVEAT}`,
            )}</summary>`,
            '  </entry>',
          ].join('\n'),
        ];

  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<feed xmlns="http://www.w3.org/2005/Atom">',
    `  <id>${escapeXml(`${base}data/alerts.xml`)}</id>`,
    '  <title>Bara — Peringatan Dini Karhutla Indonesia</title>',
    `  <updated>${escapeXml(live.generatedAt)}</updated>`,
    `  <link rel="self" href="${escapeXml(`${base}data/alerts.xml`)}" />`,
    `  <link rel="alternate" href="${escapeXml(base)}" />`,
    ...entries,
    '</feed>',
    '',
  ].join('\n');
}
