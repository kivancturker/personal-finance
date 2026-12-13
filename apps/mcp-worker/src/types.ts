import type {
  BatchUpsertRequest,
  BatchUpsertResponse,
  BootstrapPayload,
} from '@budget-os/shared';

export interface WorkerEnv {
  APPS_SCRIPT_URL: string;
  APPS_SCRIPT_SECRET: string;
  MCP_AUTH_TOKEN: string;
  DEFAULT_TIMEZONE?: string;
}

export interface SheetGateway {
  fetchBootstrap(): Promise<BootstrapPayload>;
  pushMutations(request: BatchUpsertRequest): Promise<BatchUpsertResponse>;
}
