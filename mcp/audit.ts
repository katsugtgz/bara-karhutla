import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export interface AuditEntry {
  timestamp: string;
  tool: string;
  args: Record<string, unknown>;
  ok: boolean;
  durationMs: number;
  dataGeneratedAt: string | null;
  error?: string;
}

const MAX_LOG_BYTES = 5 * 1024 * 1024;
const KEEP_ROTATED_LINES = 1000;
const MAX_ARG_CHARS = 2048;

export function defaultAuditPath(): string {
  return process.env.BARA_MCP_AUDIT_LOG || resolve(process.cwd(), '.cache/mcp-audit.jsonl');
}

/** Bound caller-controlled args so oversized strings/arrays cannot stall sync disk writes. */
export function summarizeAuditArgs(args: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args)) {
    if (Array.isArray(v)) {
      out[k] = v.length > 16 ? `[array len=${v.length}]` : v;
    } else if (typeof v === 'string') {
      out[k] = v.length > 256 ? `${v.slice(0, 128)}…[len=${v.length}]` : v;
    } else {
      out[k] = v;
    }
  }
  const encoded = JSON.stringify(out);
  const bytes = Buffer.byteLength(encoded, 'utf8');
  if (bytes <= MAX_ARG_CHARS) return out;
  return { _truncated: true, bytes, keys: Object.keys(out).slice(0, 20) };
}

/**
 * Append one JSON line per MCP tool call for auditability (RENCANA.md Fase 5).
 * Bounds arg size, rotates logs > 5 MB, never breaks tool responses, and never touches stdout.
 */
export function appendAuditLog(entry: AuditEntry, logPath = defaultAuditPath()): void {
  try {
    mkdirSync(dirname(logPath), { recursive: true });
    if (existsSync(logPath) && statSync(logPath).size > MAX_LOG_BYTES) {
      const kept = readFileSync(logPath, 'utf8')
        .split('\n')
        .filter((l) => l.trim())
        .slice(-KEEP_ROTATED_LINES);
      writeFileSync(logPath, kept.length > 0 ? kept.join('\n') + '\n' : '', 'utf8');
    }
    const safeEntry: AuditEntry = { ...entry, args: summarizeAuditArgs(entry.args) };
    appendFileSync(logPath, JSON.stringify(safeEntry) + '\n', 'utf8');
  } catch (err) {
    process.stderr.write(`[bara-mcp] audit log gagal ditulis: ${String(err)}\n`);
  }
}
