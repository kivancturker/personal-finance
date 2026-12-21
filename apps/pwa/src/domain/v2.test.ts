import { describe, expect, it } from 'vitest';
import type {
  Account,
  BankMetalQuote,
  Expense,
  Goal,
  Income,
  Installment,
  Investment,
  MarketRate,
} from '@budget-os/shared';
import {
  calculateAccountBalances,
  calculateCardRevolvingInterest,
  calculateCardStatementForecasts,
  calculateNetWorth,
  calculatePortfolioSummary,
  calculateSafeToSpend,
  calculateTaksitSummary,
  calculateUnnecessaryMetrics,
  getPaydayCycle,
} from './index';

const RATE: MarketRate = {
  date: '2026-12-20',
  usd_try: 35.0,
  eur_try: 37.0,
  gold_gram_try: 3200,
  silver_gram_try: 40,
  rate_type: 'tcmb',
  updated_at: '',
};

describe('V2 — Historical Anchors, Physical Cash & EFT/FAST Transfer Fees', () => {
  const accounts: Account[] = [
    {
      id: 'acc_ziraat',
      account_name: 'Ziraat Vadesiz',
      bank_name: 'Ziraat Bank',
      account_type: 'cash',
      currency: 'TRY',
      starting_balance: 20000,
      counts_in_net_worth: true,
      statement_day: null,
      due_day: null,
      is_private: false,
      updated_at: '',
      status: 'active',
      balance_as_of_date: '2026-12-10',
    },
    {
      id: 'acc_deniz',
      account_name: 'DenizBank Cash',
      bank_name: 'DenizBank',
      account_type: 'cash',
      currency: 'TRY',
      starting_balance: 10000,
      counts_in_net_worth: true,
      statement_day: null,
      due_day: null,
      is_private: false,
      updated_at: '',
      status: 'active',
      balance_as_of_date: '2026-12-10',
    },
    {
      id: 'acc_pocket',
      account_name: 'Cash on Me',
      bank_name: 'Wallet',
      account_type: 'physical_cash',
      currency: 'TRY',
      starting_balance: 1500,
      counts_in_net_worth: true,
      statement_day: null,
      due_day: null,
      is_private: false,
      updated_at: '',
      status: 'active',
      balance_as_of_date: '2026-12-10',
    },
  ];

  it('ignores historical expenses before balance_as_of_date or affects_balance=false and deducts EFT/FAST fees', () => {
    const expenses: Expense[] = [
      // Before balance_as_of_date -> MUST NOT alter balance
      {
        id: 'hist_1',
        date: '2026-12-08',
        amount: 4000,
        quantity: 1,
        entry_kind: 'expense',
        payment_method: 'Ziraat Vadesiz',
        target_account: '',
        tags: 'groceries',
        is_mandatory: true,
        reason: 'Essentials',
        notes: 'Historical supermarket',
        is_private: false,
        updated_at: '',
      },
      // Same-cycle but explicitly marked affects_balance: false -> MUST NOT alter balance
      {
        id: 'hist_2',
        date: '2026-12-12',
        amount: 2500,
        quantity: 1,
        entry_kind: 'expense',
        payment_method: 'Ziraat Vadesiz',
        target_account: '',
        tags: 'home',
        is_mandatory: true,
        reason: 'Essentials',
        notes: 'Already included in starting balance',
        is_private: false,
        updated_at: '',
        affects_balance: false,
      },
      // Own-account FAST transfer with 6.39 TRY fee (Ziraat -> DenizBank)
      {
        id: 'tr_1',
        date: '2026-12-12',
        amount: 5000,
        quantity: 1,
        entry_kind: 'transfer',
        payment_method: 'Ziraat Vadesiz',
        target_account: 'DenizBank Cash',
        tags: 'transfer',
        is_mandatory: true,
        reason: 'Bills',
        notes: 'Own account FAST',
        is_private: false,
        updated_at: '',
        transfer_channel: 'FAST',
        transfer_fee: 6.39,
      },
      // Outgoing FAST to Sister with 6.39 TRY fee
      {
        id: 'eft_1',
        date: '2026-12-14',
        amount: 1000,
        quantity: 1,
        entry_kind: 'expense',
        payment_method: 'DenizBank Cash',
        target_account: '',
        tags: 'transfer',
        is_mandatory: true,
        reason: 'Family',
        notes: 'Monthly support',
        is_private: false,
        updated_at: '',
        merchant: 'Sister',
        recipient_bank: 'Garanti BBVA',
        transfer_channel: 'FAST',
        transfer_fee: 6.39,
      },
      // Physical cash payment from pocket wallet
      {
        id: 'cash_1',
        date: '2026-12-15',
        amount: 250,
        quantity: 1,
        entry_kind: 'expense',
        payment_method: 'Cash on Me',
        target_account: '',
        tags: 'dining',
        is_mandatory: false,
        reason: 'Convenience',
        notes: 'Street food',
        is_private: false,
        updated_at: '',
      },
    ];

    const balances = calculateAccountBalances(accounts, [], expenses);
    const byName = Object.fromEntries(
      balances.map((b) => [b.account.account_name, b.calculatedBalance])
    );

    // Ziraat: 20000 - 5000 - 6.39 = 14993.61 (historical 4000 and 2500 ignored)
    expect(byName['Ziraat Vadesiz']).toBeCloseTo(14993.61, 2);
    // DenizBank: 10000 + 5000 - 1000 - 6.39 = 13993.61
    expect(byName['DenizBank Cash']).toBeCloseTo(13993.61, 2);
    // Cash on Me: 1500 - 250 = 1250
    expect(byName['Cash on Me']).toBe(1250);

    const nw = calculateNetWorth({
      accountBalances: balances,
      portfolio: calculatePortfolioSummary([], RATE),
      taksit: calculateTaksitSummary([], '2026-12'),
      goals: [],
      cycleMonth: '2026-12',
      latestRate: RATE,
    });
    expect(nw.physicalCashBalance).toBe(1250);
    expect(nw.cashBalances).toBeCloseTo(14993.61 + 13993.61 + 1250, 2);
  });
});

describe('V2 — Variable Salary Adjustments & Mixed Receipt Splitting', () => {
  const cycle = getPaydayCycle('2026-12-20', 5);
  const accounts: Account[] = [
    {
      id: 'acc_main',
      account_name: 'Ziraat Vadesiz',
      bank_name: 'Ziraat Bank',
      account_type: 'cash',
      currency: 'TRY',
      starting_balance: 10000,
      counts_in_net_worth: true,
      statement_day: null,
      due_day: null,
      is_private: false,
      updated_at: '',
      balance_as_of_date: '2026-12-05',
    },
  ];
  const goals: Goal[] = [
    {
      id: 'g_save',
      goal_type: 'monthly_savings',
      name: 'Monthly Savings',
      target_amount: 10000,
      target_tag: '',
      cycle_month: 'ALL',
      deadline: '',
      is_private: false,
      updated_at: '',
    },
    {
      id: 'g_cap',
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

  it('applies overtime toggle (counts_in_safe_to_spend) and vacation salary_deduction accurately', () => {
    const income: Income[] = [
      {
        id: 'sal',
        date: '2026-12-05',
        expected_day: 5,
        type: 'salary',
        target_account: 'Ziraat Vadesiz',
        amount: 60000,
        is_recurring: true,
        notes: 'Base salary',
        is_private: true,
        updated_at: '',
      },
      {
        id: 'ot_wealth',
        date: '2026-12-10',
        expected_day: 10,
        type: 'overtime',
        target_account: 'Ziraat Vadesiz',
        amount: 4000,
        is_recurring: false,
        notes: 'Weekend overtime -> wealth',
        is_private: false,
        updated_at: '',
        counts_in_safe_to_spend: false,
      },
      {
        id: 'ot_budget',
        date: '2026-12-12',
        expected_day: 12,
        type: 'overtime',
        target_account: 'Ziraat Vadesiz',
        amount: 3000,
        is_recurring: false,
        notes: 'Holiday shift -> budget',
        is_private: false,
        updated_at: '',
        counts_in_safe_to_spend: true,
      },
      {
        id: 'vac_cut',
        date: '2026-12-15',
        expected_day: 15,
        type: 'salary_deduction',
        target_account: 'Ziraat Vadesiz',
        amount: 2000,
        is_recurring: false,
        notes: 'Unpaid leave 1 day',
        is_private: false,
        updated_at: '',
        affects_balance: true,
      },
    ];

    const sts = calculateSafeToSpend({
      income,
      recurring: [],
      expenses: [],
      installments: [],
      accounts,
      goals,
      cycle,
      todayIso: '2026-12-20',
      latestRate: RATE,
    });

    // 60000 + 3000 (budget overtime) - 2000 (deduction) = 61000
    expect(sts.baseSalary).toBe(60000);
    expect(sts.overtimeIncludedInBudget).toBe(3000);
    expect(sts.salaryDeductions).toBe(2000);
    expect(sts.fixedSalary).toBe(61000);
    expect(sts.safeToSpendMonthly).toBe(51000);

    // Balance: 10000 + 60000 + 4000 + 3000 - 2000 = 75000
    const bal = calculateAccountBalances(accounts, income, [])[0].calculatedBalance;
    expect(bal).toBe(75000);
  });

  it('splits mixed supermarket receipt line items between Mandatory and Unnecessary', () => {
    const expenses: Expense[] = [
      {
        id: 'rec_migros',
        date: '2026-12-18',
        amount: 1000,
        quantity: 1,
        entry_kind: 'expense',
        payment_method: 'Ziraat Vadesiz',
        target_account: '',
        tags: 'groceries',
        is_mandatory: true,
        reason: 'Essentials',
        notes: 'Weekly market run',
        is_private: false,
        updated_at: '',
        merchant: 'Migros',
        receipt_items: [
          {
            id: 'i1',
            name: 'Eggs & Chicken',
            qty: 1,
            unit_price: 750,
            line_total: 750,
            is_mandatory: true,
            reason: 'Essentials',
            tag: 'groceries',
          },
          {
            id: 'i2',
            name: 'Chips & Chocolate',
            qty: 1,
            unit_price: 250,
            line_total: 250,
            is_mandatory: false,
            reason: 'Impulse',
            tag: 'snacks',
          },
        ],
      },
    ];

    const unnec = calculateUnnecessaryMetrics({
      expenses,
      recurring: [],
      accounts,
      goals,
      cycle,
      latestRate: RATE,
    });

    expect(unnec.variableCashCardUnnecessary).toBe(250);
    expect(unnec.topReasons[0]).toEqual({ reason: 'Impulse', amount: 250, count: 1 });
  });
});

describe('V2 — Card Revolving Interest (KKDF/BSMV ×1.30), Buy/Sell Commissions & Per-Bank Metal Quotes', () => {
  it('computes Türkiye revolving interest with 1.30 tax multiplier and excludes closed cards from forecasts', () => {
    const interest = calculateCardRevolvingInterest(10000, 4.25);
    expect(interest.nominalMonthlyInterest).toBe(425);
    expect(interest.effectiveMonthlyInterest).toBe(552.5); // 425 * 1.30
    expect(interest.effectiveRatePct).toBeCloseTo(5.525, 3);

    const accounts: Account[] = [
      {
        id: 'card_active',
        account_name: 'Ziraat Bankkart',
        bank_name: 'Ziraat Bank',
        account_type: 'credit_card',
        currency: 'TRY',
        starting_balance: -10000,
        counts_in_net_worth: true,
        statement_day: 15,
        due_day: 25,
        is_private: false,
        updated_at: '',
        status: 'active',
        monthly_interest_rate_pct: 4.25,
        unpaid_statement_balance: 10000,
      },
      {
        id: 'card_closed',
        account_name: 'Old Bonus Card',
        bank_name: 'Garanti',
        account_type: 'credit_card',
        currency: 'TRY',
        starting_balance: 0,
        counts_in_net_worth: true,
        statement_day: 10,
        due_day: 20,
        is_private: false,
        updated_at: '',
        status: 'closed',
      },
    ];

    const installments: Installment[] = [
      {
        id: 't_card',
        item_name: 'Monitor',
        provider: 'Ziraat Bankkart',
        total_amount: 9000,
        total_months: 3,
        monthly_amount: 3000,
        start_month: '2026-12',
        is_mandatory: true,
        reason: 'Work',
        is_private: false,
        updated_at: '',
      },
    ];

    const forecasts = calculateCardStatementForecasts({
      accountBalances: calculateAccountBalances(accounts, [], []),
      expenses: [],
      recurring: [],
      installments,
      currentCycleMonth: '2026-12',
      todayIso: '2026-12-20',
      latestRate: RATE,
    });

    expect(forecasts).toHaveLength(1);
    expect(forecasts[0].account.id).toBe('card_active');
    expect(forecasts[0].effectiveMonthlyInterest).toBe(552.5);
    expect(forecasts[0].activeTaksitOnCardMonthly).toBe(3000);
    expect(forecasts[0].remainingFutureTaksitOnCard).toBe(9000);
    expect(forecasts[0].forecastedStatementTotal).toBe(10552.5);
  });

  it('computes buy/sell commissions, realized vs unrealized P&L, and per-bank metal quotes', () => {
    const txs: Investment[] = [
      {
        id: 'buy_1',
        date: '2026-11-01',
        asset: 'gold_gram',
        action: 'buy',
        quantity: 10,
        unit_price: 3000,
        commission_fee: 100,
        total_paid: 30100, // 3010/g break-even
        bank: 'DenizBank',
        is_private: false,
        updated_at: '',
      },
      {
        id: 'sell_1',
        date: '2026-12-01',
        asset: 'gold_gram',
        action: 'sell',
        quantity: 4,
        unit_price: 3300,
        commission_fee: 60,
        total_paid: 13140, // net proceeds = 13200 - 60 = 13140
        bank: 'DenizBank',
        is_private: false,
        updated_at: '',
      },
    ];

    const bankMetalQuotes: Record<string, BankMetalQuote> = {
      DenizBank: {
        bank_name: 'DenizBank',
        date: '2026-12-20',
        gold_buy_try: 3400,
        gold_sell_try: 3480,
      },
    };

    const summary = calculatePortfolioSummary(txs, RATE, 1.8, { bankMetalQuotes });

    // Sold 4g: cost basis = 4 * 3010 = 12040; net proceeds = 13200 - 60 = 13140 -> realized = +1100
    expect(summary.totalRealizedPnL).toBeCloseTo(1100, 2);
    expect(summary.realizedPnLByTxId['sell_1']).toBeCloseTo(1100, 2);
    expect(summary.totalCommissions).toBe(160);

    // Remaining 6g at DenizBank direct buyback 3400 -> market value = 20400; principal = 18060 -> unrealized = +2340
    expect(summary.positions).toHaveLength(1);
    const gold = summary.positions[0];
    expect(gold.quantity).toBe(6);
    expect(gold.effectiveBuybackUnitPrice).toBeCloseTo(3400, 2);
    expect(gold.currentMarketValue).toBeCloseTo(20400, 2);
    expect(gold.nominalPnL).toBeCloseTo(2340, 2);
    expect(gold.realizedPnL).toBeCloseTo(1100, 2);
  });

  it('values Darphane gold coins, platinum quotes, custom stocks, and per-investment-account totals', () => {
    const txs: Investment[] = [
      {
        id: 'inv_quarter',
        date: '2026-12-01',
        asset: 'gold_quarter',
        action: 'buy',
        quantity: 2,
        unit_price: 5200,
        commission_fee: 0,
        total_paid: 10400,
        bank: 'Ziraat Bank',
        account_name: 'Ziraat Altın',
        is_private: false,
        updated_at: '',
      },
      {
        id: 'inv_pt',
        date: '2026-12-05',
        asset: 'platinum_gram',
        action: 'buy',
        quantity: 5,
        unit_price: 1100,
        commission_fee: 50,
        total_paid: 5550,
        bank: 'DenizBank',
        account_name: 'DenizBank Kıymetli Maden',
        is_private: false,
        updated_at: '',
      },
      {
        id: 'inv_aapl',
        date: '2026-12-10',
        asset: 'stock_aapl',
        action: 'buy',
        quantity: 2,
        unit_price: 7000,
        commission_fee: 35,
        total_paid: 14035,
        bank: 'Midas',
        account_name: 'Midas Borsa',
        asset_label: 'Apple Inc.',
        asset_category: 'stock',
        is_private: false,
        updated_at: '',
      },
    ];

    const bankMetalQuotes: Record<string, BankMetalQuote> = {
      'Ziraat Bank': {
        bank_name: 'Ziraat Bank',
        date: '2026-12-20',
        gold_buy_try: 3400,
      },
      DenizBank: {
        bank_name: 'DenizBank',
        date: '2026-12-20',
        platinum_buy_try: 1200,
      },
    };

    const customAssets = [
      {
        id: 'stock_aapl',
        label: 'Apple Inc.',
        symbol: 'AAPL',
        category: 'stock' as const,
        currency: 'USD' as const,
        unit_label: 'share',
        current_price: 220, // 220 * 35.0 USD/TRY = 7700 TRY/share
        created_by: 'ai' as const,
        updated_by: 'ai' as const,
      },
    ];

    const summary = calculatePortfolioSummary(txs, RATE, 1.8, {
      bankMetalQuotes,
      customAssets,
    });

    // Çeyrek Altın: 2 coins * (3400 * 1.6065) = 10924.2
    const quarter = summary.positions.find((p) => p.asset === 'gold_quarter')!;
    expect(quarter.effectiveBuybackUnitPrice).toBeCloseTo(3400 * 1.6065, 2);
    expect(quarter.currentMarketValue).toBeCloseTo(2 * 3400 * 1.6065, 2);

    // Platinum: 5g * 1200 = 6000
    const pt = summary.positions.find((p) => p.asset === 'platinum_gram')!;
    expect(pt.currentMarketValue).toBeCloseTo(6000, 2);

    // AAPL: 2 shares * (220 USD * 35.0) = 15400
    const aapl = summary.positions.find((p) => p.asset === 'stock_aapl')!;
    expect(aapl.label).toBe('Apple Inc.');
    expect(aapl.symbol).toBe('AAPL');
    expect(aapl.currentMarketValue).toBeCloseTo(15400, 2);
    expect(aapl.nominalPnL).toBeCloseTo(1365, 2);

    // Per-investment-account breakdown (each account starts with 0 cash, gets value purely from holdings)
    expect(summary.byInvestmentAccount['Ziraat Altın'].marketValue).toBeCloseTo(
      2 * 3400 * 1.6065,
      2
    );
    expect(summary.byInvestmentAccount['DenizBank Kıymetli Maden'].marketValue).toBeCloseTo(
      6000,
      2
    );
    expect(summary.byInvestmentAccount['Midas Borsa'].marketValue).toBeCloseTo(15400, 2);
  });
});
