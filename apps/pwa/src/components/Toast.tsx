import { RotateCcw, X } from 'lucide-react';

export interface ToastMessage {
  id: string;
  text: string;
  tone?: 'success' | 'error' | 'info';
  onUndo?: () => void;
}

interface ToastProps {
  toast: ToastMessage | null;
  onDismiss: () => void;
}

export function Toast({ toast, onDismiss }: ToastProps) {
  if (!toast) return null;

  const toneStyle =
    toast.tone === 'error'
      ? 'border-rose-500/40 bg-rose-950/95 text-rose-100'
      : toast.tone === 'info'
        ? 'border-sky-500/40 bg-slate-900/95 text-slate-100'
        : 'border-emerald-500/40 bg-slate-900/95 text-slate-100';

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex justify-center px-4 lg:inset-x-auto lg:bottom-6 lg:right-6 lg:px-0">
      <div
        className={`pointer-events-auto flex w-full max-w-md items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-sm shadow-xl backdrop-blur lg:w-auto lg:min-w-[320px] ${toneStyle}`}
      >
        <span className="font-medium">{toast.text}</span>
        <div className="flex items-center gap-2">
          {toast.onUndo && (
            <button
              type="button"
              onClick={() => {
                toast.onUndo?.();
                onDismiss();
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-white/25"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Undo
            </button>
          )}
          <button
            type="button"
            onClick={onDismiss}
            className="rounded-lg p-1 text-white/70 hover:bg-white/10 hover:text-white"
            aria-label="Dismiss"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
