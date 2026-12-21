import { useMemo, useState } from 'react';
import {
  BUILT_IN_ASSET_MAP,
  type CustomInvestmentAsset,
  type Investment,
  type InvestmentAsset,
  type MarketRate,
} from '@budget-os/shared';
import { formatShortDate, formatTry, resolveInvestmentAssetMeta } from '../domain';

interface InvestmentPriceChartProps {
  investments: Investment[];
  marketRates: MarketRate[];
  realizedPnLByTxId: Record<string, number>;
  customAssets?: CustomInvestmentAsset[];
}

interface ChartPoint {
  id: string;
  date: string;
  price: number;
  kind: 'rate' | 'buy' | 'sell';
  tx?: Investment;
  realizedPnL?: number;
}

function getRateForAsset(rate: MarketRate, asset: InvestmentAsset): number | null {
  const builtIn = BUILT_IN_ASSET_MAP[asset];
  if (builtIn?.goldGramEquivalent && rate.gold_gram_try > 0) {
    return rate.gold_gram_try * builtIn.goldGramEquivalent;
  }
  if (builtIn?.silverGramEquivalent && rate.silver_gram_try > 0) {
    return rate.silver_gram_try * builtIn.silverGramEquivalent;
  }
  if (asset === 'usd') return rate.usd_try;
  if (asset === 'eur') return rate.eur_try;
  return null;
}

/**
 * Interactive SVG Price + Buy/Sell Marker Graph (Spec §9.9).
 * Plots historical Market_Rates + transaction unit prices over time, overlaid with
 * green ▲ Buy and rose/amber ▼ Sell markers showing qty, price, commission & realized P&L on hover/tap.
 */
export function InvestmentPriceChart({
  investments,
  marketRates,
  realizedPnLByTxId,
  customAssets,
}: InvestmentPriceChartProps) {
  const assetsWithData = useMemo(() => {
    const set = new Set<InvestmentAsset>();
    for (const tx of investments) set.add(tx.asset);
    if (set.size === 0) {
      set.add('gold_gram');
      set.add('silver_gram');
    }
    return Array.from(set);
  }, [investments]);

  const [selectedAsset, setSelectedAsset] = useState<InvestmentAsset>(
    () => assetsWithData[0] ?? 'gold_gram'
  );
  const activeAsset = assetsWithData.includes(selectedAsset)
    ? selectedAsset
    : assetsWithData[0] ?? 'gold_gram';

  const [activePointId, setActivePointId] = useState<string | null>(null);

  const points = useMemo<ChartPoint[]>(() => {
    const list: ChartPoint[] = [];

    for (const r of marketRates) {
      const price = getRateForAsset(r, activeAsset);
      if (price && price > 0) {
        list.push({
          id: `rate_${r.date}`,
          date: r.date.slice(0, 10),
          price,
          kind: 'rate',
        });
      }
    }

    for (const tx of investments) {
      if (tx.asset !== activeAsset) continue;
      list.push({
        id: `tx_${tx.id}`,
        date: tx.date.slice(0, 10),
        price: tx.unit_price,
        kind: tx.action,
        tx,
        realizedPnL: realizedPnLByTxId[tx.id],
      });
    }

    return list.sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      if (a.kind === 'rate' && b.kind !== 'rate') return -1;
      if (a.kind !== 'rate' && b.kind === 'rate') return 1;
      return 0;
    });
  }, [investments, marketRates, activeAsset, realizedPnLByTxId]);

  const selectedPoint =
    points.find((p) => p.id === activePointId) ??
    [...points].reverse().find((p) => p.kind !== 'rate') ??
    points[points.length - 1] ??
    null;

  const width = 560;
  const height = 190;
  const padX = 36;
  const padY = 22;

  const minPrice = points.length ? Math.min(...points.map((p) => p.price)) : 0;
  const maxPrice = points.length ? Math.max(...points.map((p) => p.price)) : 100;
  const priceSpan = Math.max(0.01, maxPrice - minPrice);
  const yMin = minPrice - priceSpan * 0.12;
  const yMax = maxPrice + priceSpan * 0.12;

  const coords = points.map((pt, idx) => {
    const x =
      points.length <= 1
        ? width / 2
        : padX + (idx / (points.length - 1)) * (width - padX * 2);
    const y =
      height - padY - ((pt.price - yMin) / Math.max(0.01, yMax - yMin)) * (height - padY * 2);
    return { pt, x, y };
  });

  const polylineStr = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');

  return (
    <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
          Price &amp; Buy/Sell Markers
        </span>
        <div className="flex flex-wrap gap-1">
          {assetsWithData.map((asset) => {
            const txWithLabel = investments.find((t) => t.asset === asset && t.asset_label);
            const meta = resolveInvestmentAssetMeta(asset, customAssets, {
              label: txWithLabel?.asset_label,
              category: txWithLabel?.asset_category,
            });
            return (
              <button
                key={asset}
                type="button"
                onClick={() => {
                  setSelectedAsset(asset);
                  setActivePointId(null);
                }}
                className={`rounded-lg px-2 py-1 text-[11px] font-bold transition ${
                  activeAsset === asset
                    ? 'bg-emerald-500 text-slate-950'
                    : 'bg-white text-slate-600 hover:bg-slate-200/70 dark:bg-slate-900 dark:text-slate-300'
                }`}
              >
                {meta.shortLabel}
              </button>
            );
          })}
        </div>
      </div>

      {points.length === 0 ? (
        <p className="py-6 text-center text-xs text-slate-500">
          Log buy/sell trades or daily market rates to visualize price history and entry/exit points.
        </p>
      ) : (
        <>
          <div className="w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${width} ${height}`}
              className="h-44 w-full min-w-[320px] select-none"
              role="img"
              aria-label={`${resolveInvestmentAssetMeta(activeAsset, customAssets).label} price history chart`}
            >
              {/* Grid lines */}
              {[0.2, 0.5, 0.8].map((t) => {
                const y = padY + t * (height - padY * 2);
                const val = yMax - t * (yMax - yMin);
                return (
                  <g key={t}>
                    <line
                      x1={padX}
                      x2={width - padX}
                      y1={y}
                      y2={y}
                      stroke="currentColor"
                      className="text-slate-200 dark:text-slate-800"
                      strokeDasharray="3 3"
                    />
                    <text
                      x={4}
                      y={y + 3}
                      fontSize="9"
                      className="fill-slate-400 tabular-nums"
                    >
                      ₺{val >= 100 ? Math.round(val) : val.toFixed(1)}
                    </text>
                  </g>
                );
              })}

              {/* Price line */}
              {coords.length > 1 && (
                <polyline
                  fill="none"
                  stroke="#10b981"
                  strokeWidth="2.2"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  points={polylineStr}
                />
              )}

              {/* Points & Buy/Sell Markers */}
              {coords.map(({ pt, x, y }) => {
                const isSelected = selectedPoint?.id === pt.id;
                if (pt.kind === 'buy') {
                  return (
                    <g
                      key={pt.id}
                      onMouseEnter={() => setActivePointId(pt.id)}
                      onClick={() => setActivePointId(pt.id)}
                      className="cursor-pointer"
                    >
                      <polygon
                        points={`${x},${y - 8} ${x - 7},${y + 6} ${x + 7},${y + 6}`}
                        fill="#10b981"
                        stroke={isSelected ? '#ffffff' : '#064e3b'}
                        strokeWidth={isSelected ? 2 : 1}
                      />
                    </g>
                  );
                }
                if (pt.kind === 'sell') {
                  return (
                    <g
                      key={pt.id}
                      onMouseEnter={() => setActivePointId(pt.id)}
                      onClick={() => setActivePointId(pt.id)}
                      className="cursor-pointer"
                    >
                      <polygon
                        points={`${x},${y + 8} ${x - 7},${y - 6} ${x + 7},${y - 6}`}
                        fill="#f43f5e"
                        stroke={isSelected ? '#ffffff' : '#881337'}
                        strokeWidth={isSelected ? 2 : 1}
                      />
                    </g>
                  );
                }
                return (
                  <circle
                    key={pt.id}
                    cx={x}
                    cy={y}
                    r={isSelected ? 4.5 : 3}
                    fill="#38bdf8"
                    onMouseEnter={() => setActivePointId(pt.id)}
                    onClick={() => setActivePointId(pt.id)}
                    className="cursor-pointer"
                  />
                );
              })}
            </svg>
          </div>

          {/* Selected Marker Inspector */}
          {selectedPoint && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold uppercase ${
                    selectedPoint.kind === 'buy'
                      ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                      : selectedPoint.kind === 'sell'
                        ? 'bg-rose-500/20 text-rose-700 dark:text-rose-300'
                        : 'bg-sky-500/20 text-sky-700 dark:text-sky-300'
                  }`}
                >
                  {selectedPoint.kind === 'buy'
                    ? '▲ Buy'
                    : selectedPoint.kind === 'sell'
                      ? '▼ Sell'
                      : '● Market Rate'}
                </span>
                <span className="font-bold text-slate-900 dark:text-white">
                  {formatShortDate(selectedPoint.date)} ({selectedPoint.date})
                </span>
                <span className="tabular-nums font-extrabold text-slate-800 dark:text-slate-100">
                  @ ₺{selectedPoint.price.toFixed(2)}
                </span>
              </div>
              {selectedPoint.tx && (
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="tabular-nums">
                    Qty: <strong>{selectedPoint.tx.quantity}</strong>
                  </span>
                  {selectedPoint.tx.commission_fee > 0 && (
                    <span className="tabular-nums">
                      Fee: <strong>₺{selectedPoint.tx.commission_fee.toFixed(2)}</strong>
                    </span>
                  )}
                  <span>{selectedPoint.tx.bank}</span>
                  {selectedPoint.kind === 'sell' && selectedPoint.realizedPnL !== undefined && (
                    <span
                      className={`tabular-nums font-bold ${
                        selectedPoint.realizedPnL >= 0 ? 'text-emerald-500' : 'text-rose-500'
                      }`}
                    >
                      Realized: {formatTry(Math.round(selectedPoint.realizedPnL), { signed: true })}
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="flex items-center gap-4 text-[10px] text-slate-400">
            <span className="inline-flex items-center gap-1">
              <span className="text-emerald-500">▲</span> Buy trade
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="text-rose-500">▼</span> Sell trade
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="text-sky-400">●</span> Market rate snapshot
            </span>
          </div>
        </>
      )}
    </div>
  );
}
