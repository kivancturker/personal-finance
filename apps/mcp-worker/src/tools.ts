import {
  BUILT_IN_ASSET_MAP,
  CurrencySchema,
  InflationSourceSchema,
  InvestmentActionSchema,
  InvestmentAssetCategorySchema,
  RateTypeSchema,
  type Account,
  type BankMetalQuote,
  type BusinessEntry,
  type Currency,
  type CustomInvestmentAsset,
  type Expense,
  type Goal,
  type Income,
  type MarketRate,
} from '@budget-os/shared';
import { z } from 'zod';
import {
  applyPrivacyFirewall,
  buildRedactedPortfolioView,
  getLatestMarketRate,
} from './privacy';
import type { SheetGateway } from './types';

const TR_CARD_TAX_MULTIPLIER = 1.3;

// ---------- Date & Cycle Helpers (pure, timezone-safe) ----------

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function daysInMonth(year: number, month1Based: number): number {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

export function getIstanbulTodayIso(now: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Istanbul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // fallback to UTC
  }
  return now.toISOString().slice(0, 10);
}

function getCycleWindow(
  todayIso: string,
  cycleStartDay: number,
  explicitCycleMonth?: string
): {
  startDate: string;
  endDate: string;
  cycleMonth: string;
  totalDays: number;
  daysLeft: number;
} {
  const startDay = Math.max(1, Math.min(28, Math.floor(cycleStartDay)));

  let startYear: number;
  let startMonth: number;

  if (explicitCycleMonth && /^\d{4}-\d{2}$/.test(explicitCycleMonth)) {
    [startYear, startMonth] = explicitCycleMonth.split('-').map(Number);
  } else {
    const [y, m, d] = todayIso.split('-').map(Number);
    if (startDay === 1 || d >= startDay) {
      startYear = y;
      startMonth = m;
    } else if (m === 1) {
      startYear = y - 1;
      startMonth = 12;
    } else {
      startYear = y;
      startMonth = m - 1;
    }
  }

  let endYear = startYear;
  let endMonth = startMonth;
  let endDay: number;
  if (startDay === 1) {
    endDay = daysInMonth(startYear, startMonth);
  } else {
    endMonth += 1;
    if (endMonth > 12) {
      endMonth = 1;
      endYear += 1;
    }
    endDay = Math.min(startDay - 1, daysInMonth(endYear, endMonth));
  }

  const startDate = `${startYear}-${pad2(startMonth)}-${pad2(startDay)}`;
  const endDate = `${endYear}-${pad2(endMonth)}-${pad2(endDay)}`;
  const startMs = Date.UTC(startYear, startMonth - 1, startDay);
  const endMs = Date.UTC(endYear, endMonth - 1, endDay);
  const [ty, tm, td] = todayIso.split('-').map(Number);
  const todayMs = Date.UTC(ty, tm - 1, td);

  const totalDays = Math.max(1, Math.floor((endMs - startMs) / 86_400_000) + 1);
  const daysLeft = Math.max(1, Math.floor((endMs - todayMs) / 86_400_000) + 1);

  return {
    startDate,
    endDate,
    cycleMonth: `${startYear}-${pad2(startMonth)}`,
    totalDays,
    daysLeft,
  };
}

function addMonthsYm(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number);
  const total = y * 12 + (m - 1) + delta;
  return `${Math.floor(total / 12)}-${pad2((total % 12) + 1)}`;
}

function compareYm(a: string, b: string): number {
  const [ay, am] = a.split('-').map(Number);
  const [by, bm] = b.split('-').map(Number);
  return ay * 12 + am - (by * 12 + bm);
}

function convertTry(amount: number, currency: Currency, rate: MarketRate): number {
  if (currency === 'USD') return amount * rate.usd_try;
  if (currency === 'EUR') return amount * rate.eur_try;
  return amount;
}

function resolveGoal(
  goals: Goal[],
  type: Goal['goal_type'],
  cycleMonth: string,
  fallback: number
): number {
  const exact = goals.find((g) => g.goal_type === type && g.cycle_month === cycleMonth);
  if (exact) return exact.target_amount;
  const global = goals.find(
    (g) => g.goal_type === type && (g.cycle_month === 'ALL' || !g.cycle_month)
  );
  return global ? global.target_amount : fallback;
}

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `mcp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function affectsAccount(acc: Account | undefined, date: string, affectsBalance?: boolean): boolean {
  if (!acc) return false;
  if (affectsBalance === false) return false;
  const anchor = acc.balance_as_of_date?.slice(0, 10);
  if (anchor && date && date.slice(0, 10) < anchor) return false;
  return true;
}

function computeBalances(
  accounts: Account[],
  income: Income[],
  expenses: Expense[],
  business: BusinessEntry[]
): Map<string, number> {
  const bal = new Map<string, number>();
  const byName = new Map<string, Account>();
  for (const a of accounts) {
    bal.set(a.account_name, a.starting_balance);
    byName.set(a.account_name, a);
  }
  for (const inc of income) {
    const acc = byName.get(inc.target_account);
    if (!affectsAccount(acc, inc.date, inc.affects_balance)) continue;
    const prev = bal.get(inc.target_account) ?? 0;
    bal.set(
      inc.target_account,
      inc.type === 'salary_deduction' ? prev - inc.amount : prev + inc.amount
    );
  }
  for (const exp of expenses) {
    const fee = exp.transfer_fee ?? 0;
    if (exp.entry_kind === 'expense') {
      if (affectsAccount(byName.get(exp.payment_method), exp.date, exp.affects_balance)) {
        bal.set(exp.payment_method, (bal.get(exp.payment_method) ?? 0) - (exp.amount + fee));
      }
    } else if (exp.entry_kind === 'transfer') {
      if (affectsAccount(byName.get(exp.payment_method), exp.date, exp.affects_balance)) {
        bal.set(exp.payment_method, (bal.get(exp.payment_method) ?? 0) - (exp.amount + fee));
      }
      if (affectsAccount(byName.get(exp.target_account), exp.date, exp.affects_balance)) {
        bal.set(exp.target_account, (bal.get(exp.target_account) ?? 0) + exp.amount);
      }
    } else if (exp.entry_kind === 'reconciliation') {
      if (affectsAccount(byName.get(exp.payment_method), exp.date, exp.affects_balance)) {
        bal.set(exp.payment_method, (bal.get(exp.payment_method) ?? 0) - exp.amount);
      }
      if (affectsAccount(byName.get(exp.target_account), exp.date, exp.affects_balance)) {
        bal.set(exp.target_account, (bal.get(exp.target_account) ?? 0) + exp.amount);
      }
    }
  }
  for (const biz of business) {
    if (!affectsAccount(byName.get(biz.payment_method), biz.date, true)) continue;
    const prev = bal.get(biz.payment_method) ?? 0;
    bal.set(
      biz.payment_method,
      biz.entry_type === 'cost' ? prev - biz.try_amount : prev + biz.try_amount
    );
  }
  return bal;
}

function splitExpenseAmounts(exp: Expense): {
  total: number;
  mandatory: number;
  unnecessary: number;
  unnecessaryReasons: Array<{ reason: string; amount: number }>;
  tags: Record<string, number>;
} {
  const fee = exp.transfer_fee ?? 0;
  if (exp.receipt_items && exp.receipt_items.length > 0) {
    let mandatory = 0;
    let unnecessary = 0;
    const unnecessaryReasons: Array<{ reason: string; amount: number }> = [];
    const tags: Record<string, number> = {};
    for (const item of exp.receipt_items) {
      const lineTotal = item.line_total ?? item.qty * item.unit_price;
      if (item.is_mandatory) mandatory += lineTotal;
      else {
        unnecessary += lineTotal;
        unnecessaryReasons.push({
          reason: item.reason?.trim() || exp.reason?.trim() || 'Unspecified',
          amount: lineTotal,
        });
      }
      const t = item.tag?.trim().toLowerCase() || 'untagged';
      tags[t] = (tags[t] ?? 0) + lineTotal;
    }
    if (fee > 0) {
      if (exp.is_mandatory) mandatory += fee;
      else {
        unnecessary += fee;
        unnecessaryReasons.push({ reason: 'Transfer Fee', amount: fee });
      }
    }
    return { total: mandatory + unnecessary, mandatory, unnecessary, unnecessaryReasons, tags };
  }

  const total = exp.amount + fee;
  const tagList = exp.tags
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
  const tags: Record<string, number> = {};
  for (const t of tagList.length ? tagList : ['untagged']) {
    tags[t] = (tags[t] ?? 0) + total;
  }
  return {
    total,
    mandatory: exp.is_mandatory ? total : 0,
    unnecessary: exp.is_mandatory ? 0 : total,
    unnecessaryReasons: exp.is_mandatory
      ? []
      : [{ reason: exp.reason.trim() || 'Unspecified', amount: total }],
    tags,
  };
}

// ---------- Zod Input Schemas for MCP Tools ----------

const SpendingBreakdownArgs = z.object({
  cycle_month: z
    .string()
    .regex(/^\d{4}-\d{2}$/, 'Use YYYY-MM format')
    .optional(),
});

const ReceiptsQueryArgs = z.object({
  limit: z.number().int().min(1).max(100).default(25),
  merchant: z.string().optional(),
  month: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .optional(),
});

const LogExpenseArgs = z.object({
  amount: z.number().positive(),
  tags: z.union([z.string(), z.array(z.string())]).default(''),
  is_mandatory: z.boolean().default(false),
  reason: z.string().default(''),
  payment_method: z.string().min(1),
  merchant: z.string().optional(),
  quantity: z.number().positive().default(1),
  notes: z.string().default(''),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  is_private: z.boolean().default(false),
  affects_balance: z.boolean().default(true),
});

const SaveMarketDataArgs = z
  .object({
    inflation_rows: z
      .array(
        z.object({
          month: z.string().regex(/^\d{4}-\d{2}$/, 'Use YYYY-MM format'),
          source: InflationSourceSchema,
          monthly_pct: z.number(),
          source_url: z.string().default(''),
          credibility_note: z.string().default(''),
        })
      )
      .optional(),
    market_rates_row: z
      .object({
        date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
        usd_try: z.number().positive(),
        eur_try: z.number().positive(),
        gold_gram_try: z.number().positive(),
        silver_gram_try: z.number().positive(),
        rate_type: RateTypeSchema.default('tcmb'),
        bank_name: z.string().optional(),
        source_note: z.string().optional(),
      })
      .optional(),
  })
  .refine(
    (v) => (v.inflation_rows && v.inflation_rows.length > 0) || Boolean(v.market_rates_row),
    { message: 'Provide at least one inflation_rows entry or a market_rates_row.' }
  );

const UpdateCardInterestArgs = z.object({
  account_name: z.string().min(1),
  monthly_interest_rate_pct: z.number().min(0).max(50),
  unpaid_statement_balance: z.number().min(0).optional(),
  source_note: z.string().default('Updated via AI MCP'),
});

const SaveBankMetalQuotesArgs = z.object({
  bank_name: z.string().min(1),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  gold_buy_try: z.number().positive().optional(),
  gold_sell_try: z.number().positive().optional(),
  silver_buy_try: z.number().positive().optional(),
  silver_sell_try: z.number().positive().optional(),
  platinum_buy_try: z.number().positive().optional(),
  platinum_sell_try: z.number().positive().optional(),
  palladium_buy_try: z.number().positive().optional(),
  palladium_sell_try: z.number().positive().optional(),
  rhodium_buy_try: z.number().positive().optional(),
  rhodium_sell_try: z.number().positive().optional(),
  source_note: z.string().default('Fetched by AI via MCP'),
});

const SaveCustomInvestmentAssetArgs = z.object({
  id: z.string().min(1).optional(),
  label: z.string().min(1),
  symbol: z.string().min(1),
  category: InvestmentAssetCategorySchema.default('stock'),
  currency: CurrencySchema.default('TRY'),
  unit_label: z.string().default('share'),
  current_price: z.number().positive().optional(),
  source_note: z.string().default('Created by AI via MCP'),
});

const LogInvestmentArgs = z.object({
  asset: z.string().min(1),
  action: InvestmentActionSchema,
  quantity: z.number().positive(),
  unit_price: z.number().positive(),
  commission_fee: z.number().min(0).default(0),
  account_name: z.string().min(1).optional(),
  bank: z.string().min(1).default('Ziraat Bank'),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  asset_label: z.string().optional(),
  asset_category: InvestmentAssetCategorySchema.optional(),
  notes: z.string().default(''),
  is_private: z.boolean().default(false),
});

// ---------- MCP Tool Catalog (JSON Schema for tools/list) ----------

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'get_spending_breakdown',
    description:
      'Returns spending totals by tag, mandatory vs. unnecessary split (including mixed itemized receipts), top unnecessary reasons, and meal-card efficiency for the active or requested cycle.',
    inputSchema: {
      type: 'object',
      properties: {
        cycle_month: {
          type: 'string',
          description: 'Optional cycle month in YYYY-MM format. Defaults to current payday cycle.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_goal_progress',
    description:
      'Returns % progress toward wealth milestone, unnecessary cap %, daily pacing status, and AI-privacy-filtered investment summary.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'get_subscriptions',
    description:
      'Lists active subscriptions with monthly and annualized TRY cost plus renewals due within the next 7 days.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'get_taksit_forecast',
    description:
      'Lists active credit card installments (taksit/BNPL), total monthly burden, remaining months, and exact drop-off month.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'get_accounts_and_balances',
    description:
      'Returns active bank accounts, pocket cash (Cash on Me), meal cards, and live calculated balances (strictly gated by AI_Visibility.share_accounts_and_balances).',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'get_credit_cards',
    description:
      'Returns active credit cards, current debt, cut/due days, revolving interest rate (nominal + effective KKDF/BSMV ×1.30), unpaid balance, and bound subscriptions/taksit (gated by AI_Visibility.share_credit_cards).',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'get_investments',
    description:
      'Returns investment holdings, buy/sell commissions, realized vs. unrealized P&L, and per-bank precious metal quotes (strictly gated by AI_Visibility.share_investments).',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'get_receipts',
    description:
      'Returns recent expenses/receipts with merchant names, itemized receipt_items, and EFT/FAST details (strictly gated by AI_Visibility.share_receipts).',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: 'Max receipts to return (1-100, default 25).' },
        merchant: { type: 'string', description: 'Optional substring filter on merchant/notes.' },
        month: { type: 'string', description: 'Optional YYYY-MM filter.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'log_expense',
    description:
      'Logs a new personal expense directly to Google Sheets with an idempotent UUID and provenance tagged created_by="ai".',
    inputSchema: {
      type: 'object',
      required: ['amount', 'tags', 'is_mandatory', 'reason', 'payment_method'],
      properties: {
        amount: { type: 'number', description: 'Total expense amount in TRY.' },
        tags: {
          oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }],
          description: 'Comma-separated tags or array of tags.',
        },
        is_mandatory: { type: 'boolean', description: 'True for essential/mandatory spend.' },
        reason: { type: 'string', description: 'Reason or habit trigger.' },
        payment_method: { type: 'string', description: 'Account/wallet name.' },
        merchant: { type: 'string', description: 'Optional store/merchant name.' },
        quantity: { type: 'number', description: 'Optional unit multiplier (default 1).' },
        notes: { type: 'string', description: 'Optional short note.' },
        date: { type: 'string', description: 'Optional YYYY-MM-DD date (defaults to today TRT).' },
        is_private: { type: 'boolean', description: 'Mark true to hide from future AI reads.' },
        affects_balance: {
          type: 'boolean',
          description: 'Set false for historical expenses already reflected in account balance.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'save_market_data',
    description:
      'Saves monthly TÜİK/ENAG/İTO inflation rows and/or a daily Market_Rates row to Google Sheets (stamped updated_by="ai").',
    inputSchema: {
      type: 'object',
      properties: {
        inflation_rows: {
          type: 'array',
          items: {
            type: 'object',
            required: ['month', 'source', 'monthly_pct'],
            properties: {
              month: { type: 'string', description: 'YYYY-MM reference month' },
              source: { type: 'string', enum: ['TUIK', 'ENAG', 'ITO'] },
              monthly_pct: { type: 'number', description: 'Monthly CPI % change' },
              source_url: { type: 'string' },
              credibility_note: { type: 'string' },
            },
          },
        },
        market_rates_row: {
          type: 'object',
          required: ['usd_try', 'eur_try', 'gold_gram_try', 'silver_gram_try'],
          properties: {
            date: { type: 'string', description: 'Optional YYYY-MM-DD (defaults to today TRT)' },
            usd_try: { type: 'number' },
            eur_try: { type: 'number' },
            gold_gram_try: { type: 'number' },
            silver_gram_try: { type: 'number' },
            rate_type: { type: 'string', enum: ['ziraat_buy', 'bank_quote', 'tcmb', 'spot'] },
            bank_name: { type: 'string' },
            source_note: { type: 'string' },
          },
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'update_credit_card_interest',
    description:
      'Updates the nominal monthly revolving interest rate (and optional unpaid statement balance) on a matching credit card in Accounts, tagged updated_by="ai" with source_note.',
    inputSchema: {
      type: 'object',
      required: ['account_name', 'monthly_interest_rate_pct'],
      properties: {
        account_name: { type: 'string', description: 'Credit card account name (e.g. Ziraat Bankkart).' },
        monthly_interest_rate_pct: { type: 'number', description: 'Nominal monthly interest rate % (e.g. 4.25).' },
        unpaid_statement_balance: { type: 'number', description: 'Optional unpaid statement amount in TRY.' },
        source_note: { type: 'string', description: 'Source citation (e.g. TCMB/Ziraat official rate).' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'save_bank_metal_quotes',
    description:
      'Saves per-bank precious metal buy & sell quotes (gold, silver, platinum, palladium, rhodium) into Config.bank_metal_quotes, tagged updated_by="ai" with source_note.',
    inputSchema: {
      type: 'object',
      required: ['bank_name'],
      properties: {
        bank_name: { type: 'string', description: 'Bank name (e.g. Ziraat Bank, DenizBank).' },
        date: { type: 'string', description: 'Optional YYYY-MM-DD (defaults to today TRT).' },
        gold_buy_try: { type: 'number', description: 'Bank gold buyback price per gram in TRY.' },
        gold_sell_try: { type: 'number', description: 'Bank gold selling price per gram in TRY.' },
        silver_buy_try: { type: 'number', description: 'Bank silver buyback price per gram in TRY.' },
        silver_sell_try: { type: 'number', description: 'Bank silver selling price per gram in TRY.' },
        platinum_buy_try: { type: 'number', description: 'Bank platinum buyback price per gram in TRY.' },
        platinum_sell_try: { type: 'number', description: 'Bank platinum selling price per gram in TRY.' },
        palladium_buy_try: { type: 'number', description: 'Bank palladium buyback price per gram in TRY.' },
        palladium_sell_try: { type: 'number', description: 'Bank palladium selling price per gram in TRY.' },
        rhodium_buy_try: { type: 'number', description: 'Bank rhodium buyback price per gram in TRY.' },
        rhodium_sell_try: { type: 'number', description: 'Bank rhodium selling price per gram in TRY.' },
        source_note: { type: 'string', description: 'Source citation.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'save_custom_investment_asset',
    description:
      'Creates or updates a custom stock, ETF, TEFAS fund, crypto, or bond label in Config.custom_investment_assets (with optional latest market price), stamped created_by/updated_by="ai".',
    inputSchema: {
      type: 'object',
      required: ['label', 'symbol'],
      properties: {
        id: { type: 'string', description: 'Optional stable asset ID slug (auto-generated from category+symbol if omitted).' },
        label: { type: 'string', description: 'Display name (e.g. Türk Hava Yolları, Apple Inc.).' },
        symbol: { type: 'string', description: 'Ticker/code (e.g. THYAO, AAPL, AFT, VOO).' },
        category: {
          type: 'string',
          enum: ['precious_metal', 'fx', 'stock', 'etf', 'fund', 'crypto', 'bond', 'other'],
          description: 'Asset category (default stock).',
        },
        currency: { type: 'string', enum: ['TRY', 'USD', 'EUR'], description: 'Price currency (default TRY).' },
        unit_label: { type: 'string', description: 'Unit name (share, lot, unit, coin).' },
        current_price: { type: 'number', description: 'Optional latest unit price in asset currency.' },
        source_note: { type: 'string', description: 'Source citation for the label or price.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'log_investment',
    description:
      'Logs a buy or sell investment trade (precious metal, FX, or custom stock/fund) into an investment account with provenance tagged created_by="ai".',
    inputSchema: {
      type: 'object',
      required: ['asset', 'action', 'quantity', 'unit_price'],
      properties: {
        asset: { type: 'string', description: 'Built-in asset key (e.g. gold_gram, gold_quarter, platinum_gram, usd) or custom asset id (e.g. stock_thyao).' },
        action: { type: 'string', enum: ['buy', 'sell'] },
        quantity: { type: 'number', description: 'Quantity bought or sold.' },
        unit_price: { type: 'number', description: 'Unit price in TRY.' },
        commission_fee: { type: 'number', description: 'Commission + BSMV fee in TRY (default 0).' },
        account_name: { type: 'string', description: 'Investment account name (e.g. DenizBank Yatırım, Midas).' },
        bank: { type: 'string', description: 'Bank or broker name (default Ziraat Bank).' },
        date: { type: 'string', description: 'Optional YYYY-MM-DD trade date (defaults to today TRT).' },
        asset_label: { type: 'string', description: 'Optional human-readable label snapshot.' },
        asset_category: {
          type: 'string',
          enum: ['precious_metal', 'fx', 'stock', 'etf', 'fund', 'crypto', 'bond', 'other'],
        },
        notes: { type: 'string', description: 'Optional trade note.' },
        is_private: { type: 'boolean', description: 'Mark true to hide from future AI reads.' },
      },
      additionalProperties: false,
    },
  },
];

// ---------- Tool Dispatcher ----------

export async function executeMcpTool(
  toolName: string,
  rawArgs: unknown,
  gateway: SheetGateway,
  now: Date = new Date()
): Promise<Record<string, unknown>> {
  const todayIso = getIstanbulTodayIso(now);

  switch (toolName) {
    case 'get_spending_breakdown': {
      const args = SpendingBreakdownArgs.parse(rawArgs ?? {});
      const raw = await gateway.fetchBootstrap();
      const safe = applyPrivacyFirewall(raw);
      const latestRate = getLatestMarketRate(safe.marketRates);
      const cycle = getCycleWindow(todayIso, safe.config.cycle_start_day, args.cycle_month);

      const mealCards = new Set(
        safe.accounts
          .filter((a) => a.account_type === 'meal_card')
          .map((a) => a.account_name)
      );

      const cycleExpenses = safe.expenses.filter(
        (e) =>
          e.entry_kind === 'expense' &&
          e.affects_balance !== false &&
          e.date >= cycle.startDate &&
          e.date <= cycle.endDate
      );

      const byTag: Record<string, number> = {};
      const unnecessaryByReason = new Map<string, { amount: number; count: number }>();

      let mandatoryTry = 0;
      let unnecessaryVariableTry = 0;
      let pluxeeTotalTry = 0;
      let pluxeeMandatoryTry = 0;
      let pluxeeUnnecessaryTry = 0;

      for (const exp of cycleExpenses) {
        const split = splitExpenseAmounts(exp);
        const isPluxee = mealCards.has(exp.payment_method);
        if (isPluxee) {
          pluxeeTotalTry += split.total;
          pluxeeMandatoryTry += split.mandatory;
          pluxeeUnnecessaryTry += split.unnecessary;
        }

        mandatoryTry += split.mandatory;
        unnecessaryVariableTry += split.unnecessary;

        for (const ur of split.unnecessaryReasons) {
          const prev = unnecessaryByReason.get(ur.reason) ?? { amount: 0, count: 0 };
          unnecessaryByReason.set(ur.reason, {
            amount: prev.amount + ur.amount,
            count: prev.count + 1,
          });
        }

        for (const [t, amt] of Object.entries(split.tags)) {
          byTag[t] = Math.round(((byTag[t] ?? 0) + amt) * 100) / 100;
        }
      }

      const unnecessarySubsTry = safe.recurring
        .filter((r) => r.status === 'active' && r.category === 'subscription' && !r.is_mandatory)
        .reduce((sum, r) => {
          const tryAmt = convertTry(r.amount, r.currency, latestRate);
          return sum + (r.billing_cycle === 'yearly' ? tryAmt / 12 : tryAmt);
        }, 0);

      const totalUnnecessaryTry = unnecessaryVariableTry + unnecessarySubsTry;
      const unnecessaryCap = resolveGoal(safe.goals, 'unnecessary_cap', cycle.cycleMonth, 4000);
      const pluxeeEfficiencyPct =
        pluxeeTotalTry > 0 ? Math.round((pluxeeMandatoryTry / pluxeeTotalTry) * 100) : 100;

      const topUnnecessaryReasons = Array.from(unnecessaryByReason.entries())
        .map(([reason, stat]) => ({
          reason,
          amount_try: Math.round(stat.amount * 100) / 100,
          count: stat.count,
        }))
        .sort((a, b) => b.amount_try - a.amount_try);

      return {
        cycle_month: cycle.cycleMonth,
        cycle_window: { start: cycle.startDate, end: cycle.endDate },
        totals_try: {
          mandatory: Math.round(mandatoryTry * 100) / 100,
          unnecessary_variable: Math.round(unnecessaryVariableTry * 100) / 100,
          unnecessary_subscriptions: Math.round(unnecessarySubsTry * 100) / 100,
          total_unnecessary: Math.round(totalUnnecessaryTry * 100) / 100,
        },
        unnecessary_cap_used_pct:
          unnecessaryCap > 0 ? Math.round((totalUnnecessaryTry / unnecessaryCap) * 100) : 0,
        by_tag_try: byTag,
        top_unnecessary_reasons: topUnnecessaryReasons,
        pluxee: {
          efficiency_pct: pluxeeEfficiencyPct,
          mandatory_try: Math.round(pluxeeMandatoryTry * 100) / 100,
          unnecessary_try: Math.round(pluxeeUnnecessaryTry * 100) / 100,
        },
        business_visibility: safe.visibility.share_business ? 'ENABLED' : 'REDACTED',
        privacy_note: safe.visibility.include_private_rows
          ? 'User explicitly enabled include_private_rows.'
          : 'All is_private=TRUE records have been excluded.',
      };
    }

    case 'get_goal_progress': {
      const raw = await gateway.fetchBootstrap();
      const safe = applyPrivacyFirewall(raw);
      const latestRate = getLatestMarketRate(safe.marketRates);
      const cycle = getCycleWindow(todayIso, safe.config.cycle_start_day);

      const mealCards = new Set(
        safe.accounts
          .filter((a) => a.account_type === 'meal_card')
          .map((a) => a.account_name)
      );

      const cycleVariableExpenses = safe.expenses.filter(
        (e) =>
          e.entry_kind === 'expense' &&
          e.affects_balance !== false &&
          e.date >= cycle.startDate &&
          e.date <= cycle.endDate
      );
      const unnecessaryVar = cycleVariableExpenses.reduce(
        (s, e) => s + splitExpenseAmounts(e).unnecessary,
        0
      );
      const unnecessarySubs = safe.recurring
        .filter((r) => r.status === 'active' && r.category === 'subscription' && !r.is_mandatory)
        .reduce((s, r) => {
          const t = convertTry(r.amount, r.currency, latestRate);
          return s + (r.billing_cycle === 'yearly' ? t / 12 : t);
        }, 0);
      const unnecessaryCap = resolveGoal(safe.goals, 'unnecessary_cap', cycle.cycleMonth, 4000);
      const unnecessaryUsedPct =
        unnecessaryCap > 0
          ? Math.round(((unnecessaryVar + unnecessarySubs) / unnecessaryCap) * 100)
          : 0;

      const nonNeg = safe.recurring
        .filter((r) => r.status === 'active' && r.category === 'non_negotiable')
        .reduce((s, r) => {
          const t = convertTry(r.amount, r.currency, latestRate);
          return s + (r.billing_cycle === 'yearly' ? t / 12 : t);
        }, 0);
      const activeSubs = safe.recurring
        .filter((r) => r.status === 'active' && r.category === 'subscription')
        .reduce((s, r) => {
          const t = convertTry(r.amount, r.currency, latestRate);
          return s + (r.billing_cycle === 'yearly' ? t / 12 : t);
        }, 0);
      const activeTaksit = safe.installments
        .filter((inst) => {
          const endM = addMonthsYm(inst.start_month, inst.total_months - 1);
          return (
            compareYm(cycle.cycleMonth, inst.start_month) >= 0 &&
            compareYm(cycle.cycleMonth, endM) <= 0
          );
        })
        .reduce((s, inst) => s + inst.monthly_amount, 0);

      const savingsGoal = resolveGoal(safe.goals, 'monthly_savings', cycle.cycleMonth, 15000);
      const cashCardSpend = cycleVariableExpenses
        .filter((e) => !mealCards.has(e.payment_method))
        .reduce((s, e) => s + e.amount + (e.transfer_fee ?? 0), 0);

      const salaryForPacing = safe.internalSignals.rawSalaryForPacingOnly ?? 0;
      const safeToSpendMonthly =
        salaryForPacing - nonNeg - activeSubs - activeTaksit - savingsGoal;
      const remainingSafeToSpend = safeToSpendMonthly - cashCardSpend;
      const todayLimit = remainingSafeToSpend / Math.max(1, cycle.daysLeft);
      const todaySpend = cycleVariableExpenses
        .filter((e) => e.date === todayIso && !mealCards.has(e.payment_method))
        .reduce((s, e) => s + e.amount + (e.transfer_fee ?? 0), 0);

      let dailyPacingStatus: 'ahead_of_pace' | 'near_cap' | 'over_pace' = 'ahead_of_pace';
      if (remainingSafeToSpend < 0 || todaySpend > todayLimit) {
        dailyPacingStatus = 'over_pace';
      } else if (todayLimit > 0 && todaySpend >= todayLimit * 0.8) {
        dailyPacingStatus = 'near_cap';
      }

      const milestoneTarget = resolveGoal(safe.goals, 'wealth_milestone', cycle.cycleMonth, 100000);
      const cashAndCardNet = safe.accounts
        .filter((a) => a.counts_in_net_worth && a.account_type !== 'investment')
        .reduce((s, a) => s + a.starting_balance, 0);
      const fullPortfolio = buildRedactedPortfolioView(
        safe.investments,
        'FULL',
        latestRate,
        safe.config.ziraat_spread_pct,
        {
          bankSpreads: safe.config.bank_spreads,
          bankMetalQuotes: safe.config.bank_metal_quotes,
          customAssets: safe.config.custom_investment_assets,
          assetPrices: safe.config.asset_prices,
        }
      );
      const invMarketVal =
        fullPortfolio.visibility === 'FULL' ? fullPortfolio.total_market_value_try : 0;
      const remainingTaksitLiability = safe.installments.reduce((s, inst) => {
        const diff = compareYm(cycle.cycleMonth, inst.start_month);
        if (diff >= inst.total_months) return s;
        const rem = diff < 0 ? inst.total_months : inst.total_months - diff;
        return s + rem * inst.monthly_amount;
      }, 0);
      const estimatedNetWorth = cashAndCardNet + invMarketVal - remainingTaksitLiability;
      const milestoneProgressPct =
        milestoneTarget > 0
          ? Math.max(0, Math.round((estimatedNetWorth / milestoneTarget) * 1000) / 10)
          : 0;

      const investmentsView = buildRedactedPortfolioView(
        safe.investments,
        safe.visibility.share_investments,
        latestRate,
        safe.config.ziraat_spread_pct,
        {
          bankSpreads: safe.config.bank_spreads,
          bankMetalQuotes: safe.config.bank_metal_quotes,
          customAssets: safe.config.custom_investment_assets,
          assetPrices: safe.config.asset_prices,
        }
      );

      const response: Record<string, unknown> = {
        cycle_month: cycle.cycleMonth,
        days_left_in_cycle: cycle.daysLeft,
        wealth_milestone_progress_pct: milestoneProgressPct,
        unnecessary_cap_used_pct: unnecessaryUsedPct,
        unnecessary_cap_status:
          unnecessaryUsedPct >= 100
            ? 'over'
            : unnecessaryUsedPct >= 80
              ? 'warning'
              : 'ok',
        daily_pacing_status: dailyPacingStatus,
        safe_to_spend_used_pct:
          safeToSpendMonthly > 0
            ? Math.round((cashCardSpend / safeToSpendMonthly) * 100)
            : null,
        investments: investmentsView,
      };

      if (safe.visibility.share_salary) {
        response.salary_try = salaryForPacing;
        response.remaining_safe_to_spend_try = Math.round(remainingSafeToSpend * 100) / 100;
        response.today_limit_try = Math.round(todayLimit * 100) / 100;
      } else {
        response.salary_visibility = 'REDACTED_PERCENT_ONLY';
      }

      return response;
    }

    case 'get_subscriptions': {
      const raw = await gateway.fetchBootstrap();
      const safe = applyPrivacyFirewall(raw);
      const latestRate = getLatestMarketRate(safe.marketRates);
      const [ty, tm, td] = todayIso.split('-').map(Number);

      const subs = safe.recurring
        .filter((r) => r.status === 'active' && r.category === 'subscription')
        .map((r) => {
          const baseTry = convertTry(r.amount, r.currency, latestRate);
          const monthlyTry = r.billing_cycle === 'yearly' ? baseTry / 12 : baseTry;
          const yearlyTry = monthlyTry * 12;

          let renewYear = ty;
          let renewMonth = tm;
          let dayClamped = Math.min(r.billing_day, daysInMonth(renewYear, renewMonth));
          if (dayClamped < td) {
            renewMonth += 1;
            if (renewMonth > 12) {
              renewMonth = 1;
              renewYear += 1;
            }
            dayClamped = Math.min(r.billing_day, daysInMonth(renewYear, renewMonth));
          }
          const renewMs = Date.UTC(renewYear, renewMonth - 1, dayClamped);
          const todayMs = Date.UTC(ty, tm - 1, td);
          const daysUntilRenewal = Math.round((renewMs - todayMs) / 86_400_000);

          return {
            name: r.name,
            amount: r.amount,
            currency: r.currency,
            billing_cycle: r.billing_cycle,
            billing_day: r.billing_day,
            payment_method: r.payment_method,
            is_mandatory: r.is_mandatory,
            monthly_try: Math.round(monthlyTry * 100) / 100,
            annualized_try: Math.round(yearlyTry * 100) / 100,
            days_until_renewal: daysUntilRenewal,
          };
        })
        .sort((a, b) => b.annualized_try - a.annualized_try);

      const totalMonthly = subs.reduce((s, x) => s + x.monthly_try, 0);
      const totalAnnual = subs.reduce((s, x) => s + x.annualized_try, 0);
      const renewingNext7Days = subs.filter((x) => x.days_until_renewal <= 7);

      return {
        as_of: todayIso,
        active_count: subs.length,
        total_monthly_try: Math.round(totalMonthly * 100) / 100,
        total_annualized_try: Math.round(totalAnnual * 100) / 100,
        renewing_next_7_days: renewingNext7Days,
        subscriptions: subs,
      };
    }

    case 'get_taksit_forecast': {
      const raw = await gateway.fetchBootstrap();
      const safe = applyPrivacyFirewall(raw);
      const cycle = getCycleWindow(todayIso, safe.config.cycle_start_day);

      const items = safe.installments
        .map((inst) => {
          const diff = compareYm(cycle.cycleMonth, inst.start_month);
          const endMonth = addMonthsYm(inst.start_month, inst.total_months - 1);
          const remainingMonths =
            diff < 0 ? inst.total_months : Math.max(0, inst.total_months - diff);
          const isActiveThisCycle = diff >= 0 && diff < inst.total_months;
          return {
            item_name: inst.item_name,
            provider: inst.provider,
            monthly_amount_try: inst.monthly_amount,
            remaining_months: remainingMonths,
            remaining_liability_try: Math.round(remainingMonths * inst.monthly_amount * 100) / 100,
            end_month: endMonth,
            is_mandatory: inst.is_mandatory,
            reason: inst.reason,
            is_active_this_cycle: isActiveThisCycle,
          };
        })
        .filter((x) => x.remaining_months > 0);

      const monthlyBurden = items
        .filter((x) => x.is_active_this_cycle)
        .reduce((s, x) => s + x.monthly_amount_try, 0);

      let nextDropOffMonth: string | null = null;
      let nextDropOffAmount = 0;
      if (monthlyBurden > 0) {
        for (let offset = 1; offset <= 24; offset++) {
          const m = addMonthsYm(cycle.cycleMonth, offset);
          const burden = safe.installments.reduce((s, inst) => {
            const endM = addMonthsYm(inst.start_month, inst.total_months - 1);
            const active =
              compareYm(m, inst.start_month) >= 0 && compareYm(m, endM) <= 0;
            return active ? s + inst.monthly_amount : s;
          }, 0);
          if (burden < monthlyBurden) {
            nextDropOffMonth = m;
            nextDropOffAmount = Math.round((monthlyBurden - burden) * 100) / 100;
            break;
          }
        }
      }

      return {
        cycle_month: cycle.cycleMonth,
        active_count: items.length,
        monthly_burden_try: Math.round(monthlyBurden * 100) / 100,
        total_remaining_liability_try:
          Math.round(items.reduce((s, x) => s + x.remaining_liability_try, 0) * 100) / 100,
        next_drop_off_month: nextDropOffMonth,
        next_drop_off_savings_try: nextDropOffAmount,
        installments: items,
      };
    }

    // ---------- V2 Read Tools (Gated by AI_Visibility) ----------

    case 'get_accounts_and_balances': {
      const raw = await gateway.fetchBootstrap();
      const safe = applyPrivacyFirewall(raw);
      if (!safe.visibility.share_accounts_and_balances) {
        return {
          visibility: 'REDACTED',
          message:
            'Account balances are disabled in Settings > AI Privacy Policy (share_accounts_and_balances=false).',
        };
      }

      const balMap = computeBalances(safe.accounts, safe.income, safe.expenses, safe.business);
      const accountsOut = safe.accounts
        .filter((a) => a.status !== 'closed')
        .map((a) => ({
          account_name: a.account_name,
          bank_name: a.bank_name,
          account_type: a.account_type,
          currency: a.currency,
          balance_try: Math.round((balMap.get(a.account_name) ?? a.starting_balance) * 100) / 100,
          balance_as_of_date: a.balance_as_of_date ?? '',
          counts_in_net_worth: a.counts_in_net_worth,
          updated_by: a.updated_by ?? 'user',
        }));

      const totalLiquidCash = accountsOut
        .filter((a) => a.account_type === 'cash' || a.account_type === 'physical_cash')
        .reduce((s, a) => s + a.balance_try, 0);
      const pocketCash = accountsOut
        .filter((a) => a.account_type === 'physical_cash')
        .reduce((s, a) => s + a.balance_try, 0);

      return {
        as_of: todayIso,
        total_liquid_cash_try: Math.round(totalLiquidCash * 100) / 100,
        pocket_cash_try: Math.round(pocketCash * 100) / 100,
        accounts: accountsOut,
      };
    }

    case 'get_credit_cards': {
      const raw = await gateway.fetchBootstrap();
      const safe = applyPrivacyFirewall(raw);
      if (!safe.visibility.share_credit_cards) {
        return {
          visibility: 'REDACTED',
          message:
            'Credit card details are disabled in Settings > AI Privacy Policy (share_credit_cards=false).',
        };
      }

      const latestRate = getLatestMarketRate(safe.marketRates);
      const cycle = getCycleWindow(todayIso, safe.config.cycle_start_day);
      const balMap = computeBalances(safe.accounts, safe.income, safe.expenses, safe.business);

      const cards = safe.accounts
        .filter((a) => a.account_type === 'credit_card' && a.status !== 'closed')
        .map((card) => {
          const bal = balMap.get(card.account_name) ?? card.starting_balance;
          const currentDebt = Math.round(Math.abs(Math.min(0, bal)) * 100) / 100;
          const ratePct = card.monthly_interest_rate_pct ?? 0;
          const unpaid = card.unpaid_statement_balance ?? 0;
          const nominalInterest = Math.round(unpaid * (ratePct / 100) * 100) / 100;
          const effectiveInterest =
            Math.round(nominalInterest * TR_CARD_TAX_MULTIPLIER * 100) / 100;

          const boundSubsMonthly = safe.recurring
            .filter((r) => r.status === 'active' && r.payment_method === card.account_name)
            .reduce((sum, r) => {
              const t = convertTry(r.amount, r.currency, latestRate);
              return sum + (r.billing_cycle === 'yearly' ? t / 12 : t);
            }, 0);

          const cardTaksit = safe.installments
            .filter((inst) => inst.provider === card.account_name)
            .reduce(
              (acc, inst) => {
                const diff = compareYm(cycle.cycleMonth, inst.start_month);
                if (diff >= inst.total_months) return acc;
                const rem = diff < 0 ? inst.total_months : inst.total_months - diff;
                if (diff >= 0) acc.thisCycle += inst.monthly_amount;
                acc.remaining += rem * inst.monthly_amount;
                return acc;
              },
              { thisCycle: 0, remaining: 0 }
            );

          return {
            account_name: card.account_name,
            bank_name: card.bank_name,
            statement_day: card.statement_day,
            due_day: card.due_day,
            current_debt_try: currentDebt,
            monthly_interest_rate_pct: ratePct,
            effective_interest_rate_pct: Math.round(ratePct * TR_CARD_TAX_MULTIPLIER * 1000) / 1000,
            unpaid_statement_balance_try: unpaid,
            estimated_monthly_interest_try: effectiveInterest,
            bound_recurring_monthly_try: Math.round(boundSubsMonthly * 100) / 100,
            this_cycle_taksit_try: Math.round(cardTaksit.thisCycle * 100) / 100,
            remaining_taksit_liability_try: Math.round(cardTaksit.remaining * 100) / 100,
            updated_by: card.updated_by ?? 'user',
            source_note: card.source_note ?? '',
          };
        });

      return {
        as_of: todayIso,
        active_card_count: cards.length,
        cards,
      };
    }

    case 'get_investments': {
      const raw = await gateway.fetchBootstrap();
      const safe = applyPrivacyFirewall(raw);
      const latestRate = getLatestMarketRate(safe.marketRates);
      const view = buildRedactedPortfolioView(
        safe.investments,
        safe.visibility.share_investments,
        latestRate,
        safe.config.ziraat_spread_pct,
        {
          bankSpreads: safe.config.bank_spreads,
          bankMetalQuotes: safe.config.bank_metal_quotes,
          customAssets: safe.config.custom_investment_assets,
          assetPrices: safe.config.asset_prices,
        }
      );

      const investmentAccounts = safe.accounts
        .filter((a) => a.account_type === 'investment' && a.status !== 'closed')
        .map((a) => ({ account_name: a.account_name, bank_name: a.bank_name }));

      return {
        as_of: todayIso,
        investment_accounts: investmentAccounts,
        custom_investment_assets: safe.config.custom_investment_assets ?? [],
        latest_market_rate: latestRate,
        bank_metal_quotes: safe.config.bank_metal_quotes ?? {},
        portfolio: view,
      };
    }

    case 'get_receipts': {
      const args = ReceiptsQueryArgs.parse(rawArgs ?? {});
      const raw = await gateway.fetchBootstrap();
      const safe = applyPrivacyFirewall(raw);
      if (!safe.visibility.share_receipts) {
        return {
          visibility: 'REDACTED',
          message:
            'Receipt history is disabled in Settings > AI Privacy Policy (share_receipts=false).',
        };
      }

      const merchantQuery = args.merchant?.trim().toLowerCase();
      const matched = safe.expenses
        .filter((e) => {
          if (e.entry_kind === 'reconciliation') return false;
          if (args.month && !e.date.startsWith(args.month)) return false;
          if (merchantQuery) {
            const hay = `${e.merchant ?? ''} ${e.notes ?? ''} ${e.tags ?? ''}`.toLowerCase();
            if (!hay.includes(merchantQuery)) return false;
          }
          return true;
        })
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, args.limit)
        .map((e) => ({
          id: e.id,
          date: e.date,
          entry_kind: e.entry_kind,
          merchant: e.merchant ?? '',
          payment_method: e.payment_method,
          target_account: e.target_account,
          recipient_bank: e.recipient_bank ?? '',
          transfer_channel: e.transfer_channel ?? '',
          transfer_fee: e.transfer_fee ?? 0,
          amount_try: e.amount,
          is_mandatory: e.is_mandatory,
          reason: e.reason,
          tags: e.tags,
          notes: e.notes,
          affects_balance: e.affects_balance ?? true,
          receipt_items: e.receipt_items ?? [],
          created_by: e.created_by ?? 'user',
          updated_by: e.updated_by ?? 'user',
        }));

      return {
        count: matched.length,
        receipts: matched,
      };
    }

    // ---------- Write Tools (Always Stamped Provenance: AI) ----------

    case 'log_expense': {
      const args = LogExpenseArgs.parse(rawArgs);
      const id = makeUuid();
      const updatedAt = now.toISOString();
      const tagsStr = Array.isArray(args.tags) ? args.tags.join(', ') : args.tags;

      const payload = {
        id,
        date: args.date ?? todayIso,
        amount: args.amount,
        quantity: args.quantity,
        entry_kind: 'expense',
        payment_method: args.payment_method,
        target_account: '',
        tags: tagsStr,
        is_mandatory: args.is_mandatory,
        reason: args.reason,
        notes: args.notes,
        is_private: args.is_private,
        merchant: args.merchant ?? '',
        affects_balance: args.affects_balance,
        created_by: 'ai',
        updated_by: 'ai',
        updated_at: updatedAt,
      };

      const res = await gateway.pushMutations({
        mutations: [{ mutation_id: id, tab: 'Expenses', action: 'upsert', payload }],
      });

      return {
        ok: res.ok,
        logged_id: id,
        date: payload.date,
        amount_try: payload.amount,
        payment_method: payload.payment_method,
        is_mandatory: payload.is_mandatory,
        created_by: 'ai',
        synced_ids: res.synced_ids,
      };
    }

    case 'save_market_data': {
      const args = SaveMarketDataArgs.parse(rawArgs);
      const updatedAt = now.toISOString();
      const mutations: Array<{
        mutation_id: string;
        tab: 'Inflation' | 'Market_Rates';
        action: 'upsert';
        payload: Record<string, unknown>;
      }> = [];

      for (const row of args.inflation_rows ?? []) {
        const id = `${row.month}_${row.source}`;
        mutations.push({
          mutation_id: makeUuid(),
          tab: 'Inflation',
          action: 'upsert',
          payload: {
            id,
            month: row.month,
            source: row.source,
            monthly_pct: row.monthly_pct,
            source_url: row.source_url,
            credibility_note: row.credibility_note,
            created_by: 'ai',
            updated_by: 'ai',
            updated_at: updatedAt,
          },
        });
      }

      if (args.market_rates_row) {
        const mr = args.market_rates_row;
        mutations.push({
          mutation_id: makeUuid(),
          tab: 'Market_Rates',
          action: 'upsert',
          payload: {
            date: mr.date ?? todayIso,
            usd_try: mr.usd_try,
            eur_try: mr.eur_try,
            gold_gram_try: mr.gold_gram_try,
            silver_gram_try: mr.silver_gram_try,
            rate_type: mr.rate_type,
            bank_name: mr.bank_name ?? '',
            source_note: mr.source_note ?? 'Saved by AI via MCP',
            created_by: 'ai',
            updated_by: 'ai',
            updated_at: updatedAt,
          },
        });
      }

      const res = await gateway.pushMutations({ mutations });
      return {
        ok: res.ok,
        saved_inflation_count: args.inflation_rows?.length ?? 0,
        saved_market_rate: Boolean(args.market_rates_row),
        updated_by: 'ai',
        synced_ids: res.synced_ids,
      };
    }

    case 'update_credit_card_interest': {
      const args = UpdateCardInterestArgs.parse(rawArgs);
      const raw = await gateway.fetchBootstrap();
      const target = (raw.Accounts ?? []).find(
        (a) =>
          a.account_type === 'credit_card' &&
          a.account_name.toLowerCase() === args.account_name.trim().toLowerCase()
      );
      if (!target) {
        throw new Error(`Credit card account not found: ${args.account_name}`);
      }

      const updatedAt = now.toISOString();
      const payload = {
        ...target,
        monthly_interest_rate_pct: args.monthly_interest_rate_pct,
        unpaid_statement_balance:
          args.unpaid_statement_balance !== undefined
            ? args.unpaid_statement_balance
            : target.unpaid_statement_balance,
        source_note: args.source_note,
        created_by: target.created_by ?? 'user',
        updated_by: 'ai',
        updated_at: updatedAt,
      };

      const res = await gateway.pushMutations({
        mutations: [
          {
            mutation_id: makeUuid(),
            tab: 'Accounts',
            action: 'upsert',
            payload: payload as unknown as Record<string, unknown>,
          },
        ],
      });

      return {
        ok: res.ok,
        account_name: target.account_name,
        monthly_interest_rate_pct: args.monthly_interest_rate_pct,
        effective_rate_pct:
          Math.round(args.monthly_interest_rate_pct * TR_CARD_TAX_MULTIPLIER * 1000) / 1000,
        updated_by: 'ai',
        source_note: args.source_note,
        synced_ids: res.synced_ids,
      };
    }

    case 'save_bank_metal_quotes': {
      const args = SaveBankMetalQuotesArgs.parse(rawArgs);
      const raw = await gateway.fetchBootstrap();
      const existingQuotes: Record<string, BankMetalQuote> = {
        ...(raw.Config?.bank_metal_quotes ?? {}),
      };
      const updatedAt = now.toISOString();
      const bankKey = args.bank_name.trim();

      const nextQuote: BankMetalQuote = {
        ...(existingQuotes[bankKey] ?? { bank_name: bankKey, date: args.date ?? todayIso }),
        bank_name: bankKey,
        date: args.date ?? todayIso,
        gold_buy_try: args.gold_buy_try ?? existingQuotes[bankKey]?.gold_buy_try,
        gold_sell_try: args.gold_sell_try ?? existingQuotes[bankKey]?.gold_sell_try,
        silver_buy_try: args.silver_buy_try ?? existingQuotes[bankKey]?.silver_buy_try,
        silver_sell_try: args.silver_sell_try ?? existingQuotes[bankKey]?.silver_sell_try,
        platinum_buy_try: args.platinum_buy_try ?? existingQuotes[bankKey]?.platinum_buy_try,
        platinum_sell_try: args.platinum_sell_try ?? existingQuotes[bankKey]?.platinum_sell_try,
        palladium_buy_try: args.palladium_buy_try ?? existingQuotes[bankKey]?.palladium_buy_try,
        palladium_sell_try: args.palladium_sell_try ?? existingQuotes[bankKey]?.palladium_sell_try,
        rhodium_buy_try: args.rhodium_buy_try ?? existingQuotes[bankKey]?.rhodium_buy_try,
        rhodium_sell_try: args.rhodium_sell_try ?? existingQuotes[bankKey]?.rhodium_sell_try,
        source_note: args.source_note,
        created_by: existingQuotes[bankKey]?.created_by ?? 'ai',
        updated_by: 'ai',
        updated_at: updatedAt,
      };

      existingQuotes[bankKey] = nextQuote;

      const res = await gateway.pushMutations({
        mutations: [
          {
            mutation_id: makeUuid(),
            tab: 'Config',
            action: 'upsert',
            payload: {
              key: 'bank_metal_quotes',
              value: existingQuotes,
              updated_at: updatedAt,
            },
          },
        ],
      });

      return {
        ok: res.ok,
        bank_name: bankKey,
        quote: nextQuote,
        updated_by: 'ai',
        synced_ids: res.synced_ids,
      };
    }

    case 'save_custom_investment_asset': {
      const args = SaveCustomInvestmentAssetArgs.parse(rawArgs);
      const raw = await gateway.fetchBootstrap();
      const existingList: CustomInvestmentAsset[] = [
        ...(raw.Config?.custom_investment_assets ?? []),
      ];
      const updatedAt = now.toISOString();
      const symbolUpper = args.symbol.trim().toUpperCase();
      const slug =
        args.id?.trim() ||
        `${args.category}_${symbolUpper.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;

      const prev = existingList.find(
        (c) => c.id === slug || c.symbol.toUpperCase() === symbolUpper
      );

      const nextAsset: CustomInvestmentAsset = {
        id: prev?.id ?? slug,
        label: args.label.trim(),
        symbol: symbolUpper,
        category: args.category,
        currency: args.currency,
        unit_label: args.unit_label.trim() || 'share',
        current_price: args.current_price ?? prev?.current_price,
        price_updated_at: args.current_price ? todayIso : prev?.price_updated_at,
        source_note: args.source_note,
        created_by: prev?.created_by ?? 'ai',
        updated_by: 'ai',
      };

      const nextList = prev
        ? existingList.map((c) => (c.id === prev.id ? nextAsset : c))
        : [...existingList, nextAsset];

      const res = await gateway.pushMutations({
        mutations: [
          {
            mutation_id: makeUuid(),
            tab: 'Config',
            action: 'upsert',
            payload: {
              key: 'custom_investment_assets',
              value: nextList,
              updated_at: updatedAt,
            },
          },
        ],
      });

      return {
        ok: res.ok,
        asset: nextAsset,
        created_by: nextAsset.created_by,
        updated_by: 'ai',
        synced_ids: res.synced_ids,
      };
    }

    case 'log_investment': {
      const args = LogInvestmentArgs.parse(rawArgs);
      const id = makeUuid();
      const updatedAt = now.toISOString();
      const builtIn = BUILT_IN_ASSET_MAP[args.asset];
      const totalPaid =
        args.action === 'buy'
          ? Math.round((args.quantity * args.unit_price + args.commission_fee) * 100) / 100
          : Math.round(Math.max(0, args.quantity * args.unit_price - args.commission_fee) * 100) /
            100;

      const payload = {
        id,
        date: args.date ?? todayIso,
        asset: args.asset,
        action: args.action,
        quantity: args.quantity,
        unit_price: args.unit_price,
        commission_fee: args.commission_fee,
        total_paid: totalPaid,
        bank: args.bank,
        account_name: args.account_name ?? args.bank,
        asset_label: args.asset_label ?? builtIn?.label ?? args.asset,
        asset_category: args.asset_category ?? builtIn?.category ?? 'other',
        notes: args.notes,
        is_private: args.is_private,
        created_by: 'ai',
        updated_by: 'ai',
        updated_at: updatedAt,
      };

      const res = await gateway.pushMutations({
        mutations: [{ mutation_id: id, tab: 'Investments', action: 'upsert', payload }],
      });

      return {
        ok: res.ok,
        logged_id: id,
        asset: payload.asset,
        action: payload.action,
        quantity: payload.quantity,
        total_paid_try: totalPaid,
        account_name: payload.account_name,
        created_by: 'ai',
        synced_ids: res.synced_ids,
      };
    }

    default:
      throw new Error(`Unknown MCP tool: ${toolName}`);
  }
}
