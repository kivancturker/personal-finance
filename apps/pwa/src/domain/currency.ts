import type { Currency, MarketRate } from '@budget-os/shared';

export const DEFAULT_MARKET_RATE: MarketRate = {
  date: '2026-12-12',
  usd_try: 35.1,
  eur_try: 37.2,
  gold_gram_try: 3120,
  silver_gram_try: 36.5,
  rate_type: 'tcmb',
  updated_at: '',
};

export function getLatestMarketRate(rates: MarketRate[]): MarketRate {
  if (!rates || rates.length === 0) return DEFAULT_MARKET_RATE;
  const sorted = [...rates].sort((a, b) => b.date.localeCompare(a.date));
  return sorted[0];
}

export function convertToTry(
  amount: number,
  currency: Currency,
  rate: MarketRate = DEFAULT_MARKET_RATE
): number {
  if (currency === 'TRY') return amount;
  if (currency === 'USD') return amount * rate.usd_try;
  if (currency === 'EUR') return amount * rate.eur_try;
  return amount;
}

export function formatTry(
  amount: number,
  options?: { signed?: boolean; decimals?: number }
): string {
  const decimals = options?.decimals ?? 0;
  const abs = Math.abs(amount);
  const formatted = new Intl.NumberFormat('tr-TR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(abs);

  if (amount < 0) return `-₺${formatted}`;
  if (options?.signed && amount > 0) return `+₺${formatted}`;
  return `₺${formatted}`;
}

export function formatCurrency(amount: number, currency: Currency): string {
  if (currency === 'TRY') return formatTry(amount);
  const symbol = currency === 'USD' ? '$' : '€';
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(amount));
  return `${amount < 0 ? '-' : ''}${symbol}${formatted}`;
}
