import {
  BUILT_IN_ASSET_MAP,
  DEFAULT_CONFIG,
  type AIVisibility,
  type AppConfig,
  type AssetPriceQuote,
  type BankMetalQuote,
  type BootstrapPayload,
  type CustomInvestmentAsset,
  type Investment,
  type InvestmentAsset,
  type MarketRate,
} from '@budget-os/shared';

export interface RedactedPortfolioPercentOnly {
  visibility: 'PERCENT_ONLY';
  allocations: Array<{
    asset: InvestmentAsset;
    allocation_pct: number;
    nominal_roi_pct: number;
  }>;
  portfolio_nominal_roi_pct: number;
}

export interface RedactedPortfolioFull {
  visibility: 'FULL';
  total_market_value_try: number;
  total_principal_paid_try: number;
  total_nominal_pnl_try: number;
  total_realized_pnl_try: number;
  total_commissions_try: number;
  portfolio_nominal_roi_pct: number;
  positions: Array<{
    asset: InvestmentAsset;
    bank: string;
    quantity: number;
    allocation_pct: number;
    market_value_try: number;
    nominal_pnl_try: number;
    realized_pnl_try: number;
    nominal_roi_pct: number;
  }>;
}

export type RedactedPortfolioView =
  | { visibility: 'NONE' }
  | RedactedPortfolioPercentOnly
  | RedactedPortfolioFull;

export interface ResolvedAIVisibility {
  share_salary: boolean;
  share_accounts_and_balances: boolean;
  share_credit_cards: boolean;
  share_investments: 'NONE' | 'PERCENT_ONLY' | 'FULL';
  share_business: boolean;
  share_receipts: boolean;
  include_private_rows: boolean;
}

export interface SanitizedDataset {
  visibility: ResolvedAIVisibility;
  config: AppConfig;
  accounts: BootstrapPayload['Accounts'];
  income: BootstrapPayload['Income'];
  recurring: BootstrapPayload['Recurring'];
  expenses: BootstrapPayload['Expenses'];
  installments: BootstrapPayload['Installments'];
  business: BootstrapPayload['Business'];
  investments: BootstrapPayload['Investments'];
  goals: BootstrapPayload['Goals'];
  wishlist: BootstrapPayload['Wishlist'];
  marketRates: BootstrapPayload['Market_Rates'];
  inflation: BootstrapPayload['Inflation'];
  /**
   * Internal-only non-serialized signals computed strictly inside the worker
   * for percentage-only progress when share_salary === false.
   */
  internalSignals: {
    hasPrivateRowsDropped: number;
    rawSalaryForPacingOnly: number | null;
  };
}

function isNotPrivate(row: { is_private?: boolean }): boolean {
  return row.is_private !== true;
}

export function resolveAIVisibility(raw?: Partial<AIVisibility>): ResolvedAIVisibility {
  return {
    share_salary: raw?.share_salary ?? DEFAULT_CONFIG.AI_Visibility.share_salary ?? false,
    share_accounts_and_balances:
      raw?.share_accounts_and_balances ??
      DEFAULT_CONFIG.AI_Visibility.share_accounts_and_balances ??
      false,
    share_credit_cards:
      raw?.share_credit_cards ?? DEFAULT_CONFIG.AI_Visibility.share_credit_cards ?? false,
    share_investments:
      raw?.share_investments ?? DEFAULT_CONFIG.AI_Visibility.share_investments ?? 'PERCENT_ONLY',
    share_business: raw?.share_business ?? DEFAULT_CONFIG.AI_Visibility.share_business ?? true,
    share_receipts: raw?.share_receipts ?? DEFAULT_CONFIG.AI_Visibility.share_receipts ?? false,
    include_private_rows:
      raw?.include_private_rows ?? DEFAULT_CONFIG.AI_Visibility.include_private_rows ?? false,
  };
}

export function resolveConfig(rawConfig?: Partial<AppConfig>): AppConfig {
  const aiVis = resolveAIVisibility(rawConfig?.AI_Visibility);
  return {
    ...DEFAULT_CONFIG,
    ...(rawConfig ?? {}),
    AI_Visibility: aiVis,
    saved_contacts: rawConfig?.saved_contacts ?? DEFAULT_CONFIG.saved_contacts ?? [],
    bank_spreads: {
      ...(DEFAULT_CONFIG.bank_spreads ?? {}),
      ...(rawConfig?.bank_spreads ?? {}),
    },
    bank_metal_quotes: {
      ...(DEFAULT_CONFIG.bank_metal_quotes ?? {}),
      ...(rawConfig?.bank_metal_quotes ?? {}),
    },
    custom_investment_assets:
      rawConfig?.custom_investment_assets ?? DEFAULT_CONFIG.custom_investment_assets ?? [],
    asset_prices: {
      ...(DEFAULT_CONFIG.asset_prices ?? {}),
      ...(rawConfig?.asset_prices ?? {}),
    },
  };
}

/**
 * Code-enforced AI Privacy Firewall (Spec §6.1 + §9.10).
 * ALWAYS run this on raw bootstrap data before any MCP tool builds a response.
 */
export function applyPrivacyFirewall(raw: BootstrapPayload): SanitizedDataset {
  const config = resolveConfig(raw.Config);
  const visibility = resolveAIVisibility(config.AI_Visibility);

  let droppedCount = 0;
  const filterPrivate = <T extends { is_private?: boolean }>(rows: T[] | undefined): T[] => {
    const list = rows ?? [];
    if (visibility.include_private_rows) {
      return list;
    }
    const kept = list.filter(isNotPrivate);
    droppedCount += list.length - kept.length;
    return kept;
  };

  // Compute raw recurring/logged salary ONLY for internal % pacing calculations when needed;
  // it is NEVER emitted when share_salary === false.
  const allIncome = raw.Income ?? [];
  const latestSalaryRow = [...allIncome]
    .filter((i) => i.type === 'salary')
    .sort((a, b) => b.date.localeCompare(a.date))[0];

  const accounts = filterPrivate(raw.Accounts);
  let income = filterPrivate(raw.Income);
  const recurring = filterPrivate(raw.Recurring);
  const expenses = filterPrivate(raw.Expenses);
  const installments = filterPrivate(raw.Installments);
  let business = filterPrivate(raw.Business);
  let investments = filterPrivate(raw.Investments);
  const goals = filterPrivate(raw.Goals);
  const wishlist = filterPrivate(raw.Wishlist);

  // Category-level AI_Visibility enforcement
  if (!visibility.share_salary) {
    income = income.filter((row) => row.type !== 'salary' && row.type !== 'salary_deduction');
  }

  if (!visibility.share_business) {
    business = [];
  }

  if (visibility.share_investments === 'NONE') {
    investments = [];
  }

  return {
    visibility,
    config,
    accounts,
    income,
    recurring,
    expenses,
    installments,
    business,
    investments,
    goals,
    wishlist,
    marketRates: raw.Market_Rates ?? [],
    inflation: raw.Inflation ?? [],
    internalSignals: {
      hasPrivateRowsDropped: droppedCount,
      rawSalaryForPacingOnly: latestSalaryRow ? latestSalaryRow.amount : null,
    },
  };
}

export function getLatestMarketRate(rates: MarketRate[]): MarketRate {
  if (!rates.length) {
    return {
      date: new Date().toISOString().slice(0, 10),
      usd_try: 35.1,
      eur_try: 37.2,
      gold_gram_try: 3120,
      silver_gram_try: 36.5,
      rate_type: 'tcmb',
      updated_at: '',
    };
  }
  return [...rates].sort((a, b) => b.date.localeCompare(a.date))[0];
}

function getBuybackPrice(
  asset: InvestmentAsset,
  rate: MarketRate,
  spreadPct: number,
  fallbackPrice: number,
  bankName?: string,
  bankSpreads?: Record<string, number>,
  bankQuotes?: Record<string, BankMetalQuote>,
  customAssets?: CustomInvestmentAsset[],
  assetPrices?: Record<string, AssetPriceQuote>
): number {
  const toTry = (price: number, currency?: string) => {
    if (currency === 'USD') return price * rate.usd_try;
    if (currency === 'EUR') return price * rate.eur_try;
    return price;
  };

  const direct = assetPrices?.[asset];
  if (direct && direct.price > 0) {
    return toTry(direct.price, direct.currency);
  }

  const builtIn = BUILT_IN_ASSET_MAP[asset];
  const bq = bankName ? bankQuotes?.[bankName] : undefined;
  if (bq && builtIn?.metalGroup) {
    if (builtIn.metalGroup === 'gold' && bq.gold_buy_try && bq.gold_buy_try > 0) {
      return bq.gold_buy_try * (builtIn.goldGramEquivalent ?? 1);
    }
    if (builtIn.metalGroup === 'silver' && bq.silver_buy_try && bq.silver_buy_try > 0) {
      return bq.silver_buy_try * (builtIn.silverGramEquivalent ?? 1);
    }
    if (builtIn.metalGroup === 'platinum' && bq.platinum_buy_try && bq.platinum_buy_try > 0) {
      return bq.platinum_buy_try;
    }
    if (builtIn.metalGroup === 'palladium' && bq.palladium_buy_try && bq.palladium_buy_try > 0) {
      return bq.palladium_buy_try;
    }
    if (builtIn.metalGroup === 'rhodium' && bq.rhodium_buy_try && bq.rhodium_buy_try > 0) {
      return bq.rhodium_buy_try;
    }
  }

  const custom = customAssets?.find((c) => c.id === asset);
  if (custom) {
    if (custom.current_price && custom.current_price > 0) {
      return toTry(custom.current_price, custom.currency);
    }
    return fallbackPrice;
  }

  let spot = fallbackPrice;
  if (builtIn?.goldGramEquivalent) spot = rate.gold_gram_try * builtIn.goldGramEquivalent;
  else if (builtIn?.silverGramEquivalent) spot = rate.silver_gram_try * builtIn.silverGramEquivalent;
  else if (asset === 'usd') spot = rate.usd_try;
  else if (asset === 'eur') spot = rate.eur_try;

  const isSpreadAsset = Boolean(
    builtIn?.goldGramEquivalent || builtIn?.silverGramEquivalent || asset === 'usd' || asset === 'eur'
  );
  if (!isSpreadAsset || rate.rate_type === 'ziraat_buy') {
    return spot;
  }
  const effectiveSpread =
    bankName && bankSpreads && bankSpreads[bankName] !== undefined
      ? bankSpreads[bankName]
      : spreadPct;
  return spot * (1 - effectiveSpread / 100);
}

/**
 * Produces an AI-safe portfolio view respecting AI_Visibility.share_investments:
 * - NONE -> { visibility: 'NONE' }
 * - PERCENT_ONLY -> allocation % & ROI % only (zero raw TRY values or quantities)
 * - FULL -> full TRY balances, buy/sell commissions & realized vs unrealized P&L
 */
export function buildRedactedPortfolioView(
  investments: Investment[],
  visibility: AIVisibility['share_investments'],
  latestRate: MarketRate,
  spreadPct: number,
  bankOptions?: {
    bankSpreads?: Record<string, number>;
    bankMetalQuotes?: Record<string, BankMetalQuote>;
    customAssets?: CustomInvestmentAsset[];
    assetPrices?: Record<string, AssetPriceQuote>;
  }
): RedactedPortfolioView {
  if (visibility === 'NONE') {
    return { visibility: 'NONE' };
  }

  const sorted = [...investments].sort((a, b) => a.date.localeCompare(b.date));
  const map = new Map<
    InvestmentAsset,
    {
      quantity: number;
      principal: number;
      realizedPnL: number;
      lastPrice: number;
      bank: string;
    }
  >();

  let totalRealized = 0;
  let totalCommissions = 0;

  for (const tx of sorted) {
    const bankName = tx.bank?.trim() || 'Ziraat Bank';
    const st = map.get(tx.asset) ?? {
      quantity: 0,
      principal: 0,
      realizedPnL: 0,
      lastPrice: tx.unit_price,
      bank: bankName,
    };
    st.lastPrice = tx.unit_price;
    st.bank = bankName;
    const comm = tx.commission_fee ?? 0;
    totalCommissions += comm;

    if (tx.action === 'buy') {
      const cost = tx.total_paid > 0 ? tx.total_paid : tx.quantity * tx.unit_price + comm;
      st.quantity += tx.quantity;
      st.principal += cost;
    } else if (tx.action === 'sell') {
      const sellQty = st.quantity > 0 ? Math.min(st.quantity, tx.quantity) : 0;
      const avgUnitCost = st.quantity > 0 ? st.principal / st.quantity : 0;
      const costSold = avgUnitCost * sellQty;
      const netProceeds = Math.max(0, tx.quantity * tx.unit_price - comm);
      const realized = netProceeds - costSold;
      st.realizedPnL += realized;
      totalRealized += realized;
      if (st.quantity > 0) {
        st.quantity = Math.max(0, st.quantity - sellQty);
        st.principal = Math.max(0, st.principal - costSold);
      }
    }
    map.set(tx.asset, st);
  }

  const rawPositions: Array<{
    asset: InvestmentAsset;
    bank: string;
    quantity: number;
    principal: number;
    marketValue: number;
    pnl: number;
    realizedPnL: number;
    roiPct: number;
  }> = [];

  let totalMarketValue = 0;
  let totalPrincipal = 0;

  for (const [asset, st] of map.entries()) {
    if (st.quantity <= 0.000001) continue;
    const price = getBuybackPrice(
      asset,
      latestRate,
      spreadPct,
      st.lastPrice,
      st.bank,
      bankOptions?.bankSpreads,
      bankOptions?.bankMetalQuotes,
      bankOptions?.customAssets,
      bankOptions?.assetPrices
    );
    const mv = st.quantity * price;
    const pnl = mv - st.principal;
    const roiPct = st.principal > 0 ? Math.round((pnl / st.principal) * 1000) / 10 : 0;

    rawPositions.push({
      asset,
      bank: st.bank,
      quantity: Math.round(st.quantity * 10000) / 10000,
      principal: st.principal,
      marketValue: mv,
      pnl,
      realizedPnL: st.realizedPnL,
      roiPct,
    });
    totalMarketValue += mv;
    totalPrincipal += st.principal;
  }

  const totalPnl = totalMarketValue - totalPrincipal;
  const totalRoiPct =
    totalPrincipal > 0 ? Math.round((totalPnl / totalPrincipal) * 1000) / 10 : 0;

  if (visibility === 'PERCENT_ONLY') {
    return {
      visibility: 'PERCENT_ONLY',
      allocations: rawPositions.map((p) => ({
        asset: p.asset,
        allocation_pct:
          totalMarketValue > 0
            ? Math.round((p.marketValue / totalMarketValue) * 1000) / 10
            : 0,
        nominal_roi_pct: p.roiPct,
      })),
      portfolio_nominal_roi_pct: totalRoiPct,
    };
  }

  return {
    visibility: 'FULL',
    total_market_value_try: Math.round(totalMarketValue * 100) / 100,
    total_principal_paid_try: Math.round(totalPrincipal * 100) / 100,
    total_nominal_pnl_try: Math.round(totalPnl * 100) / 100,
    total_realized_pnl_try: Math.round(totalRealized * 100) / 100,
    total_commissions_try: Math.round(totalCommissions * 100) / 100,
    portfolio_nominal_roi_pct: totalRoiPct,
    positions: rawPositions.map((p) => ({
      asset: p.asset,
      bank: p.bank,
      quantity: p.quantity,
      allocation_pct:
        totalMarketValue > 0
          ? Math.round((p.marketValue / totalMarketValue) * 1000) / 10
          : 0,
      market_value_try: Math.round(p.marketValue * 100) / 100,
      nominal_pnl_try: Math.round(p.pnl * 100) / 100,
      realized_pnl_try: Math.round(p.realizedPnL * 100) / 100,
      nominal_roi_pct: p.roiPct,
    })),
  };
}
