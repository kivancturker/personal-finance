import { describe, expect, it } from 'vitest';
import type { Account, Expense, Goal, Income, Installment, MarketRate, Recurring } from '@budget-os/shared';
import {
  buildCashflowCalendar,
  calculateAccountBalances,
  calculateActiveTaksitMonthly,
  calculateMonthlyRecurringBreakdown,
  calculateSafeToSpend,
  calculateUnnecessaryMetrics,
  getPaydayCycle,
  isDateInCycle,
} from './index';

const RATE: MarketRate = {
  date: '2026-12-12',
  usd_try: 35.0,
  eur_try: 38.0,
  gold_gram_try: 3120,
  silver_gram_try: 36.5,
  rate_type: 'tcmb',
  updated_at: '',
};

const ACCOUNTS: Account[] = [
  {
    id: 'acc_ziraat_try',
    account_name: 'Ziraat Vadesiz (TRY)',
    bank_name: 'Ziraat Bank',
    account_type: 'cash',
    currency: 'TRY',
    starting_balance: 25000,
    counts_in_net_worth: true,
    statement_day: null,
    due_day: null,
    is_private: false,
    updated_at: '2026-12-01T00:00:00Z',
  },
  {
    id: 'acc_ziraat_card',
    account_name: 'Ziraat Bankkart',
    bank_name: 'Ziraat Bank',
    account_type: 'credit_card',
    currency: 'TRY',
    starting_balance: -6000,
    counts_in_net_worth: true,
    statement_day: 15,
    due_day: 25,
    is_private: false,
    updated_at: '2026-12-01T00:00:00Z',
  },
  {
    id: 'acc_pluxee',
    account_name: 'Pluxee',
    bank_name: 'Pluxee',
    account_type: 'meal_card',
    currency: 'TRY',
    starting_balance: 4500,
    counts_in_net_worth: false,
    statement_day: null,
    due_day: null,
    is_private: false,
    updated_at: '2026-12-01T00:00:00Z',
  },
];

describe('Payday-Aligned Cycle (5th to 4th)', () => {
  it('computes Dec 5 to Jan 4 when today is Dec 13', () => {
    const cycle = getPaydayCycle('2026-12-13', 5);
    expect(cycle.startDate).toBe('2026-12-05');
    expect(cycle.endDate).toBe('2027-01-04');
    expect(cycle.cycleMonth).toBe('2026-12');
    expect(cycle.totalDays).toBe(31);
    expect(cycle.elapsedDays).toBe(9);
    expect(cycle.daysLeft).toBe(23);
  });

  it('computes Dec 5 to Jan 4 when today is Jan 2 (before 5th)', () => {
    const cycle = getPaydayCycle('2027-01-02', 5);
    expect(cycle.startDate).toBe('2026-12-05');
    expect(cycle.endDate).toBe('2027-01-04');
    expect(cycle.daysLeft).toBe(3);
  });

  it('checks date inclusion properly', () => {
    const cycle = getPaydayCycle('2026-12-13', 5);
    expect(isDateInCycle('2026-12-05', cycle)).toBe(true);
    expect(isDateInCycle('2027-01-04', cycle)).toBe(true);
    expect(isDateInCycle('2026-12-04', cycle)).toBe(false);
    expect(isDateInCycle('2027-01-05', cycle)).toBe(false);
  });
});

describe('Balances & 1-Tap Reconciliation', () => {
  it('handles expenses, card bill transfers, and signed-direction reconciliations without double counting', () => {
    const income: Income[] = [
      {
        id: 'inc1',
        date: '2026-12-05',
        expected_day: 5,
        type: 'salary',
        target_account: 'Ziraat Vadesiz (TRY)',
        amount: 65000,
        is_recurring: true,
        notes: 'Salary',
        is_private: true,
        updated_at: '',
      },
    ];
    const expenses: Expense[] = [
      {
        id: 'e1',
        date: '2026-12-06',
        amount: 500,
        quantity: 1,
        entry_kind: 'expense',
        payment_method: 'Ziraat Bankkart',
        target_account: '',
        tags: 'groceries',
        is_mandatory: true,
        reason: 'Essentials',
        notes: '',
        is_private: false,
        updated_at: '',
      },
      // Card bill transfer: 6000 from Vadesiz -> Bankkart
      {
        id: 'e2',
        date: '2026-12-10',
        amount: 6000,
        quantity: 1,
        entry_kind: 'transfer',
        payment_method: 'Ziraat Vadesiz (TRY)',
        target_account: 'Ziraat Bankkart',
        tags: '',
        is_mandatory: true,
        reason: 'Bills',
        notes: 'Card payment',
        is_private: false,
        updated_at: '',
      },
      // Negative reconciliation on Vadesiz (-150)
      {
        id: 'e3',
        date: '2026-12-12',
        amount: 150,
        quantity: 1,
        entry_kind: 'reconciliation',
        payment_method: 'Ziraat Vadesiz (TRY)',
        target_account: '',
        tags: '',
        is_mandatory: true,
        reason: '',
        notes: '1-Tap Balance Sync (-)',
        is_private: false,
        updated_at: '',
      },
      // Positive reconciliation on Pluxee (+200)
      {
        id: 'e4',
        date: '2026-12-12',
        amount: 200,
        quantity: 1,
        entry_kind: 'reconciliation',
        payment_method: '',
        target_account: 'Pluxee',
        tags: '',
        is_mandatory: true,
        reason: '',
        notes: '1-Tap Balance Sync (+)',
        is_private: false,
        updated_at: '',
      },
    ];

    const balances = calculateAccountBalances(ACCOUNTS, income, expenses);
    const byName = Object.fromEntries(
      balances.map((b) => [b.account.account_name, b.calculatedBalance])
    );

    // 25000 + 65000 - 6000 - 150 = 83850
    expect(byName['Ziraat Vadesiz (TRY)']).toBe(83850);
    // -6000 - 500 + 6000 = -500
    expect(byName['Ziraat Bankkart']).toBe(-500);
    // 4500 + 200 = 4700
    expect(byName['Pluxee']).toBe(4700);
  });
});

describe('Safe-to-Spend, Recurring & Unnecessary Spend', () => {
  const recurring: Recurring[] = [
    {
      id: 'r_rent',
      name: 'Rent',
      category: 'non_negotiable',
      amount: 18000,
      currency: 'TRY',
      billing_cycle: 'monthly',
      billing_day: 15,
      payment_method: 'Ziraat Vadesiz (TRY)',
      is_mandatory: true,
      status: 'active',
      is_private: false,
      updated_at: '',
    },
    {
      id: 'r_ai',
      name: 'AI Agent Pro',
      category: 'subscription',
      amount: 20,
      currency: 'USD',
      billing_cycle: 'monthly',
      billing_day: 18,
      payment_method: 'Ziraat Bankkart',
      is_mandatory: true,
      status: 'active',
      is_private: false,
      updated_at: '',
    },
    {
      id: 'r_netflix',
      name: 'Netflix',
      category: 'subscription',
      amount: 300,
      currency: 'TRY',
      billing_cycle: 'monthly',
      billing_day: 20,
      payment_method: 'Ziraat Bankkart',
      is_mandatory: false,
      status: 'active',
      is_private: false,
      updated_at: '',
    },
    {
      id: 'r_prime_yearly',
      name: 'Yearly Tool',
      category: 'subscription',
      amount: 1200,
      currency: 'TRY',
      billing_cycle: 'yearly',
      billing_day: 22,
      payment_method: 'Ziraat Bankkart',
      is_mandatory: false,
      status: 'active',
      is_private: false,
      updated_at: '',
    },
  ];

  it('normalizes yearly items and converts USD with What-If Cancel support', () => {
    const base = calculateMonthlyRecurringBreakdown(recurring, RATE);
    expect(base.nonNegotiablesMonthly).toBe(18000);
    // 20*35 (700) + 300 + 1200/12 (100) = 1100
    expect(base.activeSubscriptionsMonthly).toBe(1100);
    expect(base.unnecessarySubscriptionsMonthly).toBe(400);

    const whatIf = calculateMonthlyRecurringBreakdown(
      recurring,
      RATE,
      new Set(['r_netflix'])
    );
    expect(whatIf.activeSubscriptionsMonthly).toBe(800);
    expect(whatIf.whatIfMonthlySavings).toBe(300);
    expect(whatIf.whatIfYearlySavings).toBe(3600);
  });

  it('excludes overtime, Pluxee, transfers, and reconciliations from Safe-to-Spend while auditing Pluxee efficiency', () => {
    const cycle = getPaydayCycle('2026-12-13', 5);
    const income: Income[] = [
      {
        id: 'i1',
        date: '2026-12-05',
        expected_day: 5,
        type: 'salary',
        target_account: 'Ziraat Vadesiz (TRY)',
        amount: 65000,
        is_recurring: true,
        notes: '',
        is_private: true,
        updated_at: '',
      },
      {
        id: 'i2',
        date: '2026-12-07',
        expected_day: 7,
        type: 'overtime',
        target_account: 'Ziraat Vadesiz (TRY)',
        amount: 5000,
        is_recurring: false,
        notes: 'Overtime',
        is_private: false,
        updated_at: '',
      },
      {
        id: 'i3',
        date: '2026-12-01',
        expected_day: 1,
        type: 'meal_allowance',
        target_account: 'Pluxee',
        amount: 6000,
        is_recurring: true,
        notes: 'Pluxee load',
        is_private: false,
        updated_at: '',
      },
    ];
    const installments: Installment[] = [
      {
        id: 't1',
        item_name: 'Headphones',
        provider: 'Ziraat Bankkart',
        total_amount: 12000,
        total_months: 6,
        monthly_amount: 2000,
        start_month: '2026-12',
        is_mandatory: false,
        reason: 'Impulse',
        is_private: false,
        updated_at: '',
      },
    ];
    const goals: Goal[] = [
      {
        id: 'g1',
        goal_type: 'monthly_savings',
        name: 'Monthly Savings',
        target_amount: 15000,
        target_tag: '',
        cycle_month: 'ALL',
        deadline: '',
        is_private: false,
        updated_at: '',
      },
      {
        id: 'g2',
        goal_type: 'unnecessary_cap',
        name: 'Unnecessary Cap',
        target_amount: 4000,
        target_tag: '',
        cycle_month: 'ALL',
        deadline: '',
        is_private: false,
        updated_at: '',
      },
    ];
    const expenses: Expense[] = [
      {
        id: 'ex1',
        date: '2026-12-10',
        amount: 1000,
        quantity: 1,
        entry_kind: 'expense',
        payment_method: 'Ziraat Bankkart',
        target_account: '',
        tags: 'dining',
        is_mandatory: false,
        reason: 'Too tired to cook',
        notes: '',
        is_private: false,
        updated_at: '',
      },
      {
        id: 'ex2',
        date: '2026-12-11',
        amount: 600,
        quantity: 1,
        entry_kind: 'expense',
        payment_method: 'Pluxee',
        target_account: '',
        tags: 'groceries',
        is_mandatory: true,
        reason: 'Essentials',
        notes: '',
        is_private: false,
        updated_at: '',
      },
      {
        id: 'ex3',
        date: '2026-12-12',
        amount: 200,
        quantity: 1,
        entry_kind: 'expense',
        payment_method: 'Pluxee',
        target_account: '',
        tags: 'coffee',
        is_mandatory: false,
        reason: 'Boredom',
        notes: '',
        is_private: false,
        updated_at: '',
      },
      {
        id: 'ex4',
        date: '2026-12-12',
        amount: 5000,
        quantity: 1,
        entry_kind: 'transfer',
        payment_method: 'Ziraat Vadesiz (TRY)',
        target_account: 'Ziraat Bankkart',
        tags: '',
        is_mandatory: true,
        reason: '',
        notes: '',
        is_private: false,
        updated_at: '',
      },
    ];

    expect(calculateActiveTaksitMonthly(installments, '2026-12')).toBe(2000);
    expect(calculateActiveTaksitMonthly(installments, '2027-06')).toBe(0);

    const sts = calculateSafeToSpend({
      income,
      recurring,
      expenses,
      installments,
      accounts: ACCOUNTS,
      goals,
      cycle,
      todayIso: '2026-12-13',
      latestRate: RATE,
    });

    // SafeToSpend = 65000 - 18000 - 1100 - 2000 - 15000 = 28900
    expect(sts.fixedSalary).toBe(65000);
    expect(sts.safeToSpendMonthly).toBe(28900);
    // Only ex1 (1000) counts toward cash/card variable spend (Pluxee & transfer excluded)
    expect(sts.cycleCashAndCardVariableExpenses).toBe(1000);
    expect(sts.remainingSafeToSpend).toBe(27900);
    expect(Math.round(sts.todayLimit)).toBe(Math.round(27900 / 23));

    const unnec = calculateUnnecessaryMetrics({
      expenses,
      recurring,
      accounts: ACCOUNTS,
      goals,
      cycle,
      latestRate: RATE,
    });

    // 1000 (cash/card) + 200 (Pluxee) + 400 (non-mandatory subs) = 1600
    expect(unnec.totalUnnecessary).toBe(1600);
    expect(unnec.remainingCap).toBe(2400);
    // Pluxee efficiency: 600 / (600 + 200) = 75%
    expect(unnec.pluxeeEfficiencyPct).toBe(75);
  });

  it('builds a sorted 14-day cashflow calendar with rent and Ziraat card dates', () => {
    const events = buildCashflowCalendar({
      todayIso: '2026-12-13',
      daysAhead: 14,
      income: [],
      recurring,
      accounts: ACCOUNTS,
      latestRate: RATE,
    });

    const titles = events.map((e) => e.title);
    expect(titles).toContain('Rent');
    expect(titles).toContain('Ziraat Bankkart Statement');
    expect(titles).toContain('Ziraat Bankkart Due Date');
    expect(events[0].date).toBe('2026-12-15');
  });
});
