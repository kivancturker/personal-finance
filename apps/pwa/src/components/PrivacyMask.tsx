import { Eye, EyeOff, Sparkles } from 'lucide-react';
import type { ProvenanceActor } from '@budget-os/shared';
import type { PrivacyMaskState } from '../hooks/usePrivacyMask';

interface MaskedAmountProps {
  value: string;
  maskKey: string;
  privacy: PrivacyMaskState;
  placeholder?: string;
  showToggle?: boolean;
  className?: string;
}

export function MaskedAmount({
  value,
  maskKey,
  privacy,
  placeholder = '•••••• ₺',
  showToggle = true,
  className = '',
}: MaskedAmountProps) {
  const revealed = privacy.isRevealed(maskKey);

  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`}>
      <span>{revealed ? value : placeholder}</span>
      {showToggle && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            privacy.toggleItem(maskKey);
          }}
          className="rounded-md p-0.5 text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          aria-label={revealed ? 'Hide amount' : 'Reveal amount'}
          title={revealed ? 'Hide amount' : 'Reveal this amount'}
        >
          {revealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
        </button>
      )}
    </span>
  );
}

interface GlobalPrivacyToggleProps {
  privacy: PrivacyMaskState;
  compact?: boolean;
}

export function GlobalPrivacyToggle({ privacy, compact = false }: GlobalPrivacyToggleProps) {
  return (
    <button
      type="button"
      onClick={privacy.toggleGlobal}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-xs font-bold transition ${
        privacy.globalRevealed
          ? 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300'
          : 'border-slate-200 bg-slate-100 text-slate-600 hover:bg-slate-200 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
      }`}
      aria-label={privacy.globalRevealed ? 'Hide all sensitive balances' : 'Reveal all sensitive balances'}
      title={privacy.globalRevealed ? 'Hide all sensitive values' : 'Reveal all sensitive values'}
    >
      {privacy.globalRevealed ? (
        <EyeOff className="h-3.5 w-3.5 shrink-0" />
      ) : (
        <Eye className="h-3.5 w-3.5 shrink-0" />
      )}
      {!compact && <span>{privacy.globalRevealed ? 'Hide All' : 'Reveal All'}</span>}
    </button>
  );
}

interface ProvenanceBadgeProps {
  createdBy?: ProvenanceActor;
  updatedBy?: ProvenanceActor;
  sourceNote?: string;
}

/**
 * Displays a subtle `AI` badge on AI-created or AI-updated records (Spec §9.10).
 */
export function ProvenanceBadge({ createdBy, updatedBy, sourceNote }: ProvenanceBadgeProps) {
  const actor = updatedBy ?? createdBy;
  if (actor !== 'ai') return null;

  return (
    <span
      className="inline-flex items-center gap-0.5 rounded-md border border-indigo-500/30 bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300"
      title={sourceNote ? `Updated by AI: ${sourceNote}` : 'Created or updated by AI via MCP'}
    >
      <Sparkles className="h-2.5 w-2.5" />
      AI
    </span>
  );
}
