import type {
  Account,
  Expense,
  Goal,
  Income,
  Installment,
  MarketRate,
  Recurring,
} from '@budget-os/shared';
import { doesEntryAffectAccountBalance, getMealCardAccountNames } from './balances';
import { convertToTry, DEFAULT_MARKET_RATE } from './currency';
import {
  addMonthsToYearMonth,
  compareYearMonth,
  isDateInCycle,
  type PaydayCycle,
} from './cycle';

export interface RecurringItemCost {
  item: Recurring;
  monthlyTry: number;
  yearlyTry: number;
  isWhatIfCanceled: boolean;
}

export interface RecurringBreakdown {
  items: RecurringItemCost[];
  nonNegotiablesMonthly: number;
  activeSubscriptionsMonthly: number;
  activeSubscriptionsYearly: number;
  mandatorySubscriptionsMonthly: number;
  unnecessarySubscriptionsMonthly: number;
  totalActiveMonthly: number;
  whatIfMonthlySavings: number;
  whatIfYearlySavings: number;
}

export interface ExpenseLineSplit {
  totalAmount: number;
  mandatoryAmount: number;
  unnecessaryAmount: number;
  unnecessaryReasons: Array<{ reason: string; amount: number }>;
  tagTotals: Record<string, number>;
}

/**
 * Splits an expense into mandatory vs unnecessary amounts.
 * When `receipt_items` is present (Spec §9.7), aggregates per line item so a mixed
 * supermarket receipt accurately splits essentials from impulse snacks.
 */
export function getExpenseLineSplit(exp: Expense): ExpenseLineSplit {
  const fee = Number(exp.transfer_fee) || 0;

  if (exp.receipt_items && exp.receipt_items.length > 0) {
    let mandatoryAmount = 0;
    let unnecessaryAmount = 0;
    const unnecessaryReasons: Array<{ reason: string; amount: number }> = [];
    const tagTotals: Record<string, number> = {};

    for (const item of exp.receipt_items) {
      const lineTotal = item.line_total ?? item.qty * item.unit_price;
      if (item.is_mandatory) {
        mandatoryAmount += lineTotal;
      } else {
        unnecessaryAmount += lineTotal;
        unnecessaryReasons.push({
          reason: item.reason?.trim() || exp.reason?.trim() || 'Unspecified',
          amount: lineTotal,
        });
      }
      const tag = item.tag?.trim().toLowerCase();
      if (tag) {
        tagTotals[tag] = (tagTotals[tag] ?? 0) + lineTotal;
      }
    }

    if (fee > 0) {
      if (exp.is_mandatory) mandatoryAmount += fee;
      else {
        unnecessaryAmount += fee;
        unnecessaryReasons.push({ reason: 'Transfer Fee', amount: fee });
      }
    }

    const totalAmount = mandatoryAmount + unnecessaryAmount;
    return {
      totalAmount,
      mandatoryAmount,
      unnecessaryAmount,
      unnecessaryReasons,
      tagTotals,
    };
  }

  const totalAmount = exp.amount + fee;
  const mandatoryAmount = exp.is_mandatory ? totalAmount : 0;
  const unnecessaryAmount = exp.is_mandatory ? 0 : totalAmount;
  const unnecessaryReasons = exp.is_mandatory
    ? []
    : [{ reason: exp.reason?.trim() || 'Unspecified', amount: totalAmount }];

  const tagTotals: Record<string, number> = {};
  const tags = (exp.tags || '')
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
  for (const t of tags) {
    tagTotals[t] = (tagTotals[t] ?? 0) + totalAmount;
  }

  return {
    totalAmount,
    mandatoryAmount,
    unnecessaryAmount,
    unnecessaryReasons,
    tagTotals,
  };
}

export function isHistoricalExpense(
  exp: Expense,
  accountByName: Map<string, Account>
): boolean {
  if (exp.affects_balance === false) return true;
  const acc = accountByName.get(exp.payment_method);
  if (!acc) return false;
  return !doesEntryAffectAccountBalance(acc, exp.date, exp.affects_balance);
}

export function calculateMonthlyRecurringBreakdown(
  recurring: Recurring[],
  latestRate: MarketRate = DEFAULT_MARKET_RATE,
  whatIfCanceledIds: Set<string> = new Set()
): RecurringBreakdown {
  let nonNegotiablesMonthly = 0;
  let activeSubscriptionsMonthly = 0;
  let mandatorySubscriptionsMonthly = 0;
  let unnecessarySubscriptionsMonthly = 0;
  let whatIfMonthlySavings = 0;

  const items: RecurringItemCost[] = recurring.map((item) => {
    const rawTry = convertToTry(item.amount, item.currency, latestRate);
    const monthlyTry = item.billing_cycle === 'yearly' ? rawTry / 12 : rawTry;
    const yearlyTry = item.billing_cycle === 'yearly' ? rawTry : rawTry * 12;
    const isWhatIfCanceled = whatIfCanceledIds.has(item.id);

    if (item.status === 'active') {
      if (isWhatIfCanceled) {
        whatIfMonthlySavings += monthlyTry;
      } else if (item.category === 'non_negotiable') {
        nonNegotiablesMonthly += monthlyTry;
      } else {
        activeSubscriptionsMonthly += monthlyTry;
        if (item.is_mandatory) {
          mandatorySubscriptionsMonthly += monthlyTry;
        } else {
          unnecessarySubscriptionsMonthly += monthlyTry;
        }
      }
    }

    return {
      item,
      monthlyTry,
      yearlyTry,
      isWhatIfCanceled,
    };
  });

  return {
    items,
    nonNegotiablesMonthly,
    activeSubscriptionsMonthly,
    activeSubscriptionsYearly: activeSubscriptionsMonthly * 12,
    mandatorySubscriptionsMonthly,
    unnecessarySubscriptionsMonthly,
    totalActiveMonthly: nonNegotiablesMonthly + activeSubscriptionsMonthly,
    whatIfMonthlySavings,
    whatIfYearlySavings: whatIfMonthlySavings * 12,
  };
}

/**
 * Active Taksit Monthly Cost (Spec §4.2):
 * Sum of monthly_amount where cycleMonth falls within [start_month, start_month + total_months - 1].
 */
export function calculateActiveTaksitMonthly(
  installments: Installment[],
  cycleMonth: string
): number {
  return installments.reduce((sum, inst) => {
    const lastMonth = addMonthsToYearMonth(inst.start_month, inst.total_months - 1);
    const inRange =
      compareYearMonth(cycleMonth, inst.start_month) >= 0 &&
      compareYearMonth(cycleMonth, lastMonth) <= 0;
    return inRange ? sum + inst.monthly_amount : sum;
  }, 0);
}

export type PaceStatus = 'ahead' | 'warning' | 'over';

export interface SafeToSpendResult {
  baseSalary: number;
  overtimeIncludedInBudget: number;
  salaryDeductions: number;
  fixedSalary: number; // Net effective salary funding Safe-to-Spend (base + included overtime - deductions)
  salarySource: 'cycle' | 'recurring_fallback' | 'none';
  nonNegotiablesMonthly: number;
  activeSubscriptionsMonthly: number;
  activeTaksitMonthly: number;
  monthlySavingsGoal: number;
  safeToSpendMonthly: number;
  cycleCashAndCardVariableExpenses: number;
  remainingSafeToSpend: number;
  todayLimit: number;
  dailySavingsTarget: number;
  todayCashAndCardSpend: number;
  paceStatus: PaceStatus;
}

export function resolveGoalAmount(
  goals: Goal[],
  goalType: Goal['goal_type'],
  cycleMonth: string,
  fallback: number
): number {
  const exact = goals.find(
    (g) => g.goal_type === goalType && g.cycle_month === cycleMonth
  );
  if (exact) return exact.target_amount;
  const globalGoal = goals.find(
    (g) => g.goal_type === goalType && (g.cycle_month === 'ALL' || !g.cycle_month)
  );
  if (globalGoal) return globalGoal.target_amount;
  return fallback;
}

/**
 * Safe-to-Spend & Daily Pacing (Spec §4.2 + §9.5 + §9.6):
 * - Base salary comes from cycle `salary` rows (or recurring fallback).
 * - Variable salary adjustments (§9.5):
 *   - `overtime` with `counts_in_safe_to_spend === true` adds to cycle Safe-to-Spend;
 *     default (`false`) boosts Savings/Wealth without inflating daily spending.
 *   - `salary_deduction` (vacation / unpaid leave / cut) subtracts from cycle net salary.
 * - Variable expenses exclude transfers, reconciliations, meal cards, Business entries,
 *   and historical expenses (`affects_balance === false` or dated before `balance_as_of_date`).
 */
export function calculateSafeToSpend(params: {
  income: Income[];
  recurring: Recurring[];
  expenses: Expense[];
  installments: Installment[];
  accounts: Account[];
  goals: Goal[];
  cycle: PaydayCycle;
  todayIso: string;
  latestRate?: MarketRate;
  whatIfCanceledIds?: Set<string>;
}): SafeToSpendResult {
  const {
    income,
    recurring,
    expenses,
    installments,
    accounts,
    goals,
    cycle,
    todayIso,
    latestRate = DEFAULT_MARKET_RATE,
    whatIfCanceledIds,
  } = params;

  const cycleSalary = income
    .filter((i) => i.type === 'salary' && isDateInCycle(i.date, cycle))
    .reduce((sum, i) => sum + i.amount, 0);

  let baseSalary = cycleSalary;
  let salarySource: SafeToSpendResult['salarySource'] = 'cycle';

  if (baseSalary === 0) {
    const recurringSalaries = income
      .filter((i) => i.type === 'salary' && i.is_recurring)
      .sort((a, b) => b.date.localeCompare(a.date));
    if (recurringSalaries.length > 0) {
      baseSalary = recurringSalaries[0].amount;
      salarySource = 'recurring_fallback';
    } else {
      salarySource = 'none';
    }
  }

  const overtimeIncludedInBudget = income
    .filter(
      (i) =>
        i.type === 'overtime' &&
        i.counts_in_safe_to_spend === true &&
        isDateInCycle(i.date, cycle)
    )
    .reduce((sum, i) => sum + i.amount, 0);

  const salaryDeductions = income
    .filter((i) => i.type === 'salary_deduction' && isDateInCycle(i.date, cycle))
    .reduce((sum, i) => sum + i.amount, 0);

  const fixedSalary = Math.max(0, baseSalary + overtimeIncludedInBudget - salaryDeductions);

  const recurringBreakdown = calculateMonthlyRecurringBreakdown(
    recurring,
    latestRate,
    whatIfCanceledIds
  );
  const activeTaksitMonthly = calculateActiveTaksitMonthly(installments, cycle.cycleMonth);
  const monthlySavingsGoal = resolveGoalAmount(goals, 'monthly_savings', cycle.cycleMonth, 0);

  const safeToSpendMonthly =
    fixedSalary -
    recurringBreakdown.nonNegotiablesMonthly -
    recurringBreakdown.activeSubscriptionsMonthly -
    activeTaksitMonthly -
    monthlySavingsGoal;

  const mealCardAccounts = getMealCardAccountNames(accounts);
  const accountByName = new Map(accounts.map((a) => [a.account_name, a]));

  const cycleCashAndCardExpenses = expenses.filter(
    (e) =>
      e.entry_kind === 'expense' &&
      isDateInCycle(e.date, cycle) &&
      !mealCardAccounts.has(e.payment_method) &&
      !isHistoricalExpense(e, accountByName)
  );

  const cycleCashAndCardVariableExpenses = cycleCashAndCardExpenses.reduce(
    (sum, e) => sum + e.amount + (Number(e.transfer_fee) || 0),
    0
  );

  const todayCashAndCardSpend = cycleCashAndCardExpenses
    .filter((e) => e.date.slice(0, 10) === todayIso.slice(0, 10))
    .reduce((sum, e) => sum + e.amount + (Number(e.transfer_fee) || 0), 0);

  const remainingSafeToSpend = safeToSpendMonthly - cycleCashAndCardVariableExpenses;
  const todayLimit = remainingSafeToSpend / Math.max(1, cycle.daysLeft);
  const dailySavingsTarget = monthlySavingsGoal / Math.max(1, cycle.totalDays);

  let paceStatus: PaceStatus = 'ahead';
  if (remainingSafeToSpend < 0 || (todayLimit > 0 && todayCashAndCardSpend > todayLimit)) {
    paceStatus = 'over';
  } else if (
    safeToSpendMonthly > 0 &&
    remainingSafeToSpend / safeToSpendMonthly < (cycle.daysLeft / cycle.totalDays) * 0.85
  ) {
    paceStatus = 'warning';
  }

  return {
    baseSalary,
    overtimeIncludedInBudget,
    salaryDeductions,
    fixedSalary,
    salarySource,
    nonNegotiablesMonthly: recurringBreakdown.nonNegotiablesMonthly,
    activeSubscriptionsMonthly: recurringBreakdown.activeSubscriptionsMonthly,
    activeTaksitMonthly,
    monthlySavingsGoal,
    safeToSpendMonthly,
    cycleCashAndCardVariableExpenses,
    remainingSafeToSpend,
    todayLimit,
    dailySavingsTarget,
    todayCashAndCardSpend,
    paceStatus,
  };
}

export interface UnnecessaryReasonStat {
  reason: string;
  amount: number;
  count: number;
}

export interface UnnecessaryMetrics {
  unnecessaryCap: number;
  variableCashCardUnnecessary: number;
  variablePluxeeUnnecessary: number;
  subscriptionsUnnecessary: number;
  totalUnnecessary: number;
  remainingCap: number;
  capUsedPct: number;
  status: PaceStatus;
  topReasons: UnnecessaryReasonStat[];
  pluxeeTotalSpend: number;
  pluxeeMandatorySpend: number;
  pluxeeUnnecessarySpend: number;
  pluxeeEfficiencyPct: number;
}

/**
 * Unnecessary Spend & Pluxee Efficiency (Spec §4.3 + §9.7):
 * Supports mixed receipt line-item splitting (`receipt_items`) and excludes historical
 * expenses (`affects_balance === false` or before `balance_as_of_date`) from current cap.
 */
export function calculateUnnecessaryMetrics(params: {
  expenses: Expense[];
  recurring: Recurring[];
  accounts: Account[];
  goals: Goal[];
  cycle: PaydayCycle;
  latestRate?: MarketRate;
  whatIfCanceledIds?: Set<string>;
}): UnnecessaryMetrics {
  const {
    expenses,
    recurring,
    accounts,
    goals,
    cycle,
    latestRate = DEFAULT_MARKET_RATE,
    whatIfCanceledIds,
  } = params;

  const mealCardAccounts = getMealCardAccountNames(accounts);
  const accountByName = new Map(accounts.map((a) => [a.account_name, a]));
  const unnecessaryCap = resolveGoalAmount(goals, 'unnecessary_cap', cycle.cycleMonth, 4000);

  let variableCashCardUnnecessary = 0;
  let variablePluxeeUnnecessary = 0;
  let pluxeeTotalSpend = 0;
  let pluxeeMandatorySpend = 0;
  let pluxeeUnnecessarySpend = 0;

  const reasonMap = new Map<string, { amount: number; count: number }>();

  for (const exp of expenses) {
    if (exp.entry_kind !== 'expense') continue;
    if (!isDateInCycle(exp.date, cycle)) continue;
    if (isHistoricalExpense(exp, accountByName)) continue;

    const split = getExpenseLineSplit(exp);
    const isPluxee = mealCardAccounts.has(exp.payment_method);

    if (isPluxee) {
      pluxeeTotalSpend += split.totalAmount;
      pluxeeMandatorySpend += split.mandatoryAmount;
      pluxeeUnnecessarySpend += split.unnecessaryAmount;
    }

    if (split.unnecessaryAmount > 0) {
      if (isPluxee) {
        variablePluxeeUnnecessary += split.unnecessaryAmount;
      } else {
        variableCashCardUnnecessary += split.unnecessaryAmount;
      }

      for (const ur of split.unnecessaryReasons) {
        const key = ur.reason.trim() || 'Unspecified';
        const prev = reasonMap.get(key) ?? { amount: 0, count: 0 };
        reasonMap.set(key, {
          amount: prev.amount + ur.amount,
          count: prev.count + 1,
        });
      }
    }
  }

  const recurringBreakdown = calculateMonthlyRecurringBreakdown(
    recurring,
    latestRate,
    whatIfCanceledIds
  );
  const subscriptionsUnnecessary = recurringBreakdown.unnecessarySubscriptionsMonthly;

  const totalUnnecessary =
    variableCashCardUnnecessary + variablePluxeeUnnecessary + subscriptionsUnnecessary;
  const remainingCap = unnecessaryCap - totalUnnecessary;
  const capUsedPct =
    unnecessaryCap > 0 ? Math.round((totalUnnecessary / unnecessaryCap) * 100) : 0;

  let status: PaceStatus = 'ahead';
  if (remainingCap < 0) {
    status = 'over';
  } else if (capUsedPct >= 75) {
    status = 'warning';
  }

  const topReasons: UnnecessaryReasonStat[] = Array.from(reasonMap.entries())
    .map(([reason, stat]) => ({ reason, amount: stat.amount, count: stat.count }))
    .sort((a, b) => b.amount - a.amount);

  const pluxeeEfficiencyPct =
    pluxeeTotalSpend > 0
      ? Math.round((pluxeeMandatorySpend / pluxeeTotalSpend) * 100)
      : 100;

  return {
    unnecessaryCap,
    variableCashCardUnnecessary,
    variablePluxeeUnnecessary,
    subscriptionsUnnecessary,
    totalUnnecessary,
    remainingCap,
    capUsedPct,
    status,
    topReasons,
    pluxeeTotalSpend,
    pluxeeMandatorySpend,
    pluxeeUnnecessarySpend,
    pluxeeEfficiencyPct,
  };
}
