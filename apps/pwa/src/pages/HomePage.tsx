import { useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  CloudDownload,
  CreditCard,
  Flame,
  History,
  Lock,
  MoonStar,
  PiggyBank,
  Receipt,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
  Utensils,
  Wallet,
  Zap,
} from 'lucide-react';
import type { Expense } from '@budget-os/shared';
import { deleteExpense } from '../db/sync';
import {
  formatShortDate,
  formatTry,
  getExpenseLineSplit,
  INFLATION_SOURCE_LABELS,
  isDateInCycle,
  type CashflowEvent,
  type InflationReminder,
  type PaceStatus,
  type PaydayCycle,
  type SafeToSpendResult,
  type UnnecessaryMetrics,
} from '../domain';
import type { PrivacyMaskState } from '../hooks/usePrivacyMask';
import { MaskedAmount, ProvenanceBadge } from '../components/PrivacyMask';

interface HomePageProps {
  cycle: PaydayCycle;
  safeToSpend: SafeToSpendResult;
  unnecessaryMetrics: UnnecessaryMetrics;
  pluxeeBalance: number;
  physicalCashBalance: number;
  cashflowEvents: CashflowEvent[];
  expenses: Expense[];
  mealCardNames: Set<string>;
  inflationReminder: InflationReminder;
  isEmptyDatabase: boolean;
  privacy: PrivacyMaskState;
  onOpenSetupWizard: (wipeExisting: boolean) => void;
  onPullFromSheet: () => void;
  onOpenInflationLedger: () => void;
  onOpenHistory: () => void;
  onOpenEod: () => void;
  onSelectReceipt: (expense: Expense) => void;
  onQuickLogClick: () => void;
  onNotify: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

function statusPillClasses(status: PaceStatus): string {
  if (status === 'over') {
    return 'border-rose-500/40 bg-rose-500/15 text-rose-600 dark:text-rose-300';
  }
  if (status === 'warning') {
    return 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300';
  }
  return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300';
}

function statusLabel(status: PaceStatus): string {
  if (status === 'over') return 'Over Pace';
  if (status === 'warning') return 'Near Cap';
  return 'Ahead of Pace';
}

export function HomePage({
  cycle,
  safeToSpend,
  unnecessaryMetrics,
  pluxeeBalance,
  physicalCashBalance,
  cashflowEvents,
  expenses,
  mealCardNames,
  inflationReminder,
  isEmptyDatabase,
  privacy,
  onOpenSetupWizard,
  onPullFromSheet,
  onOpenInflationLedger,
  onOpenHistory,
  onOpenEod,
  onSelectReceipt,
  onQuickLogClick,
  onNotify,
}: HomePageProps) {
  const [showFormula, setShowFormula] = useState(false);

  const recentCycleExpenses = expenses
    .filter((e) => e.entry_kind === 'expense' && isDateInCycle(e.date, cycle))
    .sort((a, b) => {
      if (b.date !== a.date) return b.date.localeCompare(a.date);
      return b.updated_at.localeCompare(a.updated_at);
    })
    .slice(0, 8);

  const capBarPct = Math.min(100, Math.max(0, unnecessaryMetrics.capUsedPct));
  const capBarColor =
    unnecessaryMetrics.status === 'over'
      ? 'bg-rose-500'
      : unnecessaryMetrics.status === 'warning'
        ? 'bg-amber-500'
        : 'bg-emerald-500';

  const handleDelete = async (exp: Expense) => {
    await deleteExpense(exp.id);
    onNotify(`Deleted ${formatTry(exp.amount)} entry`, 'info');
  };

  return (
    <div className="space-y-4 lg:space-y-6">
      {/* Clean Empty State Banner (Spec §9.1 — No demo banner ever!) */}
      {isEmptyDatabase && (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3.5">
          <div className="flex items-start gap-2.5">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <div className="text-xs">
              <p className="font-bold text-emerald-900 dark:text-emerald-100">
                Welcome to Budget OS — start with your real numbers
              </p>
              <p className="text-emerald-800/80 dark:text-emerald-200/80">
                Run the 60-second Setup Wizard or pull your existing Google Sheet data.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onPullFromSheet}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-white px-3 py-2 text-xs font-bold text-emerald-800 transition hover:bg-emerald-50 dark:bg-slate-900 dark:text-emerald-300"
            >
              <CloudDownload className="h-3.5 w-3.5" />
              Pull from Sheet
            </button>
            <button
              type="button"
              onClick={() => onOpenSetupWizard(false)}
              className="rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-extrabold text-slate-950 shadow-xs transition hover:bg-emerald-400"
            >
              Start Setup Wizard
            </button>
          </div>
        </section>
      )}

      {/* Monthly Inflation Reminder Banner (Days 4–7 when TÜİK/ENAG/İTO rows are missing) */}
      {inflationReminder.shouldRemind && (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-4 py-3">
          <div className="flex items-start gap-2.5">
            <Flame className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div className="text-xs">
              <p className="font-bold text-amber-900 dark:text-amber-100">
                Monthly Inflation Update Due ({inflationReminder.referenceMonth})
              </p>
              <p className="text-amber-800/85 dark:text-amber-200/85">
                Missing{' '}
                <strong>
                  {inflationReminder.missingSources
                    .map((s) => INFLATION_SOURCE_LABELS[s])
                    .join(', ')}
                </strong>{' '}
                rates — log them to keep real-return investment P&amp;L accurate.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenInflationLedger}
            className="rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-extrabold text-slate-950 transition hover:bg-amber-400"
          >
            Log Inflation Rates
          </button>
        </section>
      )}

      {/* Quick Action Strip: EOD Check-In, Full History, Cash on Me */}
      <section className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenEod}
            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3 py-1.5 text-xs font-bold text-indigo-700 transition hover:bg-indigo-500/20 dark:text-indigo-300"
          >
            <MoonStar className="h-3.5 w-3.5" />
            End-of-Day Check-In
          </button>
          <button
            type="button"
            onClick={onOpenHistory}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 transition hover:border-emerald-500/40 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
          >
            <History className="h-3.5 w-3.5" />
            All History &amp; Receipts
          </button>
        </div>

        {physicalCashBalance !== 0 && (
          <div className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300">
            <Wallet className="h-3.5 w-3.5" />
            <span>Cash on Me:</span>
            <MaskedAmount
              value={formatTry(Math.round(physicalCashBalance))}
              maskKey="home_physical_cash"
              privacy={privacy}
              className="tabular-nums font-extrabold"
            />
          </div>
        )}
      </section>

      {/* Payday Cycle Strip (mobile only — desktop shows cycle in sidebar) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900/70 lg:hidden">
        <div className="flex items-center justify-between text-xs">
          <div className="flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200">
            <CalendarDays className="h-4 w-4 text-emerald-500" />
            <span>Cycle: {cycle.label}</span>
          </div>
          <span className="tabular-nums font-medium text-slate-500 dark:text-slate-400">
            Day {cycle.elapsedDays}/{cycle.totalDays} · {cycle.daysLeft}d left
          </span>
        </div>
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
          <div
            className="h-full rounded-full bg-emerald-500 transition-all duration-300"
            style={{ width: `${cycle.progressPct}%` }}
          />
        </div>
      </section>

      {/* Desktop 12-col Bento Grid / Mobile Single Column */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start lg:gap-6">
        {/* Left Column: Core Pacing, Unnecessary Meter & Pluxee */}
        <div className="space-y-4 lg:col-span-7 lg:space-y-6">
          {/* Hero: Today's Limit vs. Daily Savings Pace */}
          <section className="rounded-3xl border border-slate-200 bg-gradient-to-br from-white via-white to-slate-50 p-5 shadow-sm dark:border-slate-800 dark:from-slate-900 dark:via-slate-900 dark:to-slate-950 lg:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Today&apos;s Dynamic Limit
                </p>
                <p className="tabular-nums mt-1 text-4xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                  {formatTry(Math.round(safeToSpend.todayLimit))}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Spent today:{' '}
                  <span className="tabular-nums font-semibold text-slate-700 dark:text-slate-200">
                    {formatTry(safeToSpend.todayCashAndCardSpend)}
                  </span>{' '}
                  (cash/card)
                </p>
              </div>

              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold ${statusPillClasses(
                  safeToSpend.paceStatus
                )}`}
              >
                {safeToSpend.paceStatus === 'over' ? (
                  <AlertTriangle className="h-3.5 w-3.5" />
                ) : (
                  <Zap className="h-3.5 w-3.5" />
                )}
                {statusLabel(safeToSpend.paceStatus)}
              </span>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <div className="rounded-2xl border border-slate-200/80 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Safe-to-Spend Left
                </p>
                <p
                  className={`tabular-nums mt-0.5 text-lg font-bold ${
                    safeToSpend.remainingSafeToSpend < 0
                      ? 'text-rose-500'
                      : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {formatTry(Math.round(safeToSpend.remainingSafeToSpend))}
                </p>
                <p className="tabular-nums text-[10px] text-slate-400">
                  of {formatTry(Math.round(safeToSpend.safeToSpendMonthly))} cycle cash
                </p>
              </div>

              <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/5 p-3 dark:bg-emerald-500/10">
                <div className="flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                  <PiggyBank className="h-3.5 w-3.5" />
                  <span>Daily Savings Pace</span>
                </div>
                <p className="tabular-nums mt-0.5 text-lg font-bold text-emerald-700 dark:text-emerald-300">
                  {formatTry(Math.round(safeToSpend.dailySavingsTarget))}/day
                </p>
                <p className="tabular-nums text-[10px] text-emerald-700/70 dark:text-emerald-300/70">
                  Target {formatTry(safeToSpend.monthlySavingsGoal)}/cycle
                </p>
              </div>
            </div>

            {/* Collapsible Safe-to-Spend math breakdown (Salary censored by default per §9.2) */}
            <button
              type="button"
              onClick={() => setShowFormula((v) => !v)}
              className="mt-3 flex w-full items-center justify-between rounded-xl px-2 py-1.5 text-xs font-medium text-slate-500 transition hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800/60"
            >
              <span>
                Cycle cashflow breakdown
                {safeToSpend.salarySource === 'recurring_fallback' ? ' (forecast salary)' : ''}
              </span>
              {showFormula ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>

            {showFormula && (
              <div className="mt-2 space-y-1.5 rounded-2xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/70">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">
                    Fixed Base Salary
                  </span>
                  <MaskedAmount
                    value={formatTry(safeToSpend.baseSalary)}
                    maskKey="home_salary"
                    privacy={privacy}
                    className="tabular-nums font-semibold"
                  />
                </div>
                {safeToSpend.overtimeIncludedInBudget > 0 && (
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 dark:text-slate-400">
                      + Overtime (Added to Budget)
                    </span>
                    <MaskedAmount
                      value={`+${formatTry(safeToSpend.overtimeIncludedInBudget)}`}
                      maskKey="home_overtime"
                      privacy={privacy}
                      className="tabular-nums font-semibold text-emerald-500"
                    />
                  </div>
                )}
                {safeToSpend.salaryDeductions > 0 && (
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 dark:text-slate-400">
                      − Vacation / Leave Salary Cut
                    </span>
                    <MaskedAmount
                      value={`-${formatTry(safeToSpend.salaryDeductions)}`}
                      maskKey="home_deduction"
                      privacy={privacy}
                      className="tabular-nums font-semibold text-rose-500"
                    />
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">
                    − Non-Negotiables (Rent &amp; Bills)
                  </span>
                  <span className="tabular-nums text-rose-500">
                    -{formatTry(Math.round(safeToSpend.nonNegotiablesMonthly))}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">
                    − Active Subscriptions
                  </span>
                  <span className="tabular-nums text-rose-500">
                    -{formatTry(Math.round(safeToSpend.activeSubscriptionsMonthly))}
                  </span>
                </div>
                {safeToSpend.activeTaksitMonthly > 0 && (
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">− Active Taksit</span>
                    <span className="tabular-nums text-rose-500">
                      -{formatTry(Math.round(safeToSpend.activeTaksitMonthly))}
                    </span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">− Monthly Savings Goal</span>
                  <span className="tabular-nums text-emerald-500">
                    -{formatTry(safeToSpend.monthlySavingsGoal)}
                  </span>
                </div>
                <div className="flex justify-between border-t border-slate-200 pt-1.5 dark:border-slate-800">
                  <span className="text-slate-500 dark:text-slate-400">
                    − Variable Cash/Card Spent
                  </span>
                  <span className="tabular-nums font-semibold">
                    -{formatTry(Math.round(safeToSpend.cycleCashAndCardVariableExpenses))}
                  </span>
                </div>
              </div>
            )}
          </section>

          {/* Unnecessary Spend Remaining Meter */}
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/70">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5">
                  <Flame className="h-4 w-4 text-rose-500" />
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    Unnecessary Spend Remaining
                  </h2>
                </div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Includes itemized receipts, Cash/Card, Pluxee &amp; non-mandatory subs
                </p>
              </div>
              <span
                className={`tabular-nums rounded-full border px-2.5 py-0.5 text-xs font-bold ${statusPillClasses(
                  unnecessaryMetrics.status
                )}`}
              >
                {unnecessaryMetrics.remainingCap >= 0
                  ? `${formatTry(Math.round(unnecessaryMetrics.remainingCap))} left`
                  : `${formatTry(Math.round(Math.abs(unnecessaryMetrics.remainingCap)))} over`}
              </span>
            </div>

            <div className="mt-3">
              <div className="flex justify-between text-xs">
                <span className="tabular-nums font-semibold text-slate-700 dark:text-slate-200">
                  {formatTry(Math.round(unnecessaryMetrics.totalUnnecessary))} spent
                </span>
                <span className="tabular-nums text-slate-500 dark:text-slate-400">
                  Cap {formatTry(unnecessaryMetrics.unnecessaryCap)} ({unnecessaryMetrics.capUsedPct}%)
                </span>
              </div>
              <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${capBarColor}`}
                  style={{ width: `${capBarPct}%` }}
                />
              </div>
            </div>

            <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
              <span className="rounded-lg bg-slate-100 px-2 py-1 font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                Cash/Card:{' '}
                <strong className="tabular-nums">
                  {formatTry(Math.round(unnecessaryMetrics.variableCashCardUnnecessary))}
                </strong>
              </span>
              <span className="rounded-lg bg-violet-500/10 px-2 py-1 font-medium text-violet-700 dark:text-violet-300">
                Meal Card:{' '}
                <strong className="tabular-nums">
                  {formatTry(Math.round(unnecessaryMetrics.variablePluxeeUnnecessary))}
                </strong>
              </span>
              <span className="rounded-lg bg-slate-100 px-2 py-1 font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                Subs:{' '}
                <strong className="tabular-nums">
                  {formatTry(Math.round(unnecessaryMetrics.subscriptionsUnnecessary))}
                </strong>
              </span>
            </div>

            {unnecessaryMetrics.topReasons.length > 0 && (
              <div className="mt-3 flex items-center justify-between rounded-xl bg-rose-500/5 px-3 py-2 text-xs dark:bg-rose-500/10">
                <span className="text-slate-600 dark:text-slate-300">
                  Top trigger:{' '}
                  <strong className="text-rose-600 dark:text-rose-300">
                    {unnecessaryMetrics.topReasons[0].reason}
                  </strong>
                </span>
                <span className="tabular-nums font-bold text-rose-600 dark:text-rose-300">
                  {formatTry(Math.round(unnecessaryMetrics.topReasons[0].amount))} (
                  {unnecessaryMetrics.topReasons[0].count}×)
                </span>
              </div>
            )}
          </section>

          {/* Meal Card (Pluxee) Balance + Efficiency Pill (Balance censored by default per §9.2) */}
          <section className="rounded-2xl border border-violet-500/25 bg-gradient-to-r from-violet-500/10 via-fuchsia-500/5 to-transparent p-4 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-violet-500/20 text-violet-600 dark:text-violet-300">
                  <Utensils className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-bold text-slate-900 dark:text-white">
                      Meal Card / Allowance
                    </span>
                    <span className="rounded-md bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-violet-700 dark:text-violet-300">
                      Restricted
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Excluded from cash &amp; Net Worth
                  </p>
                </div>
              </div>

              <div className="text-right">
                <MaskedAmount
                  value={formatTry(Math.round(pluxeeBalance))}
                  maskKey="home_meal_balance"
                  privacy={privacy}
                  className="tabular-nums text-lg font-extrabold text-slate-900 dark:text-white"
                />
                <p className="tabular-nums text-xs font-semibold text-violet-700 dark:text-violet-300">
                  {unnecessaryMetrics.pluxeeEfficiencyPct}% efficient
                </p>
              </div>
            </div>

            <div className="mt-3 flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div
                  className="h-full rounded-full bg-violet-500 transition-all"
                  style={{ width: `${unnecessaryMetrics.pluxeeEfficiencyPct}%` }}
                />
              </div>
              <span className="tabular-nums shrink-0">
                {formatTry(Math.round(unnecessaryMetrics.pluxeeMandatorySpend))} essentials /{' '}
                {formatTry(Math.round(unnecessaryMetrics.pluxeeTotalSpend))} used
              </span>
            </div>
          </section>
        </div>

        {/* Right Column: Cashflow Calendar & Recent Spending */}
        <div className="space-y-4 lg:col-span-5 lg:space-y-6">
          {/* Cashflow Calendar (Next 14 Days) */}
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/70 lg:p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Cashflow Calendar · Next 14 Days
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {cashflowEvents.length} upcoming
              </span>
            </div>

            {cashflowEvents.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                No scheduled bills, renewals, or paydays in the next 14 days.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {cashflowEvents.map((ev: CashflowEvent) => (
                  <div
                    key={ev.id}
                    className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="flex w-12 shrink-0 flex-col items-center rounded-xl bg-slate-100 py-1 text-center dark:bg-slate-800">
                        <span className="text-[11px] font-bold text-slate-800 dark:text-slate-100">
                          {formatShortDate(ev.date)}
                        </span>
                        <span className="text-[9px] font-medium text-slate-500 dark:text-slate-400">
                          {ev.daysFromToday === 0
                            ? 'Today'
                            : ev.daysFromToday === 1
                              ? 'Tomorrow'
                              : `in ${ev.daysFromToday}d`}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          {ev.kind === 'income' && (
                            <TrendingUp className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                          )}
                          {(ev.kind === 'non_negotiable' || ev.kind === 'subscription') && (
                            <TrendingDown className="h-3.5 w-3.5 shrink-0 text-rose-500" />
                          )}
                          {(ev.kind === 'card_statement' || ev.kind === 'card_due') && (
                            <CreditCard className="h-3.5 w-3.5 shrink-0 text-sky-500" />
                          )}
                          <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {ev.title}
                          </p>
                        </div>
                        <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                          {ev.subtitle}
                        </p>
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      {ev.amountTry !== null ? (
                        ev.kind === 'income' ? (
                          <MaskedAmount
                            value={formatTry(Math.round(ev.amountTry), { signed: true })}
                            maskKey={`cashflow_${ev.id}`}
                            privacy={privacy}
                            className="tabular-nums text-sm font-bold text-emerald-600 dark:text-emerald-400"
                          />
                        ) : (
                          <span
                            className={`tabular-nums text-sm font-bold ${
                              ev.kind === 'non_negotiable'
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-slate-700 dark:text-slate-200'
                            }`}
                          >
                            {formatTry(Math.round(ev.amountTry), { signed: true })}
                          </span>
                        )
                      ) : (
                        <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-[10px] font-semibold text-sky-600 dark:text-sky-300">
                          {ev.kind === 'card_statement' ? 'Statement' : 'Due'}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Recent Cycle Expenses (Clickable to open Receipt Detail Drawer) */}
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/70">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Recent Cycle Spending
              </h2>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={onOpenHistory}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                >
                  View All
                </button>
                <button
                  type="button"
                  onClick={onQuickLogClick}
                  className="text-xs font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
                >
                  + Fast Log
                </button>
              </div>
            </div>

            {recentCycleExpenses.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                No expenses logged in this cycle yet. Tap Fast Log below!
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {recentCycleExpenses.map((exp) => {
                  const isPluxee = mealCardNames.has(exp.payment_method);
                  const split = getExpenseLineSplit(exp);
                  const isMixed = split.mandatoryAmount > 0 && split.unnecessaryAmount > 0;
                  return (
                    <div
                      key={exp.id}
                      onClick={() => onSelectReceipt(exp)}
                      className="flex cursor-pointer items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0 hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {exp.receipt_items?.length ? (
                            <Receipt className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                          ) : null}
                          <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {exp.merchant || exp.notes || exp.tags || exp.reason || 'Expense'}
                          </span>
                          <ProvenanceBadge
                            createdBy={exp.created_by}
                            updatedBy={exp.updated_by}
                          />
                          {exp.is_private && (
                            <Lock className="h-3 w-3 shrink-0 text-amber-500" aria-label="Private" />
                          )}
                          {exp.affects_balance === false && (
                            <span className="rounded-md bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              Hist
                            </span>
                          )}
                          {isPluxee && (
                            <span className="rounded-md bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-violet-700 dark:text-violet-300">
                              Meal Card
                            </span>
                          )}
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                              isMixed
                                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                : exp.is_mandatory
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                            }`}
                          >
                            {isMixed
                              ? `Split (${exp.receipt_items?.length})`
                              : exp.is_mandatory
                                ? 'Mandatory'
                                : exp.reason || 'Unnecessary'}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {formatShortDate(exp.date)} · {exp.payment_method}
                          {exp.transfer_channel ? ` · ${exp.transfer_channel}` : ''}
                          {exp.quantity > 1 ? ` · ×${exp.quantity}` : ''}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="tabular-nums text-sm font-bold text-slate-900 dark:text-white">
                          {formatTry(split.totalAmount)}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDelete(exp);
                          }}
                          className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-500/10 hover:text-rose-500"
                          aria-label="Delete expense"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
