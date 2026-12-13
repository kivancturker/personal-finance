import { useEffect, useState } from 'react';
import {
  Briefcase,
  Plus,
  ShieldCheck,
  Trash2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type {
  Account,
  BusinessEntryType,
  Currency,
  MarketRate,
} from '@budget-os/shared';
import { deleteBusinessEntry, saveBusinessEntry } from '../db/sync';
import {
  convertToTry,
  formatCurrency,
  formatShortDate,
  formatTry,
  toIsoDate,
  type BusinessPnLSummary,
} from '../domain';

interface BusinessPageProps {
  businessPnL: BusinessPnLSummary;
  accounts: Account[];
  latestRate: MarketRate;
  onNotify: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

const BUSINESS_CATEGORIES = [
  'Platform Fee',
  'Assets',
  'Hosting',
  'Marketing',
  'Tools / Software',
  'Sales',
  'Freelance / Consulting',
];

export function BusinessPage({
  businessPnL,
  accounts,
  latestRate,
  onNotify,
}: BusinessPageProps) {
  const [project, setProject] = useState('Steam Game');
  const [entryType, setEntryType] = useState<BusinessEntryType>('cost');
  const [category, setCategory] = useState('Platform Fee');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<Currency>('USD');
  const [paymentMethod, setPaymentMethod] = useState(
    () =>
      accounts.find((a) => a.account_type === 'credit_card')?.account_name ??
      accounts[0]?.account_name ??
      'Ziraat Bankkart'
  );
  const [date, setDate] = useState(() => toIsoDate(new Date()));
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (accounts.length > 0 && !accounts.some((a) => a.account_name === paymentMethod)) {
      const preferred =
        accounts.find((a) => a.account_type === 'credit_card')?.account_name ??
        accounts[0].account_name;
      setPaymentMethod(preferred);
    }
  }, [accounts, paymentMethod]);

  const parsedAmount = parseFloat(amount.replace(',', '.')) || 0;
  const previewTry = Math.round(convertToTry(parsedAmount, currency, latestRate) * 100) / 100;

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!project.trim() || parsedAmount <= 0) return;

    await saveBusinessEntry({
      date,
      project: project.trim(),
      entry_type: entryType,
      category: category.trim() || 'General',
      amount: parsedAmount,
      currency,
      try_amount: previewTry,
      payment_method: paymentMethod,
      notes: notes.trim(),
      is_private: false,
    });

    setAmount('');
    setNotes('');
    onNotify(
      `Logged ${project.trim()} ${entryType} (${formatCurrency(parsedAmount, currency)} ≈ ${formatTry(Math.round(previewTry))})`,
      'success'
    );
  };

  return (
    <div className="space-y-4 lg:space-y-6">
      {/* Isolation Notice + Overall KPI Strip */}
      <section className="grid grid-cols-1 gap-3 lg:grid-cols-12 lg:gap-4">
        <div className="grid grid-cols-3 gap-2.5 lg:col-span-8">
          <div className="rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900/80 lg:p-5">
            <p className="text-[10px] font-bold uppercase text-slate-500 lg:text-xs">
              Business Revenue
            </p>
            <p className="tabular-nums mt-1 text-lg font-extrabold text-emerald-500 lg:text-2xl">
              {formatTry(Math.round(businessPnL.totalIncomeTry))}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900/80 lg:p-5">
            <p className="text-[10px] font-bold uppercase text-slate-500 lg:text-xs">
              Business Costs
            </p>
            <p className="tabular-nums mt-1 text-lg font-extrabold text-rose-500 lg:text-2xl">
              {formatTry(Math.round(businessPnL.totalCostTry))}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900/80 lg:p-5">
            <p className="text-[10px] font-bold uppercase text-slate-500 lg:text-xs">
              Net Side-Biz P&amp;L
            </p>
            <p
              className={`tabular-nums mt-1 text-lg font-extrabold lg:text-2xl ${
                businessPnL.netProfitTry >= 0 ? 'text-emerald-500' : 'text-amber-500'
              }`}
            >
              {formatTry(Math.round(businessPnL.netProfitTry), { signed: true })}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 rounded-2xl border border-emerald-500/25 bg-emerald-500/10 p-4 lg:col-span-4">
          <ShieldCheck className="h-6 w-6 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <p className="text-xs leading-relaxed text-emerald-900 dark:text-emerald-100">
            <strong>Isolated P&amp;L:</strong> Costs logged here update your Ziraat cash/card
            balance cleanly without ever triggering personal <em>Unnecessary Spend</em> alerts.
          </p>
        </div>
      </section>

      {/* Main 12-Col Split: Entry Form (5) + Project P&L Cards (7) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start lg:gap-6">
        {/* Add Business Transaction Form */}
        <form
          onSubmit={handleAdd}
          className="space-y-3.5 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900/80 lg:col-span-5"
        >
          <div className="flex items-center gap-2">
            <Briefcase className="h-4 w-4 text-emerald-500" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Log Side-Business Entry
            </h2>
          </div>

          <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-950">
            <button
              type="button"
              onClick={() => setEntryType('cost')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition ${
                entryType === 'cost'
                  ? 'bg-rose-500 text-white shadow-sm'
                  : 'text-slate-500'
              }`}
            >
              <TrendingDown className="h-3.5 w-3.5" />
              Cost / Investment
            </button>
            <button
              type="button"
              onClick={() => setEntryType('income')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition ${
                entryType === 'income'
                  ? 'bg-emerald-500 text-slate-950 shadow-sm'
                  : 'text-slate-500'
              }`}
            >
              <TrendingUp className="h-3.5 w-3.5" />
              Revenue / Payout
            </button>
          </div>

          <div className="space-y-2.5">
            <div>
              <label className="text-[11px] font-semibold text-slate-500">Project Name</label>
              <input
                type="text"
                placeholder="e.g. Steam Game, Micro-SaaS"
                value={project}
                onChange={(e) => setProject(e.target.value)}
                required
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold dark:border-slate-800 dark:bg-slate-950"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label className="text-[11px] font-semibold text-slate-500">Amount</label>
                <input
                  type="number"
                  step="0.01"
                  placeholder="100"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  required
                  className="tabular-nums mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold dark:border-slate-800 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-500">Currency</label>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as Currency)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-sm font-bold dark:border-slate-800 dark:bg-slate-950"
                >
                  <option value="USD">USD $</option>
                  <option value="TRY">TRY ₺</option>
                  <option value="EUR">EUR €</option>
                </select>
              </div>
            </div>

            {parsedAmount > 0 && currency !== 'TRY' && (
              <p className="tabular-nums rounded-xl bg-sky-500/10 px-3 py-1.5 text-xs font-semibold text-sky-700 dark:text-sky-300">
                Locked TRY value at today&apos;s rate: {formatTry(Math.round(previewTry))}
              </p>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] font-semibold text-slate-500">Category</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-semibold dark:border-slate-800 dark:bg-slate-950"
                >
                  {BUSINESS_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[11px] font-semibold text-slate-500">Account</label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-semibold dark:border-slate-800 dark:bg-slate-950"
                >
                  {accounts
                    .filter((a) => a.account_type !== 'meal_card')
                    .map((a) => (
                      <option key={a.id} value={a.account_name}>
                        {a.account_name}
                      </option>
                    ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950"
              />
              <input
                type="text"
                placeholder="Note (e.g. Steam Direct fee)"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={parsedAmount <= 0}
            className="flex w-full items-center justify-center gap-1.5 rounded-2xl bg-emerald-500 py-3 text-sm font-extrabold text-slate-950 shadow-sm transition hover:bg-emerald-400 disabled:opacity-40"
          >
            <Plus className="h-4 w-4 stroke-[2.5]" />
            Log {entryType === 'cost' ? 'Business Cost' : 'Business Revenue'}
          </button>
        </form>

        {/* Per-Project P&L Breakdown */}
        <section className="space-y-4 lg:col-span-7">
          {businessPnL.projects.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500 dark:border-slate-800">
              No side-business entries yet. Log your first venture cost or payout on the left.
            </div>
          ) : (
            businessPnL.projects.map((proj) => (
              <div
                key={proj.project}
                className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900/80"
              >
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800/80">
                  <div>
                    <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                      {proj.project}
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {proj.entryCount} transaction{proj.entryCount === 1 ? '' : 's'} ·{' '}
                      {proj.currencies.join(', ')}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] font-bold uppercase text-slate-400">Net P&amp;L</p>
                    <p
                      className={`tabular-nums text-xl font-extrabold ${
                        proj.netProfitTry >= 0 ? 'text-emerald-500' : 'text-amber-500'
                      }`}
                    >
                      {formatTry(Math.round(proj.netProfitTry), { signed: true })}
                    </p>
                    <p className="tabular-nums text-[11px] text-slate-500">
                      Rev {formatTry(Math.round(proj.totalIncomeTry))} · Cost{' '}
                      {formatTry(Math.round(proj.totalCostTry))}
                    </p>
                  </div>
                </div>

                <div className="mt-2 divide-y divide-slate-100 dark:divide-slate-800/80">
                  {proj.entries.map((entry) => (
                    <div
                      key={entry.id}
                      className="flex items-center justify-between gap-3 py-2.5 first:pt-1 last:pb-0"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                              entry.entry_type === 'income'
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                            }`}
                          >
                            {entry.category || entry.entry_type}
                          </span>
                          <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {entry.notes || entry.category}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {formatShortDate(entry.date)} · {entry.payment_method}
                          {entry.currency !== 'TRY'
                            ? ` · Original ${formatCurrency(entry.amount, entry.currency)}`
                            : ''}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`tabular-nums text-sm font-bold ${
                            entry.entry_type === 'income'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-500'
                          }`}
                        >
                          {entry.entry_type === 'income' ? '+' : '-'}
                          {formatTry(Math.round(entry.try_amount))}
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteBusinessEntry(entry.id);
                            onNotify('Deleted business entry', 'info');
                          }}
                          className="rounded-lg p-1 text-slate-400 hover:text-rose-500"
                          aria-label="Delete business entry"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </section>
      </div>
    </div>
  );
}
