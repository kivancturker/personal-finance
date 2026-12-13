import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Moon, Plus, Scissors, Sun } from 'lucide-react';
import { BottomNav, type NavTab } from './components/BottomNav';
import { SetupWizard } from './components/SetupWizard';
import { SidebarNav } from './components/SidebarNav';
import { SyncBadge } from './components/SyncBadge';
import { Toast, type ToastMessage } from './components/Toast';
import { seedInitialDemoDataIfEmpty } from './db/seed';
import { flushSyncQueue } from './db/sync';
import { getMealCardAccountNames } from './domain';
import { useBudgetData } from './hooks/useBudgetData';
import { useTheme } from './hooks/useTheme';
import { AccountsPage } from './pages/AccountsPage';
import { BusinessPage } from './pages/BusinessPage';
import { HomePage } from './pages/HomePage';
import { LogPage, undoLoggedExpense } from './pages/LogPage';
import { RecurringPage } from './pages/RecurringPage';
import { SettingsPage } from './pages/SettingsPage';
import { WealthPage } from './pages/WealthPage';
import { WishlistPage } from './pages/WishlistPage';

const TAB_META: Record<NavTab, { title: string; subtitle: string }> = {
  home: {
    title: 'Daily Control Dashboard',
    subtitle: 'Safe-to-Spend pacing, Pluxee efficiency & upcoming cashflow',
  },
  log: {
    title: 'Fast Log',
    subtitle: '1-tap routine presets, habit triggers & card transfers',
  },
  accounts: {
    title: 'Accounts & Income',
    subtitle: 'Ziraat wallets, Pluxee meal card & 1-Tap Balance Sync',
  },
  recurring: {
    title: 'Recurring & Subscriptions',
    subtitle: 'Rent, fixed bills & What-If Cancel simulator',
  },
  wealth: {
    title: 'Wealth, Taksit & Investments',
    subtitle: '₺40k → ₺100k milestone, Ziraat spread P&L & card statement forecast',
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

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [whatIfCanceledIds, setWhatIfCanceledIds] = useState<Set<string>>(() => new Set());
  const [setupWizardOpen, setSetupWizardOpen] = useState(false);
  const [setupWipeDefault, setSetupWipeDefault] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const { theme, toggleTheme } = useTheme();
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

  useEffect(() => {
    void seedInitialDemoDataIfEmpty().then(() => {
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

          <div className="flex items-center gap-2">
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

        <main className="mx-auto max-w-lg px-4 pb-28 pt-4 lg:max-w-6xl lg:px-8 lg:pb-12 lg:pt-6">
          {activeTab === 'home' && (
            <HomePage
              cycle={data.cycle}
              safeToSpend={data.safeToSpend}
              unnecessaryMetrics={data.unnecessaryMetrics}
              pluxeeBalance={data.pluxeeAccountBalance}
              cashflowEvents={data.cashflowEvents}
              expenses={data.expenses}
              mealCardNames={mealCardNames}
              inflationReminder={data.inflationReminder}
              isDemoData={data.isDemoData}
              isEmptyDatabase={data.isEmptyDatabase}
              onOpenSetupWizard={openSetupWizard}
              onOpenInflationLedger={() => {
                setActiveTab('wealth');
                window.setTimeout(() => {
                  document
                    .getElementById('inflation-ledger')
                    ?.scrollIntoView({ behavior: 'smooth' });
                }, 80);
              }}
              onQuickLogClick={() => setActiveTab('log')}
              onNotify={notifyAndSync}
            />
          )}

          {activeTab === 'log' && (
            <LogPage
              config={data.config}
              accounts={data.accounts}
              accountBalances={data.accountBalances}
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
              onNotify={notifyAndSync}
            />
          )}

          {activeTab === 'recurring' && (
            <RecurringPage
              recurringBreakdown={data.recurringBreakdown}
              accounts={data.accounts}
              latestRate={data.latestRate}
              whatIfCanceledIds={whatIfCanceledIds}
              onToggleWhatIf={toggleWhatIf}
              onClearWhatIf={() => setWhatIfCanceledIds(new Set())}
              onNotify={notifyAndSync}
            />
          )}

          {activeTab === 'wealth' && (
            <WealthPage
              netWorth={data.netWorth}
              portfolio={data.portfolio}
              taksit={data.taksitSummary}
              cardForecasts={data.cardForecasts}
              investments={data.investments}
              inflation={data.inflation}
              inflationReminder={data.inflationReminder}
              accounts={data.accounts}
              latestRate={data.latestRate}
              ziraatSpreadPct={data.config.ziraat_spread_pct}
              cycleMonth={data.cycle.cycleMonth}
              todayIso={data.todayIso}
              onNotify={notifyAndSync}
            />
          )}

          {activeTab === 'business' && (
            <BusinessPage
              businessPnL={data.businessPnL}
              accounts={data.accounts}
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

      <Toast toast={toast} onDismiss={() => setToast(null)} />
      <BottomNav activeTab={activeTab} onChange={setActiveTab} />
    </div>
  );
}
export default App;
