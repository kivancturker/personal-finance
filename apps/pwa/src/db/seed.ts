import { DEFAULT_CONFIG } from '@budget-os/shared';
import { db } from './database';

/**
 * Ensures baseline Config keys exist in IndexedDB and removes any legacy
 * `is_demo_data` meta flag (Spec §9.1 — zero auto-seeded mock data).
 */
export async function ensureConfigSeeded(): Promise<void> {
  await db.meta.delete('is_demo_data');

  const existingRows = await db.config.toArray();
  const existingKeys = new Set(existingRows.map((r) => r.key));
  const now = new Date().toISOString();

  const missingEntries = Object.entries(DEFAULT_CONFIG)
    .filter(([key]) => !existingKeys.has(key))
    .map(([key, value]) => ({
      key,
      value,
      updated_at: now,
    }));

  if (missingEntries.length > 0) {
    await db.config.bulkPut(missingEntries);
  }
}

export async function clearAllLocalData(): Promise<void> {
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
      db.sync_queue,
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
      await db.sync_queue.clear();
      await db.meta.delete('is_demo_data');
      await db.meta.put({ key: 'initialized_v1', value: 'true' });
    }
  );
}
