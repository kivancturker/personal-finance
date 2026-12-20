import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  Check,
  History,
  Lock,
  LockOpen,
  MoonStar,
  Plus,
  Receipt,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import type {
  Account,
  AppConfig,
  ReceiptItem,
  RoutinePreset,
  SavedContact,
  TransferChannel,
} from '@budget-os/shared';
import {
  deleteExpense,
  newUuid,
  saveConfigKey,
  saveExpense,
  saveIncome,
} from '../db/sync';
import { formatTry, isAccountActive, toIsoDate, type AccountBalance } from '../domain';

export interface LogPrefill {
  amount?: number;
  paymentMethod?: string;
  note?: string;
  key: number;
}

interface LogPageProps {
  config: AppConfig;
  accounts: Account[];
  accountBalances: AccountBalance[];
  prefill?: LogPrefill | null;
  onOpenEod: () => void;
  onOpenHistory: () => void;
  onLogged: (message: string, undoExpenseId?: string) => void;
}

interface DraftReceiptLine {
  id: string;
  name: string;
  qty: string;
  unitPrice: string;
  isMandatory: boolean;
  reason: string;
  tag: string;
}

const QUICK_AMOUNTS = [50, 100, 250, 500];

export function LogPage({
  config,
  accounts,
  accountBalances,
  prefill,
  onOpenEod,
  onOpenHistory,
  onLogged,
}: LogPageProps) {
  const activeAccounts = useMemo(() => accounts.filter(isAccountActive), [accounts]);
  const savedContacts = config.saved_contacts ?? [];

  const [mode, setMode] = useState<'expense' | 'transfer'>('expense');
  const [transferSubMode, setTransferSubMode] = useState<'own' | 'send' | 'receive'>('own');

  // Core expense/transfer fields
  const [amountInput, setAmountInput] = useState('');
  const [transferFeeInput, setTransferFeeInput] = useState('');
  const [transferChannel, setTransferChannel] = useState<TransferChannel>('FAST');
  const [merchant, setMerchant] = useState('');
  const [recipientBank, setRecipientBank] = useState('');
  const [isMandatory, setIsMandatory] = useState(false);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [reason, setReason] = useState(config.unnecessary_reasons[0] ?? 'Impulse');
  const [paymentMethod, setPaymentMethod] = useState<string>(
    () =>
      activeAccounts.find((a) => a.account_type === 'credit_card')?.account_name ??
      activeAccounts[0]?.account_name ??
      ''
  );
  const [targetAccount, setTargetAccount] = useState<string>(
    () =>
      activeAccounts.find((a) => a.account_type === 'credit_card')?.account_name ??
      activeAccounts[1]?.account_name ??
      activeAccounts[0]?.account_name ??
      ''
  );
  const [notes, setNotes] = useState('');
  const [date, setDate] = useState(() => toIsoDate(new Date()));
  const [isPrivate, setIsPrivate] = useState(false);
  const [isHistorical, setIsHistorical] = useState(false);
  const [saving, setSaving] = useState(false);

  // Itemized receipt builder (optional — keeps single-item logging <= 3 taps)
  const [useReceiptItems, setUseReceiptItems] = useState(false);
  const [receiptLines, setReceiptLines] = useState<DraftReceiptLine[]>([]);

  // Saved Contacts manager (No IBANs!)
  const [showAddContact, setShowAddContact] = useState(false);
  const [contactName, setContactName] = useState('');
  const [contactBank, setContactBank] = useState('');
  const [contactRelation, setContactRelation] = useState('');
  const [contactMandatory, setContactMandatory] = useState(true);
  const [contactReason, setContactReason] = useState('Family');
  const [contactNotes, setContactNotes] = useState('');

  const reasonList = isMandatory ? config.mandatory_reasons : config.unnecessary_reasons;

  useEffect(() => {
    if (!reasonList.includes(reason)) {
      setReason(reasonList[0] ?? '');
    }
  }, [isMandatory, reasonList, reason]);

  useEffect(() => {
    if (
      activeAccounts.length > 0 &&
      !activeAccounts.some((a) => a.account_name === paymentMethod)
    ) {
      setPaymentMethod(activeAccounts[0].account_name);
    }
  }, [activeAccounts, paymentMethod]);

  useEffect(() => {
    if (
      activeAccounts.length > 0 &&
      !activeAccounts.some((a) => a.account_name === targetAccount)
    ) {
      setTargetAccount(
        activeAccounts.find((a) => a.account_name !== paymentMethod)?.account_name ??
          activeAccounts[0].account_name
      );
    }
  }, [activeAccounts, paymentMethod, targetAccount]);

  // Apply prefill when launched from Smart Discrepancy Detector
  useEffect(() => {
    if (!prefill) return;
    setMode('expense');
    if (prefill.amount !== undefined) setAmountInput(String(prefill.amount));
    if (prefill.paymentMethod) setPaymentMethod(prefill.paymentMethod);
    if (prefill.note) setNotes(prefill.note);
  }, [prefill]);

  const balanceByAccountName = new Map(
    accountBalances.map((b) => [b.account.account_name, b.calculatedBalance])
  );

  const selectedAccountObj = activeAccounts.find((a) => a.account_name === paymentMethod);
  const isBeforeAnchorDate = Boolean(
    selectedAccountObj?.balance_as_of_date &&
      date < selectedAccountObj.balance_as_of_date.slice(0, 10)
  );

  const receiptTotal = useMemo(() => {
    if (!useReceiptItems) return 0;
    return receiptLines.reduce((sum, l) => {
      const q = parseFloat(l.qty.replace(',', '.')) || 1;
      const p = parseFloat(l.unitPrice.replace(',', '.')) || 0;
      return sum + q * p;
    }, 0);
  }, [useReceiptItems, receiptLines]);

  const effectiveAmount =
    mode === 'expense' && useReceiptItems && receiptLines.length > 0
      ? Math.round(receiptTotal * 100) / 100
      : parseFloat(amountInput.replace(',', '.')) || 0;

  const parsedFee = Math.max(0, parseFloat(transferFeeInput.replace(',', '.')) || 0);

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
      affects_balance: true,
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

  const enableReceiptBuilder = () => {
    setUseReceiptItems((prev) => {
      if (!prev && receiptLines.length === 0) {
        setReceiptLines([
          {
            id: newUuid(),
            name: '',
            qty: '1',
            unitPrice: amountInput || '',
            isMandatory: true,
            reason: config.mandatory_reasons[0] ?? 'Essentials',
            tag: config.tags[0] ?? 'groceries',
          },
        ]);
      }
      return !prev;
    });
  };

  const addReceiptLine = () => {
    setReceiptLines((prev) => [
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

  const applySavedContact = (c: SavedContact) => {
    setMerchant(c.name);
    setRecipientBank(c.bank_name);
    setIsMandatory(c.default_is_mandatory);
    setReason(c.default_reason || (c.default_is_mandatory ? 'Family' : 'Social pressure'));
    if (c.notes && !notes) setNotes(c.notes);
  };

  const handleSaveContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contactName.trim()) return;
    const nextContact: SavedContact = {
      id: `contact_${Date.now()}`,
      name: contactName.trim(),
      bank_name: contactBank.trim(),
      relation: contactRelation.trim(),
      default_is_mandatory: contactMandatory,
      default_reason: contactReason.trim() || 'Family',
      notes: contactNotes.trim(),
    };
    await saveConfigKey('saved_contacts', [...savedContacts, nextContact]);
    applySavedContact(nextContact);
    setContactName('');
    setContactBank('');
    setContactRelation('');
    setContactNotes('');
    setShowAddContact(false);
    onLogged(`Saved contact "${nextContact.name}" (no IBAN stored)`);
  };

  const handleDeleteContact = async (id: string) => {
    await saveConfigKey(
      'saved_contacts',
      savedContacts.filter((c) => c.id !== id)
    );
    onLogged('Removed saved contact');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (effectiveAmount <= 0) return;

    setSaving(true);
    try {
      const affectsBalance = !isHistorical;

      if (mode === 'transfer') {
        if (transferSubMode === 'own') {
          if (!paymentMethod || !targetAccount || paymentMethod === targetAccount) return;
          const saved = await saveExpense({
            date,
            amount: effectiveAmount,
            quantity: 1,
            entry_kind: 'transfer',
            payment_method: paymentMethod,
            target_account: targetAccount,
            tags: 'transfer',
            is_mandatory: true,
            reason: 'Bills',
            notes: notes.trim() || `Transfer to ${targetAccount}`,
            is_private: isPrivate,
            transfer_channel: transferChannel,
            transfer_fee: parsedFee > 0 ? parsedFee : undefined,
            affects_balance: affectsBalance,
          });
          setAmountInput('');
          setTransferFeeInput('');
          setNotes('');
          onLogged(
            `Transfer ${formatTry(effectiveAmount)}${parsedFee > 0 ? ` (+₺${parsedFee.toFixed(2)} fee)` : ''}: ${paymentMethod} → ${targetAccount}`,
            saved.id
          );
        } else if (transferSubMode === 'send') {
          const saved = await saveExpense({
            date,
            amount: effectiveAmount,
            quantity: 1,
            entry_kind: 'expense',
            payment_method: paymentMethod,
            target_account: '',
            tags: Array.from(new Set([...selectedTags, 'transfer'])).join(', '),
            is_mandatory: isMandatory,
            reason,
            notes: notes.trim() || `${transferChannel || 'EFT'} to ${merchant || 'Recipient'}`,
            is_private: isPrivate,
            merchant: merchant.trim() || undefined,
            recipient_bank: recipientBank.trim() || undefined,
            transfer_channel: transferChannel,
            transfer_fee: parsedFee > 0 ? parsedFee : undefined,
            affects_balance: affectsBalance,
          });
          setAmountInput('');
          setTransferFeeInput('');
          setMerchant('');
          setRecipientBank('');
          setNotes('');
          onLogged(
            `Sent ${formatTry(effectiveAmount)} via ${transferChannel || 'EFT'} to ${saved.merchant || 'recipient'}`,
            saved.id
          );
        } else {
          // Incoming EFT / FAST -> logged to Income as other_personal (does NOT inflate fixed salary)
          await saveIncome({
            date,
            expected_day: Number(date.slice(8, 10)) || 1,
            type: 'other_personal',
            target_account: targetAccount || paymentMethod,
            amount: effectiveAmount,
            is_recurring: false,
            notes: notes.trim() || `Incoming ${transferChannel || 'FAST'} from ${merchant || 'Sender'}`,
            is_private: isPrivate,
            affects_balance: affectsBalance,
            sender_name: merchant.trim() || undefined,
            sender_bank: recipientBank.trim() || undefined,
          });
          setAmountInput('');
          setMerchant('');
          setRecipientBank('');
          setNotes('');
          onLogged(
            `Received ${formatTry(effectiveAmount)} into ${targetAccount || paymentMethod}`
          );
        }
      } else {
        let builtReceiptItems: ReceiptItem[] | undefined;
        let finalTags = selectedTags.join(', ');
        let finalMandatory = isMandatory;
        let finalReason = reason;

        if (useReceiptItems && receiptLines.length > 0) {
          const items: ReceiptItem[] = [];
          for (const l of receiptLines) {
            const qty = Math.max(0.01, parseFloat(l.qty.replace(',', '.')) || 1);
            const price = parseFloat(l.unitPrice.replace(',', '.')) || 0;
            if (price <= 0) continue;
            items.push({
              id: l.id,
              name: l.name.trim() || merchant.trim() || 'Item',
              qty,
              unit_price: price,
              line_total: Math.round(qty * price * 100) / 100,
              is_mandatory: l.isMandatory,
              reason: l.reason,
              tag: l.tag,
            });
          }
          if (items.length > 0) {
            builtReceiptItems = items;
            const mandatorySum = items
              .filter((i) => i.is_mandatory)
              .reduce((s, i) => s + i.line_total, 0);
            finalMandatory = mandatorySum >= effectiveAmount / 2;
            finalTags = Array.from(
              new Set([...selectedTags, ...items.map((i) => i.tag).filter(Boolean)])
            ).join(', ');
            finalReason =
              items.find((i) => !i.is_mandatory)?.reason ?? items[0].reason ?? reason;
          }
        }

        const saved = await saveExpense({
          date,
          amount: effectiveAmount,
          quantity: 1,
          entry_kind: 'expense',
          payment_method: paymentMethod,
          target_account: '',
          tags: finalTags,
          is_mandatory: finalMandatory,
          reason: finalReason,
          notes: notes.trim(),
          is_private: isPrivate,
          merchant: merchant.trim() || undefined,
          affects_balance: affectsBalance,
          receipt_items: builtReceiptItems,
        });
        setAmountInput('');
        setMerchant('');
        setNotes('');
        setSelectedTags([]);
        setIsPrivate(false);
        setIsHistorical(false);
        setUseReceiptItems(false);
        setReceiptLines([]);
        onLogged(
          `Logged ${formatTry(effectiveAmount)}${builtReceiptItems ? ` (${builtReceiptItems.length}-item receipt)` : ''}${isHistorical ? ' [Historical]' : ''}`,
          saved.id
        );
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start lg:gap-6">
      {/* Left Column on Desktop: Mode Switch, EOD/History Shortcuts & 1-Tap Routine Presets */}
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
            Fast Expense / Receipt
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('transfer');
              const cash = activeAccounts.find((a) => a.account_type === 'cash')?.account_name;
              const card = activeAccounts.find((a) => a.account_type === 'credit_card')?.account_name;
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
            EFT / FAST / Transfer
          </button>
        </div>

        {/* EOD & History Quick Actions */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onOpenEod}
            className="inline-flex items-center justify-center gap-1.5 rounded-2xl border border-indigo-500/30 bg-indigo-500/10 px-3 py-2.5 text-xs font-bold text-indigo-700 transition hover:bg-indigo-500/20 dark:text-indigo-300"
          >
            <MoonStar className="h-4 w-4" />
            EOD Check-In
          </button>
          <button
            type="button"
            onClick={onOpenHistory}
            className="inline-flex items-center justify-center gap-1.5 rounded-2xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold text-slate-700 transition hover:border-emerald-500/40 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
          >
            <History className="h-4 w-4" />
            Past Receipts
          </button>
        </div>

        {/* 1-Tap Routine Presets Strip */}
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
                        onClick={() => void handlePresetTap(preset, qty)}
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

        {/* Saved Contacts Panel (Visible in Transfer Mode — Strictly NO IBANs!) */}
        {mode === 'transfer' && (
          <section className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/80">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                <Users className="h-4 w-4 text-sky-500" />
                <span>Saved Recipients (No IBANs)</span>
              </div>
              <button
                type="button"
                onClick={() => setShowAddContact((v) => !v)}
                className="inline-flex items-center gap-1 rounded-xl border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-[11px] font-bold text-sky-700 dark:text-sky-300"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Add
              </button>
            </div>

            {showAddContact && (
              <form
                onSubmit={handleSaveContact}
                className="space-y-2 rounded-xl border border-sky-500/30 bg-slate-50 p-3 text-xs dark:bg-slate-950"
              >
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="Name (e.g. Sister, Landlord)"
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    required
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-900"
                  />
                  <input
                    type="text"
                    placeholder="Bank (e.g. Garanti, Ziraat)"
                    value={contactBank}
                    onChange={(e) => setContactBank(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-900"
                  />
                  <input
                    type="text"
                    placeholder="Relation (Family, Friend...)"
                    value={contactRelation}
                    onChange={(e) => setContactRelation(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-900"
                  />
                  <input
                    type="text"
                    placeholder="Default reason (Family)"
                    value={contactReason}
                    onChange={(e) => setContactReason(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-900"
                  />
                </div>
                <div className="flex items-center justify-between">
                  <label className="inline-flex items-center gap-1.5 font-semibold">
                    <input
                      type="checkbox"
                      checked={contactMandatory}
                      onChange={(e) => setContactMandatory(e.target.checked)}
                    />
                    Default Mandatory
                  </label>
                  <button
                    type="submit"
                    className="rounded-lg bg-sky-500 px-3 py-1 font-bold text-slate-950"
                  >
                    Save Contact
                  </button>
                </div>
              </form>
            )}

            {savedContacts.length === 0 ? (
              <p className="text-xs text-slate-500">
                Save people you send money to (name &amp; bank only — never IBANs) for 1-tap EFT/FAST logging.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {savedContacts.map((c) => (
                  <div
                    key={c.id}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 pl-2.5 pr-1 py-1 text-xs dark:border-slate-800 dark:bg-slate-950"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setTransferSubMode('send');
                        applySavedContact(c);
                      }}
                      className="font-bold text-slate-800 hover:text-sky-600 dark:text-slate-200 dark:hover:text-sky-400"
                    >
                      {c.name}
                      {c.bank_name ? (
                        <span className="ml-1 font-normal text-slate-400">({c.bank_name})</span>
                      ) : null}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteContact(c.id)}
                      className="rounded p-0.5 text-slate-400 hover:text-rose-500"
                      aria-label={`Remove ${c.name}`}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>

      {/* Right Column on Desktop: Main Entry Form */}
      <form
        onSubmit={handleSubmit}
        className="space-y-4 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/80 lg:col-span-7 lg:p-6"
      >
        {/* Transfer Sub-Mode Switch */}
        {mode === 'transfer' && (
          <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-slate-200 bg-slate-50 p-1 text-xs font-bold dark:border-slate-800 dark:bg-slate-950">
            <button
              type="button"
              onClick={() => setTransferSubMode('own')}
              className={`rounded-xl py-2 transition ${
                transferSubMode === 'own'
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Own Accounts
            </button>
            <button
              type="button"
              onClick={() => setTransferSubMode('send')}
              className={`rounded-xl py-2 transition ${
                transferSubMode === 'send'
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Send EFT/FAST
            </button>
            <button
              type="button"
              onClick={() => setTransferSubMode('receive')}
              className={`rounded-xl py-2 transition ${
                transferSubMode === 'receive'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Receive EFT
            </button>
          </div>
        )}

        {/* Amount Input (disabled when itemized receipt auto-sums) */}
        <div>
          <div className="flex items-center justify-between">
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {useReceiptItems && mode === 'expense' ? 'Receipt Total (Auto-Summed)' : 'Amount (TRY)'}
            </label>
            {mode === 'expense' && (
              <button
                type="button"
                onClick={enableReceiptBuilder}
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold transition ${
                  useReceiptItems
                    ? 'bg-emerald-500 text-slate-950'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                <Receipt className="h-3.5 w-3.5" />
                {useReceiptItems ? 'Itemized Receipt ON' : '+ Split Receipt Items'}
              </button>
            )}
          </div>

          {!useReceiptItems || mode === 'transfer' ? (
            <>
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
            </>
          ) : (
            <div className="mt-2 space-y-2 rounded-2xl border border-emerald-500/30 bg-slate-50 p-3 dark:bg-slate-950/70">
              <div className="flex items-center justify-between text-xs font-bold">
                <span className="text-slate-600 dark:text-slate-300">
                  Split Essentials vs. Unnecessary per item:
                </span>
                <span className="tabular-nums text-base font-extrabold text-emerald-600 dark:text-emerald-400">
                  {formatTry(effectiveAmount, { decimals: effectiveAmount % 1 === 0 ? 0 : 2 })}
                </span>
              </div>
              {receiptLines.map((l) => (
                <div
                  key={l.id}
                  className="grid grid-cols-12 items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-2 dark:border-slate-800 dark:bg-slate-900"
                >
                  <input
                    type="text"
                    placeholder="Item name"
                    value={l.name}
                    onChange={(e) =>
                      setReceiptLines((prev) =>
                        prev.map((x) => (x.id === l.id ? { ...x, name: e.target.value } : x))
                      )
                    }
                    className="col-span-4 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs dark:border-slate-800 dark:bg-slate-950"
                  />
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    placeholder="Qty"
                    value={l.qty}
                    onChange={(e) =>
                      setReceiptLines((prev) =>
                        prev.map((x) => (x.id === l.id ? { ...x, qty: e.target.value } : x))
                      )
                    }
                    className="tabular-nums col-span-2 rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-1 text-xs dark:border-slate-800 dark:bg-slate-950"
                  />
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="₺ Price"
                    value={l.unitPrice}
                    onChange={(e) =>
                      setReceiptLines((prev) =>
                        prev.map((x) => (x.id === l.id ? { ...x, unitPrice: e.target.value } : x))
                      )
                    }
                    className="tabular-nums col-span-3 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-bold dark:border-slate-800 dark:bg-slate-950"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setReceiptLines((prev) =>
                        prev.map((x) =>
                          x.id === l.id
                            ? {
                                ...x,
                                isMandatory: !x.isMandatory,
                                reason: !x.isMandatory
                                  ? config.mandatory_reasons[0] ?? 'Essentials'
                                  : config.unnecessary_reasons[0] ?? 'Impulse',
                              }
                            : x
                        )
                      )
                    }
                    className={`col-span-2 rounded-lg py-1 text-[10px] font-extrabold ${
                      l.isMandatory
                        ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                        : 'bg-rose-500/20 text-rose-700 dark:text-rose-300'
                    }`}
                  >
                    {l.isMandatory ? 'Mand.' : 'Unnec.'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setReceiptLines((prev) =>
                        prev.length > 1 ? prev.filter((x) => x.id !== l.id) : prev
                      )
                    }
                    className="col-span-1 flex justify-center text-slate-400 hover:text-rose-500"
                    aria-label="Remove item"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={addReceiptLine}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Receipt Line
              </button>
            </div>
          )}
        </div>

        {/* EFT / FAST Channel + Fee + Recipient/Sender Details */}
        {mode === 'transfer' && (
          <div className="space-y-2.5 rounded-2xl border border-sky-500/25 bg-sky-500/5 p-3">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <div>
                <label className="text-[10px] font-bold uppercase text-slate-500">Channel</label>
                <select
                  value={transferChannel}
                  onChange={(e) => setTransferChannel(e.target.value as TransferChannel)}
                  className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
                >
                  <option value="FAST">FAST</option>
                  <option value="EFT">EFT</option>
                  <option value="Havale">Havale</option>
                  <option value="">Internal / ATM</option>
                </select>
              </div>
              {transferSubMode !== 'receive' && (
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">
                    Transfer Fee (₺)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="e.g. 6.39"
                    value={transferFeeInput}
                    onChange={(e) => setTransferFeeInput(e.target.value)}
                    className="tabular-nums mt-0.5 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
                  />
                </div>
              )}
              {transferSubMode !== 'own' && (
                <div className="col-span-2 sm:col-span-1">
                  <label className="text-[10px] font-bold uppercase text-slate-500">
                    {transferSubMode === 'send' ? 'Recipient Name' : 'Sender Name'}
                  </label>
                  <input
                    type="text"
                    placeholder={transferSubMode === 'send' ? 'e.g. Sister' : 'e.g. Friend'}
                    value={merchant}
                    onChange={(e) => setMerchant(e.target.value)}
                    className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold dark:border-slate-800 dark:bg-slate-900"
                  />
                </div>
              )}
            </div>
            {transferSubMode !== 'own' && (
              <input
                type="text"
                placeholder={
                  transferSubMode === 'send'
                    ? 'Recipient Bank (optional, e.g. Garanti BBVA — no IBAN)'
                    : 'Sender Bank (optional, e.g. Yapı Kredi — no IBAN)'
                }
                value={recipientBank}
                onChange={(e) => setRecipientBank(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900"
              />
            )}
          </div>
        )}

        {/* Mandatory vs Unnecessary + Reasons + Tags (shown for Expense & Outgoing EFT/FAST) */}
        {(mode === 'expense' || (mode === 'transfer' && transferSubMode === 'send')) && (
          <>
            {!useReceiptItems && (
              <>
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
              </>
            )}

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
        )}

        {/* Payment Method / From Account Chips (Active accounts only!) */}
        {!(mode === 'transfer' && transferSubMode === 'receive') && (
          <div>
            <p className="mb-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
              {mode === 'transfer' ? 'From Account' : 'Payment Method'}
            </p>
            <div className="grid grid-cols-2 gap-2">
              {activeAccounts.map((acc) => {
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
        )}

        {/* Target Account (Own Transfer or Incoming EFT) */}
        {mode === 'transfer' && transferSubMode !== 'send' && (
          <div>
            <p className="mb-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
              {transferSubMode === 'receive' ? 'Deposit Into Account' : 'To Account'}
            </p>
            <div className="grid grid-cols-2 gap-2">
              {activeAccounts
                .filter((a) =>
                  transferSubMode === 'own' ? a.account_name !== paymentMethod : true
                )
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

        {/* Merchant (in Expense mode) + Notes + Date + Privacy + Historical Toggle */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {mode === 'expense' && (
            <input
              type="text"
              placeholder="Merchant / Store (e.g. Migros, BİM, Starbucks)"
              value={merchant}
              onChange={(e) => setMerchant(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-800 dark:bg-slate-950 dark:text-white"
            />
          )}
          <input
            type="text"
            placeholder="Optional note"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-800 dark:bg-slate-950 dark:text-white"
          />
          <div className="flex items-center gap-2 sm:col-span-2">
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-800 dark:bg-slate-950 dark:text-white"
            />
            <button
              type="button"
              onClick={() => setIsHistorical((v) => !v)}
              className={`inline-flex shrink-0 items-center gap-1 rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
                isHistorical || isBeforeAnchorDate
                  ? 'border-sky-500 bg-sky-500/15 text-sky-700 dark:text-sky-300'
                  : 'border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400'
              }`}
              title="Record in spending history without altering current account balance or limits"
            >
              <History className="h-4 w-4" />
              <span>Historical</span>
            </button>
            <button
              type="button"
              onClick={() => setIsPrivate((v) => !v)}
              className={`inline-flex shrink-0 items-center gap-1 rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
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

        {(isHistorical || isBeforeAnchorDate) && (
          <p className="rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs text-sky-800 dark:text-sky-200">
            <strong>Historical mode:</strong> This entry will be saved in your full spending history
            &amp; receipt viewer <strong>without</strong> subtracting from your current balance or
            today&apos;s limit.
          </p>
        )}

        {/* Submit */}
        <button
          type="submit"
          disabled={saving || effectiveAmount <= 0}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-500 py-3.5 text-base font-extrabold text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400 active:scale-99 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Check className="h-5 w-5 stroke-[2.5]" />
          <span>
            {mode === 'transfer'
              ? transferSubMode === 'own'
                ? `Log Transfer ${effectiveAmount > 0 ? formatTry(effectiveAmount) : ''}`
                : transferSubMode === 'send'
                  ? `Send ${transferChannel || 'EFT'} ${effectiveAmount > 0 ? formatTry(effectiveAmount) : ''}`
                  : `Log Incoming ${effectiveAmount > 0 ? formatTry(effectiveAmount) : ''}`
              : `Log Expense ${effectiveAmount > 0 ? formatTry(effectiveAmount) : ''}`}
          </span>
        </button>
      </form>
    </div>
  );
}

export async function undoLoggedExpense(expenseId: string): Promise<void> {
  await deleteExpense(expenseId);
}
