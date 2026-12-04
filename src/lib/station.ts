import { parseIndonesianNumber } from './comparative.ts';
import { percentile } from './risk.ts';

export interface ParsedStationSeries {
  dates: string[];
  waterTableM: (number | null)[];
  soilMoisturePct: (number | null)[];
  rainMm: (number | null)[];
  tempMaxC: (number | null)[];
  waterTableUnitDetected: 'm' | 'cm';
  rows: number;
}

export interface ParseStationCsvOptions {
  waterTableUnit?: 'auto' | 'm' | 'cm';
}

const normalizeHeader = (raw: string): string =>
  raw
    .trim()
    .toLowerCase()
    .replace(/^\ufeff/, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

function splitDelimitedLine(line: string, delim: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (ch === delim && !inQuotes) {
      out.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  out.push(cur.trim());
  return out;
}

const MISSING_TOKENS = new Set(['', '-', '—', 'na', 'n/a', 'null', 'nan', 'tidak tersedia']);

function parseCellNumber(raw: string | undefined, commaDecimal: boolean): number | null {
  if (raw === undefined) return null;
  const trimmed = raw.trim();
  if (MISSING_TOKENS.has(trimmed.toLowerCase())) return null;
  if (commaDecimal) return parseIndonesianNumber(trimmed);
  const cleaned = Number(trimmed);
  return Number.isFinite(cleaned) ? cleaned : parseIndonesianNumber(trimmed);
}

function findColumnIndex(headers: string[], aliases: readonly string[]): number {
  for (const a of aliases) {
    const exact = headers.indexOf(a);
    if (exact !== -1) return exact;
  }
  return headers.findIndex((h) => aliases.some((a) => h.startsWith(`${a}_`) || h.endsWith(`_${a}`)));
}

/**
 * Parse field/SIPALAGA-style CSV daily station observations (dates, water table, soil moisture, rain, temp)
 * into clean arrays preserving missing values as `null` and converting cm water table values to meters.
 */
export function parseStationCsv(csvText: string, opts: ParseStationCsvOptions = {}): ParsedStationSeries {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length < 2) {
    throw new Error('CSV stasiun wajib memiliki header dan minimal 1 baris data.');
  }

  const headerLine = lines[0]!;
  const delim = headerLine.split(';').length > headerLine.split(',').length ? ';' : ',';
  const rawHeaders = splitDelimitedLine(headerLine, delim);
  const headers = rawHeaders.map(normalizeHeader);

  const dateIdx = findColumnIndex(headers, ['tanggal', 'tgl', 'date', 'waktu', 'time']);
  const wtIdx = findColumnIndex(headers, ['tma', 'wt', 'water_table', 'water_table_m', 'water_table_cm', 'tinggi_muka_air', 'muka_air', 'gwl']);
  const smIdx = findColumnIndex(headers, ['kelembapan_tanah', 'sm', 'soil_moisture', 'soil_moisture_pct', 'kadar_air']);
  const rfIdx = findColumnIndex(headers, ['hujan', 'rf', 'rain', 'rain_mm', 'precip', 'curah_hujan', 'ch']);
  const tempIdx = findColumnIndex(headers, ['suhu_maks', 'temp_max', 't_max', 'tmax', 'suhu_max', 'suhu', 'temp', 'temperature']);

  if (wtIdx === -1 || smIdx === -1 || rfIdx === -1 || tempIdx === -1) {
    throw new Error(
      'Header CSV belum lengkap: kolom wajib meliputi tinggi muka air (tma/wt), kelembapan tanah (sm), hujan (hujan/rf), dan suhu (suhu/temp).',
    );
  }

  const dates: string[] = [];
  const rawWt: (number | null)[] = [];
  const soilMoisturePct: (number | null)[] = [];
  const rainMm: (number | null)[] = [];
  const tempMaxC: (number | null)[] = [];
  const commaDecimal = delim === ';';

  for (let i = 1; i < lines.length; i++) {
    const cols = splitDelimitedLine(lines[i]!, delim);
    dates.push(dateIdx !== -1 && cols[dateIdx] ? cols[dateIdx]! : `hari-${i}`);
    rawWt.push(parseCellNumber(cols[wtIdx], commaDecimal));
    soilMoisturePct.push(parseCellNumber(cols[smIdx], commaDecimal));
    rainMm.push(parseCellNumber(cols[rfIdx], commaDecimal));
    tempMaxC.push(parseCellNumber(cols[tempIdx], commaDecimal));
  }

  const mode = opts.waterTableUnit ?? 'auto';
  const wtHeader = headers[wtIdx] ?? '';
  let detectedUnit: 'm' | 'cm' = 'm';
  if (mode === 'cm' || mode === 'm') {
    detectedUnit = mode;
  } else if (wtHeader.endsWith('_cm') || wtHeader === 'cm') {
    detectedUnit = 'cm';
  } else if (wtHeader.endsWith('_m') || wtHeader === 'm') {
    detectedUnit = 'm';
  } else {
    const absValid = rawWt.filter((v): v is number => v !== null && Number.isFinite(v)).map(Math.abs);
    if (absValid.length > 0) {
      if (percentile(absValid, 50) > 5) {
        detectedUnit = 'cm';
      } else {
        throw new Error(
          'Satuan tinggi muka air ambigu (median <= 5 tanpa label _m/_cm). Tandai header kolom (tma_m atau tma_cm) atau atur waterTableUnit.',
        );
      }
    }
  }

  const waterTableM = rawWt.map((v) =>
    v === null ? null : detectedUnit === 'cm' ? Math.round((v / 100) * 10_000) / 10_000 : v,
  );

  return {
    dates,
    waterTableM,
    soilMoisturePct,
    rainMm,
    tempMaxC,
    waterTableUnitDetected: detectedUnit,
    rows: dates.length,
  };
}
