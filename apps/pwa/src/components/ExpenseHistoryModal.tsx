import { useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  Filter,
  History,
  Lock,
  Receipt,
  Search,
  X,
} from 'lucide-react';
import type { Account, Expense } from '@budget-os/shared';
import { formatShortDate, formatTry, getExpenseLineSplit } from '../domain';
import { ProvenanceBadge } from './PrivacyMask';

interface ExpenseHistoryModalProps {
  isOpen: boolean;
  expenses: Expense[];
  accounts: Account[];
  onClose: () => void;
  onSelectReceipt: (expense: Expense) => void;
}

export function ExpenseHistoryModal({
  isOpen,
  expenses,
  accounts,
  onClose,
  onSelectReceipt,
}: ExpenseHistoryModalProps) {
  const [search, setSearch] = useState('');
  const [monthFilter, setMonthFilter] = useState('ALL');
  const [accountFilter, setAccountFilter] = useState('ALL');
  const [kindFilter, setKindFilter] = useState<
    'ALL' | 'mandatory' | 'unnecessary' | 'mixed' | 'transfer' | 'historical'
  >('ALL');
  const [tagFilter, setTagFilter] = useState('ALL');

  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    for (const e of expenses) {
      if (e.date) set.add(e.date.slice(0, 7));
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [expenses]);

  const availableTags = useMemo(() => {
    const set = new Set<string>();
    for (const e of expenses) {
      for (const t of (e.tags || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)) {
        set.add(t);
      }
      for (const item of e.receipt_items ?? []) {
        if (item.tag) set.add(item.tag.trim().toLowerCase());
      }
    }
    return Array.from(set).sort();
  }, [expenses]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return expenses
      .filter((e) => {
        if (e.entry_kind === 'reconciliation') return false;
        if (monthFilter !== 'ALL' && !e.date.startsWith(monthFilter)) return false;
        if (
          accountFilter !== 'ALL' &&
          e.payment_method !== accountFilter &&
          e.target_account !== accountFilter
        ) {
          return false;
        }
        const split = getExpenseLineSplit(e);
        if (kindFilter === 'transfer' && e.entry_kind !== 'transfer' && !e.transfer_channel) {
          return false;
        }
        if (kindFilter === 'historical' && e.affects_balance !== false) return false;
        if (kindFilter === 'mandatory' && (e.entry_kind !== 'expense' || split.mandatoryAmount <= 0)) {
          return false;
        }
        if (
          kindFilter === 'unnecessary' &&
          (e.entry_kind !== 'expense' || split.unnecessaryAmount <= 0)
        ) {
          return false;
        }
        if (
          kindFilter === 'mixed' &&
          !(split.mandatoryAmount > 0 && split.unnecessaryAmount > 0)
        ) {
          return false;
        }
        if (tagFilter !== 'ALL') {
          const allTags = new Set([
            ...(e.tags || '').split(',').map((t) => t.trim().toLowerCase()),
            ...(e.receipt_items ?? []).map((i) => i.tag.trim().toLowerCase()),
          ]);
          if (!allTags.has(tagFilter)) return false;
        }
        if (q) {
          const haystack = [
            e.merchant,
            e.notes,
            e.tags,
            e.reason,
            e.payment_method,
            e.recipient_bank,
            ...(e.receipt_items ?? []).map((i) => i.name),
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (b.date !== a.date) return b.date.localeCompare(a.date);
        return b.updated_at.localeCompare(a.updated_at);
      });
  }, [expenses, search, monthFilter, accountFilter, kindFilter, tagFilter]);

  const totals = useMemo(() => {
    let total = 0;
    let mandatory = 0;
    let unnecessary = 0;
    for (const e of filtered) {
      if (e.entry_kind === 'transfer') continue;
      const split = getExpenseLineSplit(e);
      total += split.totalAmount;
      mandatory += split.mandatoryAmount;
      unnecessary += split.unnecessaryAmount;
    }
    return { total, mandatory, unnecessary };
  }, [filtered]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-2 backdrop-blur-xs sm:p-5"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              <History className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                Spending History &amp; Receipts
              </h2>
              <p className="text-xs text-slate-500">
                Tap any transaction to inspect its detailed receipt &amp; line-item split
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close history"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Search & Filters */}
        <div className="space-y-2.5 border-b border-slate-200 bg-slate-50/80 px-5 py-3 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search merchant, receipt item, note, recipient..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs font-medium outline-none focus:border-emerald-500 dark:border-slate-800 dark:bg-slate-900"
            />
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <select
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold dark:border-slate-800 dark:bg-slate-900"
            >
              <option value="ALL">All Months</option>
              {availableMonths.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>

            <select
              value={accountFilter}
              onChange={(e) => setAccountFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold dark:border-slate-800 dark:bg-slate-900"
            >
              <option value="ALL">All Accounts</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.account_name}>
                  {a.account_name}
                  {a.status === 'closed' ? ' (Closed)' : ''}
                </option>
              ))}
            </select>

            <select
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value as typeof kindFilter)}
              className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold dark:border-slate-800 dark:bg-slate-900"
            >
              <option value="ALL">All Types</option>
              <option value="mandatory">Mandatory</option>
              <option value="unnecessary">Unnecessary</option>
              <option value="mixed">Mixed Receipts</option>
              <option value="transfer">EFT / FAST / Transfer</option>
              <option value="historical">Historical Only</option>
            </select>

            <select
              value={tagFilter}
              onChange={(e) => setTagFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold dark:border-slate-800 dark:bg-slate-900"
            >
              <option value="ALL">All Tags</option>
              {availableTags.map((t) => (
                <option key={t} value={t}>
                  #{t}
                </option>
              ))}
            </select>
          </div>

          {/* Filtered Summary Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="inline-flex items-center gap-1 font-semibold text-slate-500">
              <Filter className="h-3 w-3" />
              {filtered.length} entr{filtered.length === 1 ? 'y' : 'ies'}
            </span>
            <div className="flex flex-wrap gap-3 tabular-nums font-bold">
              <span className="text-slate-700 dark:text-slate-200">
                Total: {formatTry(Math.round(totals.total))}
              </span>
              <span className="text-emerald-600 dark:text-emerald-400">
                Mand: {formatTry(Math.round(totals.mandatory))}
              </span>
              <span className="text-rose-500">
                Unnec: {formatTry(Math.round(totals.unnecessary))}
              </span>
            </div>
          </div>
        </div>

        {/* List */}
        <div className="flex-1 divide-y divide-slate-100 overflow-y-auto px-5 py-2 dark:divide-slate-800/80">
          {filtered.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-500">
              No transactions match your current filters.
            </p>
          ) : (
            filtered.map((exp) => {
              const split = getExpenseLineSplit(exp);
              const isMixed = split.mandatoryAmount > 0 && split.unnecessaryAmount > 0;
              return (
                <button
                  key={exp.id}
                  type="button"
                  onClick={() => onSelectReceipt(exp)}
                  className="flex w-full items-center justify-between gap-3 py-3 text-left transition hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {exp.receipt_items?.length ? (
                        <Receipt className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                      ) : exp.entry_kind === 'transfer' || exp.transfer_channel ? (
                        <ArrowRightLeft className="h-3.5 w-3.5 shrink-0 text-sky-500" />
                      ) : null}
                      <span className="truncate text-sm font-bold text-slate-900 dark:text-white">
                        {exp.merchant || exp.notes || exp.tags || 'Expense'}
                      </span>
                      <ProvenanceBadge
                        createdBy={exp.created_by}
                        updatedBy={exp.updated_by}
                      />
                      {exp.is_private && <Lock className="h-3 w-3 text-amber-500" />}
                      {exp.affects_balance === false && (
                        <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          Historical
                        </span>
                      )}
                      {exp.transfer_channel && (
                        <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-bold text-sky-700 dark:text-sky-300">
                          {exp.transfer_channel}
                        </span>
                      )}
                      {exp.entry_kind === 'expense' && (
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            isMixed
                              ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                              : exp.is_mandatory
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                          }`}
                        >
                          {isMixed
                            ? `Mixed (${exp.receipt_items?.length} items)`
                            : exp.is_mandatory
                              ? 'Mandatory'
                              : exp.reason || 'Unnecessary'}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {formatShortDate(exp.date)} · {exp.payment_method}
                      {exp.target_account ? ` → ${exp.target_account}` : ''}
                      {exp.recipient_bank ? ` (${exp.recipient_bank})` : ''}
                      {exp.notes && exp.merchant ? ` · ${exp.notes}` : ''}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="tabular-nums text-sm font-extrabold text-slate-900 dark:text-white">
                      {formatTry(split.totalAmount)}
                    </p>
                    {exp.transfer_fee ? (
                      <p className="tabular-nums text-[10px] text-slate-400">
                        +₺{exp.transfer_fee.toFixed(2)} fee
                      </p>
                    ) : null}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
