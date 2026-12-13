import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createAppsScriptGateway } from './appsScriptClient';
import { handleMcpJsonRpc } from './index';
import type { WorkerEnv } from './types';

/**
 * Loads APPS_SCRIPT_URL and APPS_SCRIPT_SECRET from process.env,
 * falling back to `apps/mcp-worker/.dev.vars` (gitignored) when present.
 */
function loadLocalEnv(): WorkerEnv {
  const envMap: Record<string, string> = {};

  // Try loading .dev.vars from parent of dist/ (or src/)
  try {
    const here = dirname(fileURLToPath(import.meta.url));
    const candidates = [
      resolve(here, '..', '.dev.vars'),
      resolve(here, '.dev.vars'),
    ];
    for (const filePath of candidates) {
      if (!existsSync(filePath)) continue;
      const content = readFileSync(filePath, 'utf8');
      for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const eqIdx = line.indexOf('=');
        if (eqIdx <= 0) continue;
        const key = line.slice(0, eqIdx).trim();
        let val = line.slice(eqIdx + 1).trim();
        if (
          (val.startsWith('"') && val.endsWith('"')) ||
          (val.startsWith("'") && val.endsWith("'"))
        ) {
          val = val.slice(1, -1);
        }
        envMap[key] = val;
      }
      break;
    }
  } catch {
    // Ignore file read errors; process.env still works
  }

  return {
    APPS_SCRIPT_URL: (process.env.APPS_SCRIPT_URL ?? envMap.APPS_SCRIPT_URL ?? '').trim(),
    APPS_SCRIPT_SECRET: (
      process.env.APPS_SCRIPT_SECRET ??
      envMap.APPS_SCRIPT_SECRET ??
      ''
    ).trim(),
    MCP_AUTH_TOKEN: (process.env.MCP_AUTH_TOKEN ?? envMap.MCP_AUTH_TOKEN ?? '').trim(),
    DEFAULT_TIMEZONE: process.env.DEFAULT_TIMEZONE ?? envMap.DEFAULT_TIMEZONE ?? 'Europe/Istanbul',
  };
}

async function main() {
  const env = loadLocalEnv();
  const rl = createInterface({ input: process.stdin, terminal: false });

  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    void (async () => {
      let rpc: { jsonrpc?: string; id?: string | number | null; method: string; params?: Record<string, unknown> };
      try {
        rpc = JSON.parse(trimmed) as typeof rpc;
      } catch {
        process.stdout.write(
          JSON.stringify({
            jsonrpc: '2.0',
            id: null,
            error: { code: -32700, message: 'Parse error: invalid JSON' },
          }) + '\n'
        );
        return;
      }

      try {
        // Initialize / ping / tools/list don't need Apps Script credentials yet,
        // while tools/call creates the gateway on demand.
        const gateway = {
          fetchBootstrap: () => createAppsScriptGateway(env).fetchBootstrap(),
          pushMutations: (req: Parameters<ReturnType<typeof createAppsScriptGateway>['pushMutations']>[0]) =>
            createAppsScriptGateway(env).pushMutations(req),
        };
        const res = await handleMcpJsonRpc(rpc, gateway);
        if (res.status === 202 || res.status === 204) return; // notifications require no reply
        const text = await res.text();
        if (text) {
          process.stdout.write(text + '\n');
        }
      } catch (err) {
        process.stderr.write(
          `[budget-os-mcp] error: ${err instanceof Error ? err.message : String(err)}\n`
        );
        if (rpc.id !== undefined) {
          process.stdout.write(
            JSON.stringify({
              jsonrpc: '2.0',
              id: rpc.id,
              error: {
                code: -32603,
                message: err instanceof Error ? err.message : String(err),
              },
            }) + '\n'
          );
        }
      }
    })();
  });
}

void main();
