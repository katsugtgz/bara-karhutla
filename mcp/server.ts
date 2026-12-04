import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { createBaraMcpServer } from './tools.ts';

async function main(): Promise<void> {
  const server = createBaraMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.stderr.write('[bara-mcp] server stdio aktif\n');
}

main().catch((err) => {
  process.stderr.write(`[bara-mcp] kesalahan fatal: ${err instanceof Error ? err.stack : String(err)}\n`);
  process.exit(1);
});
