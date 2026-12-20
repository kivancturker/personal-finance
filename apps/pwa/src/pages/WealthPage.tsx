import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Building2,
  Coins,
  CreditCard,
  ExternalLink,
  Flame,
  Layers,
  Percent,
  Plus,
  RefreshCw,
  Target,
  Trash2,
} from 'lucide-react';
import type {
  Account,
  BankMetalQuote,
  InflationRow,
  InflationSource,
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
  saveAccount,
  saveConfigKey,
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
  isAccountActive,
  toIsoDate,
  type CardStatementForecast,
  type InflationReminder,
  type NetWorthSummary,
  type PortfolioSummary,
  type TaksitSummary,
} from '../domain';
import type { PrivacyMaskState } from '../hooks/usePrivacyMask';
import { InvestmentPriceChart } from '../components/InvestmentPriceChart';
import { MaskedAmount, ProvenanceBadge } from '../components/PrivacyMask';

interface WealthPageProps {
  netWorth: NetWorthSummary;
  portfolio: PortfolioSummary;
  taksit: TaksitSummary;
  cardForecasts: CardStatementForecast[];
  investments: Investment[];
  marketRates: MarketRate[];
  inflation: InflationRow[];
  inflationReminder: InflationReminder;
  accounts: Account[];
  latestRate: MarketRate;
  ziraatSpreadPct: number;
  bankSpreads: Record<string, number>;
  bankMetalQuotes: Record<string, BankMetalQuote>;
  cycleMonth: string;
  todayIso: string;
  privacy: PrivacyMaskState;
  onNotify: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

export function WealthPage({
  netWorth,
  portfolio,
  taksit,
  cardForecasts,
  investments,
  marketRates,
  inflation,
  inflationReminder,
  accounts,
  latestRate,
  ziraatSpreadPct,
  bankSpreads,
  bankMetalQuotes,
  cycleMonth,
  todayIso,
  privacy,
  onNotify,
}: WealthPageProps) {
  const activeCreditCards = useMemo(
    () => accounts.filter((a) => a.account_type === 'credit_card' && isAccountActive(a)),
    [accounts]
  );

  const knownBanks = useMemo(() => {
    const set = new Set<string>(['Ziraat Bank', 'DenizBank']);
    for (const a of accounts) if (a.bank_name) set.add(a.bank_name);
    for (const tx of investments) if (tx.bank) set.add(tx.bank);
    for (const b of Object.keys(bankMetalQuotes)) set.add(b);
    return Array.from(set);
  }, [accounts, investments, bankMetalQuotes]);

  const [netWorthView, setNetWorthView] = useState<'market' | 'contribution'>('market');
  const [returnMode, setReturnMode] = useState<'nominal' | InflationSource>('nominal');

  // Card interest quick editor
  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [editCardRate, setEditCardRate] = useState('');
  const [editCardUnpaid, setEditCardUnpaid] = useState('');

  // Inflation entry form
  const [showAddInflation, setShowAddInflation] = useState(false);
  const [infMonth, setInfMonth] = useState(() => inflationReminder.referenceMonth);
  const [infSource, setInfSource] = useState<InflationSource>('TUIK');
  const [infPct, setInfPct] = useState('');
  const [infUrl, setInfUrl] = useState('');
  const [infNote, setInfNote] = useState('');

  // Market rates + Per-bank metal quotes editor
  const [showRatesEditor, setShowRatesEditor] = useState(false);
  const [rateUsd, setRateUsd] = useState(String(latestRate.usd_try));
  const [rateEur, setRateEur] = useState(String(latestRate.eur_try));
  const [rateGold, setRateGold] = useState(String(latestRate.gold_gram_try));
  const [rateSilver, setRateSilver] = useState(String(latestRate.silver_gram_try));
  const [rateType, setRateType] = useState<RateType>(latestRate.rate_type);

  const [showBankQuoteEditor, setShowBankQuoteEditor] = useState(false);
  const [quoteBank, setQuoteBank] = useState(() => knownBanks[0] ?? 'Ziraat Bank');
  const [quoteGoldBuy, setQuoteGoldBuy] = useState('');
  const [quoteGoldSell, setQuoteGoldSell] = useState('');
  const [quoteSilverBuy, setQuoteSilverBuy] = useState('');
  const [quoteSilverSell, setQuoteSilverSell] = useState('');
  const [quoteSpreadPct, setQuoteSpreadPct] = useState('1.8');

  // Add Taksit form
  const [showAddTaksit, setShowAddTaksit] = useState(false);
  const [tItem, setTItem] = useState('');
  const [tProvider, setTProvider] = useState(
    () => activeCreditCards[0]?.account_name ?? 'Ziraat Bankkart'
  );
  const [tCustomProvider, setTCustomProvider] = useState('');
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
  const [invBank, setInvBank] = useState(() => knownBanks[0] ?? 'Ziraat Bank');

  useEffect(() => {
    if (
      activeCreditCards.length > 0 &&
      tProvider !== '__custom__' &&
      !activeCreditCards.some((a) => a.account_name === tProvider)
    ) {
      setTProvider(activeCreditCards[0].account_name);
    }
  }, [activeCreditCards, tProvider]);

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

  const handleSaveCardInterest = async (card: Account) => {
    const rate = parseFloat(editCardRate.replace(',', '.'));
    const unpaid = parseFloat(editCardUnpaid.replace(',', '.'));
    await saveAccount({
      ...card,
      monthly_interest_rate_pct: !Number.isNaN(rate) && rate >= 0 ? rate : 0,
      unpaid_statement_balance: !Number.isNaN(unpaid) && unpaid >= 0 ? unpaid : 0,
    });
    setEditingCardId(null);
    onNotify(`Updated revolving interest settings for ${card.account_name}`, 'success');
  };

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

  const handleSaveBankQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    const bankKey = quoteBank.trim();
    if (!bankKey) return;
    const goldBuy = parseFloat(quoteGoldBuy.replace(',', '.'));
    const goldSell = parseFloat(quoteGoldSell.replace(',', '.'));
    const silverBuy = parseFloat(quoteSilverBuy.replace(',', '.'));
    const silverSell = parseFloat(quoteSilverSell.replace(',', '.'));
    const spread = parseFloat(quoteSpreadPct.replace(',', '.'));

    if (!Number.isNaN(spread) && spread >= 0) {
      await saveConfigKey('bank_spreads', { ...bankSpreads, [bankKey]: spread });
    }

    const nextQuote: BankMetalQuote = {
      bank_name: bankKey,
      date: todayIso,
      gold_buy_try: !Number.isNaN(goldBuy) && goldBuy > 0 ? goldBuy : undefined,
      gold_sell_try: !Number.isNaN(goldSell) && goldSell > 0 ? goldSell : undefined,
      silver_buy_try: !Number.isNaN(silverBuy) && silverBuy > 0 ? silverBuy : undefined,
      silver_sell_try: !Number.isNaN(silverSell) && silverSell > 0 ? silverSell : undefined,
      updated_at: new Date().toISOString(),
      created_by: bankMetalQuotes[bankKey]?.created_by ?? 'user',
      updated_by: 'user',
    };

    await saveConfigKey('bank_metal_quotes', {
      ...bankMetalQuotes,
      [bankKey]: nextQuote,
    });
    setShowBankQuoteEditor(false);
    onNotify(`Saved ${bankKey} precious metal rates`, 'success');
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
    const providerFinal =
      tProvider === '__custom__' ? tCustomProvider.trim() || 'BNPL' : tProvider;
    if (!tItem.trim() || !total || total <= 0) return;

    await saveInstallment({
      item_name: tItem.trim(),
      provider: providerFinal,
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
    onNotify(`Added ${months}-month taksit on ${providerFinal}`, 'success');
  };

  const handleAddInvestment = async (e: React.FormEvent) => {
    e.preventDefault();
    const qty = parseFloat(invQty.replace(',', '.'));
    const unit = parseFloat(invUnitPrice.replace(',', '.'));
    const comm = Math.max(0, parseFloat(invCommission.replace(',', '.')) || 0);
    if (!qty || qty <= 0 || !unit || unit <= 0) return;

    // For buys: total_paid = gross + commission; for sells: net proceeds = gross - commission
    const totalAmount =
      invAction === 'buy'
        ? Math.round((qty * unit + comm) * 100) / 100
        : Math.round(Math.max(0, qty * unit - comm) * 100) / 100;

    await saveInvestment({
      date: invDate,
      asset: invAsset,
      action: invAction,
      quantity: qty,
      unit_price: unit,
      commission_fee: comm,
      total_paid: totalAmount,
      bank: invBank.trim() || 'Ziraat Bank',
      is_private: false,
    });
    setInvQty('');
    setInvCommission('0');
    setShowAddInv(false);
    onNotify(
      `Logged ${invAction} ${qty} ${INVESTMENT_ASSET_LABELS[invAsset]} (${formatTry(totalAmount)})`,
      'success'
    );
  };

  const maxForecastBurden = Math.max(
    1,
    ...taksit.forecast6Months.map((p) => p.monthlyBurden)
  );

  const recentInvestments = [...investments]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 15);

  return (
    <div className="space-y-4 lg:space-y-6">
      {/* Top 12-Col Hero Row: Net Worth Milestone (7) + Multi-Card Statement Forecast (5) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start lg:gap-6">
        {/* Net Worth Milestone Card (Censored by default per §9.2) */}
        <section className="rounded-3xl border border-slate-200 bg-gradient-to-br from-white via-white to-emerald-50/40 p-5 shadow-sm dark:border-slate-800 dark:from-slate-900 dark:via-slate-900 dark:to-emerald-950/20 lg:col-span-7 lg:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                <Target className="h-4 w-4" />
                <span>Net Worth Milestone · Meal Card Excluded</span>
              </div>
              <div className="mt-1.5">
                <MaskedAmount
                  value={formatTry(Math.round(activeNetWorthValue))}
                  maskKey="wealth_net_worth"
                  privacy={privacy}
                  className="tabular-nums text-4xl font-extrabold tracking-tight text-slate-900 dark:text-white"
                />
              </div>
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
              <span className="tabular-nums">
                Day-0:{' '}
                <MaskedAmount
                  value={formatTry(Math.round(netWorth.startingNetWorth))}
                  maskKey="wealth_net_worth"
                  privacy={privacy}
                  showToggle={false}
                />
              </span>
              <span className="tabular-nums">
                {netWorth.remainingToMilestone > 0 ? (
                  <MaskedAmount
                    value={`${formatTry(Math.round(netWorth.remainingToMilestone))} to go`}
                    maskKey="wealth_net_worth"
                    privacy={privacy}
                    showToggle={false}
                  />
                ) : (
                  'Milestone Reached!'
                )}
              </span>
            </div>
          </div>

          {netWorthView === 'market' ? (
            <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-2xl border border-amber-500/25 bg-amber-500/10 p-3">
                <p className="text-[10px] font-bold uppercase text-amber-700 dark:text-amber-300">
                  Gold Power
                </p>
                <p className="tabular-nums mt-0.5 text-base font-extrabold text-amber-900 dark:text-amber-100">
                  <MaskedAmount
                    value={`${netWorth.netWorthInGoldGrams.toFixed(1)} g`}
                    maskKey="wealth_net_worth"
                    privacy={privacy}
                    placeholder="••• g"
                    showToggle={false}
                  />
                </p>
                <p className="text-[10px] text-amber-700/75 dark:text-amber-300/75">gram gold</p>
              </div>

              <div className="rounded-2xl border border-sky-500/25 bg-sky-500/10 p-3">
                <p className="text-[10px] font-bold uppercase text-sky-700 dark:text-sky-300">
                  USD Power
                </p>
                <p className="tabular-nums mt-0.5 text-base font-extrabold text-sky-900 dark:text-sky-100">
                  <MaskedAmount
                    value={`$${Math.round(netWorth.netWorthInUsd).toLocaleString('en-US')}`}
                    maskKey="wealth_net_worth"
                    privacy={privacy}
                    placeholder="$••••"
                    showToggle={false}
                  />
                </p>
                <p className="text-[10px] text-sky-700/75 dark:text-sky-300/75">
                  @ ₺{latestRate.usd_try.toFixed(2)}
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                <p className="text-[10px] font-bold uppercase text-slate-500">Assets</p>
                <p className="tabular-nums mt-0.5 text-base font-extrabold text-emerald-600 dark:text-emerald-400">
                  <MaskedAmount
                    value={formatTry(
                      Math.round(netWorth.cashBalances + netWorth.totalInvestmentMarketValue)
                    )}
                    maskKey="wealth_assets"
                    privacy={privacy}
                    showToggle={false}
                  />
                </p>
                <p className="text-[10px] text-slate-400">Cash + Pocket + Inv</p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                <p className="text-[10px] font-bold uppercase text-slate-500">Liabilities</p>
                <p className="tabular-nums mt-0.5 text-base font-extrabold text-rose-500">
                  <MaskedAmount
                    value={`-${formatTry(
                      Math.round(netWorth.totalCardDebt + netWorth.remainingTaksitLiability)
                    )}`}
                    maskKey="wealth_liabilities"
                    privacy={privacy}
                    showToggle={false}
                  />
                </p>
                <p className="text-[10px] text-slate-400">Cards + Taksit</p>
              </div>
            </div>
          ) : (
            <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                <p className="text-[10px] font-bold uppercase text-slate-500">Day-0 Base</p>
                <p className="tabular-nums mt-0.5 text-base font-extrabold">
                  <MaskedAmount
                    value={formatTry(Math.round(netWorth.startingNetWorth))}
                    maskKey="wealth_net_worth"
                    privacy={privacy}
                    showToggle={false}
                  />
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                <p className="text-[10px] font-bold uppercase text-slate-500">Cash Delta</p>
                <p className="tabular-nums mt-0.5 text-base font-extrabold text-emerald-500">
                  <MaskedAmount
                    value={formatTry(Math.round(netWorth.cumulativeCashSaved), { signed: true })}
                    maskKey="wealth_net_worth"
                    privacy={privacy}
                    showToggle={false}
                  />
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                <p className="text-[10px] font-bold uppercase text-slate-500">Invest Principal</p>
                <p className="tabular-nums mt-0.5 text-base font-extrabold">
                  <MaskedAmount
                    value={formatTry(Math.round(netWorth.totalInvestmentPrincipal))}
                    maskKey="wealth_invest"
                    privacy={privacy}
                    showToggle={false}
                  />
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

        {/* Multi-Card Statement Forecast + Revolving Interest (KKDF + BSMV) */}
        <section className="space-y-3 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900/80 lg:col-span-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-sky-500" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Card Statement &amp; Interest Forecast
              </h2>
            </div>
            <span className="text-[11px] font-semibold text-slate-400">
              KKDF + BSMV (×1.30)
            </span>
          </div>

          {cardForecasts.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">
              No active credit card accounts found. Add a card in Accounts.
            </p>
          ) : (
            cardForecasts.map((cf) => {
              const isEditingThis = editingCardId === cf.account.id;
              return (
                <div
                  key={cf.account.id}
                  className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/70"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <p className="text-sm font-bold text-slate-900 dark:text-white">
                          {cf.account.account_name}
                        </p>
                        <ProvenanceBadge
                          createdBy={cf.account.created_by}
                          updatedBy={cf.account.updated_by}
                          sourceNote={cf.account.source_note}
                        />
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        Cut: <strong>{formatShortDate(cf.nextStatementDate)}</strong> · Due:{' '}
                        <strong>{formatShortDate(cf.nextDueDate)}</strong>
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] font-semibold uppercase text-slate-400">
                        Est. Statement
                      </p>
                      <MaskedAmount
                        value={formatTry(Math.round(cf.forecastedStatementTotal))}
                        maskKey={`card_stmt_${cf.account.id}`}
                        privacy={privacy}
                        className="tabular-nums text-xl font-extrabold text-rose-500"
                      />
                    </div>
                  </div>

                  <div className="mt-3 space-y-1 border-t border-slate-200 pt-2.5 text-xs dark:border-slate-800">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Current Debt (Güncel Borç)</span>
                      <span className="tabular-nums font-semibold">
                        <MaskedAmount
                          value={formatTry(Math.round(cf.currentDebt))}
                          maskKey={`card_stmt_${cf.account.id}`}
                          privacy={privacy}
                          showToggle={false}
                        />
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Bound Subscriptions / Recurring</span>
                      <span className="tabular-nums font-semibold">
                        {formatTry(Math.round(cf.recurringOnCardMonthly))}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">This Cycle&apos;s Taksit</span>
                      <span className="tabular-nums font-semibold text-amber-500">
                        {formatTry(Math.round(cf.activeTaksitOnCardMonthly))}
                      </span>
                    </div>
                    {cf.remainingFutureTaksitOnCard > 0 && (
                      <div className="flex justify-between">
                        <span className="text-slate-500">Remaining Future Taksit Liability</span>
                        <span className="tabular-nums font-semibold text-slate-600 dark:text-slate-300">
                          {formatTry(Math.round(cf.remainingFutureTaksitOnCard))}
                        </span>
                      </div>
                    )}

                    {/* Revolving Interest Readout */}
                    <div className="mt-2 rounded-xl border border-amber-500/25 bg-amber-500/10 px-2.5 py-2">
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1 font-bold text-amber-800 dark:text-amber-200">
                          <Percent className="h-3 w-3" />
                          Revolving Interest ({cf.monthlyInterestRatePct}% nom /{' '}
                          {cf.effectiveMonthlyInterestRatePct.toFixed(2)}% eff)
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            if (isEditingThis) {
                              setEditingCardId(null);
                            } else {
                              setEditingCardId(cf.account.id);
                              setEditCardRate(String(cf.monthlyInterestRatePct || ''));
                              setEditCardUnpaid(String(cf.unpaidStatementBalance || ''));
                            }
                          }}
                          className="text-[11px] font-bold text-amber-700 underline dark:text-amber-300"
                        >
                          {isEditingThis ? 'Close' : 'Edit'}
                        </button>
                      </div>
                      {cf.unpaidStatementBalance > 0 && (
                        <p className="tabular-nums mt-1 text-[11px] text-amber-900/85 dark:text-amber-100/85">
                          Unpaid: {formatTry(Math.round(cf.unpaidStatementBalance))} → Nominal{' '}
                          <strong>{formatTry(cf.nominalMonthlyInterest, { decimals: 2 })}</strong> ·
                          With 15% KKDF + 15% BSMV:{' '}
                          <strong className="text-rose-600 dark:text-rose-300">
                            {formatTry(cf.effectiveMonthlyInterest, { decimals: 2 })}
                          </strong>
                        </p>
                      )}
                      {isEditingThis && (
                        <div className="mt-2 grid grid-cols-3 gap-1.5">
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            placeholder="Rate % (4.25)"
                            value={editCardRate}
                            onChange={(e) => setEditCardRate(e.target.value)}
                            className="tabular-nums rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold dark:border-slate-700 dark:bg-slate-900"
                          />
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            placeholder="Unpaid ₺"
                            value={editCardUnpaid}
                            onChange={(e) => setEditCardUnpaid(e.target.value)}
                            className="tabular-nums rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold dark:border-slate-700 dark:bg-slate-900"
                          />
                          <button
                            type="button"
                            onClick={() => void handleSaveCardInterest(cf.account)}
                            className="rounded-lg bg-amber-500 px-2 py-1 text-xs font-extrabold text-slate-950"
                          >
                            Save
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </section>
      </div>

      {/* Bottom 12-Col Row: Investments Ledger & Interactive Chart (7) + Taksit / BNPL Tracker (5) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start lg:gap-6">
        {/* Investments Ledger (Gold, Silver, FX, Buy/Sell Commissions, Realized P&L & Per-Bank Prices) */}
        <section className="space-y-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900/80 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <Coins className="h-4 w-4 text-amber-500" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Investments, Commissions &amp; Per-Bank Metal Prices
                </h2>
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Realized vs. Unrealized P&amp;L · Default spread -{ziraatSpreadPct}% over{' '}
                {latestRate.rate_type.toUpperCase()} ({latestRate.date})
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const existing = bankMetalQuotes[quoteBank];
                  setQuoteGoldBuy(existing?.gold_buy_try ? String(existing.gold_buy_try) : '');
                  setQuoteGoldSell(existing?.gold_sell_try ? String(existing.gold_sell_try) : '');
                  setQuoteSilverBuy(existing?.silver_buy_try ? String(existing.silver_buy_try) : '');
                  setQuoteSilverSell(existing?.silver_sell_try ? String(existing.silver_sell_try) : '');
                  setQuoteSpreadPct(String(bankSpreads[quoteBank] ?? ziraatSpreadPct));
                  setShowBankQuoteEditor((v) => !v);
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs font-bold text-amber-700 dark:text-amber-300"
              >
                <Building2 className="h-3.5 w-3.5" />
                Bank Prices
              </button>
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
                Spot Rates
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

          {/* Per-Bank Precious Metal Quotes Strip */}
          {Object.keys(bankMetalQuotes).length > 0 && (
            <div className="flex flex-wrap gap-2">
              {Object.values(bankMetalQuotes).map((bq) => (
                <div
                  key={bq.bank_name}
                  className="flex items-center gap-2 rounded-xl border border-amber-500/25 bg-amber-500/5 px-3 py-1.5 text-[11px]"
                >
                  <span className="font-bold text-slate-800 dark:text-slate-200">
                    {bq.bank_name}
                  </span>
                  <ProvenanceBadge
                    createdBy={bq.created_by}
                    updatedBy={bq.updated_by}
                    sourceNote={bq.source_note}
                  />
                  {bq.gold_buy_try ? (
                    <span className="tabular-nums text-amber-700 dark:text-amber-300">
                      Au Buy ₺{bq.gold_buy_try}
                    </span>
                  ) : null}
                  {bq.silver_buy_try ? (
                    <span className="tabular-nums text-slate-500">
                      Ag Buy ₺{bq.silver_buy_try}
                    </span>
                  ) : null}
                  <span className="text-[10px] text-slate-400">({bq.date})</span>
                </div>
              ))}
            </div>
          )}

          {/* Per-Bank Precious Metal Price Editor (Spec §9.9) */}
          {showBankQuoteEditor && (
            <form
              onSubmit={handleSaveBankQuote}
              className="space-y-2.5 rounded-2xl border border-amber-500/30 bg-slate-50 p-3.5 dark:bg-slate-950"
            >
              <p className="text-xs font-bold text-amber-700 dark:text-amber-300">
                Set Per-Bank Precious Metal Prices (e.g. Ziraat Bank vs. DenizBank)
              </p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">Bank</label>
                  <input
                    type="text"
                    list="known-banks-list"
                    value={quoteBank}
                    onChange={(e) => {
                      const next = e.target.value;
                      setQuoteBank(next);
                      const q = bankMetalQuotes[next];
                      setQuoteGoldBuy(q?.gold_buy_try ? String(q.gold_buy_try) : '');
                      setQuoteGoldSell(q?.gold_sell_try ? String(q.gold_sell_try) : '');
                      setQuoteSilverBuy(q?.silver_buy_try ? String(q.silver_buy_try) : '');
                      setQuoteSilverSell(q?.silver_sell_try ? String(q.silver_sell_try) : '');
                      setQuoteSpreadPct(String(bankSpreads[next] ?? ziraatSpreadPct));
                    }}
                    className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
                  />
                  <datalist id="known-banks-list">
                    {knownBanks.map((b) => (
                      <option key={b} value={b} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">
                    Gold Buyback (₺/g)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    placeholder="Bank buys at"
                    value={quoteGoldBuy}
                    onChange={(e) => setQuoteGoldBuy(e.target.value)}
                    className="tabular-nums mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">
                    Gold Sell (₺/g)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    placeholder="Bank sells at"
                    value={quoteGoldSell}
                    onChange={(e) => setQuoteGoldSell(e.target.value)}
                    className="tabular-nums mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">
                    Silver Buyback (₺/g)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    placeholder="Bank buys at"
                    value={quoteSilverBuy}
                    onChange={(e) => setQuoteSilverBuy(e.target.value)}
                    className="tabular-nums mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">
                    Silver Sell (₺/g)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    placeholder="Bank sells at"
                    value={quoteSilverSell}
                    onChange={(e) => setQuoteSilverSell(e.target.value)}
                    className="tabular-nums mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">
                    Fallback Spread (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={quoteSpreadPct}
                    onChange={(e) => setQuoteSpreadPct(e.target.value)}
                    className="tabular-nums mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowBankQuoteEditor(false)}
                  className="px-2 py-1 text-xs text-slate-500"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-amber-500 px-3 py-1 text-xs font-bold text-slate-950"
                >
                  Save {quoteBank} Rates
                </button>
              </div>
            </form>
          )}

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
                  <option value="bank_quote">Bank Quote</option>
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

          {/* Add Investment Form (Buy/Sell + Commissions + Bank selector) */}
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
                  <option value="buy">▲ Buy</option>
                  <option value="sell">▼ Sell</option>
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
                  min="0"
                  placeholder={invAction === 'buy' ? 'Buy Commission + BSMV (₺)' : 'Sell Commission (₺)'}
                  value={invCommission}
                  onChange={(e) => setInvCommission(e.target.value)}
                  className="tabular-nums rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <input
                  type="text"
                  list="inv-banks-list"
                  placeholder="Bank (Ziraat Bank, DenizBank...)"
                  value={invBank}
                  onChange={(e) => setInvBank(e.target.value)}
                  className="w-48 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-900"
                />
                <datalist id="inv-banks-list">
                  {knownBanks.map((b) => (
                    <option key={b} value={b} />
                  ))}
                </datalist>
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

          {/* Portfolio Summary Totals (Buyback Value, Cost Basis, Unrealized P&L, Realized P&L) */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
              <p className="text-[10px] font-bold uppercase text-slate-500">Buyback Value</p>
              <MaskedAmount
                value={formatTry(Math.round(portfolio.totalMarketValue))}
                maskKey="wealth_invest"
                privacy={privacy}
                className="tabular-nums mt-0.5 text-base font-extrabold text-slate-900 dark:text-white"
              />
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
              <p className="text-[10px] font-bold uppercase text-slate-500">
                {realPortfolio
                  ? `${INFLATION_SOURCE_LABELS[realPortfolio.source]}-Adj. Cost`
                  : 'Open Cost + Fees'}
              </p>
              <MaskedAmount
                value={formatTry(
                  Math.round(
                    realPortfolio
                      ? realPortfolio.totalAdjustedCostBasis
                      : portfolio.totalPrincipalPaid
                  )
                )}
                maskKey="wealth_invest"
                privacy={privacy}
                showToggle={false}
                className="tabular-nums mt-0.5 text-base font-extrabold"
              />
              {realPortfolio && realPortfolio.hasInflationData && (
                <p className="tabular-nums text-[10px] text-amber-600 dark:text-amber-400">
                  +{realPortfolio.cumulativeInflationPct.toFixed(1)}% CPI
                </p>
              )}
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
              <p className="text-[10px] font-bold uppercase text-slate-500">
                {realPortfolio
                  ? `Real Unrealized`
                  : 'Unrealized P&L'}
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
                    <MaskedAmount
                      value={formatTry(Math.round(displayPnL), { signed: true })}
                      maskKey="wealth_invest"
                      privacy={privacy}
                      showToggle={false}
                      className={`tabular-nums mt-0.5 text-base font-extrabold ${
                        displayPnL >= 0 ? 'text-emerald-500' : 'text-rose-500'
                      }`}
                    />
                    <p className="tabular-nums text-[10px] text-slate-400">
                      {displayPct >= 0 ? '+' : ''}
                      {displayPct.toFixed(1)}%
                    </p>
                  </>
                );
              })()}
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
              <p className="text-[10px] font-bold uppercase text-slate-500">Realized P&amp;L</p>
              <MaskedAmount
                value={formatTry(Math.round(portfolio.totalRealizedPnL), { signed: true })}
                maskKey="wealth_invest"
                privacy={privacy}
                showToggle={false}
                className={`tabular-nums mt-0.5 text-base font-extrabold ${
                  portfolio.totalRealizedPnL >= 0 ? 'text-emerald-500' : 'text-rose-500'
                }`}
              />
              <p className="tabular-nums text-[10px] text-slate-400">
                All Fees ₺{Math.round(portfolio.totalCommissions)}
              </p>
            </div>
          </div>

          {/* Interactive SVG Price + Buy/Sell Marker Graph (Spec §9.9) */}
          <InvestmentPriceChart
            investments={investments}
            marketRates={marketRates}
            realizedPnLByTxId={portfolio.realizedPnLByTxId}
          />

          {/* Open Positions */}
          {portfolio.positions.length === 0 ? (
            <p className="py-4 text-center text-xs text-slate-500">
              No open investment positions yet. Log a Gold, Silver, FX, Fund, or Stock trade above.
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
                          Qty: <strong>{pos.quantity}</strong> · {pos.bank}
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
                        <span className="text-slate-500">Eff. Bank Buyback</span>
                        <span className="tabular-nums font-semibold">
                          ₺{pos.effectiveBuybackUnitPrice.toFixed(2)}
                        </span>
                      </div>
                      {pos.realizedPnL !== 0 && (
                        <div className="flex justify-between">
                          <span className="text-slate-500">Realized P&amp;L</span>
                          <span
                            className={`tabular-nums font-semibold ${
                              pos.realizedPnL >= 0 ? 'text-emerald-500' : 'text-rose-500'
                            }`}
                          >
                            {formatTry(Math.round(pos.realizedPnL), { signed: true })}
                          </span>
                        </div>
                      )}
                      {realPos && realPos.monthsApplied > 0 && (
                        <div className="flex justify-between">
                          <span className="text-slate-500">
                            {INFLATION_SOURCE_LABELS[realPortfolio!.source]}-Adj. Basis (+
                            {realPos.cumulativeInflationPct.toFixed(1)}%)
                          </span>
                          <span className="tabular-nums font-semibold text-amber-600 dark:text-amber-400">
                            <MaskedAmount
                              value={formatTry(Math.round(realPos.inflationAdjustedCostBasis))}
                              maskKey="wealth_invest"
                              privacy={privacy}
                              showToggle={false}
                            />
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between border-t border-slate-200 pt-1 dark:border-slate-800">
                        <span className="text-slate-500">
                          {realPos
                            ? `Real P&L (${INFLATION_SOURCE_LABELS[realPortfolio!.source]})`
                            : 'Unrealized P&L'}
                        </span>
                        <MaskedAmount
                          value={formatTry(Math.round(displayPnL), { signed: true })}
                          maskKey="wealth_invest"
                          privacy={privacy}
                          showToggle={false}
                          className={`tabular-nums font-bold ${
                            displayPnL >= 0 ? 'text-emerald-500' : 'text-rose-500'
                          }`}
                        />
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
                Transaction Ledger (Buy &amp; Sell History)
              </p>
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {recentInvestments.map((tx) => {
                  const realized = portfolio.realizedPnLByTxId[tx.id];
                  return (
                    <div
                      key={tx.id}
                      className="flex items-center justify-between gap-2 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <span
                          className={`mr-1.5 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                            tx.action === 'buy'
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                          }`}
                        >
                          {tx.action === 'buy' ? '▲ buy' : '▼ sell'}
                        </span>
                        <span className="font-bold">
                          {tx.quantity} {INVESTMENT_ASSET_LABELS[tx.asset]}
                        </span>
                        <span className="ml-1.5 text-slate-400">
                          {formatShortDate(tx.date)} · {tx.bank} · @₺{tx.unit_price}
                          {tx.commission_fee > 0 ? ` (₺${tx.commission_fee} fee)` : ''}
                        </span>
                        {tx.action === 'sell' && realized !== undefined && (
                          <span
                            className={`ml-1.5 tabular-nums font-bold ${
                              realized >= 0 ? 'text-emerald-500' : 'text-rose-500'
                            }`}
                          >
                            [{formatTry(Math.round(realized), { signed: true })} P&amp;L]
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <MaskedAmount
                          value={formatTry(Math.round(tx.total_paid))}
                          maskKey="wealth_invest"
                          privacy={privacy}
                          showToggle={false}
                          className="tabular-nums font-bold"
                        />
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
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* Taksit / BNPL Tracker & Drop-Off Countdown (Strictly bound to active credit cards) */}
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
                <select
                  value={tProvider}
                  onChange={(e) => setTProvider(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
                >
                  {activeCreditCards.map((c) => (
                    <option key={c.id} value={c.account_name}>
                      {c.account_name}
                    </option>
                  ))}
                  <option value="__custom__">Other BNPL / Provider...</option>
                </select>
                <input
                  type="month"
                  value={tStartMonth}
                  onChange={(e) => setTStartMonth(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900"
                />
              </div>
              {tProvider === '__custom__' && (
                <input
                  type="text"
                  placeholder="Custom BNPL provider (e.g. Hepsipay)"
                  value={tCustomProvider}
                  onChange={(e) => setTCustomProvider(e.target.value)}
                  required
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900"
                />
              )}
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
                    <ProvenanceBadge
                      createdBy={row.created_by}
                      updatedBy={row.updated_by}
                    />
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
