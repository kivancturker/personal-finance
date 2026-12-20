import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  Database,
  Download,
  Eye,
  EyeOff,
  Moon,
  Plus,
  RefreshCw,
  Shield,
  Sliders,
  Sparkles,
  Sun,
  Trash2,
} from 'lucide-react';
import type { Account, AIVisibility, AppConfig, Goal, RoutinePreset } from '@budget-os/shared';
import {
  loadSyncSettings,
  pingAppsScript,
  saveSyncSettings,
  type SyncConnectionSettings,
} from '../api/client';
import { db } from '../db/database';
import { clearAllLocalData } from '../db/seed';
import { pullFromSheet, saveConfigKey, saveGoal } from '../db/sync';
import { isAccountActive, resolveGoalAmount } from '../domain';
import type { ThemeMode } from '../hooks/useTheme';

interface SettingsPageProps {
  config: AppConfig;
  goals: Goal[];
  accounts: Account[];
  cycleMonth: string;
  pendingSyncCount: number;
  lastSyncAt: string | null;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onSyncNow: () => Promise<void>;
  onOpenSetupWizard: (wipeExisting: boolean) => void;
  onNotify: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

export function SettingsPage({
  config,
  goals,
  accounts,
  cycleMonth,
  pendingSyncCount,
  lastSyncAt,
  theme,
  onToggleTheme,
  onSyncNow,
  onOpenSetupWizard,
  onNotify,
}: SettingsPageProps) {
  const activeAccounts = accounts.filter(isAccountActive);

  const [syncSettings, setSyncSettings] = useState<SyncConnectionSettings>(() =>
    loadSyncSettings()
  );
  const [showSecret, setShowSecret] = useState(false);
  const [testing, setTesting] = useState(false);
  const [pulling, setPulling] = useState(false);

  // Goals & cycle editors
  const [cycleStartDay, setCycleStartDay] = useState(String(config.cycle_start_day));
  const [unnecessaryCap, setUnnecessaryCap] = useState(
    String(resolveGoalAmount(goals, 'unnecessary_cap', cycleMonth, 4000))
  );
  const [monthlySavings, setMonthlySavings] = useState(
    String(resolveGoalAmount(goals, 'monthly_savings', cycleMonth, 15000))
  );
  const [wealthMilestone, setWealthMilestone] = useState(
    String(resolveGoalAmount(goals, 'wealth_milestone', cycleMonth, 100000))
  );

  // New routine preset form
  const [presetLabel, setPresetLabel] = useState('');
  const [presetPrice, setPresetPrice] = useState('');
  const [presetPayment, setPresetPayment] = useState(
    () => activeAccounts[0]?.account_name ?? ''
  );
  const [presetQtys, setPresetQtys] = useState('1, 2');

  useEffect(() => {
    setCycleStartDay(String(config.cycle_start_day));
  }, [config.cycle_start_day]);

  useEffect(() => {
    setUnnecessaryCap(String(resolveGoalAmount(goals, 'unnecessary_cap', cycleMonth, 4000)));
    setMonthlySavings(String(resolveGoalAmount(goals, 'monthly_savings', cycleMonth, 15000)));
    setWealthMilestone(String(resolveGoalAmount(goals, 'wealth_milestone', cycleMonth, 100000)));
  }, [goals, cycleMonth]);

  useEffect(() => {
    if (
      activeAccounts.length > 0 &&
      !activeAccounts.some((a) => a.account_name === presetPayment)
    ) {
      setPresetPayment(activeAccounts[0].account_name);
    }
  }, [activeAccounts, presetPayment]);

  const updateAiVisibility = async (patch: Partial<AIVisibility>) => {
    await saveConfigKey('AI_Visibility', {
      ...config.AI_Visibility,
      ...patch,
    });
  };

  const permitFullAiAccess = async () => {
    await saveConfigKey('AI_Visibility', {
      share_salary: true,
      share_accounts_and_balances: true,
      share_credit_cards: true,
      share_investments: 'FULL',
      share_business: true,
      share_receipts: true,
      include_private_rows: true,
    });
    onNotify('Enabled Full AI Planning Access (syncs to Google Sheet)', 'success');
  };

  const handleSaveConnection = (e: React.FormEvent) => {
    e.preventDefault();
    saveSyncSettings(syncSettings);
    onNotify('Apps Script credentials saved locally (never synced to Git)', 'success');
  };

  const handleTestConnection = async () => {
    if (!syncSettings.webAppUrl || !syncSettings.apiSecret) {
      onNotify('Enter both Web App URL and API Secret first', 'error');
      return;
    }
    saveSyncSettings(syncSettings);
    setTesting(true);
    try {
      const res = await pingAppsScript(syncSettings);
      onNotify(`Connected! Server time: ${res.server_time ?? 'OK'}`, 'success');
    } catch (err) {
      onNotify(
        `Connection failed: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    } finally {
      setTesting(false);
    }
  };

  const handlePull = async () => {
    saveSyncSettings(syncSettings);
    setPulling(true);
    try {
      await pullFromSheet();
      onNotify('Pulled latest snapshot from Google Sheet', 'success');
    } catch (err) {
      onNotify(
        `Pull failed: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    } finally {
      setPulling(false);
    }
  };

  const handleSaveGoalsAndCycle = async (e: React.FormEvent) => {
    e.preventDefault();
    const dayNum = Math.min(28, Math.max(1, Number(cycleStartDay) || 5));
    await saveConfigKey('cycle_start_day', dayNum);

    const upsertGoal = async (
      goalType: Goal['goal_type'],
      defaultId: string,
      name: string,
      amount: number
    ) => {
      const existing = goals.find((g) => g.goal_type === goalType);
      await saveGoal({
        id: existing?.id ?? defaultId,
        goal_type: goalType,
        name: existing?.name ?? name,
        target_amount: amount,
        target_tag: existing?.target_tag ?? '',
        cycle_month: existing?.cycle_month ?? 'ALL',
        deadline: existing?.deadline ?? '',
        is_private: existing?.is_private ?? false,
      });
    };

    await upsertGoal(
      'unnecessary_cap',
      'goal_unnecessary_cap',
      'Monthly Unnecessary Cap',
      Number(unnecessaryCap) || 4000
    );
    await upsertGoal(
      'monthly_savings',
      'goal_monthly_savings',
      'Monthly Savings Target',
      Number(monthlySavings) || 15000
    );
    await upsertGoal(
      'wealth_milestone',
      'goal_100k',
      'Reach 100k TRY',
      Number(wealthMilestone) || 100000
    );

    onNotify('Saved cycle day & monthly targets', 'success');
  };

  const handleAddPreset = async (e: React.FormEvent) => {
    e.preventDefault();
    const unitPrice = parseFloat(presetPrice.replace(',', '.'));
    if (!presetLabel.trim() || !unitPrice || unitPrice <= 0) return;

    const qtys = presetQtys
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n) && n > 0);

    const newPreset: RoutinePreset = {
      id: `preset_${Date.now()}`,
      label: presetLabel.trim(),
      unit_price: unitPrice,
      tags: ['groceries'],
      is_mandatory: true,
      reason: 'Essentials',
      payment_method: presetPayment,
      default_qty: qtys[0] ?? 1,
      quick_qtys: qtys.length ? qtys : [1, 2],
    };

    await saveConfigKey('routine_presets', [...config.routine_presets, newPreset]);
    setPresetLabel('');
    setPresetPrice('');
    onNotify(`Added preset "${newPreset.label}"`, 'success');
  };

  const handleRemovePreset = async (id: string) => {
    await saveConfigKey(
      'routine_presets',
      config.routine_presets.filter((p) => p.id !== id)
    );
    onNotify('Removed preset', 'info');
  };

  const handleExportBackup = async () => {
    const dump = {
      exported_at: new Date().toISOString(),
      accounts: await db.accounts.toArray(),
      income: await db.income.toArray(),
      recurring: await db.recurring.toArray(),
      expenses: await db.expenses.toArray(),
      installments: await db.installments.toArray(),
      business: await db.business.toArray(),
      investments: await db.investments.toArray(),
      goals: await db.goals.toArray(),
      wishlist: await db.wishlist.toArray(),
      market_rates: await db.market_rates.toArray(),
      inflation: await db.inflation.toArray(),
      config: await db.config.toArray(),
    };
    const blob = new Blob([JSON.stringify(dump, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `budget-os-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify('Exported local JSON backup', 'success');
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-start lg:gap-6">
      {/* Google Sheets Apps Script Sync */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/80">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Cloud className="h-4 w-4 text-emerald-500" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Google Sheets Sync (Apps Script)
            </h2>
          </div>
          <span className="text-[11px] font-semibold text-slate-500">
            Queue: {pendingSyncCount}
          </span>
        </div>

        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Stored only in this browser&apos;s <code className="font-mono">localStorage</code>.
          Never committed to Git.
        </p>

        <form onSubmit={handleSaveConnection} className="mt-3 space-y-2.5">
          <div>
            <label className="block text-[11px] font-semibold text-slate-500">
              Web App URL
            </label>
            <input
              type="url"
              placeholder="https://script.google.com/macros/s/.../exec"
              value={syncSettings.webAppUrl}
              onChange={(e) =>
                setSyncSettings((s) => ({ ...s, webAppUrl: e.target.value }))
              }
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-mono outline-none focus:border-emerald-500 dark:border-slate-800 dark:bg-slate-950"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500">
              API_SECRET Token
            </label>
            <div className="relative mt-1">
              <input
                type={showSecret ? 'text' : 'password'}
                placeholder="Paste your Script Property API_SECRET"
                value={syncSettings.apiSecret}
                onChange={(e) =>
                  setSyncSettings((s) => ({ ...s, apiSecret: e.target.value }))
                }
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-3 pr-10 text-xs font-mono outline-none focus:border-emerald-500 dark:border-slate-800 dark:bg-slate-950"
              />
              <button
                type="button"
                onClick={() => setShowSecret((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                aria-label="Toggle secret visibility"
              >
                {showSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Save
            </button>
            <button
              type="button"
              onClick={handleTestConnection}
              disabled={testing}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200"
            >
              {testing ? 'Testing...' : 'Test Connection'}
            </button>
            <button
              type="button"
              onClick={onSyncNow}
              className="inline-flex items-center gap-1 rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs font-bold text-sky-700 dark:text-sky-300"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Push Queue
            </button>
            <button
              type="button"
              onClick={handlePull}
              disabled={pulling}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200"
            >
              {pulling ? 'Pulling...' : 'Pull from Sheet'}
            </button>
          </div>
          {lastSyncAt && (
            <p className="text-[11px] text-slate-400">
              Last synced: {new Date(lastSyncAt).toLocaleString()}
            </p>
          )}
        </form>
      </section>

      {/* Expanded AI Privacy Firewall Config (Spec §9.10) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/80">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-amber-500" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              AI Privacy Policy (MCP Firewall)
            </h2>
          </div>
          <button
            type="button"
            onClick={() => void permitFullAiAccess()}
            className="inline-flex items-center gap-1 rounded-xl bg-indigo-500 px-3 py-1.5 text-[11px] font-extrabold text-white transition hover:bg-indigo-400"
          >
            <Sparkles className="h-3 w-3" />
            Permit Full AI Planning Access
          </button>
        </div>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Enforced in code before any data reaches Gemini or MCP agents. Toggle individual scopes
          or enable full planning access.
        </p>

        <div className="mt-3 space-y-2 text-xs">
          <label className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-950">
            <span className="font-semibold">Share raw salary &amp; income</span>
            <input
              type="checkbox"
              checked={Boolean(config.AI_Visibility.share_salary)}
              onChange={(e) => void updateAiVisibility({ share_salary: e.target.checked })}
            />
          </label>
          <label className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-950">
            <span className="font-semibold">Share bank accounts, pocket cash &amp; balances</span>
            <input
              type="checkbox"
              checked={Boolean(config.AI_Visibility.share_accounts_and_balances)}
              onChange={(e) =>
                void updateAiVisibility({ share_accounts_and_balances: e.target.checked })
              }
            />
          </label>
          <label className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-950">
            <span className="font-semibold">Share credit cards, debt &amp; interest rates</span>
            <input
              type="checkbox"
              checked={Boolean(config.AI_Visibility.share_credit_cards)}
              onChange={(e) => void updateAiVisibility({ share_credit_cards: e.target.checked })}
            />
          </label>
          <label className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-950">
            <span className="font-semibold">Share itemized receipts &amp; merchants</span>
            <input
              type="checkbox"
              checked={Boolean(config.AI_Visibility.share_receipts)}
              onChange={(e) => void updateAiVisibility({ share_receipts: e.target.checked })}
            />
          </label>
          <label className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-950">
            <span className="font-semibold">Share side-business P&amp;L</span>
            <input
              type="checkbox"
              checked={Boolean(config.AI_Visibility.share_business)}
              onChange={(e) => void updateAiVisibility({ share_business: e.target.checked })}
            />
          </label>
          <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-950">
            <span className="font-semibold">Investments visibility</span>
            <select
              value={config.AI_Visibility.share_investments}
              onChange={(e) =>
                void updateAiVisibility({
                  share_investments: e.target.value as 'NONE' | 'PERCENT_ONLY' | 'FULL',
                })
              }
              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-bold dark:border-slate-800 dark:bg-slate-900"
            >
              <option value="NONE">Hidden (NONE)</option>
              <option value="PERCENT_ONLY">Percentages Only</option>
              <option value="FULL">Full Balances</option>
            </select>
          </div>
          <label className="flex items-center justify-between rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2">
            <span className="font-semibold text-amber-900 dark:text-amber-100">
              Include 🔒 Private rows when discussing plans with AI
            </span>
            <input
              type="checkbox"
              checked={Boolean(config.AI_Visibility.include_private_rows)}
              onChange={(e) =>
                void updateAiVisibility({ include_private_rows: e.target.checked })
              }
            />
          </label>
        </div>
      </section>

      {/* Cycle & Targets */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/80">
        <div className="flex items-center gap-2">
          <Sliders className="h-4 w-4 text-emerald-500" />
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            Payday Cycle &amp; Monthly Targets
          </h2>
        </div>

        <form onSubmit={handleSaveGoalsAndCycle} className="mt-3 grid grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[11px] font-semibold text-slate-500">
              Cycle Start Day (Payday)
            </label>
            <input
              type="number"
              min="1"
              max="28"
              value={cycleStartDay}
              onChange={(e) => setCycleStartDay(e.target.value)}
              className="tabular-nums mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold dark:border-slate-800 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-500">
              Unnecessary Cap (₺/cycle)
            </label>
            <input
              type="number"
              value={unnecessaryCap}
              onChange={(e) => setUnnecessaryCap(e.target.value)}
              className="tabular-nums mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold dark:border-slate-800 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-500">
              Monthly Savings Goal (₺)
            </label>
            <input
              type="number"
              value={monthlySavings}
              onChange={(e) => setMonthlySavings(e.target.value)}
              className="tabular-nums mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold dark:border-slate-800 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-500">
              Wealth Milestone (₺)
            </label>
            <input
              type="number"
              value={wealthMilestone}
              onChange={(e) => setWealthMilestone(e.target.value)}
              className="tabular-nums mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold dark:border-slate-800 dark:bg-slate-950"
            />
          </div>
          <div className="col-span-2 flex justify-end">
            <button
              type="submit"
              className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950"
            >
              Update Targets
            </button>
          </div>
        </form>
      </section>

      {/* Routine Presets Editor */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/80">
        <h2 className="text-sm font-bold text-slate-900 dark:text-white">
          Fast Log Routine Presets
        </h2>
        <div className="mt-2.5 space-y-1.5">
          {config.routine_presets.map((p) => (
            <div
              key={p.id}
              className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs dark:bg-slate-950"
            >
              <div>
                <span className="font-bold">{p.label}</span>
                <span className="ml-2 text-slate-500">
                  ₺{p.unit_price} · {p.payment_method} · ×{p.quick_qtys.join('/×')}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void handleRemovePreset(p.id)}
                className="text-slate-400 hover:text-rose-500"
                aria-label="Remove preset"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>

        <form onSubmit={handleAddPreset} className="mt-3 grid grid-cols-2 gap-2">
          <input
            type="text"
            placeholder="Label (e.g. ☕ Filter Coffee)"
            value={presetLabel}
            onChange={(e) => setPresetLabel(e.target.value)}
            className="col-span-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950"
          />
          <input
            type="number"
            placeholder="Unit price (₺)"
            value={presetPrice}
            onChange={(e) => setPresetPrice(e.target.value)}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950"
          />
          <input
            type="text"
            placeholder="Multipliers (e.g. 1, 2, 6)"
            value={presetQtys}
            onChange={(e) => setPresetQtys(e.target.value)}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950"
          />
          <select
            value={presetPayment}
            onChange={(e) => setPresetPayment(e.target.value)}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950"
          >
            {activeAccounts.map((a) => (
              <option key={a.id} value={a.account_name}>
                {a.account_name}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white dark:bg-slate-100 dark:text-slate-950"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Preset
          </button>
        </form>
      </section>

      {/* Appearance & Local Data (Spec §9.1 — No mock/demo data seeding!) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/80 lg:col-span-2">
        <div className="flex items-center gap-2">
          <Database className="h-4 w-4 text-slate-500" />
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            Appearance &amp; Local IndexedDB
          </h2>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onToggleTheme}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold dark:border-slate-800 dark:bg-slate-950"
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4 text-amber-400" />
            ) : (
              <Moon className="h-4 w-4" />
            )}
            Switch to {theme === 'dark' ? 'Light' : 'Dark'} Theme
          </button>

          <button
            type="button"
            onClick={handleExportBackup}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold dark:border-slate-800 dark:bg-slate-950"
          >
            <Download className="h-4 w-4" />
            Export JSON Backup
          </button>

          <button
            type="button"
            onClick={() => onOpenSetupWizard(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-extrabold text-slate-950 transition hover:bg-emerald-400"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Reset &amp; Start Setup Wizard
          </button>

          <button
            type="button"
            onClick={async () => {
              await clearAllLocalData();
              onNotify('Cleared all local IndexedDB records', 'info');
            }}
            className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-bold text-rose-600 dark:text-rose-300"
          >
            Reset Local DB
          </button>
        </div>
      </section>
    </div>
  );
}
