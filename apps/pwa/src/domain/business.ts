import type { BusinessEntry, Currency } from '@budget-os/shared';

export interface ProjectPnL {
  project: string;
  totalIncomeTry: number;
  totalCostTry: number;
  netProfitTry: number;
  entryCount: number;
  currencies: Currency[];
  entries: BusinessEntry[];
}

export interface BusinessPnLSummary {
  projects: ProjectPnL[];
  totalIncomeTry: number;
  totalCostTry: number;
  netProfitTry: number;
}

/**
 * Isolated Side-Business P&L (Spec §1.5 & §3 Tab 6):
 * Business costs & revenues are grouped per project and strictly isolated
 * from personal unnecessary spending metrics.
 */
export function calculateBusinessPnL(entries: BusinessEntry[]): BusinessPnLSummary {
  const map = new Map<
    string,
    {
      income: number;
      cost: number;
      currencies: Set<Currency>;
      entries: BusinessEntry[];
    }
  >();

  let totalIncomeTry = 0;
  let totalCostTry = 0;

  const sorted = [...entries].sort((a, b) => b.date.localeCompare(a.date));

  for (const e of sorted) {
    const key = e.project.trim() || 'General';
    const bucket = map.get(key) ?? {
      income: 0,
      cost: 0,
      currencies: new Set<Currency>(),
      entries: [],
    };
    bucket.currencies.add(e.currency);
    bucket.entries.push(e);

    if (e.entry_type === 'income') {
      bucket.income += e.try_amount;
      totalIncomeTry += e.try_amount;
    } else {
      bucket.cost += e.try_amount;
      totalCostTry += e.try_amount;
    }

    map.set(key, bucket);
  }

  const projects: ProjectPnL[] = Array.from(map.entries())
    .map(([project, b]) => ({
      project,
      totalIncomeTry: b.income,
      totalCostTry: b.cost,
      netProfitTry: b.income - b.cost,
      entryCount: b.entries.length,
      currencies: Array.from(b.currencies),
      entries: b.entries,
    }))
    .sort((a, b) => b.totalCostTry + b.totalIncomeTry - (a.totalCostTry + a.totalIncomeTry));

  return {
    projects,
    totalIncomeTry,
    totalCostTry,
    netProfitTry: totalIncomeTry - totalCostTry,
  };
}
