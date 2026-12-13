import { describe, expect, it } from 'vitest';
import type { InflationRow, Investment, MarketRate } from '@budget-os/shared';
import {
  calculateInflationFactor,
  calculatePortfolioSummary,
  calculateRealPortfolioSummary,
  getInflationReminder,
} from './index';

const NOW = '2026-12-13T10:00:00Z';

const SAMPLE_RATE: MarketRate = {
  date: '2026-12-13',
  usd_try: 35.1,
  eur_try: 37.2,
  gold_gram_try: 3300,
  silver_gram_try: 38.0,
  rate_type: 'ziraat_buy',
  updated_at: NOW,
};

const SAMPLE_INFLATION: InflationRow[] = [
  {
    id: '2026-10_TUIK',
    month: '2026-10',
    source: 'TUIK',
    monthly_pct: 3.0,
    source_url: 'https://data.tuik.gov.tr/',
    credibility_note: 'Oct TÜİK',
    updated_at: NOW,
  },
  {
    id: '2026-11_TUIK',
    month: '2026-11',
    source: 'TUIK',
    monthly_pct: 2.0,
    source_url: 'https://data.tuik.gov.tr/',
    credibility_note: 'Nov TÜİK',
    updated_at: NOW,
  },
  {
    id: '2026-10_ENAG',
    month: '2026-10',
    source: 'ENAG',
    monthly_pct: 5.0,
    source_url: 'https://enagrup.org/',
    credibility_note: 'Oct ENAG',
    updated_at: NOW,
  },
  {
    id: '2026-11_ENAG',
    month: '2026-11',
    source: 'ENAG',
    monthly_pct: 5.0,
    source_url: 'https://enagrup.org/',
    credibility_note: 'Nov ENAG',
    updated_at: NOW,
  },
];

describe('Multi-Source Inflation & Real-Return Engine (Spec §4.5)', () => {
  it('compounds monthly inflation rates multiplicatively for the chosen source', () => {
    const tuik = calculateInflationFactor('2026-10-10', '2026-12-13', SAMPLE_INFLATION, 'TUIK');
    // 1.03 * 1.02 = 1.0506 -> +5.06%
    expect(tuik.factor).toBeCloseTo(1.0506, 5);
    expect(tuik.cumulativePct).toBeCloseTo(5.06, 2);
    expect(tuik.monthsApplied).toBe(2);

    const enag = calculateInflationFactor('2026-10-10', '2026-12-13', SAMPLE_INFLATION, 'ENAG');
    // 1.05 * 1.05 = 1.1025 -> +10.25%
    expect(enag.factor).toBeCloseTo(1.1025, 5);
    expect(enag.monthsApplied).toBe(2);

    const ito = calculateInflationFactor('2026-10-10', '2026-12-13', SAMPLE_INFLATION, 'ITO');
    expect(ito.factor).toBe(1);
    expect(ito.monthsApplied).toBe(0);
  });

  it('computes real P&L that turns a nominal gain into a real loss under higher ENAG inflation', () => {
    const investments: Investment[] = [
      {
        id: 'inv_1',
        date: '2026-10-05',
        asset: 'gold_gram',
        action: 'buy',
        quantity: 10,
        unit_price: 3080,
        commission_fee: 0,
        total_paid: 30800,
        bank: 'Ziraat Bank',
        is_private: false,
        updated_at: NOW,
      },
    ];

    const portfolio = calculatePortfolioSummary(investments, SAMPLE_RATE, 1.8);
    // Market value = 10 * 3300 = 33000 -> Nominal PnL = +2200 (+7.14%)
    expect(portfolio.totalNominalPnL).toBeCloseTo(2200, 2);

    const realTuik = calculateRealPortfolioSummary({
      investments,
      portfolio,
      inflationRows: SAMPLE_INFLATION,
      source: 'TUIK',
      todayIso: '2026-12-13',
    });
    // Adjusted cost = 30800 * 1.0506 = 32358.48 -> Real PnL = +641.52
    expect(realTuik.hasInflationData).toBe(true);
    expect(realTuik.totalAdjustedCostBasis).toBeCloseTo(32358.48, 2);
    expect(realTuik.totalRealPnL).toBeCloseTo(641.52, 2);

    const realEnag = calculateRealPortfolioSummary({
      investments,
      portfolio,
      inflationRows: SAMPLE_INFLATION,
      source: 'ENAG',
      todayIso: '2026-12-13',
    });
    // Adjusted cost = 30800 * 1.1025 = 33957 -> Real PnL = -957
    expect(realEnag.totalAdjustedCostBasis).toBeCloseTo(33957, 2);
    expect(realEnag.totalRealPnL).toBeCloseTo(-957, 2);
    expect(realEnag.byAsset['gold_gram'].realPnL).toBeCloseTo(-957, 2);
  });

  it('triggers monthly inflation reminder only on days 4–7 when reference month sources are missing', () => {
    // Dec 5 -> reference month is 2026-11. SAMPLE_INFLATION has TUIK & ENAG, missing ITO.
    const dec5 = getInflationReminder(SAMPLE_INFLATION, '2026-12-05');
    expect(dec5.isReminderWindow).toBe(true);
    expect(dec5.shouldRemind).toBe(true);
    expect(dec5.referenceMonth).toBe('2026-11');
    expect(dec5.missingSources).toEqual(['ITO']);

    // If ITO is also logged for 2026-11, reminder turns off
    const completeRows: InflationRow[] = [
      ...SAMPLE_INFLATION,
      {
        id: '2026-11_ITO',
        month: '2026-11',
        source: 'ITO',
        monthly_pct: 3.1,
        source_url: '',
        credibility_note: '',
        updated_at: NOW,
      },
    ];
    expect(getInflationReminder(completeRows, '2026-12-05').shouldRemind).toBe(false);

    // Outside days 4–7 (e.g. Dec 13) -> reminder stays quiet
    expect(getInflationReminder(SAMPLE_INFLATION, '2026-12-13').shouldRemind).toBe(false);
  });
});
