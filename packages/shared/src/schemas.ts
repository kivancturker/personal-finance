import { z } from 'zod';

export const CurrencySchema = z.enum(['TRY', 'USD', 'EUR']);
export type Currency = z.infer<typeof CurrencySchema>;

export const ProvenanceActorSchema = z.enum(['user', 'ai']);
export type ProvenanceActor = z.infer<typeof ProvenanceActorSchema>;

export const AccountTypeSchema = z.enum([
  'cash',
  'physical_cash',
  'investment',
  'credit_card',
  'meal_card',
]);
export type AccountType = z.infer<typeof AccountTypeSchema>;

export const AccountStatusSchema = z.enum(['active', 'closed']);
export type AccountStatus = z.infer<typeof AccountStatusSchema>;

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
  // V2 fields (optional for backwards compatibility with V1 rows)
  status: AccountStatusSchema.optional(),
  balance_as_of_date: z.string().optional(),
  monthly_interest_rate_pct: z.number().nonnegative().optional(),
  unpaid_statement_balance: z.number().nonnegative().optional(),
  source_note: z.string().optional(),
  created_by: ProvenanceActorSchema.optional(),
  updated_by: ProvenanceActorSchema.optional(),
});
export type Account = z.infer<typeof AccountSchema>;

export const IncomeTypeSchema = z.enum([
  'salary',
  'overtime',
  'salary_deduction',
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
  // V2 fields
  counts_in_safe_to_spend: z.boolean().optional(),
  affects_balance: z.boolean().optional(),
  sender_name: z.string().optional(),
  sender_bank: z.string().optional(),
  created_by: ProvenanceActorSchema.optional(),
  updated_by: ProvenanceActorSchema.optional(),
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
  // V2 fields
  created_by: ProvenanceActorSchema.optional(),
  updated_by: ProvenanceActorSchema.optional(),
});
export type Recurring = z.infer<typeof RecurringSchema>;

export const EntryKindSchema = z.enum(['expense', 'transfer', 'reconciliation']);
export type EntryKind = z.infer<typeof EntryKindSchema>;

export const TransferChannelSchema = z.enum(['', 'FAST', 'EFT', 'Havale']);
export type TransferChannel = z.infer<typeof TransferChannelSchema>;

export const ReceiptItemSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  qty: z.number().positive().default(1),
  unit_price: z.number().nonnegative(),
  line_total: z.number().nonnegative(),
  is_mandatory: z.boolean().default(true),
  reason: z.string().default(''),
  tag: z.string().default(''),
});
export type ReceiptItem = z.infer<typeof ReceiptItemSchema>;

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
  // V2 fields
  merchant: z.string().optional(),
  recipient_bank: z.string().optional(),
  transfer_channel: TransferChannelSchema.optional(),
  transfer_fee: z.number().nonnegative().optional(),
  affects_balance: z.boolean().optional(),
  receipt_items: z.array(ReceiptItemSchema).optional(),
  created_by: ProvenanceActorSchema.optional(),
  updated_by: ProvenanceActorSchema.optional(),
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
  // V2 fields
  created_by: ProvenanceActorSchema.optional(),
  updated_by: ProvenanceActorSchema.optional(),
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
  // V2 fields
  created_by: ProvenanceActorSchema.optional(),
  updated_by: ProvenanceActorSchema.optional(),
});
export type BusinessEntry = z.infer<typeof BusinessEntrySchema>;

export const InvestmentAssetCategorySchema = z.enum([
  'precious_metal',
  'fx',
  'stock',
  'etf',
  'fund',
  'crypto',
  'bond',
  'other',
]);
export type InvestmentAssetCategory = z.infer<typeof InvestmentAssetCategorySchema>;

export const BuiltInInvestmentAssetSchema = z.enum([
  // Precious Metals (Global bullion & Turkish Darphane formats)
  'gold_gram',
  'gold_22k_gram',
  'gold_quarter',
  'gold_half',
  'gold_full',
  'gold_republic',
  'gold_resat',
  'gold_gremse',
  'gold_ons',
  'silver_gram',
  'silver_ons',
  'platinum_gram',
  'palladium_gram',
  'rhodium_gram',
  // Foreign Currencies (FX)
  'usd',
  'eur',
  'gbp',
  'chf',
  'jpy',
  // Legacy generic buckets
  'fund',
  'stock',
]);
export type BuiltInInvestmentAsset = z.infer<typeof BuiltInInvestmentAssetSchema>;

/**
 * Supports all built-in precious metals & FX keys PLUS custom user/AI-created stock/ETF/fund/crypto IDs.
 */
export const InvestmentAssetSchema = z.string().min(1);
export type InvestmentAsset = z.infer<typeof InvestmentAssetSchema>;

export const CustomInvestmentAssetSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  symbol: z.string().default(''),
  category: InvestmentAssetCategorySchema.default('stock'),
  currency: CurrencySchema.default('TRY'),
  unit_label: z.string().default('share'),
  current_price: z.number().nonnegative().optional(),
  price_updated_at: z.string().optional(),
  source_note: z.string().optional(),
  created_by: ProvenanceActorSchema.optional(),
  updated_by: ProvenanceActorSchema.optional(),
});
export type CustomInvestmentAsset = z.infer<typeof CustomInvestmentAssetSchema>;

export const AssetPriceQuoteSchema = z.object({
  asset: z.string().min(1),
  price: z.number().nonnegative(),
  currency: CurrencySchema.default('TRY'),
  date: z.string(),
  source_note: z.string().optional(),
  updated_at: z.string().optional(),
  created_by: ProvenanceActorSchema.optional(),
  updated_by: ProvenanceActorSchema.optional(),
});
export type AssetPriceQuote = z.infer<typeof AssetPriceQuoteSchema>;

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
  // V2 fields
  created_by: ProvenanceActorSchema.optional(),
  updated_by: ProvenanceActorSchema.optional(),
  // V2.1 Investment Accounts & Custom Assets fields
  account_name: z.string().optional(),
  asset_label: z.string().optional(),
  asset_category: InvestmentAssetCategorySchema.optional(),
  notes: z.string().optional(),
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
  // V2 fields
  created_by: ProvenanceActorSchema.optional(),
  updated_by: ProvenanceActorSchema.optional(),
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
  // V2 fields
  created_by: ProvenanceActorSchema.optional(),
  updated_by: ProvenanceActorSchema.optional(),
});
export type WishlistItem = z.infer<typeof WishlistItemSchema>;

export const RateTypeSchema = z.enum(['ziraat_buy', 'bank_quote', 'tcmb', 'spot']);
export type RateType = z.infer<typeof RateTypeSchema>;

export const MarketRateSchema = z.object({
  date: z.string(), // YYYY-MM-DD (Primary key)
  usd_try: z.number().positive(),
  eur_try: z.number().positive(),
  gold_gram_try: z.number().positive(),
  silver_gram_try: z.number().positive(),
  rate_type: RateTypeSchema.default('tcmb'),
  updated_at: z.string().default(''),
  // V2 fields
  bank_name: z.string().optional(),
  gold_buy_try: z.number().nonnegative().optional(),
  gold_sell_try: z.number().nonnegative().optional(),
  silver_buy_try: z.number().nonnegative().optional(),
  silver_sell_try: z.number().nonnegative().optional(),
  source_note: z.string().optional(),
  created_by: ProvenanceActorSchema.optional(),
  updated_by: ProvenanceActorSchema.optional(),
});
export type MarketRate = z.infer<typeof MarketRateSchema>;

export const BankMetalQuoteSchema = z.object({
  bank_name: z.string().min(1),
  date: z.string(), // YYYY-MM-DD
  gold_buy_try: z.number().nonnegative().optional(), // Bank's buyback price (what you get when selling)
  gold_sell_try: z.number().nonnegative().optional(), // Bank's selling price (what you pay when buying)
  silver_buy_try: z.number().nonnegative().optional(),
  silver_sell_try: z.number().nonnegative().optional(),
  platinum_buy_try: z.number().nonnegative().optional(),
  platinum_sell_try: z.number().nonnegative().optional(),
  palladium_buy_try: z.number().nonnegative().optional(),
  palladium_sell_try: z.number().nonnegative().optional(),
  rhodium_buy_try: z.number().nonnegative().optional(),
  rhodium_sell_try: z.number().nonnegative().optional(),
  source_note: z.string().optional(),
  updated_at: z.string().optional(),
  created_by: ProvenanceActorSchema.optional(),
  updated_by: ProvenanceActorSchema.optional(),
});
export type BankMetalQuote = z.infer<typeof BankMetalQuoteSchema>;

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
  // V2 fields
  created_by: ProvenanceActorSchema.optional(),
  updated_by: ProvenanceActorSchema.optional(),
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

/**
 * Saved Contacts / Recipients for EFT / FAST / Havale (Spec §9.8).
 * Strictly NO IBANs or banking credentials.
 */
export const SavedContactSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  bank_name: z.string().default(''),
  relation: z.string().default(''),
  default_is_mandatory: z.boolean().default(true),
  default_reason: z.string().default('Family'),
  notes: z.string().default(''),
});
export type SavedContact = z.infer<typeof SavedContactSchema>;

export const AIVisibilitySchema = z.object({
  share_salary: z.boolean().default(false),
  share_accounts_and_balances: z.boolean().optional(),
  share_credit_cards: z.boolean().optional(),
  share_investments: z.enum(['NONE', 'PERCENT_ONLY', 'FULL']).default('PERCENT_ONLY'),
  share_business: z.boolean().default(true),
  share_receipts: z.boolean().optional(),
  include_private_rows: z.boolean().optional(),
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
  // V2 config keys
  saved_contacts: z.array(SavedContactSchema).optional(),
  bank_spreads: z.record(z.string(), z.number().min(0).max(20)).optional(),
  bank_metal_quotes: z.record(z.string(), BankMetalQuoteSchema).optional(),
  // V2.1 Investment Catalog & Custom Asset Prices
  custom_investment_assets: z.array(CustomInvestmentAssetSchema).optional(),
  asset_prices: z.record(z.string(), AssetPriceQuoteSchema).optional(),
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
