import { useMemo, useState } from 'react';
import {
  Archive,
  ArrowDownRight,
  ArrowUpRight,
  Bot,
  Briefcase,
  Building2,
  Check,
  Coins,
  Globe2,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Tag,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import {
  FX_INVESTMENT_ASSETS,
  PRECIOUS_METAL_ASSETS,
  type Account,
  type AccountStatus,
  type AssetPriceQuote,
  type BankMetalQuote,
  type Currency,
  type CustomInvestmentAsset,
  type InflationRow,
  type InflationSource,
  type Investment,
  type InvestmentAction,
  type InvestmentAsset,
  type InvestmentAssetCategory,
  type MarketRate,
  type RateType,
} from '@budget-os/shared';
import {
  deleteAccount,
  deleteInvestment,
  saveAccount,
  saveConfigKey,
  saveInvestment,
  saveMarketRate,
} from '../db/sync';
import {
  calculatePortfolioSummary,
  calculateRealPortfolioSummary,
  formatShortDate,
  formatTry,
  getEffectiveBuybackPrice,
  INFLATION_SOURCE_LABELS,
  INFLATION_SOURCES,
  isAccountActive,
  resolveInvestmentAssetMeta,
  toIsoDate,
  type PortfolioSummary,
} from '../domain';
import type { PrivacyMaskState } from '../hooks/usePrivacyMask';
import { InvestmentPriceChart } from '../components/InvestmentPriceChart';
import {
  GlobalPrivacyToggle,
  MaskedAmount,
  ProvenanceBadge,
} from '../components/PrivacyMask';

interface InvestmentsPageProps {
  accounts: Account[];
  investments: Investment[];
  portfolio: PortfolioSummary;
  marketRates: MarketRate[];
  inflation: InflationRow[];
  latestRate: MarketRate;
  ziraatSpreadPct: number;
  bankSpreads: Record<string, number>;
  bankMetalQuotes: Record<string, BankMetalQuote>;
  customAssets: CustomInvestmentAsset[];
  assetPrices: Record<string, AssetPriceQuote>;
  todayIso: string;
  privacy: PrivacyMaskState;
  onNotify: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

const CUSTOM_CATEGORY_OPTIONS: Array<{
  value: InvestmentAssetCategory;
  label: string;
  defaultUnit: string;
}> = [
  { value: 'stock', label: 'Stock (BIST / US / Global)', defaultUnit: 'share' },
  { value: 'etf', label: 'ETF / Index Fund', defaultUnit: 'share' },
  { value: 'fund', label: 'Investment Fund (TEFAS)', defaultUnit: 'unit' },
  { value: 'crypto', label: 'Crypto', defaultUnit: 'coin' },
  { value: 'bond', label: 'Bond / Eurobond / Sukuk', defaultUnit: 'unit' },
  { value: 'other', label: 'Other Custom Asset', defaultUnit: 'unit' },
];

const CATEGORY_BADGE_STYLES: Record<InvestmentAssetCategory, string> = {
  precious_metal: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  fx: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  stock: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  etf: 'bg-teal-500/15 text-teal-700 dark:text-teal-300',
  fund: 'bg-violet-500/15 text-violet-700 dark:text-violet-300',
  crypto: 'bg-orange-500/15 text-orange-700 dark:text-orange-300',
  bond: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300',
  other: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

function makeCustomAssetId(symbol: string, label: string, category: InvestmentAssetCategory): string {
  const base = (symbol.trim() || label.trim())
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28);
  return `${category}_${base || Date.now()}`;
}

export function InvestmentsPage({
  accounts,
  investments,
  portfolio,
  marketRates,
  inflation,
  latestRate,
  ziraatSpreadPct,
  bankSpreads,
  bankMetalQuotes,
  customAssets,
  assetPrices,
  todayIso,
  privacy,
  onNotify,
}: InvestmentsPageProps) {
  const investmentAccounts = useMemo(
    () => accounts.filter((a) => a.account_type === 'investment'),
    [accounts]
  );
  const activeInvestmentAccounts = useMemo(
    () => investmentAccounts.filter(isAccountActive),
    [investmentAccounts]
  );
  const closedInvestmentAccounts = useMemo(
    () => investmentAccounts.filter((a) => !isAccountActive(a)),
    [investmentAccounts]
  );

  const knownBanks = useMemo(() => {
    const set = new Set<string>(['Ziraat Bank', 'DenizBank', 'Midas', 'Garanti BBVA', 'İş Bankası', 'Physical Vault']);
    for (const a of accounts) if (a.bank_name) set.add(a.bank_name);
    for (const tx of investments) if (tx.bank) set.add(tx.bank);
    for (const b of Object.keys(bankMetalQuotes)) set.add(b);
    return Array.from(set);
  }, [accounts, investments, bankMetalQuotes]);

  // Filter by selected investment account ('ALL' or account_name)
  const [selectedAccountFilter, setSelectedAccountFilter] = useState<string>('ALL');
  const [returnMode, setReturnMode] = useState<'nominal' | InflationSource>('nominal');
  const [catalogTab, setCatalogTab] = useState<'metals' | 'custom' | 'fx'>('metals');
  const [showClosedAccounts, setShowClosedAccounts] = useState(false);

  // Create / Edit Investment Account form (NO money field!)
  const [showAccountForm, setShowAccountForm] = useState(false);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [invAccName, setInvAccName] = useState('');
  const [invAccBank, setInvAccBank] = useState('Ziraat Bank');
  const [invAccNote, setInvAccNote] = useState('');

  // Create / Edit Custom Stock / Fund / Asset Label form
  const [showCustomAssetForm, setShowCustomAssetForm] = useState(false);
  const [editingCustomAssetId, setEditingCustomAssetId] = useState<string | null>(null);
  const [customLabel, setCustomLabel] = useState('');
  const [customSymbol, setCustomSymbol] = useState('');
  const [customCategory, setCustomCategory] = useState<InvestmentAssetCategory>('stock');
  const [customCurrency, setCustomCurrency] = useState<Currency>('TRY');
  const [customUnitLabel, setCustomUnitLabel] = useState('share');
  const [customPrice, setCustomPrice] = useState('');

  // Inline quick price override editor (for any metal, FX, or custom stock)
  const [editingPriceAssetId, setEditingPriceAssetId] = useState<string | null>(null);
  const [inlinePriceValue, setInlinePriceValue] = useState('');

  // Buy / Sell Trade form
  const [showTradeForm, setShowTradeForm] = useState(false);
  const [tradeAccountName, setTradeAccountName] = useState('');
  const [tradeBank, setTradeBank] = useState('');
  const [tradeAsset, setTradeAsset] = useState<InvestmentAsset>('gold_gram');
  const [tradeAction, setTradeAction] = useState<InvestmentAction>('buy');
  const [tradeDate, setTradeDate] = useState(() => toIsoDate(new Date()));
  const [tradeQty, setTradeQty] = useState('');
  const [tradeUnitPrice, setTradeUnitPrice] = useState('');
  const [tradeCommission, setTradeCommission] = useState('0');
  const [tradeNotes, setTradeNotes] = useState('');

  // Per-bank precious metal quotes editor (Gold, Silver, Platinum, Palladium, Rhodium)
  const [showBankQuoteEditor, setShowBankQuoteEditor] = useState(false);
  const [quoteBank, setQuoteBank] = useState(() => knownBanks[0] ?? 'Ziraat Bank');
  const [quoteGoldBuy, setQuoteGoldBuy] = useState('');
  const [quoteGoldSell, setQuoteGoldSell] = useState('');
  const [quoteSilverBuy, setQuoteSilverBuy] = useState('');
  const [quoteSilverSell, setQuoteSilverSell] = useState('');
  const [quotePlatinumBuy, setQuotePlatinumBuy] = useState('');
  const [quotePlatinumSell, setQuotePlatinumSell] = useState('');
  const [quotePalladiumBuy, setQuotePalladiumBuy] = useState('');
  const [quotePalladiumSell, setQuotePalladiumSell] = useState('');
  const [quoteRhodiumBuy, setQuoteRhodiumBuy] = useState('');
  const [quoteRhodiumSell, setQuoteRhodiumSell] = useState('');
  const [quoteSpreadPct, setQuoteSpreadPct] = useState('1.8');

  // Spot Rates editor
  const [showRatesEditor, setShowRatesEditor] = useState(false);
  const [rateUsd, setRateUsd] = useState(String(latestRate.usd_try));
  const [rateEur, setRateEur] = useState(String(latestRate.eur_try));
  const [rateGold, setRateGold] = useState(String(latestRate.gold_gram_try));
  const [rateSilver, setRateSilver] = useState(String(latestRate.silver_gram_try));
  const [rateType, setRateType] = useState<RateType>(latestRate.rate_type);

  // Filtered transactions & portfolio for the active account tab
  const filteredInvestments = useMemo(() => {
    if (selectedAccountFilter === 'ALL') return investments;
    return investments.filter((tx) => {
      const acc = tx.account_name?.trim() || tx.bank?.trim() || '';
      return acc === selectedAccountFilter;
    });
  }, [investments, selectedAccountFilter]);

  const hasMarketRates = marketRates.length > 0;

  const activePortfolio = useMemo(() => {
    if (selectedAccountFilter === 'ALL') return portfolio;
    return calculatePortfolioSummary(filteredInvestments, latestRate, ziraatSpreadPct, {
      bankSpreads,
      bankMetalQuotes,
      customAssets,
      assetPrices,
      hasMarketRates,
    });
  }, [
    selectedAccountFilter,
    portfolio,
    filteredInvestments,
    latestRate,
    ziraatSpreadPct,
    bankSpreads,
    bankMetalQuotes,
    customAssets,
    assetPrices,
    hasMarketRates,
  ]);

  const realPortfolio = useMemo(() => {
    if (returnMode === 'nominal') return null;
    return calculateRealPortfolioSummary({
      investments: filteredInvestments,
      portfolio: activePortfolio,
      inflationRows: inflation,
      source: returnMode,
      todayIso,
    });
  }, [returnMode, filteredInvestments, activePortfolio, inflation, todayIso]);

  const computeSuggestedPriceTry = (assetId: string, bankName?: string): number => {
    const price = getEffectiveBuybackPrice(assetId, latestRate, ziraatSpreadPct, 0, {
      bankName,
      bankSpreads,
      bankMetalQuotes,
      customAssets,
      assetPrices,
      hasMarketRates,
    });
    return Math.round(price * 100) / 100;
  };

  // ---------- Handlers ----------

  const openNewInvestmentAccount = () => {
    setEditingAccount(null);
    setInvAccName('');
    setInvAccBank('Ziraat Bank');
    setInvAccNote('');
    setShowAccountForm(true);
  };

  const openEditInvestmentAccount = (acc: Account) => {
    setEditingAccount(acc);
    setInvAccName(acc.account_name);
    setInvAccBank(acc.bank_name);
    setInvAccNote(acc.source_note ?? '');
    setShowAccountForm(true);
  };

  const handleSaveInvestmentAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    const label = invAccName.trim();
    if (!label) return;

    await saveAccount({
      id: editingAccount?.id,
      created_by: editingAccount?.created_by,
      account_name: label,
      bank_name: invAccBank.trim() || label,
      account_type: 'investment',
      currency: editingAccount?.currency ?? 'TRY',
      // Investment accounts hold assets (metals/stocks/FX), NOT cash balance
      starting_balance: editingAccount?.starting_balance ?? 0,
      counts_in_net_worth: true,
      statement_day: null,
      due_day: null,
      is_private: editingAccount?.is_private ?? false,
      status: editingAccount?.status ?? 'active',
      balance_as_of_date: editingAccount?.balance_as_of_date ?? todayIso,
      source_note: invAccNote.trim() || undefined,
    });

    setShowAccountForm(false);
    setEditingAccount(null);
    setSelectedAccountFilter(label);
    onNotify(
      editingAccount
        ? `Updated investment account "${label}"`
        : `Created investment account "${label}" (asset-only, ₺0 cash)`,
      'success'
    );
  };

  const handleToggleArchiveAccount = async (acc: Account) => {
    const nextStatus: AccountStatus = acc.status === 'closed' ? 'active' : 'closed';
    await saveAccount({ ...acc, status: nextStatus });
    if (nextStatus === 'closed' && selectedAccountFilter === acc.account_name) {
      setSelectedAccountFilter('ALL');
    }
    onNotify(
      nextStatus === 'closed'
        ? `Archived "${acc.account_name}" (trade history preserved)`
        : `Re-activated "${acc.account_name}"`,
      'info'
    );
  };

  const openNewCustomAsset = (presetCategory: InvestmentAssetCategory = 'stock') => {
    setEditingCustomAssetId(null);
    setCustomLabel('');
    setCustomSymbol('');
    setCustomCategory(presetCategory);
    setCustomCurrency('TRY');
    setCustomUnitLabel(
      CUSTOM_CATEGORY_OPTIONS.find((c) => c.value === presetCategory)?.defaultUnit ?? 'share'
    );
    setCustomPrice('');
    setShowCustomAssetForm(true);
  };

  const openEditCustomAsset = (asset: CustomInvestmentAsset) => {
    setEditingCustomAssetId(asset.id);
    setCustomLabel(asset.label);
    setCustomSymbol(asset.symbol);
    setCustomCategory(asset.category);
    setCustomCurrency(asset.currency);
    setCustomUnitLabel(asset.unit_label || 'share');
    setCustomPrice(asset.current_price ? String(asset.current_price) : '');
    setShowCustomAssetForm(true);
  };

  const handleSaveCustomAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    const label = customLabel.trim();
    const symbol = customSymbol.trim().toUpperCase();
    if (!label && !symbol) return;

    const finalLabel = label || symbol;
    const parsedPrice = parseFloat(customPrice.replace(',', '.'));
    const existing = editingCustomAssetId
      ? customAssets.find((c) => c.id === editingCustomAssetId)
      : undefined;

    const id =
      existing?.id ?? makeCustomAssetId(symbol, finalLabel, customCategory);

    const record: CustomInvestmentAsset = {
      id,
      label: finalLabel,
      symbol: symbol || finalLabel.slice(0, 8).toUpperCase(),
      category: customCategory,
      currency: customCurrency,
      unit_label: customUnitLabel.trim() || 'share',
      current_price: !Number.isNaN(parsedPrice) && parsedPrice > 0 ? parsedPrice : undefined,
      price_updated_at:
        !Number.isNaN(parsedPrice) && parsedPrice > 0 ? todayIso : existing?.price_updated_at,
      source_note: 'Manual label',
      created_by: existing?.created_by ?? 'user',
      updated_by: 'user',
    };

    const nextList = existing
      ? customAssets.map((c) => (c.id === existing.id ? record : c))
      : [...customAssets.filter((c) => c.id !== id), record];

    await saveConfigKey('custom_investment_assets', nextList);
    setShowCustomAssetForm(false);
    setEditingCustomAssetId(null);

    // If trade form is open, immediately select the newly created stock/label!
    if (showTradeForm) {
      setTradeAsset(record.id);
      if (record.current_price && record.current_price > 0) {
        const tryPrice =
          record.currency === 'USD'
            ? record.current_price * latestRate.usd_try
            : record.currency === 'EUR'
              ? record.current_price * latestRate.eur_try
              : record.current_price;
        setTradeUnitPrice(String(Math.round(tryPrice * 100) / 100));
      }
    }

    onNotify(
      existing ? `Updated custom asset "${finalLabel}"` : `Created custom label "${finalLabel}"`,
      'success'
    );
  };

  const handleDeleteCustomAsset = async (asset: CustomInvestmentAsset) => {
    const nextList = customAssets.filter((c) => c.id !== asset.id);
    await saveConfigKey('custom_investment_assets', nextList);
    onNotify(`Removed custom label "${asset.label}"`, 'info');
  };

  const handleSaveInlinePrice = async (assetId: string) => {
    const parsed = parseFloat(inlinePriceValue.replace(',', '.'));
    if (Number.isNaN(parsed) || parsed <= 0) return;

    const custom = customAssets.find((c) => c.id === assetId);
    if (custom) {
      const nextList = customAssets.map((c) =>
        c.id === assetId
          ? {
              ...c,
              current_price: parsed,
              price_updated_at: todayIso,
              updated_by: 'user' as const,
            }
          : c
      );
      await saveConfigKey('custom_investment_assets', nextList);
    } else {
      const nextPrices: Record<string, AssetPriceQuote> = {
        ...assetPrices,
        [assetId]: {
          asset: assetId,
          price: parsed,
          currency: 'TRY',
          date: todayIso,
          source_note: 'Manual price override',
          updated_at: new Date().toISOString(),
          created_by: assetPrices[assetId]?.created_by ?? 'user',
          updated_by: 'user',
        },
      };
      await saveConfigKey('asset_prices', nextPrices);
    }

    setEditingPriceAssetId(null);
    setInlinePriceValue('');
    const meta = resolveInvestmentAssetMeta(assetId, customAssets);
    onNotify(`Updated ${meta.shortLabel} price to ${parsed}`, 'success');
  };

  const openTradeFor = (opts?: {
    account?: Account;
    assetId?: InvestmentAsset;
    action?: InvestmentAction;
  }) => {
    const targetAcc =
      opts?.account ??
      (selectedAccountFilter !== 'ALL'
        ? activeInvestmentAccounts.find((a) => a.account_name === selectedAccountFilter)
        : activeInvestmentAccounts[0]);

    const accName = targetAcc?.account_name ?? '';
    const bName = targetAcc?.bank_name ?? knownBanks[0] ?? 'Ziraat Bank';
    const nextAsset = opts?.assetId ?? tradeAsset ?? 'gold_gram';

    setTradeAccountName(accName);
    setTradeBank(bName);
    setTradeAsset(nextAsset);
    setTradeAction(opts?.action ?? 'buy');
    setTradeDate(toIsoDate(new Date()));
    setTradeQty('');
    const suggested = computeSuggestedPriceTry(nextAsset, bName);
    setTradeUnitPrice(suggested > 0 ? String(suggested) : '');
    setTradeCommission('0');
    setTradeNotes('');
    setShowTradeForm(true);
  };

  const handleSaveTrade = async (e: React.FormEvent) => {
    e.preventDefault();
    const qty = parseFloat(tradeQty.replace(',', '.'));
    const unit = parseFloat(tradeUnitPrice.replace(',', '.'));
    const comm = Math.max(0, parseFloat(tradeCommission.replace(',', '.')) || 0);
    if (!qty || qty <= 0 || !unit || unit <= 0) return;

    const matchedAcc = activeInvestmentAccounts.find(
      (a) => a.account_name === tradeAccountName
    );
    const finalBank = matchedAcc?.bank_name || tradeBank.trim() || 'Ziraat Bank';
    const finalAccountName = matchedAcc?.account_name || tradeAccountName.trim() || finalBank;
    const meta = resolveInvestmentAssetMeta(tradeAsset, customAssets);

    const totalAmount =
      tradeAction === 'buy'
        ? Math.round((qty * unit + comm) * 100) / 100
        : Math.round(Math.max(0, qty * unit - comm) * 100) / 100;

    await saveInvestment({
      date: tradeDate,
      asset: tradeAsset,
      action: tradeAction,
      quantity: qty,
      unit_price: unit,
      commission_fee: comm,
      total_paid: totalAmount,
      bank: finalBank,
      account_name: finalAccountName,
      asset_label: meta.label,
      asset_category: meta.category,
      notes: tradeNotes.trim() || undefined,
      is_private: false,
    });

    setTradeQty('');
    setTradeCommission('0');
    setTradeNotes('');
    setShowTradeForm(false);
    onNotify(
      `Logged ${tradeAction === 'buy' ? 'Buy' : 'Sell'} ${qty} ${meta.unitLabel} ${meta.shortLabel} in ${finalAccountName}`,
      'success'
    );
  };

  const loadBankQuoteFields = (bankKey: string) => {
    const q = bankMetalQuotes[bankKey];
    setQuoteGoldBuy(q?.gold_buy_try ? String(q.gold_buy_try) : '');
    setQuoteGoldSell(q?.gold_sell_try ? String(q.gold_sell_try) : '');
    setQuoteSilverBuy(q?.silver_buy_try ? String(q.silver_buy_try) : '');
    setQuoteSilverSell(q?.silver_sell_try ? String(q.silver_sell_try) : '');
    setQuotePlatinumBuy(q?.platinum_buy_try ? String(q.platinum_buy_try) : '');
    setQuotePlatinumSell(q?.platinum_sell_try ? String(q.platinum_sell_try) : '');
    setQuotePalladiumBuy(q?.palladium_buy_try ? String(q.palladium_buy_try) : '');
    setQuotePalladiumSell(q?.palladium_sell_try ? String(q.palladium_sell_try) : '');
    setQuoteRhodiumBuy(q?.rhodium_buy_try ? String(q.rhodium_buy_try) : '');
    setQuoteRhodiumSell(q?.rhodium_sell_try ? String(q.rhodium_sell_try) : '');
    setQuoteSpreadPct(String(bankSpreads[bankKey] ?? ziraatSpreadPct));
  };

  const handleSaveBankQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    const bankKey = quoteBank.trim();
    if (!bankKey) return;
    const parsePos = (v: string) => {
      const n = parseFloat(v.replace(',', '.'));
      return !Number.isNaN(n) && n > 0 ? n : undefined;
    };
    const spread = parseFloat(quoteSpreadPct.replace(',', '.'));
    if (!Number.isNaN(spread) && spread >= 0) {
      await saveConfigKey('bank_spreads', { ...bankSpreads, [bankKey]: spread });
    }

    const nextQuote: BankMetalQuote = {
      bank_name: bankKey,
      date: todayIso,
      gold_buy_try: parsePos(quoteGoldBuy),
      gold_sell_try: parsePos(quoteGoldSell),
      silver_buy_try: parsePos(quoteSilverBuy),
      silver_sell_try: parsePos(quoteSilverSell),
      platinum_buy_try: parsePos(quotePlatinumBuy),
      platinum_sell_try: parsePos(quotePlatinumSell),
      palladium_buy_try: parsePos(quotePalladiumBuy),
      palladium_sell_try: parsePos(quotePalladiumSell),
      rhodium_buy_try: parsePos(quoteRhodiumBuy),
      rhodium_sell_try: parsePos(quoteRhodiumSell),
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
    onNotify('Updated Spot Market Rates for today', 'success');
  };

  const tradeMeta = resolveInvestmentAssetMeta(tradeAsset, customAssets);
  const tradePreviewQty = parseFloat(tradeQty.replace(',', '.')) || 0;
  const tradePreviewUnit = parseFloat(tradeUnitPrice.replace(',', '.')) || 0;
  const tradePreviewComm = Math.max(0, parseFloat(tradeCommission.replace(',', '.')) || 0);
  const tradePreviewTotal =
    tradeAction === 'buy'
      ? tradePreviewQty * tradePreviewUnit + tradePreviewComm
      : Math.max(0, tradePreviewQty * tradePreviewUnit - tradePreviewComm);

  const recentTrades = useMemo(
    () => [...filteredInvestments].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30),
    [filteredInvestments]
  );

  return (
    <div className="space-y-4 lg:space-y-6">
      {/* Top Privacy & Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-xs dark:border-slate-800 dark:bg-slate-900/75">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openNewInvestmentAccount}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3 py-1.5 text-xs font-extrabold text-slate-950 shadow-xs transition hover:bg-amber-400"
          >
            <Briefcase className="h-3.5 w-3.5" />
            + Investment Account
          </button>
          <button
            type="button"
            onClick={() => openTradeFor()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-extrabold text-slate-950 shadow-xs transition hover:bg-emerald-400"
          >
            <Plus className="h-3.5 w-3.5" />
            Buy / Sell Asset
          </button>
          <button
            type="button"
            onClick={() => {
              setCatalogTab('custom');
              openNewCustomAsset('stock');
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-bold text-emerald-700 transition hover:bg-emerald-500/20 dark:text-emerald-300"
          >
            <Tag className="h-3.5 w-3.5" />
            + Custom Stock / Label
          </button>
        </div>
        <GlobalPrivacyToggle privacy={privacy} />
      </div>

      {/* Step 1: Investment Accounts (Zero-Cash Portfolio Containers) */}
      <section className="space-y-3 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900/80">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Briefcase className="h-4 w-4 text-amber-500" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Investment Accounts
              </h2>
              <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                Asset-only · No cash required
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Create accounts per bank or broker (e.g. Ziraat Altın, DenizBank Yatırım, Midas) without entering money — their value comes automatically from your holdings.
            </p>
          </div>
          {selectedAccountFilter !== 'ALL' && (
            <button
              type="button"
              onClick={() => setSelectedAccountFilter('ALL')}
              className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-bold text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300"
            >
              Show All Accounts
            </button>
          )}
        </div>

        {/* Inline New / Edit Investment Account Form (NO Money Input) */}
        {showAccountForm && (
          <form
            onSubmit={handleSaveInvestmentAccount}
            className="space-y-3 rounded-2xl border border-amber-500/35 bg-amber-500/5 p-4"
          >
            <p className="text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
              {editingAccount
                ? `Edit Investment Account: ${editingAccount.account_name}`
                : 'New Investment Account (No Cash Balance Needed)'}
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <input
                type="text"
                placeholder="Account label (e.g. DenizBank Kıymetli Maden, Midas)"
                value={invAccName}
                onChange={(e) => setInvAccName(e.target.value)}
                required
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-800 dark:bg-slate-950"
              />
              <input
                type="text"
                list="inv-known-banks"
                placeholder="Bank / Broker (e.g. Ziraat Bank, DenizBank, Midas)"
                value={invAccBank}
                onChange={(e) => setInvAccBank(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-800 dark:bg-slate-950"
              />
              <input
                type="text"
                placeholder="Optional note (e.g. Gold & Silver vault, BIST stocks)"
                value={invAccNote}
                onChange={(e) => setInvAccNote(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950"
              />
            </div>
            <datalist id="inv-known-banks">
              {knownBanks.map((b) => (
                <option key={b} value={b} />
              ))}
            </datalist>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Starts with ₺0 cash — add precious metals, FX, or stocks inside it right after saving.
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowAccountForm(false);
                    setEditingAccount(null);
                  }}
                  className="px-2.5 py-1.5 text-xs font-semibold text-slate-500"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-amber-500 px-4 py-1.5 text-xs font-extrabold text-slate-950"
                >
                  {editingAccount ? 'Save Changes' : 'Create Account'}
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Account Cards Grid */}
        {activeInvestmentAccounts.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-amber-500/40 bg-amber-500/5 px-4 py-6 text-center">
            <Coins className="h-7 w-7 text-amber-500" />
            <p className="mt-2 text-sm font-bold text-slate-900 dark:text-white">
              No investment accounts yet
            </p>
            <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
              Start by creating an investment account (like <strong>Ziraat Altın</strong>,{' '}
              <strong>DenizBank Yatırım</strong>, or <strong>Midas Borsa</strong>) with no cash
              balance, then log precious metals or custom stocks inside it.
            </p>
            <button
              type="button"
              onClick={openNewInvestmentAccount}
              className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-extrabold text-slate-950"
            >
              <Plus className="h-3.5 w-3.5" />
              Create First Investment Account
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {/* All Accounts overview tile */}
            <button
              type="button"
              onClick={() => setSelectedAccountFilter('ALL')}
              className={`rounded-2xl border p-3.5 text-left transition ${
                selectedAccountFilter === 'ALL'
                  ? 'border-emerald-500 bg-emerald-500/10 shadow-xs'
                  : 'border-slate-200 bg-slate-50 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/60'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                  All Accounts
                </span>
                <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {portfolio.positions.length} open
                </span>
              </div>
              <div className="mt-1.5">
                <MaskedAmount
                  value={formatTry(Math.round(portfolio.totalMarketValue))}
                  maskKey="inv_all_total"
                  privacy={privacy}
                  showToggle={false}
                  className="tabular-nums text-xl font-extrabold text-slate-900 dark:text-white"
                />
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {activeInvestmentAccounts.length} active investment account
                {activeInvestmentAccounts.length === 1 ? '' : 's'}
              </p>
            </button>

            {activeInvestmentAccounts.map((acc) => {
              const stat = portfolio.byInvestmentAccount[acc.account_name];
              const isSelected = selectedAccountFilter === acc.account_name;
              const marketVal = stat?.marketValue ?? 0;
              const pnl = stat?.unrealizedPnL ?? 0;
              const assetCount = stat?.assetCount ?? 0;

              return (
                <div
                  key={acc.id}
                  onClick={() => setSelectedAccountFilter(acc.account_name)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedAccountFilter(acc.account_name);
                    }
                  }}
                  className={`cursor-pointer rounded-2xl border p-3.5 transition ${
                    isSelected
                      ? 'border-amber-500 bg-amber-500/10 shadow-xs'
                      : 'border-slate-200 bg-slate-50 hover:border-amber-500/50 dark:border-slate-800 dark:bg-slate-950/60'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="truncate text-sm font-bold text-slate-900 dark:text-white">
                          {acc.account_name}
                        </p>
                        <ProvenanceBadge
                          createdBy={acc.created_by}
                          updatedBy={acc.updated_by}
                        />
                      </div>
                      <p className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-500">
                        <Building2 className="h-3 w-3" />
                        <span>{acc.bank_name}</span>
                        <span>· {assetCount} asset{assetCount === 1 ? '' : 's'}</span>
                      </p>
                    </div>
                    <div
                      className="flex items-center gap-0.5 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => openTradeFor({ account: acc })}
                        className="rounded-lg bg-emerald-500/15 px-2 py-1 text-[10px] font-bold text-emerald-700 hover:bg-emerald-500 hover:text-slate-950 dark:text-emerald-300"
                        title="Buy or sell in this account"
                      >
                        + Trade
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditInvestmentAccount(acc)}
                        className="rounded-lg p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800"
                        aria-label="Edit investment account"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleArchiveAccount(acc)}
                        className="rounded-lg p-1 text-slate-400 hover:text-amber-500"
                        aria-label="Archive investment account"
                      >
                        <Archive className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteAccount(acc.id);
                          if (selectedAccountFilter === acc.account_name) {
                            setSelectedAccountFilter('ALL');
                          }
                          onNotify(`Removed ${acc.account_name}`, 'info');
                        }}
                        className="rounded-lg p-1 text-slate-400 hover:text-rose-500"
                        aria-label="Delete investment account"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-2 flex items-baseline justify-between">
                    <MaskedAmount
                      value={formatTry(Math.round(marketVal))}
                      maskKey={`inv_acc_${acc.id}`}
                      privacy={privacy}
                      className="tabular-nums text-lg font-extrabold text-slate-900 dark:text-white"
                    />
                    {assetCount > 0 && (
                      <MaskedAmount
                        value={formatTry(Math.round(pnl), { signed: true })}
                        maskKey={`inv_acc_${acc.id}`}
                        privacy={privacy}
                        showToggle={false}
                        className={`tabular-nums text-xs font-bold ${
                          pnl >= 0 ? 'text-emerald-500' : 'text-rose-500'
                        }`}
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {closedInvestmentAccounts.length > 0 && (
          <div className="pt-1">
            <button
              type="button"
              onClick={() => setShowClosedAccounts((v) => !v)}
              className="text-xs font-bold text-slate-500 underline"
            >
              {showClosedAccounts ? 'Hide' : 'Show'} {closedInvestmentAccounts.length} archived
              investment account{closedInvestmentAccounts.length === 1 ? '' : 's'}
            </button>
            {showClosedAccounts && (
              <div className="mt-2 flex flex-wrap gap-2">
                {closedInvestmentAccounts.map((acc) => (
                  <div
                    key={acc.id}
                    className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-950"
                  >
                    <span className="font-semibold text-slate-500">{acc.account_name}</span>
                    <button
                      type="button"
                      onClick={() => void handleToggleArchiveAccount(acc)}
                      className="font-bold text-emerald-600 underline dark:text-emerald-400"
                    >
                      Restore
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Inline Buy / Sell Trade Form */}
      {showTradeForm && (
        <section className="space-y-3 rounded-3xl border border-emerald-500/40 bg-white p-5 shadow-sm dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Log Buy / Sell Trade
              </h3>
              <p className="text-xs text-slate-500">
                Choose your investment account, pick any precious metal, FX, or custom stock label.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setCatalogTab('custom');
                openNewCustomAsset('stock');
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-300"
            >
              <Tag className="h-3.5 w-3.5" />
              + New Stock / Label
            </button>
          </div>

          <form onSubmit={handleSaveTrade} className="space-y-3">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {/* Investment Account Selector */}
              <div>
                <label className="text-[10px] font-bold uppercase text-slate-500">
                  Investment Account
                </label>
                {activeInvestmentAccounts.length > 0 ? (
                  <select
                    value={tradeAccountName}
                    onChange={(e) => {
                      const name = e.target.value;
                      setTradeAccountName(name);
                      const found = activeInvestmentAccounts.find((a) => a.account_name === name);
                      if (found) {
                        setTradeBank(found.bank_name);
                        const suggested = computeSuggestedPriceTry(tradeAsset, found.bank_name);
                        if (suggested > 0) setTradeUnitPrice(String(suggested));
                      }
                    }}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold dark:border-slate-800 dark:bg-slate-950"
                  >
                    {activeInvestmentAccounts.map((acc) => (
                      <option key={acc.id} value={acc.account_name}>
                        {acc.account_name} ({acc.bank_name})
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    list="inv-known-banks"
                    placeholder="Account / Bank (e.g. Ziraat Altın)"
                    value={tradeBank}
                    onChange={(e) => {
                      setTradeBank(e.target.value);
                      setTradeAccountName(e.target.value);
                    }}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold dark:border-slate-800 dark:bg-slate-950"
                  />
                )}
              </div>

              {/* Grouped Asset Picker: Precious Metals + Custom Stocks/Funds + FX */}
              <div className="sm:col-span-2">
                <label className="text-[10px] font-bold uppercase text-slate-500">
                  Asset (Precious Metals, Custom Stocks/Funds, FX)
                </label>
                <select
                  value={tradeAsset}
                  onChange={(e) => {
                    const nextAsset = e.target.value;
                    setTradeAsset(nextAsset);
                    const suggested = computeSuggestedPriceTry(nextAsset, tradeBank);
                    setTradeUnitPrice(suggested > 0 ? String(suggested) : '');
                  }}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold dark:border-slate-800 dark:bg-slate-950"
                >
                  <optgroup label="Precious Metals (Gold, Silver, Platinum, Palladium, Rhodium)">
                    {PRECIOUS_METAL_ASSETS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label} [{m.symbol}]
                      </option>
                    ))}
                  </optgroup>
                  {customAssets.length > 0 && (
                    <optgroup label="My Custom Stocks, ETFs, Funds & Labels">
                      {customAssets.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.symbol ? `${c.symbol} — ` : ''}
                          {c.label} ({c.category.toUpperCase()})
                        </option>
                      ))}
                    </optgroup>
                  )}
                  <optgroup label="Foreign Currencies (FX)">
                    {FX_INVESTMENT_ASSETS.map((fx) => (
                      <option key={fx.id} value={fx.id}>
                        {fx.label}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>

              {/* Action Buy / Sell */}
              <div>
                <label className="text-[10px] font-bold uppercase text-slate-500">Action</label>
                <div className="mt-1 grid grid-cols-2 rounded-xl border border-slate-200 bg-slate-100 p-0.5 text-xs font-bold dark:border-slate-800 dark:bg-slate-950">
                  <button
                    type="button"
                    onClick={() => setTradeAction('buy')}
                    className={`rounded-lg py-1.5 transition ${
                      tradeAction === 'buy'
                        ? 'bg-emerald-500 text-slate-950'
                        : 'text-slate-500'
                    }`}
                  >
                    ▲ Buy
                  </button>
                  <button
                    type="button"
                    onClick={() => setTradeAction('sell')}
                    className={`rounded-lg py-1.5 transition ${
                      tradeAction === 'sell'
                        ? 'bg-rose-500 text-white'
                        : 'text-slate-500'
                    }`}
                  >
                    ▼ Sell
                  </button>
                </div>
              </div>

              {/* Date */}
              <div>
                <label className="text-[10px] font-bold uppercase text-slate-500">Date</label>
                <input
                  type="date"
                  value={tradeDate}
                  onChange={(e) => setTradeDate(e.target.value)}
                  required
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold dark:border-slate-800 dark:bg-slate-950"
                />
              </div>

              {/* Quantity */}
              <div>
                <label className="text-[10px] font-bold uppercase text-slate-500">
                  Quantity ({tradeMeta.unitLabel})
                </label>
                <input
                  type="number"
                  step="0.0001"
                  min="0"
                  placeholder={`e.g. 5 (${tradeMeta.unitLabel})`}
                  value={tradeQty}
                  onChange={(e) => setTradeQty(e.target.value)}
                  required
                  className="tabular-nums mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold dark:border-slate-800 dark:bg-slate-950"
                />
              </div>

              {/* Unit Price */}
              <div>
                <label className="text-[10px] font-bold uppercase text-slate-500">
                  Unit Price (TRY)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="Unit price in ₺"
                  value={tradeUnitPrice}
                  onChange={(e) => setTradeUnitPrice(e.target.value)}
                  required
                  className="tabular-nums mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold dark:border-slate-800 dark:bg-slate-950"
                />
              </div>

              {/* Commission */}
              <div>
                <label className="text-[10px] font-bold uppercase text-slate-500">
                  {tradeAction === 'buy' ? 'Buy Commission + BSMV (₺)' : 'Sell Commission (₺)'}
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={tradeCommission}
                  onChange={(e) => setTradeCommission(e.target.value)}
                  className="tabular-nums mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold dark:border-slate-800 dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-1 flex-wrap items-center gap-2">
                <input
                  type="text"
                  placeholder="Optional trade note (e.g. DCA monthly buy, profit taking)"
                  value={tradeNotes}
                  onChange={(e) => setTradeNotes(e.target.value)}
                  className="min-w-[200px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-950"
                />
                {tradePreviewTotal > 0 && (
                  <span className="tabular-nums rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-extrabold text-slate-800 dark:bg-slate-800 dark:text-slate-100">
                    {tradeAction === 'buy' ? 'Total Cost: ' : 'Net Proceeds: '}
                    {formatTry(tradePreviewTotal, { decimals: 2 })}
                  </span>
                )}
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowTradeForm(false)}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-500"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-emerald-500 px-4 py-1.5 text-xs font-extrabold text-slate-950"
                >
                  Save {tradeAction === 'buy' ? 'Buy' : 'Sell'} Trade
                </button>
              </div>
            </div>
          </form>
        </section>
      )}

      {/* Main Split: Portfolio Performance + Open Positions (7) | Asset Catalog & Custom Labels (5) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start lg:gap-6">
        {/* Left Column (7): Portfolio Summary, Chart, Open Positions, Trade History */}
        <section className="space-y-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900/80 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-emerald-500" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  {selectedAccountFilter === 'ALL'
                    ? 'Total Investment Portfolio'
                    : `${selectedAccountFilter} Holdings`}
                </h2>
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {hasMarketRates
                  ? `Realized vs. Unrealized P&L · Default spread -${ziraatSpreadPct}% over ${latestRate.rate_type.toUpperCase()} (${latestRate.date})`
                  : 'No daily Market Rates logged yet — using your trade prices until you add Bank Prices or Spot Rates'}
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => {
                  loadBankQuoteFields(quoteBank);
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
            </div>
          </div>

          {/* Per-Bank Precious Metal Quotes Strip */}
          {Object.keys(bankMetalQuotes).length > 0 && (
            <div className="flex flex-wrap gap-2">
              {Object.values(bankMetalQuotes).map((bq) => (
                <div
                  key={bq.bank_name}
                  className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/25 bg-amber-500/5 px-3 py-1.5 text-[11px]"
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
                      Au ₺{bq.gold_buy_try}
                    </span>
                  ) : null}
                  {bq.silver_buy_try ? (
                    <span className="tabular-nums text-slate-500">Ag ₺{bq.silver_buy_try}</span>
                  ) : null}
                  {bq.platinum_buy_try ? (
                    <span className="tabular-nums text-sky-600 dark:text-sky-300">
                      Pt ₺{bq.platinum_buy_try}
                    </span>
                  ) : null}
                  {bq.palladium_buy_try ? (
                    <span className="tabular-nums text-violet-600 dark:text-violet-300">
                      Pd ₺{bq.palladium_buy_try}
                    </span>
                  ) : null}
                  <span className="text-[10px] text-slate-400">({bq.date})</span>
                </div>
              ))}
            </div>
          )}

          {/* Per-Bank Precious Metal Price Editor (Au, Ag, Pt, Pd, Rh) */}
          {showBankQuoteEditor && (
            <form
              onSubmit={handleSaveBankQuote}
              className="space-y-2.5 rounded-2xl border border-amber-500/30 bg-slate-50 p-3.5 dark:bg-slate-950"
            >
              <p className="text-xs font-bold text-amber-700 dark:text-amber-300">
                Per-Bank Precious Metal Quotes (Gold, Silver, Platinum, Palladium, Rhodium)
              </p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                <div className="col-span-2 sm:col-span-2">
                  <label className="text-[10px] font-bold uppercase text-slate-500">Bank</label>
                  <input
                    type="text"
                    list="inv-known-banks"
                    value={quoteBank}
                    onChange={(e) => {
                      const next = e.target.value;
                      setQuoteBank(next);
                      loadBankQuoteFields(next);
                    }}
                    className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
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
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">Gold Buyback (₺/g)</label>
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
                  <label className="text-[10px] font-bold uppercase text-slate-500">Gold Sell (₺/g)</label>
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
                  <label className="text-[10px] font-bold uppercase text-slate-500">Silver Buyback (₺/g)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={quoteSilverBuy}
                    onChange={(e) => setQuoteSilverBuy(e.target.value)}
                    className="tabular-nums mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">Silver Sell (₺/g)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={quoteSilverSell}
                    onChange={(e) => setQuoteSilverSell(e.target.value)}
                    className="tabular-nums mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">Platinum Buy (₺/g)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={quotePlatinumBuy}
                    onChange={(e) => setQuotePlatinumBuy(e.target.value)}
                    className="tabular-nums mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">Platinum Sell (₺/g)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={quotePlatinumSell}
                    onChange={(e) => setQuotePlatinumSell(e.target.value)}
                    className="tabular-nums mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">Palladium Buy (₺/g)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={quotePalladiumBuy}
                    onChange={(e) => setQuotePalladiumBuy(e.target.value)}
                    className="tabular-nums mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">Palladium Sell (₺/g)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={quotePalladiumSell}
                    onChange={(e) => setQuotePalladiumSell(e.target.value)}
                    className="tabular-nums mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">Rhodium Buy (₺/g)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={quoteRhodiumBuy}
                    onChange={(e) => setQuoteRhodiumBuy(e.target.value)}
                    className="tabular-nums mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">Rhodium Sell (₺/g)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={quoteRhodiumSell}
                    onChange={(e) => setQuoteRhodiumSell(e.target.value)}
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

          {/* Spot Rates Editor */}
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

          {/* Nominal vs Real Return Basis Toggle */}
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

          {/* 4 Portfolio KPIs */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
              <p className="text-[10px] font-bold uppercase text-slate-500">Buyback Value</p>
              <MaskedAmount
                value={formatTry(Math.round(activePortfolio.totalMarketValue))}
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
                      : activePortfolio.totalPrincipalPaid
                  )
                )}
                maskKey="wealth_invest"
                privacy={privacy}
                showToggle={false}
                className="tabular-nums mt-0.5 text-base font-extrabold"
              />
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
              <p className="text-[10px] font-bold uppercase text-slate-500">
                {realPortfolio ? 'Real Unrealized' : 'Unrealized P&L'}
              </p>
              {(() => {
                const displayPnL = realPortfolio
                  ? realPortfolio.totalRealPnL
                  : activePortfolio.totalNominalPnL;
                const displayPct = realPortfolio
                  ? realPortfolio.totalRealReturnPct
                  : activePortfolio.totalNominalReturnPct;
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
                value={formatTry(Math.round(activePortfolio.totalRealizedPnL), { signed: true })}
                maskKey="wealth_invest"
                privacy={privacy}
                showToggle={false}
                className={`tabular-nums mt-0.5 text-base font-extrabold ${
                  activePortfolio.totalRealizedPnL >= 0 ? 'text-emerald-500' : 'text-rose-500'
                }`}
              />
              <p className="tabular-nums text-[10px] text-slate-400">
                Fees ₺{Math.round(activePortfolio.totalCommissions)}
              </p>
            </div>
          </div>

          {/* Interactive Price & Buy/Sell Marker Chart */}
          <InvestmentPriceChart
            investments={filteredInvestments}
            marketRates={marketRates}
            realizedPnLByTxId={activePortfolio.realizedPnLByTxId}
            customAssets={customAssets}
          />

          {/* Open Positions */}
          <div className="space-y-2.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Open Positions ({activePortfolio.positions.length})
            </p>
            {activePortfolio.positions.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-slate-300 py-6 text-center text-xs text-slate-500 dark:border-slate-800">
                No open holdings here yet. Pick any precious metal or custom stock from the catalog to log your first buy.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {activePortfolio.positions.map((pos) => {
                  const realPos = realPortfolio?.byAsset[pos.asset];
                  const displayPnL = realPos ? realPos.realPnL : pos.nominalPnL;
                  const displayReturnPct = realPos ? realPos.realReturnPct : pos.nominalReturnPct;
                  const isEditingPrice = editingPriceAssetId === pos.asset;

                  return (
                    <div
                      key={pos.asset}
                      className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-950/60"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="truncate text-sm font-bold text-slate-900 dark:text-white">
                              {pos.label}
                            </p>
                            <span
                              className={`rounded px-1.5 py-0.5 text-[9px] font-extrabold uppercase ${CATEGORY_BADGE_STYLES[pos.category]}`}
                            >
                              {pos.symbol}
                            </span>
                          </div>
                          <p className="tabular-nums mt-0.5 text-xs text-slate-500">
                            Qty: <strong>{pos.quantity}</strong> {pos.unitLabel} ·{' '}
                            {pos.accountNames.join(', ')}
                          </p>
                        </div>
                        <span
                          className={`tabular-nums inline-flex shrink-0 items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-bold ${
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
                          <span className="text-slate-500">Current Value</span>
                          <MaskedAmount
                            value={formatTry(Math.round(pos.currentMarketValue))}
                            maskKey="wealth_invest"
                            privacy={privacy}
                            showToggle={false}
                            className="tabular-nums font-extrabold text-slate-900 dark:text-white"
                          />
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Break-Even (incl. fee)</span>
                          <span className="tabular-nums font-semibold">
                            ₺{pos.breakEvenUnitPrice.toFixed(2)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Current / Buyback Price</span>
                          <span className="tabular-nums font-semibold">
                            ₺{pos.effectiveBuybackUnitPrice.toFixed(2)}
                          </span>
                        </div>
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

                      {/* Quick Position Actions */}
                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-slate-200/70 pt-2 dark:border-slate-800/70">
                        <button
                          type="button"
                          onClick={() => openTradeFor({ assetId: pos.asset, action: 'buy' })}
                          className="rounded-lg bg-emerald-500/15 px-2 py-1 text-[10px] font-bold text-emerald-700 hover:bg-emerald-500 hover:text-slate-950 dark:text-emerald-300"
                        >
                          ▲ Buy More
                        </button>
                        <button
                          type="button"
                          onClick={() => openTradeFor({ assetId: pos.asset, action: 'sell' })}
                          className="rounded-lg bg-rose-500/15 px-2 py-1 text-[10px] font-bold text-rose-700 hover:bg-rose-500 hover:text-white dark:text-rose-300"
                        >
                          ▼ Sell
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (isEditingPrice) {
                              setEditingPriceAssetId(null);
                            } else {
                              setEditingPriceAssetId(pos.asset);
                              setInlinePriceValue(String(Math.round(pos.effectiveBuybackUnitPrice * 100) / 100));
                            }
                          }}
                          className="ml-auto text-[10px] font-bold text-slate-500 underline hover:text-slate-800 dark:hover:text-slate-200"
                        >
                          {isEditingPrice ? 'Cancel' : 'Update Price'}
                        </button>
                      </div>

                      {isEditingPrice && (
                        <div className="mt-2 flex items-center gap-1.5">
                          <input
                            type="number"
                            step="0.01"
                            value={inlinePriceValue}
                            onChange={(e) => setInlinePriceValue(e.target.value)}
                            className="tabular-nums flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold dark:border-slate-700 dark:bg-slate-900"
                          />
                          <button
                            type="button"
                            onClick={() => void handleSaveInlinePrice(pos.asset)}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1 text-xs font-bold text-slate-950"
                          >
                            <Check className="h-3 w-3" />
                            Save
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Transaction Ledger */}
          {recentTrades.length > 0 && (
            <div className="border-t border-slate-100 pt-3 dark:border-slate-800/80">
              <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Buy &amp; Sell Trade History ({recentTrades.length})
              </p>
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {recentTrades.map((tx) => {
                  const realized = activePortfolio.realizedPnLByTxId[tx.id];
                  const meta = resolveInvestmentAssetMeta(tx.asset, customAssets, {
                    label: tx.asset_label,
                    category: tx.asset_category,
                  });
                  return (
                    <div
                      key={tx.id}
                      className="flex items-center justify-between gap-2 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                              tx.action === 'buy'
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                            }`}
                          >
                            {tx.action === 'buy' ? '▲ buy' : '▼ sell'}
                          </span>
                          <span className="font-bold text-slate-900 dark:text-white">
                            {tx.quantity} {meta.unitLabel} {meta.shortLabel}
                          </span>
                          <ProvenanceBadge
                            createdBy={tx.created_by}
                            updatedBy={tx.updated_by}
                          />
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-400">
                          {formatShortDate(tx.date)} · {tx.account_name || tx.bank} · @₺
                          {tx.unit_price}
                          {tx.commission_fee > 0 ? ` (₺${tx.commission_fee} fee)` : ''}
                          {tx.notes ? ` · ${tx.notes}` : ''}
                        </p>
                        {tx.action === 'sell' && realized !== undefined && (
                          <span
                            className={`tabular-nums text-[11px] font-bold ${
                              realized >= 0 ? 'text-emerald-500' : 'text-rose-500'
                            }`}
                          >
                            Realized: {formatTry(Math.round(realized), { signed: true })}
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

        {/* Right Column (5): Asset Catalog (All 14 Precious Metals + Custom Stocks/Funds/AI Labels + FX) */}
        <section className="space-y-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900/80 lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Coins className="h-4 w-4 text-amber-500" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Investment Options &amp; Labels
              </h2>
            </div>
          </div>

          {/* 3 Catalog Tabs */}
          <div className="grid grid-cols-3 rounded-xl border border-slate-200 bg-slate-100 p-0.5 text-xs font-bold dark:border-slate-800 dark:bg-slate-950">
            <button
              type="button"
              onClick={() => setCatalogTab('metals')}
              className={`rounded-lg py-1.5 transition ${
                catalogTab === 'metals'
                  ? 'bg-amber-500 text-slate-950 shadow-xs'
                  : 'text-slate-500'
              }`}
            >
              Metals ({PRECIOUS_METAL_ASSETS.length})
            </button>
            <button
              type="button"
              onClick={() => setCatalogTab('custom')}
              className={`rounded-lg py-1.5 transition ${
                catalogTab === 'custom'
                  ? 'bg-emerald-500 text-slate-950 shadow-xs'
                  : 'text-slate-500'
              }`}
            >
              Stocks &amp; Labels ({customAssets.length})
            </button>
            <button
              type="button"
              onClick={() => setCatalogTab('fx')}
              className={`rounded-lg py-1.5 transition ${
                catalogTab === 'fx'
                  ? 'bg-sky-500 text-slate-950 shadow-xs'
                  : 'text-slate-500'
              }`}
            >
              FX ({FX_INVESTMENT_ASSETS.length})
            </button>
          </div>

          {/* Custom Stock / ETF / Fund / Crypto Label Creator Form */}
          {showCustomAssetForm && (
            <form
              onSubmit={handleSaveCustomAsset}
              className="space-y-2.5 rounded-2xl border border-emerald-500/35 bg-emerald-500/5 p-3.5"
            >
              <p className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                {editingCustomAssetId
                  ? 'Edit Custom Stock / Asset Label'
                  : 'Create Custom Stock, Fund or Asset Label'}
              </p>
              <div className="grid grid-cols-2 gap-2">
                <div className="col-span-2">
                  <label className="text-[10px] font-bold uppercase text-slate-500">
                    Label / Name
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Türk Hava Yolları, Apple Inc., Ak Portföy Teknoloji"
                    value={customLabel}
                    onChange={(e) => setCustomLabel(e.target.value)}
                    required
                    className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-800 dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">
                    Ticker / Symbol
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. THYAO, AAPL, AFT"
                    value={customSymbol}
                    onChange={(e) => setCustomSymbol(e.target.value.toUpperCase())}
                    className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono font-bold uppercase dark:border-slate-800 dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">Category</label>
                  <select
                    value={customCategory}
                    onChange={(e) => {
                      const cat = e.target.value as InvestmentAssetCategory;
                      setCustomCategory(cat);
                      const defUnit = CUSTOM_CATEGORY_OPTIONS.find((c) => c.value === cat)?.defaultUnit;
                      if (defUnit) setCustomUnitLabel(defUnit);
                    }}
                    className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
                  >
                    {CUSTOM_CATEGORY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">
                    Price Currency
                  </label>
                  <select
                    value={customCurrency}
                    onChange={(e) => setCustomCurrency(e.target.value as Currency)}
                    className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
                  >
                    <option value="TRY">TRY (₺)</option>
                    <option value="USD">USD ($)</option>
                    <option value="EUR">EUR (€)</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">
                    Current Price ({customCurrency})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="Optional latest price"
                    value={customPrice}
                    onChange={(e) => setCustomPrice(e.target.value)}
                    className="tabular-nums mt-0.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setShowCustomAssetForm(false);
                    setEditingCustomAssetId(null);
                  }}
                  className="px-2.5 py-1 text-xs text-slate-500"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-emerald-500 px-3.5 py-1.5 text-xs font-extrabold text-slate-950"
                >
                  {editingCustomAssetId ? 'Save Label' : 'Create Label'}
                </button>
              </div>
            </form>
          )}

          {/* TAB 1: All 14 Built-in Precious Metals */}
          {catalogTab === 'metals' && (
            <div className="space-y-2">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Every Turkish Darphane coin &amp; global bullion metal built in. Gold coins &amp; ounces auto-track Gram Gold unless you set a custom price.
              </p>
              <div className="max-h-[460px] space-y-1.5 overflow-y-auto pr-0.5">
                {PRECIOUS_METAL_ASSETS.map((metal) => {
                  const estPrice = computeSuggestedPriceTry(metal.id);
                  const isEditing = editingPriceAssetId === metal.id;
                  const hasOverride = Boolean(assetPrices[metal.id]?.price);

                  return (
                    <div
                      key={metal.id}
                      className="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950/60"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="truncate text-xs font-bold text-slate-900 dark:text-white">
                              {metal.label}
                            </p>
                            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-extrabold text-amber-700 dark:text-amber-300">
                              {metal.symbol}
                            </span>
                          </div>
                          <p className="tabular-nums mt-0.5 text-[11px] text-slate-500">
                            {estPrice > 0
                              ? `Est. ₺${estPrice.toLocaleString('tr-TR', { maximumFractionDigits: 2 })}/${metal.unitLabel}`
                              : 'Set custom price or enter on trade'}
                            {hasOverride ? ' · Custom' : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              if (isEditing) {
                                setEditingPriceAssetId(null);
                              } else {
                                setEditingPriceAssetId(metal.id);
                                setInlinePriceValue(estPrice > 0 ? String(estPrice) : '');
                              }
                            }}
                            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-bold text-slate-600 hover:border-amber-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
                          >
                            Price
                          </button>
                          <button
                            type="button"
                            onClick={() => openTradeFor({ assetId: metal.id, action: 'buy' })}
                            className="rounded-lg bg-emerald-500/15 px-2.5 py-1 text-[10px] font-extrabold text-emerald-700 hover:bg-emerald-500 hover:text-slate-950 dark:text-emerald-300"
                          >
                            + Buy
                          </button>
                        </div>
                      </div>
                      {isEditing && (
                        <div className="mt-2 flex items-center gap-1.5">
                          <input
                            type="number"
                            step="0.01"
                            placeholder={`₺ per ${metal.unitLabel}`}
                            value={inlinePriceValue}
                            onChange={(e) => setInlinePriceValue(e.target.value)}
                            className="tabular-nums flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold dark:border-slate-700 dark:bg-slate-900"
                          />
                          <button
                            type="button"
                            onClick={() => void handleSaveInlinePrice(metal.id)}
                            className="rounded-lg bg-amber-500 px-2.5 py-1 text-xs font-bold text-slate-950"
                          >
                            Save
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 2: User & AI-Created Custom Stocks, ETFs, TEFAS Funds & Labels */}
          {catalogTab === 'custom' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Create your own stock, ETF, TEFAS fund, or crypto labels — or ask AI via MCP to create &amp; price them for you.
                </p>
                <button
                  type="button"
                  onClick={() => openNewCustomAsset('stock')}
                  className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-emerald-500 px-2.5 py-1.5 text-xs font-bold text-slate-950"
                >
                  <Plus className="h-3.5 w-3.5" />
                  New Label
                </button>
              </div>

              <div className="flex items-start gap-2 rounded-2xl border border-violet-500/25 bg-violet-500/10 p-3 text-[11px] text-violet-900 dark:text-violet-200">
                <Bot className="mt-0.5 h-4 w-4 shrink-0 text-violet-500" />
                <p>
                  <strong>AI Helper Ready:</strong> Tell your AI assistant (e.g.{' '}
                  <em>&ldquo;Create a stock label for THYAO and AAPL with today&apos;s prices&rdquo;</em>)
                  and it will add them via <code className="font-mono">save_custom_investment_asset</code>{' '}
                  with an <strong>AI</strong> badge so you can trade or edit them here.
                </p>
              </div>

              {customAssets.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 p-6 text-center dark:border-slate-800">
                  <Sparkles className="mx-auto h-6 w-6 text-emerald-500" />
                  <p className="mt-2 text-xs font-bold text-slate-700 dark:text-slate-200">
                    No custom stock or fund labels yet
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Click <strong>+ New Label</strong> to add any BIST stock (THYAO, TUPRS, ASELS),
                    US stock (AAPL, VOO), TEFAS fund, or crypto.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {customAssets.map((c) => {
                    const isEditing = editingPriceAssetId === c.id;
                    return (
                      <div
                        key={c.id}
                        className="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950/60"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-xs font-extrabold text-slate-900 dark:text-white">
                                {c.symbol}
                              </span>
                              <span
                                className={`rounded px-1.5 py-0.5 text-[9px] font-extrabold uppercase ${CATEGORY_BADGE_STYLES[c.category]}`}
                              >
                                {c.category}
                              </span>
                              <ProvenanceBadge
                                createdBy={c.created_by}
                                updatedBy={c.updated_by}
                                sourceNote={c.source_note}
                              />
                            </div>
                            <p className="truncate text-xs font-semibold text-slate-700 dark:text-slate-300">
                              {c.label}
                            </p>
                            <p className="tabular-nums mt-0.5 text-[11px] text-slate-500">
                              {c.current_price
                                ? `${c.current_price} ${c.currency}/${c.unit_label}`
                                : `No price set yet (${c.currency})`}
                              {c.price_updated_at ? ` · ${c.price_updated_at}` : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => openTradeFor({ assetId: c.id, action: 'buy' })}
                              className="rounded-lg bg-emerald-500/15 px-2 py-1 text-[10px] font-extrabold text-emerald-700 hover:bg-emerald-500 hover:text-slate-950 dark:text-emerald-300"
                            >
                              + Buy
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (isEditing) {
                                  setEditingPriceAssetId(null);
                                } else {
                                  setEditingPriceAssetId(c.id);
                                  setInlinePriceValue(c.current_price ? String(c.current_price) : '');
                                }
                              }}
                              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-bold text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
                            >
                              Price
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditCustomAsset(c)}
                              className="rounded-lg p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                              aria-label="Edit custom label"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteCustomAsset(c)}
                              className="rounded-lg p-1 text-slate-400 hover:text-rose-500"
                              aria-label="Delete custom label"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                        {isEditing && (
                          <div className="mt-2 flex items-center gap-1.5">
                            <input
                              type="number"
                              step="0.01"
                              placeholder={`Price in ${c.currency}`}
                              value={inlinePriceValue}
                              onChange={(e) => setInlinePriceValue(e.target.value)}
                              className="tabular-nums flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold dark:border-slate-700 dark:bg-slate-900"
                            />
                            <button
                              type="button"
                              onClick={() => void handleSaveInlinePrice(c.id)}
                              className="rounded-lg bg-emerald-500 px-2.5 py-1 text-xs font-bold text-slate-950"
                            >
                              Save
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: Foreign Currencies (FX) */}
          {catalogTab === 'fx' && (
            <div className="space-y-2">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Track foreign currency holdings alongside metals &amp; stocks.
              </p>
              {FX_INVESTMENT_ASSETS.map((fx) => {
                const estPrice = computeSuggestedPriceTry(fx.id);
                const isEditing = editingPriceAssetId === fx.id;

                return (
                  <div
                    key={fx.id}
                    className="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950/60"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Globe2 className="h-4 w-4 shrink-0 text-sky-500" />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-slate-900 dark:text-white">
                            {fx.label}
                          </p>
                          <p className="tabular-nums text-[11px] text-slate-500">
                            {estPrice > 0
                              ? `Est. ₺${estPrice.toFixed(2)}/${fx.symbol}`
                              : 'Set TRY rate or enter on trade'}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            if (isEditing) {
                              setEditingPriceAssetId(null);
                            } else {
                              setEditingPriceAssetId(fx.id);
                              setInlinePriceValue(estPrice > 0 ? String(estPrice) : '');
                            }
                          }}
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-bold text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
                        >
                          Rate
                        </button>
                        <button
                          type="button"
                          onClick={() => openTradeFor({ assetId: fx.id, action: 'buy' })}
                          className="rounded-lg bg-emerald-500/15 px-2.5 py-1 text-[10px] font-extrabold text-emerald-700 hover:bg-emerald-500 hover:text-slate-950 dark:text-emerald-300"
                        >
                          + Buy
                        </button>
                      </div>
                    </div>
                    {isEditing && (
                      <div className="mt-2 flex items-center gap-1.5">
                        <input
                          type="number"
                          step="0.01"
                          placeholder={`TRY per 1 ${fx.symbol}`}
                          value={inlinePriceValue}
                          onChange={(e) => setInlinePriceValue(e.target.value)}
                          className="tabular-nums flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold dark:border-slate-700 dark:bg-slate-900"
                        />
                        <button
                          type="button"
                          onClick={() => void handleSaveInlinePrice(fx.id)}
                          className="rounded-lg bg-sky-500 px-2.5 py-1 text-xs font-bold text-slate-950"
                        >
                          Save
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
