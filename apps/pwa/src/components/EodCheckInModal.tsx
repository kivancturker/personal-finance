import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  MoonStar,
  Plus,
  Receipt,
  RefreshCw,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import type { Account, AppConfig, Expense, ReceiptItem } from '@budget-os/shared';
import { newUuid, reconcileAccountBalance, saveExpense } from '../db/sync';
import {
  formatTry,
  getExpenseLineSplit,
  isAccountActive,
  type AccountBalance,
  type SafeToSpendResult,
} from '../domain';

interface EodCheckInModalProps {
  isOpen: boolean;
  todayIso: string;
  config: AppConfig;
  accounts: Account[];
  accountBalances: AccountBalance[];
  expenses: Expense[];
  safeToSpend: SafeToSpendResult;
  onClose: () => void;
  onNotify: (text: string, tone?: 'success' | 'error' | 'info') => void;
  onLogMissingDiscrepancy: (accountName: string, amount: number) => void;
}

interface DraftLine {
  id: string;
  name: string;
  qty: string;
  unitPrice: string;
  isMandatory: boolean;
  reason: string;
  tag: string;
}

export function EodCheckInModal({
  isOpen,
  todayIso,
  config,
  accounts,
  accountBalances,
  expenses,
  safeToSpend,
  onClose,
  onNotify,
  onLogMissingDiscrepancy,
}: EodCheckInModalProps) {
  const activeAccounts = useMemo(() => accounts.filter(isAccountActive), [accounts]);

  // Quick Receipt Entry
  const [merchant, setMerchant] = useState('');
  const [paymentMethod, setPaymentMethod] = useState(
    () =>
      activeAccounts.find((a) => a.account_type === 'physical_cash')?.account_name ??
      activeAccounts.find((a) => a.account_type === 'credit_card')?.account_name ??
      activeAccounts[0]?.account_name ??
      ''
  );
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([
    {
      id: newUuid(),
      name: '',
      qty: '1',
      unitPrice: '',
      isMandatory: true,
      reason: config.mandatory_reasons[0] ?? 'Essentials',
      tag: config.tags[0] ?? 'groceries',
    },
  ]);

  // Quick Balance / Cash on Me Discrepancy Check
  const [checkAccountName, setCheckAccountName] = useState(
    () =>
      activeAccounts.find((a) => a.account_type === 'physical_cash')?.account_name ??
      activeAccounts[0]?.account_name ??
      ''
  );
  const [actualBalInput, setActualBalInput] = useState('');

  const todayExpenses = useMemo(
    () =>
      expenses.filter(
        (e) => e.entry_kind === 'expense' && e.date.slice(0, 10) === todayIso.slice(0, 10)
      ),
    [expenses, todayIso]
  );

  const todaySplit = useMemo(() => {
    let mandatory = 0;
    let unnecessary = 0;
    for (const e of todayExpenses) {
      const s = getExpenseLineSplit(e);
      mandatory += s.mandatoryAmount;
      unnecessary += s.unnecessaryAmount;
    }
    return { mandatory, unnecessary, total: mandatory + unnecessary };
  }, [todayExpenses]);

  const draftTotal = useMemo(() => {
    return lines.reduce((sum, l) => {
      const qty = parseFloat(l.qty.replace(',', '.')) || 1;
      const price = parseFloat(l.unitPrice.replace(',', '.')) || 0;
      return sum + qty * price;
    }, 0);
  }, [lines]);

  const selectedBalanceEntry = accountBalances.find(
    (b) => b.account.account_name === checkAccountName
  );
  const parsedActual = parseFloat(actualBalInput.replace(',', '.'));
  const hasActualInput = actualBalInput.trim() !== '' && !Number.isNaN(parsedActual);
  const discrepancy =
    hasActualInput && selectedBalanceEntry
      ? Math.round((parsedActual - selectedBalanceEntry.calculatedBalance) * 100) / 100
      : 0;

  if (!isOpen) return null;

  const addLine = () => {
    setLines((prev) => [
      ...prev,
      {
        id: newUuid(),
        name: '',
        qty: '1',
        unitPrice: '',
        isMandatory: false,
        reason: config.unnecessary_reasons[0] ?? 'Impulse',
        tag: config.tags[0] ?? 'groceries',
      },
    ]);
  };

  const updateLine = (id: string, patch: Partial<DraftLine>) => {
    setLines((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  };

  const removeLine = (id: string) => {
    setLines((prev) => (prev.length > 1 ? prev.filter((l) => l.id !== id) : prev));
  };

  const handleSaveReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    const receiptItems: ReceiptItem[] = [];
    for (const l of lines) {
      const qty = Math.max(0.01, parseFloat(l.qty.replace(',', '.')) || 1);
      const unitPrice = parseFloat(l.unitPrice.replace(',', '.')) || 0;
      if (unitPrice <= 0) continue;
      receiptItems.push({
        id: l.id,
        name: l.name.trim() || merchant.trim() || 'Item',
        qty,
        unit_price: unitPrice,
        line_total: Math.round(qty * unitPrice * 100) / 100,
        is_mandatory: l.isMandatory,
        reason: l.reason,
        tag: l.tag,
      });
    }
    if (receiptItems.length === 0) return;

    const total = Math.round(receiptItems.reduce((s, i) => s + i.line_total, 0) * 100) / 100;
    const mandatorySum = receiptItems
      .filter((i) => i.is_mandatory)
      .reduce((s, i) => s + i.line_total, 0);
    const uniqueTags = Array.from(new Set(receiptItems.map((i) => i.tag).filter(Boolean)));
    const primaryMandatory = mandatorySum >= total / 2;

    await saveExpense({
      date: todayIso,
      amount: total,
      quantity: 1,
      entry_kind: 'expense',
      payment_method: paymentMethod || activeAccounts[0]?.account_name || '',
      target_account: '',
      tags: uniqueTags.join(', '),
      is_mandatory: primaryMandatory,
      reason:
        receiptItems.find((i) => !i.is_mandatory)?.reason ??
        receiptItems[0]?.reason ??
        'Essentials',
      notes: notes.trim() || `${merchant.trim() || 'EOD Receipt'} (${receiptItems.length} items)`,
      is_private: false,
      merchant: merchant.trim() || undefined,
      affects_balance: true,
      receipt_items: receiptItems,
    });

    setMerchant('');
    setNotes('');
    setLines([
      {
        id: newUuid(),
        name: '',
        qty: '1',
        unitPrice: '',
        isMandatory: true,
        reason: config.mandatory_reasons[0] ?? 'Essentials',
        tag: config.tags[0] ?? 'groceries',
      },
    ]);
    onNotify(`Saved EOD receipt (${formatTry(total)})`, 'success');
  };

  const handleQuickReconcile = async () => {
    if (!selectedBalanceEntry || !hasActualInput) return;
    const res = await reconcileAccountBalance({
      accountName: selectedBalanceEntry.account.account_name,
      actualBalance: parsedActual,
      calculatedBalance: selectedBalanceEntry.calculatedBalance,
    });
    setActualBalInput('');
    if (!res) {
      onNotify(`${selectedBalanceEntry.account.account_name} is an exact match!`, 'info');
    } else {
      onNotify(
        `Quick-reconciled ${selectedBalanceEntry.account.account_name} (${formatTry(discrepancy, { signed: true })})`,
        'success'
      );
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-2 backdrop-blur-xs sm:p-5"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400">
              <MoonStar className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                End-of-Day (EOD) Check-In · {todayIso}
              </h2>
              <p className="text-xs text-slate-500">
                Log receipts, review today&apos;s Mandatory vs. Unnecessary split &amp; check Cash on Me
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close EOD check-in"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {/* Step 1: Today's Summary vs. Today's Limit */}
          <section className="grid grid-cols-3 gap-2.5">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
              <p className="text-[10px] font-bold uppercase text-slate-500">Today&apos;s Limit</p>
              <p className="tabular-nums mt-0.5 text-lg font-extrabold text-slate-900 dark:text-white">
                {formatTry(Math.round(safeToSpend.todayLimit))}
              </p>
              <p className="tabular-nums text-[10px] text-slate-400">
                Cash/Card: {formatTry(Math.round(safeToSpend.todayCashAndCardSpend))}
              </p>
            </div>
            <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/10 p-3">
              <p className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300">
                Today Mandatory
              </p>
              <p className="tabular-nums mt-0.5 text-lg font-extrabold text-emerald-700 dark:text-emerald-300">
                {formatTry(Math.round(todaySplit.mandatory))}
              </p>
              <p className="text-[10px] text-emerald-700/75 dark:text-emerald-300/75">
                {todayExpenses.length} receipt{todayExpenses.length === 1 ? '' : 's'}
              </p>
            </div>
            <div className="rounded-2xl border border-rose-500/25 bg-rose-500/10 p-3">
              <p className="text-[10px] font-bold uppercase text-rose-700 dark:text-rose-300">
                Today Unnecessary
              </p>
              <p className="tabular-nums mt-0.5 text-lg font-extrabold text-rose-600 dark:text-rose-300">
                {formatTry(Math.round(todaySplit.unnecessary))}
              </p>
              <p className="tabular-nums text-[10px] text-rose-600/80 dark:text-rose-300/80">
                Total: {formatTry(Math.round(todaySplit.total))}
              </p>
            </div>
          </section>

          {/* Step 2: Detailed Receipt Batch Entry */}
          <form
            onSubmit={handleSaveReceipt}
            className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                <Receipt className="h-4 w-4 text-emerald-500" />
                <span>Add Today&apos;s Receipt (Itemized)</span>
              </div>
              <span className="tabular-nums text-xs font-extrabold text-emerald-600 dark:text-emerald-400">
                Total: {formatTry(draftTotal, { decimals: draftTotal % 1 === 0 ? 0 : 2 })}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                type="text"
                placeholder="Merchant / Store (e.g. Migros, BİM, Cafe)"
                value={merchant}
                onChange={(e) => setMerchant(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-800 dark:bg-slate-900"
              />
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-800 dark:bg-slate-900"
              >
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.account_name}>
                    {a.account_name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              {lines.map((l) => (
                <div
                  key={l.id}
                  className="grid grid-cols-12 items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-2 dark:border-slate-800 dark:bg-slate-900"
                >
                  <input
                    type="text"
                    placeholder="Item (e.g. Eggs, Chips)"
                    value={l.name}
                    onChange={(e) => updateLine(l.id, { name: e.target.value })}
                    className="col-span-5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-950"
                  />
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    placeholder="Qty"
                    value={l.qty}
                    onChange={(e) => updateLine(l.id, { qty: e.target.value })}
                    className="tabular-nums col-span-2 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-950"
                  />
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="₺ Price"
                    value={l.unitPrice}
                    onChange={(e) => updateLine(l.id, { unitPrice: e.target.value })}
                    className="tabular-nums col-span-3 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs font-bold dark:border-slate-800 dark:bg-slate-950"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      updateLine(l.id, {
                        isMandatory: !l.isMandatory,
                        reason: !l.isMandatory
                          ? config.mandatory_reasons[0] ?? 'Essentials'
                          : config.unnecessary_reasons[0] ?? 'Impulse',
                      })
                    }
                    className={`col-span-1 rounded-lg py-1.5 text-[10px] font-extrabold ${
                      l.isMandatory
                        ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                        : 'bg-rose-500/20 text-rose-700 dark:text-rose-300'
                    }`}
                    title={l.isMandatory ? 'Mandatory (click to toggle)' : 'Unnecessary (click to toggle)'}
                  >
                    {l.isMandatory ? 'M' : 'U'}
                  </button>
                  <button
                    type="button"
                    onClick={() => removeLine(l.id)}
                    className="col-span-1 flex justify-center text-slate-400 hover:text-rose-500"
                    aria-label="Remove line"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={addLine}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Line Item
              </button>
              <button
                type="submit"
                disabled={draftTotal <= 0}
                className="rounded-xl bg-emerald-500 px-4 py-1.5 text-xs font-extrabold text-slate-950 disabled:opacity-40"
              >
                Save Receipt
              </button>
            </div>
          </form>

          {/* Step 3: Quick Cash on Me / Card Discrepancy Check */}
          <section className="space-y-2.5 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              <Wallet className="h-4 w-4 text-sky-500" />
              <span>Quick Pocket Cash / Card Discrepancy Check</span>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <select
                value={checkAccountName}
                onChange={(e) => {
                  setCheckAccountName(e.target.value);
                  setActualBalInput('');
                }}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-800 dark:bg-slate-900"
              >
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.account_name}>
                    {a.account_name}
                  </option>
                ))}
              </select>
              <input
                type="number"
                step="0.01"
                placeholder={
                  selectedBalanceEntry
                    ? `Actual balance (app: ${formatTry(Math.round(selectedBalanceEntry.calculatedBalance))})`
                    : 'Actual balance (₺)'
                }
                value={actualBalInput}
                onChange={(e) => setActualBalInput(e.target.value)}
                className="tabular-nums rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
              />
            </div>

            {hasActualInput && selectedBalanceEntry && (
              <div className="rounded-xl border border-slate-200 bg-white p-3 text-xs dark:border-slate-800 dark:bg-slate-900">
                {Math.abs(discrepancy) < 0.01 ? (
                  <p className="inline-flex items-center gap-1.5 font-bold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="h-4 w-4" />
                    Exact Match ✓ ({selectedBalanceEntry.account.account_name} matches your records)
                  </p>
                ) : (
                  <div className="space-y-2">
                    <p className="font-semibold text-slate-700 dark:text-slate-200">
                      Discrepancy detected:{' '}
                      <strong className={discrepancy < 0 ? 'text-rose-500' : 'text-emerald-500'}>
                        {formatTry(Math.abs(discrepancy))} unaccounted ({discrepancy < 0 ? 'spent/missing' : 'extra'})
                      </strong>
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {discrepancy < 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            onLogMissingDiscrepancy(
                              selectedBalanceEntry.account.account_name,
                              Math.abs(discrepancy)
                            );
                            onClose();
                          }}
                          className="rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-extrabold text-slate-950"
                        >
                          Log Missing Expense ({formatTry(Math.abs(discrepancy))})
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleQuickReconcile}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Quick-Reconcile
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
