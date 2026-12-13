import type {
  Account,
  Expense,
  Goal,
  Installment,
  Investment,
  InvestmentAsset,
  MarketRate,
  Recurring,
} from '@budget-os/shared';
import type { AccountBalance } from './balances';
import { resolveGoalAmount } from './budget';
import { convertToTry, DEFAULT_MARKET_RATE } from './currency';
import {
  addMonthsToYearMonth,
  compareYearMonth,
  daysInMonth,
  formatIso,
  parseIsoDate,
} from './cycle';

// ---------- Investments & Ziraat Buyback Spread (Spec §4.5) ----------

export const INVESTMENT_ASSET_LABELS: Record<InvestmentAsset, string> = {
  gold_gram: 'Gold (Gram)',
  silver_gram: 'Silver (Gram)',
  usd: 'USD',
  eur: 'EUR',
  fund: 'Investment Fund',
  stock: 'Stock / ETF',
};

export function getSpotUnitPriceTry(
  asset: InvestmentAsset,
  latestRate: MarketRate,
  fallbackUnitPrice = 0
): number {
  switch (asset) {
    case 'gold_gram':
      return latestRate.gold_gram_try;
    case 'silver_gram':
      return latestRate.silver_gram_try;
    case 'usd':
      return latestRate.usd_try;
    case 'eur':
      return latestRate.eur_try;
    case 'fund':
    case 'stock':
      return fallbackUnitPrice;
  }
}

/**
 * Effective Buyback Unit Price (Spec §4.5):
 * If Market_Rates.rate_type === 'ziraat_buy', use directly;
 * otherwise apply spot_price * (1 - ziraat_spread_pct / 100).
 */
export function getEffectiveBuybackPrice(
  asset: InvestmentAsset,
  latestRate: MarketRate = DEFAULT_MARKET_RATE,
  ziraatSpreadPct = 1.8,
  fallbackUnitPrice = 0
): number {
  const spot = getSpotUnitPriceTry(asset, latestRate, fallbackUnitPrice);
  if (asset === 'fund' || asset === 'stock') return spot;
  if (latestRate.rate_type === 'ziraat_buy') return spot;
  return spot * (1 - ziraatSpreadPct / 100);
}

export interface InvestmentPosition {
  asset: InvestmentAsset;
  label: string;
  quantity: number;
  totalPrincipalPaid: number; // includes commissions for remaining quantity
  totalCommissions: number;
  breakEvenUnitPrice: number;
  effectiveBuybackUnitPrice: number;
  currentMarketValue: number;
  nominalPnL: number;
  nominalReturnPct: number;
  earliestBuyDate: string;
}

export interface PortfolioSummary {
  positions: InvestmentPosition[];
  totalPrincipalPaid: number;
  totalCommissions: number;
  totalMarketValue: number;
  totalNominalPnL: number;
  totalNominalReturnPct: number;
}

export function calculatePortfolioSummary(
  investments: Investment[],
  latestRate: MarketRate = DEFAULT_MARKET_RATE,
  ziraatSpreadPct = 1.8
): PortfolioSummary {
  const sorted = [...investments].sort((a, b) => a.date.localeCompare(b.date));
  const accMap = new Map<
    InvestmentAsset,
    {
      quantity: number;
      principal: number;
      commissions: number;
      lastUnitPrice: number;
      earliestBuyDate: string;
    }
  >();

  for (const tx of sorted) {
    const entry = accMap.get(tx.asset) ?? {
      quantity: 0,
      principal: 0,
      commissions: 0,
      lastUnitPrice: tx.unit_price,
      earliestBuyDate: tx.date,
    };

    entry.lastUnitPrice = tx.unit_price;

    if (tx.action === 'buy') {
      if (entry.quantity === 0) entry.earliestBuyDate = tx.date;
      entry.quantity += tx.quantity;
      entry.principal += tx.total_paid;
      entry.commissions += tx.commission_fee;
    } else if (tx.action === 'sell' && entry.quantity > 0) {
      const sellQty = Math.min(entry.quantity, tx.quantity);
      const ratio = (entry.quantity - sellQty) / entry.quantity;
      entry.quantity -= sellQty;
      entry.principal *= ratio;
    }

    accMap.set(tx.asset, entry);
  }

  const positions: InvestmentPosition[] = [];
  let totalPrincipalPaid = 0;
  let totalCommissions = 0;
  let totalMarketValue = 0;

  for (const [asset, st] of accMap.entries()) {
    if (st.quantity <= 0.000001) continue;
    const effectiveBuybackUnitPrice = getEffectiveBuybackPrice(
      asset,
      latestRate,
      ziraatSpreadPct,
      st.lastUnitPrice
    );
    const currentMarketValue = st.quantity * effectiveBuybackUnitPrice;
    const breakEvenUnitPrice = st.principal / st.quantity;
    const nominalPnL = currentMarketValue - st.principal;
    const nominalReturnPct =
      st.principal > 0 ? (nominalPnL / st.principal) * 100 : 0;

    positions.push({
      asset,
      label: INVESTMENT_ASSET_LABELS[asset],
      quantity: Math.round(st.quantity * 10000) / 10000,
      totalPrincipalPaid: st.principal,
      totalCommissions: st.commissions,
      breakEvenUnitPrice,
      effectiveBuybackUnitPrice,
      currentMarketValue,
      nominalPnL,
      nominalReturnPct,
      earliestBuyDate: st.earliestBuyDate,
    });

    totalPrincipalPaid += st.principal;
    totalCommissions += st.commissions;
    totalMarketValue += currentMarketValue;
  }

  positions.sort((a, b) => b.currentMarketValue - a.currentMarketValue);

  const totalNominalPnL = totalMarketValue - totalPrincipalPaid;
  const totalNominalReturnPct =
    totalPrincipalPaid > 0 ? (totalNominalPnL / totalPrincipalPaid) * 100 : 0;

  return {
    positions,
    totalPrincipalPaid,
    totalCommissions,
    totalMarketValue,
    totalNominalPnL,
    totalNominalReturnPct,
  };
}

// ---------- Taksit / BNPL Tracker & Drop-Off Forecast ----------

export interface InstallmentStatus {
  installment: Installment;
  endMonth: string; // YYYY-MM
  monthsElapsed: number;
  remainingMonths: number;
  remainingLiability: number;
  isActiveThisCycle: boolean;
  isCompleted: boolean;
}

export interface TaksitForecastPoint {
  month: string; // YYYY-MM
  monthlyBurden: number;
  dropFromPrevious: number;
}

export interface TaksitSummary {
  items: InstallmentStatus[];
  activeItems: InstallmentStatus[];
  monthlyBurden: number;
  unnecessaryMonthlyBurden: number;
  totalRemainingLiability: number;
  nextDropOffMonth: string | null;
  nextDropOffAmount: number;
  monthsUntilNextDrop: number | null;
  forecast6Months: TaksitForecastPoint[];
}

export function calculateTaksitSummary(
  installments: Installment[],
  currentCycleMonth: string
): TaksitSummary {
  const items: InstallmentStatus[] = installments.map((inst) => {
    const endMonth = addMonthsToYearMonth(inst.start_month, inst.total_months - 1);
    const diffFromStart = compareYearMonth(currentCycleMonth, inst.start_month);

    let monthsElapsed = 0;
    let remainingMonths = inst.total_months;
    let isActiveThisCycle = false;
    let isCompleted = false;

    if (diffFromStart < 0) {
      // Future start
      monthsElapsed = 0;
      remainingMonths = inst.total_months;
    } else if (diffFromStart >= inst.total_months) {
      monthsElapsed = inst.total_months;
      remainingMonths = 0;
      isCompleted = true;
    } else {
      monthsElapsed = diffFromStart;
      remainingMonths = inst.total_months - diffFromStart;
      isActiveThisCycle = true;
    }

    return {
      installment: inst,
      endMonth,
      monthsElapsed,
      remainingMonths,
      remainingLiability: remainingMonths * inst.monthly_amount,
      isActiveThisCycle,
      isCompleted,
    };
  });

  const activeItems = items
    .filter((x) => !x.isCompleted)
    .sort((a, b) => a.remainingMonths - b.remainingMonths);

  const monthlyBurden = items
    .filter((x) => x.isActiveThisCycle)
    .reduce((sum, x) => sum + x.installment.monthly_amount, 0);

  const unnecessaryMonthlyBurden = items
    .filter((x) => x.isActiveThisCycle && !x.installment.is_mandatory)
    .reduce((sum, x) => sum + x.installment.monthly_amount, 0);

  const totalRemainingLiability = activeItems.reduce(
    (sum, x) => sum + x.remainingLiability,
    0
  );

  // Build 6-month forecast & find exact drop-off month
  const forecast6Months: TaksitForecastPoint[] = [];
  let prevBurden = monthlyBurden;

  for (let offset = 0; offset < 6; offset++) {
    const m = addMonthsToYearMonth(currentCycleMonth, offset);
    const burden = installments.reduce((sum, inst) => {
      const endM = addMonthsToYearMonth(inst.start_month, inst.total_months - 1);
      const active =
        compareYearMonth(m, inst.start_month) >= 0 &&
        compareYearMonth(m, endM) <= 0;
      return active ? sum + inst.monthly_amount : sum;
    }, 0);

    forecast6Months.push({
      month: m,
      monthlyBurden: burden,
      dropFromPrevious: offset === 0 ? 0 : Math.max(0, prevBurden - burden),
    });
    prevBurden = burden;
  }

  // Search up to 24 months ahead for the first month where burden drops
  let nextDropOffMonth: string | null = null;
  let nextDropOffAmount = 0;
  let monthsUntilNextDrop: number | null = null;

  if (monthlyBurden > 0) {
    for (let offset = 1; offset <= 24; offset++) {
      const m = addMonthsToYearMonth(currentCycleMonth, offset);
      const burden = installments.reduce((sum, inst) => {
        const endM = addMonthsToYearMonth(inst.start_month, inst.total_months - 1);
        const active =
          compareYearMonth(m, inst.start_month) >= 0 &&
          compareYearMonth(m, endM) <= 0;
        return active ? sum + inst.monthly_amount : sum;
      }, 0);
      if (burden < monthlyBurden) {
        nextDropOffMonth = m;
        nextDropOffAmount = monthlyBurden - burden;
        monthsUntilNextDrop = offset;
        break;
      }
    }
  }

  return {
    items,
    activeItems,
    monthlyBurden,
    unnecessaryMonthlyBurden,
    totalRemainingLiability,
    nextDropOffMonth,
    nextDropOffAmount,
    monthsUntilNextDrop,
    forecast6Months,
  };
}

// ---------- Net Worth & ₺100,000 Milestone (Spec §4.4) ----------

export interface NetWorthSummary {
  cashBalances: number;
  unitemizedInvestmentAccounts: number;
  ledgerInvestmentMarketValue: number;
  totalInvestmentMarketValue: number;
  totalCardDebt: number;
  remainingTaksitLiability: number;
  marketNetWorth: number;
  // Contribution View components
  startingNetWorth: number;
  cumulativeCashSaved: number;
  totalInvestmentPrincipal: number;
  contributionNetWorth: number;
  // Secondary purchasing-power readouts
  netWorthInGoldGrams: number;
  netWorthInUsd: number;
  // Milestone progress
  milestoneTarget: number;
  milestoneProgressPct: number;
  remainingToMilestone: number;
  estimatedMonthsToMilestone: number | null;
}

export function calculateNetWorth(params: {
  accountBalances: AccountBalance[];
  portfolio: PortfolioSummary;
  taksit: TaksitSummary;
  goals: Goal[];
  cycleMonth: string;
  latestRate?: MarketRate;
}): NetWorthSummary {
  const {
    accountBalances,
    portfolio,
    taksit,
    goals,
    cycleMonth,
    latestRate = DEFAULT_MARKET_RATE,
  } = params;

  const included = accountBalances.filter((b) => b.account.counts_in_net_worth);

  const cashBalances = included
    .filter((b) => b.account.account_type === 'cash')
    .reduce((sum, b) => sum + b.calculatedBalance, 0);

  const unitemizedInvestmentAccounts = included
    .filter((b) => b.account.account_type === 'investment')
    .reduce((sum, b) => sum + b.calculatedBalance, 0);

  const totalCardDebt = included
    .filter((b) => b.account.account_type === 'credit_card')
    .reduce((sum, b) => sum + Math.abs(Math.min(0, b.calculatedBalance)), 0);

  const cardPositiveCredit = included
    .filter((b) => b.account.account_type === 'credit_card')
    .reduce((sum, b) => sum + Math.max(0, b.calculatedBalance), 0);

  const totalInvestmentMarketValue =
    unitemizedInvestmentAccounts + portfolio.totalMarketValue;

  const marketNetWorth =
    cashBalances +
    cardPositiveCredit +
    totalInvestmentMarketValue -
    totalCardDebt -
    taksit.totalRemainingLiability;

  const startingNetWorth = included.reduce(
    (sum, b) => sum + b.account.starting_balance,
    0
  );

  // Cumulative cash delta across cash + credit card accounts since Day-0 baseline
  const cumulativeCashSaved = included
    .filter((b) => b.account.account_type === 'cash' || b.account.account_type === 'credit_card')
    .reduce((sum, b) => sum + b.deltaFromStart, 0);

  const contributionNetWorth =
    startingNetWorth +
    cumulativeCashSaved +
    portfolio.totalPrincipalPaid -
    taksit.totalRemainingLiability;

  const netWorthInGoldGrams =
    latestRate.gold_gram_try > 0 ? marketNetWorth / latestRate.gold_gram_try : 0;
  const netWorthInUsd =
    latestRate.usd_try > 0 ? marketNetWorth / latestRate.usd_try : 0;

  const milestoneTarget = resolveGoalAmount(
    goals,
    'wealth_milestone',
    cycleMonth,
    100000
  );
  const monthlySavingsGoal = resolveGoalAmount(
    goals,
    'monthly_savings',
    cycleMonth,
    15000
  );

  const milestoneProgressPct =
    milestoneTarget > 0
      ? Math.max(0, Math.round((marketNetWorth / milestoneTarget) * 1000) / 10)
      : 0;
  const remainingToMilestone = Math.max(0, milestoneTarget - marketNetWorth);
  const estimatedMonthsToMilestone =
    remainingToMilestone === 0
      ? 0
      : monthlySavingsGoal > 0
        ? Math.ceil(remainingToMilestone / monthlySavingsGoal)
        : null;

  return {
    cashBalances,
    unitemizedInvestmentAccounts,
    ledgerInvestmentMarketValue: portfolio.totalMarketValue,
    totalInvestmentMarketValue,
    totalCardDebt,
    remainingTaksitLiability: taksit.totalRemainingLiability,
    marketNetWorth,
    startingNetWorth,
    cumulativeCashSaved,
    totalInvestmentPrincipal: portfolio.totalPrincipalPaid,
    contributionNetWorth,
    netWorthInGoldGrams,
    netWorthInUsd,
    milestoneTarget,
    milestoneProgressPct,
    remainingToMilestone,
    estimatedMonthsToMilestone,
  };
}

// ---------- Credit Card (Ziraat Bankkart) Statement Forecast ----------

export interface CardStatementForecast {
  account: Account;
  currentDebt: number;
  statementWindowStart: string;
  nextStatementDate: string;
  nextDueDate: string;
  unbilledExpensesInWindow: number;
  recurringOnCardMonthly: number;
  activeTaksitOnCardMonthly: number;
  forecastedStatementTotal: number;
}

function getCardDates(
  todayIso: string,
  statementDay: number,
  dueDay: number
): { windowStart: string; nextStatement: string; nextDue: string } {
  const { year, month, day } = parseIsoDate(todayIso);

  let stmtYear = year;
  let stmtMonth = month;
  if (day > statementDay) {
    stmtMonth += 1;
    if (stmtMonth > 12) {
      stmtMonth = 1;
      stmtYear += 1;
    }
  }

  let prevYear = stmtYear;
  let prevMonth = stmtMonth - 1;
  if (prevMonth < 1) {
    prevMonth = 12;
    prevYear -= 1;
  }

  let dueYear = stmtYear;
  let dueMonth = stmtMonth;
  if (dueDay < statementDay) {
    dueMonth += 1;
    if (dueMonth > 12) {
      dueMonth = 1;
      dueYear += 1;
    }
  }

  const windowStart = formatIso(
    prevYear,
    prevMonth,
    Math.min(statementDay, daysInMonth(prevYear, prevMonth))
  );
  const nextStatement = formatIso(
    stmtYear,
    stmtMonth,
    Math.min(statementDay, daysInMonth(stmtYear, stmtMonth))
  );
  const nextDue = formatIso(
    dueYear,
    dueMonth,
    Math.min(dueDay, daysInMonth(dueYear, dueMonth))
  );

  return { windowStart, nextStatement, nextDue };
}

export function calculateCardStatementForecasts(params: {
  accountBalances: AccountBalance[];
  expenses: Expense[];
  recurring: Recurring[];
  installments: Installment[];
  currentCycleMonth: string;
  todayIso: string;
  latestRate?: MarketRate;
}): CardStatementForecast[] {
  const {
    accountBalances,
    expenses,
    recurring,
    installments,
    currentCycleMonth,
    todayIso,
    latestRate = DEFAULT_MARKET_RATE,
  } = params;

  return accountBalances
    .filter((b) => b.account.account_type === 'credit_card')
    .map((b) => {
      const card = b.account;
      const statementDay = card.statement_day ?? 15;
      const dueDay = card.due_day ?? 25;
      const { windowStart, nextStatement, nextDue } = getCardDates(
        todayIso,
        statementDay,
        dueDay
      );

      const unbilledExpensesInWindow = expenses
        .filter(
          (e) =>
            e.entry_kind === 'expense' &&
            e.payment_method === card.account_name &&
            e.date >= windowStart &&
            e.date <= nextStatement
        )
        .reduce((sum, e) => sum + e.amount, 0);

      const recurringOnCardMonthly = recurring
        .filter(
          (r) =>
            r.status === 'active' && r.payment_method === card.account_name
        )
        .reduce((sum, r) => {
          const tryVal = convertToTry(r.amount, r.currency, latestRate);
          return sum + (r.billing_cycle === 'yearly' ? tryVal / 12 : tryVal);
        }, 0);

      const activeTaksitOnCardMonthly = installments
        .filter((inst) => {
          if (inst.provider !== card.account_name) return false;
          const endM = addMonthsToYearMonth(
            inst.start_month,
            inst.total_months - 1
          );
          return (
            compareYearMonth(currentCycleMonth, inst.start_month) >= 0 &&
            compareYearMonth(currentCycleMonth, endM) <= 0
          );
        })
        .reduce((sum, inst) => sum + inst.monthly_amount, 0);

      const currentDebt = Math.abs(Math.min(0, b.calculatedBalance));
      const forecastedStatementTotal = Math.max(
        currentDebt,
        unbilledExpensesInWindow + recurringOnCardMonthly + activeTaksitOnCardMonthly
      );

      return {
        account: card,
        currentDebt,
        statementWindowStart: windowStart,
        nextStatementDate: nextStatement,
        nextDueDate: nextDue,
        unbilledExpensesInWindow,
        recurringOnCardMonthly,
        activeTaksitOnCardMonthly,
        forecastedStatementTotal,
      };
    });
}
