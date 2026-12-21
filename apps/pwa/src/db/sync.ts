import {
  DEFAULT_CONFIG,
  type Account,
  type AIVisibility,
  type AppConfig,
  type BusinessEntry,
  type Expense,
  type Goal,
  type Income,
  type InflationRow,
  type Installment,
  type Investment,
  type MarketRate,
  type Recurring,
  type SheetTabName,
  type SyncAction,
  type WishlistItem,
} from '@budget-os/shared';
import {
  fetchBootstrap,
  isSyncConfigured,
  loadSyncSettings,
  pushMutations,
} from '../api/client';
import { toIsoDate } from '../domain/cycle';
import { db } from './database';

export function newUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

async function enqueueMutation(
  tab: SheetTabName,
  action: SyncAction,
  payload: Record<string, unknown>
): Promise<void> {
  const mutationId = newUuid();
  await db.sync_queue.put({
    id: mutationId,
    tab,
    action,
    payload,
    synced: false,
    created_at: new Date().toISOString(),
  });
}

// ---------- Optimistic Write Helpers (Write IndexedDB first -> Queue Sync) ----------

export async function saveExpense(
  input: Omit<Expense, 'id' | 'updated_at'> & { id?: string }
): Promise<Expense> {
  const record: Expense = {
    ...input,
    id: input.id ?? newUuid(),
    created_by: input.created_by ?? 'user',
    updated_by: 'user',
    updated_at: new Date().toISOString(),
  };
  await db.expenses.put(record);
  await enqueueMutation('Expenses', 'upsert', record as unknown as Record<string, unknown>);
  return record;
}

export async function deleteExpense(id: string): Promise<void> {
  await db.expenses.delete(id);
  await enqueueMutation('Expenses', 'delete', { id });
}

export async function saveAccount(
  input: Omit<Account, 'id' | 'updated_at'> & { id?: string }
): Promise<Account> {
  const record: Account = {
    ...input,
    id: input.id ?? newUuid(),
    status: input.status ?? 'active',
    created_by: input.created_by ?? 'user',
    updated_by: 'user',
    updated_at: new Date().toISOString(),
  };
  await db.accounts.put(record);
  await enqueueMutation('Accounts', 'upsert', record as unknown as Record<string, unknown>);
  return record;
}

export async function deleteAccount(id: string): Promise<void> {
  await db.accounts.delete(id);
  await enqueueMutation('Accounts', 'delete', { id });
}

/**
 * 1-Tap Balance Sync (Spec §5.2 & §9.6):
 * delta = actual_bank_balance - app_calculated_balance
 */
export async function reconcileAccountBalance(params: {
  accountName: string;
  actualBalance: number;
  calculatedBalance: number;
}): Promise<Expense | null> {
  const delta = Math.round((params.actualBalance - params.calculatedBalance) * 100) / 100;
  if (Math.abs(delta) < 0.01) return null;

  const isIncrease = delta > 0;
  return saveExpense({
    date: toIsoDate(new Date()),
    amount: Math.abs(delta),
    quantity: 1,
    entry_kind: 'reconciliation',
    payment_method: isIncrease ? '' : params.accountName,
    target_account: isIncrease ? params.accountName : '',
    tags: '',
    is_mandatory: true,
    reason: '',
    notes: `1-Tap Balance Sync (${isIncrease ? '+' : '-'})`,
    is_private: false,
    affects_balance: true,
  });
}

export async function saveIncome(
  input: Omit<Income, 'id' | 'updated_at'> & { id?: string }
): Promise<Income> {
  const record: Income = {
    ...input,
    id: input.id ?? newUuid(),
    created_by: input.created_by ?? 'user',
    updated_by: 'user',
    updated_at: new Date().toISOString(),
  };
  await db.income.put(record);
  await enqueueMutation('Income', 'upsert', record as unknown as Record<string, unknown>);
  return record;
}

export async function deleteIncome(id: string): Promise<void> {
  await db.income.delete(id);
  await enqueueMutation('Income', 'delete', { id });
}

export async function saveRecurring(
  input: Omit<Recurring, 'id' | 'updated_at'> & { id?: string }
): Promise<Recurring> {
  const record: Recurring = {
    ...input,
    id: input.id ?? newUuid(),
    created_by: input.created_by ?? 'user',
    updated_by: 'user',
    updated_at: new Date().toISOString(),
  };
  await db.recurring.put(record);
  await enqueueMutation('Recurring', 'upsert', record as unknown as Record<string, unknown>);
  return record;
}

export async function deleteRecurring(id: string): Promise<void> {
  await db.recurring.delete(id);
  await enqueueMutation('Recurring', 'delete', { id });
}

export async function saveGoal(
  input: Omit<Goal, 'id' | 'updated_at'> & { id?: string }
): Promise<Goal> {
  const record: Goal = {
    ...input,
    id: input.id ?? newUuid(),
    created_by: input.created_by ?? 'user',
    updated_by: 'user',
    updated_at: new Date().toISOString(),
  };
  await db.goals.put(record);
  await enqueueMutation('Goals', 'upsert', record as unknown as Record<string, unknown>);
  return record;
}

export async function saveInstallment(
  input: Omit<Installment, 'id' | 'updated_at'> & { id?: string }
): Promise<Installment> {
  const record: Installment = {
    ...input,
    id: input.id ?? newUuid(),
    created_by: input.created_by ?? 'user',
    updated_by: 'user',
    updated_at: new Date().toISOString(),
  };
  await db.installments.put(record);
  await enqueueMutation('Installments', 'upsert', record as unknown as Record<string, unknown>);
  return record;
}

export async function deleteInstallment(id: string): Promise<void> {
  await db.installments.delete(id);
  await enqueueMutation('Installments', 'delete', { id });
}

export async function saveInvestment(
  input: Omit<Investment, 'id' | 'updated_at'> & { id?: string }
): Promise<Investment> {
  const record: Investment = {
    ...input,
    id: input.id ?? newUuid(),
    created_by: input.created_by ?? 'user',
    updated_by: 'user',
    updated_at: new Date().toISOString(),
  };
  await db.investments.put(record);
  await enqueueMutation('Investments', 'upsert', record as unknown as Record<string, unknown>);
  return record;
}

export async function deleteInvestment(id: string): Promise<void> {
  await db.investments.delete(id);
  await enqueueMutation('Investments', 'delete', { id });
}

export async function saveBusinessEntry(
  input: Omit<BusinessEntry, 'id' | 'updated_at'> & { id?: string }
): Promise<BusinessEntry> {
  const record: BusinessEntry = {
    ...input,
    id: input.id ?? newUuid(),
    created_by: input.created_by ?? 'user',
    updated_by: 'user',
    updated_at: new Date().toISOString(),
  };
  await db.business.put(record);
  await enqueueMutation('Business', 'upsert', record as unknown as Record<string, unknown>);
  return record;
}

export async function deleteBusinessEntry(id: string): Promise<void> {
  await db.business.delete(id);
  await enqueueMutation('Business', 'delete', { id });
}

export async function saveWishlistItem(
  input: Omit<WishlistItem, 'id' | 'updated_at'> & { id?: string }
): Promise<WishlistItem> {
  const record: WishlistItem = {
    ...input,
    id: input.id ?? newUuid(),
    created_by: input.created_by ?? 'user',
    updated_by: 'user',
    updated_at: new Date().toISOString(),
  };
  await db.wishlist.put(record);
  await enqueueMutation('Wishlist', 'upsert', record as unknown as Record<string, unknown>);
  return record;
}

export async function deleteWishlistItem(id: string): Promise<void> {
  await db.wishlist.delete(id);
  await enqueueMutation('Wishlist', 'delete', { id });
}

export async function saveMarketRate(
  input: Omit<MarketRate, 'updated_at'>
): Promise<MarketRate> {
  const record: MarketRate = {
    ...input,
    created_by: input.created_by ?? 'user',
    updated_by: 'user',
    updated_at: new Date().toISOString(),
  };
  await db.market_rates.put(record);
  await enqueueMutation('Market_Rates', 'upsert', record as unknown as Record<string, unknown>);
  return record;
}

export async function saveInflationRow(
  input: Omit<InflationRow, 'id' | 'updated_at'> & { id?: string }
): Promise<InflationRow> {
  const record: InflationRow = {
    ...input,
    id: input.id ?? `${input.month}_${input.source}`,
    created_by: input.created_by ?? 'user',
    updated_by: 'user',
    updated_at: new Date().toISOString(),
  };
  await db.inflation.put(record);
  await enqueueMutation('Inflation', 'upsert', record as unknown as Record<string, unknown>);
  return record;
}

export async function deleteInflationRow(id: string): Promise<void> {
  await db.inflation.delete(id);
  await enqueueMutation('Inflation', 'delete', { id });
}

export async function saveConfigKey<K extends keyof AppConfig>(
  key: K,
  value: AppConfig[K]
): Promise<void> {
  const now = new Date().toISOString();
  await db.config.put({ key, value, updated_at: now });
  await enqueueMutation('Config', 'upsert', { key, value, updated_at: now });
}

export function buildConfigFromRows(
  rows: Array<{ key: string; value: unknown }> | undefined
): AppConfig {
  const merged: AppConfig = {
    ...DEFAULT_CONFIG,
    AI_Visibility: { ...DEFAULT_CONFIG.AI_Visibility },
    saved_contacts: [...(DEFAULT_CONFIG.saved_contacts ?? [])],
    bank_spreads: { ...(DEFAULT_CONFIG.bank_spreads ?? {}) },
    bank_metal_quotes: { ...(DEFAULT_CONFIG.bank_metal_quotes ?? {}) },
    custom_investment_assets: [...(DEFAULT_CONFIG.custom_investment_assets ?? [])],
    asset_prices: { ...(DEFAULT_CONFIG.asset_prices ?? {}) },
  };
  if (!rows) return merged;
  for (const row of rows) {
    if (row.key === 'AI_Visibility' && row.value && typeof row.value === 'object') {
      merged.AI_Visibility = {
        ...DEFAULT_CONFIG.AI_Visibility,
        ...(row.value as Partial<AIVisibility>),
      };
    } else if (row.key in DEFAULT_CONFIG && row.value !== undefined) {
      (merged as Record<string, unknown>)[row.key] = row.value;
    }
  }
  return merged;
}

// ---------- Background Sync Engine ----------

export interface SyncResult {
  pushedCount: number;
  pulled: boolean;
  skippedReason?: 'offline' | 'unconfigured' | 'already_syncing';
  error?: string;
}

let isFlushing = false;

export async function flushSyncQueue(options?: {
  pullAfterPush?: boolean;
}): Promise<SyncResult> {
  if (isFlushing) {
    return { pushedCount: 0, pulled: false, skippedReason: 'already_syncing' };
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { pushedCount: 0, pulled: false, skippedReason: 'offline' };
  }
  const settings = loadSyncSettings();
  if (!isSyncConfigured(settings)) {
    return { pushedCount: 0, pulled: false, skippedReason: 'unconfigured' };
  }

  isFlushing = true;
  let pushedCount = 0;

  try {
    const pending = await db.sync_queue
      .filter((item) => !item.synced)
      .sortBy('created_at');

    if (pending.length > 0) {
      const response = await pushMutations(settings, {
        mutations: pending.map((item) => ({
          mutation_id: item.id,
          tab: item.tab,
          action: item.action,
          payload: item.payload,
        })),
      });

      const syncedSet = new Set(response.synced_ids ?? []);
      if (syncedSet.size > 0) {
        await db.sync_queue.bulkDelete(Array.from(syncedSet));
        pushedCount = syncedSet.size;
      }

      if (response.errors && response.errors.length > 0) {
        for (const err of response.errors) {
          await db.sync_queue.update(err.mutation_id, { error: err.error });
        }
      }
    }

    let pulled = false;
    if (options?.pullAfterPush) {
      await pullFromSheet();
      pulled = true;
    }

    await db.meta.put({ key: 'last_sync_at', value: new Date().toISOString() });
    return { pushedCount, pulled };
  } catch (err) {
    return {
      pushedCount,
      pulled: false,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    isFlushing = false;
  }
}

export async function pullFromSheet(): Promise<void> {
  const settings = loadSyncSettings();
  if (!isSyncConfigured(settings)) {
    throw new Error('Configure Apps Script URL and API Secret in Settings first.');
  }
  const data = await fetchBootstrap(settings);
  const now = new Date().toISOString();

  await db.transaction(
    'rw',
    [
      db.accounts,
      db.income,
      db.recurring,
      db.expenses,
      db.installments,
      db.business,
      db.investments,
      db.goals,
      db.wishlist,
      db.market_rates,
      db.inflation,
      db.config,
      db.meta,
    ],
    async () => {
      await db.accounts.clear();
      await db.income.clear();
      await db.recurring.clear();
      await db.expenses.clear();
      await db.installments.clear();
      await db.business.clear();
      await db.investments.clear();
      await db.goals.clear();
      await db.wishlist.clear();
      await db.market_rates.clear();
      await db.inflation.clear();

      if (data.Accounts?.length) await db.accounts.bulkPut(data.Accounts);
      if (data.Income?.length) await db.income.bulkPut(data.Income);
      if (data.Recurring?.length) await db.recurring.bulkPut(data.Recurring);
      if (data.Expenses?.length) await db.expenses.bulkPut(data.Expenses);
      if (data.Installments?.length) await db.installments.bulkPut(data.Installments);
      if (data.Business?.length) await db.business.bulkPut(data.Business);
      if (data.Investments?.length) await db.investments.bulkPut(data.Investments);
      if (data.Goals?.length) await db.goals.bulkPut(data.Goals);
      if (data.Wishlist?.length) await db.wishlist.bulkPut(data.Wishlist);
      if (data.Market_Rates?.length) await db.market_rates.bulkPut(data.Market_Rates);
      if (data.Inflation?.length) await db.inflation.bulkPut(data.Inflation);

      if (data.Config) {
        const configRows = Object.entries(data.Config).map(([key, value]) => ({
          key,
          value,
          updated_at: now,
        }));
        if (configRows.length) await db.config.bulkPut(configRows);
      }

      await db.meta.delete('is_demo_data');
      await db.meta.put({ key: 'last_sync_at', value: now });
      await db.meta.put({ key: 'initialized_v1', value: 'true' });
    }
  );
}
