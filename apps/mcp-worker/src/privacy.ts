import {
  DEFAULT_CONFIG,
  type AIVisibility,
  type AppConfig,
  type BootstrapPayload,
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
  portfolio_nominal_roi_pct: number;
  positions: Array<{
    asset: InvestmentAsset;
    quantity: number;
    allocation_pct: number;
    market_value_try: number;
    nominal_pnl_try: number;
    nominal_roi_pct: number;
  }>;
}

export type RedactedPortfolioView =
  | { visibility: 'NONE' }
  | RedactedPortfolioPercentOnly
  | RedactedPortfolioFull;

export interface SanitizedDataset {
  visibility: AIVisibility;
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

export function resolveConfig(rawConfig?: Partial<AppConfig>): AppConfig {
  const aiVis: AIVisibility = {
    ...DEFAULT_CONFIG.AI_Visibility,
    ...(rawConfig?.AI_Visibility ?? {}),
  };
  return {
    ...DEFAULT_CONFIG,
    ...(rawConfig ?? {}),
    AI_Visibility: aiVis,
  };
}

/**
 * Code-enforced AI Privacy Firewall (Spec §6.1).
 * ALWAYS run this on raw bootstrap data before any MCP tool builds a response.
 */
export function applyPrivacyFirewall(raw: BootstrapPayload): SanitizedDataset {
  const config = resolveConfig(raw.Config);
  const visibility = config.AI_Visibility;

  let droppedCount = 0;
  const filterPrivate = <T extends { is_private?: boolean }>(rows: T[] | undefined): T[] => {
    const list = rows ?? [];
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
    income = income.filter((row) => row.type !== 'salary');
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
  fallbackPrice: number
): number {
  let spot = fallbackPrice;
  if (asset === 'gold_gram') spot = rate.gold_gram_try;
  else if (asset === 'silver_gram') spot = rate.silver_gram_try;
  else if (asset === 'usd') spot = rate.usd_try;
  else if (asset === 'eur') spot = rate.eur_try;

  if (asset === 'fund' || asset === 'stock' || rate.rate_type === 'ziraat_buy') {
    return spot;
  }
  return spot * (1 - spreadPct / 100);
}

/**
 * Produces an AI-safe portfolio view respecting AI_Visibility.share_investments:
 * - NONE -> { visibility: 'NONE' }
 * - PERCENT_ONLY -> allocation % & ROI % only (zero raw TRY values or quantities)
 * - FULL -> full TRY balances & P&L
 */
export function buildRedactedPortfolioView(
  investments: Investment[],
  visibility: AIVisibility['share_investments'],
  latestRate: MarketRate,
  spreadPct: number
): RedactedPortfolioView {
  if (visibility === 'NONE') {
    return { visibility: 'NONE' };
  }

  const sorted = [...investments].sort((a, b) => a.date.localeCompare(b.date));
  const map = new Map<
    InvestmentAsset,
    { quantity: number; principal: number; lastPrice: number }
  >();

  for (const tx of sorted) {
    const st = map.get(tx.asset) ?? { quantity: 0, principal: 0, lastPrice: tx.unit_price };
    st.lastPrice = tx.unit_price;
    if (tx.action === 'buy') {
      st.quantity += tx.quantity;
      st.principal += tx.total_paid;
    } else if (tx.action === 'sell' && st.quantity > 0) {
      const sellQty = Math.min(st.quantity, tx.quantity);
      const ratio = (st.quantity - sellQty) / st.quantity;
      st.quantity -= sellQty;
      st.principal *= ratio;
    }
    map.set(tx.asset, st);
  }

  const rawPositions: Array<{
    asset: InvestmentAsset;
    quantity: number;
    principal: number;
    marketValue: number;
    pnl: number;
    roiPct: number;
  }> = [];

  let totalMarketValue = 0;
  let totalPrincipal = 0;

  for (const [asset, st] of map.entries()) {
    if (st.quantity <= 0.000001) continue;
    const price = getBuybackPrice(asset, latestRate, spreadPct, st.lastPrice);
    const mv = st.quantity * price;
    const pnl = mv - st.principal;
    const roiPct = st.principal > 0 ? Math.round((pnl / st.principal) * 1000) / 10 : 0;

    rawPositions.push({
      asset,
      quantity: Math.round(st.quantity * 10000) / 10000,
      principal: st.principal,
      marketValue: mv,
      pnl,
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
    portfolio_nominal_roi_pct: totalRoiPct,
    positions: rawPositions.map((p) => ({
      asset: p.asset,
      quantity: p.quantity,
      allocation_pct:
        totalMarketValue > 0
          ? Math.round((p.marketValue / totalMarketValue) * 1000) / 10
          : 0,
      market_value_try: Math.round(p.marketValue * 100) / 100,
      nominal_pnl_try: Math.round(p.pnl * 100) / 100,
      nominal_roi_pct: p.roiPct,
    })),
  };
}
