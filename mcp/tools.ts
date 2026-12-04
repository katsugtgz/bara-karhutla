import { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { figures } from '../src/content/chronology.ts';
import { MANDATORY_CAVEAT } from '../src/lib/digest.ts';
import { pointInGeometry } from '../src/lib/geo.ts';
import { signalFreshness } from '../src/lib/live.ts';
import { PEATFR_ATTRIBUTION, classifyPfvi, computeWeatherPfviSeries, fitStationPfvi } from '../src/lib/peatfr.ts';
import { RISK_MODEL, scoreCell } from '../src/lib/risk.ts';
import { parseStationCsv } from '../src/lib/station.ts';
import type { BacktestReport, HistoryFile, LiveData, RegionId, RegionsFile } from '../src/lib/types.ts';
import { appendAuditLog, defaultAuditPath } from './audit.ts';
import {
  loadBacktestData,
  loadFetchLog,
  loadHistoryData,
  loadLiveData,
  loadRegionsData,
  type FetchLogEntry,
} from './loader.ts';

const REGION_IDS = ['kalteng', 'riau', 'sumsel', 'jambi', 'kalbar', 'kalsel', 'kaltim'] as const;

export interface McpDeps {
  loadLive: () => Promise<LiveData>;
  loadRegions: () => Promise<RegionsFile>;
  loadHistory: () => Promise<HistoryFile | null>;
  loadBacktest: () => Promise<BacktestReport | null>;
  loadFetchLog: () => Promise<FetchLogEntry[]>;
  auditPath?: string;
}

const defaultDeps: McpDeps = {
  loadLive: loadLiveData,
  loadRegions: loadRegionsData,
  loadHistory: loadHistoryData,
  loadBacktest: loadBacktestData,
  loadFetchLog: loadFetchLog,
};

const jsonText = (payload: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }],
});

async function runAudited(
  tool: string,
  args: Record<string, unknown>,
  deps: McpDeps,
  fn: () => Promise<{ dataGeneratedAt: string | null; payload: unknown; isError?: boolean }>,
) {
  const t0 = Date.now();
  try {
    const { dataGeneratedAt, payload, isError } = await fn();
    appendAuditLog(
      {
        timestamp: new Date().toISOString(),
        tool,
        args,
        ok: !isError,
        durationMs: Date.now() - t0,
        dataGeneratedAt,
        ...(isError ? { error: String((payload as { error?: string }).error ?? 'domain error') } : {}),
      },
      deps.auditPath ?? defaultAuditPath(),
    );
    return isError ? { ...jsonText(payload), isError: true } : jsonText(payload);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    appendAuditLog(
      {
        timestamp: new Date().toISOString(),
        tool,
        args,
        ok: false,
        durationMs: Date.now() - t0,
        dataGeneratedAt: null,
        error: msg,
      },
      deps.auditPath ?? defaultAuditPath(),
    );
    return { ...jsonText({ error: msg, caveat: MANDATORY_CAVEAT }), isError: true };
  }
}

const MAX_SERIES_LEN = 2000;
const MAX_CSV_CHARS = 250_000;

type ToolCallHandler = (
  request: { params?: { name?: string; arguments?: Record<string, unknown> } },
  ctx: unknown,
) => Promise<{ isError?: boolean; content?: { type: string; text?: string }[] }>;

function installToolBoundaryAudit(server: McpServer, auditPath: string, getAuditedCount: () => number): void {
  const rawServer = server.server as unknown as {
    setRequestHandler: (method: string, handlerOrSchemas: unknown, maybeHandler?: unknown) => void;
  };
  const origSetRequestHandler = rawServer.setRequestHandler.bind(rawServer);
  rawServer.setRequestHandler = (method: string, handlerOrSchemas: unknown, maybeHandler?: unknown) => {
    if (method === 'tools/call' && typeof handlerOrSchemas === 'function') {
      const inner = handlerOrSchemas as ToolCallHandler;
      const wrapped: ToolCallHandler = async (request, ctx) => {
        const t0 = Date.now();
        const before = getAuditedCount();
        const toolName = String(request?.params?.name ?? 'unknown');
        const rawArgs =
          request?.params?.arguments && typeof request.params.arguments === 'object' ? request.params.arguments : {};
        try {
          const res = await inner(request, ctx);
          if (getAuditedCount() === before) {
            const firstText = res?.content?.[0]?.text ?? 'Input/schema validation failed';
            appendAuditLog(
              {
                timestamp: new Date().toISOString(),
                tool: toolName,
                args: rawArgs,
                ok: !res?.isError,
                durationMs: Date.now() - t0,
                dataGeneratedAt: null,
                ...(res?.isError ? { error: firstText.slice(0, 400) } : {}),
              },
              auditPath,
            );
          }
          return res;
        } catch (err) {
          if (getAuditedCount() === before) {
            appendAuditLog(
              {
                timestamp: new Date().toISOString(),
                tool: toolName,
                args: rawArgs,
                ok: false,
                durationMs: Date.now() - t0,
                dataGeneratedAt: null,
                error: (err instanceof Error ? err.message : String(err)).slice(0, 400),
              },
              auditPath,
            );
          }
          throw err;
        }
      };
      origSetRequestHandler(method, wrapped);
      return;
    }
    origSetRequestHandler(method, handlerOrSchemas, maybeHandler);
  };
}

export function createBaraMcpServer(deps: McpDeps = defaultDeps): McpServer {
  const server = new McpServer({ name: 'bara-karhutla', version: '1.0.0' }, { maxToolInputElements: 10_000 });
  let auditedCount = 0;
  const auditFile = deps.auditPath ?? defaultAuditPath();
  installToolBoundaryAudit(server, auditFile, () => auditedCount);
  const audited = (
    tool: string,
    args: Record<string, unknown>,
    fn: () => Promise<{ dataGeneratedAt: string | null; payload: unknown; isError?: boolean }>,
  ) => {
    auditedCount++;
    return runAudited(tool, args, deps, fn);
  };

  server.registerTool(
    'bara_get_region_risk',
    {
      description:
        'Ambil skor risiko karhutla terkini, rentang ketidakpastian, keyakinan, sinyal cuaca-gambut, pembanding SiPongi/BMKG/PetaBencana, dan sel paling berisiko untuk satu provinsi atau seluruh 7 provinsi pantauan.',
      inputSchema: z.object({
        regionId: z.enum(REGION_IDS).optional(),
      }),
    },
    async (args) =>
      audited('bara_get_region_risk', args, async () => {
        const live = await deps.loadLive();
        if (!args.regionId) {
          return {
            dataGeneratedAt: live.generatedAt,
            payload: {
              generatedAt: live.generatedAt,
              modelVersion: live.modelVersion ?? RISK_MODEL.version,
              regions: live.regions,
              sources: live.sources,
              caveat: MANDATORY_CAVEAT,
            },
          };
        }
        const region = live.regions.find((r) => r.id === args.regionId);
        if (!region) {
          return {
            dataGeneratedAt: live.generatedAt,
            isError: true,
            payload: { error: `Provinsi ${args.regionId} tidak ditemukan.`, caveat: MANDATORY_CAVEAT },
          };
        }
        const topCells = live.cells
          .filter((c) => c.regionId === args.regionId && c.score !== null)
          .sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || (b.hotspots24h ?? 0) - (a.hotspots24h ?? 0))
          .slice(0, 5);
        return {
          dataGeneratedAt: live.generatedAt,
          payload: {
            generatedAt: live.generatedAt,
            modelVersion: live.modelVersion ?? RISK_MODEL.version,
            region,
            topCells,
            sources: live.sources,
            caveat: MANDATORY_CAVEAT,
          },
        };
      }),
  );

  server.registerTool(
    'bara_get_cell_risk',
    {
      description:
        'Ambil skor risiko dan sinyal cuaca-gambut untuk satu sel grid 0,5° berdasarkan cellId atau koordinat (lat, lon). Mengembalikan error jika di luar 7 provinsi pantauan (tidak pernah mengarang).',
      inputSchema: z.object({
        cellId: z.string().optional(),
        lat: z.number().min(-12).max(7).optional(),
        lon: z.number().min(94).max(142).optional(),
      }),
    },
    async (args) =>
      audited('bara_get_cell_risk', args, async () => {
        const live = await deps.loadLive();
        const cell = args.cellId
          ? live.cells.find((c) => c.id === args.cellId)
          : args.lat !== undefined && args.lon !== undefined
            ? live.cells.find((c) => {
                const [w, s, e, n] = c.bbox;
                return args.lon! >= w && args.lon! <= e && args.lat! >= s && args.lat! <= n;
              })
            : undefined;

        if (!cell) {
          return {
            dataGeneratedAt: live.generatedAt,
            isError: true,
            payload: {
              error:
                args.cellId || (args.lat !== undefined && args.lon !== undefined)
                  ? 'Sel atau koordinat berada di luar cakupan 7 provinsi pantauan Bara.'
                  : 'Berikan cellId atau pasangan lat dan lon.',
              caveat: MANDATORY_CAVEAT,
            },
          };
        }

        return {
          dataGeneratedAt: live.generatedAt,
          payload: {
            generatedAt: live.generatedAt,
            modelVersion: live.modelVersion ?? RISK_MODEL.version,
            cell,
            sources: live.sources,
            caveat: MANDATORY_CAVEAT,
          },
        };
      }),
  );

  server.registerTool(
    'bara_get_live_hotspots',
    {
      description:
        'Ambil titik panas satelit NASA FIRMS terbaru beserta jumlah lokasi unik ±1 km dan sampel deteksi ber-FRP tertinggi.',
      inputSchema: z.object({
        regionId: z.enum(REGION_IDS).optional(),
        hours: z.union([z.literal(24), z.literal(168)]).default(24),
        minConfidence: z.enum(['l', 'n', 'h']).default('n'),
        limit: z.number().int().min(1).max(100).default(20),
      }),
    },
    async (args) =>
      audited('bara_get_live_hotspots', args, async () => {
        const [live, regionsFile] = await Promise.all([
          deps.loadLive(),
          args.regionId ? deps.loadRegions() : Promise.resolve(null),
        ]);
        const refMs = Date.parse(live.generatedAt) || Date.now();
        const earliestMs = refMs - args.hours * 3_600_000;
        const allowConf = (c: string) =>
          args.minConfidence === 'l' ? true : args.minConfidence === 'n' ? c === 'n' || c === 'h' : c === 'h';

        const regionGeom = args.regionId
          ? regionsFile?.regions.find((r) => r.id === args.regionId)?.geometry ?? null
          : null;
        if (args.regionId && !regionGeom) {
          return {
            dataGeneratedAt: live.generatedAt,
            isError: true,
            payload: { error: `Geometri provinsi ${args.regionId} tidak ditemukan.`, caveat: MANDATORY_CAVEAT },
          };
        }

        const filtered = live.hotspots.filter((h) => {
          if (!allowConf(h.conf)) return false;
          const t = Date.parse(h.t);
          if (Number.isNaN(t) || t > refMs || t < earliestMs) return false;
          if (!regionGeom) return true;
          return pointInGeometry([h.lon, h.lat], regionGeom);
        });

        const unique = new Set(filtered.map((h) => `${Math.round(h.lat * 100)},${Math.round(h.lon * 100)}`)).size;
        const top = [...filtered].sort((a, b) => b.frp - a.frp).slice(0, args.limit);

        return {
          dataGeneratedAt: live.generatedAt,
          payload: {
            generatedAt: live.generatedAt,
            regionId: (args.regionId as RegionId | undefined) ?? 'indonesia',
            hours: args.hours,
            minConfidence: args.minConfidence,
            uniqueLocations: unique,
            rawDetections: filtered.length,
            hotspots: top,
            sources: live.sources.filter((s) => s.id.startsWith('firms')),
            caveat: MANDATORY_CAVEAT,
          },
        };
      }),
  );

  server.registerTool(
    'bara_get_data_health',
    {
      description:
        'Periksa kesehatan dan kesegaran seluruh sumber data (FIRMS, Open-Meteo, NASA POWER, BMKG, SiPongi, PetaBencana) serta riwayat log pipeline.',
      inputSchema: z.object({
        logLimit: z.number().int().min(1).max(50).default(10),
      }),
    },
    async (args) =>
      audited('bara_get_data_health', args, async () => {
        const [live, logs] = await Promise.all([deps.loadLive(), deps.loadFetchLog()]);
        const nowMs = Date.parse(live.generatedAt) || Date.now();
        return {
          dataGeneratedAt: live.generatedAt,
          payload: {
            generatedAt: live.generatedAt,
            modelVersion: live.modelVersion ?? RISK_MODEL.version,
            freshness: signalFreshness(live.sources, nowMs),
            sources: live.sources,
            recentLogs: logs.slice(-args.logLimit).reverse(),
            caveat: MANDATORY_CAVEAT,
          },
        };
      }),
  );

  server.registerTool(
    'bara_compute_risk_score',
    {
      description:
        'Jalankan kalkulator deterministik skor risiko Bara v1 (src/lib/risk.ts) untuk masukan sinyal tertentu — AI wajib memakai fungsi ini dan tidak mengarang skor sendiri.',
      inputSchema: z.object({
        hotspots24h: z.number().min(0).nullable(),
        kbdi: z.number().min(0).max(800).nullable().optional(),
        dryDays: z.number().min(0).nullable(),
        rain30: z.number().min(0).nullable(),
        vpdMax7d: z.number().min(0).nullable().optional(),
        peatFraction: z.number().min(0).max(1).nullable().optional(),
        anySourceStale: z.boolean().default(false),
      }),
    },
    async (args) =>
      audited('bara_compute_risk_score', args, async () => {
        const result = scoreCell({
          hotspots24h: args.hotspots24h,
          kbdi: args.kbdi ?? null,
          dryDays: args.dryDays,
          rain30: args.rain30,
          vpdMax7d: args.vpdMax7d ?? null,
          peatFraction: args.peatFraction ?? null,
          anySourceStale: args.anySourceStale,
        });
        return {
          dataGeneratedAt: null,
          payload: {
            modelVersion: RISK_MODEL.version,
            weights: RISK_MODEL.weights,
            thresholds: RISK_MODEL.thresholds,
            input: args,
            result,
            provenance: {
              source: 'Kalkulator risiko deterministik Bara v1 (src/lib/risk.ts)',
              computedAt: new Date().toISOString(),
              status: 'dihitung' as const,
            },
            caveat: MANDATORY_CAVEAT,
          },
        };
      }),
  );

  server.registerTool(
    'bara_get_historical_context',
    {
      description:
        'Ambil data historis terkurasi (status verifikasi kronologi 2006–2026, arsip titik panas MODIS, dan metrik backtest 2015/2019/2023).',
      inputSchema: z.object({
        year: z.number().int().min(2006).max(2026).optional(),
      }),
    },
    async (args) =>
      audited('bara_get_historical_context', args, async () => {
        const [history, backtest] = await Promise.all([deps.loadHistory(), deps.loadBacktest()]);
        const allFigures = Object.values(figures);
        const yearFigures = args.year ? allFigures.filter((f) => f.year === args.year) : allFigures;
        const modisYear = args.year ? (history?.years.find((y) => y.year === args.year) ?? null) : null;

        return {
          dataGeneratedAt: backtest?.generatedAt ?? null,
          payload: {
            year: args.year ?? '2006-2026',
            figures: yearFigures,
            modisArchive: args.year
              ? modisYear
                ? { year: modisYear.year, count: modisYear.count, source: history?.source }
                : null
              : {
                  source: history?.source ?? null,
                  years: history?.years.map((y) => ({ year: y.year, count: y.count })) ?? [],
                },
            backtest: backtest
              ? {
                  generatedAt: backtest.generatedAt,
                  config: backtest.config,
                  overall: backtest.overall,
                  byYearRegion: args.year
                    ? backtest.byYearRegion.filter((r) => r.year === args.year)
                    : backtest.byYearRegion,
                }
              : null,
            caveat: MANDATORY_CAVEAT,
          },
        };
      }),
  );

  server.registerTool(
    'bara_compute_peatfr_pfvi',
    {
      description:
        'Hitung Peat Fire Vulnerability Index (PFVI 0–300) adaptasi paket peatfr (MIT, Dr. Adilan Widyawan Mahdiyasa dkk.): mendukung mode cuaca saja (rainMm + tempMaxC) maupun mode kalibrasi stasiun penuh (ditambah waterTableM dan soilMoisturePct lewat optimisasi Nelder-Mead).',
      inputSchema: z.object({
        rainMm: z.array(z.number().nullable()).min(1).max(MAX_SERIES_LEN),
        tempMaxC: z.array(z.number().nullable()).min(1).max(MAX_SERIES_LEN),
        waterTableM: z.array(z.number().nullable()).max(MAX_SERIES_LEN).optional(),
        soilMoisturePct: z.array(z.number().nullable()).max(MAX_SERIES_LEN).optional(),
        annualRainMm: z.number().positive().default(3000),
        dt: z.number().positive().default(1),
        fc: z.number().min(0).max(100).default(40),
        sat: z.number().min(1).max(100).default(70),
        impute: z.boolean().default(false),
      }),
    },
    async (args) =>
      audited(
        'bara_compute_peatfr_pfvi',
        {
          days: args.rainMm.length,
          hasWaterTable: args.waterTableM !== undefined,
          impute: args.impute,
        },
        async () => {
          if (args.rainMm.length !== args.tempMaxC.length) {
            return {
              dataGeneratedAt: null,
              isError: true,
              payload: { error: 'Panjang rainMm dan tempMaxC harus sama.', caveat: MANDATORY_CAVEAT },
            };
          }
          if (args.sat <= args.fc) {
            return {
              dataGeneratedAt: null,
              isError: true,
              payload: { error: 'sat harus lebih besar dari fc.', caveat: MANDATORY_CAVEAT },
            };
          }
          const hasWt = args.waterTableM !== undefined;
          const hasSm = args.soilMoisturePct !== undefined;
          if (hasWt !== hasSm) {
            return {
              dataGeneratedAt: null,
              isError: true,
              payload: {
                error: 'Berikan kedua array waterTableM dan soilMoisturePct bersama-sama untuk mode kalibrasi stasiun.',
                caveat: MANDATORY_CAVEAT,
              },
            };
          }

          const provenance = {
            source: 'Adaptasi peatfr PFVI (MIT) — Dr. Adilan Widyawan Mahdiyasa (ITB) dkk.',
            url: PEATFR_ATTRIBUTION.repoUrl,
            computedAt: new Date().toISOString(),
            status: 'dihitung' as const,
          };

          if (hasWt && hasSm) {
            const result = fitStationPfvi({
              waterTableM: args.waterTableM!,
              soilMoisturePct: args.soilMoisturePct!,
              rainMm: args.rainMm,
              tempMaxC: args.tempMaxC,
              annualRainMm: args.annualRainMm,
              dt: args.dt,
              fc: args.fc,
              sat: args.sat,
              impute: args.impute,
            });
            return {
              dataGeneratedAt: null,
              payload: { ...result, provenance, caveat: MANDATORY_CAVEAT },
            };
          }

          const pfvi = computeWeatherPfviSeries(args.rainMm, args.tempMaxC, {
            annualRainMm: args.annualRainMm,
            dt: args.dt,
          });
          const latest = pfvi.at(-1) ?? null;
          return {
            dataGeneratedAt: null,
            payload: {
              mode: 'weather-only',
              latest,
              cls: latest === null ? null : classifyPfvi(latest),
              pfvi,
              annualRainMm: args.annualRainMm,
              dt: args.dt,
              note: 'Mode cuaca tanpa tinggi muka air (WTF = 0).',
              attribution: PEATFR_ATTRIBUTION,
              provenance,
              caveat: MANDATORY_CAVEAT,
            },
          };
        },
      ),
  );

  server.registerTool(
    'bara_calibrate_station_csv',
    {
      description:
        'Unggah/tempel CSV data stasiun lapangan atau ekspor SIPALAGA (tanggal, tma/wt, kelembapan tanah, hujan, suhu), konversi satuan otomatis (cm→m), dan kalibrasi parameter van Genuchten WTF + PFVI peatfr lewat Nelder-Mead.',
      inputSchema: z.object({
        csvText: z.string().min(10).max(MAX_CSV_CHARS),
        waterTableUnit: z.enum(['auto', 'm', 'cm']).default('auto'),
        annualRainMm: z.number().positive().default(3000),
        dt: z.number().positive().default(1),
        fc: z.number().min(0).max(100).default(40),
        sat: z.number().min(1).max(100).default(70),
        impute: z.boolean().default(true),
      }),
    },
    async (args) =>
      audited(
        'bara_calibrate_station_csv',
        { waterTableUnit: args.waterTableUnit, rows: args.csvText.split('\n').length },
        async () => {
          if (args.sat <= args.fc) {
            return {
              dataGeneratedAt: null,
              isError: true,
              payload: { error: 'sat harus lebih besar dari fc.', caveat: MANDATORY_CAVEAT },
            };
          }
          const parsed = parseStationCsv(args.csvText, { waterTableUnit: args.waterTableUnit });
          if (parsed.rows > MAX_SERIES_LEN) {
            return {
              dataGeneratedAt: null,
              isError: true,
              payload: {
                error: `Maksimum ${MAX_SERIES_LEN} baris observasi harian per panggilan kalibrasi.`,
                caveat: MANDATORY_CAVEAT,
              },
            };
          }
          const calibrated = fitStationPfvi({
            waterTableM: parsed.waterTableM,
            soilMoisturePct: parsed.soilMoisturePct,
            rainMm: parsed.rainMm,
            tempMaxC: parsed.tempMaxC,
            annualRainMm: args.annualRainMm,
            dt: args.dt,
            fc: args.fc,
            sat: args.sat,
            impute: args.impute,
          });
          return {
            dataGeneratedAt: null,
            payload: {
              dates: parsed.dates,
              rows: parsed.rows,
              waterTableUnitDetected: parsed.waterTableUnitDetected,
              ...calibrated,
              provenance: {
                source: 'Pengimpor CSV stasiun (src/lib/station.ts) + fitStationPfvi (peatfr MIT)',
                url: PEATFR_ATTRIBUTION.repoUrl,
                computedAt: new Date().toISOString(),
                status: 'dihitung' as const,
              },
              caveat: MANDATORY_CAVEAT,
            },
          };
        },
      ),
  );

  return server;
}
