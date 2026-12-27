import { describe, it, expect } from 'vitest';
import { isReportScheduleDue, reportPeriodForKind } from '../lib/schedule.js';

describe('scheduled report logic', () => {
  it('maps schedule kinds to report periods', () => {
    expect(reportPeriodForKind('DAILY')).toBe('yesterday');
    expect(reportPeriodForKind('WEEKLY')).toBe('last_week');
    expect(reportPeriodForKind('MONTHLY')).toBe('last_month');
  });

  it('runs daily schedules once per day', () => {
    const now = new Date('2026-03-15T12:00:00Z');
    expect(isReportScheduleDue('DAILY', null, now)).toBe(true);
    expect(isReportScheduleDue('DAILY', new Date('2026-03-15T08:00:00Z'), now)).toBe(false);
    expect(isReportScheduleDue('DAILY', new Date('2026-03-14T23:00:00Z'), now)).toBe(true);
  });

  it('runs weekly schedules only on Mondays and only once', () => {
    const monday = new Date('2026-03-16T09:00:00Z'); // 2026-03-16 is a Monday
    const tuesday = new Date('2026-03-17T09:00:00Z');
    expect(isReportScheduleDue('WEEKLY', null, monday)).toBe(true);
    expect(isReportScheduleDue('WEEKLY', new Date('2026-03-09T09:00:00Z'), monday)).toBe(true);
    expect(isReportScheduleDue('WEEKLY', new Date('2026-03-16T09:00:00Z'), monday)).toBe(false);
    expect(isReportScheduleDue('WEEKLY', new Date('2026-03-09T09:00:00Z'), tuesday)).toBe(false);
  });

  it('runs monthly schedules only on the 1st', () => {
    const first = new Date('2026-04-01T09:00:00Z');
    const second = new Date('2026-04-02T09:00:00Z');
    expect(isReportScheduleDue('MONTHLY', new Date('2026-03-01T09:00:00Z'), first)).toBe(true);
    expect(isReportScheduleDue('MONTHLY', new Date('2026-04-01T09:00:00Z'), first)).toBe(false);
    expect(isReportScheduleDue('MONTHLY', new Date('2026-03-01T09:00:00Z'), second)).toBe(false);
  });

  it('never runs unknown schedule kinds', () => {
    expect(
      isReportScheduleDue('HOURLY', new Date('2020-01-01T00:00:00Z'), new Date('2026-03-15T12:00:00Z')),
    ).toBe(false);
  });
});
