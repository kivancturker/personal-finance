import { DEFAULT_CONFIG } from '@budget-os/shared';
import type {
  Account,
  BusinessEntry,
  Expense,
  Goal,
  Income,
  InflationRow,
  Installment,
  Investment,
  MarketRate,
  Recurring,
  WishlistItem,
} from '@budget-os/shared';
import { addDaysIso, addMonthsToYearMonth, getPaydayCycle, toIsoDate } from '../domain/cycle';
import { db } from './database';

export async function ensureConfigSeeded(): Promise<void> {
  const existing = await db.config.count();
  if (existing > 0) return;

  const now = new Date().toISOString();
  const entries = Object.entries(DEFAULT_CONFIG).map(([key, value]) => ({
    key,
    value,
    updated_at: now,
  }));
  await db.config.bulkPut(entries);
}

/**
 * Seeds realistic Turkish starter data (Ziraat Bank, Pluxee, 5th payday, 15th rent)
 * on first launch so the user can immediately experience & test every Stage 1 feature offline.
 */
export async function seedInitialDemoDataIfEmpty(): Promise<boolean> {
  await ensureConfigSeeded();
  const initialized = await db.meta.get('initialized_v1');
  if (initialized) return false;

  const accountCount = await db.accounts.count();
  if (accountCount > 0) {
    await db.meta.put({ key: 'initialized_v1', value: 'true' });
    return false;
  }

  await loadSampleData();
  await db.meta.put({ key: 'initialized_v1', value: 'true' });
  return true;
}

export async function loadSampleData(): Promise<void> {
  const now = new Date().toISOString();
  const todayIso = toIsoDate(new Date());
  const cycle = getPaydayCycle(todayIso, DEFAULT_CONFIG.cycle_start_day);

  const accounts: Account[] = [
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
      updated_at: now,
    },
    {
      id: 'acc_ziraat_inv',
      account_name: 'Ziraat Altın/Gümüş',
      bank_name: 'Ziraat Bank',
      account_type: 'investment',
      currency: 'TRY',
      starting_balance: 0,
      counts_in_net_worth: true,
      statement_day: null,
      due_day: null,
      is_private: false,
      updated_at: now,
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
      updated_at: now,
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
      updated_at: now,
    },
  ];

  const income: Income[] = [
    {
      id: 'inc_salary_current',
      date: cycle.startDate,
      expected_day: 5,
      type: 'salary',
      target_account: 'Ziraat Vadesiz (TRY)',
      amount: 65000,
      is_recurring: true,
      notes: 'Monthly salary',
      is_private: true,
      updated_at: now,
    },
    {
      id: 'inc_pluxee_current',
      date: cycle.startDate,
      expected_day: 1,
      type: 'meal_allowance',
      target_account: 'Pluxee',
      amount: 6000,
      is_recurring: true,
      notes: 'Monthly Pluxee allowance',
      is_private: false,
      updated_at: now,
    },
  ];

  const recurring: Recurring[] = [
    {
      id: 'rec_rent',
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
      updated_at: now,
    },
    {
      id: 'rec_utilities',
      name: 'Internet & Bills',
      category: 'non_negotiable',
      amount: 1850,
      currency: 'TRY',
      billing_cycle: 'monthly',
      billing_day: 18,
      payment_method: 'Ziraat Vadesiz (TRY)',
      is_mandatory: true,
      status: 'active',
      is_private: false,
      updated_at: now,
    },
    {
      id: 'rec_ai_pro',
      name: 'AI Agent Pro',
      category: 'subscription',
      amount: 20,
      currency: 'USD',
      billing_cycle: 'monthly',
      billing_day: 17,
      payment_method: 'Ziraat Bankkart',
      is_mandatory: true,
      status: 'active',
      is_private: false,
      updated_at: now,
    },
    {
      id: 'rec_icloud',
      name: 'iCloud+',
      category: 'subscription',
      amount: 130,
      currency: 'TRY',
      billing_cycle: 'monthly',
      billing_day: 21,
      payment_method: 'Ziraat Bankkart',
      is_mandatory: true,
      status: 'active',
      is_private: false,
      updated_at: now,
    },
    {
      id: 'rec_netflix',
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
      updated_at: now,
    },
    {
      id: 'rec_prime',
      name: 'Amazon Prime',
      category: 'subscription',
      amount: 49,
      currency: 'TRY',
      billing_cycle: 'monthly',
      billing_day: 24,
      payment_method: 'Ziraat Bankkart',
      is_mandatory: false,
      status: 'active',
      is_private: false,
      updated_at: now,
    },
  ];

  const d1 = addDaysIso(todayIso, -2) >= cycle.startDate ? addDaysIso(todayIso, -2) : cycle.startDate;
  const d2 = addDaysIso(todayIso, -1) >= cycle.startDate ? addDaysIso(todayIso, -1) : cycle.startDate;

  const expenses: Expense[] = [
    {
      id: 'exp_sample_1',
      date: d1,
      amount: 160,
      quantity: 2,
      entry_kind: 'expense',
      payment_method: 'Ziraat Bankkart',
      target_account: '',
      tags: 'commute',
      is_mandatory: true,
      reason: 'Work',
      notes: '2x Go/Return Office',
      is_private: false,
      updated_at: now,
    },
    {
      id: 'exp_sample_2',
      date: d1,
      amount: 210,
      quantity: 6,
      entry_kind: 'expense',
      payment_method: 'Pluxee',
      target_account: '',
      tags: 'groceries, home',
      is_mandatory: true,
      reason: 'Essentials',
      notes: '6x 5L Water',
      is_private: false,
      updated_at: now,
    },
    {
      id: 'exp_sample_3',
      date: d2,
      amount: 420,
      quantity: 1,
      entry_kind: 'expense',
      payment_method: 'Ziraat Bankkart',
      target_account: '',
      tags: 'delivery, dining',
      is_mandatory: false,
      reason: 'Too tired to cook',
      notes: 'Late night burger delivery',
      is_private: false,
      updated_at: now,
    },
    {
      id: 'exp_sample_4',
      date: d2,
      amount: 185,
      quantity: 1,
      entry_kind: 'expense',
      payment_method: 'Pluxee',
      target_account: '',
      tags: 'coffee',
      is_mandatory: false,
      reason: 'Boredom',
      notes: 'Iced latte + pastry',
      is_private: false,
      updated_at: now,
    },
    {
      id: 'exp_sample_5',
      date: todayIso,
      amount: 640,
      quantity: 1,
      entry_kind: 'expense',
      payment_method: 'Pluxee',
      target_account: '',
      tags: 'groceries',
      is_mandatory: true,
      reason: 'Essentials',
      notes: 'Weekly market groceries',
      is_private: false,
      updated_at: now,
    },
  ];

  const goals: Goal[] = [
    {
      id: 'goal_100k',
      goal_type: 'wealth_milestone',
      name: 'Reach 100k TRY',
      target_amount: 100000,
      target_tag: '',
      cycle_month: 'ALL',
      deadline: '2027-06-05',
      is_private: false,
      updated_at: now,
    },
    {
      id: 'goal_unnecessary_cap',
      goal_type: 'unnecessary_cap',
      name: 'Monthly Unnecessary Cap',
      target_amount: 4000,
      target_tag: '',
      cycle_month: 'ALL',
      deadline: '',
      is_private: false,
      updated_at: now,
    },
    {
      id: 'goal_monthly_savings',
      goal_type: 'monthly_savings',
      name: 'Monthly Savings Target',
      target_amount: 15000,
      target_tag: '',
      cycle_month: 'ALL',
      deadline: '',
      is_private: false,
      updated_at: now,
    },
  ];

  const installments: Installment[] = [
    {
      id: 'inst_headphones',
      item_name: 'Noise-Canceling Headphones',
      provider: 'Ziraat Bankkart',
      total_amount: 12000,
      total_months: 6,
      monthly_amount: 2000,
      start_month: cycle.cycleMonth,
      is_mandatory: false,
      reason: 'Impulse',
      is_private: false,
      updated_at: now,
    },
  ];

  const investments: Investment[] = [
    {
      id: 'inv_gold_1',
      date: cycle.startDate,
      asset: 'gold_gram',
      action: 'buy',
      quantity: 5.5,
      unit_price: 3020,
      commission_fee: 48,
      total_paid: 16658,
      bank: 'Ziraat Bank',
      is_private: false,
      updated_at: now,
    },
    {
      id: 'inv_silver_1',
      date: cycle.startDate,
      asset: 'silver_gram',
      action: 'buy',
      quantity: 120,
      unit_price: 35.4,
      commission_fee: 18,
      total_paid: 4266,
      bank: 'Ziraat Bank',
      is_private: false,
      updated_at: now,
    },
  ];

  const business: BusinessEntry[] = [
    {
      id: 'biz_steam_fee',
      date: d1,
      project: 'Steam Game',
      entry_type: 'cost',
      category: 'Platform Fee',
      amount: 100,
      currency: 'USD',
      try_amount: 3510,
      payment_method: 'Ziraat Bankkart',
      notes: 'Steam Direct submission fee',
      is_private: false,
      updated_at: now,
    },
  ];

  const wishlist: WishlistItem[] = [
    {
      id: 'wish_steam_assets',
      item_name: '3D Sound Effects Pack',
      price: 49,
      currency: 'USD',
      scope: 'business',
      need_score: 4,
      want_score: 4,
      why_reason: 'Speeds up vertical slice demo for Steam page',
      cooldown_until: '',
      status: 'watching',
      is_private: false,
      updated_at: now,
    },
    {
      id: 'wish_keyboard',
      item_name: 'Custom Mechanical Keyboard',
      price: 4800,
      currency: 'TRY',
      scope: 'personal',
      need_score: 1,
      want_score: 5,
      why_reason: 'Current keyboard works fine, just looks nice',
      cooldown_until: addDaysIso(todayIso, 2),
      status: 'watching',
      is_private: false,
      updated_at: now,
    },
    {
      id: 'wish_skipped_watch',
      item_name: 'Flash-Sale Smartwatch',
      price: 6500,
      currency: 'TRY',
      scope: 'personal',
      need_score: 1,
      want_score: 4,
      why_reason: 'Walked away after 48h cooldown',
      cooldown_until: '',
      status: 'skipped',
      is_private: false,
      updated_at: now,
    },
  ];

  const marketRates: MarketRate[] = [
    {
      date: todayIso,
      usd_try: 35.1,
      eur_try: 37.2,
      gold_gram_try: 3120,
      silver_gram_try: 36.5,
      rate_type: 'tcmb',
      updated_at: now,
    },
  ];

  const currentYm = todayIso.slice(0, 7);
  const prevYm = addMonthsToYearMonth(currentYm, -1);
  const inflation: InflationRow[] = [
    {
      id: `${prevYm}_TUIK`,
      month: prevYm,
      source: 'TUIK',
      monthly_pct: 2.88,
      source_url: 'https://data.tuik.gov.tr/',
      credibility_note: 'Sample TÜİK monthly CPI',
      updated_at: now,
    },
    {
      id: `${prevYm}_ENAG`,
      month: prevYm,
      source: 'ENAG',
      monthly_pct: 4.95,
      source_url: 'https://enagrup.org/',
      credibility_note: 'Sample ENAG monthly CPI',
      updated_at: now,
    },
    {
      id: `${prevYm}_ITO`,
      month: prevYm,
      source: 'ITO',
      monthly_pct: 3.42,
      source_url: 'https://bilgibankasi.ito.org.tr/',
      credibility_note: 'Sample İTO Istanbul CPI',
      updated_at: now,
    },
  ];

  await db.transaction(
    'rw',
    [
      db.accounts,
      db.income,
      db.recurring,
      db.expenses,
      db.installments,
      db.investments,
      db.business,
      db.wishlist,
      db.goals,
      db.market_rates,
      db.inflation,
      db.config,
      db.meta,
    ],
    async () => {
      await db.accounts.clear();
      await db.income.clear();
      await db.recurring.clear();
      await db.expenses.clear();
      await db.installments.clear();
      await db.investments.clear();
      await db.business.clear();
      await db.wishlist.clear();
      await db.goals.clear();
      await db.market_rates.clear();
      await db.inflation.clear();

      await db.accounts.bulkPut(accounts);
      await db.income.bulkPut(income);
      await db.recurring.bulkPut(recurring);
      await db.expenses.bulkPut(expenses);
      await db.installments.bulkPut(installments);
      await db.investments.bulkPut(investments);
      await db.business.bulkPut(business);
      await db.wishlist.bulkPut(wishlist);
      await db.goals.bulkPut(goals);
      await db.market_rates.bulkPut(marketRates);
      await db.inflation.bulkPut(inflation);

      const configEntries = Object.entries(DEFAULT_CONFIG).map(([key, value]) => ({
        key,
        value,
        updated_at: now,
      }));
      await db.config.bulkPut(configEntries);
      await db.meta.put({ key: 'is_demo_data', value: 'true' });
    }
  );
}

export async function clearDemoFlag(): Promise<void> {
  await db.meta.delete('is_demo_data');
}

export async function clearAllLocalData(): Promise<void> {
  await db.transaction(
    'rw',
    [
      db.accounts,
      db.income,
      db.recurring,
      db.expenses,
      db.installments,
      db.business,
      db.investments,
      db.goals,
      db.wishlist,
      db.market_rates,
      db.inflation,
      db.sync_queue,
      db.meta,
    ],
    async () => {
      await db.accounts.clear();
      await db.income.clear();
      await db.recurring.clear();
      await db.expenses.clear();
      await db.installments.clear();
      await db.business.clear();
      await db.investments.clear();
      await db.goals.clear();
      await db.wishlist.clear();
      await db.market_rates.clear();
      await db.inflation.clear();
      await db.sync_queue.clear();
      await db.meta.delete('is_demo_data');
      await db.meta.put({ key: 'initialized_v1', value: 'true' });
    }
  );
}
