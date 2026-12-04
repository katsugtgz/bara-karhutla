import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { afterEach, describe, expect, it } from 'vitest';
import { MANDATORY_CAVEAT } from '../src/lib/digest.ts';
import { PEATFR_ATTRIBUTION, classifyPfvi, computeStationPfviSeries } from '../src/lib/peatfr.ts';
import { scoreCell } from '../src/lib/risk.ts';
import type { BacktestReport, HistoryFile, LiveData, RegionsFile } from '../src/lib/types.ts';
import { loadFetchLog } from './loader.ts';
import { createBaraMcpServer, type McpDeps } from './tools.ts';

const sampleLive: LiveData = {
  version: 1,
  modelVersion: 'v1',
  generatedAt: '2026-12-04T02:00:00Z',
  sources: [
    {
      id: 'firms-viirs-noaa20',
      name: 'NASA FIRMS VIIRS NOAA-20 (NRT)',
      url: 'https://firms.modaps.eosdis.nasa.gov/',
      status: 'ok',
      fetchedAt: '2026-12-04T02:00:00Z',
      attemptedAt: '2026-12-04T02:00:00Z',
      rows: 2,
    },
    {
      id: 'open-meteo',
      name: 'Open-Meteo forecast API',
      url: 'https://open-meteo.com/',
      status: 'ok',
      fetchedAt: '2026-12-04T02:00:00Z',
      attemptedAt: '2026-12-04T02:00:00Z',
      rows: 1,
    },
  ],
  hotspots: [
    { lat: -2.2, lon: 113.8, t: '2026-12-04T01:00:00Z', sat: 'N20', conf: 'h', frp: 45.2, src: 'firms-viirs-noaa20' },
    { lat: -2.201, lon: 113.801, t: '2026-12-04T01:10:00Z', sat: 'N20', conf: 'n', frp: 12.1, src: 'firms-viirs-noaa20' },
    // Inside kalteng:0:0 cell bbox [113.5..-2.5..114.0..-2.0] but outside kalteng non-rectangular polygon cutout:
    { lat: -2.45, lon: 113.95, t: '2026-12-04T01:15:00Z', sat: 'N20', conf: 'h', frp: 28.0, src: 'firms-viirs-noaa20' },
    { lat: -2.25, lon: 113.85, t: '2026-12-03T01:00:00Z', sat: 'N20', conf: 'l', frp: 3.1, src: 'firms-viirs-noaa20' },
  ],
  cells: [
    {
      id: 'kalteng:0:0',
      regionId: 'kalteng',
      bbox: [113.5, -2.5, 114.0, -2.0],
      hotspots24h: 1,
      hotspots7d: 1,
      weather: {
        rain30: 12,
        dryDays: 11,
        daily: [0, 0],
        kbdi: 520,
        vpdMax7d: 1.9,
        tempMax7d: 33.2,
        rhMin7d: 52,
        windMax7d: 11,
        et0Sum30: 130,
        pfvi: 165,
      },
      peatFraction: 0.72,
      score: 65,
      preFireScore: 76,
      range: [60, 70],
      cls: 'tinggi',
      confidence: 'tinggi',
      missing: [],
    },
  ],
  regions: [
    {
      id: 'kalteng',
      name: 'Kalimantan Tengah',
      score: 65,
      preFireScore: 76,
      range: [60, 70],
      cls: 'tinggi',
      confidence: 'tinggi',
      hotspots24h: 1,
      hotspots7d: 1,
      medianDryDays: 11,
      medianRain30: 12,
      medianKbdi: 520,
      medianVpdMax7d: 1.9,
      meanPeatFraction: 0.72,
    },
    {
      id: 'riau',
      name: 'Riau',
      score: null,
      preFireScore: null,
      range: null,
      cls: null,
      confidence: 'rendah',
      hotspots24h: null,
      hotspots7d: null,
      medianDryDays: null,
      medianRain30: null,
    },
  ],
};

const sampleRegions: RegionsFile = {
  source: { name: 'Natural Earth', url: 'https://example.invalid', license: 'Public domain' },
  regions: [
    {
      id: 'kalteng',
      name: 'Kalimantan Tengah',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [113.5, -2.5],
            [113.9, -2.5],
            [113.9, -2.35],
            [114.0, -2.35],
            [114.0, -2.0],
            [113.5, -2.0],
            [113.5, -2.5],
          ],
        ],
      },
      cells: [{ id: 'kalteng:0:0', row: 0, col: 0, bbox: [113.5, -2.5, 114.0, -2.0], center: [113.75, -2.25], peatFraction: 0.72 }],
    },
  ],
};

const sampleHistory: HistoryFile = {
  source: { name: 'NASA FIRMS MODIS 6.1', url: 'https://firms.modaps.eosdis.nasa.gov/download/', note: 'test' },
  years: [{ year: 2015, count: 147329, bins: [] }],
};

const sampleBacktest: BacktestReport = {
  version: 1,
  generatedAt: '2026-12-04T02:00:00Z',
  config: {
    years: [2015],
    startMonthDay: '07-01',
    endMonthDay: '11-15',
    warmupStartMonthDay: '05-01',
    warningThreshold: 50,
    majorFireDailyHotspots: 50,
    episodeQuietGapDays: 7,
    leadWindowDays: 14,
    falseAlarmHorizonDays: 7,
  },
  sources: [{ name: 'MODIS', url: 'https://example.invalid' }],
  overall: [],
  byYearRegion: [],
  note: 'test',
};

async function callMcpTool(deps: McpDeps, name: string, args: Record<string, unknown>) {
  const server = createBaraMcpServer(deps);
  const [clientT, serverT] = InMemoryTransport.createLinkedPair();
  await server.connect(serverT);

  const responses: Record<string, unknown>[] = [];
  clientT.onmessage = (msg) => {
    responses.push(msg as unknown as Record<string, unknown>);
  };
  await clientT.start();

  const waitId = async (id: number) => {
    for (let i = 0; i < 40; i++) {
      const hit = responses.find((r) => r.id === id);
      if (hit) return hit;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error(`Timeout waiting for MCP response id=${id}`);
  };

  await clientT.send({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1.0' } },
  });
  await waitId(1);
  await clientT.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  await clientT.send({
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/call',
    params: { name, arguments: args },
  });
  const res = await waitId(2);
  await clientT.close();
  await server.close();
  return res.result as { content: { type: string; text: string }[]; isError?: boolean };
}

describe('Bara MCP server tools', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  const makeDeps = (auditPath: string): McpDeps => ({
    loadLive: async () => sampleLive,
    loadRegions: async () => sampleRegions,
    loadHistory: async () => sampleHistory,
    loadBacktest: async () => sampleBacktest,
    loadFetchLog: async () => [{ generatedAt: sampleLive.generatedAt, sources: sampleLive.sources }],
    auditPath,
  });

  it('bara_get_region_risk preserves null signals (never 0), returns provenance, caveat, and writes audit JSONL', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bara-mcp-'));
    dirs.push(dir);
    const auditPath = join(dir, 'audit.jsonl');

    const res = await callMcpTool(makeDeps(auditPath), 'bara_get_region_risk', { regionId: 'riau' });
    expect(res.isError).toBeFalsy();
    const payload = JSON.parse(res.content[0]!.text);
    expect(payload.generatedAt).toBe(sampleLive.generatedAt);
    expect(payload.caveat).toBe(MANDATORY_CAVEAT);
    expect(payload.region.score).toBeNull();
    expect(payload.region.hotspots24h).toBeNull();

    const auditLines = readFileSync(auditPath, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    expect(auditLines).toHaveLength(1);
    expect(auditLines[0].tool).toBe('bara_get_region_risk');
    expect(auditLines[0].ok).toBe(true);
    expect(auditLines[0].dataGeneratedAt).toBe(sampleLive.generatedAt);
  });

  it('bara_get_cell_risk finds cell by coordinate and rejects out-of-bounds coords with isError=true', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bara-mcp-'));
    dirs.push(dir);
    const auditPath = join(dir, 'audit.jsonl');
    const deps = makeDeps(auditPath);

    const okRes = await callMcpTool(deps, 'bara_get_cell_risk', { lat: -2.2, lon: 113.8 });
    expect(okRes.isError).toBeFalsy();
    const okData = JSON.parse(okRes.content[0]!.text);
    expect(okData.cell.id).toBe('kalteng:0:0');
    expect(okData.caveat).toBe(MANDATORY_CAVEAT);

    const errRes = await callMcpTool(deps, 'bara_get_cell_risk', { lat: -6.2, lon: 106.8 });
    expect(errRes.isError).toBe(true);
    const lines = readFileSync(auditPath, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    expect(lines[1].ok).toBe(false);
  });

  it('bara_get_live_hotspots filters by confidence & counts unique ~1km spots', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bara-mcp-'));
    dirs.push(dir);
    const res = await callMcpTool(makeDeps(join(dir, 'a.jsonl')), 'bara_get_live_hotspots', {
      regionId: 'kalteng',
      hours: 24,
      minConfidence: 'n',
    });
    const data = JSON.parse(res.content[0]!.text);
    expect(data.uniqueLocations).toBe(1);
    expect(data.rawDetections).toBe(2);
    expect(data.caveat).toBe(MANDATORY_CAVEAT);
  });

  it('bara_get_data_health returns freshness, sources, and recent fetch log', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bara-mcp-'));
    dirs.push(dir);
    const res = await callMcpTool(makeDeps(join(dir, 'a.jsonl')), 'bara_get_data_health', { logLimit: 5 });
    const data = JSON.parse(res.content[0]!.text);
    expect(data.freshness).toEqual({ hotspots: true, weather: true });
    expect(data.recentLogs).toHaveLength(1);
  });

  it('bara_compute_risk_score runs pure scoreCell() identically', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bara-mcp-'));
    dirs.push(dir);
    const input = { hotspots24h: 4, kbdi: 480, dryDays: 10, rain30: 20, vpdMax7d: 1.8, peatFraction: 0.6, anySourceStale: false };
    const res = await callMcpTool(makeDeps(join(dir, 'a.jsonl')), 'bara_compute_risk_score', input);
    const data = JSON.parse(res.content[0]!.text);
    expect(data.result).toEqual(scoreCell(input));
    expect(data.provenance?.status).toBe('dihitung');
    expect(data.provenance?.source).toBeTruthy();
    expect(data.provenance?.computedAt).toBeTruthy();
    expect(data.caveat).toBe(MANDATORY_CAVEAT);
  });

  it('bara_get_historical_context combines chronology verification status, history.json, and backtest.json', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bara-mcp-'));
    dirs.push(dir);
    const res = await callMcpTool(makeDeps(join(dir, 'a.jsonl')), 'bara_get_historical_context', { year: 2015 });
    const data = JSON.parse(res.content[0]!.text);
    expect(data.modisArchive.count).toBe(147329);
    expect(data.figures.some((f: { id: string; source: { status: string } }) => f.id === 'luas-2015' && f.source.status === 'terverifikasi')).toBe(true);
    expect(data.figures.some((f: { id: string; source: { status: string } }) => f.id === 'rugi-2015' && f.source.status === 'belum diverifikasi')).toBe(true);
    expect(data.caveat).toBe(MANDATORY_CAVEAT);
  });

  it('bara_compute_peatfr_pfvi computes weather-only and station-calibrated PFVI and validates inputs', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bara-mcp-'));
    dirs.push(dir);
    const deps = makeDeps(join(dir, 'a.jsonl'));

    const dry = await callMcpTool(deps, 'bara_compute_peatfr_pfvi', {
      rainMm: Array(30).fill(0),
      tempMaxC: Array(30).fill(33),
    });
    expect(dry.isError).toBeFalsy();
    const dryData = JSON.parse(dry.content[0]!.text);
    expect(dryData.mode).toBe('weather-only');
    expect(dryData.latest).toBeGreaterThan(200);
    expect(dryData.cls).toBe(classifyPfvi(dryData.latest));
    expect(dryData.attribution).toEqual(PEATFR_ATTRIBUTION);
    expect(dryData.provenance?.status).toBe('dihitung');
    expect(dryData.caveat).toBe(MANDATORY_CAVEAT);

    const rainMm = Array.from({ length: 20 }, (_, i) => (i === 10 ? 15 : 0));
    const tempMaxC = Array(20).fill(32);
    const waterTableM = Array.from({ length: 20 }, (_, i) => -0.4 - 0.02 * i);
    const truePfvi = computeStationPfviSeries(
      waterTableM,
      Array(20).fill(60),
      rainMm,
      tempMaxC,
      { aH: 6, bH: 0.04, n: 1.6, alpha: 0.8 },
    );
    const soilMoisturePct = truePfvi.map((v) => 40 + 30 * (1 - v / 300));

    const st = await callMcpTool(deps, 'bara_compute_peatfr_pfvi', {
      rainMm,
      tempMaxC,
      waterTableM,
      soilMoisturePct,
    });
    expect(st.isError).toBeFalsy();
    const stData = JSON.parse(st.content[0]!.text);
    expect(stData.mode).toBe('station-calibrated');
    expect(stData.rmse).toBeLessThan(5);
    expect(stData.params.n).toBeGreaterThan(1.01);
    expect(stData.attribution).toEqual(PEATFR_ATTRIBUTION);
    expect(stData.caveat).toBe(MANDATORY_CAVEAT);

    const bad = await callMcpTool(deps, 'bara_compute_peatfr_pfvi', {
      rainMm: [0, 0],
      tempMaxC: [32],
    });
    expect(bad.isError).toBe(true);
  });

  it('bara_calibrate_station_csv parses SIPALAGA CSV (auto cm->m + impute) and calibrates PFVI', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bara-mcp-'));
    dirs.push(dir);
    const deps = makeDeps(join(dir, 'a.jsonl'));

    const csv = [
      'tanggal,tma_cm,kelembapan_tanah,curah_hujan,suhu_maks',
      '2026-08-01,-40,62,0,32',
      '2026-08-02,-42,60,0,32.5',
      '2026-08-03,-45,NA,0,33',
      '2026-08-04,-48,57,2,32.8',
      '2026-08-05,-52,55,0,33.2',
      '2026-08-06,-56,53,0,33.5',
    ].join('\n');

    const res = await callMcpTool(deps, 'bara_calibrate_station_csv', { csvText: csv });
    expect(res.isError).toBeFalsy();
    const payload = JSON.parse(res.content[0]!.text);
    expect(payload.waterTableUnitDetected).toBe('cm');
    expect(payload.imputedCounts.soilMoisturePct).toBe(1);
    expect(payload.pfvi).toHaveLength(6);
    expect(payload.attribution).toEqual(PEATFR_ATTRIBUTION);
    expect(payload.provenance?.status).toBe('dihitung');
    expect(payload.caveat).toBe(MANDATORY_CAVEAT);

    const errRes = await callMcpTool(deps, 'bara_calibrate_station_csv', { csvText: 'tanggal,rain\n1,0' });
    expect(errRes.isError).toBe(true);
  });

  it('audits schema-invalid boundary calls and skips malformed lines in loadFetchLog', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bara-mcp-'));
    dirs.push(dir);
    const auditPath = join(dir, 'audit.jsonl');
    const deps = makeDeps(auditPath);

    // Invalid schema (rainMm empty violates .min(1)) — rejected by SDK validateToolInput before runAudited!
    const badSchemaRes = await callMcpTool(deps, 'bara_compute_peatfr_pfvi', { rainMm: [], tempMaxC: [] });
    expect(badSchemaRes.isError).toBe(true);
    const entries = readFileSync(auditPath, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    expect(entries).toHaveLength(1);
    expect(entries[0].tool).toBe('bara_compute_peatfr_pfvi');
    expect(entries[0].ok).toBe(false);
    expect(entries[0].error).toMatch(/Invalid|validation/i);

    // Corrupt fetch-log.jsonl resilience (skips truncated lines, null sources, and invalid SourceStatus values)
    const prevDir = process.env.BARA_DATA_DIR;
    process.env.BARA_DATA_DIR = dir;
    try {
      writeFileSync(
        join(dir, 'fetch-log.jsonl'),
        [
          JSON.stringify({
            generatedAt: '2026-12-04T02:00:00Z',
            sources: [{ id: 'firms-viirs-noaa20', status: 'ok', rows: 10 }, null, { id: 'bad', status: 'bogus', rows: 5 }],
          }),
          '{"truncated": ',
          JSON.stringify({ generatedAt: '2026-12-04T05:00:00Z', sources: [] }),
        ].join('\n'),
      );
      const logs = await loadFetchLog();
      expect(logs).toHaveLength(2);
      expect(logs[0]!.sources).toEqual([{ id: 'firms-viirs-noaa20', status: 'ok', rows: 10 }]);
    } finally {
      if (prevDir === undefined) delete process.env.BARA_DATA_DIR;
      else process.env.BARA_DATA_DIR = prevDir;
    }
  });
});
