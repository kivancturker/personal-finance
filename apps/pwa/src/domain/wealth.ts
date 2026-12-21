import {
  BUILT_IN_ASSET_MAP,
  BUILT_IN_INVESTMENT_ASSETS,
  type Account,
  type AssetPriceQuote,
  type BankMetalQuote,
  type Currency,
  type CustomInvestmentAsset,
  type Expense,
  type Goal,
  type Installment,
  type Investment,
  type InvestmentAsset,
  type InvestmentAssetCategory,
  type MarketRate,
  type Recurring,
} from '@budget-os/shared';
import { isAccountActive, type AccountBalance } from './balances';
import { resolveGoalAmount } from './budget';
import { convertToTry, DEFAULT_MARKET_RATE } from './currency';
import {
  addMonthsToYearMonth,
  compareYearMonth,
  daysInMonth,
  formatIso,
  parseIsoDate,
} from './cycle';

// Türkiye credit card revolving interest tax multiplier: 15% KKDF + 15% BSMV = ×1.30
export const TR_CARD_TAX_MULTIPLIER = 1.3;

// ---------- Investments, Buy/Sell Commissions, Precious Metals & Custom Assets (Spec §4.5 + §9.9) ----------

export const INVESTMENT_ASSET_LABELS: Record<string, string> = Object.fromEntries(
  BUILT_IN_INVESTMENT_ASSETS.map((item) => [item.id, item.label])
);

export interface ResolvedAssetMeta {
  id: string;
  label: string;
  shortLabel: string;
  symbol: string;
  category: InvestmentAssetCategory;
  unitLabel: string;
  currency: Currency;
  goldGramEquivalent?: number;
  silverGramEquivalent?: number;
  metalGroup?: 'gold' | 'silver' | 'platinum' | 'palladium' | 'rhodium';
  isCustom: boolean;
  customAsset?: CustomInvestmentAsset;
}

export function resolveInvestmentAssetMeta(
  assetId: string,
  customAssets?: CustomInvestmentAsset[],
  fallback?: { label?: string; category?: InvestmentAssetCategory }
): ResolvedAssetMeta {
  const builtIn = BUILT_IN_ASSET_MAP[assetId];
  if (builtIn) {
    return {
      id: builtIn.id,
      label: builtIn.label,
      shortLabel: builtIn.shortLabel,
      symbol: builtIn.symbol,
      category: builtIn.category,
      unitLabel: builtIn.unitLabel,
      currency: 'TRY',
      goldGramEquivalent: builtIn.goldGramEquivalent,
      silverGramEquivalent: builtIn.silverGramEquivalent,
      metalGroup: builtIn.metalGroup,
      isCustom: false,
    };
  }

  const custom = customAssets?.find((c) => c.id === assetId);
  if (custom) {
    return {
      id: custom.id,
      label: custom.label,
      shortLabel: custom.symbol || custom.label,
      symbol: custom.symbol || custom.label.slice(0, 8).toUpperCase(),
      category: custom.category,
      unitLabel: custom.unit_label || 'share',
      currency: custom.currency ?? 'TRY',
      isCustom: true,
      customAsset: custom,
    };
  }

  const label = fallback?.label?.trim() || assetId;
  return {
    id: assetId,
    label,
    shortLabel: label,
    symbol: label.slice(0, 8).toUpperCase(),
    category: fallback?.category ?? 'other',
    unitLabel: 'unit',
    currency: 'TRY',
    isCustom: true,
  };
}

export function getSpotUnitPriceTry(
  asset: InvestmentAsset,
  latestRate: MarketRate,
  fallbackUnitPrice = 0,
  options?: {
    customAssets?: CustomInvestmentAsset[];
    assetPrices?: Record<string, AssetPriceQuote>;
  }
): number {
  const quote = options?.assetPrices?.[asset];
  if (quote && Number(quote.price) > 0) {
    return convertToTry(Number(quote.price), quote.currency ?? 'TRY', latestRate);
  }

  const custom = options?.customAssets?.find((c) => c.id === asset);
  if (custom && Number(custom.current_price) > 0) {
    return convertToTry(Number(custom.current_price), custom.currency ?? 'TRY', latestRate);
  }

  const builtIn = BUILT_IN_ASSET_MAP[asset];
  if (builtIn?.goldGramEquivalent) {
    return latestRate.gold_gram_try * builtIn.goldGramEquivalent;
  }
  if (builtIn?.silverGramEquivalent) {
    return latestRate.silver_gram_try * builtIn.silverGramEquivalent;
  }

  switch (asset) {
    case 'usd':
      return latestRate.usd_try;
    case 'eur':
      return latestRate.eur_try;
    default:
      return fallbackUnitPrice;
  }
}

/**
 * Effective Buyback Unit Price (Spec §4.5 + §9.9):
 * 1. If a bank-specific direct quote exists for gold/silver/platinum/palladium/rhodium, use its `*_buy_try` (scaled for coins/ounces).
 * 2. If an explicit `assetPrices[asset]` or custom asset `current_price` exists, return it in TRY.
 * 3. Else if `Market_Rates.rate_type === 'ziraat_buy'` (or matching `'bank_quote'`), use directly.
 * 4. Otherwise apply `spot_price * (1 - spreadPct / 100)` for bank metals & USD/EUR using per-bank spread.
 */
export function getEffectiveBuybackPrice(
  asset: InvestmentAsset,
  latestRate: MarketRate = DEFAULT_MARKET_RATE,
  ziraatSpreadPct = 1.8,
  fallbackUnitPrice = 0,
  options?: {
    bankName?: string;
    bankSpreads?: Record<string, number>;
    bankMetalQuotes?: Record<string, BankMetalQuote>;
    customAssets?: CustomInvestmentAsset[];
    assetPrices?: Record<string, AssetPriceQuote>;
    hasMarketRates?: boolean;
  }
): number {
  const builtIn = BUILT_IN_ASSET_MAP[asset];
  const bankName = options?.bankName?.trim();
  const bankQuote = bankName ? options?.bankMetalQuotes?.[bankName] : undefined;

  // Direct per-asset quote override (e.g. exact Çeyrek, Platinum, GBP, or stock price)
  const directQuote = options?.assetPrices?.[asset];
  if (directQuote && Number(directQuote.price) > 0) {
    return convertToTry(Number(directQuote.price), directQuote.currency ?? 'TRY', latestRate);
  }

  // Per-bank precious metal buyback quotes
  if (bankQuote && builtIn?.metalGroup) {
    if (builtIn.metalGroup === 'gold' && Number(bankQuote.gold_buy_try) > 0) {
      return Number(bankQuote.gold_buy_try) * (builtIn.goldGramEquivalent ?? 1);
    }
    if (builtIn.metalGroup === 'silver' && Number(bankQuote.silver_buy_try) > 0) {
      return Number(bankQuote.silver_buy_try) * (builtIn.silverGramEquivalent ?? 1);
    }
    if (builtIn.metalGroup === 'platinum' && Number(bankQuote.platinum_buy_try) > 0) {
      return Number(bankQuote.platinum_buy_try);
    }
    if (builtIn.metalGroup === 'palladium' && Number(bankQuote.palladium_buy_try) > 0) {
      return Number(bankQuote.palladium_buy_try);
    }
    if (builtIn.metalGroup === 'rhodium' && Number(bankQuote.rhodium_buy_try) > 0) {
      return Number(bankQuote.rhodium_buy_try);
    }
  }

  // Custom stocks / funds / ETFs / crypto use their live/saved price directly (no gold bank spread)
  const custom = options?.customAssets?.find((c) => c.id === asset);
  if (custom) {
    if (Number(custom.current_price) > 0) {
      return convertToTry(Number(custom.current_price), custom.currency ?? 'TRY', latestRate);
    }
    return fallbackUnitPrice;
  }

  // Never value user positions against stale hardcoded fallback rates when Market_Rates tab is empty
  if (options?.hasMarketRates === false) {
    return fallbackUnitPrice;
  }

  const spot = getSpotUnitPriceTry(asset, latestRate, fallbackUnitPrice, options);
  const isSpreadAsset = Boolean(
    builtIn?.goldGramEquivalent ||
      builtIn?.silverGramEquivalent ||
      asset === 'usd' ||
      asset === 'eur'
  );
  if (!isSpreadAsset) return spot;

  if (latestRate.rate_type === 'ziraat_buy') return spot;
  if (
    latestRate.rate_type === 'bank_quote' &&
    (!bankName || !latestRate.bank_name || latestRate.bank_name === bankName)
  ) {
    if (builtIn?.goldGramEquivalent && Number(latestRate.gold_buy_try) > 0) {
      return Number(latestRate.gold_buy_try) * builtIn.goldGramEquivalent;
    }
    if (builtIn?.silverGramEquivalent && Number(latestRate.silver_buy_try) > 0) {
      return Number(latestRate.silver_buy_try) * builtIn.silverGramEquivalent;
    }
    return spot;
  }

  const effectiveSpread =
    bankName && options?.bankSpreads && options.bankSpreads[bankName] !== undefined
      ? options.bankSpreads[bankName]
      : ziraatSpreadPct;

  return spot * (1 - effectiveSpread / 100);
}

export interface InvestmentPosition {
  asset: InvestmentAsset;
  label: string;
  shortLabel: string;
  symbol: string;
  category: InvestmentAssetCategory;
  unitLabel: string;
  bank: string; // Primary bank holding this asset (or comma-joined if multiple)
  accountNames: string[]; // Investment accounts holding this asset
  quantity: number;
  totalPrincipalPaid: number; // includes buy commissions for remaining quantity
  totalCommissions: number; // buy + sell commissions for this asset
  breakEvenUnitPrice: number;
  effectiveBuybackUnitPrice: number;
  currentMarketValue: number;
  nominalPnL: number; // Unrealized P&L on open quantity
  realizedPnL: number; // Realized P&L from closed sales (net of sell commissions)
  nominalReturnPct: number;
  earliestBuyDate: string;
}

export interface InvestmentAccountPortfolioStat {
  accountName: string;
  marketValue: number;
  principalPaid: number;
  unrealizedPnL: number;
  realizedPnL: number;
  assetCount: number;
}

export interface PortfolioSummary {
  positions: InvestmentPosition[];
  totalPrincipalPaid: number;
  totalCommissions: number;
  totalMarketValue: number;
  totalNominalPnL: number; // Total Unrealized P&L
  totalRealizedPnL: number; // Total Realized P&L (including fully closed assets)
  totalNominalReturnPct: number;
  realizedPnLByTxId: Record<string, number>;
  byInvestmentAccount: Record<string, InvestmentAccountPortfolioStat>;
}

export function calculatePortfolioSummary(
  investments: Investment[],
  latestRate: MarketRate = DEFAULT_MARKET_RATE,
  ziraatSpreadPct = 1.8,
  bankOptions?: {
    bankSpreads?: Record<string, number>;
    bankMetalQuotes?: Record<string, BankMetalQuote>;
    customAssets?: CustomInvestmentAsset[];
    assetPrices?: Record<string, AssetPriceQuote>;
    hasMarketRates?: boolean;
  }
): PortfolioSummary {
  const sorted = [...investments].sort((a, b) => a.date.localeCompare(b.date));
  const accMap = new Map<
    InvestmentAsset,
    {
      quantity: number;
      principal: number;
      commissions: number;
      realizedPnL: number;
      lastUnitPrice: number;
      lastLabel?: string;
      lastCategory?: InvestmentAssetCategory;
      earliestBuyDate: string;
      banks: Map<string, number>;
      accounts: Map<string, { quantity: number; principal: number; realizedPnL: number; bank: string }>;
    }
  >();

  const realizedPnLByTxId: Record<string, number> = {};
  let totalRealizedPnL = 0;
  let totalAllCommissions = 0;

  for (const tx of sorted) {
    const bankName = tx.bank?.trim() || 'Ziraat Bank';
    const accountName = tx.account_name?.trim() || bankName;
    const entry = accMap.get(tx.asset) ?? {
      quantity: 0,
      principal: 0,
      commissions: 0,
      realizedPnL: 0,
      lastUnitPrice: Number(tx.unit_price) || 0,
      lastLabel: tx.asset_label,
      lastCategory: tx.asset_category,
      earliestBuyDate: tx.date,
      banks: new Map<string, number>(),
      accounts: new Map(),
    };

    const qty = Number(tx.quantity) || 0;
    const unitPrice = Number(tx.unit_price) || 0;
    const comm = Number(tx.commission_fee) || 0;
    const totalPaid = Number(tx.total_paid) || 0;

    entry.lastUnitPrice = unitPrice;
    if (tx.asset_label) entry.lastLabel = tx.asset_label;
    if (tx.asset_category) entry.lastCategory = tx.asset_category;
    entry.commissions += comm;
    totalAllCommissions += comm;

    const accSlot = entry.accounts.get(accountName) ?? {
      quantity: 0,
      principal: 0,
      realizedPnL: 0,
      bank: bankName,
    };

    if (tx.action === 'buy') {
      if (entry.quantity <= 0.000001) entry.earliestBuyDate = tx.date;
      const buyCost = totalPaid > 0 ? totalPaid : qty * unitPrice + comm;
      entry.quantity += qty;
      entry.principal += buyCost;
      entry.banks.set(bankName, (entry.banks.get(bankName) ?? 0) + qty);
      accSlot.quantity += qty;
      accSlot.principal += buyCost;
      accSlot.bank = bankName;
    } else if (tx.action === 'sell') {
      const sellQty = entry.quantity > 0 ? Math.min(entry.quantity, qty) : 0;
      const avgUnitCost = entry.quantity > 0 ? entry.principal / entry.quantity : 0;
      const costBasisSold = avgUnitCost * sellQty;
      // Net sell proceeds subtract sell commission
      const grossProceeds = qty * unitPrice;
      const netProceeds = Math.max(0, grossProceeds - comm);
      const txRealized = netProceeds - costBasisSold;

      entry.realizedPnL += txRealized;
      totalRealizedPnL += txRealized;
      realizedPnLByTxId[tx.id] = Math.round(txRealized * 100) / 100;

      if (entry.quantity > 0) {
        const remainingQty = Math.max(0, entry.quantity - sellQty);
        entry.principal = Math.max(0, entry.principal - costBasisSold);
        entry.quantity = remainingQty;
        const prevBankQty = entry.banks.get(bankName) ?? 0;
        entry.banks.set(bankName, Math.max(0, prevBankQty - sellQty));
      }

      const accSellQty = accSlot.quantity > 0 ? Math.min(accSlot.quantity, qty) : 0;
      const accAvgCost = accSlot.quantity > 0 ? accSlot.principal / accSlot.quantity : avgUnitCost;
      const accCostSold = accAvgCost * accSellQty;
      accSlot.quantity = Math.max(0, accSlot.quantity - accSellQty);
      accSlot.principal = Math.max(0, accSlot.principal - accCostSold);
      accSlot.realizedPnL += txRealized;
    }

    entry.accounts.set(accountName, accSlot);
    accMap.set(tx.asset, entry);
  }

  const positions: InvestmentPosition[] = [];
  const byInvestmentAccount: Record<string, InvestmentAccountPortfolioStat> = {};
  let totalPrincipalPaid = 0;
  let totalMarketValue = 0;

  const ensureAccountStat = (name: string) => {
    if (!byInvestmentAccount[name]) {
      byInvestmentAccount[name] = {
        accountName: name,
        marketValue: 0,
        principalPaid: 0,
        unrealizedPnL: 0,
        realizedPnL: 0,
        assetCount: 0,
      };
    }
    return byInvestmentAccount[name];
  };

  for (const [asset, st] of accMap.entries()) {
    // Accumulate realized P&L per investment account even for fully closed positions
    for (const [accName, slot] of st.accounts.entries()) {
      const stat = ensureAccountStat(accName);
      stat.realizedPnL += slot.realizedPnL;
      if (slot.quantity > 0.000001) {
        const slotPrice = getEffectiveBuybackPrice(
          asset,
          latestRate,
          ziraatSpreadPct,
          st.lastUnitPrice,
          {
            bankName: slot.bank,
            bankSpreads: bankOptions?.bankSpreads,
            bankMetalQuotes: bankOptions?.bankMetalQuotes,
            customAssets: bankOptions?.customAssets,
            assetPrices: bankOptions?.assetPrices,
            hasMarketRates: bankOptions?.hasMarketRates,
          }
        );
        const slotMv = slot.quantity * slotPrice;
        stat.marketValue += slotMv;
        stat.principalPaid += slot.principal;
        stat.unrealizedPnL += slotMv - slot.principal;
        stat.assetCount += 1;
      }
    }

    if (st.quantity <= 0.000001) continue;

    // Weight market value across banks if held at multiple banks (e.g. Ziraat + DenizBank)
    const activeBanks = Array.from(st.banks.entries()).filter(([, q]) => q > 0.000001);
    const activeAccountNames = Array.from(st.accounts.entries())
      .filter(([, s]) => s.quantity > 0.000001)
      .map(([name]) => name);
    let currentMarketValue = 0;
    let primaryBank = 'Ziraat Bank';

    if (activeBanks.length > 0) {
      activeBanks.sort((a, b) => b[1] - a[1]);
      primaryBank = activeBanks.map(([b]) => b).join(', ');
      const bankQtySum = activeBanks.reduce((s, [, q]) => s + q, 0);
      for (const [bName, bQty] of activeBanks) {
        const scaledQty = bankQtySum > 0 ? (bQty / bankQtySum) * st.quantity : 0;
        const bPrice = getEffectiveBuybackPrice(
          asset,
          latestRate,
          ziraatSpreadPct,
          st.lastUnitPrice,
          {
            bankName: bName,
            bankSpreads: bankOptions?.bankSpreads,
            bankMetalQuotes: bankOptions?.bankMetalQuotes,
            customAssets: bankOptions?.customAssets,
            assetPrices: bankOptions?.assetPrices,
            hasMarketRates: bankOptions?.hasMarketRates,
          }
        );
        currentMarketValue += scaledQty * bPrice;
      }
    } else {
      const price = getEffectiveBuybackPrice(
        asset,
        latestRate,
        ziraatSpreadPct,
        st.lastUnitPrice,
        bankOptions
      );
      currentMarketValue = st.quantity * price;
    }

    const meta = resolveInvestmentAssetMeta(asset, bankOptions?.customAssets, {
      label: st.lastLabel,
      category: st.lastCategory,
    });

    const effectiveBuybackUnitPrice = currentMarketValue / st.quantity;
    const breakEvenUnitPrice = st.principal / st.quantity;
    const nominalPnL = currentMarketValue - st.principal;
    const nominalReturnPct =
      st.principal > 0 ? (nominalPnL / st.principal) * 100 : 0;

    positions.push({
      asset,
      label: meta.label,
      shortLabel: meta.shortLabel,
      symbol: meta.symbol,
      category: meta.category,
      unitLabel: meta.unitLabel,
      bank: primaryBank,
      accountNames: activeAccountNames.length > 0 ? activeAccountNames : [primaryBank],
      quantity: Math.round(st.quantity * 10000) / 10000,
      totalPrincipalPaid: st.principal,
      totalCommissions: st.commissions,
      breakEvenUnitPrice,
      effectiveBuybackUnitPrice,
      currentMarketValue,
      nominalPnL,
      realizedPnL: st.realizedPnL,
      nominalReturnPct,
      earliestBuyDate: st.earliestBuyDate,
    });

    totalPrincipalPaid += st.principal;
    totalMarketValue += currentMarketValue;
  }

  positions.sort((a, b) => b.currentMarketValue - a.currentMarketValue);

  const totalNominalPnL = totalMarketValue - totalPrincipalPaid;
  const totalNominalReturnPct =
    totalPrincipalPaid > 0 ? (totalNominalPnL / totalPrincipalPaid) * 100 : 0;

  return {
    positions,
    totalPrincipalPaid,
    totalCommissions: totalAllCommissions,
    totalMarketValue,
    totalNominalPnL,
    totalRealizedPnL,
    totalNominalReturnPct,
    realizedPnLByTxId,
    byInvestmentAccount,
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

// ---------- Net Worth & ₺100,000 Milestone (Spec §4.4 + §9.3) ----------

export interface NetWorthSummary {
  cashBalances: number;
  physicalCashBalance: number;
  unitemizedInvestmentAccounts: number;
  ledgerInvestmentMarketValue: number;
  totalInvestmentMarketValue: number;
  totalCardDebt: number;
  remainingTaksitLiability: number;
  marketNetWorth: number;
  startingNetWorth: number;
  cumulativeCashSaved: number;
  totalInvestmentPrincipal: number;
  contributionNetWorth: number;
  netWorthInGoldGrams: number;
  netWorthInUsd: number;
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

  const physicalCashBalance = included
    .filter((b) => b.account.account_type === 'physical_cash')
    .reduce((sum, b) => sum + b.calculatedBalance, 0);

  const cashBalances = included
    .filter(
      (b) =>
        b.account.account_type === 'cash' || b.account.account_type === 'physical_cash'
    )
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

  const cumulativeCashSaved = included
    .filter(
      (b) =>
        b.account.account_type === 'cash' ||
        b.account.account_type === 'physical_cash' ||
        b.account.account_type === 'credit_card'
    )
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
    physicalCashBalance,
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

// ---------- Multi-Card Statement Forecast & Revolving Interest (Spec §9.4) ----------

export interface CardStatementForecast {
  account: Account;
  currentDebt: number;
  statementWindowStart: string;
  nextStatementDate: string;
  nextDueDate: string;
  unbilledExpensesInWindow: number;
  recurringOnCardMonthly: number;
  activeTaksitOnCardMonthly: number;
  remainingFutureTaksitOnCard: number;
  // Revolving interest (Türkiye 15% KKDF + 15% BSMV = ×1.30)
  monthlyInterestRatePct: number;
  effectiveMonthlyInterestRatePct: number;
  unpaidStatementBalance: number;
  nominalMonthlyInterest: number;
  effectiveMonthlyInterest: number;
  forecastedStatementTotal: number;
}

export function calculateCardRevolvingInterest(
  unpaidStatementBalance: number,
  monthlyInterestRatePct: number
): {
  effectiveRatePct: number;
  nominalMonthlyInterest: number;
  effectiveMonthlyInterest: number;
} {
  const unpaid = Math.max(0, unpaidStatementBalance || 0);
  const rate = Math.max(0, monthlyInterestRatePct || 0);
  const nominalMonthlyInterest = Math.round(unpaid * (rate / 100) * 100) / 100;
  const effectiveMonthlyInterest =
    Math.round(nominalMonthlyInterest * TR_CARD_TAX_MULTIPLIER * 100) / 100;
  const effectiveRatePct = Math.round(rate * TR_CARD_TAX_MULTIPLIER * 1000) / 1000;
  return {
    effectiveRatePct,
    nominalMonthlyInterest,
    effectiveMonthlyInterest,
  };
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
    .filter(
      (b) => b.account.account_type === 'credit_card' && isAccountActive(b.account)
    )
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
            e.affects_balance !== false &&
            e.payment_method === card.account_name &&
            e.date >= windowStart &&
            e.date <= nextStatement
        )
        .reduce((sum, e) => sum + e.amount + (e.transfer_fee ?? 0), 0);

      const recurringOnCardMonthly = recurring
        .filter(
          (r) =>
            r.status === 'active' && r.payment_method === card.account_name
        )
        .reduce((sum, r) => {
          const tryVal = convertToTry(r.amount, r.currency, latestRate);
          return sum + (r.billing_cycle === 'yearly' ? tryVal / 12 : tryVal);
        }, 0);

      let activeTaksitOnCardMonthly = 0;
      let remainingFutureTaksitOnCard = 0;

      for (const inst of installments) {
        if (inst.provider !== card.account_name) continue;
        const diff = compareYearMonth(currentCycleMonth, inst.start_month);
        if (diff >= inst.total_months) continue;
        const isActiveThisCycle = diff >= 0 && diff < inst.total_months;
        const remainingMonths = diff < 0 ? inst.total_months : inst.total_months - diff;
        if (isActiveThisCycle) {
          activeTaksitOnCardMonthly += inst.monthly_amount;
        }
        remainingFutureTaksitOnCard += remainingMonths * inst.monthly_amount;
      }

      const monthlyInterestRatePct = Number(card.monthly_interest_rate_pct) || 0;
      const unpaidStatementBalance = Number(card.unpaid_statement_balance) || 0;
      const {
        effectiveRatePct,
        nominalMonthlyInterest,
        effectiveMonthlyInterest,
      } = calculateCardRevolvingInterest(unpaidStatementBalance, monthlyInterestRatePct);

      const currentDebt = Math.abs(Math.min(0, b.calculatedBalance));
      const forecastedStatementTotal =
        Math.max(
          currentDebt,
          unbilledExpensesInWindow + recurringOnCardMonthly + activeTaksitOnCardMonthly
        ) + effectiveMonthlyInterest;

      return {
        account: card,
        currentDebt,
        statementWindowStart: windowStart,
        nextStatementDate: nextStatement,
        nextDueDate: nextDue,
        unbilledExpensesInWindow,
        recurringOnCardMonthly,
        activeTaksitOnCardMonthly,
        remainingFutureTaksitOnCard,
        monthlyInterestRatePct,
        effectiveMonthlyInterestRatePct: effectiveRatePct,
        unpaidStatementBalance,
        nominalMonthlyInterest,
        effectiveMonthlyInterest,
        forecastedStatementTotal,
      };
    });
}
