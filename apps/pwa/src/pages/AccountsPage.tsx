import { useEffect, useState } from 'react';
import {
  Banknote,
  Building2,
  CheckCircle2,
  CreditCard,
  Landmark,
  Lock,
  Plus,
  RefreshCw,
  Trash2,
  TrendingUp,
  Utensils,
} from 'lucide-react';
import type { Account, AccountType, Income, IncomeType } from '@budget-os/shared';
import {
  deleteAccount,
  deleteIncome,
  reconcileAccountBalance,
  saveAccount,
  saveIncome,
} from '../db/sync';
import { formatShortDate, formatTry, toIsoDate, type AccountBalance } from '../domain';

interface AccountsPageProps {
  accountBalances: AccountBalance[];
  income: Income[];
  onNotify: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

const ACCOUNT_TYPE_META: Record<
  AccountType,
  { label: string; icon: typeof Landmark; badgeClass: string }
> = {
  cash: {
    label: 'Cash / Bank',
    icon: Landmark,
    badgeClass: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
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
  onNotify,
}: AccountsPageProps) {
  const [syncingAccountId, setSyncingAccountId] = useState<string | null>(null);
  const [actualInput, setActualInput] = useState('');

  // Add account state
  const [showAddAccount, setShowAddAccount] = useState(false);
  const [accName, setAccName] = useState('');
  const [bankName, setBankName] = useState('Ziraat Bank');
  const [accType, setAccType] = useState<AccountType>('cash');
  const [startingBalance, setStartingBalance] = useState('0');
  const [statementDay, setStatementDay] = useState('15');
  const [dueDay, setDueDay] = useState('25');

  // Add income state
  const [showAddIncome, setShowAddIncome] = useState(false);
  const [incType, setIncType] = useState<IncomeType>('salary');
  const [incAmount, setIncAmount] = useState('');
  const [incAccount, setIncAccount] = useState(
    () => accountBalances[0]?.account.account_name ?? 'Ziraat Vadesiz (TRY)'
  );
  const [incExpectedDay, setIncExpectedDay] = useState('5');
  const [incDate, setIncDate] = useState(() => toIsoDate(new Date()));
  const [incRecurring, setIncRecurring] = useState(true);
  const [incPrivate, setIncPrivate] = useState(true);
  const [incNotes, setIncNotes] = useState('');

  useEffect(() => {
    if (
      accountBalances.length > 0 &&
      !accountBalances.some((b) => b.account.account_name === incAccount)
    ) {
      setIncAccount(accountBalances[0].account.account_name);
    }
  }, [accountBalances, incAccount]);

  const liquidCash = accountBalances
    .filter((b) => b.account.account_type === 'cash' && b.account.counts_in_net_worth)
    .reduce((sum, b) => sum + b.calculatedBalance, 0);

  const cardDebt = accountBalances
    .filter((b) => b.account.account_type === 'credit_card')
    .reduce((sum, b) => sum + b.calculatedBalance, 0);

  const netWorthBaseline = accountBalances
    .filter((b) => b.account.counts_in_net_worth)
    .reduce((sum, b) => sum + b.calculatedBalance, 0);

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
      onNotify(`${entry.account.account_name} is already exact!`, 'info');
      return;
    }

    const delta = parsed - entry.calculatedBalance;
    onNotify(
      `Synced ${entry.account.account_name} (${formatTry(delta, { signed: true })})`,
      'success'
    );
  };

  const handleAddAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accName.trim()) return;
    await saveAccount({
      account_name: accName.trim(),
      bank_name: bankName.trim() || 'Cash',
      account_type: accType,
      currency: 'TRY',
      starting_balance: parseFloat(startingBalance.replace(',', '.')) || 0,
      counts_in_net_worth: accType !== 'meal_card',
      statement_day: accType === 'credit_card' ? Number(statementDay) || 15 : null,
      due_day: accType === 'credit_card' ? Number(dueDay) || 25 : null,
      is_private: false,
    });
    setAccName('');
    setStartingBalance('0');
    setShowAddAccount(false);
    onNotify(`Added account "${accName.trim()}"`, 'success');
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
      is_recurring: incRecurring,
      notes: incNotes.trim(),
      is_private: incPrivate,
    });
    setIncAmount('');
    setIncNotes('');
    setShowAddIncome(false);
    onNotify(`Logged ${incType.replace('_', ' ')} (${formatTry(amount)})`, 'success');
  };

  const sortedIncome = [...income].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8);

  return (
    <div className="space-y-4 lg:space-y-6">
      {/* Top Summary Strip */}
      <section className="grid grid-cols-3 gap-2 lg:gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900/80 lg:p-5">
          <p className="text-[10px] font-semibold uppercase text-slate-500 lg:text-xs">Liquid Cash</p>
          <p className="tabular-nums mt-1 text-base font-extrabold text-emerald-600 dark:text-emerald-400 lg:text-2xl">
            {formatTry(Math.round(liquidCash))}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900/80 lg:p-5">
          <p className="text-[10px] font-semibold uppercase text-slate-500 lg:text-xs">Card Balance</p>
          <p className="tabular-nums mt-1 text-base font-extrabold text-rose-500 lg:text-2xl">
            {formatTry(Math.round(cardDebt))}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900/80 lg:p-5">
          <p className="text-[10px] font-semibold uppercase text-slate-500 lg:text-xs">Net Worth</p>
          <p className="tabular-nums mt-1 text-base font-extrabold text-slate-900 dark:text-white lg:text-2xl">
            {formatTry(Math.round(netWorthBaseline))}
          </p>
        </div>
      </section>

      {/* Desktop 12-Col Split: Wallets (7) + Income (5) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start lg:gap-6">
      {/* Accounts List with 1-Tap Balance Sync */}
      <section className="space-y-2.5 lg:col-span-7">
        <div className="flex items-center justify-between px-0.5">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Wallets &amp; Ziraat Accounts
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Use 1-Tap Balance Sync anytime to match Ziraat Mobile or Pluxee
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAddAccount((v) => !v)}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 transition hover:border-emerald-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
          >
            <Plus className="h-3.5 w-3.5" />
            Account
          </button>
        </div>

        {showAddAccount && (
          <form
            onSubmit={handleAddAccount}
            className="space-y-3 rounded-2xl border border-emerald-500/30 bg-white p-4 dark:bg-slate-900"
          >
            <p className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              Add Account (Display Label Only — No IBANs/PINs)
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                type="text"
                placeholder="Account label (e.g. Ziraat Vadesiz)"
                value={accName}
                onChange={(e) => setAccName(e.target.value)}
                required
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-800 dark:bg-slate-950"
              />
              <input
                type="text"
                placeholder="Bank (e.g. Ziraat Bank)"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-800 dark:bg-slate-950"
              />
              <select
                value={accType}
                onChange={(e) => setAccType(e.target.value as AccountType)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-800 dark:bg-slate-950"
              >
                <option value="cash">Cash / Bank</option>
                <option value="credit_card">Credit Card</option>
                <option value="investment">Investment</option>
                <option value="meal_card">Meal Card (Pluxee)</option>
              </select>
              <input
                type="number"
                step="0.01"
                placeholder="Starting balance (negative for card debt)"
                value={startingBalance}
                onChange={(e) => setStartingBalance(e.target.value)}
                className="tabular-nums rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-800 dark:bg-slate-950"
              />
            </div>

            {accType === 'credit_card' && (
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  min="1"
                  max="31"
                  placeholder="Statement day (15)"
                  value={statementDay}
                  onChange={(e) => setStatementDay(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-800 dark:bg-slate-950"
                />
                <input
                  type="number"
                  min="1"
                  max="31"
                  placeholder="Due day (25)"
                  value={dueDay}
                  onChange={(e) => setDueDay(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-800 dark:bg-slate-950"
                />
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddAccount(false)}
                className="rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-500"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-emerald-500 px-4 py-1.5 text-xs font-bold text-slate-950"
              >
                Save Account
              </button>
            </div>
          </form>
        )}

        {accountBalances.map((entry) => {
          const { account, calculatedBalance } = entry;
          const meta = ACCOUNT_TYPE_META[account.account_type];
          const Icon = meta.icon;
          const isSyncingThis = syncingAccountId === account.id;
          const parsedActual = parseFloat(actualInput.replace(',', '.'));
          const previewDelta = Number.isNaN(parsedActual)
            ? 0
            : parsedActual - calculatedBalance;

          return (
            <div
              key={account.id}
              className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/75"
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
                      {!account.counts_in_net_worth && (
                        <span className="rounded-md bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-violet-700 dark:text-violet-300">
                          Not in Net Worth
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                      <Building2 className="h-3 w-3" />
                      <span>{account.bank_name}</span>
                      {account.statement_day && (
                        <span>
                          · Cut {account.statement_day}th / Due {account.due_day}th
                        </span>
                      )}
                    </p>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <p
                    className={`tabular-nums text-lg font-extrabold ${
                      calculatedBalance < 0
                        ? 'text-rose-500'
                        : 'text-slate-900 dark:text-white'
                    }`}
                  >
                    {formatTry(Math.round(calculatedBalance))}
                  </p>
                  <div className="mt-1 flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        isSyncingThis
                          ? setSyncingAccountId(null)
                          : startBalanceSync(entry)
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[11px] font-bold text-emerald-700 transition hover:bg-emerald-500 hover:text-slate-950 dark:text-emerald-300"
                    >
                      <RefreshCw className="h-3 w-3" />
                      1-Tap Sync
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

              {/* Inline 1-Tap Balance Sync Drawer */}
              {isSyncingThis && (
                <div className="mt-3 rounded-xl border border-emerald-500/30 bg-slate-50 p-3 dark:bg-slate-950/80">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Enter actual balance shown in {account.bank_name} app:
                  </p>
                  {account.account_type === 'credit_card' && (
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Enter credit card debt as a negative number (e.g. -4250).
                    </p>
                  )}
                  <div className="mt-2 flex items-center gap-2">
                    <input
                      type="number"
                      step="0.01"
                      value={actualInput}
                      onChange={(e) => setActualInput(e.target.value)}
                      className="tabular-nums flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900"
                    />
                    <button
                      type="button"
                      onClick={() => applyBalanceSync(entry)}
                      className="inline-flex items-center gap-1 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-extrabold text-slate-950 transition hover:bg-emerald-400"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      Apply
                    </button>
                  </div>
                  <p className="tabular-nums mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                    Reconciliation adjustment:{' '}
                    <strong
                      className={
                        previewDelta > 0
                          ? 'text-emerald-500'
                          : previewDelta < 0
                            ? 'text-rose-500'
                            : ''
                      }
                    >
                      {formatTry(previewDelta, { signed: true })}
                    </strong>{' '}
                    (excluded from daily spending &amp; unnecessary metrics)
                  </p>
                </div>
              )}
            </div>
          );
        })}
      </section>

      {/* Income & Payday Log */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/75 lg:col-span-5 lg:p-5">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Banknote className="h-4 w-4 text-emerald-500" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Income &amp; Allowances
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setShowAddIncome((v) => !v)}
            className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-300"
          >
            <Plus className="h-3.5 w-3.5" />
            Log Income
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
                    const pluxee = accountBalances.find(
                      (b) => b.account.account_type === 'meal_card'
                    );
                    if (pluxee) setIncAccount(pluxee.account.account_name);
                    setIncExpectedDay('1');
                  } else if (val === 'salary') {
                    setIncExpectedDay('5');
                  }
                }}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-800 dark:bg-slate-900"
              >
                <option value="salary">Salary (Safe-to-Spend)</option>
                <option value="overtime">Overtime (Goal Boost)</option>
                <option value="meal_allowance">Pluxee Allowance</option>
                <option value="other_personal">Other Personal</option>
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
                {accountBalances.map((b) => (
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

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-3">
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
          {sortedIncome.map((inc) => (
            <div
              key={inc.id}
              className="flex items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-semibold capitalize text-slate-900 dark:text-slate-100">
                    {inc.type.replace('_', ' ')}
                  </span>
                  {inc.is_private && <Lock className="h-3 w-3 text-amber-500" />}
                  {inc.is_recurring && (
                    <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                      Day {inc.expected_day}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {formatShortDate(inc.date)} · {inc.target_account}
                  {inc.notes ? ` · ${inc.notes}` : ''}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span className="tabular-nums text-sm font-bold text-emerald-600 dark:text-emerald-400">
                  {formatTry(inc.amount, { signed: true })}
                </span>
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
          ))}
          {sortedIncome.length === 0 && (
            <p className="py-3 text-center text-xs text-slate-500">
              No income logged yet. Log your 5th-of-month salary to activate Safe-to-Spend.
            </p>
          )}
        </div>
      </section>
      </div>
    </div>
  );
}
