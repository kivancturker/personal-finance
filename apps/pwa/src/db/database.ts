import Dexie, { type Table } from 'dexie';
import type {
  Account,
  BusinessEntry,
  Expense,
  Goal,
  Income,
  InflationRow,
  Installment,
  Investment,
  MarketRate,
  Recurring,
  SyncQueueItem,
  WishlistItem,
} from '@budget-os/shared';

export interface ConfigRow {
  key: string;
  value: unknown;
  updated_at: string;
}

export interface MetaRow {
  key: string;
  value: string;
}

export class BudgetOSDB extends Dexie {
  accounts!: Table<Account, string>;
  income!: Table<Income, string>;
  recurring!: Table<Recurring, string>;
  expenses!: Table<Expense, string>;
  installments!: Table<Installment, string>;
  business!: Table<BusinessEntry, string>;
  investments!: Table<Investment, string>;
  goals!: Table<Goal, string>;
  wishlist!: Table<WishlistItem, string>;
  market_rates!: Table<MarketRate, string>;
  inflation!: Table<InflationRow, string>;
  config!: Table<ConfigRow, string>;
  sync_queue!: Table<SyncQueueItem, string>;
  meta!: Table<MetaRow, string>;

  constructor() {
    super('BudgetOSDB');
    this.version(1).stores({
      accounts: 'id, account_name, account_type',
      income: 'id, date, type, target_account',
      recurring: 'id, category, status, billing_day',
      expenses: 'id, date, entry_kind, payment_method, is_mandatory',
      installments: 'id, provider, start_month',
      business: 'id, date, project, entry_type',
      investments: 'id, date, asset, action',
      goals: 'id, goal_type, cycle_month',
      wishlist: 'id, scope, status',
      market_rates: 'date',
      inflation: 'id, month, source',
      config: 'key',
      sync_queue: 'id, tab, synced, created_at',
      meta: 'key',
    });
  }
}

export const db = new BudgetOSDB();
