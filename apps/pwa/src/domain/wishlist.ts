import type { MarketRate, WishlistItem } from '@budget-os/shared';
import { convertToTry, DEFAULT_MARKET_RATE } from './currency';
import { addDaysIso, diffDaysInclusive } from './cycle';

export type WishlistTiming =
  | 'project_priority'
  | 'buy_now'
  | 'next_payday'
  | 'end_of_cycle'
  | 'cooldown_waitlist';

export interface EvaluatedWishlistItem {
  item: WishlistItem;
  priceTry: number;
  priorityScore: number; // max 15 for personal: (need*2) + want
  timing: WishlistTiming;
  timingLabel: string;
  timingDetail: string;
  cooldownActive: boolean;
  cooldownDaysLeft: number;
  monthsUntilAffordable: number | null;
}

export interface WishlistSummary {
  watching: EvaluatedWishlistItem[];
  bought: EvaluatedWishlistItem[];
  skipped: EvaluatedWishlistItem[];
  moneySavedByWalkingAwayTry: number;
  totalWatchingTry: number;
}

/**
 * Auto-set +48h (+2 days) cooldown for personal items with need_score <= 2 (Spec §3 Tab 9).
 */
export function computeDefaultCooldownUntil(
  scope: WishlistItem['scope'],
  needScore: number,
  todayIso: string
): string {
  if (scope === 'personal' && needScore <= 2) {
    return addDaysIso(todayIso, 2);
  }
  return '';
}

/**
 * Want-to-Buy Decision Logic (Spec §4.6):
 * - Business & need >= 4: Project Priority
 * - Personal: PriorityScore = (need * 2) + want (max 15)
 *   - need >= 4: Buy Now (if within RemainingSafeToSpend) or Next Payday (5th)
 *   - need 2–3: End-of-Cycle (buy only if under unnecessary_cap)
 *   - need === 1: 48h Cooldown + Waitlist (months until affordable from monthly surplus)
 */
export function evaluateWishlistItem(params: {
  item: WishlistItem;
  latestRate?: MarketRate;
  remainingSafeToSpend: number;
  remainingUnnecessaryCap: number;
  monthlySurplusTry: number;
  todayIso: string;
}): EvaluatedWishlistItem {
  const {
    item,
    latestRate = DEFAULT_MARKET_RATE,
    remainingSafeToSpend,
    remainingUnnecessaryCap,
    monthlySurplusTry,
    todayIso,
  } = params;

  const priceTry = convertToTry(item.price, item.currency, latestRate);
  const priorityScore = item.need_score * 2 + item.want_score;

  const cooldownActive = Boolean(
    item.cooldown_until && item.cooldown_until.slice(0, 10) > todayIso.slice(0, 10)
  );
  const cooldownDaysLeft = cooldownActive
    ? Math.max(1, diffDaysInclusive(todayIso, item.cooldown_until) - 1)
    : 0;

  let timing: WishlistTiming;
  let timingLabel: string;
  let timingDetail: string;
  let monthsUntilAffordable: number | null = null;

  if (item.scope === 'business' && item.need_score >= 4) {
    timing = 'project_priority';
    timingLabel = 'Project Priority';
    timingDetail = 'Buy once post-rent cash runway covers it';
  } else if (item.need_score >= 4) {
    if (priceTry <= remainingSafeToSpend) {
      timing = 'buy_now';
      timingLabel = 'Buy Now';
      timingDetail = 'Fits comfortably inside Remaining Safe-to-Spend';
    } else {
      timing = 'next_payday';
      timingLabel = 'Next Payday (5th)';
      timingDetail = 'High need — hold until next 5th-of-month salary';
    }
  } else if (item.need_score >= 2) {
    timing = 'end_of_cycle';
    timingLabel = 'End-of-Cycle';
    timingDetail =
      priceTry <= remainingUnnecessaryCap
        ? 'Eligible at cycle end if you stay under Unnecessary Cap'
        : 'Exceeds remaining Unnecessary Cap this cycle — wait';
  } else {
    timing = 'cooldown_waitlist';
    timingLabel = '48h Cooldown + Waitlist';
    if (monthlySurplusTry > 0) {
      monthsUntilAffordable = Math.max(1, Math.ceil(priceTry / monthlySurplusTry));
      timingDetail = `~${monthsUntilAffordable} mo of surplus without delaying ₺100k goal`;
    } else {
      timingDetail = 'Waitlist until monthly surplus grows';
    }
  }

  return {
    item,
    priceTry,
    priorityScore,
    timing,
    timingLabel,
    timingDetail,
    cooldownActive,
    cooldownDaysLeft,
    monthsUntilAffordable,
  };
}

export function calculateWishlistSummary(params: {
  items: WishlistItem[];
  latestRate?: MarketRate;
  remainingSafeToSpend: number;
  remainingUnnecessaryCap: number;
  monthlySurplusTry: number;
  todayIso: string;
}): WishlistSummary {
  const { items, ...rest } = params;
  const evaluated = items.map((item) => evaluateWishlistItem({ item, ...rest }));

  const watching = evaluated
    .filter((e) => e.item.status === 'watching')
    .sort((a, b) => {
      if (a.timing === 'project_priority' && b.timing !== 'project_priority') return -1;
      if (b.timing === 'project_priority' && a.timing !== 'project_priority') return 1;
      return b.priorityScore - a.priorityScore;
    });

  const bought = evaluated.filter((e) => e.item.status === 'bought');
  const skipped = evaluated.filter((e) => e.item.status === 'skipped');

  const moneySavedByWalkingAwayTry = skipped.reduce((sum, e) => sum + e.priceTry, 0);
  const totalWatchingTry = watching.reduce((sum, e) => sum + e.priceTry, 0);

  return {
    watching,
    bought,
    skipped,
    moneySavedByWalkingAwayTry,
    totalWatchingTry,
  };
}
