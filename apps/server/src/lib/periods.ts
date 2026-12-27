const DAY_MS = 24 * 60 * 60 * 1000;

export interface PeriodRange {
  from: Date;
  to: Date;
}

function startOfDayUTC(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function endOfDayUTC(d: Date): Date {
  return new Date(startOfDayUTC(d).getTime() + DAY_MS - 1);
}

/**
 * Resolve a named period (or custom range) to UTC [from, to] bounds.
 * The server's timezone is expected to be configured for the operating region.
 */
export function resolvePeriod(period: string, fromStr?: string, toStr?: string, now = new Date()): PeriodRange {
  const todayStart = startOfDayUTC(now);
  switch (period) {
    case 'today':
      return { from: todayStart, to: now };
    case 'yesterday': {
      const from = new Date(todayStart.getTime() - DAY_MS);
      return { from, to: new Date(todayStart.getTime() - 1) };
    }
    case 'this_week': {
      const dow = (now.getUTCDay() + 6) % 7; // Monday = 0
      const from = new Date(todayStart.getTime() - dow * DAY_MS);
      return { from, to: now };
    }
    case 'last_week': {
      const dow = (now.getUTCDay() + 6) % 7;
      const thisWeekStart = new Date(todayStart.getTime() - dow * DAY_MS);
      return { from: new Date(thisWeekStart.getTime() - 7 * DAY_MS), to: new Date(thisWeekStart.getTime() - 1) };
    }
    case 'this_month': {
      const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
      return { from, to: now };
    }
    case 'last_month': {
      const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
      const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1) - 1);
      return { from, to };
    }
    case 'this_year': {
      const from = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
      return { from, to: now };
    }
    case 'custom': {
      const from = fromStr ? new Date(fromStr) : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
      let to = toStr ? new Date(toStr) : now;
      // If a date-only string was provided, include the whole day.
      if (toStr && /^\d{4}-\d{2}-\d{2}$/.test(toStr)) to = endOfDayUTC(new Date(toStr));
      return { from, to };
    }
    default:
      return { from: todayStart, to: now };
  }
}

/** Equivalent-length period immediately before the given range, for comparisons. */
export function previousPeriod(range: PeriodRange): PeriodRange {
  const span = range.to.getTime() - range.from.getTime();
  const to = new Date(range.from.getTime() - 1);
  const from = new Date(to.getTime() - span);
  return { from, to };
}

export { DAY_MS, startOfDayUTC, endOfDayUTC };
