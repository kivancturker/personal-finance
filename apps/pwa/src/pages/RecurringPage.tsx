import { useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  PauseCircle,
  Pencil,
  PlayCircle,
  Plus,
  Scissors,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import type {
  Account,
  BillingCycle,
  Currency,
  MarketRate,
  Recurring,
  RecurringCategory,
  SavedContact,
} from '@budget-os/shared';
import { deleteRecurring, saveRecurring } from '../db/sync';
import {
  formatCurrency,
  formatTry,
  isAccountActive,
  type RecurringBreakdown,
  type RecurringItemCost,
} from '../domain';

interface RecurringPageProps {
  recurringBreakdown: RecurringBreakdown;
  accounts: Account[];
  savedContacts: SavedContact[];
  latestRate: MarketRate;
  whatIfCanceledIds: Set<string>;
  onToggleWhatIf: (id: string) => void;
  onClearWhatIf: () => void;
  onNotify: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

export function RecurringPage({
  recurringBreakdown,
  accounts,
  savedContacts,
  latestRate,
  whatIfCanceledIds,
  onToggleWhatIf,
  onClearWhatIf,
  onNotify,
}: RecurringPageProps) {
  const activeAccounts = useMemo(() => accounts.filter(isAccountActive), [accounts]);

  const [showForm, setShowForm] = useState(false);
  const [editingItem, setEditingItem] = useState<Recurring | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<RecurringCategory>('subscription');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<Currency>('TRY');
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('monthly');
  const [billingDay, setBillingDay] = useState('15');
  const [paymentMethod, setPaymentMethod] = useState(
    () =>
      activeAccounts.find((a) => a.account_type === 'credit_card')?.account_name ??
      activeAccounts[0]?.account_name ??
      ''
  );
  const [isMandatory, setIsMandatory] = useState(false);

  useEffect(() => {
    if (
      activeAccounts.length > 0 &&
      !accounts.some((a) => a.account_name === paymentMethod)
    ) {
      const preferred =
        activeAccounts.find((a) => a.account_type === 'credit_card')?.account_name ??
        activeAccounts[0].account_name;
      setPaymentMethod(preferred);
    }
  }, [activeAccounts, accounts, paymentMethod]);

  const nonNegotiables = recurringBreakdown.items.filter(
    (x) => x.item.category === 'non_negotiable'
  );
  const subscriptions = recurringBreakdown.items.filter(
    (x) => x.item.category === 'subscription'
  );

  const openNewForm = () => {
    setEditingItem(null);
    setName('');
    setCategory('subscription');
    setAmount('');
    setCurrency('TRY');
    setBillingCycle('monthly');
    setBillingDay('15');
    setPaymentMethod(
      activeAccounts.find((a) => a.account_type === 'credit_card')?.account_name ??
        activeAccounts[0]?.account_name ??
        ''
    );
    setIsMandatory(false);
    setShowForm(true);
  };

  const openEditForm = (item: Recurring) => {
    setEditingItem(item);
    setName(item.name);
    setCategory(item.category);
    setAmount(String(item.amount));
    setCurrency(item.currency);
    setBillingCycle(item.billing_cycle);
    setBillingDay(String(item.billing_day));
    setPaymentMethod(item.payment_method);
    setIsMandatory(item.is_mandatory);
    setShowForm(true);
  };

  const prefillFromContact = (contact: SavedContact) => {
    setEditingItem(null);
    setName(`Transfer → ${contact.name}${contact.bank_name ? ` (${contact.bank_name})` : ''}`);
    setCategory('non_negotiable');
    setCurrency('TRY');
    setBillingCycle('monthly');
    setPaymentMethod(
      activeAccounts.find((a) => a.account_type === 'cash')?.account_name ??
        activeAccounts[0]?.account_name ??
        ''
    );
    setIsMandatory(contact.default_is_mandatory);
    setShowForm(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAmount = parseFloat(amount.replace(',', '.'));
    if (!name.trim() || !parsedAmount || parsedAmount <= 0) return;

    await saveRecurring({
      id: editingItem?.id,
      created_by: editingItem?.created_by,
      name: name.trim(),
      category,
      amount: parsedAmount,
      currency,
      billing_cycle: billingCycle,
      billing_day: Math.min(31, Math.max(1, Number(billingDay) || 15)),
      payment_method: paymentMethod || activeAccounts[0]?.account_name || 'Main Bank',
      is_mandatory: category === 'non_negotiable' ? true : isMandatory,
      status: editingItem?.status ?? 'active',
      is_private: editingItem?.is_private ?? false,
    });

    setShowForm(false);
    setEditingItem(null);
    setName('');
    setAmount('');
    onNotify(
      editingItem
        ? `Updated "${name.trim()}"`
        : `Added "${name.trim()}" to Recurring`,
      'success'
    );
  };

  const toggleStatus = async (item: Recurring) => {
    const nextStatus = item.status === 'active' ? 'paused' : 'active';
    await saveRecurring({ ...item, status: nextStatus });
    onNotify(
      `${item.name} ${nextStatus === 'active' ? 'activated' : 'paused'}`,
      'info'
    );
  };

  const renderCard = (entry: RecurringItemCost, allowWhatIf: boolean) => {
    const { item, monthlyTry, yearlyTry, isWhatIfCanceled } = entry;
    const isInactive = item.status !== 'active';

    return (
      <div
        key={item.id}
        className={`rounded-2xl border p-3.5 transition ${
          isWhatIfCanceled
            ? 'border-amber-500/40 bg-amber-500/5 dark:bg-amber-500/10'
            : isInactive
              ? 'border-slate-200/70 bg-slate-50/70 opacity-65 dark:border-slate-800/70 dark:bg-slate-900/40'
              : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/80'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <p
                className={`text-sm font-bold ${
                  isWhatIfCanceled
                    ? 'line-through text-amber-700 dark:text-amber-300'
                    : 'text-slate-900 dark:text-white'
                }`}
              >
                {item.name}
              </p>
              {item.currency !== 'TRY' && (
                <span className="rounded-md bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-bold text-sky-700 dark:text-sky-300">
                  {formatCurrency(item.amount, item.currency)}/
                  {item.billing_cycle === 'yearly' ? 'yr' : 'mo'}
                </span>
              )}
              {!item.is_mandatory && item.category === 'subscription' && (
                <span className="rounded-md bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 dark:text-rose-300">
                  Unnecessary
                </span>
              )}
              {item.status !== 'active' && (
                <span className="rounded-md bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                  {item.status}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Day {item.billing_day} ·{' '}
              <span className="font-semibold text-slate-700 dark:text-slate-300">
                {item.payment_method}
              </span>
              {item.billing_cycle === 'yearly' ? ' · Yearly' : ''}
            </p>
          </div>

          <div className="text-right shrink-0">
            <p className="tabular-nums text-sm font-extrabold text-slate-900 dark:text-white">
              {formatTry(Math.round(monthlyTry))}
              <span className="text-[10px] font-medium text-slate-400">/mo</span>
            </p>
            <p className="tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
              {formatTry(Math.round(yearlyTry))}/yr
            </p>
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800/80">
          {allowWhatIf && item.status === 'active' ? (
            <button
              type="button"
              onClick={() => onToggleWhatIf(item.id)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-bold transition active:scale-95 ${
                isWhatIfCanceled
                  ? 'border-amber-500 bg-amber-500 text-slate-950'
                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-amber-500/50 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300'
              }`}
            >
              <Scissors className="h-3.5 w-3.5" />
              {isWhatIfCanceled ? 'What-If Canceled' : 'What-If Cancel'}
            </button>
          ) : (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
              Fixed obligation
            </span>
          )}

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => openEditForm(item)}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              aria-label="Edit recurring item"
              title="Edit & rebind card"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void toggleStatus(item)}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
            >
              {item.status === 'active' ? (
                <>
                  <PauseCircle className="h-3.5 w-3.5" />
                  Pause
                </>
              ) : (
                <>
                  <PlayCircle className="h-3.5 w-3.5 text-emerald-500" />
                  Resume
                </>
              )}
            </button>
            <button
              type="button"
              onClick={async () => {
                await deleteRecurring(item.id);
                onNotify(`Deleted "${item.name}"`, 'info');
              }}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500"
              aria-label="Delete recurring item"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Top Summary */}
      <section className="grid grid-cols-2 gap-2.5">
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900/80">
          <p className="text-[11px] font-semibold uppercase text-slate-500">Non-Negotiables</p>
          <p className="tabular-nums mt-1 text-xl font-extrabold text-slate-900 dark:text-white">
            {formatTry(Math.round(recurringBreakdown.nonNegotiablesMonthly))}
            <span className="text-xs font-medium text-slate-400">/mo</span>
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">Rent, bills &amp; recurring transfers</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900/80">
          <p className="text-[11px] font-semibold uppercase text-slate-500">Subscriptions</p>
          <p className="tabular-nums mt-1 text-xl font-extrabold text-rose-500">
            {formatTry(Math.round(recurringBreakdown.activeSubscriptionsMonthly))}
            <span className="text-xs font-medium text-slate-400">/mo</span>
          </p>
          <p className="tabular-nums mt-0.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            {formatTry(Math.round(recurringBreakdown.activeSubscriptionsYearly))}/year
          </p>
        </div>
      </section>

      {/* What-If Cancel Simulation Banner */}
      {whatIfCanceledIds.size > 0 && (
        <section className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                <Sparkles className="h-4 w-4" />
                <span>What-If Cancel Simulation ({whatIfCanceledIds.size})</span>
              </div>
              <p className="tabular-nums mt-1 text-lg font-extrabold text-amber-900 dark:text-amber-100">
                Save {formatTry(Math.round(recurringBreakdown.whatIfMonthlySavings))}/mo ·{' '}
                {formatTry(Math.round(recurringBreakdown.whatIfYearlySavings))}/yr
              </p>
              <p className="mt-0.5 text-xs text-amber-800/80 dark:text-amber-200/80">
                Your Home dashboard Safe-to-Spend &amp; Unnecessary meters are previewing these
                savings live.
              </p>
            </div>
            <button
              type="button"
              onClick={onClearWhatIf}
              className="rounded-xl bg-amber-500/20 px-2.5 py-1 text-xs font-bold text-amber-800 dark:text-amber-200"
            >
              Reset
            </button>
          </div>
        </section>
      )}

      {/* FX Rate Reference + Add Button */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
        <span className="tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
          FX rates: $1 = ₺{latestRate.usd_try.toFixed(2)} · €1 = ₺{latestRate.eur_try.toFixed(2)}
        </span>
        <button
          type="button"
          onClick={() => (showForm && !editingItem ? setShowForm(false) : openNewForm())}
          className="inline-flex items-center gap-1 rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 transition hover:bg-emerald-400"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Recurring
        </button>
      </div>

      {/* Quick Regular Transfer from Saved Contacts (Spec §9.8) */}
      {savedContacts.length > 0 && !showForm && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900/60">
          <span className="inline-flex items-center gap-1 font-bold text-slate-500">
            <Users className="h-3.5 w-3.5 text-sky-500" />
            Schedule regular transfer to:
          </span>
          {savedContacts.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => prefillFromContact(c)}
              className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[11px] font-bold text-sky-700 hover:bg-sky-500/20 dark:text-sky-300"
            >
              + {c.name}
            </button>
          ))}
        </div>
      )}

      {/* Add / Edit Form */}
      {showForm && (
        <form
          onSubmit={handleSave}
          className="space-y-3 rounded-2xl border border-emerald-500/30 bg-white p-4 dark:bg-slate-900"
        >
          <p className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
            {editingItem ? `Edit Recurring: ${editingItem.name}` : 'New Recurring Bill / Subscription'}
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              type="text"
              placeholder="Name (e.g. Rent, Netflix, Monthly Sister Support)"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-800 dark:bg-slate-950"
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as RecurringCategory)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-800 dark:bg-slate-950"
            >
              <option value="subscription">Subscription (Negotiable)</option>
              <option value="non_negotiable">Non-Negotiable (Rent/Bills/Regular Transfer)</option>
            </select>

            <div className="flex gap-2">
              <input
                type="number"
                step="0.01"
                placeholder="Amount"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                required
                className="tabular-nums flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-800 dark:bg-slate-950"
              />
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value as Currency)}
                className="w-24 rounded-xl border border-slate-200 bg-slate-50 px-2 py-2 text-sm font-bold dark:border-slate-800 dark:bg-slate-950"
              >
                <option value="TRY">TRY ₺</option>
                <option value="USD">USD $</option>
                <option value="EUR">EUR €</option>
              </select>
            </div>

            <div className="flex gap-2">
              <select
                value={billingCycle}
                onChange={(e) => setBillingCycle(e.target.value as BillingCycle)}
                className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-800 dark:bg-slate-950"
              >
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly (/12)</option>
              </select>
              <input
                type="number"
                min="1"
                max="31"
                placeholder="Day"
                value={billingDay}
                onChange={(e) => setBillingDay(e.target.value)}
                className="w-20 rounded-xl border border-slate-200 bg-slate-50 px-2 py-2 text-center text-sm dark:border-slate-800 dark:bg-slate-950"
              />
            </div>

            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold dark:border-slate-800 dark:bg-slate-950"
            >
              {activeAccounts.map((acc) => (
                <option key={acc.id} value={acc.account_name}>
                  {acc.account_name}
                </option>
              ))}
            </select>

            {category === 'subscription' && (
              <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold dark:border-slate-800 dark:bg-slate-950">
                <input
                  type="checkbox"
                  checked={isMandatory}
                  onChange={(e) => setIsMandatory(e.target.checked)}
                />
                Mandatory (unchecked = counts in Unnecessary Spend)
              </label>
            )}
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setEditingItem(null);
              }}
              className="rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-500"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-emerald-500 px-4 py-1.5 text-xs font-bold text-slate-950"
            >
              {editingItem ? 'Save Changes' : 'Save Item'}
            </button>
          </div>
        </form>
      )}

      {/* Desktop 12-Col Split: Non-Negotiables (5) + Subscriptions (7) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start lg:gap-6">
        <section className="space-y-2.5 lg:col-span-5">
          <div className="flex items-center gap-1.5 px-0.5 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <CalendarClock className="h-4 w-4 text-emerald-500" />
            <span>Non-Negotiables (Rent &amp; Fixed Bills)</span>
          </div>
          {nonNegotiables.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500 dark:border-slate-800">
              No non-negotiables yet. Add Rent and fixed utilities.
            </p>
          ) : (
            nonNegotiables.map((entry) => renderCard(entry, false))
          )}
        </section>

        <section className="space-y-2.5 lg:col-span-7">
          <div className="flex items-center justify-between px-0.5">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Subscriptions (Bound to Cards · What-If Cancel)
            </span>
            <span className="text-[11px] text-slate-400">TRY / USD / EUR</span>
          </div>
          {subscriptions.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500 dark:border-slate-800">
              No subscriptions tracked yet.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 xl:grid-cols-2">
              {subscriptions.map((entry) => renderCard(entry, true))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
