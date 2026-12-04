import { appendFileSync, mkdirSync } from 'node:fs';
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

export function defaultAuditPath(): string {
  return process.env.BARA_MCP_AUDIT_LOG || resolve(process.cwd(), '.cache/mcp-audit.jsonl');
}

/**
 * Append one JSON line per MCP tool call for auditability (RENCANA.md Fase 5).
 * Logging failures never break tool responses and never touch stdout.
 */
export function appendAuditLog(entry: AuditEntry, logPath = defaultAuditPath()): void {
  try {
    mkdirSync(dirname(logPath), { recursive: true });
    appendFileSync(logPath, JSON.stringify(entry) + '\n', 'utf8');
  } catch (err) {
    process.stderr.write(`[bara-mcp] audit log gagal ditulis: ${String(err)}\n`);
  }
}
