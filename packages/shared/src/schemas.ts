import { z } from 'zod';

export const CurrencySchema = z.enum(['TRY', 'USD', 'EUR']);
export type Currency = z.infer<typeof CurrencySchema>;

export const AccountTypeSchema = z.enum([
  'cash',
  'investment',
  'credit_card',
  'meal_card',
]);
export type AccountType = z.infer<typeof AccountTypeSchema>;

export const AccountSchema = z.object({
  id: z.string().min(1),
  account_name: z.string().min(1),
  bank_name: z.string().default(''),
  account_type: AccountTypeSchema,
  currency: CurrencySchema.default('TRY'),
  starting_balance: z.number(),
  counts_in_net_worth: z.boolean().default(true),
  statement_day: z.number().int().min(1).max(31).nullable().default(null),
  due_day: z.number().int().min(1).max(31).nullable().default(null),
  is_private: z.boolean().default(false),
  updated_at: z.string(),
});
export type Account = z.infer<typeof AccountSchema>;

export const IncomeTypeSchema = z.enum([
  'salary',
  'overtime',
  'meal_allowance',
  'other_personal',
]);
export type IncomeType = z.infer<typeof IncomeTypeSchema>;

export const IncomeSchema = z.object({
  id: z.string().min(1),
  date: z.string(), // YYYY-MM-DD
  expected_day: z.number().int().min(1).max(31),
  type: IncomeTypeSchema,
  target_account: z.string().min(1),
  amount: z.number().nonnegative(),
  is_recurring: z.boolean().default(true),
  notes: z.string().default(''),
  is_private: z.boolean().default(false),
  updated_at: z.string(),
});
export type Income = z.infer<typeof IncomeSchema>;

export const RecurringCategorySchema = z.enum(['non_negotiable', 'subscription']);
export type RecurringCategory = z.infer<typeof RecurringCategorySchema>;

export const BillingCycleSchema = z.enum(['monthly', 'yearly']);
export type BillingCycle = z.infer<typeof BillingCycleSchema>;

export const RecurringStatusSchema = z.enum(['active', 'paused', 'canceled']);
export type RecurringStatus = z.infer<typeof RecurringStatusSchema>;

export const RecurringSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  category: RecurringCategorySchema,
  amount: z.number().nonnegative(),
  currency: CurrencySchema.default('TRY'),
  billing_cycle: BillingCycleSchema.default('monthly'),
  billing_day: z.number().int().min(1).max(31),
  payment_method: z.string().min(1),
  is_mandatory: z.boolean().default(false),
  status: RecurringStatusSchema.default('active'),
  is_private: z.boolean().default(false),
  updated_at: z.string(),
});
export type Recurring = z.infer<typeof RecurringSchema>;

export const EntryKindSchema = z.enum(['expense', 'transfer', 'reconciliation']);
export type EntryKind = z.infer<typeof EntryKindSchema>;

export const ExpenseSchema = z.object({
  id: z.string().min(1),
  date: z.string(), // YYYY-MM-DD
  amount: z.number().nonnegative(),
  quantity: z.number().positive().default(1),
  entry_kind: EntryKindSchema.default('expense'),
  payment_method: z.string().default(''),
  target_account: z.string().default(''),
  tags: z.string().default(''), // comma-separated
  is_mandatory: z.boolean().default(true),
  reason: z.string().default(''),
  notes: z.string().default(''),
  is_private: z.boolean().default(false),
  updated_at: z.string(),
});
export type Expense = z.infer<typeof ExpenseSchema>;

export const InstallmentSchema = z.object({
  id: z.string().min(1),
  item_name: z.string().min(1),
  provider: z.string().min(1),
  total_amount: z.number().nonnegative(),
  total_months: z.number().int().positive(),
  monthly_amount: z.number().nonnegative(),
  start_month: z.string(), // YYYY-MM
  is_mandatory: z.boolean().default(false),
  reason: z.string().default(''),
  is_private: z.boolean().default(false),
  updated_at: z.string(),
});
export type Installment = z.infer<typeof InstallmentSchema>;

export const BusinessEntryTypeSchema = z.enum(['income', 'cost']);
export type BusinessEntryType = z.infer<typeof BusinessEntryTypeSchema>;

export const BusinessEntrySchema = z.object({
  id: z.string().min(1),
  date: z.string(),
  project: z.string().min(1),
  entry_type: BusinessEntryTypeSchema,
  category: z.string().default(''),
  amount: z.number().nonnegative(),
  currency: CurrencySchema.default('TRY'),
  try_amount: z.number().nonnegative(),
  payment_method: z.string().default(''),
  notes: z.string().default(''),
  is_private: z.boolean().default(false),
  updated_at: z.string(),
});
export type BusinessEntry = z.infer<typeof BusinessEntrySchema>;

export const InvestmentAssetSchema = z.enum([
  'gold_gram',
  'silver_gram',
  'usd',
  'eur',
  'fund',
  'stock',
]);
export type InvestmentAsset = z.infer<typeof InvestmentAssetSchema>;

export const InvestmentActionSchema = z.enum(['buy', 'sell']);
export type InvestmentAction = z.infer<typeof InvestmentActionSchema>;

export const InvestmentSchema = z.object({
  id: z.string().min(1),
  date: z.string(),
  asset: InvestmentAssetSchema,
  action: InvestmentActionSchema,
  quantity: z.number().positive(),
  unit_price: z.number().nonnegative(),
  commission_fee: z.number().nonnegative().default(0),
  total_paid: z.number().nonnegative(),
  bank: z.string().default('Ziraat Bank'),
  is_private: z.boolean().default(false),
  updated_at: z.string(),
});
export type Investment = z.infer<typeof InvestmentSchema>;

export const GoalTypeSchema = z.enum([
  'wealth_milestone',
  'unnecessary_cap',
  'monthly_savings',
  'subscription_cap',
]);
export type GoalType = z.infer<typeof GoalTypeSchema>;

export const GoalSchema = z.object({
  id: z.string().min(1),
  goal_type: GoalTypeSchema,
  name: z.string().min(1),
  target_amount: z.number().nonnegative(),
  target_tag: z.string().default(''),
  cycle_month: z.string().default('ALL'),
  deadline: z.string().default(''),
  is_private: z.boolean().default(false),
  updated_at: z.string(),
});
export type Goal = z.infer<typeof GoalSchema>;

export const WishlistScopeSchema = z.enum(['personal', 'business']);
export type WishlistScope = z.infer<typeof WishlistScopeSchema>;

export const WishlistStatusSchema = z.enum(['watching', 'bought', 'skipped']);
export type WishlistStatus = z.infer<typeof WishlistStatusSchema>;

export const WishlistItemSchema = z.object({
  id: z.string().min(1),
  item_name: z.string().min(1),
  price: z.number().nonnegative(),
  currency: CurrencySchema.default('TRY'),
  scope: WishlistScopeSchema.default('personal'),
  need_score: z.number().int().min(1).max(5),
  want_score: z.number().int().min(1).max(5),
  why_reason: z.string().default(''),
  cooldown_until: z.string().default(''),
  status: WishlistStatusSchema.default('watching'),
  is_private: z.boolean().default(false),
  updated_at: z.string(),
});
export type WishlistItem = z.infer<typeof WishlistItemSchema>;

export const RateTypeSchema = z.enum(['ziraat_buy', 'tcmb', 'spot']);
export type RateType = z.infer<typeof RateTypeSchema>;

export const MarketRateSchema = z.object({
  date: z.string(), // YYYY-MM-DD (Primary key)
  usd_try: z.number().positive(),
  eur_try: z.number().positive(),
  gold_gram_try: z.number().positive(),
  silver_gram_try: z.number().positive(),
  rate_type: RateTypeSchema.default('tcmb'),
  updated_at: z.string().default(''),
});
export type MarketRate = z.infer<typeof MarketRateSchema>;

export const InflationSourceSchema = z.enum(['TUIK', 'ENAG', 'ITO']);
export type InflationSource = z.infer<typeof InflationSourceSchema>;

export const InflationRowSchema = z.object({
  id: z.string().min(1), // e.g., 2026-11_TUIK
  month: z.string(), // YYYY-MM
  source: InflationSourceSchema,
  monthly_pct: z.number(),
  source_url: z.string().default(''),
  credibility_note: z.string().default(''),
  updated_at: z.string(),
});
export type InflationRow = z.infer<typeof InflationRowSchema>;

export const RoutinePresetSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  unit_price: z.number().nonnegative(),
  tags: z.array(z.string()),
  is_mandatory: z.boolean(),
  reason: z.string(),
  payment_method: z.string(),
  default_qty: z.number().positive().default(1),
  quick_qtys: z.array(z.number().positive()).default([1, 2]),
});
export type RoutinePreset = z.infer<typeof RoutinePresetSchema>;

export const AIVisibilitySchema = z.object({
  share_salary: z.boolean().default(false),
  share_investments: z.enum(['NONE', 'PERCENT_ONLY', 'FULL']).default('PERCENT_ONLY'),
  share_business: z.boolean().default(true),
});
export type AIVisibility = z.infer<typeof AIVisibilitySchema>;

export const AppConfigSchema = z.object({
  cycle_start_day: z.number().int().min(1).max(28).default(5),
  ziraat_spread_pct: z.number().min(0).max(20).default(1.8),
  tags: z.array(z.string()),
  mandatory_reasons: z.array(z.string()),
  unnecessary_reasons: z.array(z.string()),
  routine_presets: z.array(RoutinePresetSchema),
  AI_Visibility: AIVisibilitySchema,
});
export type AppConfig = z.infer<typeof AppConfigSchema>;

export const SheetTabNameSchema = z.enum([
  'Accounts',
  'Income',
  'Recurring',
  'Expenses',
  'Installments',
  'Business',
  'Investments',
  'Goals',
  'Wishlist',
  'Market_Rates',
  'Inflation',
  'Config',
]);
export type SheetTabName = z.infer<typeof SheetTabNameSchema>;

export const SyncActionSchema = z.enum(['upsert', 'delete']);
export type SyncAction = z.infer<typeof SyncActionSchema>;

export interface SyncQueueItem {
  id: string;
  tab: SheetTabName;
  action: SyncAction;
  payload: Record<string, unknown>;
  synced: boolean;
  created_at: string;
  error?: string;
}

export interface BootstrapPayload {
  Accounts: Account[];
  Income: Income[];
  Recurring: Recurring[];
  Expenses: Expense[];
  Installments: Installment[];
  Business: BusinessEntry[];
  Investments: Investment[];
  Goals: Goal[];
  Wishlist: WishlistItem[];
  Market_Rates: MarketRate[];
  Inflation: InflationRow[];
  Config: Partial<AppConfig>;
  server_time?: string;
}

export interface BatchUpsertRequest {
  mutations: Array<{
    mutation_id: string;
    tab: SheetTabName;
    action: SyncAction;
    payload: Record<string, unknown>;
  }>;
}

export interface BatchUpsertResponse {
  ok: boolean;
  synced_ids: string[];
  errors?: Array<{ mutation_id: string; error: string }>;
  server_time?: string;
  error?: string;
  status?: number;
}
