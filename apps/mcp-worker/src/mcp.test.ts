import { describe, expect, it } from 'vitest';
import type { BatchUpsertRequest, BootstrapPayload } from '@budget-os/shared';
import { handleMcpJsonRpc, isAuthorizedBearer } from './index';
import { applyPrivacyFirewall, buildRedactedPortfolioView } from './privacy';
import { executeMcpTool } from './tools';
import type { SheetGateway } from './types';

const NOW_ISO = '2026-12-13T10:00:00Z';

function makeMockBootstrap(overrides?: Partial<BootstrapPayload>): BootstrapPayload {
  return {
    Accounts: [
      {
        id: 'acc_cash',
        account_name: 'Ziraat Vadesiz (TRY)',
        bank_name: 'Ziraat Bank',
        account_type: 'cash',
        currency: 'TRY',
        starting_balance: 25000,
        counts_in_net_worth: true,
        statement_day: null,
        due_day: null,
        is_private: false,
        updated_at: NOW_ISO,
      },
      {
        id: 'acc_card',
        account_name: 'Ziraat Bankkart',
        bank_name: 'Ziraat Bank',
        account_type: 'credit_card',
        currency: 'TRY',
        starting_balance: -5000,
        counts_in_net_worth: true,
        statement_day: 15,
        due_day: 25,
        is_private: false,
        monthly_interest_rate_pct: 4.25,
        unpaid_statement_balance: 5000,
        updated_at: NOW_ISO,
      },
      {
        id: 'acc_pluxee',
        account_name: 'Pluxee',
        bank_name: 'Pluxee',
        account_type: 'meal_card',
        currency: 'TRY',
        starting_balance: 4000,
        counts_in_net_worth: false,
        statement_day: null,
        due_day: null,
        is_private: false,
        updated_at: NOW_ISO,
      },
      {
        id: 'acc_pocket',
        account_name: 'Cash on Me',
        bank_name: 'Wallet',
        account_type: 'physical_cash',
        currency: 'TRY',
        starting_balance: 1200,
        counts_in_net_worth: true,
        statement_day: null,
        due_day: null,
        is_private: false,
        updated_at: NOW_ISO,
      },
      {
        id: 'acc_secret',
        account_name: 'Secret Stash',
        bank_name: 'Private',
        account_type: 'cash',
        currency: 'TRY',
        starting_balance: 999999,
        counts_in_net_worth: true,
        statement_day: null,
        due_day: null,
        is_private: true,
        updated_at: NOW_ISO,
      },
    ],
    Income: [
      {
        id: 'inc_salary',
        date: '2026-12-05',
        expected_day: 5,
        type: 'salary',
        target_account: 'Ziraat Vadesiz (TRY)',
        amount: 65000,
        is_recurring: true,
        notes: 'December salary',
        is_private: true,
        updated_at: NOW_ISO,
      },
    ],
    Recurring: [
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
        updated_at: NOW_ISO,
      },
      {
        id: 'rec_netflix',
        name: 'Netflix',
        category: 'subscription',
        amount: 300,
        currency: 'TRY',
        billing_cycle: 'monthly',
        billing_day: 18,
        payment_method: 'Ziraat Bankkart',
        is_mandatory: false,
        status: 'active',
        is_private: false,
        updated_at: NOW_ISO,
      },
      {
        id: 'rec_private_sub',
        name: 'Private Therapy',
        category: 'subscription',
        amount: 2500,
        currency: 'TRY',
        billing_cycle: 'monthly',
        billing_day: 16,
        payment_method: 'Ziraat Bankkart',
        is_mandatory: true,
        status: 'active',
        is_private: true,
        updated_at: NOW_ISO,
      },
    ],
    Expenses: [
      {
        id: 'exp_1',
        date: '2026-12-10',
        amount: 400,
        quantity: 1,
        entry_kind: 'expense',
        payment_method: 'Ziraat Bankkart',
        target_account: '',
        tags: 'delivery, dining',
        is_mandatory: false,
        reason: 'Too tired to cook',
        notes: 'Burger',
        merchant: 'GetirYemek',
        is_private: false,
        updated_at: NOW_ISO,
      },
      {
        id: 'exp_pluxee',
        date: '2026-12-11',
        amount: 600,
        quantity: 1,
        entry_kind: 'expense',
        payment_method: 'Pluxee',
        target_account: '',
        tags: 'groceries',
        is_mandatory: true,
        reason: 'Essentials',
        notes: 'Market',
        merchant: 'Migros',
        is_private: false,
        updated_at: NOW_ISO,
      },
      {
        id: 'exp_private',
        date: '2026-12-12',
        amount: 7777,
        quantity: 1,
        entry_kind: 'expense',
        payment_method: 'Ziraat Bankkart',
        target_account: '',
        tags: 'secret_tag',
        is_mandatory: false,
        reason: 'Secret reason',
        notes: 'Do not leak',
        is_private: true,
        updated_at: NOW_ISO,
      },
    ],
    Installments: [
      {
        id: 'inst_1',
        item_name: 'Headphones',
        provider: 'Ziraat Bankkart',
        total_amount: 6000,
        total_months: 3,
        monthly_amount: 2000,
        start_month: '2026-12',
        is_mandatory: false,
        reason: 'Impulse',
        is_private: false,
        updated_at: NOW_ISO,
      },
    ],
    Business: [
      {
        id: 'biz_1',
        date: '2026-12-10',
        project: 'Steam Game',
        entry_type: 'cost',
        category: 'Platform Fee',
        amount: 100,
        currency: 'USD',
        try_amount: 3510,
        payment_method: 'Ziraat Bankkart',
        notes: 'Steam Direct',
        is_private: false,
        updated_at: NOW_ISO,
      },
    ],
    Investments: [
      {
        id: 'inv_gold',
        date: '2026-11-05',
        asset: 'gold_gram',
        action: 'buy',
        quantity: 10,
        unit_price: 3000,
        commission_fee: 0,
        total_paid: 30000,
        bank: 'Ziraat Bank',
        is_private: false,
        updated_at: NOW_ISO,
      },
    ],
    Goals: [
      {
        id: 'g_100k',
        goal_type: 'wealth_milestone',
        name: '100k',
        target_amount: 100000,
        target_tag: '',
        cycle_month: 'ALL',
        deadline: '',
        is_private: false,
        updated_at: NOW_ISO,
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
        updated_at: NOW_ISO,
      },
      {
        id: 'g_save',
        goal_type: 'monthly_savings',
        name: 'Savings',
        target_amount: 15000,
        target_tag: '',
        cycle_month: 'ALL',
        deadline: '',
        is_private: false,
        updated_at: NOW_ISO,
      },
    ],
    Wishlist: [],
    Market_Rates: [
      {
        date: '2026-12-13',
        usd_try: 35.1,
        eur_try: 37.2,
        gold_gram_try: 3300,
        silver_gram_try: 38,
        rate_type: 'ziraat_buy',
        updated_at: NOW_ISO,
      },
    ],
    Inflation: [],
    Config: {
      cycle_start_day: 5,
      ziraat_spread_pct: 1.8,
      AI_Visibility: {
        share_salary: false,
        share_accounts_and_balances: false,
        share_credit_cards: false,
        share_investments: 'PERCENT_ONLY',
        share_business: true,
        share_receipts: false,
        include_private_rows: false,
      },
    },
    ...overrides,
  };
}

function makeGateway(
  bootstrap: BootstrapPayload,
  capturedMutations: BatchUpsertRequest[] = []
): SheetGateway {
  return {
    async fetchBootstrap() {
      return bootstrap;
    },
    async pushMutations(req) {
      capturedMutations.push(req);
      return {
        ok: true,
        synced_ids: req.mutations.map((m) => m.mutation_id),
      };
    },
  };
}

describe('AI Privacy Firewall (Spec §6.1 + §9.10)', () => {
  it('drops all is_private=true rows by default and enforces AI_Visibility flags', () => {
    const raw = makeMockBootstrap({
      Config: {
        cycle_start_day: 5,
        AI_Visibility: {
          share_salary: false,
          share_investments: 'NONE',
          share_business: false,
          include_private_rows: false,
        },
      },
    });
    const safe = applyPrivacyFirewall(raw);

    expect(safe.accounts.some((a) => a.id === 'acc_secret')).toBe(false);
    expect(safe.expenses.some((e) => e.id === 'exp_private')).toBe(false);
    expect(safe.recurring.some((r) => r.id === 'rec_private_sub')).toBe(false);
    expect(safe.income).toHaveLength(0);
    expect(safe.business).toHaveLength(0);
    expect(safe.investments).toHaveLength(0);
  });

  it('includes private rows ONLY when user explicitly permits include_private_rows=true', () => {
    const raw = makeMockBootstrap({
      Config: {
        cycle_start_day: 5,
        AI_Visibility: {
          share_salary: true,
          share_accounts_and_balances: true,
          share_credit_cards: true,
          share_investments: 'FULL',
          share_business: true,
          share_receipts: true,
          include_private_rows: true,
        },
      },
    });
    const safe = applyPrivacyFirewall(raw);

    expect(safe.accounts.some((a) => a.id === 'acc_secret')).toBe(true);
    expect(safe.expenses.some((e) => e.id === 'exp_private')).toBe(true);
    expect(safe.income).toHaveLength(1);
  });

  it('redacts raw TRY balances and quantities when share_investments is PERCENT_ONLY', () => {
    const raw = makeMockBootstrap();
    const view = buildRedactedPortfolioView(
      raw.Investments,
      'PERCENT_ONLY',
      raw.Market_Rates[0],
      1.8
    );
    expect(view.visibility).toBe('PERCENT_ONLY');
    const serialized = JSON.stringify(view);
    expect(serialized).not.toContain('30000');
    expect(serialized).not.toContain('33000');
    expect(serialized).not.toContain('quantity');
    if (view.visibility === 'PERCENT_ONLY') {
      expect(view.allocations[0].allocation_pct).toBe(100);
      expect(view.portfolio_nominal_roi_pct).toBe(10);
    }
  });
});

describe('MCP Tools & V2 Expansion (Spec §6.2 + §9.10)', () => {
  const fixedNow = new Date('2026-12-13T10:00:00Z');

  it('get_spending_breakdown excludes private rows and calculates Pluxee efficiency', async () => {
    const res = await executeMcpTool(
      'get_spending_breakdown',
      {},
      makeGateway(makeMockBootstrap()),
      fixedNow
    );
    const json = JSON.stringify(res);
    expect(json).not.toContain('secret_tag');
    expect(json).not.toContain('7777');
    expect((res.totals_try as { unnecessary_variable: number }).unnecessary_variable).toBe(400);
    expect((res.totals_try as { unnecessary_subscriptions: number }).unnecessary_subscriptions).toBe(
      300
    );
    expect((res.pluxee as { efficiency_pct: number }).efficiency_pct).toBe(100);
  });

  it('get_goal_progress hides raw salary when share_salary=false and redacts investment TRY amounts', async () => {
    const res = await executeMcpTool(
      'get_goal_progress',
      {},
      makeGateway(makeMockBootstrap()),
      fixedNow
    );
    const serialized = JSON.stringify(res);
    expect(serialized).not.toContain('65000');
    expect(serialized).not.toContain('30000');
    expect(res.salary_visibility).toBe('REDACTED_PERCENT_ONLY');
    expect(res.salary_try).toBeUndefined();
    expect(res.daily_pacing_status).toBe('ahead_of_pace');
  });

  it('get_subscriptions lists active non-private subs and 7-day renewals', async () => {
    const res = await executeMcpTool(
      'get_subscriptions',
      {},
      makeGateway(makeMockBootstrap()),
      fixedNow
    );
    expect(res.active_count).toBe(1);
    expect(res.total_annualized_try).toBe(3600);
    expect((res.renewing_next_7_days as unknown[]).length).toBe(1);
  });

  it('get_taksit_forecast computes active burden and exact drop-off month', async () => {
    const res = await executeMcpTool(
      'get_taksit_forecast',
      {},
      makeGateway(makeMockBootstrap()),
      fixedNow
    );
    expect(res.monthly_burden_try).toBe(2000);
    expect(res.next_drop_off_month).toBe('2027-03');
    expect(res.next_drop_off_savings_try).toBe(2000);
  });

  it('gates get_accounts_and_balances, get_credit_cards, and get_receipts behind AI_Visibility and returns full data when enabled', async () => {
    // Restricted by default
    const deniedAcc = await executeMcpTool(
      'get_accounts_and_balances',
      {},
      makeGateway(makeMockBootstrap()),
      fixedNow
    );
    expect(deniedAcc.visibility).toBe('REDACTED');

    const deniedCards = await executeMcpTool(
      'get_credit_cards',
      {},
      makeGateway(makeMockBootstrap()),
      fixedNow
    );
    expect(deniedCards.visibility).toBe('REDACTED');

    const deniedReceipts = await executeMcpTool(
      'get_receipts',
      {},
      makeGateway(makeMockBootstrap()),
      fixedNow
    );
    expect(deniedReceipts.visibility).toBe('REDACTED');

    // Permitted when enabled
    const fullBootstrap = makeMockBootstrap({
      Config: {
        cycle_start_day: 5,
        AI_Visibility: {
          share_salary: true,
          share_accounts_and_balances: true,
          share_credit_cards: true,
          share_investments: 'FULL',
          share_business: true,
          share_receipts: true,
          include_private_rows: false,
        },
      },
    });

    const accRes = await executeMcpTool(
      'get_accounts_and_balances',
      {},
      makeGateway(fullBootstrap),
      fixedNow
    );
    expect(accRes.pocket_cash_try).toBe(1200);

    const cardRes = await executeMcpTool(
      'get_credit_cards',
      {},
      makeGateway(fullBootstrap),
      fixedNow
    );
    const cards = cardRes.cards as Array<{
      account_name: string;
      effective_interest_rate_pct: number;
      estimated_monthly_interest_try: number;
    }>;
    expect(cards).toHaveLength(1);
    expect(cards[0].effective_interest_rate_pct).toBeCloseTo(5.525, 3);
    expect(cards[0].estimated_monthly_interest_try).toBeCloseTo(276.25, 2);

    const recRes = await executeMcpTool(
      'get_receipts',
      { merchant: 'Migros' },
      makeGateway(fullBootstrap),
      fixedNow
    );
    expect(recRes.count).toBe(1);
  });

  it('stamps AI provenance on log_expense, save_market_data, update_credit_card_interest, and save_bank_metal_quotes', async () => {
    const captured: BatchUpsertRequest[] = [];
    const gw = makeGateway(makeMockBootstrap(), captured);

    const expRes = await executeMcpTool(
      'log_expense',
      {
        amount: 120,
        tags: ['coffee'],
        is_mandatory: false,
        reason: 'Boredom',
        payment_method: 'Pluxee',
        merchant: 'Starbucks',
        quantity: 1,
      },
      gw,
      fixedNow
    );
    expect(expRes.ok).toBe(true);
    expect(captured[0].mutations[0].payload.created_by).toBe('ai');
    expect(captured[0].mutations[0].payload.updated_by).toBe('ai');

    const marketRes = await executeMcpTool(
      'save_market_data',
      {
        inflation_rows: [
          {
            month: '2026-11',
            source: 'TUIK',
            monthly_pct: 2.88,
            source_url: 'https://data.tuik.gov.tr/',
            credibility_note: 'Official TÜİK release',
          },
        ],
        market_rates_row: {
          usd_try: 35.2,
          eur_try: 37.4,
          gold_gram_try: 3320,
          silver_gram_try: 38.5,
          rate_type: 'tcmb',
        },
      },
      gw,
      fixedNow
    );
    expect(marketRes.ok).toBe(true);
    expect(captured[1].mutations).toHaveLength(2);

    const cardUpdate = await executeMcpTool(
      'update_credit_card_interest',
      {
        account_name: 'Ziraat Bankkart',
        monthly_interest_rate_pct: 4.5,
        source_note: 'TCMB Dec 2026 cap',
      },
      gw,
      fixedNow
    );
    expect(cardUpdate.ok).toBe(true);
    expect(cardUpdate.updated_by).toBe('ai');
    expect(captured[2].mutations[0].tab).toBe('Accounts');
    expect(captured[2].mutations[0].payload.updated_by).toBe('ai');

    const metalQuote = await executeMcpTool(
      'save_bank_metal_quotes',
      {
        bank_name: 'DenizBank',
        gold_buy_try: 3280,
        gold_sell_try: 3360,
        platinum_buy_try: 1120,
        source_note: 'DenizBank live rate',
      },
      gw,
      fixedNow
    );
    expect(metalQuote.ok).toBe(true);
    expect(captured[3].mutations[0].tab).toBe('Config');
    expect(captured[3].mutations[0].payload.key).toBe('bank_metal_quotes');

    const customStock = await executeMcpTool(
      'save_custom_investment_asset',
      {
        label: 'Türk Hava Yolları',
        symbol: 'THYAO',
        category: 'stock',
        currency: 'TRY',
        current_price: 315.5,
        source_note: 'BIST close',
      },
      gw,
      fixedNow
    );
    expect(customStock.ok).toBe(true);
    expect(customStock.created_by).toBe('ai');
    expect(captured[4].mutations[0].tab).toBe('Config');
    expect(captured[4].mutations[0].payload.key).toBe('custom_investment_assets');

    const invLog = await executeMcpTool(
      'log_investment',
      {
        asset: 'stock_thyao',
        action: 'buy',
        quantity: 10,
        unit_price: 310,
        commission_fee: 15,
        account_name: 'Midas Borsa',
        bank: 'Midas',
        asset_label: 'Türk Hava Yolları',
        asset_category: 'stock',
      },
      gw,
      fixedNow
    );
    expect(invLog.ok).toBe(true);
    expect(invLog.total_paid_try).toBe(3115);
    expect(captured[5].mutations[0].tab).toBe('Investments');
    expect(captured[5].mutations[0].payload.created_by).toBe('ai');
  });

  it('handles Bearer auth and JSON-RPC initialize + tools/list', async () => {
    expect(isAuthorizedBearer('Bearer top-secret', 'top-secret')).toBe(true);
    expect(isAuthorizedBearer('Bearer wrong', 'top-secret')).toBe(false);
    expect(isAuthorizedBearer(null, 'top-secret')).toBe(false);

    const gw = makeGateway(makeMockBootstrap());
    const initRes = await handleMcpJsonRpc({ id: 1, method: 'initialize' }, gw);
    expect(initRes.status).toBe(200);
    const listRes = await handleMcpJsonRpc({ id: 2, method: 'tools/list' }, gw);
    const listBody = (await listRes.json()) as { result: { tools: Array<{ name: string }> } };
    expect(listBody.result.tools.map((t) => t.name)).toEqual([
      'get_spending_breakdown',
      'get_goal_progress',
      'get_subscriptions',
      'get_taksit_forecast',
      'get_accounts_and_balances',
      'get_credit_cards',
      'get_investments',
      'get_receipts',
      'log_expense',
      'save_market_data',
      'update_credit_card_interest',
      'save_bank_metal_quotes',
      'save_custom_investment_asset',
      'log_investment',
    ]);
  });
});
