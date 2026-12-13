export interface PaydayCycle {
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  cycleMonth: string; // YYYY-MM (of startDate)
  totalDays: number;
  elapsedDays: number;
  daysLeft: number;
  progressPct: number;
  label: string;
}

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function toIsoDate(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function parseIsoDate(iso: string): { year: number; month: number; day: number } {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return { year: y, month: m, day: d };
}

export function daysInMonth(year: number, month1Based: number): number {
  return new Date(year, month1Based, 0).getDate();
}

function makeUtcMs(year: number, month1Based: number, day: number): number {
  return Date.UTC(year, month1Based - 1, day);
}

export function formatIso(year: number, month1Based: number, day: number): string {
  return `${year}-${pad2(month1Based)}-${pad2(day)}`;
}

export function addDaysIso(isoDate: string, days: number): string {
  const { year, month, day } = parseIsoDate(isoDate);
  const dt = new Date(Date.UTC(year, month - 1, day + days));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

export function diffDaysInclusive(startIso: string, endIso: string): number {
  const s = parseIsoDate(startIso);
  const e = parseIsoDate(endIso);
  const ms = makeUtcMs(e.year, e.month, e.day) - makeUtcMs(s.year, s.month, s.day);
  return Math.floor(ms / 86_400_000) + 1;
}

export function formatShortDate(iso: string): string {
  const { month, day } = parseIsoDate(iso);
  return `${day} ${SHORT_MONTHS[month - 1] ?? ''}`;
}

/**
 * Payday-Aligned Cycle (default: 5th to 4th of next month).
 * Spec §4.1:
 * - If today.day >= cycleStartDay: [YYYY-MM-cycleStartDay, nextMonth-(cycleStartDay-1)]
 * - If today.day < cycleStartDay:  [prevMonth-cycleStartDay, YYYY-MM-(cycleStartDay-1)]
 */
export function getPaydayCycle(
  todayInput: Date | string = new Date(),
  cycleStartDay = 5
): PaydayCycle {
  const todayIso = typeof todayInput === 'string' ? todayInput.slice(0, 10) : toIsoDate(todayInput);
  const { year, month, day } = parseIsoDate(todayIso);
  const clampedStartDay = Math.max(1, Math.min(28, Math.floor(cycleStartDay)));

  let startYear: number;
  let startMonth: number;
  let endYear: number;
  let endMonth: number;
  let endDay: number;

  if (clampedStartDay === 1) {
    startYear = year;
    startMonth = month;
    endYear = year;
    endMonth = month;
    endDay = daysInMonth(year, month);
  } else if (day >= clampedStartDay) {
    startYear = year;
    startMonth = month;
    if (month === 12) {
      endYear = year + 1;
      endMonth = 1;
    } else {
      endYear = year;
      endMonth = month + 1;
    }
    endDay = Math.min(clampedStartDay - 1, daysInMonth(endYear, endMonth));
  } else {
    if (month === 1) {
      startYear = year - 1;
      startMonth = 12;
    } else {
      startYear = year;
      startMonth = month - 1;
    }
    endYear = year;
    endMonth = month;
    endDay = Math.min(clampedStartDay - 1, daysInMonth(endYear, endMonth));
  }

  const startDate = formatIso(startYear, startMonth, clampedStartDay);
  const endDate = formatIso(endYear, endMonth, endDay);
  const totalDays = Math.max(1, diffDaysInclusive(startDate, endDate));
  const elapsedDays = Math.max(1, Math.min(totalDays, diffDaysInclusive(startDate, todayIso)));
  const daysLeft = Math.max(1, diffDaysInclusive(todayIso, endDate));
  const progressPct = Math.round((elapsedDays / totalDays) * 100);

  return {
    startDate,
    endDate,
    cycleMonth: `${startYear}-${pad2(startMonth)}`,
    totalDays,
    elapsedDays,
    daysLeft,
    progressPct,
    label: `${formatShortDate(startDate)} – ${formatShortDate(endDate)}`,
  };
}

export function isDateInCycle(dateStr: string, cycle: PaydayCycle): boolean {
  if (!dateStr) return false;
  const iso = dateStr.slice(0, 10);
  return iso >= cycle.startDate && iso <= cycle.endDate;
}

export function compareYearMonth(a: string, b: string): number {
  const [ay, am] = a.split('-').map(Number);
  const [by, bm] = b.split('-').map(Number);
  return ay * 12 + am - (by * 12 + bm);
}

export function addMonthsToYearMonth(ym: string, monthsToAdd: number): string {
  const [y, m] = ym.split('-').map(Number);
  const total = y * 12 + (m - 1) + monthsToAdd;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return `${ny}-${pad2(nm)}`;
}
