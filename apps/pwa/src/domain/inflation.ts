import type { InflationRow, InflationSource, Investment, InvestmentAsset } from '@budget-os/shared';
import { addMonthsToYearMonth, parseIsoDate } from './cycle';
import type { PortfolioSummary } from './wealth';

export const INFLATION_SOURCES: InflationSource[] = ['TUIK', 'ENAG', 'ITO'];

export const INFLATION_SOURCE_LABELS: Record<InflationSource, string> = {
  TUIK: 'TÜİK',
  ENAG: 'ENAG',
  ITO: 'İTO',
};

export interface InflationReminder {
  isReminderWindow: boolean;
  shouldRemind: boolean;
  referenceMonth: string; // YYYY-MM (previous month, released around 3rd-4th)
  loggedSources: InflationSource[];
  missingSources: InflationSource[];
}

export interface InflationFactorResult {
  factor: number;
  cumulativePct: number;
  monthsApplied: number;
  appliedMonths: string[];
}

export interface RealPositionMetrics {
  asset: InvestmentAsset;
  inflationAdjustedCostBasis: number;
  effectiveInflationFactor: number;
  cumulativeInflationPct: number;
  realPnL: number;
  realReturnPct: number;
  monthsApplied: number;
}

export interface RealPortfolioSummary {
  source: InflationSource;
  hasInflationData: boolean;
  totalAdjustedCostBasis: number;
  totalRealPnL: number;
  totalRealReturnPct: number;
  cumulativeInflationPct: number;
  byAsset: Record<string, RealPositionMetrics>;
}

/**
 * Checks whether we are in the monthly inflation reminder window (days 4–7)
 * and whether any TÜİK / ENAG / İTO rows are missing for the previous reference month.
 */
export function getInflationReminder(
  inflationRows: InflationRow[],
  todayIso: string
): InflationReminder {
  const { day } = parseIsoDate(todayIso);
  const currentMonth = todayIso.slice(0, 7);
  const referenceMonth = addMonthsToYearMonth(currentMonth, -1);

  const loggedSet = new Set<InflationSource>();
  for (const row of inflationRows) {
    if (row.month === referenceMonth) {
      loggedSet.add(row.source);
    }
  }

  const loggedSources = INFLATION_SOURCES.filter((s) => loggedSet.has(s));
  const missingSources = INFLATION_SOURCES.filter((s) => !loggedSet.has(s));
  const isReminderWindow = day >= 4 && day <= 7;

  return {
    isReminderWindow,
    shouldRemind: isReminderWindow && missingSources.length > 0,
    referenceMonth,
    loggedSources,
    missingSources,
  };
}

/**
 * Compounds monthly inflation rates for a given source from `buyDateIso`'s month
 * through `todayIso`'s month (Spec §4.5):
 *   InflationFactor = ∏ (1 + monthly_pct_m / 100)
 */
export function calculateInflationFactor(
  buyDateIso: string,
  todayIso: string,
  inflationRows: InflationRow[],
  source: InflationSource
): InflationFactorResult {
  if (!buyDateIso || !todayIso) {
    return { factor: 1, cumulativePct: 0, monthsApplied: 0, appliedMonths: [] };
  }

  const startMonth = buyDateIso.slice(0, 7);
  const endMonth = todayIso.slice(0, 7);

  if (startMonth > endMonth) {
    return { factor: 1, cumulativePct: 0, monthsApplied: 0, appliedMonths: [] };
  }

  // Deduplicate by month (keep latest updated_at if duplicates exist)
  const byMonth = new Map<string, InflationRow>();
  for (const row of inflationRows) {
    if (row.source !== source) continue;
    if (row.month < startMonth || row.month > endMonth) continue;
    const prev = byMonth.get(row.month);
    if (!prev || row.updated_at >= prev.updated_at) {
      byMonth.set(row.month, row);
    }
  }

  const sortedMonths = Array.from(byMonth.keys()).sort();
  let factor = 1;
  for (const m of sortedMonths) {
    const pct = byMonth.get(m)!.monthly_pct;
    factor *= 1 + pct / 100;
  }

  return {
    factor,
    cumulativePct: (factor - 1) * 100,
    monthsApplied: sortedMonths.length,
    appliedMonths: sortedMonths,
  };
}

/**
 * Computes inflation-adjusted (Real) cost basis and Real P&L for every open
 * investment position and the total portfolio using each buy lot's date (Spec §4.5).
 */
export function calculateRealPortfolioSummary(params: {
  investments: Investment[];
  portfolio: PortfolioSummary;
  inflationRows: InflationRow[];
  source: InflationSource;
  todayIso: string;
}): RealPortfolioSummary {
  const { investments, portfolio, inflationRows, source, todayIso } = params;

  const sorted = [...investments].sort((a, b) => a.date.localeCompare(b.date));
  const lotsByAsset = new Map<
    InvestmentAsset,
    { quantity: number; lots: Array<{ date: string; principal: number }> }
  >();

  for (const tx of sorted) {
    const state = lotsByAsset.get(tx.asset) ?? { quantity: 0, lots: [] };
    if (tx.action === 'buy') {
      state.quantity += tx.quantity;
      state.lots.push({ date: tx.date, principal: tx.total_paid });
    } else if (tx.action === 'sell' && state.quantity > 0) {
      const sellQty = Math.min(state.quantity, tx.quantity);
      const ratio = (state.quantity - sellQty) / state.quantity;
      state.quantity -= sellQty;
      state.lots = state.lots
        .map((lot) => ({ ...lot, principal: lot.principal * ratio }))
        .filter((lot) => lot.principal > 0.0001);
    }
    lotsByAsset.set(tx.asset, state);
  }

  const byAsset: Record<string, RealPositionMetrics> = {};
  let totalAdjustedCostBasis = 0;
  let totalMonthsAppliedAny = 0;

  for (const pos of portfolio.positions) {
    const state = lotsByAsset.get(pos.asset);
    let adjustedCost = 0;
    let maxMonthsApplied = 0;

    if (state && state.lots.length > 0) {
      for (const lot of state.lots) {
        const res = calculateInflationFactor(lot.date, todayIso, inflationRows, source);
        adjustedCost += lot.principal * res.factor;
        if (res.monthsApplied > maxMonthsApplied) {
          maxMonthsApplied = res.monthsApplied;
        }
      }
    } else {
      const res = calculateInflationFactor(
        pos.earliestBuyDate,
        todayIso,
        inflationRows,
        source
      );
      adjustedCost = pos.totalPrincipalPaid * res.factor;
      maxMonthsApplied = res.monthsApplied;
    }

    totalMonthsAppliedAny += maxMonthsApplied;
    totalAdjustedCostBasis += adjustedCost;

    const effectiveInflationFactor =
      pos.totalPrincipalPaid > 0 ? adjustedCost / pos.totalPrincipalPaid : 1;
    const realPnL = pos.currentMarketValue - adjustedCost;
    const realReturnPct = adjustedCost > 0 ? (realPnL / adjustedCost) * 100 : 0;

    byAsset[pos.asset] = {
      asset: pos.asset,
      inflationAdjustedCostBasis: adjustedCost,
      effectiveInflationFactor,
      cumulativeInflationPct: (effectiveInflationFactor - 1) * 100,
      realPnL,
      realReturnPct,
      monthsApplied: maxMonthsApplied,
    };
  }

  const totalRealPnL = portfolio.totalMarketValue - totalAdjustedCostBasis;
  const totalRealReturnPct =
    totalAdjustedCostBasis > 0 ? (totalRealPnL / totalAdjustedCostBasis) * 100 : 0;
  const cumulativeInflationPct =
    portfolio.totalPrincipalPaid > 0
      ? (totalAdjustedCostBasis / portfolio.totalPrincipalPaid - 1) * 100
      : 0;

  return {
    source,
    hasInflationData: totalMonthsAppliedAny > 0,
    totalAdjustedCostBasis,
    totalRealPnL,
    totalRealReturnPct,
    cumulativeInflationPct,
    byAsset,
  };
}
