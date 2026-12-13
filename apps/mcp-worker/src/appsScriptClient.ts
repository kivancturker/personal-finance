import type {
  BatchUpsertRequest,
  BatchUpsertResponse,
  BootstrapPayload,
} from '@budget-os/shared';
import type { SheetGateway, WorkerEnv } from './types';

function buildAppsScriptUrl(baseUrl: string, params: Record<string, string>): string {
  const url = new URL(baseUrl);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }
  return url.toString();
}

export function createAppsScriptGateway(env: WorkerEnv): SheetGateway {
  const baseUrl = (env.APPS_SCRIPT_URL ?? '').trim();
  const secret = (env.APPS_SCRIPT_SECRET ?? '').trim();

  if (!baseUrl || !secret) {
    throw new Error(
      'Worker misconfigured: APPS_SCRIPT_URL and APPS_SCRIPT_SECRET secrets are required.'
    );
  }

  return {
    async fetchBootstrap(): Promise<BootstrapPayload> {
      const url = buildAppsScriptUrl(baseUrl, { token: secret, action: 'bootstrap' });
      const res = await fetch(url, { method: 'GET', redirect: 'follow' });
      const json = (await res.json()) as {
        ok: boolean;
        status?: number;
        data?: BootstrapPayload;
        error?: string;
      };
      if (!json.ok || !json.data) {
        throw new Error(json.error || `Apps Script bootstrap failed (${res.status})`);
      }
      return json.data;
    },

    async pushMutations(request: BatchUpsertRequest): Promise<BatchUpsertResponse> {
      const url = buildAppsScriptUrl(baseUrl, { token: secret });
      const res = await fetch(url, {
        method: 'POST',
        redirect: 'follow',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(request),
      });
      const json = (await res.json()) as BatchUpsertResponse;
      if (!json.ok) {
        throw new Error(json.error || `Apps Script mutation failed (${res.status})`);
      }
      return json;
    },
  };
}
