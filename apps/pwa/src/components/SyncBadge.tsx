import { Cloud, CloudOff, RefreshCw, CheckCircle2 } from 'lucide-react';
import { isSyncConfigured } from '../api/client';

interface SyncBadgeProps {
  isOnline: boolean;
  isSyncing: boolean;
  pendingCount: number;
  onSyncNow: () => void;
  onOpenSettings: () => void;
}

export function SyncBadge({
  isOnline,
  isSyncing,
  pendingCount,
  onSyncNow,
  onOpenSettings,
}: SyncBadgeProps) {
  const configured = isSyncConfigured();

  if (!isOnline) {
    return (
      <button
        type="button"
        onClick={onSyncNow}
        className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-600 dark:text-amber-300"
        title="Offline — changes queued locally in IndexedDB"
      >
        <CloudOff className="h-3.5 w-3.5" />
        <span>Offline</span>
        {pendingCount > 0 && (
          <span className="rounded-full bg-amber-500 px-1.5 py-0.2 text-[10px] font-bold text-slate-950">
            {pendingCount}
          </span>
        )}
      </button>
    );
  }

  if (!configured) {
    return (
      <button
        type="button"
        onClick={onOpenSettings}
        className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600 transition hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-800"
        title="Local-only mode. Tap to connect Google Sheets."
      >
        <Cloud className="h-3.5 w-3.5 text-slate-400" />
        <span>Local</span>
        {pendingCount > 0 && (
          <span className="rounded-full bg-slate-400/30 px-1.5 text-[10px] font-semibold">
            {pendingCount}
          </span>
        )}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onSyncNow}
      disabled={isSyncing}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition active:scale-95 ${
        pendingCount > 0
          ? 'border-sky-500/40 bg-sky-500/15 text-sky-700 dark:text-sky-300'
          : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
      }`}
      title="Tap to sync with Google Sheets"
    >
      {isSyncing ? (
        <RefreshCw className="h-3.5 w-3.5 animate-spin" />
      ) : pendingCount > 0 ? (
        <RefreshCw className="h-3.5 w-3.5" />
      ) : (
        <CheckCircle2 className="h-3.5 w-3.5" />
      )}
      <span>{isSyncing ? 'Syncing' : pendingCount > 0 ? 'Sync Now' : 'Synced'}</span>
      {pendingCount > 0 && (
        <span className="rounded-full bg-sky-500 px-1.5 text-[10px] font-bold text-slate-950">
          {pendingCount}
        </span>
      )}
    </button>
  );
}
