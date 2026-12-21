import { useState } from 'react';
import {
  Briefcase,
  Coins,
  Home,
  LayoutGrid,
  PlusCircle,
  Repeat,
  Settings,
  Sparkles,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';

export type NavTab =
  | 'home'
  | 'log'
  | 'accounts'
  | 'recurring'
  | 'investments'
  | 'wealth'
  | 'business'
  | 'wishlist'
  | 'settings';

interface BottomNavProps {
  activeTab: NavTab;
  onChange: (tab: NavTab) => void;
}

const MORE_TABS: Array<{ id: NavTab; label: string; desc: string; icon: typeof Repeat }> = [
  { id: 'investments', label: 'Investments', desc: 'Metals, stocks & accounts', icon: Coins },
  { id: 'recurring', label: 'Recurring', desc: 'Rent & What-If Cancel', icon: Repeat },
  { id: 'business', label: 'Side-Business', desc: 'Isolated project P&L', icon: Briefcase },
  { id: 'wishlist', label: 'Wishlist', desc: 'Want-to-Buy engine', icon: Sparkles },
  { id: 'settings', label: 'Settings', desc: 'Sync & AI privacy', icon: Settings },
];

export function BottomNav({ activeTab, onChange }: BottomNavProps) {
  const [moreOpen, setMoreOpen] = useState(false);

  const isMoreActive = MORE_TABS.some((t) => t.id === activeTab);

  const selectTab = (tab: NavTab) => {
    setMoreOpen(false);
    onChange(tab);
  };

  return (
    <>
      {/* Mobile Bottom Nav */}
      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-slate-200/80 bg-white/95 backdrop-blur-lg dark:border-slate-800/90 dark:bg-slate-950/95 lg:hidden">
        <div className="mx-auto grid max-w-lg grid-cols-5 items-center px-2 pt-1.5">
          <button
            type="button"
            onClick={() => selectTab('home')}
            className={`flex flex-col items-center justify-center gap-1 rounded-xl py-2 transition active:scale-95 ${
              activeTab === 'home'
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Home className="h-5 w-5" />
            <span className="text-[10px] font-semibold">Home</span>
          </button>

          <button
            type="button"
            onClick={() => selectTab('wealth')}
            className={`flex flex-col items-center justify-center gap-1 rounded-xl py-2 transition active:scale-95 ${
              activeTab === 'wealth'
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <TrendingUp className="h-5 w-5" />
            <span className="text-[10px] font-semibold">Wealth</span>
          </button>

          <button
            type="button"
            onClick={() => selectTab('log')}
            className="flex flex-col items-center justify-center gap-0.5 py-1 transition active:scale-95"
          >
            <span
              className={`flex h-11 w-11 items-center justify-center rounded-2xl shadow-lg transition ${
                activeTab === 'log'
                  ? 'bg-emerald-500 text-slate-950 shadow-emerald-500/30'
                  : 'bg-emerald-500/90 text-slate-950 hover:bg-emerald-400 shadow-emerald-500/20'
              }`}
            >
              <PlusCircle className="h-6 w-6 stroke-[2.2]" />
            </span>
            <span
              className={`text-[10px] font-semibold ${
                activeTab === 'log'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Fast Log
            </span>
          </button>

          <button
            type="button"
            onClick={() => selectTab('accounts')}
            className={`flex flex-col items-center justify-center gap-1 rounded-xl py-2 transition active:scale-95 ${
              activeTab === 'accounts'
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Wallet className="h-5 w-5" />
            <span className="text-[10px] font-semibold">Accounts</span>
          </button>

          <button
            type="button"
            onClick={() => setMoreOpen((v) => !v)}
            className={`flex flex-col items-center justify-center gap-1 rounded-xl py-2 transition active:scale-95 ${
              isMoreActive || moreOpen
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <LayoutGrid className="h-5 w-5" />
            <span className="text-[10px] font-semibold">More</span>
          </button>
        </div>
      </nav>

      {/* Mobile "More" Drawer (rendered above BottomNav) */}
      {moreOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs lg:hidden"
          onClick={() => setMoreOpen(false)}
        >
          <div
            className="fixed inset-x-3 bottom-[calc(5.75rem+env(safe-area-inset-bottom))] mx-auto max-w-lg rounded-3xl border border-slate-200 bg-white p-4 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                More Modules
              </span>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Close menu"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {MORE_TABS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectTab(item.id)}
                    className={`flex items-center gap-3 rounded-2xl border p-3 text-left transition active:scale-95 ${
                      active
                        ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200'
                    }`}
                  >
                    <Icon className="h-5 w-5 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold">{item.label}</p>
                      <p className="truncate text-[10px] opacity-75">{item.desc}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
