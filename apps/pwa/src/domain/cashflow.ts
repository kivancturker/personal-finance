import type { Account, Income, MarketRate, Recurring } from '@budget-os/shared';
import { convertToTry, DEFAULT_MARKET_RATE } from './currency';
import { addDaysIso, daysInMonth, formatIso, parseIsoDate } from './cycle';

export type CashflowEventKind =
  | 'income'
  | 'non_negotiable'
  | 'subscription'
  | 'card_statement'
  | 'card_due';

export interface CashflowEvent {
  id: string;
  date: string; // YYYY-MM-DD
  daysFromToday: number;
  title: string;
  subtitle: string;
  kind: CashflowEventKind;
  amountTry: number | null; // positive for inflow, negative for outflow, null for card milestone
  isMealCard?: boolean;
}

function getNextDateForDayOfMonth(
  dayOfMonth: number,
  todayIso: string,
  daysAhead: number
): { date: string; daysFromToday: number } | null {
  const { year, month } = parseIsoDate(todayIso);
  const endIso = addDaysIso(todayIso, daysAhead);

  const candidates: string[] = [];
  for (let offset = 0; offset <= 1; offset++) {
    const m0 = month - 1 + offset;
    const cy = year + Math.floor(m0 / 12);
    const cm = (m0 % 12) + 1;
    const clampedDay = Math.min(dayOfMonth, daysInMonth(cy, cm));
    candidates.push(formatIso(cy, cm, clampedDay));
  }

  for (const candidate of candidates) {
    if (candidate >= todayIso && candidate <= endIso) {
      const s = parseIsoDate(todayIso);
      const c = parseIsoDate(candidate);
      const diff = Math.round(
        (Date.UTC(c.year, c.month - 1, c.day) - Date.UTC(s.year, s.month - 1, s.day)) /
          86_400_000
      );
      return { date: candidate, daysFromToday: diff };
    }
  }
  return null;
}

/**
 * Builds the Next 14 Days Cashflow Calendar (Spec §7 Stage 1).
 * Surfaces upcoming salary/Pluxee inflows, Rent/non-negotiables, subscriptions, and Ziraat card dates.
 */
export function buildCashflowCalendar(params: {
  todayIso: string;
  daysAhead?: number;
  income: Income[];
  recurring: Recurring[];
  accounts: Account[];
  latestRate?: MarketRate;
}): CashflowEvent[] {
  const {
    todayIso,
    daysAhead = 14,
    income,
    recurring,
    accounts,
    latestRate = DEFAULT_MARKET_RATE,
  } = params;

  const events: CashflowEvent[] = [];

  // Deduplicate recurring income streams by type + target_account + expected_day
  const seenIncomeStreams = new Set<string>();
  const sortedIncome = [...income].sort((a, b) => b.date.localeCompare(a.date));

  for (const inc of sortedIncome) {
    if (!inc.is_recurring || inc.type === 'salary_deduction') continue;
    const streamKey = `${inc.type}:${inc.target_account}:${inc.expected_day}`;
    if (seenIncomeStreams.has(streamKey)) continue;
    seenIncomeStreams.add(streamKey);

    const next = getNextDateForDayOfMonth(inc.expected_day, todayIso, daysAhead);
    if (!next) continue;

    const isMeal = inc.type === 'meal_allowance';
    events.push({
      id: `inc_${inc.id}_${next.date}`,
      date: next.date,
      daysFromToday: next.daysFromToday,
      title:
        inc.type === 'salary'
          ? 'Payday — Salary'
          : isMeal
            ? 'Pluxee Meal Allowance'
            : inc.notes || 'Recurring Income',
      subtitle: inc.target_account,
      kind: 'income',
      amountTry: inc.amount,
      isMealCard: isMeal,
    });
  }

  for (const rec of recurring) {
    if (rec.status !== 'active') continue;
    const next = getNextDateForDayOfMonth(rec.billing_day, todayIso, daysAhead);
    if (!next) continue;

    const rawTry = convertToTry(rec.amount, rec.currency, latestRate);
    const chargeTry = rec.billing_cycle === 'yearly' ? rawTry / 12 : rawTry;

    events.push({
      id: `rec_${rec.id}_${next.date}`,
      date: next.date,
      daysFromToday: next.daysFromToday,
      title: rec.name,
      subtitle: `${rec.payment_method}${rec.billing_cycle === 'yearly' ? ' · yearly/12' : ''}`,
      kind: rec.category === 'non_negotiable' ? 'non_negotiable' : 'subscription',
      amountTry: -chargeTry,
    });
  }

  for (const acc of accounts) {
    if (acc.account_type !== 'credit_card' || acc.status === 'closed') continue;
    if (acc.statement_day) {
      const nextStmt = getNextDateForDayOfMonth(acc.statement_day, todayIso, daysAhead);
      if (nextStmt) {
        events.push({
          id: `stmt_${acc.id}_${nextStmt.date}`,
          date: nextStmt.date,
          daysFromToday: nextStmt.daysFromToday,
          title: `${acc.account_name} Statement`,
          subtitle: 'Hesap kesim günü',
          kind: 'card_statement',
          amountTry: null,
        });
      }
    }
    if (acc.due_day) {
      const nextDue = getNextDateForDayOfMonth(acc.due_day, todayIso, daysAhead);
      if (nextDue) {
        events.push({
          id: `due_${acc.id}_${nextDue.date}`,
          date: nextDue.date,
          daysFromToday: nextDue.daysFromToday,
          title: `${acc.account_name} Due Date`,
          subtitle: 'Son ödeme günü',
          kind: 'card_due',
          amountTry: null,
        });
      }
    }
  }

  return events.sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    // Inflows before outflows on the same day
    const aOrder = a.kind === 'income' ? 0 : a.kind === 'non_negotiable' ? 1 : 2;
    const bOrder = b.kind === 'income' ? 0 : b.kind === 'non_negotiable' ? 1 : 2;
    return aOrder - bOrder;
  });
}
