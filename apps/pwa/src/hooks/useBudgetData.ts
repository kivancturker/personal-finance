import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { DEFAULT_CONFIG } from '@budget-os/shared';
import { db } from '../db/database';
import { buildConfigFromRows } from '../db/sync';
import {
  buildCashflowCalendar,
  calculateAccountBalances,
  calculateBusinessPnL,
  calculateCardStatementForecasts,
  calculateMonthlyRecurringBreakdown,
  calculateNetWorth,
  calculatePortfolioSummary,
  calculateSafeToSpend,
  calculateTaksitSummary,
  calculateUnnecessaryMetrics,
  calculateWishlistSummary,
  getInflationReminder,
  getLatestMarketRate,
  getPaydayCycle,
  isAccountActive,
  toIsoDate,
} from '../domain';

export function useBudgetData(whatIfCanceledIds?: Set<string>) {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const accounts = useLiveQuery(() => db.accounts.toArray(), [], []);
  const income = useLiveQuery(() => db.income.toArray(), [], []);
  const recurring = useLiveQuery(() => db.recurring.toArray(), [], []);
  const expenses = useLiveQuery(() => db.expenses.toArray(), [], []);
  const installments = useLiveQuery(() => db.installments.toArray(), [], []);
  const business = useLiveQuery(() => db.business.toArray(), [], []);
  const investments = useLiveQuery(() => db.investments.toArray(), [], []);
  const goals = useLiveQuery(() => db.goals.toArray(), [], []);
  const wishlist = useLiveQuery(() => db.wishlist.toArray(), [], []);
  const marketRates = useLiveQuery(() => db.market_rates.toArray(), [], []);
  const inflation = useLiveQuery(() => db.inflation.toArray(), [], []);
  const configRows = useLiveQuery(() => db.config.toArray(), [], []);
  const pendingSyncCount = useLiveQuery(
    () => db.sync_queue.filter((item) => !item.synced).count(),
    [],
    0
  );
  const lastSyncRow = useLiveQuery(() => db.meta.get('last_sync_at'), []);

  const config = useMemo(
    () => (configRows.length ? buildConfigFromRows(configRows) : DEFAULT_CONFIG),
    [configRows]
  );

  const todayIso = toIsoDate(new Date());
  const cycle = useMemo(
    () => getPaydayCycle(todayIso, config.cycle_start_day),
    [todayIso, config.cycle_start_day]
  );

  const latestRate = useMemo(() => getLatestMarketRate(marketRates), [marketRates]);

  const activeAccounts = useMemo(() => accounts.filter(isAccountActive), [accounts]);

  const accountBalances = useMemo(
    () => calculateAccountBalances(accounts, income, expenses, business),
    [accounts, income, expenses, business]
  );

  const recurringBreakdown = useMemo(
    () => calculateMonthlyRecurringBreakdown(recurring, latestRate, whatIfCanceledIds),
    [recurring, latestRate, whatIfCanceledIds]
  );

  const safeToSpend = useMemo(
    () =>
      calculateSafeToSpend({
        income,
        recurring,
        expenses,
        installments,
        accounts,
        goals,
        cycle,
        todayIso,
        latestRate,
        whatIfCanceledIds,
      }),
    [
      income,
      recurring,
      expenses,
      installments,
      accounts,
      goals,
      cycle,
      todayIso,
      latestRate,
      whatIfCanceledIds,
    ]
  );

  const unnecessaryMetrics = useMemo(
    () =>
      calculateUnnecessaryMetrics({
        expenses,
        recurring,
        accounts,
        goals,
        cycle,
        latestRate,
        whatIfCanceledIds,
      }),
    [expenses, recurring, accounts, goals, cycle, latestRate, whatIfCanceledIds]
  );

  const cashflowEvents = useMemo(
    () =>
      buildCashflowCalendar({
        todayIso,
        daysAhead: 14,
        income,
        recurring,
        accounts,
        latestRate,
      }),
    [todayIso, income, recurring, accounts, latestRate]
  );

  const pluxeeAccountBalance = useMemo(
    () =>
      accountBalances
        .filter((b) => b.account.account_type === 'meal_card')
        .reduce((sum, b) => sum + b.calculatedBalance, 0),
    [accountBalances]
  );

  const physicalCashBalance = useMemo(
    () =>
      accountBalances
        .filter((b) => b.account.account_type === 'physical_cash' && isAccountActive(b.account))
        .reduce((sum, b) => sum + b.calculatedBalance, 0),
    [accountBalances]
  );

  const portfolio = useMemo(
    () =>
      calculatePortfolioSummary(investments, latestRate, config.ziraat_spread_pct, {
        bankSpreads: config.bank_spreads,
        bankMetalQuotes: config.bank_metal_quotes,
        customAssets: config.custom_investment_assets,
        assetPrices: config.asset_prices,
        hasMarketRates: marketRates.length > 0,
      }),
    [
      investments,
      latestRate,
      marketRates.length,
      config.ziraat_spread_pct,
      config.bank_spreads,
      config.bank_metal_quotes,
      config.custom_investment_assets,
      config.asset_prices,
    ]
  );

  const taksitSummary = useMemo(
    () => calculateTaksitSummary(installments, cycle.cycleMonth),
    [installments, cycle.cycleMonth]
  );

  const netWorth = useMemo(
    () =>
      calculateNetWorth({
        accountBalances,
        portfolio,
        taksit: taksitSummary,
        goals,
        cycleMonth: cycle.cycleMonth,
        latestRate,
      }),
    [accountBalances, portfolio, taksitSummary, goals, cycle.cycleMonth, latestRate]
  );

  const cardForecasts = useMemo(
    () =>
      calculateCardStatementForecasts({
        accountBalances,
        expenses,
        recurring,
        installments,
        currentCycleMonth: cycle.cycleMonth,
        todayIso,
        latestRate,
      }),
    [accountBalances, expenses, recurring, installments, cycle.cycleMonth, todayIso, latestRate]
  );

  const businessPnL = useMemo(() => calculateBusinessPnL(business), [business]);

  const wishlistSummary = useMemo(
    () =>
      calculateWishlistSummary({
        items: wishlist,
        latestRate,
        remainingSafeToSpend: safeToSpend.remainingSafeToSpend,
        remainingUnnecessaryCap: unnecessaryMetrics.remainingCap,
        monthlySurplusTry: Math.max(0, safeToSpend.remainingSafeToSpend),
        todayIso,
      }),
    [
      wishlist,
      latestRate,
      safeToSpend.remainingSafeToSpend,
      unnecessaryMetrics.remainingCap,
      todayIso,
    ]
  );

  const inflationReminder = useMemo(
    () => getInflationReminder(inflation, todayIso),
    [inflation, todayIso]
  );

  const isEmptyDatabase =
    accounts.length === 0 &&
    income.length === 0 &&
    recurring.length === 0 &&
    expenses.length === 0;

  return {
    isOnline,
    todayIso,
    cycle,
    config,
    latestRate,
    marketRates,
    accounts,
    activeAccounts,
    income,
    recurring,
    expenses,
    installments,
    business,
    investments,
    goals,
    wishlist,
    inflation,
    inflationReminder,
    accountBalances,
    pluxeeAccountBalance,
    physicalCashBalance,
    recurringBreakdown,
    safeToSpend,
    unnecessaryMetrics,
    cashflowEvents,
    portfolio,
    taksitSummary,
    netWorth,
    cardForecasts,
    businessPnL,
    wishlistSummary,
    pendingSyncCount,
    lastSyncAt: lastSyncRow?.value ?? null,
    isEmptyDatabase,
  };
}
