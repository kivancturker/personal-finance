import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Banknote,
  CheckCircle2,
  Plus,
  Repeat,
  Sliders,
  Sparkles,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import type {
  AccountType,
  BillingCycle,
  Currency,
  RecurringCategory,
} from '@budget-os/shared';
import { clearAllLocalData } from '../db/seed';
import {
  saveAccount,
  saveConfigKey,
  saveGoal,
  saveIncome,
  saveRecurring,
} from '../db/sync';
import { getPaydayCycle, toIsoDate } from '../domain';

interface SetupWizardProps {
  isOpen: boolean;
  defaultWipeExisting: boolean;
  onClose: () => void;
  onComplete: (summary: string) => void;
}

interface DraftAccount {
  key: string;
  account_name: string;
  bank_name: string;
  account_type: AccountType;
  starting_balance: string;
  statement_day: string;
  due_day: string;
  monthly_interest_rate_pct: string;
}

interface DraftRecurring {
  key: string;
  name: string;
  category: RecurringCategory;
  amount: string;
  currency: Currency;
  billing_cycle: BillingCycle;
  billing_day: string;
  payment_method: string;
  is_mandatory: boolean;
}

const STEPS = [
  { id: 0, title: 'Payday & Goals', icon: Sliders },
  { id: 1, title: 'Accounts', icon: Wallet },
  { id: 2, title: 'Salary & Meal Card', icon: Banknote },
  { id: 3, title: 'Rent & Bills', icon: Repeat },
] as const;

export function SetupWizard({
  isOpen,
  defaultWipeExisting,
  onClose,
  onComplete,
}: SetupWizardProps) {
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);

  // Step 1: Cycle & Goals
  const [wipeExisting, setWipeExisting] = useState(defaultWipeExisting);
  const [clearSamplePresets, setClearSamplePresets] = useState(defaultWipeExisting);
  const [cycleStartDay, setCycleStartDay] = useState('5');
  const [monthlySavings, setMonthlySavings] = useState('15000');
  const [unnecessaryCap, setUnnecessaryCap] = useState('4000');
  const [wealthMilestone, setWealthMilestone] = useState('100000');

  // Step 2: Accounts
  const [accounts, setAccounts] = useState<DraftAccount[]>([
    {
      key: 'a1',
      account_name: 'Main Bank (TRY)',
      bank_name: '',
      account_type: 'cash',
      starting_balance: '0',
      statement_day: '',
      due_day: '',
      monthly_interest_rate_pct: '',
    },
    {
      key: 'a2',
      account_name: 'Credit Card',
      bank_name: '',
      account_type: 'credit_card',
      starting_balance: '0',
      statement_day: '15',
      due_day: '25',
      monthly_interest_rate_pct: '4.25',
    },
  ]);

  // Step 3: Income
  const [salaryAmount, setSalaryAmount] = useState('');
  const [salaryAccount, setSalaryAccount] = useState('Main Bank (TRY)');
  const [salaryPrivate, setSalaryPrivate] = useState(true);
  const [mealAmount, setMealAmount] = useState('');
  const [mealDay, setMealDay] = useState('1');
  const [mealAccount, setMealAccount] = useState('');

  // Step 4: Recurring (Rent, Bills, Subs)
  const [recurrings, setRecurrings] = useState<DraftRecurring[]>([
    {
      key: 'r1',
      name: 'Rent',
      category: 'non_negotiable',
      amount: '',
      currency: 'TRY',
      billing_cycle: 'monthly',
      billing_day: '15',
      payment_method: 'Main Bank (TRY)',
      is_mandatory: true,
    },
    {
      key: 'r2',
      name: 'Internet & Utilities',
      category: 'non_negotiable',
      amount: '',
      currency: 'TRY',
      billing_cycle: 'monthly',
      billing_day: '18',
      payment_method: 'Main Bank (TRY)',
      is_mandatory: true,
    },
  ]);

  const validAccountNames = useMemo(
    () => accounts.map((a) => a.account_name.trim()).filter(Boolean),
    [accounts]
  );

  const effectiveSalaryAccount = validAccountNames.includes(salaryAccount)
    ? salaryAccount
    : validAccountNames[0] ?? 'Main Bank (TRY)';

  const mealAccounts = useMemo(
    () =>
      accounts
        .filter((a) => a.account_type === 'meal_card' && a.account_name.trim())
        .map((a) => a.account_name.trim()),
    [accounts]
  );

  const effectiveMealAccount = mealAccounts.includes(mealAccount)
    ? mealAccount
    : mealAccounts[0] ?? validAccountNames[0] ?? '';

  if (!isOpen) return null;

  const addDraftAccount = (presetType: AccountType = 'cash') => {
    const labelMap: Record<AccountType, string> = {
      cash: 'Bank Account',
      physical_cash: 'Cash on Me',
      credit_card: 'Credit Card',
      investment: 'Investment Account',
      meal_card: 'Meal Card (Pluxee/Multinet)',
    };
    setAccounts((prev) => [
      ...prev,
      {
        key: `acc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        account_name: labelMap[presetType],
        bank_name: presetType === 'physical_cash' ? 'Wallet' : '',
        account_type: presetType,
        starting_balance: '0',
        statement_day: presetType === 'credit_card' ? '15' : '',
        due_day: presetType === 'credit_card' ? '25' : '',
        monthly_interest_rate_pct: presetType === 'credit_card' ? '4.25' : '',
      },
    ]);
  };

  const updateAccount = (key: string, patch: Partial<DraftAccount>) => {
    setAccounts((prev) => prev.map((a) => (a.key === key ? { ...a, ...patch } : a)));
  };

  const removeAccount = (key: string) => {
    setAccounts((prev) => prev.filter((a) => a.key !== key));
  };

  const addDraftRecurring = (category: RecurringCategory) => {
    const defaultPayment =
      category === 'subscription'
        ? accounts.find((a) => a.account_type === 'credit_card')?.account_name.trim() ||
          validAccountNames[0] ||
          ''
        : validAccountNames[0] || '';
    setRecurrings((prev) => [
      ...prev,
      {
        key: `rec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: '',
        category,
        amount: '',
        currency: 'TRY',
        billing_cycle: 'monthly',
        billing_day: '15',
        payment_method: defaultPayment,
        is_mandatory: category === 'non_negotiable',
      },
    ]);
  };

  const updateRecurring = (key: string, patch: Partial<DraftRecurring>) => {
    setRecurrings((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };

  const removeRecurring = (key: string) => {
    setRecurrings((prev) => prev.filter((r) => r.key !== key));
  };

  const handleFinish = async () => {
    setSaving(true);
    try {
      if (wipeExisting) {
        await clearAllLocalData();
      }

      const payday = Math.min(28, Math.max(1, Number(cycleStartDay) || 5));
      await saveConfigKey('cycle_start_day', payday);

      if (clearSamplePresets) {
        await saveConfigKey('routine_presets', []);
      }

      // Save Goals
      const savingsNum = Math.max(0, parseFloat(monthlySavings.replace(',', '.')) || 0);
      const capNum = Math.max(0, parseFloat(unnecessaryCap.replace(',', '.')) || 0);
      const milestoneNum = Math.max(0, parseFloat(wealthMilestone.replace(',', '.')) || 0);

      await saveGoal({
        id: 'goal_monthly_savings',
        goal_type: 'monthly_savings',
        name: 'Monthly Savings Target',
        target_amount: savingsNum,
        target_tag: '',
        cycle_month: 'ALL',
        deadline: '',
        is_private: false,
      });
      await saveGoal({
        id: 'goal_unnecessary_cap',
        goal_type: 'unnecessary_cap',
        name: 'Monthly Unnecessary Cap',
        target_amount: capNum,
        target_tag: '',
        cycle_month: 'ALL',
        deadline: '',
        is_private: false,
      });
      await saveGoal({
        id: 'goal_100k',
        goal_type: 'wealth_milestone',
        name: `Reach ${milestoneNum.toLocaleString('tr-TR')} TRY`,
        target_amount: milestoneNum,
        target_tag: '',
        cycle_month: 'ALL',
        deadline: '',
        is_private: false,
      });

      // Save Accounts with today's balance_as_of_date anchor
      const todayIso = toIsoDate(new Date());
      const savedAccountNames: string[] = [];
      for (const acc of accounts) {
        const name = acc.account_name.trim();
        if (!name) continue;
        savedAccountNames.push(name);
        await saveAccount({
          account_name: name,
          bank_name: acc.bank_name.trim() || name,
          account_type: acc.account_type,
          currency: 'TRY',
          starting_balance: parseFloat(acc.starting_balance.replace(',', '.')) || 0,
          counts_in_net_worth: acc.account_type !== 'meal_card',
          statement_day:
            acc.account_type === 'credit_card' ? Number(acc.statement_day) || 15 : null,
          due_day: acc.account_type === 'credit_card' ? Number(acc.due_day) || 25 : null,
          is_private: false,
          status: 'active',
          balance_as_of_date: todayIso,
          monthly_interest_rate_pct:
            acc.account_type === 'credit_card'
              ? parseFloat(acc.monthly_interest_rate_pct.replace(',', '.')) || undefined
              : undefined,
        });
      }

      // Save Salary & Optional Meal Allowance in the active cycle so Safe-to-Spend activates immediately
      const cycle = getPaydayCycle(todayIso, payday);

      const parsedSalary = parseFloat(salaryAmount.replace(',', '.'));
      if (parsedSalary > 0) {
        await saveIncome({
          date: cycle.startDate,
          expected_day: payday,
          type: 'salary',
          target_account: effectiveSalaryAccount || savedAccountNames[0] || 'Main Bank',
          amount: parsedSalary,
          is_recurring: true,
          notes: 'Monthly salary',
          is_private: salaryPrivate,
        });
      }

      const parsedMeal = parseFloat(mealAmount.replace(',', '.'));
      if (parsedMeal > 0) {
        await saveIncome({
          date: cycle.startDate,
          expected_day: Math.min(31, Math.max(1, Number(mealDay) || 1)),
          type: 'meal_allowance',
          target_account: effectiveMealAccount || savedAccountNames[0] || 'Meal Card',
          amount: parsedMeal,
          is_recurring: true,
          notes: 'Monthly meal allowance',
          is_private: false,
        });
      }

      // Save Recurring items (Rent, Bills, Subscriptions)
      let recurringSavedCount = 0;
      for (const item of recurrings) {
        const parsedAmt = parseFloat(item.amount.replace(',', '.'));
        if (!item.name.trim() || !parsedAmt || parsedAmt <= 0) continue;
        const pm = savedAccountNames.includes(item.payment_method)
          ? item.payment_method
          : savedAccountNames[0] || 'Main Bank';
        await saveRecurring({
          name: item.name.trim(),
          category: item.category,
          amount: parsedAmt,
          currency: item.currency,
          billing_cycle: item.billing_cycle,
          billing_day: Math.min(31, Math.max(1, Number(item.billing_day) || 15)),
          payment_method: pm,
          is_mandatory: item.category === 'non_negotiable' ? true : item.is_mandatory,
          status: 'active',
          is_private: false,
        });
        recurringSavedCount += 1;
      }

      onComplete(
        `Setup complete! Saved ${savedAccountNames.length} account${savedAccountNames.length === 1 ? '' : 's'} and ${recurringSavedCount} recurring item${recurringSavedCount === 1 ? '' : 's'}.`
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3 backdrop-blur-xs sm:p-6">
      <div className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-emerald-500 text-slate-950">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                Start-from-Scratch Setup Wizard
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Enter your real payday, accounts, salary &amp; rent — zero mock data
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
            aria-label="Close setup wizard"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Step Indicator */}
        <div className="grid grid-cols-4 gap-1.5 border-b border-slate-100 bg-slate-50/80 px-5 py-3 dark:border-slate-800/80 dark:bg-slate-950/60">
          {STEPS.map((s) => {
            const Icon = s.icon;
            const active = step === s.id;
            const done = step > s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setStep(s.id)}
                className={`flex items-center justify-center gap-1.5 rounded-xl px-2 py-1.5 text-xs font-bold transition ${
                  active
                    ? 'bg-emerald-500 text-slate-950 shadow-xs'
                    : done
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : 'text-slate-500 hover:bg-slate-200/60 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden truncate sm:inline">{s.title}</span>
              </button>
            );
          })}
        </div>

        {/* Scrollable Step Body */}
        <div className="flex-1 overflow-y-auto px-5 py-5">
          {step === 0 && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs">
                <label className="flex items-start gap-2.5 font-semibold text-amber-900 dark:text-amber-100">
                  <input
                    type="checkbox"
                    checked={wipeExisting}
                    onChange={(e) => setWipeExisting(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    Wipe all existing/mock local records before saving my setup
                    <span className="block font-normal text-amber-800/80 dark:text-amber-200/80">
                      Clears sample transactions, accounts, and goals (keeps your Google Sheets
                      sync URL &amp; secret).
                    </span>
                  </span>
                </label>
                <label className="mt-2.5 flex items-center gap-2.5 font-semibold text-amber-900 dark:text-amber-100">
                  <input
                    type="checkbox"
                    checked={clearSamplePresets}
                    onChange={(e) => setClearSamplePresets(e.target.checked)}
                  />
                  <span>Also clear the 3 sample Fast Log routine presets</span>
                </label>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                    Payday Day of Month (1–28)
                  </label>
                  <p className="text-[11px] text-slate-500">
                    Aligns your budget cycle (e.g. 5 = 5th to 4th)
                  </p>
                  <input
                    type="number"
                    min="1"
                    max="28"
                    value={cycleStartDay}
                    onChange={(e) => setCycleStartDay(e.target.value)}
                    className="tabular-nums mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold dark:border-slate-800 dark:bg-slate-950"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                    Monthly Savings Target (₺)
                  </label>
                  <p className="text-[11px] text-slate-500">
                    Reserved before calculating daily Safe-to-Spend
                  </p>
                  <input
                    type="number"
                    min="0"
                    value={monthlySavings}
                    onChange={(e) => setMonthlySavings(e.target.value)}
                    className="tabular-nums mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold dark:border-slate-800 dark:bg-slate-950"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                    Monthly Unnecessary Cap (₺)
                  </label>
                  <p className="text-[11px] text-slate-500">
                    Soft ceiling for non-mandatory impulse &amp; fun spend
                  </p>
                  <input
                    type="number"
                    min="0"
                    value={unnecessaryCap}
                    onChange={(e) => setUnnecessaryCap(e.target.value)}
                    className="tabular-nums mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold dark:border-slate-800 dark:bg-slate-950"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                    Wealth Milestone Target (₺)
                  </label>
                  <p className="text-[11px] text-slate-500">
                    Your next net worth goal (e.g. ₺100,000)
                  </p>
                  <input
                    type="number"
                    min="0"
                    value={wealthMilestone}
                    onChange={(e) => setWealthMilestone(e.target.value)}
                    className="tabular-nums mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold dark:border-slate-800 dark:bg-slate-950"
                  />
                </div>
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Your Bank Accounts, Cards &amp; Meal Card
                  </h3>
                  <p className="text-xs text-slate-500">
                    Display labels only (no IBANs). Enter credit card debt as a negative number
                    (e.g. -5000).
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => addDraftAccount('cash')}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-bold dark:border-slate-800 dark:bg-slate-950"
                  >
                    <Plus className="h-3 w-3" /> Bank
                  </button>
                  <button
                    type="button"
                    onClick={() => addDraftAccount('physical_cash')}
                    className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-300"
                  >
                    <Plus className="h-3 w-3" /> Cash on Me
                  </button>
                  <button
                    type="button"
                    onClick={() => addDraftAccount('credit_card')}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-bold dark:border-slate-800 dark:bg-slate-950"
                  >
                    <Plus className="h-3 w-3" /> Card
                  </button>
                  <button
                    type="button"
                    onClick={() => addDraftAccount('meal_card')}
                    className="inline-flex items-center gap-1 rounded-xl border border-violet-500/30 bg-violet-500/10 px-2.5 py-1 text-xs font-bold text-violet-700 dark:text-violet-300"
                  >
                    <Plus className="h-3 w-3" /> Meal Card
                  </button>
                </div>
              </div>

              <div className="space-y-2.5">
                {accounts.map((acc) => (
                  <div
                    key={acc.key}
                    className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/70"
                  >
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                      <input
                        type="text"
                        placeholder="Label (e.g. Ziraat Vadesiz)"
                        value={acc.account_name}
                        onChange={(e) =>
                          updateAccount(acc.key, { account_name: e.target.value })
                        }
                        className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold sm:col-span-4 dark:border-slate-800 dark:bg-slate-900"
                      />
                      <select
                        value={acc.account_type}
                        onChange={(e) =>
                          updateAccount(acc.key, {
                            account_type: e.target.value as AccountType,
                          })
                        }
                        className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold sm:col-span-3 dark:border-slate-800 dark:bg-slate-900"
                      >
                        <option value="cash">Cash / Bank</option>
                        <option value="physical_cash">Cash on Me (Wallet)</option>
                        <option value="credit_card">Credit Card</option>
                        <option value="investment">Investment</option>
                        <option value="meal_card">Meal Card</option>
                      </select>
                      <input
                        type="number"
                        step="0.01"
                        placeholder="Current balance (₺)"
                        value={acc.starting_balance}
                        onChange={(e) =>
                          updateAccount(acc.key, { starting_balance: e.target.value })
                        }
                        className="tabular-nums rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold sm:col-span-4 dark:border-slate-800 dark:bg-slate-900"
                      />
                      <button
                        type="button"
                        onClick={() => removeAccount(acc.key)}
                        className="flex items-center justify-center rounded-xl p-1.5 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500 sm:col-span-1"
                        aria-label="Remove account"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    {acc.account_type === 'credit_card' && (
                      <div className="mt-2 grid grid-cols-3 gap-2">
                        <input
                          type="number"
                          min="1"
                          max="31"
                          placeholder="Statement day (15)"
                          value={acc.statement_day}
                          onChange={(e) =>
                            updateAccount(acc.key, { statement_day: e.target.value })
                          }
                          className="rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs dark:border-slate-800 dark:bg-slate-900"
                        />
                        <input
                          type="number"
                          min="1"
                          max="31"
                          placeholder="Due day (25)"
                          value={acc.due_day}
                          onChange={(e) => updateAccount(acc.key, { due_day: e.target.value })}
                          className="rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs dark:border-slate-800 dark:bg-slate-900"
                        />
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          placeholder="Interest %/mo (4.25)"
                          value={acc.monthly_interest_rate_pct}
                          onChange={(e) =>
                            updateAccount(acc.key, { monthly_interest_rate_pct: e.target.value })
                          }
                          className="rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs dark:border-slate-800 dark:bg-slate-900"
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/70">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Monthly Fixed Salary (Funds Safe-to-Spend)
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Logged on day {cycleStartDay} of your current payday cycle.
                </p>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="text-[11px] font-bold text-slate-500">
                      Net Monthly Salary (₺)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      placeholder="e.g. 65000"
                      value={salaryAmount}
                      onChange={(e) => setSalaryAmount(e.target.value)}
                      className="tabular-nums mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold dark:border-slate-800 dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-500">Target Account</label>
                    <select
                      value={effectiveSalaryAccount}
                      onChange={(e) => setSalaryAccount(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold dark:border-slate-800 dark:bg-slate-900"
                    >
                      {validAccountNames.map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <label className="mt-3 inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={salaryPrivate}
                    onChange={(e) => setSalaryPrivate(e.target.checked)}
                  />
                  🔒 Mark salary row private (redacted from AI/MCP tools)
                </label>
              </div>

              <div className="rounded-2xl border border-violet-500/25 bg-violet-500/5 p-4">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Monthly Meal Card Allowance (Optional)
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Leave blank if you don&apos;t receive Pluxee / Sodexo / Multinet.
                </p>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="text-[11px] font-bold text-slate-500">Amount (₺)</label>
                    <input
                      type="number"
                      step="0.01"
                      placeholder="e.g. 6000"
                      value={mealAmount}
                      onChange={(e) => setMealAmount(e.target.value)}
                      className="tabular-nums mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold dark:border-slate-800 dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-500">Day of Month</label>
                    <input
                      type="number"
                      min="1"
                      max="31"
                      value={mealDay}
                      onChange={(e) => setMealDay(e.target.value)}
                      className="tabular-nums mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold dark:border-slate-800 dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-500">Meal Card</label>
                    <select
                      value={effectiveMealAccount}
                      onChange={(e) => setMealAccount(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold dark:border-slate-800 dark:bg-slate-900"
                    >
                      {validAccountNames.map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Rent, Fixed Bills &amp; Subscriptions
                  </h3>
                  <p className="text-xs text-slate-500">
                    Leave empty rows blank to skip them. You can add/edit more anytime in Recurring.
                  </p>
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => addDraftRecurring('non_negotiable')}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-bold dark:border-slate-800 dark:bg-slate-950"
                  >
                    <Plus className="h-3 w-3" /> Fixed Bill
                  </button>
                  <button
                    type="button"
                    onClick={() => addDraftRecurring('subscription')}
                    className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-300"
                  >
                    <Plus className="h-3 w-3" /> Subscription
                  </button>
                </div>
              </div>

              <div className="space-y-2.5">
                {recurrings.map((item) => {
                  const selectedPm = validAccountNames.includes(item.payment_method)
                    ? item.payment_method
                    : validAccountNames[0] ?? '';
                  return (
                    <div
                      key={item.key}
                      className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/70"
                    >
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-12">
                        <input
                          type="text"
                          placeholder="Name (Rent, Netflix...)"
                          value={item.name}
                          onChange={(e) => updateRecurring(item.key, { name: e.target.value })}
                          className="col-span-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold sm:col-span-4 dark:border-slate-800 dark:bg-slate-900"
                        />
                        <input
                          type="number"
                          step="0.01"
                          placeholder="Amount"
                          value={item.amount}
                          onChange={(e) => updateRecurring(item.key, { amount: e.target.value })}
                          className="tabular-nums rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold sm:col-span-3 dark:border-slate-800 dark:bg-slate-900"
                        />
                        <select
                          value={item.currency}
                          onChange={(e) =>
                            updateRecurring(item.key, { currency: e.target.value as Currency })
                          }
                          className="rounded-xl border border-slate-200 bg-white px-2 py-1.5 text-xs font-bold sm:col-span-2 dark:border-slate-800 dark:bg-slate-900"
                        >
                          <option value="TRY">TRY</option>
                          <option value="USD">USD</option>
                          <option value="EUR">EUR</option>
                        </select>
                        <input
                          type="number"
                          min="1"
                          max="31"
                          placeholder="Day"
                          value={item.billing_day}
                          onChange={(e) =>
                            updateRecurring(item.key, { billing_day: e.target.value })
                          }
                          className="tabular-nums rounded-xl border border-slate-200 bg-white px-2 py-1.5 text-center text-xs font-bold sm:col-span-2 dark:border-slate-800 dark:bg-slate-900"
                        />
                        <button
                          type="button"
                          onClick={() => removeRecurring(item.key)}
                          className="flex items-center justify-center rounded-xl p-1.5 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500 sm:col-span-1"
                          aria-label="Remove item"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                        <select
                          value={item.category}
                          onChange={(e) =>
                            updateRecurring(item.key, {
                              category: e.target.value as RecurringCategory,
                            })
                          }
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold dark:border-slate-800 dark:bg-slate-900"
                        >
                          <option value="non_negotiable">Non-Negotiable</option>
                          <option value="subscription">Subscription</option>
                        </select>
                        <select
                          value={selectedPm}
                          onChange={(e) =>
                            updateRecurring(item.key, { payment_method: e.target.value })
                          }
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold dark:border-slate-800 dark:bg-slate-900"
                        >
                          {validAccountNames.map((n) => (
                            <option key={n} value={n}>
                              {n}
                            </option>
                          ))}
                        </select>
                        {item.category === 'subscription' && (
                          <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                            <input
                              type="checkbox"
                              checked={item.is_mandatory}
                              onChange={(e) =>
                                updateRecurring(item.key, { is_mandatory: e.target.checked })
                              }
                            />
                            Mandatory
                          </label>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between border-t border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <button
            type="button"
            onClick={() => (step > 0 ? setStep(step - 1) : onClose())}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {step > 0 ? 'Back' : 'Cancel'}
          </button>

          {step < STEPS.length - 1 ? (
            <button
              type="button"
              onClick={() => setStep(step + 1)}
              className="inline-flex items-center gap-1 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-extrabold text-slate-950 hover:bg-emerald-400"
            >
              Next: {STEPS[step + 1].title}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleFinish()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-5 py-2 text-xs font-extrabold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
            >
              <CheckCircle2 className="h-4 w-4" />
              {saving ? 'Saving Setup...' : 'Save My Setup'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
