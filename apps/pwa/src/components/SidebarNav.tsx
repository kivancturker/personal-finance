import {
  Briefcase,
  CalendarDays,
  Coins,
  Home,
  Moon,
  PlusCircle,
  Repeat,
  Scissors,
  Settings,
  Sparkles,
  Sun,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type { PaydayCycle } from '../domain';
import type { ThemeMode } from '../hooks/useTheme';
import type { NavTab } from './BottomNav';
import { SyncBadge } from './SyncBadge';

interface SidebarNavProps {
  activeTab: NavTab;
  onChange: (tab: NavTab) => void;
  cycle: PaydayCycle;
  isOnline: boolean;
  isSyncing: boolean;
  pendingCount: number;
  onSyncNow: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  whatIfCount: number;
  onClearWhatIf: () => void;
}

interface NavItem {
  id: NavTab;
  label: string;
  description: string;
  icon: typeof Home;
  accent?: boolean;
}

const DAILY_ITEMS: NavItem[] = [
  { id: 'home', label: 'Dashboard', description: 'Limits, Pluxee & cashflow', icon: Home },
  { id: 'log', label: 'Fast Log', description: 'Presets & expenses', icon: PlusCircle, accent: true },
  { id: 'accounts', label: 'Accounts', description: 'Ziraat, Pluxee & 1-tap sync', icon: Wallet },
  { id: 'recurring', label: 'Recurring', description: 'Rent & What-If Cancel', icon: Repeat },
];

const WEALTH_ITEMS: NavItem[] = [
  { id: 'investments', label: 'Investments', description: 'Accounts, metals & stocks', icon: Coins },
  { id: 'wealth', label: 'Wealth & Taksit', description: '₺100k goal, cards & BNPL', icon: TrendingUp },
  { id: 'business', label: 'Side-Business', description: 'Isolated venture P&L', icon: Briefcase },
  { id: 'wishlist', label: 'Want-to-Buy', description: 'Need/Want & cooldowns', icon: Sparkles },
  { id: 'settings', label: 'Settings', description: 'Sheets sync & AI privacy', icon: Settings },
];

export function SidebarNav({
  activeTab,
  onChange,
  cycle,
  isOnline,
  isSyncing,
  pendingCount,
  onSyncNow,
  theme,
  onToggleTheme,
  whatIfCount,
  onClearWhatIf,
}: SidebarNavProps) {
  const renderNavButton = (item: NavItem) => {
    const Icon = item.icon;
    const isActive = activeTab === item.id;

    return (
      <button
        key={item.id}
        type="button"
        onClick={() => onChange(item.id)}
        className={`group flex w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-left transition ${
          isActive
            ? item.accent
              ? 'bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/20'
              : 'bg-slate-900 text-white shadow-sm dark:bg-slate-800 dark:text-white'
            : item.accent
              ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-900 dark:hover:text-slate-100'
        }`}
      >
        <Icon
          className={`h-5 w-5 shrink-0 ${
            isActive
              ? item.accent
                ? 'text-slate-950'
                : 'text-emerald-400'
              : item.accent
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-slate-400 group-hover:text-slate-600 dark:group-hover:text-slate-200'
          }`}
        />
        <div className="min-w-0">
          <p className="text-sm font-bold leading-tight">{item.label}</p>
          <p
            className={`truncate text-[11px] ${
              isActive
                ? item.accent
                  ? 'text-slate-900/75'
                  : 'text-slate-300'
                : 'text-slate-400 dark:text-slate-500'
            }`}
          >
            {item.description}
          </p>
        </div>
      </button>
    );
  };

  return (
    <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-68 lg:flex-col lg:border-r lg:border-slate-200/80 lg:bg-white dark:lg:border-slate-800/80 dark:lg:bg-slate-950">
      {/* Brand */}
      <div className="flex items-center justify-between border-b border-slate-200/80 px-5 py-5 dark:border-slate-800/80">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-500 text-xl font-black text-slate-950 shadow-md shadow-emerald-500/20">
            ₺
          </div>
          <div>
            <p className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white">
              Budget OS
            </p>
            <p className="text-[11px] font-semibold text-slate-400">
              Wealth &amp; Budget OS
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onToggleTheme}
          className="rounded-xl border border-slate-200 bg-slate-50 p-2 text-slate-600 transition hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          aria-label="Toggle theme"
          title="Switch theme"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
      </div>

      {/* Payday Cycle Compact Card */}
      <div className="px-4 pt-4">
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900/70">
          <div className="flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 font-bold text-slate-700 dark:text-slate-200">
              <CalendarDays className="h-3.5 w-3.5 text-emerald-500" />
              {cycle.label}
            </span>
            <span className="tabular-nums text-[11px] font-semibold text-slate-500">
              {cycle.daysLeft}d left
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all"
              style={{ width: `${cycle.progressPct}%` }}
            />
          </div>
          <p className="tabular-nums mt-1.5 text-[10px] text-slate-500 dark:text-slate-400">
            Day {cycle.elapsedDays} of {cycle.totalDays} · Payday Cycle
          </p>
        </div>
      </div>

      {/* Grouped Navigation Links */}
      <nav className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
        <div className="space-y-1">
          <p className="px-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Daily Control
          </p>
          {DAILY_ITEMS.map(renderNavButton)}
        </div>

        <div className="space-y-1">
          <p className="px-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Wealth &amp; Ventures
          </p>
          {WEALTH_ITEMS.map(renderNavButton)}
        </div>
      </nav>

      {/* Active What-If Banner in Sidebar */}
      {whatIfCount > 0 && (
        <div className="px-4 pb-3">
          <div className="flex items-center justify-between rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-800 dark:text-amber-200">
            <span className="inline-flex items-center gap-1.5">
              <Scissors className="h-3.5 w-3.5" />
              What-If ({whatIfCount})
            </span>
            <button type="button" onClick={onClearWhatIf} className="underline">
              Reset
            </button>
          </div>
        </div>
      )}

      {/* Sync Footer */}
      <div className="border-t border-slate-200/80 p-4 dark:border-slate-800/80">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-500">Sync Status</span>
          <SyncBadge
            isOnline={isOnline}
            isSyncing={isSyncing}
            pendingCount={pendingCount}
            onSyncNow={onSyncNow}
            onOpenSettings={() => onChange('settings')}
          />
        </div>
      </div>
    </aside>
  );
}
