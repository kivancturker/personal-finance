import type {
  BatchUpsertRequest,
  BatchUpsertResponse,
  BootstrapPayload,
} from '@budget-os/shared';

const SETTINGS_STORAGE_KEY = 'budget_os_sync_settings_v1';

export interface SyncConnectionSettings {
  webAppUrl: string;
  apiSecret: string;
}

export function loadSyncSettings(): SyncConnectionSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { webAppUrl: '', apiSecret: '' };
    const parsed = JSON.parse(raw) as Partial<SyncConnectionSettings>;
    return {
      webAppUrl: (parsed.webAppUrl ?? '').trim(),
      apiSecret: (parsed.apiSecret ?? '').trim(),
    };
  } catch {
    return { webAppUrl: '', apiSecret: '' };
  }
}

export function saveSyncSettings(settings: SyncConnectionSettings): void {
  localStorage.setItem(
    SETTINGS_STORAGE_KEY,
    JSON.stringify({
      webAppUrl: settings.webAppUrl.trim(),
      apiSecret: settings.apiSecret.trim(),
    })
  );
}

export function isSyncConfigured(settings?: SyncConnectionSettings): boolean {
  const s = settings ?? loadSyncSettings();
  return Boolean(s.webAppUrl && s.apiSecret);
}

function buildUrl(baseUrl: string, params: Record<string, string>): string {
  const url = new URL(baseUrl);
  for (const [key, val] of Object.entries(params)) {
    url.searchParams.set(key, val);
  }
  return url.toString();
}

export async function pingAppsScript(
  settings: SyncConnectionSettings
): Promise<{ ok: boolean; server_time?: string; error?: string }> {
  const url = buildUrl(settings.webAppUrl, {
    token: settings.apiSecret,
    action: 'ping',
  });
  const res = await fetch(url, { method: 'GET', redirect: 'follow' });
  const json = (await res.json()) as {
    ok: boolean;
    status?: number;
    server_time?: string;
    error?: string;
  };
  if (!json.ok) {
    throw new Error(json.error || `HTTP ${json.status ?? res.status}`);
  }
  return json;
}

export async function fetchBootstrap(
  settings: SyncConnectionSettings
): Promise<BootstrapPayload> {
  const url = buildUrl(settings.webAppUrl, {
    token: settings.apiSecret,
    action: 'bootstrap',
  });
  const res = await fetch(url, { method: 'GET', redirect: 'follow' });
  const json = (await res.json()) as {
    ok: boolean;
    status?: number;
    data?: BootstrapPayload;
    error?: string;
  };
  if (!json.ok || !json.data) {
    throw new Error(json.error || `Bootstrap failed (${json.status ?? res.status})`);
  }
  return json.data;
}

/**
 * Uses text/plain;charset=utf-8 so Google Apps Script Web App accepts POST without CORS preflight.
 */
export async function pushMutations(
  settings: SyncConnectionSettings,
  request: BatchUpsertRequest
): Promise<BatchUpsertResponse> {
  const url = buildUrl(settings.webAppUrl, {
    token: settings.apiSecret,
  });
  const res = await fetch(url, {
    method: 'POST',
    redirect: 'follow',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8',
    },
    body: JSON.stringify(request),
  });
  const json = (await res.json()) as BatchUpsertResponse;
  if (!json.ok) {
    throw new Error(json.error || `Sync failed (${json.status ?? res.status})`);
  }
  return json;
}
