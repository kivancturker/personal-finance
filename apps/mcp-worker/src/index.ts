import { createAppsScriptGateway } from './appsScriptClient';
import { executeMcpTool, MCP_TOOLS } from './tools';
import type { SheetGateway, WorkerEnv } from './types';

const PROTOCOL_VERSION = '2025-03-26';

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, Mcp-Session-Id',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS,
    },
  });
}

function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return mismatch === 0;
}

export function isAuthorizedBearer(authHeader: string | null, expectedToken: string): boolean {
  if (!authHeader || !expectedToken) return false;
  const prefix = 'Bearer ';
  if (!authHeader.startsWith(prefix)) return false;
  const provided = authHeader.slice(prefix.length).trim();
  return constantTimeEquals(provided, expectedToken.trim());
}

export async function handleMcpJsonRpc(
  rpc: JsonRpcRequest,
  gateway: SheetGateway
): Promise<Response> {
  const id = rpc.id ?? null;

  if (rpc.method === 'notifications/initialized') {
    return new Response(null, { status: 202, headers: CORS_HEADERS });
  }

  if (rpc.method === 'ping') {
    return jsonResponse({ jsonrpc: '2.0', id, result: {} });
  }

  if (rpc.method === 'initialize') {
    return jsonResponse({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: {
          tools: { listChanged: false },
        },
        serverInfo: {
          name: 'budget-os-mcp',
          version: '1.0.0',
        },
      },
    });
  }

  if (rpc.method === 'tools/list') {
    return jsonResponse({
      jsonrpc: '2.0',
      id,
      result: { tools: MCP_TOOLS },
    });
  }

  if (rpc.method === 'tools/call') {
    const params = rpc.params ?? {};
    const name = String(params.name ?? '');
    const args = params.arguments ?? {};

    try {
      const output = await executeMcpTool(name, args, gateway);
      return jsonResponse({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(output, null, 2) }],
          structuredContent: output,
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return jsonResponse({
        jsonrpc: '2.0',
        id,
        result: {
          isError: true,
          content: [{ type: 'text', text: `Tool error: ${message}` }],
        },
      });
    }
  }

  return jsonResponse(
    {
      jsonrpc: '2.0',
      id,
      error: {
        code: -32601,
        message: `Method not found: ${rpc.method}`,
      },
    },
    400
  );
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);

    if (request.method === 'GET' && url.pathname === '/health') {
      return jsonResponse({ ok: true, service: 'budget-os-mcp', version: '1.0.0' });
    }

    if (url.pathname !== '/mcp' && url.pathname !== '/') {
      return jsonResponse({ ok: false, error: 'Not Found' }, 404);
    }

    if (request.method !== 'POST') {
      return jsonResponse({ ok: false, error: 'Use POST /mcp for MCP JSON-RPC requests' }, 405);
    }

    if (!isAuthorizedBearer(request.headers.get('Authorization'), env.MCP_AUTH_TOKEN)) {
      return jsonResponse({ ok: false, error: 'Unauthorized' }, 401);
    }

    let body: JsonRpcRequest;
    try {
      body = (await request.json()) as JsonRpcRequest;
    } catch {
      return jsonResponse(
        {
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: 'Parse error: invalid JSON' },
        },
        400
      );
    }

    try {
      const gateway = createAppsScriptGateway(env);
      return await handleMcpJsonRpc(body, gateway);
    } catch (err) {
      return jsonResponse(
        {
          jsonrpc: '2.0',
          id: body.id ?? null,
          error: {
            code: -32603,
            message: err instanceof Error ? err.message : String(err),
          },
        },
        500
      );
    }
  },
};
