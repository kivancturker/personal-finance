import { useEffect, useState } from 'react';
import {
  ArrowRightLeft,
  Check,
  Lock,
  LockOpen,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { Account, AppConfig, RoutinePreset } from '@budget-os/shared';
import { deleteExpense, saveExpense } from '../db/sync';
import { formatTry, toIsoDate, type AccountBalance } from '../domain';

interface LogPageProps {
  config: AppConfig;
  accounts: Account[];
  accountBalances: AccountBalance[];
  onLogged: (message: string, undoExpenseId?: string) => void;
}

const QUICK_AMOUNTS = [50, 100, 250, 500];

export function LogPage({
  config,
  accounts,
  accountBalances,
  onLogged,
}: LogPageProps) {
  const [mode, setMode] = useState<'expense' | 'transfer'>('expense');
  const [amountInput, setAmountInput] = useState('');
  const [isMandatory, setIsMandatory] = useState(false);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [reason, setReason] = useState(config.unnecessary_reasons[0] ?? 'Impulse');
  const [paymentMethod, setPaymentMethod] = useState<string>(
    () =>
      accounts.find((a) => a.account_type === 'credit_card')?.account_name ??
      accounts[0]?.account_name ??
      'Ziraat Bankkart'
  );
  const [targetAccount, setTargetAccount] = useState<string>(
    () =>
      accounts.find((a) => a.account_type === 'credit_card')?.account_name ??
      accounts[1]?.account_name ??
      ''
  );
  const [notes, setNotes] = useState('');
  const [date, setDate] = useState(() => toIsoDate(new Date()));
  const [isPrivate, setIsPrivate] = useState(false);
  const [saving, setSaving] = useState(false);

  const reasonList = isMandatory ? config.mandatory_reasons : config.unnecessary_reasons;

  useEffect(() => {
    if (!reasonList.includes(reason)) {
      setReason(reasonList[0] ?? '');
    }
  }, [isMandatory, reasonList, reason]);

  useEffect(() => {
    if (accounts.length > 0 && !accounts.some((a) => a.account_name === paymentMethod)) {
      setPaymentMethod(accounts[0].account_name);
    }
  }, [accounts, paymentMethod]);

  const balanceByAccountName = new Map(
    accountBalances.map((b) => [b.account.account_name, b.calculatedBalance])
  );

  const handlePresetTap = async (preset: RoutinePreset, qty: number) => {
    const total = Math.round(preset.unit_price * qty * 100) / 100;
    const saved = await saveExpense({
      date: toIsoDate(new Date()),
      amount: total,
      quantity: qty,
      entry_kind: 'expense',
      payment_method: preset.payment_method,
      target_account: '',
      tags: preset.tags.join(', '),
      is_mandatory: preset.is_mandatory,
      reason: preset.reason,
      notes: qty > 1 ? `${qty}× ${preset.label}` : preset.label,
      is_private: false,
    });
    onLogged(`Logged ${qty}× ${preset.label} (${formatTry(total)})`, saved.id);
  };

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const nudgeAmount = (delta: number) => {
    const current = parseFloat(amountInput.replace(',', '.')) || 0;
    setAmountInput(String(current + delta));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAmount = parseFloat(amountInput.replace(',', '.'));
    if (!parsedAmount || parsedAmount <= 0) return;

    setSaving(true);
    try {
      if (mode === 'transfer') {
        if (!paymentMethod || !targetAccount || paymentMethod === targetAccount) return;
        const saved = await saveExpense({
          date,
          amount: parsedAmount,
          quantity: 1,
          entry_kind: 'transfer',
          payment_method: paymentMethod,
          target_account: targetAccount,
          tags: '',
          is_mandatory: true,
          reason: 'Bills',
          notes: notes.trim() || `Transfer to ${targetAccount}`,
          is_private: isPrivate,
        });
        setAmountInput('');
        setNotes('');
        onLogged(
          `Transfer ${formatTry(parsedAmount)}: ${paymentMethod} → ${targetAccount}`,
          saved.id
        );
      } else {
        const saved = await saveExpense({
          date,
          amount: parsedAmount,
          quantity: 1,
          entry_kind: 'expense',
          payment_method: paymentMethod,
          target_account: '',
          tags: selectedTags.join(', '),
          is_mandatory: isMandatory,
          reason,
          notes: notes.trim(),
          is_private: isPrivate,
        });
        setAmountInput('');
        setNotes('');
        setSelectedTags([]);
        setIsPrivate(false);
        onLogged(
          `Logged ${formatTry(parsedAmount)} (${isMandatory ? 'Mandatory' : reason || 'Unnecessary'})`,
          saved.id
        );
      }
    } finally {
      setSaving(false);
    }
  };

  const parsedAmount = parseFloat(amountInput.replace(',', '.')) || 0;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start lg:gap-6">
      {/* Left Column on Desktop: Mode Switch + 1-Tap Routine Presets */}
      <div className="space-y-4 lg:col-span-5">
        {/* Mode Switch */}
        <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setMode('expense')}
            className={`rounded-xl py-2 text-xs font-bold transition ${
              mode === 'expense'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            Fast Expense
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('transfer');
              const cash = accounts.find((a) => a.account_type === 'cash')?.account_name;
              const card = accounts.find((a) => a.account_type === 'credit_card')?.account_name;
              if (cash) setPaymentMethod(cash);
              if (card) setTargetAccount(card);
            }}
            className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition ${
              mode === 'transfer'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <ArrowRightLeft className="h-3.5 w-3.5" />
            Card Pay / Transfer
          </button>
        </div>

        {/* 1-Tap Routine Presets Strip (horizontal scroll on mobile, clean stack on desktop) */}
        {mode === 'expense' && config.routine_presets.length > 0 && (
          <section className="space-y-2.5">
            <div className="flex items-center justify-between px-0.5">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <Sparkles className="h-3.5 w-3.5 text-emerald-500" />
                <span>1-Tap Routine Presets</span>
              </div>
              <span className="text-[11px] text-slate-400">Instant offline save</span>
            </div>

            <div className="no-scrollbar flex gap-2.5 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
              {config.routine_presets.map((preset) => (
                <div
                  key={preset.id}
                  className="flex min-w-[205px] shrink-0 flex-col justify-between rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900/80 lg:min-w-0"
                >
                  <div>
                    <p className="text-sm font-bold text-slate-900 dark:text-white">
                      {preset.label}
                    </p>
                    <p className="tabular-nums mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {formatTry(preset.unit_price)} · {preset.payment_method}
                    </p>
                  </div>

                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {(preset.quick_qtys?.length ? preset.quick_qtys : [1]).map((qty) => (
                      <button
                        key={qty}
                        type="button"
                        onClick={() => handlePresetTap(preset, qty)}
                        className="tabular-nums flex-1 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-bold text-emerald-700 transition hover:bg-emerald-500 hover:text-slate-950 active:scale-95 dark:text-emerald-300 dark:hover:text-slate-950"
                      >
                        ×{qty}{' '}
                        <span className="opacity-75">
                          ({formatTry(preset.unit_price * qty)})
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      {/* Right Column on Desktop: Main Entry Form */}
      <form
        onSubmit={handleSubmit}
        className="space-y-4 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/80 lg:col-span-7 lg:p-6"
      >
        {/* Amount Input */}
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Amount (TRY)
          </label>
          <div className="relative mt-1.5">
            <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-2xl font-bold text-slate-400">
              ₺
            </span>
            <input
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              placeholder="0"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              className="tabular-nums w-full rounded-2xl border border-slate-200 bg-slate-50 py-3.5 pl-11 pr-4 text-3xl font-extrabold text-slate-900 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              required
            />
          </div>
          <div className="mt-2 flex gap-1.5">
            {QUICK_AMOUNTS.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => nudgeAmount(n)}
                className="tabular-nums flex-1 rounded-xl border border-slate-200 bg-slate-50 py-1.5 text-xs font-semibold text-slate-600 transition hover:border-emerald-500/40 active:scale-95 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300"
              >
                +₺{n}
              </button>
            ))}
          </div>
        </div>

        {mode === 'expense' ? (
          <>
            {/* Mandatory vs Unnecessary Toggle */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setIsMandatory(true)}
                className={`flex items-center justify-center gap-2 rounded-2xl border py-3 text-sm font-bold transition active:scale-98 ${
                  isMandatory
                    ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400'
                }`}
              >
                <ShieldCheck className="h-4 w-4" />
                Mandatory
              </button>
              <button
                type="button"
                onClick={() => setIsMandatory(false)}
                className={`flex items-center justify-center gap-2 rounded-2xl border py-3 text-sm font-bold transition active:scale-98 ${
                  !isMandatory
                    ? 'border-rose-500 bg-rose-500/15 text-rose-700 dark:text-rose-300'
                    : 'border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400'
                }`}
              >
                <ShieldAlert className="h-4 w-4" />
                Unnecessary
              </button>
            </div>

            {/* Conditional Reason Chips */}
            <div>
              <p className="mb-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
                {isMandatory ? 'Why was it mandatory?' : 'Habit / Trigger (Why?)'}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {reasonList.map((r) => {
                  const active = reason === r;
                  return (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setReason(r)}
                      className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition active:scale-95 ${
                        active
                          ? isMandatory
                            ? 'border-emerald-500 bg-emerald-500 text-slate-950'
                            : 'border-rose-500 bg-rose-500 text-white'
                          : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300'
                      }`}
                    >
                      {r}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Tag Chips */}
            <div>
              <p className="mb-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
                Tags
              </p>
              <div className="flex flex-wrap gap-1.5">
                {config.tags.map((tag) => {
                  const active = selectedTags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleTag(tag)}
                      className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition active:scale-95 ${
                        active
                          ? 'border-sky-500 bg-sky-500/20 text-sky-700 dark:text-sky-300'
                          : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300'
                      }`}
                    >
                      #{tag}
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        ) : (
          <p className="rounded-xl bg-sky-500/10 px-3 py-2 text-xs text-sky-700 dark:text-sky-300">
            Transfers (such as paying your Ziraat Bankkart bill from Ziraat Vadesiz) update both
            account balances without counting as daily spending.
          </p>
        )}

        {/* Payment Method Chips */}
        <div>
          <p className="mb-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
            {mode === 'transfer' ? 'From Account' : 'Payment Method'}
          </p>
          <div className="grid grid-cols-2 gap-2">
            {accounts.map((acc) => {
              const active = paymentMethod === acc.account_name;
              const bal = balanceByAccountName.get(acc.account_name) ?? acc.starting_balance;
              return (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => setPaymentMethod(acc.account_name)}
                  className={`flex flex-col items-start rounded-2xl border px-3 py-2 text-left transition active:scale-98 ${
                    active
                      ? acc.account_type === 'meal_card'
                        ? 'border-violet-500 bg-violet-500/15 text-violet-900 dark:text-violet-100'
                        : 'border-emerald-500 bg-emerald-500/15 text-emerald-950 dark:text-emerald-100'
                      : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300'
                  }`}
                >
                  <span className="truncate w-full text-xs font-bold">{acc.account_name}</span>
                  <span className="tabular-nums text-[11px] opacity-75">
                    {formatTry(Math.round(bal))}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Transfer Target Account */}
        {mode === 'transfer' && (
          <div>
            <p className="mb-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
              To Account
            </p>
            <div className="grid grid-cols-2 gap-2">
              {accounts
                .filter((a) => a.account_name !== paymentMethod)
                .map((acc) => {
                  const active = targetAccount === acc.account_name;
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => setTargetAccount(acc.account_name)}
                      className={`rounded-2xl border px-3 py-2 text-left text-xs font-bold transition ${
                        active
                          ? 'border-sky-500 bg-sky-500/15 text-sky-800 dark:text-sky-200'
                          : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300'
                      }`}
                    >
                      {acc.account_name}
                    </button>
                  );
                })}
            </div>
          </div>
        )}

        {/* Notes + Date + Privacy Toggle */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <input
            type="text"
            placeholder="Optional note (e.g. Iced latte, Migros)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-800 dark:bg-slate-950 dark:text-white"
          />
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-800 dark:bg-slate-950 dark:text-white"
            />
            <button
              type="button"
              onClick={() => setIsPrivate((v) => !v)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
                isPrivate
                  ? 'border-amber-500 bg-amber-500/20 text-amber-700 dark:text-amber-300'
                  : 'border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400'
              }`}
              title="Hide this entry from AI MCP agents"
            >
              {isPrivate ? <Lock className="h-4 w-4" /> : <LockOpen className="h-4 w-4" />}
              <span>Private</span>
            </button>
          </div>
        </div>

        {/* Submit */}
        <button
          type="submit"
          disabled={saving || parsedAmount <= 0}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-500 py-3.5 text-base font-extrabold text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400 active:scale-99 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Check className="h-5 w-5 stroke-[2.5]" />
          <span>
            {mode === 'transfer'
              ? `Log Transfer ${parsedAmount > 0 ? formatTry(parsedAmount) : ''}`
              : `Log Expense ${parsedAmount > 0 ? formatTry(parsedAmount) : ''}`}
          </span>
        </button>
      </form>
    </div>
  );
}

export async function undoLoggedExpense(expenseId: string): Promise<void> {
  await deleteExpense(expenseId);
}
