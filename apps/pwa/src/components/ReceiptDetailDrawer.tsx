import {
  ArrowRightLeft,
  Calendar,
  CreditCard,
  History,
  Lock,
  Receipt,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import type { Expense } from '@budget-os/shared';
import { formatShortDate, formatTry, getExpenseLineSplit } from '../domain';
import { ProvenanceBadge } from './PrivacyMask';

interface ReceiptDetailDrawerProps {
  expense: Expense | null;
  onClose: () => void;
  onDelete: (expense: Expense) => void;
}

export function ReceiptDetailDrawer({
  expense,
  onClose,
  onDelete,
}: ReceiptDetailDrawerProps) {
  if (!expense) return null;

  const split = getExpenseLineSplit(expense);
  const hasItems = Boolean(expense.receipt_items && expense.receipt_items.length > 0);
  const fee = expense.transfer_fee ?? 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/70 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-start gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              {expense.entry_kind === 'transfer' || expense.transfer_channel ? (
                <ArrowRightLeft className="h-5 w-5" />
              ) : (
                <Receipt className="h-5 w-5" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <h2 className="truncate text-base font-extrabold text-slate-900 dark:text-white">
                  {expense.merchant || expense.notes || expense.tags || 'Expense Receipt'}
                </h2>
                <ProvenanceBadge
                  createdBy={expense.created_by}
                  updatedBy={expense.updated_by}
                />
                {expense.is_private && (
                  <span className="inline-flex items-center gap-0.5 rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                    <Lock className="h-2.5 w-2.5" />
                    Private
                  </span>
                )}
                {expense.affects_balance === false && (
                  <span className="inline-flex items-center gap-0.5 rounded-md bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    <History className="h-2.5 w-2.5" />
                    Historical
                  </span>
                )}
              </div>
              <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <Calendar className="h-3 w-3" />
                  {expense.date} ({formatShortDate(expense.date)})
                </span>
                {expense.payment_method && (
                  <span className="inline-flex items-center gap-1">
                    <CreditCard className="h-3 w-3" />
                    {expense.payment_method}
                  </span>
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
            aria-label="Close receipt"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {/* Totals strip */}
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/70">
              <p className="text-[10px] font-bold uppercase text-slate-500">Total</p>
              <p className="tabular-nums mt-0.5 text-lg font-extrabold text-slate-900 dark:text-white">
                {formatTry(split.totalAmount, { decimals: split.totalAmount % 1 === 0 ? 0 : 2 })}
              </p>
              {fee > 0 && (
                <p className="tabular-nums text-[10px] text-slate-400">
                  incl. ₺{fee.toFixed(2)} fee
                </p>
              )}
            </div>
            <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/10 p-3">
              <p className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300">
                Mandatory
              </p>
              <p className="tabular-nums mt-0.5 text-lg font-extrabold text-emerald-700 dark:text-emerald-300">
                {formatTry(split.mandatoryAmount, {
                  decimals: split.mandatoryAmount % 1 === 0 ? 0 : 2,
                })}
              </p>
            </div>
            <div className="rounded-2xl border border-rose-500/25 bg-rose-500/10 p-3">
              <p className="text-[10px] font-bold uppercase text-rose-700 dark:text-rose-300">
                Unnecessary
              </p>
              <p className="tabular-nums mt-0.5 text-lg font-extrabold text-rose-600 dark:text-rose-300">
                {formatTry(split.unnecessaryAmount, {
                  decimals: split.unnecessaryAmount % 1 === 0 ? 0 : 2,
                })}
              </p>
            </div>
          </div>

          {/* Transfer / Merchant metadata */}
          {(expense.merchant ||
            expense.recipient_bank ||
            expense.transfer_channel ||
            expense.target_account) && (
            <div className="space-y-1.5 rounded-2xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/60">
              {expense.merchant && (
                <div className="flex justify-between">
                  <span className="inline-flex items-center gap-1 text-slate-500">
                    <Store className="h-3.5 w-3.5" />
                    {expense.transfer_channel ? 'Recipient' : 'Merchant'}
                  </span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {expense.merchant}
                  </span>
                </div>
              )}
              {expense.recipient_bank && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Recipient Bank</span>
                  <span className="font-semibold">{expense.recipient_bank}</span>
                </div>
              )}
              {expense.transfer_channel && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Channel</span>
                  <span className="rounded bg-sky-500/15 px-1.5 py-0.5 font-bold text-sky-700 dark:text-sky-300">
                    {expense.transfer_channel}
                  </span>
                </div>
              )}
              {expense.target_account && (
                <div className="flex justify-between">
                  <span className="text-slate-500">To Account</span>
                  <span className="font-bold">{expense.target_account}</span>
                </div>
              )}
            </div>
          )}

          {/* Itemized Receipt Lines */}
          {hasItems ? (
            <div>
              <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Itemized Receipt ({expense.receipt_items!.length} items)
              </p>
              <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-slate-50/70 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950/50">
                {expense.receipt_items!.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-slate-900 dark:text-white">
                          {item.name}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            item.is_mandatory
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                          }`}
                        >
                          {item.is_mandatory ? 'Mandatory' : item.reason || 'Unnecessary'}
                        </span>
                        {item.tag && (
                          <span className="text-[10px] text-sky-600 dark:text-sky-400">
                            #{item.tag}
                          </span>
                        )}
                      </div>
                      <p className="tabular-nums mt-0.5 text-[11px] text-slate-500">
                        {item.qty} × {formatTry(item.unit_price, { decimals: 2 })}
                      </p>
                    </div>
                    <span className="tabular-nums shrink-0 font-extrabold text-slate-900 dark:text-white">
                      {formatTry(item.line_total, {
                        decimals: item.line_total % 1 === 0 ? 0 : 2,
                      })}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-950/60">
              <div className="flex justify-between py-1">
                <span className="text-slate-500">Category</span>
                <span className="font-bold">
                  {expense.is_mandatory ? 'Mandatory' : 'Unnecessary'}
                </span>
              </div>
              {expense.reason && (
                <div className="flex justify-between py-1">
                  <span className="text-slate-500">Reason / Trigger</span>
                  <span className="font-semibold">{expense.reason}</span>
                </div>
              )}
              {expense.tags && (
                <div className="flex justify-between py-1">
                  <span className="text-slate-500">Tags</span>
                  <span className="font-semibold text-sky-600 dark:text-sky-400">
                    {expense.tags}
                  </span>
                </div>
              )}
              {expense.quantity > 1 && (
                <div className="flex justify-between py-1">
                  <span className="text-slate-500">Quantity</span>
                  <span className="tabular-nums font-semibold">×{expense.quantity}</span>
                </div>
              )}
              {expense.notes && (
                <div className="mt-2 border-t border-slate-200 pt-2 text-slate-700 dark:border-slate-800 dark:text-slate-300">
                  {expense.notes}
                </div>
              )}
            </div>
          )}

          {/* Provenance Footer */}
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>
              Created by: <strong className="uppercase">{expense.created_by ?? 'user'}</strong> ·
              Updated by: <strong className="uppercase">{expense.updated_by ?? 'user'}</strong>
            </span>
            {expense.affects_balance === false && (
              <span>Excluded from current balance &amp; limits</span>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between border-t border-slate-200 px-5 py-3 dark:border-slate-800">
          <button
            type="button"
            onClick={() => {
              onDelete(expense);
              onClose();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-bold text-rose-600 hover:bg-rose-500/20 dark:text-rose-300"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete Entry
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white dark:bg-slate-100 dark:text-slate-950"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
