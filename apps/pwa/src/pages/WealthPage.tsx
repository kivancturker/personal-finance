import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Coins,
  CreditCard,
  ExternalLink,
  Flame,
  Layers,
  Plus,
  RefreshCw,
  Target,
  Trash2,
} from 'lucide-react';
import type {
  Account,
  InflationRow,
  InflationSource,
  Installment,
  Investment,
  InvestmentAction,
  InvestmentAsset,
  MarketRate,
  RateType,
} from '@budget-os/shared';
import {
  deleteInflationRow,
  deleteInstallment,
  deleteInvestment,
  saveInflationRow,
  saveInstallment,
  saveInvestment,
  saveMarketRate,
} from '../db/sync';
import {
  calculateRealPortfolioSummary,
  formatShortDate,
  formatTry,
  INFLATION_SOURCE_LABELS,
  INFLATION_SOURCES,
  INVESTMENT_ASSET_LABELS,
  toIsoDate,
  type CardStatementForecast,
  type InflationReminder,
  type NetWorthSummary,
  type PortfolioSummary,
  type TaksitSummary,
} from '../domain';

interface WealthPageProps {
  netWorth: NetWorthSummary;
  portfolio: PortfolioSummary;
  taksit: TaksitSummary;
  cardForecasts: CardStatementForecast[];
  investments: Investment[];
  inflation: InflationRow[];
  inflationReminder: InflationReminder;
  accounts: Account[];
  latestRate: MarketRate;
  ziraatSpreadPct: number;
  cycleMonth: string;
  todayIso: string;
  onNotify: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

export function WealthPage({
  netWorth,
  portfolio,
  taksit,
  cardForecasts,
  investments,
  inflation,
  inflationReminder,
  accounts,
  latestRate,
  ziraatSpreadPct,
  cycleMonth,
  todayIso,
  onNotify,
}: WealthPageProps) {
  const [netWorthView, setNetWorthView] = useState<'market' | 'contribution'>('market');
  const [returnMode, setReturnMode] = useState<'nominal' | InflationSource>('nominal');

  // Inflation entry form
  const [showAddInflation, setShowAddInflation] = useState(false);
  const [infMonth, setInfMonth] = useState(() => inflationReminder.referenceMonth);
  const [infSource, setInfSource] = useState<InflationSource>('TUIK');
  const [infPct, setInfPct] = useState('');
  const [infUrl, setInfUrl] = useState('');
  const [infNote, setInfNote] = useState('');

  // Market rates editor
  const [showRatesEditor, setShowRatesEditor] = useState(false);
  const [rateUsd, setRateUsd] = useState(String(latestRate.usd_try));
  const [rateEur, setRateEur] = useState(String(latestRate.eur_try));
  const [rateGold, setRateGold] = useState(String(latestRate.gold_gram_try));
  const [rateSilver, setRateSilver] = useState(String(latestRate.silver_gram_try));
  const [rateType, setRateType] = useState<RateType>(latestRate.rate_type);

  // Add Taksit form
  const [showAddTaksit, setShowAddTaksit] = useState(false);
  const [tItem, setTItem] = useState('');
  const [tProvider, setTProvider] = useState(
    () =>
      accounts.find((a) => a.account_type === 'credit_card')?.account_name ??
      'Ziraat Bankkart'
  );
  const [tTotal, setTTotal] = useState('');
  const [tMonths, setTMonths] = useState('6');
  const [tStartMonth, setTStartMonth] = useState(cycleMonth);
  const [tMandatory, setTMandatory] = useState(false);
  const [tReason, setTReason] = useState('Impulse');

  // Add Investment form
  const [showAddInv, setShowAddInv] = useState(false);
  const [invDate, setInvDate] = useState(() => toIsoDate(new Date()));
  const [invAsset, setInvAsset] = useState<InvestmentAsset>('gold_gram');
  const [invAction, setInvAction] = useState<InvestmentAction>('buy');
  const [invQty, setInvQty] = useState('');
  const [invUnitPrice, setInvUnitPrice] = useState(String(latestRate.gold_gram_try));
  const [invCommission, setInvCommission] = useState('0');
  const [invBank, setInvBank] = useState('Ziraat Bank');

  useEffect(() => {
    const defaultCard =
      accounts.find((a) => a.account_type === 'credit_card')?.account_name ??
      accounts[0]?.account_name;
    if (defaultCard && (!tProvider || !accounts.some((a) => a.account_name === tProvider))) {
      setTProvider(defaultCard);
    }
  }, [accounts, tProvider]);

  const realPortfolio = useMemo(() => {
    if (returnMode === 'nominal') return null;
    return calculateRealPortfolioSummary({
      investments,
      portfolio,
      inflationRows: inflation,
      source: returnMode,
      todayIso,
    });
  }, [returnMode, investments, portfolio, inflation, todayIso]);

  const sortedInflation = useMemo(
    () =>
      [...inflation].sort((a, b) => {
        if (b.month !== a.month) return b.month.localeCompare(a.month);
        return a.source.localeCompare(b.source);
      }),
    [inflation]
  );

  const handleSaveInflation = async (e: React.FormEvent) => {
    e.preventDefault();
    const pct = parseFloat(infPct.replace(',', '.'));
    if (!infMonth || Number.isNaN(pct)) return;

    await saveInflationRow({
      month: infMonth,
      source: infSource,
      monthly_pct: pct,
      source_url: infUrl.trim(),
      credibility_note: infNote.trim(),
    });
    setInfPct('');
    setInfUrl('');
    setInfNote('');
    setShowAddInflation(false);
    onNotify(
      `Saved ${INFLATION_SOURCE_LABELS[infSource]} inflation for ${infMonth} (${pct}%)`,
      'success'
    );
  };

  const activeNetWorthValue =
    netWorthView === 'market' ? netWorth.marketNetWorth : netWorth.contributionNetWorth;
  const activeProgressPct =
    netWorth.milestoneTarget > 0
      ? Math.min(100, Math.max(0, (activeNetWorthValue / netWorth.milestoneTarget) * 100))
      : 0;

  const handleSaveRates = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveMarketRate({
      date: toIsoDate(new Date()),
      usd_try: Number(rateUsd) || latestRate.usd_try,
      eur_try: Number(rateEur) || latestRate.eur_try,
      gold_gram_try: Number(rateGold) || latestRate.gold_gram_try,
      silver_gram_try: Number(rateSilver) || latestRate.silver_gram_try,
      rate_type: rateType,
    });
    setShowRatesEditor(false);
    onNotify('Updated Market Rates for today', 'success');
  };

  const handleAddTaksit = async (e: React.FormEvent) => {
    e.preventDefault();
    const total = parseFloat(tTotal.replace(',', '.'));
    const months = Math.max(1, parseInt(tMonths, 10) || 1);
    if (!tItem.trim() || !total || total <= 0) return;

    await saveInstallment({
      item_name: tItem.trim(),
      provider: tProvider.trim() || 'Ziraat Bankkart',
      total_amount: total,
      total_months: months,
      monthly_amount: Math.round((total / months) * 100) / 100,
      start_month: tStartMonth || cycleMonth,
      is_mandatory: tMandatory,
      reason: tMandatory ? 'Essentials' : tReason.trim() || 'Impulse',
      is_private: false,
    });
    setTItem('');
    setTTotal('');
    setShowAddTaksit(false);
    onNotify(`Added ${months}-month taksit for "${tItem.trim()}"`, 'success');
  };

  const handleAddInvestment = async (e: React.FormEvent) => {
    e.preventDefault();
    const qty = parseFloat(invQty.replace(',', '.'));
    const unit = parseFloat(invUnitPrice.replace(',', '.'));
    const comm = parseFloat(invCommission.replace(',', '.')) || 0;
    if (!qty || qty <= 0 || !unit || unit <= 0) return;

    const totalPaid = Math.round((qty * unit + comm) * 100) / 100;
    await saveInvestment({
      date: invDate,
      asset: invAsset,
      action: invAction,
      quantity: qty,
      unit_price: unit,
      commission_fee: comm,
      total_paid: totalPaid,
      bank: invBank.trim() || 'Ziraat Bank',
      is_private: false,
    });
    setInvQty('');
    setInvCommission('0');
    setShowAddInv(false);
    onNotify(
      `Logged ${invAction} ${qty} ${INVESTMENT_ASSET_LABELS[invAsset]} (${formatTry(totalPaid)})`,
      'success'
    );
  };

  const maxForecastBurden = Math.max(
    1,
    ...taksit.forecast6Months.map((p) => p.monthlyBurden)
  );

  const recentInvestments = [...investments]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 12);

  return (
    <div className="space-y-4 lg:space-y-6">
      {/* Top 12-Col Hero Row: Net Worth Milestone (7) + Ziraat Statement Forecast (5) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start lg:gap-6">
        {/* ₺40k -> ₺100k Net Worth Milestone Card */}
        <section className="rounded-3xl border border-slate-200 bg-gradient-to-br from-white via-white to-emerald-50/40 p-5 shadow-sm dark:border-slate-800 dark:from-slate-900 dark:via-slate-900 dark:to-emerald-950/20 lg:col-span-7 lg:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                <Target className="h-4 w-4" />
                <span>Net Worth Milestone · Pluxee Excluded</span>
              </div>
              <p className="tabular-nums mt-1.5 text-4xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                {formatTry(Math.round(activeNetWorthValue))}
              </p>
              <p className="tabular-nums mt-1 text-xs text-slate-500 dark:text-slate-400">
                Goal: {formatTry(netWorth.milestoneTarget)} ·{' '}
                <strong>{activeProgressPct.toFixed(1)}%</strong> reached
                {netWorth.estimatedMonthsToMilestone !== null &&
                  netWorth.remainingToMilestone > 0 && (
                    <> · ~{netWorth.estimatedMonthsToMilestone} mo at savings pace</>
                  )}
              </p>
            </div>

            {/* Market Value vs Contribution Toggle */}
            <div className="grid grid-cols-2 rounded-xl border border-slate-200 bg-slate-100 p-0.5 text-xs font-bold dark:border-slate-800 dark:bg-slate-950">
              <button
                type="button"
                onClick={() => setNetWorthView('market')}
                className={`rounded-lg px-3 py-1.5 transition ${
                  netWorthView === 'market'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                    : 'text-slate-500'
                }`}
              >
                Market Value
              </button>
              <button
                type="button"
                onClick={() => setNetWorthView('contribution')}
                className={`rounded-lg px-3 py-1.5 transition ${
                  netWorthView === 'contribution'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                    : 'text-slate-500'
                }`}
              >
                Contribution
              </button>
            </div>
          </div>

          {/* Progress Bar */}
          <div className="mt-4">
            <div className="h-3 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all duration-500"
                style={{ width: `${activeProgressPct}%` }}
              />
            </div>
            <div className="mt-1.5 flex justify-between text-[11px] font-medium text-slate-500">
              <span className="tabular-nums">Day-0: {formatTry(Math.round(netWorth.startingNetWorth))}</span>
              <span className="tabular-nums">
                {netWorth.remainingToMilestone > 0
                  ? `${formatTry(Math.round(netWorth.remainingToMilestone))} to go`
                  : 'Milestone Reached!'}
              </span>
            </div>
          </div>

          {/* Purchasing Power Secondary Readout (Market Value View) or Contribution Breakdown */}
          {netWorthView === 'market' ? (
            <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-2xl border border-amber-500/25 bg-amber-500/10 p-3">
                <p className="text-[10px] font-bold uppercase text-amber-700 dark:text-amber-300">
                  Gold Power
                </p>
                <p className="tabular-nums mt-0.5 text-base font-extrabold text-amber-900 dark:text-amber-100">
                  {netWorth.netWorthInGoldGrams.toFixed(1)} g
                </p>
                <p className="text-[10px] text-amber-700/75 dark:text-amber-300/75">
                  gram gold
                </p>
              </div>

              <div className="rounded-2xl border border-sky-500/25 bg-sky-500/10 p-3">
                <p className="text-[10px] font-bold uppercase text-sky-700 dark:text-sky-300">
                  USD Power
                </p>
                <p className="tabular-nums mt-0.5 text-base font-extrabold text-sky-900 dark:text-sky-100">
                  ${Math.round(netWorth.netWorthInUsd).toLocaleString('en-US')}
                </p>
                <p className="text-[10px] text-sky-700/75 dark:text-sky-300/75">
                  @ ₺{latestRate.usd_try.toFixed(2)}
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                <p className="text-[10px] font-bold uppercase text-slate-500">Assets</p>
                <p className="tabular-nums mt-0.5 text-base font-extrabold text-emerald-600 dark:text-emerald-400">
                  {formatTry(
                    Math.round(netWorth.cashBalances + netWorth.totalInvestmentMarketValue)
                  )}
                </p>
                <p className="text-[10px] text-slate-400">Cash + Invest</p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                <p className="text-[10px] font-bold uppercase text-slate-500">Liabilities</p>
                <p className="tabular-nums mt-0.5 text-base font-extrabold text-rose-500">
                  -{formatTry(
                    Math.round(netWorth.totalCardDebt + netWorth.remainingTaksitLiability)
                  )}
                </p>
                <p className="text-[10px] text-slate-400">Cards + Taksit</p>
              </div>
            </div>
          ) : (
            <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                <p className="text-[10px] font-bold uppercase text-slate-500">Day-0 Base</p>
                <p className="tabular-nums mt-0.5 text-base font-extrabold">
                  {formatTry(Math.round(netWorth.startingNetWorth))}
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                <p className="text-[10px] font-bold uppercase text-slate-500">Cash Delta</p>
                <p className="tabular-nums mt-0.5 text-base font-extrabold text-emerald-500">
                  {formatTry(Math.round(netWorth.cumulativeCashSaved), { signed: true })}
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                <p className="text-[10px] font-bold uppercase text-slate-500">Invest Principal</p>
                <p className="tabular-nums mt-0.5 text-base font-extrabold">
                  {formatTry(Math.round(netWorth.totalInvestmentPrincipal))}
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                <p className="text-[10px] font-bold uppercase text-slate-500">Taksit Left</p>
                <p className="tabular-nums mt-0.5 text-base font-extrabold text-rose-500">
                  -{formatTry(Math.round(netWorth.remainingTaksitLiability))}
                </p>
              </div>
            </div>
          )}
        </section>

        {/* Ziraat Bankkart Statement Forecast */}
        <section className="space-y-3 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900/80 lg:col-span-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-sky-500" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Card Statement Forecast
              </h2>
            </div>
            <span className="text-[11px] font-semibold text-slate-400">
              Hesap Kesim &amp; Son Ödeme
            </span>
          </div>

          {cardForecasts.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">
              No credit card accounts found. Add Ziraat Bankkart in Accounts.
            </p>
          ) : (
            cardForecasts.map((cf) => (
              <div
                key={cf.account.id}
                className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/70"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-slate-900 dark:text-white">
                      {cf.account.account_name}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      Cut: <strong>{formatShortDate(cf.nextStatementDate)}</strong> · Due:{' '}
                      <strong>{formatShortDate(cf.nextDueDate)}</strong>
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] font-semibold uppercase text-slate-400">
                      Est. Statement
                    </p>
                    <p className="tabular-nums text-xl font-extrabold text-rose-500">
                      {formatTry(Math.round(cf.forecastedStatementTotal))}
                    </p>
                  </div>
                </div>

                <div className="mt-3 space-y-1 border-t border-slate-200 pt-2.5 text-xs dark:border-slate-800">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Current Card Balance</span>
                    <span className="tabular-nums font-semibold">
                      {formatTry(Math.round(cf.currentDebt))}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Window Variable Spend</span>
                    <span className="tabular-nums font-semibold">
                      {formatTry(Math.round(cf.unbilledExpensesInWindow))}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Recurring on Card</span>
                    <span className="tabular-nums font-semibold">
                      {formatTry(Math.round(cf.recurringOnCardMonthly))}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Active Taksit Monthly</span>
                    <span className="tabular-nums font-semibold text-amber-500">
                      {formatTry(Math.round(cf.activeTaksitOnCardMonthly))}
                    </span>
                  </div>
                </div>
              </div>
            ))
          )}
        </section>
      </div>

      {/* Bottom 12-Col Row: Investments Ledger (7) + Taksit / BNPL Tracker (5) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start lg:gap-6">
        {/* Investments Ledger (Gold, Silver, FX, Commissions & Ziraat Spread) */}
        <section className="space-y-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900/80 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <Coins className="h-4 w-4 text-amber-500" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Investments &amp; Ziraat Spread P&amp;L
                </h2>
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {latestRate.rate_type === 'ziraat_buy'
                  ? 'Using direct Ziraat buyback rates'
                  : `Applying -${ziraatSpreadPct}% Ziraat buyback spread over ${latestRate.rate_type.toUpperCase()} (${latestRate.date})`}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setRateUsd(String(latestRate.usd_try));
                  setRateEur(String(latestRate.eur_try));
                  setRateGold(String(latestRate.gold_gram_try));
                  setRateSilver(String(latestRate.silver_gram_try));
                  setRateType(latestRate.rate_type);
                  setShowRatesEditor((v) => !v);
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Rates
              </button>
              <button
                type="button"
                onClick={() => setShowAddInv((v) => !v)}
                className="inline-flex items-center gap-1 rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950"
              >
                <Plus className="h-3.5 w-3.5" />
                Buy / Sell
              </button>
            </div>
          </div>

          {/* Inline Market Rates Editor */}
          {showRatesEditor && (
            <form
              onSubmit={handleSaveRates}
              className="grid grid-cols-2 gap-2 rounded-2xl border border-sky-500/30 bg-slate-50 p-3.5 sm:grid-cols-5 dark:bg-slate-950"
            >
              <div>
                <label className="text-[10px] font-bold uppercase text-slate-500">Gold/g</label>
                <input
                  type="number"
                  step="0.01"
                  value={rateGold}
                  onChange={(e) => setRateGold(e.target.value)}
                  className="tabular-nums mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold uppercase text-slate-500">Silver/g</label>
                <input
                  type="number"
                  step="0.01"
                  value={rateSilver}
                  onChange={(e) => setRateSilver(e.target.value)}
                  className="tabular-nums mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold uppercase text-slate-500">USD/TRY</label>
                <input
                  type="number"
                  step="0.01"
                  value={rateUsd}
                  onChange={(e) => setRateUsd(e.target.value)}
                  className="tabular-nums mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold uppercase text-slate-500">EUR/TRY</label>
                <input
                  type="number"
                  step="0.01"
                  value={rateEur}
                  onChange={(e) => setRateEur(e.target.value)}
                  className="tabular-nums mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
                />
              </div>
              <div className="col-span-2 sm:col-span-1">
                <label className="text-[10px] font-bold uppercase text-slate-500">Type</label>
                <select
                  value={rateType}
                  onChange={(e) => setRateType(e.target.value as RateType)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
                >
                  <option value="tcmb">TCMB</option>
                  <option value="spot">Spot</option>
                  <option value="ziraat_buy">Ziraat Buy</option>
                </select>
              </div>
              <div className="col-span-2 flex justify-end gap-2 sm:col-span-5">
                <button
                  type="button"
                  onClick={() => setShowRatesEditor(false)}
                  className="px-2 py-1 text-xs text-slate-500"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-sky-500 px-3 py-1 text-xs font-bold text-slate-950"
                >
                  Save Today&apos;s Rates
                </button>
              </div>
            </form>
          )}

          {/* Add Investment Form */}
          {showAddInv && (
            <form
              onSubmit={handleAddInvestment}
              className="space-y-2.5 rounded-2xl border border-emerald-500/30 bg-slate-50 p-3.5 dark:bg-slate-950"
            >
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                <select
                  value={invAsset}
                  onChange={(e) => {
                    const a = e.target.value as InvestmentAsset;
                    setInvAsset(a);
                    if (a === 'gold_gram') setInvUnitPrice(String(latestRate.gold_gram_try));
                    else if (a === 'silver_gram')
                      setInvUnitPrice(String(latestRate.silver_gram_try));
                    else if (a === 'usd') setInvUnitPrice(String(latestRate.usd_try));
                    else if (a === 'eur') setInvUnitPrice(String(latestRate.eur_try));
                  }}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
                >
                  {Object.entries(INVESTMENT_ASSET_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>

                <select
                  value={invAction}
                  onChange={(e) => setInvAction(e.target.value as InvestmentAction)}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
                >
                  <option value="buy">Buy</option>
                  <option value="sell">Sell</option>
                </select>

                <input
                  type="date"
                  value={invDate}
                  onChange={(e) => setInvDate(e.target.value)}
                  className="col-span-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900 sm:col-span-1"
                />

                <input
                  type="number"
                  step="0.0001"
                  placeholder="Quantity (e.g. 5.0)"
                  value={invQty}
                  onChange={(e) => setInvQty(e.target.value)}
                  required
                  className="tabular-nums rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
                />

                <input
                  type="number"
                  step="0.01"
                  placeholder="Unit price (TRY)"
                  value={invUnitPrice}
                  onChange={(e) => setInvUnitPrice(e.target.value)}
                  required
                  className="tabular-nums rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
                />

                <input
                  type="number"
                  step="0.01"
                  placeholder="Commission + BSMV (₺)"
                  value={invCommission}
                  onChange={(e) => setInvCommission(e.target.value)}
                  className="tabular-nums rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
                />
              </div>

              <div className="flex items-center justify-between">
                <input
                  type="text"
                  placeholder="Bank (Ziraat Bank)"
                  value={invBank}
                  onChange={(e) => setInvBank(e.target.value)}
                  className="w-40 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-900"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddInv(false)}
                    className="px-2 py-1 text-xs text-slate-500"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="rounded-xl bg-emerald-500 px-3.5 py-1.5 text-xs font-bold text-slate-950"
                  >
                    Save Transaction
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Nominal vs. Real (Inflation-Adjusted) P&L Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-slate-50/80 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/60">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Return Basis
            </span>
            <div className="flex flex-wrap gap-1">
              {(['nominal', ...INFLATION_SOURCES] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setReturnMode(mode)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                    returnMode === mode
                      ? mode === 'nominal'
                        ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
                        : 'bg-amber-500 text-slate-950'
                      : 'text-slate-500 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:bg-slate-800'
                  }`}
                >
                  {mode === 'nominal' ? 'Nominal' : `Real (${INFLATION_SOURCE_LABELS[mode]})`}
                </button>
              ))}
            </div>
          </div>

          {realPortfolio && !realPortfolio.hasInflationData && (
            <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
              No {INFLATION_SOURCE_LABELS[realPortfolio.source]} inflation rows found for your
              holding dates yet — showing nominal cost until you log monthly rates below.
            </p>
          )}

          {/* Portfolio Summary Totals */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
              <p className="text-[10px] font-bold uppercase text-slate-500">Buyback Value</p>
              <p className="tabular-nums mt-0.5 text-lg font-extrabold text-slate-900 dark:text-white">
                {formatTry(Math.round(portfolio.totalMarketValue))}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
              <p className="text-[10px] font-bold uppercase text-slate-500">
                {realPortfolio
                  ? `${INFLATION_SOURCE_LABELS[realPortfolio.source]}-Adj. Cost`
                  : 'Total Cost + Fees'}
              </p>
              <p className="tabular-nums mt-0.5 text-lg font-extrabold">
                {formatTry(
                  Math.round(
                    realPortfolio
                      ? realPortfolio.totalAdjustedCostBasis
                      : portfolio.totalPrincipalPaid
                  )
                )}
              </p>
              {realPortfolio && realPortfolio.hasInflationData && (
                <p className="tabular-nums text-[10px] text-amber-600 dark:text-amber-400">
                  +{realPortfolio.cumulativeInflationPct.toFixed(1)}% compounded CPI
                </p>
              )}
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
              <p className="text-[10px] font-bold uppercase text-slate-500">
                {realPortfolio
                  ? `Real P&L (${INFLATION_SOURCE_LABELS[realPortfolio.source]})`
                  : 'Nominal Net P&L'}
              </p>
              {(() => {
                const displayPnL = realPortfolio
                  ? realPortfolio.totalRealPnL
                  : portfolio.totalNominalPnL;
                const displayPct = realPortfolio
                  ? realPortfolio.totalRealReturnPct
                  : portfolio.totalNominalReturnPct;
                return (
                  <>
                    <p
                      className={`tabular-nums mt-0.5 text-lg font-extrabold ${
                        displayPnL >= 0 ? 'text-emerald-500' : 'text-rose-500'
                      }`}
                    >
                      {formatTry(Math.round(displayPnL), { signed: true })}
                    </p>
                    <p className="tabular-nums text-[10px] text-slate-400">
                      {displayPct >= 0 ? '+' : ''}
                      {displayPct.toFixed(1)}% · Fees ₺{Math.round(portfolio.totalCommissions)}
                    </p>
                  </>
                );
              })()}
            </div>
          </div>

          {/* Open Positions */}
          {portfolio.positions.length === 0 ? (
            <p className="py-4 text-center text-xs text-slate-500">
              No investment positions yet. Log a Ziraat Gold/Silver/FX buy above.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {portfolio.positions.map((pos) => {
                const realPos = realPortfolio?.byAsset[pos.asset];
                const displayPnL = realPos ? realPos.realPnL : pos.nominalPnL;
                const displayReturnPct = realPos ? realPos.realReturnPct : pos.nominalReturnPct;

                return (
                  <div
                    key={pos.asset}
                    className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-950/60"
                  >
                    <div className="flex items-start justify-between">
                      <div>
                        <p className="text-sm font-bold text-slate-900 dark:text-white">
                          {pos.label}
                        </p>
                        <p className="tabular-nums text-xs text-slate-500">
                          Qty: <strong>{pos.quantity}</strong>
                        </p>
                      </div>
                      <span
                        className={`tabular-nums inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-bold ${
                          displayPnL >= 0
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                            : 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
                        }`}
                      >
                        {displayPnL >= 0 ? (
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        ) : (
                          <ArrowDownRight className="h-3.5 w-3.5" />
                        )}
                        {displayReturnPct.toFixed(1)}%
                      </span>
                    </div>

                    <div className="mt-2.5 space-y-1 text-xs">
                      <div className="flex justify-between">
                        <span className="text-slate-500">Break-Even (incl. fee)</span>
                        <span className="tabular-nums font-semibold">
                          ₺{pos.breakEvenUnitPrice.toFixed(2)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Eff. Ziraat Buyback</span>
                        <span className="tabular-nums font-semibold">
                          ₺{pos.effectiveBuybackUnitPrice.toFixed(2)}
                        </span>
                      </div>
                      {realPos && realPos.monthsApplied > 0 && (
                        <div className="flex justify-between">
                          <span className="text-slate-500">
                            {INFLATION_SOURCE_LABELS[realPortfolio!.source]}-Adj. Basis (+
                            {realPos.cumulativeInflationPct.toFixed(1)}%)
                          </span>
                          <span className="tabular-nums font-semibold text-amber-600 dark:text-amber-400">
                            {formatTry(Math.round(realPos.inflationAdjustedCostBasis))}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between border-t border-slate-200 pt-1 dark:border-slate-800">
                        <span className="text-slate-500">
                          {realPos
                            ? `Real P&L (${INFLATION_SOURCE_LABELS[realPortfolio!.source]})`
                            : 'Net P&L'}
                        </span>
                        <span
                          className={`tabular-nums font-bold ${
                            displayPnL >= 0 ? 'text-emerald-500' : 'text-rose-500'
                          }`}
                        >
                          {formatTry(Math.round(displayPnL), { signed: true })}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Recent Investment Ledger */}
          {recentInvestments.length > 0 && (
            <div className="border-t border-slate-100 pt-3 dark:border-slate-800/80">
              <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Transaction Ledger
              </p>
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {recentInvestments.map((tx) => (
                  <div
                    key={tx.id}
                    className="flex items-center justify-between gap-2 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span
                        className={`mr-1.5 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                          tx.action === 'buy'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {tx.action}
                      </span>
                      <span className="font-bold">
                        {tx.quantity} {INVESTMENT_ASSET_LABELS[tx.asset]}
                      </span>
                      <span className="ml-1.5 text-slate-400">
                        {formatShortDate(tx.date)} · @₺{tx.unit_price}
                        {tx.commission_fee > 0 ? ` (+₺${tx.commission_fee} fee)` : ''}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="tabular-nums font-bold">
                        {formatTry(Math.round(tx.total_paid))}
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteInvestment(tx.id);
                          onNotify('Removed investment entry', 'info');
                        }}
                        className="text-slate-400 hover:text-rose-500"
                        aria-label="Delete investment"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Taksit / BNPL Tracker & Drop-Off Countdown */}
        <section className="space-y-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900/80 lg:col-span-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-amber-500" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Taksit / BNPL Tracker
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setShowAddTaksit((v) => !v)}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold dark:border-slate-800 dark:bg-slate-950"
            >
              <Plus className="h-3.5 w-3.5" />
              Taksit
            </button>
          </div>

          {showAddTaksit && (
            <form
              onSubmit={handleAddTaksit}
              className="space-y-2 rounded-2xl border border-amber-500/30 bg-slate-50 p-3 dark:bg-slate-950"
            >
              <input
                type="text"
                placeholder="Item (e.g. Noise-Canceling Headphones)"
                value={tItem}
                onChange={(e) => setTItem(e.target.value)}
                required
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  step="0.01"
                  placeholder="Total incl. vade farkı (₺)"
                  value={tTotal}
                  onChange={(e) => setTTotal(e.target.value)}
                  required
                  className="tabular-nums rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
                />
                <input
                  type="number"
                  min="1"
                  max="36"
                  placeholder="Months (e.g. 6)"
                  value={tMonths}
                  onChange={(e) => setTMonths(e.target.value)}
                  required
                  className="tabular-nums rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
                />
                <input
                  type="text"
                  placeholder="Provider (Ziraat Bankkart)"
                  value={tProvider}
                  onChange={(e) => setTProvider(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900"
                />
                <input
                  type="month"
                  value={tStartMonth}
                  onChange={(e) => setTStartMonth(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900"
                />
              </div>
              <div className="flex items-center justify-between gap-2 text-xs">
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={tMandatory}
                    onChange={(e) => setTMandatory(e.target.checked)}
                  />
                  Mandatory
                </label>
                {!tMandatory && (
                  <input
                    type="text"
                    placeholder="Reason (Impulse)"
                    value={tReason}
                    onChange={(e) => setTReason(e.target.value)}
                    className="w-32 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs dark:border-slate-800 dark:bg-slate-900"
                  />
                )}
                <button
                  type="submit"
                  className="rounded-xl bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950"
                >
                  Save
                </button>
              </div>
            </form>
          )}

          {/* Monthly Burden + Drop-Off Countdown */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
              <p className="text-[10px] font-bold uppercase text-slate-500">Monthly Burden</p>
              <p className="tabular-nums mt-0.5 text-xl font-extrabold text-amber-500">
                {formatTry(Math.round(taksit.monthlyBurden))}
              </p>
              <p className="tabular-nums text-[10px] text-slate-400">
                Total left: {formatTry(Math.round(taksit.totalRemainingLiability))}
              </p>
            </div>
            <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/10 p-3">
              <p className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300">
                Drop-Off Relief
              </p>
              {taksit.nextDropOffMonth ? (
                <>
                  <p className="tabular-nums mt-0.5 text-lg font-extrabold text-emerald-700 dark:text-emerald-300">
                    -{formatTry(Math.round(taksit.nextDropOffAmount))}/mo
                  </p>
                  <p className="text-[10px] text-emerald-700/80 dark:text-emerald-300/80">
                    in {taksit.monthsUntilNextDrop} mo ({taksit.nextDropOffMonth})
                  </p>
                </>
              ) : (
                <p className="mt-1 text-xs font-bold text-emerald-600 dark:text-emerald-300">
                  Debt-free!
                </p>
              )}
            </div>
          </div>

          {/* 6-Month Taksit Burden Mini-Chart */}
          {taksit.monthlyBurden > 0 && (
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
              <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                6-Month Burden Forecast
              </p>
              <div className="grid grid-cols-6 items-end gap-2 h-20">
                {taksit.forecast6Months.map((pt) => {
                  const pct = Math.round((pt.monthlyBurden / maxForecastBurden) * 100);
                  return (
                    <div key={pt.month} className="flex flex-col items-center gap-1">
                      <div className="flex h-12 w-full items-end rounded-lg bg-slate-200/70 p-0.5 dark:bg-slate-800">
                        <div
                          className={`w-full rounded-md transition-all ${
                            pt.dropFromPrevious > 0 ? 'bg-emerald-500' : 'bg-amber-500'
                          }`}
                          style={{ height: `${Math.max(4, pct)}%` }}
                          title={`${pt.month}: ${formatTry(Math.round(pt.monthlyBurden))}`}
                        />
                      </div>
                      <span className="tabular-nums text-[9px] font-semibold text-slate-500">
                        {pt.month.slice(5)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Active Installments List */}
          {taksit.activeItems.length === 0 ? (
            <p className="py-3 text-center text-xs text-slate-500">
              No active taksit or BNPL installments.
            </p>
          ) : (
            <div className="space-y-2">
              {taksit.activeItems.map((st) => (
                <div
                  key={st.installment.id}
                  className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="truncate text-sm font-bold text-slate-900 dark:text-white">
                          {st.installment.item_name}
                        </p>
                        {!st.installment.is_mandatory && (
                          <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-rose-600 dark:text-rose-300">
                            {st.installment.reason || 'Impulse'}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {st.installment.provider} · {st.remainingMonths}/
                        {st.installment.total_months} mo left · Ends {st.endMonth}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <div className="text-right">
                        <p className="tabular-nums text-sm font-extrabold text-amber-500">
                          {formatTry(Math.round(st.installment.monthly_amount))}/mo
                        </p>
                        <p className="tabular-nums text-[10px] text-slate-400">
                          {formatTry(Math.round(st.remainingLiability))} left
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteInstallment(st.installment.id);
                          onNotify(`Removed ${st.installment.item_name}`, 'info');
                        }}
                        className="rounded-lg p-1 text-slate-400 hover:text-rose-500"
                        aria-label="Delete taksit"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Multi-Source Monthly Inflation Ledger (TÜİK / ENAG / İTO) */}
      <section
        id="inflation-ledger"
        className="space-y-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900/80"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Flame className="h-4 w-4 text-amber-500" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Multi-Source Inflation Rates (TÜİK / ENAG / İTO)
              </h2>
              {inflationReminder.shouldRemind && (
                <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                  {inflationReminder.referenceMonth} missing:{' '}
                  {inflationReminder.missingSources.map((s) => INFLATION_SOURCE_LABELS[s]).join(', ')}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Powers compounded real-return P&amp;L on your investments. Log monthly rates after the
              3rd/4th of each month (or via Gemini MCP).
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAddInflation((v) => !v)}
            className="inline-flex items-center gap-1 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs font-bold text-amber-700 dark:text-amber-300"
          >
            <Plus className="h-3.5 w-3.5" />
            Log Monthly Rate
          </button>
        </div>

        {showAddInflation && (
          <form
            onSubmit={handleSaveInflation}
            className="grid grid-cols-1 gap-2.5 rounded-2xl border border-amber-500/30 bg-slate-50 p-3.5 sm:grid-cols-6 dark:bg-slate-950"
          >
            <div className="sm:col-span-2">
              <label className="text-[10px] font-bold uppercase text-slate-500">Month</label>
              <input
                type="month"
                value={infMonth}
                onChange={(e) => setInfMonth(e.target.value)}
                required
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="text-[10px] font-bold uppercase text-slate-500">Source</label>
              <select
                value={infSource}
                onChange={(e) => setInfSource(e.target.value as InflationSource)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
              >
                {INFLATION_SOURCES.map((s) => (
                  <option key={s} value={s}>
                    {INFLATION_SOURCE_LABELS[s]}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="text-[10px] font-bold uppercase text-slate-500">
                Monthly Change (%)
              </label>
              <input
                type="number"
                step="0.01"
                placeholder="e.g. 2.88"
                value={infPct}
                onChange={(e) => setInfPct(e.target.value)}
                required
                className="tabular-nums mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="text-[10px] font-bold uppercase text-slate-500">
                Source URL (optional)
              </label>
              <input
                type="url"
                placeholder="https://data.tuik.gov.tr/..."
                value={infUrl}
                onChange={(e) => setInfUrl(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="text-[10px] font-bold uppercase text-slate-500">
                Credibility / Release Note
              </label>
              <input
                type="text"
                placeholder="e.g. Official TÜİK CPI press release"
                value={infNote}
                onChange={(e) => setInfNote(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900"
              />
            </div>
            <div className="flex justify-end gap-2 sm:col-span-6">
              <button
                type="button"
                onClick={() => setShowAddInflation(false)}
                className="px-3 py-1.5 text-xs font-semibold text-slate-500"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-amber-500 px-4 py-1.5 text-xs font-bold text-slate-950"
              >
                Save Rate
              </button>
            </div>
          </form>
        )}

        {sortedInflation.length === 0 ? (
          <p className="py-3 text-center text-xs text-slate-500">
            No monthly inflation rows logged yet. Add TÜİK, ENAG, or İTO rates to unlock Real P&amp;L.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {sortedInflation.map((row) => (
              <div
                key={row.id}
                className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/60"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono font-bold text-slate-900 dark:text-white">
                      {row.month}
                    </span>
                    <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                      {INFLATION_SOURCE_LABELS[row.source]}
                    </span>
                    {row.source_url && /^https?:\/\//i.test(row.source_url) && (
                      <a
                        href={row.source_url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-slate-400 hover:text-emerald-500"
                        title="Open source URL"
                      >
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                  {row.credibility_note && (
                    <p className="mt-0.5 truncate text-[11px] text-slate-500">
                      {row.credibility_note}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="tabular-nums text-sm font-extrabold text-amber-600 dark:text-amber-400">
                    +{row.monthly_pct.toFixed(2)}%
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteInflationRow(row.id);
                      onNotify(`Deleted ${row.month} ${INFLATION_SOURCE_LABELS[row.source]}`, 'info');
                    }}
                    className="text-slate-400 hover:text-rose-500"
                    aria-label="Delete inflation row"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
