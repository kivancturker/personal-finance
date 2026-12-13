import {
  InflationSourceSchema,
  RateTypeSchema,
  type Currency,
  type Goal,
  type MarketRate,
} from '@budget-os/shared';
import { z } from 'zod';
import {
  applyPrivacyFirewall,
  buildRedactedPortfolioView,
  getLatestMarketRate,
} from './privacy';
import type { SheetGateway } from './types';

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
): { startDate: string; endDate: string; cycleMonth: string; totalDays: number; daysLeft: number } {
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

// ---------- Zod Input Schemas for the 6 MCP Tools ----------

const SpendingBreakdownArgs = z.object({
  cycle_month: z
    .string()
    .regex(/^\d{4}-\d{2}$/, 'Use YYYY-MM format')
    .optional(),
});

const LogExpenseArgs = z.object({
  amount: z.number().positive(),
  tags: z.union([z.string(), z.array(z.string())]).default(''),
  is_mandatory: z.boolean().default(false),
  reason: z.string().default(''),
  payment_method: z.string().min(1),
  quantity: z.number().positive().default(1),
  notes: z.string().default(''),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  is_private: z.boolean().default(false),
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
      })
      .optional(),
  })
  .refine(
    (v) => (v.inflation_rows && v.inflation_rows.length > 0) || Boolean(v.market_rates_row),
    { message: 'Provide at least one inflation_rows entry or a market_rates_row.' }
  );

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
      'Returns spending totals by tag, mandatory vs. unnecessary split, top unnecessary reasons, and Pluxee meal-card efficiency for the active or requested cycle (privacy-redacted).',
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
      'Lists active non-private subscriptions with monthly and annualized TRY cost plus renewals due within the next 7 days.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'get_taksit_forecast',
    description:
      'Lists active non-private credit card installments (taksit/BNPL), total monthly burden, remaining months, and exact drop-off month.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'log_expense',
    description:
      'Logs a new personal expense directly to the Master Google Sheet via Apps Script with an idempotent UUID.',
    inputSchema: {
      type: 'object',
      required: ['amount', 'tags', 'is_mandatory', 'reason', 'payment_method'],
      properties: {
        amount: { type: 'number', description: 'Total expense amount in TRY.' },
        tags: {
          oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }],
          description: 'Comma-separated tags or array of tags (e.g. ["coffee", "dining"]).',
        },
        is_mandatory: { type: 'boolean', description: 'True for essential/mandatory spend.' },
        reason: { type: 'string', description: 'Reason or habit trigger (e.g. Impulse, Work).' },
        payment_method: { type: 'string', description: 'Account/wallet name (e.g. Ziraat Bankkart, Pluxee).' },
        quantity: { type: 'number', description: 'Optional unit multiplier (default 1).' },
        notes: { type: 'string', description: 'Optional short note.' },
        date: { type: 'string', description: 'Optional YYYY-MM-DD date (defaults to today TRT).' },
        is_private: { type: 'boolean', description: 'Mark true to hide from future AI reads.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'save_market_data',
    description:
      'Saves user-confirmed monthly TÜİK/ENAG/İTO inflation rows (with source_url & credibility_note) and/or a daily Market_Rates row to Google Sheets.',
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
              monthly_pct: { type: 'number', description: 'Monthly CPI % change (e.g. 2.88)' },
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
            rate_type: { type: 'string', enum: ['ziraat_buy', 'tcmb', 'spot'] },
          },
        },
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
        const isPluxee = mealCards.has(exp.payment_method);
        if (isPluxee) {
          pluxeeTotalTry += exp.amount;
          if (exp.is_mandatory) pluxeeMandatoryTry += exp.amount;
          else pluxeeUnnecessaryTry += exp.amount;
        }

        if (exp.is_mandatory) {
          mandatoryTry += exp.amount;
        } else {
          unnecessaryVariableTry += exp.amount;
          const r = exp.reason.trim() || 'Unspecified';
          const prev = unnecessaryByReason.get(r) ?? { amount: 0, count: 0 };
          unnecessaryByReason.set(r, { amount: prev.amount + exp.amount, count: prev.count + 1 });
        }

        const tags = exp.tags
          .split(',')
          .map((t) => t.trim().toLowerCase())
          .filter(Boolean);
        const targetTags = tags.length ? tags : ['untagged'];
        for (const t of targetTags) {
          byTag[t] = Math.round(((byTag[t] ?? 0) + exp.amount) * 100) / 100;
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
        privacy_note: 'All is_private=TRUE records have been excluded.',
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

      // Unnecessary cap %
      const cycleVariableExpenses = safe.expenses.filter(
        (e) =>
          e.entry_kind === 'expense' &&
          e.date >= cycle.startDate &&
          e.date <= cycle.endDate
      );
      const unnecessaryVar = cycleVariableExpenses
        .filter((e) => !e.is_mandatory)
        .reduce((s, e) => s + e.amount, 0);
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

      // Active monthly obligations for pacing calculation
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
        .reduce((s, e) => s + e.amount, 0);

      // Compute pacing using internal salary signal without exposing raw salary when share_salary=false
      const salaryForPacing = safe.internalSignals.rawSalaryForPacingOnly ?? 0;
      const safeToSpendMonthly =
        salaryForPacing - nonNeg - activeSubs - activeTaksit - savingsGoal;
      const remainingSafeToSpend = safeToSpendMonthly - cashCardSpend;
      const todayLimit = remainingSafeToSpend / Math.max(1, cycle.daysLeft);
      const todaySpend = cycleVariableExpenses
        .filter((e) => e.date === todayIso && !mealCards.has(e.payment_method))
        .reduce((s, e) => s + e.amount, 0);

      let dailyPacingStatus: 'ahead_of_pace' | 'near_cap' | 'over_pace' = 'ahead_of_pace';
      if (remainingSafeToSpend < 0 || todaySpend > todayLimit) {
        dailyPacingStatus = 'over_pace';
      } else if (todayLimit > 0 && todaySpend >= todayLimit * 0.8) {
        dailyPacingStatus = 'near_cap';
      }

      // Milestone progress % (always percentage; never leak raw investment/salary totals if restricted)
      const milestoneTarget = resolveGoal(safe.goals, 'wealth_milestone', cycle.cycleMonth, 100000);
      const cashAndCardNet = safe.accounts
        .filter((a) => a.counts_in_net_worth && a.account_type !== 'investment')
        .reduce((s, a) => s + a.starting_balance, 0);
      const fullPortfolio = buildRedactedPortfolioView(
        safe.investments,
        'FULL',
        latestRate,
        safe.config.ziraat_spread_pct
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
        safe.config.ziraat_spread_pct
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

      // Only expose raw salary / raw safe-to-spend TRY numbers when explicitly permitted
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

          // Compute days until next billing_day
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
        total_remaining_liability_try: Math.round(
          items.reduce((s, x) => s + x.remaining_liability_try, 0) * 100
        ) / 100,
        next_drop_off_month: nextDropOffMonth,
        next_drop_off_savings_try: nextDropOffAmount,
        installments: items,
      };
    }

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
            updated_at: updatedAt,
          },
        });
      }

      const res = await gateway.pushMutations({ mutations });
      return {
        ok: res.ok,
        saved_inflation_count: args.inflation_rows?.length ?? 0,
        saved_market_rate: Boolean(args.market_rates_row),
        synced_ids: res.synced_ids,
      };
    }

    default:
      throw new Error(`Unknown MCP tool: ${toolName}`);
  }
}
