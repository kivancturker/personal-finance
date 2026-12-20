import { useCallback, useState } from 'react';

export interface PrivacyMaskState {
  globalRevealed: boolean;
  isRevealed: (key: string) => boolean;
  toggleGlobal: () => void;
  toggleItem: (key: string) => void;
  hideAll: () => void;
}

/**
 * Frontend Privacy Censoring state (Spec §9.2).
 * Always starts hidden (`globalRevealed = false`) on every page load so sensitive
 * balances, salary, meal allowance, and net worth are never exposed in public.
 */
export function usePrivacyMask(): PrivacyMaskState {
  const [globalRevealed, setGlobalRevealed] = useState(false);
  const [revealedKeys, setRevealedKeys] = useState<Set<string>>(() => new Set());

  const isRevealed = useCallback(
    (key: string) => globalRevealed || revealedKeys.has(key),
    [globalRevealed, revealedKeys]
  );

  const toggleGlobal = useCallback(() => {
    setGlobalRevealed((prev) => {
      if (prev) {
        setRevealedKeys(new Set());
        return false;
      }
      return true;
    });
  }, []);

  const toggleItem = useCallback(
    (key: string) => {
      if (globalRevealed) {
        // When globally revealed, clicking a single item hides all except others or simply hides globally
        setGlobalRevealed(false);
        setRevealedKeys(new Set());
        return;
      }
      setRevealedKeys((prev) => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      });
    },
    [globalRevealed]
  );

  const hideAll = useCallback(() => {
    setGlobalRevealed(false);
    setRevealedKeys(new Set());
  }, []);

  return {
    globalRevealed,
    isRevealed,
    toggleGlobal,
    toggleItem,
    hideAll,
  };
}
