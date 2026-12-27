import { startOfDayUTC } from './periods.js';

export type ReportKind = 'DAILY' | 'WEEKLY' | 'MONTHLY';

export function isReportKind(value: string): value is ReportKind {
  return value === 'DAILY' || value === 'WEEKLY' || value === 'MONTHLY';
}

/** Which report period a scheduled run should summarize. */
export function reportPeriodForKind(kind: string): 'yesterday' | 'last_week' | 'last_month' {
  if (kind === 'WEEKLY') return 'last_week';
  if (kind === 'MONTHLY') return 'last_month';
  return 'yesterday';
}

/**
 * Decide whether a schedule should run at `now` (UTC).
 * DAILY runs once per day; WEEKLY runs on Mondays; MONTHLY runs on the 1st.
 */
export function isReportScheduleDue(
  kind: string,
  lastRunAt: Date | null | undefined,
  now: Date,
): boolean {
  const todayStart = startOfDayUTC(now);
  if (lastRunAt && lastRunAt.getTime() >= todayStart.getTime()) return false;
  if (kind === 'DAILY') return true;
  if (kind === 'WEEKLY') return now.getUTCDay() === 1;
  if (kind === 'MONTHLY') return now.getUTCDate() === 1;
  return false;
}
