import { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Footprints,
  Plus,
  ShoppingBag,
  Sparkles,
  Trash2,
  Undo2,
} from 'lucide-react';
import type {
  Currency,
  MarketRate,
  WishlistItem,
  WishlistScope,
  WishlistStatus,
} from '@budget-os/shared';
import { deleteWishlistItem, saveWishlistItem } from '../db/sync';
import {
  computeDefaultCooldownUntil,
  convertToTry,
  formatCurrency,
  formatTry,
  type EvaluatedWishlistItem,
  type WishlistSummary,
  type WishlistTiming,
} from '../domain';

interface WishlistPageProps {
  wishlistSummary: WishlistSummary;
  latestRate: MarketRate;
  todayIso: string;
  onNotify: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

function timingBadgeStyle(timing: WishlistTiming): string {
  switch (timing) {
    case 'project_priority':
      return 'border-sky-500/40 bg-sky-500/15 text-sky-700 dark:text-sky-300';
    case 'buy_now':
      return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300';
    case 'next_payday':
      return 'border-teal-500/40 bg-teal-500/15 text-teal-700 dark:text-teal-300';
    case 'end_of_cycle':
      return 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300';
    case 'cooldown_waitlist':
      return 'border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300';
  }
}

export function WishlistPage({
  wishlistSummary,
  latestRate,
  todayIso,
  onNotify,
}: WishlistPageProps) {
  const [itemName, setItemName] = useState('');
  const [price, setPrice] = useState('');
  const [currency, setCurrency] = useState<Currency>('TRY');
  const [scope, setScope] = useState<WishlistScope>('personal');
  const [needScore, setNeedScore] = useState(2);
  const [wantScore, setWantScore] = useState(4);
  const [whyReason, setWhyReason] = useState('');
  const [filterTab, setFilterTab] = useState<WishlistStatus>('watching');

  const parsedPrice = parseFloat(price.replace(',', '.')) || 0;
  const previewTry = convertToTry(parsedPrice, currency, latestRate);
  const previewScore = needScore * 2 + wantScore;

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemName.trim() || parsedPrice <= 0) return;

    const cooldownUntil = computeDefaultCooldownUntil(scope, needScore, todayIso);
    await saveWishlistItem({
      item_name: itemName.trim(),
      price: parsedPrice,
      currency,
      scope,
      need_score: needScore,
      want_score: wantScore,
      why_reason: whyReason.trim(),
      cooldown_until: cooldownUntil,
      status: 'watching',
      is_private: false,
    });

    setItemName('');
    setPrice('');
    setWhyReason('');
    onNotify(
      cooldownUntil
        ? `Added "${itemName.trim()}" with 48h cooldown`
        : `Added "${itemName.trim()}" to Wishlist`,
      'success'
    );
  };

  const updateStatus = async (item: WishlistItem, status: WishlistStatus) => {
    await saveWishlistItem({ ...item, status });
    if (status === 'skipped') {
      const savedTry = convertToTry(item.price, item.currency, latestRate);
      onNotify(
        `Walked away! +${formatTry(Math.round(savedTry))} added to Money Saved`,
        'success'
      );
    } else if (status === 'bought') {
      onNotify(`Marked "${item.item_name}" as bought`, 'info');
    } else {
      onNotify(`Moved "${item.item_name}" back to watching`, 'info');
    }
  };

  const updateScores = async (
    item: WishlistItem,
    nextNeed: number,
    nextWant: number
  ) => {
    await saveWishlistItem({
      ...item,
      need_score: nextNeed,
      want_score: nextWant,
    });
  };

  const displayedList: EvaluatedWishlistItem[] =
    filterTab === 'watching'
      ? wishlistSummary.watching
      : filterTab === 'skipped'
        ? wishlistSummary.skipped
        : wishlistSummary.bought;

  return (
    <div className="space-y-4 lg:space-y-6">
      {/* Top KPI Banner: Money Saved by Walking Away */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:gap-4">
        <div className="rounded-2xl border border-emerald-500/30 bg-gradient-to-br from-emerald-500/15 via-emerald-500/5 to-transparent p-4 sm:col-span-2 lg:p-5">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
            <Footprints className="h-4 w-4" />
            <span>Money Saved by Walking Away</span>
          </div>
          <p className="tabular-nums mt-1 text-3xl font-extrabold text-emerald-700 dark:text-emerald-300">
            {formatTry(Math.round(wishlistSummary.moneySavedByWalkingAwayTry))}
          </p>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
            {wishlistSummary.skipped.length} impulse item
            {wishlistSummary.skipped.length === 1 ? '' : 's'} skipped toward your ₺100k goal
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/80 lg:p-5">
          <p className="text-[11px] font-bold uppercase text-slate-500">Active Wishlist</p>
          <p className="tabular-nums mt-1 text-2xl font-extrabold text-slate-900 dark:text-white">
            {formatTry(Math.round(wishlistSummary.totalWatchingTry))}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {wishlistSummary.watching.length} watching · {wishlistSummary.bought.length} bought
          </p>
        </div>
      </section>

      {/* Desktop 12-Col Split: Decision Engine Form (5) + Items List (7) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start lg:gap-6">
        {/* Add Wishlist Item Form with 1-5 Need/Want Sliders */}
        <form
          onSubmit={handleAdd}
          className="space-y-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900/80 lg:col-span-5"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-amber-500" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Evaluate a Purchase
              </h2>
            </div>
            <span className="tabular-nums rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-extrabold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              Score {previewScore}/15
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-950">
            <button
              type="button"
              onClick={() => setScope('personal')}
              className={`rounded-xl py-1.5 text-xs font-bold transition ${
                scope === 'personal'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                  : 'text-slate-500'
              }`}
            >
              Personal
            </button>
            <button
              type="button"
              onClick={() => setScope('business')}
              className={`rounded-xl py-1.5 text-xs font-bold transition ${
                scope === 'business'
                  ? 'bg-sky-500 text-slate-950 shadow-sm'
                  : 'text-slate-500'
              }`}
            >
              Side-Business
            </button>
          </div>

          <input
            type="text"
            placeholder="Item name (e.g. Mechanical Keyboard, Steam Fee)"
            value={itemName}
            onChange={(e) => setItemName(e.target.value)}
            required
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold dark:border-slate-800 dark:bg-slate-950"
          />

          <div className="grid grid-cols-3 gap-2">
            <input
              type="number"
              step="0.01"
              placeholder="Price"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              required
              className="tabular-nums col-span-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold dark:border-slate-800 dark:bg-slate-950"
            />
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value as Currency)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-sm font-bold dark:border-slate-800 dark:bg-slate-950"
            >
              <option value="TRY">TRY ₺</option>
              <option value="USD">USD $</option>
              <option value="EUR">EUR €</option>
            </select>
          </div>

          {parsedPrice > 0 && currency !== 'TRY' && (
            <p className="tabular-nums text-xs font-semibold text-sky-600 dark:text-sky-400">
              ≈ {formatTry(Math.round(previewTry))} at current FX rate
            </p>
          )}

          {/* Need & Want 1-5 Sliders */}
          <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950">
            <div>
              <div className="flex justify-between text-xs font-bold">
                <span>Need Score (×2 weight)</span>
                <span className="tabular-nums text-emerald-500">{needScore} / 5</span>
              </div>
              <input
                type="range"
                min="1"
                max="5"
                value={needScore}
                onChange={(e) => setNeedScore(Number(e.target.value))}
                className="mt-1.5 w-full accent-emerald-500"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs font-bold">
                <span>Want Score</span>
                <span className="tabular-nums text-amber-500">{wantScore} / 5</span>
              </div>
              <input
                type="range"
                min="1"
                max="5"
                value={wantScore}
                onChange={(e) => setWantScore(Number(e.target.value))}
                className="mt-1.5 w-full accent-amber-500"
              />
            </div>

            {scope === 'personal' && needScore <= 2 && (
              <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-rose-500">
                <Clock className="h-3.5 w-3.5" />
                Auto-applies 48h cooldown before buying
              </p>
            )}
          </div>

          <input
            type="text"
            placeholder="Why do I want/need this?"
            value={whyReason}
            onChange={(e) => setWhyReason(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950"
          />

          <button
            type="submit"
            disabled={parsedPrice <= 0 || !itemName.trim()}
            className="flex w-full items-center justify-center gap-1.5 rounded-2xl bg-emerald-500 py-3 text-sm font-extrabold text-slate-950 shadow-sm transition hover:bg-emerald-400 disabled:opacity-40"
          >
            <Plus className="h-4 w-4 stroke-[2.5]" />
            Add to Decision Engine
          </button>
        </form>

        {/* Right Column: Filterable Wishlist Cards */}
        <section className="space-y-3 lg:col-span-7">
          <div className="flex items-center justify-between">
            <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 text-xs font-bold dark:border-slate-800 dark:bg-slate-900">
              {(['watching', 'skipped', 'bought'] as WishlistStatus[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setFilterTab(st)}
                  className={`rounded-lg px-3 py-1.5 capitalize transition ${
                    filterTab === st
                      ? 'bg-slate-900 text-white dark:bg-slate-800'
                      : 'text-slate-500'
                  }`}
                >
                  {st} (
                  {st === 'watching'
                    ? wishlistSummary.watching.length
                    : st === 'skipped'
                      ? wishlistSummary.skipped.length
                      : wishlistSummary.bought.length}
                  )
                </button>
              ))}
            </div>
          </div>

          {displayedList.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500 dark:border-slate-800">
              No {filterTab} items yet.
            </div>
          ) : (
            displayedList.map((ev) => (
              <div
                key={ev.item.id}
                className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/80 lg:p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                        {ev.item.item_name}
                      </h3>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${timingBadgeStyle(
                          ev.timing
                        )}`}
                      >
                        {ev.timingLabel}
                      </span>
                      {ev.item.scope === 'business' && (
                        <span className="rounded-md bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-bold text-sky-600 dark:text-sky-300">
                          Business
                        </span>
                      )}
                      {ev.cooldownActive && ev.item.status === 'watching' && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-bold text-rose-600 dark:text-rose-300">
                          <Clock className="h-3 w-3" />
                          Cooldown ({ev.cooldownDaysLeft}d left)
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {ev.timingDetail}
                    </p>
                    {ev.item.why_reason && (
                      <p className="mt-1 text-xs italic text-slate-500">
                        &ldquo;{ev.item.why_reason}&rdquo;
                      </p>
                    )}
                  </div>

                  <div className="text-right shrink-0">
                    <p className="tabular-nums text-lg font-extrabold text-slate-900 dark:text-white">
                      {formatTry(Math.round(ev.priceTry))}
                    </p>
                    {ev.item.currency !== 'TRY' && (
                      <p className="tabular-nums text-[11px] text-slate-400">
                        {formatCurrency(ev.item.price, ev.item.currency)}
                      </p>
                    )}
                    <p className="tabular-nums text-[11px] font-bold text-slate-500">
                      Priority {ev.priorityScore}/15
                    </p>
                  </div>
                </div>

                {/* Live Adjustable Sliders on Watching Items */}
                {ev.item.status === 'watching' && (
                  <div className="mt-3 grid grid-cols-2 gap-3 rounded-2xl bg-slate-50 px-3 py-2 text-xs dark:bg-slate-950/70">
                    <label className="flex items-center gap-2">
                      <span className="shrink-0 font-semibold text-slate-500">
                        Need {ev.item.need_score}
                      </span>
                      <input
                        type="range"
                        min="1"
                        max="5"
                        value={ev.item.need_score}
                        onChange={(e) =>
                          void updateScores(
                            ev.item,
                            Number(e.target.value),
                            ev.item.want_score
                          )
                        }
                        className="w-full accent-emerald-500"
                      />
                    </label>
                    <label className="flex items-center gap-2">
                      <span className="shrink-0 font-semibold text-slate-500">
                        Want {ev.item.want_score}
                      </span>
                      <input
                        type="range"
                        min="1"
                        max="5"
                        value={ev.item.want_score}
                        onChange={(e) =>
                          void updateScores(
                            ev.item,
                            ev.item.need_score,
                            Number(e.target.value)
                          )
                        }
                        className="w-full accent-amber-500"
                      />
                    </label>
                  </div>
                )}

                {/* Action Buttons */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800/80">
                  <div className="flex flex-wrap gap-2">
                    {ev.item.status === 'watching' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => void updateStatus(ev.item, 'skipped')}
                          className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-bold text-emerald-700 transition hover:bg-emerald-500 hover:text-slate-950 dark:text-emerald-300"
                        >
                          <Footprints className="h-3.5 w-3.5" />
                          Walk Away (Save!)
                        </button>
                        <button
                          type="button"
                          onClick={() => void updateStatus(ev.item, 'bought')}
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200"
                        >
                          <ShoppingBag className="h-3.5 w-3.5" />
                          Mark Bought
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void updateStatus(ev.item, 'watching')}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200"
                      >
                        <Undo2 className="h-3.5 w-3.5" />
                        Move to Watching
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={async () => {
                      await deleteWishlistItem(ev.item.id);
                      onNotify(`Deleted "${ev.item.item_name}"`, 'info');
                    }}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500"
                    aria-label="Delete wishlist item"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </section>
      </div>
    </div>
  );
}
