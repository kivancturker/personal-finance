import { useEffect, useState } from 'react';
import {
  Archive,
  Banknote,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Landmark,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  TrendingUp,
  Utensils,
  Wallet,
} from 'lucide-react';
import type {
  Account,
  AccountStatus,
  AccountType,
  Income,
  IncomeType,
} from '@budget-os/shared';
import {
  deleteAccount,
  deleteIncome,
  reconcileAccountBalance,
  saveAccount,
  saveIncome,
} from '../db/sync';
import {
  calculateCardRevolvingInterest,
  formatShortDate,
  formatTry,
  isAccountActive,
  toIsoDate,
  type AccountBalance,
  type PortfolioSummary,
} from '../domain';
import type { PrivacyMaskState } from '../hooks/usePrivacyMask';
import {
  GlobalPrivacyToggle,
  MaskedAmount,
  ProvenanceBadge,
} from '../components/PrivacyMask';

interface AccountsPageProps {
  accountBalances: AccountBalance[];
  income: Income[];
  portfolio: PortfolioSummary;
  privacy: PrivacyMaskState;
  onLogMissingExpense: (accountName: string, amount: number) => void;
  onOpenInvestments: () => void;
  onNotify: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

const ACCOUNT_TYPE_META: Record<
  AccountType,
  { label: string; icon: typeof Landmark; badgeClass: string }
> = {
  cash: {
    label: 'Bank Account',
    icon: Landmark,
    badgeClass: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  },
  physical_cash: {
    label: 'Cash on Me',
    icon: Wallet,
    badgeClass: 'bg-teal-500/15 text-teal-700 dark:text-teal-300',
  },
  investment: {
    label: 'Investment',
    icon: TrendingUp,
    badgeClass: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  },
  credit_card: {
    label: 'Credit Card',
    icon: CreditCard,
    badgeClass: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  },
  meal_card: {
    label: 'Restricted Meal Card',
    icon: Utensils,
    badgeClass: 'bg-violet-500/15 text-violet-700 dark:text-violet-300',
  },
};

export function AccountsPage({
  accountBalances,
  income,
  portfolio,
  privacy,
  onLogMissingExpense,
  onOpenInvestments,
  onNotify,
}: AccountsPageProps) {
  const [syncingAccountId, setSyncingAccountId] = useState<string | null>(null);
  const [actualInput, setActualInput] = useState('');
  const [showClosed, setShowClosed] = useState(false);

  // Add / Edit account state
  const [showAccountForm, setShowAccountForm] = useState(false);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [accName, setAccName] = useState('');
  const [bankName, setBankName] = useState('Ziraat Bank');
  const [accType, setAccType] = useState<AccountType>('cash');
  const [startingBalance, setStartingBalance] = useState('0');
  const [balanceAsOfDate, setBalanceAsOfDate] = useState(() => toIsoDate(new Date()));
  const [accStatus, setAccStatus] = useState<AccountStatus>('active');
  const [statementDay, setStatementDay] = useState('15');
  const [dueDay, setDueDay] = useState('25');
  const [interestRatePct, setInterestRatePct] = useState('');
  const [unpaidStmtBalance, setUnpaidStmtBalance] = useState('');

  // Add income / variable salary adjustment state
  const [showAddIncome, setShowAddIncome] = useState(false);
  const [incType, setIncType] = useState<IncomeType>('salary');
  const [incAmount, setIncAmount] = useState('');
  const [incAccount, setIncAccount] = useState(
    () =>
      accountBalances.find((b) => isAccountActive(b.account))?.account.account_name ??
      accountBalances[0]?.account.account_name ??
      ''
  );
  const [incExpectedDay, setIncExpectedDay] = useState('5');
  const [incDate, setIncDate] = useState(() => toIsoDate(new Date()));
  const [incRecurring, setIncRecurring] = useState(true);
  const [incPrivate, setIncPrivate] = useState(true);
  const [incCountsInBudget, setIncCountsInBudget] = useState(false);
  const [incAffectsBalance, setIncAffectsBalance] = useState(true);
  const [incNotes, setIncNotes] = useState('');

  const activeBalances = accountBalances.filter((b) => isAccountActive(b.account));
  const closedBalances = accountBalances.filter((b) => !isAccountActive(b.account));

  useEffect(() => {
    if (
      activeBalances.length > 0 &&
      !activeBalances.some((b) => b.account.account_name === incAccount)
    ) {
      setIncAccount(activeBalances[0].account.account_name);
    }
  }, [activeBalances, incAccount]);

  const liquidCash = activeBalances
    .filter(
      (b) =>
        (b.account.account_type === 'cash' || b.account.account_type === 'physical_cash') &&
        b.account.counts_in_net_worth
    )
    .reduce((sum, b) => sum + b.calculatedBalance, 0);

  const cardDebt = activeBalances
    .filter((b) => b.account.account_type === 'credit_card')
    .reduce((sum, b) => sum + b.calculatedBalance, 0);

  const netWorthBaseline = accountBalances
    .filter((b) => b.account.counts_in_net_worth)
    .reduce((sum, b) => sum + b.calculatedBalance, 0);

  const openNewAccountForm = (presetType: AccountType = 'cash') => {
    setEditingAccount(null);
    setAccName(presetType === 'physical_cash' ? 'Cash on Me' : '');
    setBankName(presetType === 'physical_cash' ? 'Wallet' : 'Ziraat Bank');
    setAccType(presetType);
    setStartingBalance('0');
    setBalanceAsOfDate(toIsoDate(new Date()));
    setAccStatus('active');
    setStatementDay('15');
    setDueDay('25');
    setInterestRatePct(presetType === 'credit_card' ? '4.25' : '');
    setUnpaidStmtBalance('');
    setShowAccountForm(true);
  };

  const openEditAccountForm = (acc: Account) => {
    setEditingAccount(acc);
    setAccName(acc.account_name);
    setBankName(acc.bank_name);
    setAccType(acc.account_type);
    setStartingBalance(String(acc.starting_balance));
    setBalanceAsOfDate(acc.balance_as_of_date ?? '');
    setAccStatus(acc.status ?? 'active');
    setStatementDay(acc.statement_day ? String(acc.statement_day) : '15');
    setDueDay(acc.due_day ? String(acc.due_day) : '25');
    setInterestRatePct(
      acc.monthly_interest_rate_pct !== undefined ? String(acc.monthly_interest_rate_pct) : ''
    );
    setUnpaidStmtBalance(
      acc.unpaid_statement_balance !== undefined ? String(acc.unpaid_statement_balance) : ''
    );
    setShowAccountForm(true);
  };

  const startBalanceSync = (entry: AccountBalance) => {
    setSyncingAccountId(entry.account.id);
    setActualInput(String(entry.calculatedBalance));
  };

  const applyBalanceSync = async (entry: AccountBalance) => {
    const parsed = parseFloat(actualInput.replace(',', '.'));
    if (Number.isNaN(parsed)) return;

    const result = await reconcileAccountBalance({
      accountName: entry.account.account_name,
      actualBalance: parsed,
      calculatedBalance: entry.calculatedBalance,
    });

    setSyncingAccountId(null);
    if (!result) {
      onNotify(`${entry.account.account_name} is an Exact Match ✓`, 'info');
      return;
    }

    const delta = parsed - entry.calculatedBalance;
    onNotify(
      `Reconciled ${entry.account.account_name} (${formatTry(delta, { signed: true })})`,
      'success'
    );
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accName.trim()) return;
    const parsedRate = parseFloat(interestRatePct.replace(',', '.'));
    const parsedUnpaid = parseFloat(unpaidStmtBalance.replace(',', '.'));

    await saveAccount({
      id: editingAccount?.id,
      created_by: editingAccount?.created_by,
      account_name: accName.trim(),
      bank_name: bankName.trim() || (accType === 'physical_cash' ? 'Wallet' : 'Bank'),
      account_type: accType,
      currency: editingAccount?.currency ?? 'TRY',
      starting_balance:
        accType === 'investment'
          ? editingAccount?.starting_balance ?? 0
          : parseFloat(startingBalance.replace(',', '.')) || 0,
      counts_in_net_worth: accType !== 'meal_card',
      statement_day: accType === 'credit_card' ? Number(statementDay) || 15 : null,
      due_day: accType === 'credit_card' ? Number(dueDay) || 25 : null,
      is_private: editingAccount?.is_private ?? false,
      status: accStatus,
      balance_as_of_date: balanceAsOfDate || undefined,
      monthly_interest_rate_pct:
        accType === 'credit_card' && !Number.isNaN(parsedRate) && parsedRate >= 0
          ? parsedRate
          : undefined,
      unpaid_statement_balance:
        accType === 'credit_card' && !Number.isNaN(parsedUnpaid) && parsedUnpaid >= 0
          ? parsedUnpaid
          : undefined,
    });

    setShowAccountForm(false);
    setEditingAccount(null);
    onNotify(
      editingAccount
        ? `Updated "${accName.trim()}"`
        : `Added account "${accName.trim()}"`,
      'success'
    );
  };

  const handleToggleCloseAccount = async (acc: Account) => {
    const nextStatus: AccountStatus = acc.status === 'closed' ? 'active' : 'closed';
    await saveAccount({ ...acc, status: nextStatus });
    onNotify(
      nextStatus === 'closed'
        ? `Archived "${acc.account_name}" (history preserved)`
        : `Re-activated "${acc.account_name}"`,
      'info'
    );
  };

  const handleAddIncome = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parseFloat(incAmount.replace(',', '.'));
    if (!amount || amount <= 0) return;

    await saveIncome({
      date: incDate,
      expected_day: Number(incExpectedDay) || 5,
      type: incType,
      target_account: incAccount,
      amount,
      is_recurring: incType === 'overtime' || incType === 'salary_deduction' ? false : incRecurring,
      notes: incNotes.trim(),
      is_private: incPrivate,
      counts_in_safe_to_spend: incType === 'overtime' ? incCountsInBudget : undefined,
      affects_balance: incType === 'salary_deduction' ? incAffectsBalance : true,
    });
    setIncAmount('');
    setIncNotes('');
    setShowAddIncome(false);
    onNotify(
      incType === 'salary_deduction'
        ? `Logged salary cut (${formatTry(-amount, { signed: true })})`
        : `Logged ${incType.replace('_', ' ')} (${formatTry(amount)})`,
      'success'
    );
  };

  const sortedIncome = [...income].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12);

  const renderAccountCard = (entry: AccountBalance) => {
    const { account, calculatedBalance } = entry;
    const meta = ACCOUNT_TYPE_META[account.account_type];
    const Icon = meta.icon;
    const isSyncingThis = syncingAccountId === account.id;
    const parsedActual = parseFloat(actualInput.replace(',', '.'));
    const hasValidActual = actualInput.trim() !== '' && !Number.isNaN(parsedActual);
    const previewDelta = hasValidActual
      ? Math.round((parsedActual - calculatedBalance) * 100) / 100
      : 0;
    const isClosed = account.status === 'closed';

    const interestInfo =
      account.account_type === 'credit_card' &&
      (account.monthly_interest_rate_pct ?? 0) > 0
        ? calculateCardRevolvingInterest(
            account.unpaid_statement_balance ?? 0,
            account.monthly_interest_rate_pct ?? 0
          )
        : null;

    return (
      <div
        key={account.id}
        className={`rounded-2xl border p-4 shadow-sm transition ${
          isClosed
            ? 'border-slate-200/70 bg-slate-50/70 opacity-75 dark:border-slate-800/70 dark:bg-slate-900/40'
            : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/75'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className={`mt-0.5 rounded-xl p-2 ${meta.badgeClass}`}>
              <Icon className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <p className="truncate text-sm font-bold text-slate-900 dark:text-white">
                  {account.account_name}
                </p>
                <ProvenanceBadge
                  createdBy={account.created_by}
                  updatedBy={account.updated_by}
                  sourceNote={account.source_note}
                />
                {isClosed && (
                  <span className="rounded-md bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                    Closed
                  </span>
                )}
                {!account.counts_in_net_worth && (
                  <span className="rounded-md bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-violet-700 dark:text-violet-300">
                    Not in Net Worth
                  </span>
                )}
              </div>
              <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                <Building2 className="h-3 w-3" />
                <span>{account.bank_name}</span>
                {account.statement_day && (
                  <span>
                    · Cut {account.statement_day}th / Due {account.due_day}th
                  </span>
                )}
                {account.balance_as_of_date && (
                  <span className="text-[10px] text-slate-400">
                    · Anchor {account.balance_as_of_date}
                  </span>
                )}
              </p>
              {interestInfo && (
                <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">
                  Revolving rate: <strong>{account.monthly_interest_rate_pct}%</strong>/mo (Eff.{' '}
                  <strong>{interestInfo.effectiveRatePct.toFixed(2)}%</strong> w/ KKDF+BSMV)
                  {(account.unpaid_statement_balance ?? 0) > 0 && (
                    <>
                      {' '}
                      · Est. interest{' '}
                      <MaskedAmount
                        value={formatTry(Math.round(interestInfo.effectiveMonthlyInterest))}
                        maskKey={`acc_int_${account.id}`}
                        privacy={privacy}
                        showToggle={false}
                        className="tabular-nums font-bold"
                      />
                    </>
                  )}
                </p>
              )}
            </div>
          </div>

          <div className="text-right shrink-0">
            {(() => {
              const invStat =
                account.account_type === 'investment'
                  ? portfolio.byInvestmentAccount[account.account_name]
                  : undefined;
              const displayBalance =
                account.account_type === 'investment'
                  ? calculatedBalance + (invStat?.marketValue ?? 0)
                  : calculatedBalance;
              return (
                <MaskedAmount
                  value={formatTry(Math.round(displayBalance))}
                  maskKey={`acc_${account.id}`}
                  privacy={privacy}
                  className={`tabular-nums text-lg font-extrabold ${
                    displayBalance < 0
                      ? 'text-rose-500'
                      : 'text-slate-900 dark:text-white'
                  }`}
                />
              );
            })()}
            <div className="mt-1.5 flex items-center justify-end gap-1">
              {!isClosed && account.account_type === 'investment' ? (
                <button
                  type="button"
                  onClick={onOpenInvestments}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[11px] font-bold text-amber-700 transition hover:bg-amber-500 hover:text-slate-950 dark:text-amber-300"
                >
                  <TrendingUp className="h-3 w-3" />
                  Assets →
                </button>
              ) : (
                !isClosed && (
                  <button
                    type="button"
                    onClick={() =>
                      isSyncingThis ? setSyncingAccountId(null) : startBalanceSync(entry)
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[11px] font-bold text-emerald-700 transition hover:bg-emerald-500 hover:text-slate-950 dark:text-emerald-300"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Check
                  </button>
                )
              )}
              <button
                type="button"
                onClick={() => openEditAccountForm(account)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
                aria-label="Edit account"
                title="Edit account"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void handleToggleCloseAccount(account)}
                className="rounded-lg p-1 text-slate-400 hover:bg-amber-500/10 hover:text-amber-500"
                aria-label={isClosed ? 'Restore account' : 'Archive / close account'}
                title={isClosed ? 'Restore account' : 'Close / Archive account'}
              >
                <Archive className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={async () => {
                  await deleteAccount(account.id);
                  onNotify(`Removed ${account.account_name}`, 'info');
                }}
                className="rounded-lg p-1 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500"
                aria-label="Delete account"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Inline Smart Discrepancy Detector (Spec §9.6) */}
        {isSyncingThis && (
          <div className="mt-3 space-y-2.5 rounded-xl border border-emerald-500/30 bg-slate-50 p-3 dark:bg-slate-950/80">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              Enter actual balance shown in {account.bank_name}:
            </p>
            {account.account_type === 'credit_card' && (
              <p className="text-[11px] text-slate-500">
                Enter credit card debt as a negative number (e.g. -4250).
              </p>
            )}
            <div className="flex items-center gap-2">
              <input
                type="number"
                step="0.01"
                value={actualInput}
                onChange={(e) => setActualInput(e.target.value)}
                className="tabular-nums flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900"
              />
              <button
                type="button"
                onClick={() => setSyncingAccountId(null)}
                className="rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-500"
              >
                Cancel
              </button>
            </div>

            {hasValidActual && Math.abs(previewDelta) < 0.01 ? (
              <div className="flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4" />
                  Exact Match ✓ — No unaccounted spending!
                </span>
                <button
                  type="button"
                  onClick={() => setSyncingAccountId(null)}
                  className="underline"
                >
                  Done
                </button>
              </div>
            ) : hasValidActual ? (
              <div className="space-y-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs">
                <p className="font-semibold text-amber-900 dark:text-amber-100">
                  Discrepancy:{' '}
                  <strong className={previewDelta < 0 ? 'text-rose-600 dark:text-rose-300' : 'text-emerald-700 dark:text-emerald-300'}>
                    {formatTry(Math.abs(previewDelta))} unaccounted
                  </strong>{' '}
                  ({previewDelta < 0 ? 'actual balance is lower' : 'actual balance is higher'})
                </p>
                <div className="flex flex-wrap gap-2">
                  {previewDelta < 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setSyncingAccountId(null);
                        onLogMissingExpense(account.account_name, Math.abs(previewDelta));
                      }}
                      className="rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-extrabold text-slate-950 hover:bg-emerald-400"
                    >
                      Log Missing Expense ({formatTry(Math.abs(previewDelta))})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void applyBalanceSync(entry)}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Quick-Reconcile
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4 lg:space-y-6">
      {/* Privacy Header Strip (Spec §9.2) */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 shadow-xs dark:border-slate-800 dark:bg-slate-900/70">
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
          Balances &amp; salary are hidden by default for public privacy. Tap any eye icon or reveal all.
        </p>
        <GlobalPrivacyToggle privacy={privacy} />
      </div>

      {/* Top Summary Strip (Censored by default) */}
      <section className="grid grid-cols-3 gap-2 lg:gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900/80 lg:p-5">
          <p className="text-[10px] font-semibold uppercase text-slate-500 lg:text-xs">
            Liquid Cash + Pocket
          </p>
          <div className="mt-1">
            <MaskedAmount
              value={formatTry(Math.round(liquidCash))}
              maskKey="summary_liquid_cash"
              privacy={privacy}
              className="tabular-nums text-base font-extrabold text-emerald-600 dark:text-emerald-400 lg:text-2xl"
            />
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900/80 lg:p-5">
          <p className="text-[10px] font-semibold uppercase text-slate-500 lg:text-xs">
            Card Balance
          </p>
          <div className="mt-1">
            <MaskedAmount
              value={formatTry(Math.round(cardDebt))}
              maskKey="summary_card_debt"
              privacy={privacy}
              className="tabular-nums text-base font-extrabold text-rose-500 lg:text-2xl"
            />
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900/80 lg:p-5">
          <p className="text-[10px] font-semibold uppercase text-slate-500 lg:text-xs">
            Accounts Net
          </p>
          <div className="mt-1">
            <MaskedAmount
              value={formatTry(Math.round(netWorthBaseline))}
              maskKey="summary_net_baseline"
              privacy={privacy}
              className="tabular-nums text-base font-extrabold text-slate-900 dark:text-white lg:text-2xl"
            />
          </div>
        </div>
      </section>

      {/* Desktop 12-Col Split: Wallets (7) + Income (5) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start lg:gap-6">
        {/* Accounts List with Smart Discrepancy Detector */}
        <section className="space-y-2.5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Banks, Cards &amp; Pocket Cash
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Multi-bank wallets, credit card interest rates &amp; discrepancy checks
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => openNewAccountForm('physical_cash')}
                className="inline-flex items-center gap-1 rounded-xl border border-teal-500/30 bg-teal-500/10 px-2.5 py-1.5 text-xs font-bold text-teal-700 transition hover:bg-teal-500/20 dark:text-teal-300"
              >
                <Wallet className="h-3.5 w-3.5" />
                + Cash on Me
              </button>
              <button
                type="button"
                onClick={() =>
                  showAccountForm && !editingAccount
                    ? setShowAccountForm(false)
                    : openNewAccountForm('cash')
                }
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 transition hover:border-emerald-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
              >
                <Plus className="h-3.5 w-3.5" />
                Account
              </button>
            </div>
          </div>

          {showAccountForm && (
            <form
              onSubmit={handleSaveAccount}
              className="space-y-3 rounded-2xl border border-emerald-500/30 bg-white p-4 dark:bg-slate-900"
            >
              <p className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                {editingAccount
                  ? `Edit Account: ${editingAccount.account_name}`
                  : 'Add Account (Display Label Only — No IBANs/PINs)'}
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  type="text"
                  placeholder="Account label (e.g. DenizBank Vadesiz, Cash on Me)"
                  value={accName}
                  onChange={(e) => setAccName(e.target.value)}
                  required
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-800 dark:bg-slate-950"
                />
                <input
                  type="text"
                  placeholder="Bank / Provider (e.g. Ziraat Bank, DenizBank)"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-800 dark:bg-slate-950"
                />
                <select
                  value={accType}
                  onChange={(e) => setAccType(e.target.value as AccountType)}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-800 dark:bg-slate-950"
                >
                  <option value="cash">Bank Account (Cash)</option>
                  <option value="physical_cash">Cash on Me (Physical Wallet)</option>
                  <option value="credit_card">Credit Card</option>
                  <option value="investment">Investment Account</option>
                  <option value="meal_card">Meal Card (Pluxee)</option>
                </select>
                {accType === 'investment' ? (
                  <div className="flex items-center rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] font-semibold text-amber-800 dark:text-amber-200">
                    No cash balance needed — holdings added on Investments page calculate its value.
                  </div>
                ) : (
                  <input
                    type="number"
                    step="0.01"
                    placeholder="Starting balance (negative for card debt)"
                    value={startingBalance}
                    onChange={(e) => setStartingBalance(e.target.value)}
                    className="tabular-nums rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-800 dark:bg-slate-950"
                  />
                )}
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-400">
                    Balance As-Of Date (Historical Anchor)
                  </label>
                  <input
                    type="date"
                    value={balanceAsOfDate}
                    onChange={(e) => setBalanceAsOfDate(e.target.value)}
                    className="mt-0.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-950"
                  />
                </div>
                {editingAccount && (
                  <div>
                    <label className="text-[10px] font-bold uppercase text-slate-400">
                      Status
                    </label>
                    <select
                      value={accStatus}
                      onChange={(e) => setAccStatus(e.target.value as AccountStatus)}
                      className="mt-0.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold dark:border-slate-800 dark:bg-slate-950"
                    >
                      <option value="active">Active</option>
                      <option value="closed">Closed / Archived</option>
                    </select>
                  </div>
                )}
              </div>

              {accType === 'credit_card' && (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div>
                    <label className="text-[10px] font-bold uppercase text-slate-400">
                      Cut Day
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="31"
                      value={statementDay}
                      onChange={(e) => setStatementDay(e.target.value)}
                      className="mt-0.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold uppercase text-slate-400">
                      Due Day
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="31"
                      value={dueDay}
                      onChange={(e) => setDueDay(e.target.value)}
                      className="mt-0.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold uppercase text-slate-400">
                      Interest %/mo
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="e.g. 4.25"
                      value={interestRatePct}
                      onChange={(e) => setInterestRatePct(e.target.value)}
                      className="tabular-nums mt-0.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold dark:border-slate-800 dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold uppercase text-slate-400">
                      Unpaid Stmt (₺)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="0"
                      value={unpaidStmtBalance}
                      onChange={(e) => setUnpaidStmtBalance(e.target.value)}
                      className="tabular-nums mt-0.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold dark:border-slate-800 dark:bg-slate-950"
                    />
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowAccountForm(false);
                    setEditingAccount(null);
                  }}
                  className="rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-500"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-emerald-500 px-4 py-1.5 text-xs font-bold text-slate-950"
                >
                  {editingAccount ? 'Save Changes' : 'Save Account'}
                </button>
              </div>
            </form>
          )}

          {activeBalances.map(renderAccountCard)}

          {activeBalances.length === 0 && (
            <p className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500 dark:border-slate-800">
              No active accounts yet. Add your banks, credit cards, meal card, or Cash on Me wallet.
            </p>
          )}

          {/* Closed / Archived Accounts (Spec §9.3) */}
          {closedBalances.length > 0 && (
            <div className="pt-2">
              <button
                type="button"
                onClick={() => setShowClosed((v) => !v)}
                className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-500 dark:border-slate-800 dark:bg-slate-900"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Archive className="h-3.5 w-3.5" />
                  Closed / Archived Accounts ({closedBalances.length})
                </span>
                {showClosed ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </button>
              {showClosed && (
                <div className="mt-2 space-y-2">{closedBalances.map(renderAccountCard)}</div>
              )}
            </div>
          )}
        </section>

        {/* Income, Variable Overtime & Vacation/Leave Deductions (Spec §9.5) */}
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/75 lg:col-span-5 lg:p-5">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Banknote className="h-4 w-4 text-emerald-500" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Income &amp; Salary Adjustments
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setShowAddIncome((v) => !v)}
              className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-300"
            >
              <Plus className="h-3.5 w-3.5" />
              Log Income / Cut
            </button>
          </div>

          {showAddIncome && (
            <form
              onSubmit={handleAddIncome}
              className="mb-4 space-y-2.5 rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950"
            >
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={incType}
                  onChange={(e) => {
                    const val = e.target.value as IncomeType;
                    setIncType(val);
                    setIncPrivate(val === 'salary');
                    if (val === 'meal_allowance') {
                      const pluxee = activeBalances.find(
                        (b) => b.account.account_type === 'meal_card'
                      );
                      if (pluxee) setIncAccount(pluxee.account.account_name);
                      setIncExpectedDay('1');
                      setIncRecurring(true);
                    } else if (val === 'salary') {
                      setIncExpectedDay('5');
                      setIncRecurring(true);
                    } else if (val === 'overtime' || val === 'salary_deduction') {
                      setIncRecurring(false);
                    }
                  }}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-800 dark:bg-slate-900"
                >
                  <option value="salary">Fixed Salary</option>
                  <option value="overtime">Overtime / Bonus (+)</option>
                  <option value="salary_deduction">Vacation / Leave Cut (−)</option>
                  <option value="meal_allowance">Meal Allowance</option>
                  <option value="other_personal">Other / Incoming EFT</option>
                </select>

                <input
                  type="number"
                  step="0.01"
                  placeholder="Amount (TRY)"
                  value={incAmount}
                  onChange={(e) => setIncAmount(e.target.value)}
                  required
                  className="tabular-nums rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
                />

                <select
                  value={incAccount}
                  onChange={(e) => setIncAccount(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900"
                >
                  {activeBalances.map((b) => (
                    <option key={b.account.id} value={b.account.account_name}>
                      {b.account.account_name}
                    </option>
                  ))}
                </select>

                <input
                  type="date"
                  value={incDate}
                  onChange={(e) => setIncDate(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900"
                />
              </div>

              <input
                type="text"
                placeholder={
                  incType === 'salary_deduction'
                    ? 'Reason (e.g. 2 days unpaid vacation)'
                    : incType === 'overtime'
                      ? 'Note (e.g. Weekend shift overtime)'
                      : 'Optional note'
                }
                value={incNotes}
                onChange={(e) => setIncNotes(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900"
              />

              {incType === 'overtime' && (
                <label className="flex items-center gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-2 text-[11px] font-semibold text-emerald-800 dark:text-emerald-200">
                  <input
                    type="checkbox"
                    checked={incCountsInBudget}
                    onChange={(e) => setIncCountsInBudget(e.target.checked)}
                  />
                  Add to this cycle&apos;s Safe-to-Spend (unchecked = boosts Savings/Wealth only)
                </label>
              )}

              {incType === 'salary_deduction' && (
                <label className="flex items-center gap-2 rounded-xl border border-rose-500/25 bg-rose-500/10 px-2.5 py-2 text-[11px] font-semibold text-rose-800 dark:text-rose-200">
                  <input
                    type="checkbox"
                    checked={incAffectsBalance}
                    onChange={(e) => setIncAffectsBalance(e.target.checked)}
                  />
                  Also subtract from bank balance (uncheck if salary was already deposited net)
                </label>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-3">
                  {incType !== 'overtime' && incType !== 'salary_deduction' && (
                    <label className="inline-flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={incRecurring}
                        onChange={(e) => setIncRecurring(e.target.checked)}
                      />
                      Recurring (day{' '}
                      <input
                        type="number"
                        min="1"
                        max="31"
                        value={incExpectedDay}
                        onChange={(e) => setIncExpectedDay(e.target.value)}
                        className="w-10 rounded border border-slate-300 px-1 text-center dark:border-slate-700 dark:bg-slate-900"
                      />
                      )
                    </label>
                  )}
                  <label className="inline-flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={incPrivate}
                      onChange={(e) => setIncPrivate(e.target.checked)}
                    />
                    🔒 Private
                  </label>
                </div>
                <button
                  type="submit"
                  className="rounded-xl bg-emerald-500 px-3.5 py-1.5 text-xs font-bold text-slate-950"
                >
                  Save
                </button>
              </div>
            </form>
          )}

          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {sortedIncome.map((inc) => {
              const isCut = inc.type === 'salary_deduction';
              const signedAmount = isCut ? -inc.amount : inc.amount;
              return (
                <div
                  key={inc.id}
                  className="flex items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold capitalize text-slate-900 dark:text-slate-100">
                        {isCut
                          ? 'Vacation / Salary Cut'
                          : inc.type === 'other_personal' && inc.sender_name
                            ? `From ${inc.sender_name}`
                            : inc.type.replace('_', ' ')}
                      </span>
                      <ProvenanceBadge
                        createdBy={inc.created_by}
                        updatedBy={inc.updated_by}
                      />
                      {inc.is_private && <Lock className="h-3 w-3 text-amber-500" />}
                      {inc.type === 'overtime' && inc.counts_in_safe_to_spend && (
                        <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                          +Budget
                        </span>
                      )}
                      {inc.is_recurring && (
                        <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                          Day {inc.expected_day}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {formatShortDate(inc.date)} · {inc.target_account}
                      {inc.sender_bank ? ` · ${inc.sender_bank}` : ''}
                      {inc.notes ? ` · ${inc.notes}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <MaskedAmount
                      value={formatTry(signedAmount, { signed: true })}
                      maskKey={`inc_${inc.id}`}
                      privacy={privacy}
                      className={`tabular-nums text-sm font-bold ${
                        isCut
                          ? 'text-rose-500'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteIncome(inc.id);
                        onNotify('Deleted income entry', 'info');
                      }}
                      className="rounded-lg p-1 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500"
                      aria-label="Delete income"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
            {sortedIncome.length === 0 && (
              <p className="py-3 text-center text-xs text-slate-500">
                No income logged yet. Log your salary to activate Safe-to-Spend.
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
