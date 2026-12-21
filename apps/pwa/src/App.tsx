import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Moon, Plus, Scissors, Sun } from 'lucide-react';
import type { Expense } from '@budget-os/shared';
import { BottomNav, type NavTab } from './components/BottomNav';
import { EodCheckInModal } from './components/EodCheckInModal';
import { ExpenseHistoryModal } from './components/ExpenseHistoryModal';
import { GlobalPrivacyToggle } from './components/PrivacyMask';
import { ReceiptDetailDrawer } from './components/ReceiptDetailDrawer';
import { SetupWizard } from './components/SetupWizard';
import { SidebarNav } from './components/SidebarNav';
import { SyncBadge } from './components/SyncBadge';
import { Toast, type ToastMessage } from './components/Toast';
import { isSyncConfigured, loadSyncSettings } from './api/client';
import { ensureConfigSeeded } from './db/seed';
import { deleteExpense, flushSyncQueue, pullFromSheet } from './db/sync';
import { getMealCardAccountNames } from './domain';
import { useBudgetData } from './hooks/useBudgetData';
import { usePrivacyMask } from './hooks/usePrivacyMask';
import { useTheme } from './hooks/useTheme';
import { AccountsPage } from './pages/AccountsPage';
import { BusinessPage } from './pages/BusinessPage';
import { HomePage } from './pages/HomePage';
import { InvestmentsPage } from './pages/InvestmentsPage';
import { LogPage, undoLoggedExpense, type LogPrefill } from './pages/LogPage';
import { RecurringPage } from './pages/RecurringPage';
import { SettingsPage } from './pages/SettingsPage';
import { WealthPage } from './pages/WealthPage';
import { WishlistPage } from './pages/WishlistPage';

const TAB_META: Record<NavTab, { title: string; subtitle: string }> = {
  home: {
    title: 'Daily Control Dashboard',
    subtitle: 'Safe-to-Spend pacing, EOD check-in & upcoming cashflow',
  },
  log: {
    title: 'Fast Log & EFT/FAST',
    subtitle: 'Receipts, routine presets, EFT/FAST transfers & historical entries',
  },
  accounts: {
    title: 'Accounts & Income',
    subtitle: 'Multi-bank wallets, Cash on Me, card interest & discrepancy checks',
  },
  recurring: {
    title: 'Recurring & Subscriptions',
    subtitle: 'Rent, card-bound subscriptions & What-If Cancel simulator',
  },
  investments: {
    title: 'Investments & Assets',
    subtitle: 'Asset-only investment accounts, 14 precious metals, FX & custom stocks/AI labels',
  },
  wealth: {
    title: 'Wealth, Cards & Taksit',
    subtitle: 'Net worth milestone, card statements, taksit drop-offs & inflation',
  },
  business: {
    title: 'Side-Business P&L',
    subtitle: 'Isolated multi-currency project costs & revenue',
  },
  wishlist: {
    title: 'Want-to-Buy Decision Engine',
    subtitle: '1–5 Need/Want scoring, 48h cooldowns & savings counter',
  },
  settings: {
    title: 'Settings & Sync',
    subtitle: 'Google Sheets connection, cycle targets & AI privacy',
  },
};

const VALID_TABS = new Set<NavTab>(Object.keys(TAB_META) as NavTab[]);

function readTabFromHash(): NavTab {
  if (typeof window === 'undefined') return 'home';
  const raw = window.location.hash.replace(/^#\/?/, '') as NavTab;
  return VALID_TABS.has(raw) ? raw : 'home';
}

export function App() {
  const [activeTab, setActiveTabState] = useState<NavTab>(() => readTabFromHash());

  const setActiveTab = useCallback((tab: NavTab) => {
    setActiveTabState(tab);
    if (typeof window !== 'undefined') {
      const targetHash = `#${tab}`;
      if (window.location.hash !== targetHash) {
        window.location.hash = targetHash;
      }
    }
  }, []);

  useEffect(() => {
    const onHashChange = () => setActiveTabState(readTabFromHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);
  const [whatIfCanceledIds, setWhatIfCanceledIds] = useState<Set<string>>(() => new Set());
  const [setupWizardOpen, setSetupWizardOpen] = useState(false);
  const [setupWipeDefault, setSetupWipeDefault] = useState(true);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [eodOpen, setEodOpen] = useState(false);
  const [selectedReceipt, setSelectedReceipt] = useState<Expense | null>(null);
  const [logPrefill, setLogPrefill] = useState<LogPrefill | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const { theme, toggleTheme } = useTheme();
  const privacy = usePrivacyMask();
  const data = useBudgetData(whatIfCanceledIds);

  const showToast = useCallback(
    (text: string, tone: 'success' | 'error' | 'info' = 'success', onUndo?: () => void) => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      setToast({ id: String(Date.now()), text, tone, onUndo });
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
      }, onUndo ? 5500 : 3200);
    },
    []
  );

  const runSync = useCallback(
    async (silent = false) => {
      setIsSyncing(true);
      try {
        const res = await flushSyncQueue({ pullAfterPush: false });
        if (res.error) {
          if (!silent) showToast(`Sync error: ${res.error}`, 'error');
        } else if (res.skippedReason === 'offline') {
          if (!silent) showToast('Offline — changes stay safely queued locally', 'info');
        } else if (res.skippedReason === 'unconfigured') {
          if (!silent) showToast('Configure Apps Script URL in Settings to sync', 'info');
        } else if (!silent) {
          showToast(
            res.pushedCount > 0
              ? `Synced ${res.pushedCount} change${res.pushedCount === 1 ? '' : 's'} to Google Sheets`
              : 'Already up to date with Google Sheets',
            'success'
          );
        }
      } finally {
        setIsSyncing(false);
      }
    },
    [showToast]
  );

  const handlePullFromSheet = useCallback(async () => {
    const settings = loadSyncSettings();
    if (!isSyncConfigured(settings)) {
      setActiveTab('settings');
      showToast('Enter your Apps Script URL and API Secret in Settings first', 'info');
      return;
    }
    setIsSyncing(true);
    try {
      await pullFromSheet();
      showToast('Pulled latest snapshot from Google Sheet', 'success');
    } catch (err) {
      showToast(
        `Pull failed: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    } finally {
      setIsSyncing(false);
    }
  }, [showToast]);

  useEffect(() => {
    void ensureConfigSeeded().then(() => {
      if (navigator.onLine) {
        void runSync(true);
      }
    });

    const handleOnline = () => {
      void runSync(true);
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [runSync]);

  const mealCardNames = useMemo(
    () => getMealCardAccountNames(data.accounts),
    [data.accounts]
  );

  const toggleWhatIf = (id: string) => {
    setWhatIfCanceledIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const openSetupWizard = useCallback((wipeExisting: boolean) => {
    setSetupWipeDefault(wipeExisting);
    setSetupWizardOpen(true);
  }, []);

  const notifyAndSync = useCallback(
    (text: string, tone?: 'success' | 'error' | 'info') => {
      showToast(text, tone);
      if (navigator.onLine) void runSync(true);
    },
    [showToast, runSync]
  );

  const handleLogMissingExpense = useCallback((accountName: string, amount: number) => {
    setLogPrefill({
      amount: Math.round(amount * 100) / 100,
      paymentMethod: accountName,
      note: 'Unaccounted expense from balance check',
      key: Date.now(),
    });
    setActiveTab('log');
  }, []);

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100">
      {/* Desktop Left Sidebar */}
      <SidebarNav
        activeTab={activeTab}
        onChange={setActiveTab}
        cycle={data.cycle}
        isOnline={data.isOnline}
        isSyncing={isSyncing}
        pendingCount={data.pendingSyncCount}
        onSyncNow={() => void runSync(false)}
        theme={theme}
        onToggleTheme={toggleTheme}
        whatIfCount={whatIfCanceledIds.size}
        onClearWhatIf={() => setWhatIfCanceledIds(new Set())}
      />

      {/* Mobile Top Sticky Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-lg dark:border-slate-800/80 dark:bg-slate-950/90 lg:hidden">
        <div className="mx-auto flex max-w-lg items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500 text-base font-black text-slate-950 shadow-sm shadow-emerald-500/20">
              ₺
            </div>
            <div>
              <h1 className="text-base font-extrabold leading-tight tracking-tight text-slate-900 dark:text-white">
                {TAB_META[activeTab].title}
              </h1>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Budget OS
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <GlobalPrivacyToggle privacy={privacy} compact />
            <SyncBadge
              isOnline={data.isOnline}
              isSyncing={isSyncing}
              pendingCount={data.pendingSyncCount}
              onSyncNow={() => void runSync(false)}
              onOpenSettings={() => setActiveTab('settings')}
            />
            <button
              type="button"
              onClick={toggleTheme}
              className="rounded-full border border-slate-200 bg-slate-100 p-1.5 text-slate-600 transition hover:bg-slate-200 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {whatIfCanceledIds.size > 0 && activeTab !== 'recurring' && (
          <div className="border-t border-amber-500/30 bg-amber-500/15 px-4 py-1.5">
            <div className="mx-auto flex max-w-lg items-center justify-between text-xs font-semibold text-amber-800 dark:text-amber-200">
              <span className="inline-flex items-center gap-1.5">
                <Scissors className="h-3.5 w-3.5" />
                What-If Cancel active ({whatIfCanceledIds.size} sub
                {whatIfCanceledIds.size === 1 ? '' : 's'})
              </span>
              <button
                type="button"
                onClick={() => setWhatIfCanceledIds(new Set())}
                className="underline"
              >
                Reset
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Main Content Area */}
      <div className="lg:pl-68">
        {/* Desktop Page Header */}
        <div className="hidden lg:sticky lg:top-0 lg:z-20 lg:block lg:border-b lg:border-slate-200/80 lg:bg-slate-50/85 lg:backdrop-blur-md dark:lg:border-slate-800/80 dark:lg:bg-slate-950/85">
          <div className="mx-auto flex max-w-6xl items-center justify-between px-8 py-4">
            <div>
              <h1 className="text-xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                {TAB_META[activeTab].title}
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {TAB_META[activeTab].subtitle}
              </p>
            </div>

            <div className="flex items-center gap-2.5">
              <GlobalPrivacyToggle privacy={privacy} />
              {activeTab !== 'log' && (
                <button
                  type="button"
                  onClick={() => setActiveTab('log')}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-sm font-bold text-slate-950 shadow-sm shadow-emerald-500/20 transition hover:bg-emerald-400 active:scale-95"
                >
                  <Plus className="h-4 w-4 stroke-[2.5]" />
                  Quick Log Expense
                </button>
              )}
            </div>
          </div>
        </div>

        <main className="mx-auto max-w-lg px-4 pb-28 pt-4 lg:max-w-6xl lg:px-8 lg:pb-12 lg:pt-6">
          {activeTab === 'home' && (
            <HomePage
              cycle={data.cycle}
              safeToSpend={data.safeToSpend}
              unnecessaryMetrics={data.unnecessaryMetrics}
              pluxeeBalance={data.pluxeeAccountBalance}
              physicalCashBalance={data.physicalCashBalance}
              cashflowEvents={data.cashflowEvents}
              expenses={data.expenses}
              mealCardNames={mealCardNames}
              inflationReminder={data.inflationReminder}
              isEmptyDatabase={data.isEmptyDatabase}
              privacy={privacy}
              onOpenSetupWizard={openSetupWizard}
              onPullFromSheet={() => void handlePullFromSheet()}
              onOpenInflationLedger={() => {
                setActiveTab('wealth');
                window.setTimeout(() => {
                  document
                    .getElementById('inflation-ledger')
                    ?.scrollIntoView({ behavior: 'smooth' });
                }, 80);
              }}
              onOpenHistory={() => setHistoryOpen(true)}
              onOpenEod={() => setEodOpen(true)}
              onSelectReceipt={setSelectedReceipt}
              onQuickLogClick={() => setActiveTab('log')}
              onNotify={notifyAndSync}
            />
          )}

          {activeTab === 'log' && (
            <LogPage
              config={data.config}
              accounts={data.accounts}
              accountBalances={data.accountBalances}
              prefill={logPrefill}
              onOpenEod={() => setEodOpen(true)}
              onOpenHistory={() => setHistoryOpen(true)}
              onLogged={(message, undoId) => {
                showToast(
                  message,
                  'success',
                  undoId
                    ? () => {
                        void undoLoggedExpense(undoId).then(() => {
                          showToast('Undid last entry', 'info');
                        });
                      }
                    : undefined
                );
                if (navigator.onLine) {
                  void runSync(true);
                }
              }}
            />
          )}

          {activeTab === 'accounts' && (
            <AccountsPage
              accountBalances={data.accountBalances}
              income={data.income}
              portfolio={data.portfolio}
              privacy={privacy}
              onLogMissingExpense={handleLogMissingExpense}
              onOpenInvestments={() => setActiveTab('investments')}
              onNotify={notifyAndSync}
            />
          )}

          {activeTab === 'recurring' && (
            <RecurringPage
              recurringBreakdown={data.recurringBreakdown}
              accounts={data.accounts}
              savedContacts={data.config.saved_contacts ?? []}
              latestRate={data.latestRate}
              whatIfCanceledIds={whatIfCanceledIds}
              onToggleWhatIf={toggleWhatIf}
              onClearWhatIf={() => setWhatIfCanceledIds(new Set())}
              onNotify={notifyAndSync}
            />
          )}

          {activeTab === 'investments' && (
            <InvestmentsPage
              accounts={data.accounts}
              investments={data.investments}
              portfolio={data.portfolio}
              marketRates={data.marketRates}
              inflation={data.inflation}
              latestRate={data.latestRate}
              ziraatSpreadPct={data.config.ziraat_spread_pct}
              bankSpreads={data.config.bank_spreads ?? {}}
              bankMetalQuotes={data.config.bank_metal_quotes ?? {}}
              customAssets={data.config.custom_investment_assets ?? []}
              assetPrices={data.config.asset_prices ?? {}}
              todayIso={data.todayIso}
              privacy={privacy}
              onNotify={notifyAndSync}
            />
          )}

          {activeTab === 'wealth' && (
            <WealthPage
              netWorth={data.netWorth}
              portfolio={data.portfolio}
              taksit={data.taksitSummary}
              cardForecasts={data.cardForecasts}
              inflation={data.inflation}
              inflationReminder={data.inflationReminder}
              accounts={data.accounts}
              latestRate={data.latestRate}
              cycleMonth={data.cycle.cycleMonth}
              privacy={privacy}
              onOpenInvestments={() => setActiveTab('investments')}
              onNotify={notifyAndSync}
            />
          )}

          {activeTab === 'business' && (
            <BusinessPage
              businessPnL={data.businessPnL}
              accounts={data.activeAccounts}
              latestRate={data.latestRate}
              onNotify={notifyAndSync}
            />
          )}

          {activeTab === 'wishlist' && (
            <WishlistPage
              wishlistSummary={data.wishlistSummary}
              latestRate={data.latestRate}
              todayIso={data.todayIso}
              onNotify={notifyAndSync}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsPage
              config={data.config}
              goals={data.goals}
              accounts={data.accounts}
              cycleMonth={data.cycle.cycleMonth}
              pendingSyncCount={data.pendingSyncCount}
              lastSyncAt={data.lastSyncAt}
              theme={theme}
              onToggleTheme={toggleTheme}
              onSyncNow={() => runSync(false)}
              onOpenSetupWizard={openSetupWizard}
              onNotify={(text, tone) => showToast(text, tone)}
            />
          )}
        </main>
      </div>

      {/* Global V2 Modals & Drawers */}
      {setupWizardOpen && (
        <SetupWizard
          isOpen={setupWizardOpen}
          defaultWipeExisting={setupWipeDefault}
          onClose={() => setSetupWizardOpen(false)}
          onComplete={(summary) => {
            setSetupWizardOpen(false);
            setActiveTab('home');
            notifyAndSync(summary, 'success');
          }}
        />
      )}

      <ExpenseHistoryModal
        isOpen={historyOpen}
        expenses={data.expenses}
        accounts={data.accounts}
        onClose={() => setHistoryOpen(false)}
        onSelectReceipt={(exp) => setSelectedReceipt(exp)}
      />

      <EodCheckInModal
        isOpen={eodOpen}
        todayIso={data.todayIso}
        config={data.config}
        accounts={data.accounts}
        accountBalances={data.accountBalances}
        expenses={data.expenses}
        safeToSpend={data.safeToSpend}
        onClose={() => setEodOpen(false)}
        onNotify={notifyAndSync}
        onLogMissingDiscrepancy={handleLogMissingExpense}
      />

      <ReceiptDetailDrawer
        expense={selectedReceipt}
        onClose={() => setSelectedReceipt(null)}
        onDelete={async (exp) => {
          await deleteExpense(exp.id);
          notifyAndSync('Deleted entry', 'info');
        }}
      />

      <Toast toast={toast} onDismiss={() => setToast(null)} />
      <BottomNav activeTab={activeTab} onChange={setActiveTab} />
    </div>
  );
}
export default App;
