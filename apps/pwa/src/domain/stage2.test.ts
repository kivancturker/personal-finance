import { describe, expect, it } from 'vitest';
import type {
  Account,
  BusinessEntry,
  Goal,
  Installment,
  Investment,
  MarketRate,
  WishlistItem,
} from '@budget-os/shared';
import {
  calculateAccountBalances,
  calculateBusinessPnL,
  calculateNetWorth,
  calculatePortfolioSummary,
  calculateTaksitSummary,
  calculateWishlistSummary,
  computeDefaultCooldownUntil,
  getEffectiveBuybackPrice,
} from './index';

const SPOT_RATE: MarketRate = {
  date: '2026-12-12',
  usd_try: 35.0,
  eur_try: 37.0,
  gold_gram_try: 3200,
  silver_gram_try: 40,
  rate_type: 'tcmb',
  updated_at: '',
};

const ZIRAAT_BUY_RATE: MarketRate = {
  ...SPOT_RATE,
  rate_type: 'ziraat_buy',
};

describe('Stage 2 — Investments, Ziraat Spread & Break-Even', () => {
  it('applies Ziraat spread when rate_type != ziraat_buy and skips spread for ziraat_buy', () => {
    expect(getEffectiveBuybackPrice('gold_gram', SPOT_RATE, 2.0)).toBeCloseTo(3136, 2);
    expect(getEffectiveBuybackPrice('gold_gram', ZIRAAT_BUY_RATE, 2.0)).toBeCloseTo(3200, 2);
  });

  it('computes break-even (principal + commission) and nominal net P&L accurately', () => {
    const txs: Investment[] = [
      {
        id: 'inv1',
        date: '2026-12-06',
        asset: 'gold_gram',
        action: 'buy',
        quantity: 5,
        unit_price: 3000,
        commission_fee: 100,
        total_paid: 15100,
        bank: 'Ziraat Bank',
        is_private: false,
        updated_at: '',
      },
    ];

    const summary = calculatePortfolioSummary(txs, SPOT_RATE, 2.0);
    expect(summary.positions).toHaveLength(1);
    const gold = summary.positions[0];
    // BreakEven = 15100 / 5 = 3020
    expect(gold.breakEvenUnitPrice).toBeCloseTo(3020, 2);
    // Buyback = 3200 * 0.98 = 3136 -> MarketValue = 5 * 3136 = 15680
    expect(gold.currentMarketValue).toBeCloseTo(15680, 2);
    // NominalPnL = 15680 - 15100 = +580
    expect(gold.nominalPnL).toBeCloseTo(580, 2);
  });
});

describe('Stage 2 — Taksit Drop-Off & Net Worth (Excluding Pluxee)', () => {
  it('calculates remaining taksit liability, drop-off countdown, and excludes Pluxee from Net Worth', () => {
    const accounts: Account[] = [
      {
        id: 'a1',
        account_name: 'Ziraat Vadesiz (TRY)',
        bank_name: 'Ziraat Bank',
        account_type: 'cash',
        currency: 'TRY',
        starting_balance: 30000,
        counts_in_net_worth: true,
        statement_day: null,
        due_day: null,
        is_private: false,
        updated_at: '',
      },
      {
        id: 'a2',
        account_name: 'Ziraat Bankkart',
        bank_name: 'Ziraat Bank',
        account_type: 'credit_card',
        currency: 'TRY',
        starting_balance: -4000,
        counts_in_net_worth: true,
        statement_day: 15,
        due_day: 25,
        is_private: false,
        updated_at: '',
      },
      {
        id: 'a3',
        account_name: 'Pluxee',
        bank_name: 'Pluxee',
        account_type: 'meal_card',
        currency: 'TRY',
        starting_balance: 6000,
        counts_in_net_worth: false,
        statement_day: null,
        due_day: null,
        is_private: false,
        updated_at: '',
      },
    ];

    const installments: Installment[] = [
      {
        id: 't1',
        item_name: 'Headphones',
        provider: 'Ziraat Bankkart',
        total_amount: 6000,
        total_months: 3,
        monthly_amount: 2000,
        start_month: '2026-12',
        is_mandatory: false,
        reason: 'Impulse',
        is_private: false,
        updated_at: '',
      },
    ];

    const taksit = calculateTaksitSummary(installments, '2026-12');
    expect(taksit.monthlyBurden).toBe(2000);
    expect(taksit.totalRemainingLiability).toBe(6000);
    // Active in 2026-12, 2027-01, 2027-02 -> drops in 2027-03 (3 months from now)
    expect(taksit.nextDropOffMonth).toBe('2027-03');
    expect(taksit.nextDropOffAmount).toBe(2000);
    expect(taksit.monthsUntilNextDrop).toBe(3);

    const balances = calculateAccountBalances(accounts, [], []);
    const portfolio = calculatePortfolioSummary(
      [
        {
          id: 'inv1',
          date: '2026-12-06',
          asset: 'gold_gram',
          action: 'buy',
          quantity: 10,
          unit_price: 3000,
          commission_fee: 0,
          total_paid: 30000,
          bank: 'Ziraat Bank',
          is_private: false,
          updated_at: '',
        },
      ],
      ZIRAAT_BUY_RATE,
      0
    );

    const goals: Goal[] = [
      {
        id: 'g100',
        goal_type: 'wealth_milestone',
        name: 'Reach 100k',
        target_amount: 100000,
        target_tag: '',
        cycle_month: 'ALL',
        deadline: '',
        is_private: false,
        updated_at: '',
      },
    ];

    const nw = calculateNetWorth({
      accountBalances: balances,
      portfolio,
      taksit,
      goals,
      cycleMonth: '2026-12',
      latestRate: ZIRAAT_BUY_RATE,
    });

    // Cash (30k) + Inv (32k) - CardDebt (4k) - Taksit (6k) = 52k (Pluxee 6k excluded!)
    expect(nw.marketNetWorth).toBe(52000);
    expect(nw.milestoneProgressPct).toBe(52);
    expect(nw.netWorthInGoldGrams).toBeCloseTo(52000 / 3200, 2);
  });
});

describe('Stage 2 — Side-Business P&L & Want-to-Buy Decision Engine', () => {
  it('groups isolated project P&L cleanly', () => {
    const entries: BusinessEntry[] = [
      {
        id: 'b1',
        date: '2026-12-10',
        project: 'Steam Game',
        entry_type: 'cost',
        category: 'Platform Fee',
        amount: 100,
        currency: 'USD',
        try_amount: 3500,
        payment_method: 'Ziraat Bankkart',
        notes: 'Steam Direct fee',
        is_private: false,
        updated_at: '',
      },
      {
        id: 'b2',
        date: '2026-12-12',
        project: 'Steam Game',
        entry_type: 'income',
        category: 'Sales',
        amount: 200,
        currency: 'USD',
        try_amount: 7000,
        payment_method: 'Ziraat Vadesiz (TRY)',
        notes: 'First week payout',
        is_private: false,
        updated_at: '',
      },
    ];

    const pnl = calculateBusinessPnL(entries);
    expect(pnl.totalCostTry).toBe(3500);
    expect(pnl.totalIncomeTry).toBe(7000);
    expect(pnl.netProfitTry).toBe(3500);
    expect(pnl.projects[0].project).toBe('Steam Game');
  });

  it('classifies Project Priority, Buy Now, End-of-Cycle, Cooldown Waitlist & Skipped savings', () => {
    expect(computeDefaultCooldownUntil('personal', 2, '2026-12-12')).toBe('2026-12-14');
    expect(computeDefaultCooldownUntil('business', 1, '2026-12-12')).toBe('');

    const items: WishlistItem[] = [
      {
        id: 'w1',
        item_name: 'Steam Direct Fee',
        price: 100,
        currency: 'USD',
        scope: 'business',
        need_score: 5,
        want_score: 5,
        why_reason: 'Publish game',
        cooldown_until: '',
        status: 'watching',
        is_private: false,
        updated_at: '',
      },
      {
        id: 'w2',
        item_name: 'Ergonomic Chair',
        price: 5000,
        currency: 'TRY',
        scope: 'personal',
        need_score: 4,
        want_score: 3,
        why_reason: 'Back health',
        cooldown_until: '',
        status: 'watching',
        is_private: false,
        updated_at: '',
      },
      {
        id: 'w3',
        item_name: 'RGB Mechanical Keyboard',
        price: 4500,
        currency: 'TRY',
        scope: 'personal',
        need_score: 1,
        want_score: 5,
        why_reason: 'Looks cool',
        cooldown_until: '2026-12-15',
        status: 'watching',
        is_private: false,
        updated_at: '',
      },
      {
        id: 'w4',
        item_name: 'Impulse Sneakers',
        price: 3800,
        currency: 'TRY',
        scope: 'personal',
        need_score: 1,
        want_score: 4,
        why_reason: 'Sale email',
        cooldown_until: '',
        status: 'skipped',
        is_private: false,
        updated_at: '',
      },
    ];

    const summary = calculateWishlistSummary({
      items,
      latestRate: SPOT_RATE,
      remainingSafeToSpend: 10000,
      remainingUnnecessaryCap: 2500,
      monthlySurplusTry: 2000,
      todayIso: '2026-12-13',
    });

    expect(summary.moneySavedByWalkingAwayTry).toBe(3800);
    expect(summary.watching[0].timing).toBe('project_priority');

    const chair = summary.watching.find((w) => w.item.id === 'w2');
    expect(chair?.timing).toBe('buy_now');
    expect(chair?.priorityScore).toBe(11); // (4*2) + 3

    const kb = summary.watching.find((w) => w.item.id === 'w3');
    expect(kb?.timing).toBe('cooldown_waitlist');
    expect(kb?.cooldownActive).toBe(true);
    expect(kb?.monthsUntilAffordable).toBe(3); // ceil(4500 / 2000)
  });
});
