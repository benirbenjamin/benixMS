import { describe, it, expect } from 'vitest';
import { previousPeriod, resolvePeriod } from '../lib/periods.js';

const NOW = new Date('2026-03-15T10:30:00.000Z'); // Sunday

describe('period resolution', () => {
  it('today spans from UTC midnight to now', () => {
    const r = resolvePeriod('today', undefined, undefined, NOW);
    expect(r.from.toISOString()).toBe('2026-03-15T00:00:00.000Z');
    expect(r.to.toISOString()).toBe(NOW.toISOString());
  });

  it('yesterday covers the full previous UTC day', () => {
    const r = resolvePeriod('yesterday', undefined, undefined, NOW);
    expect(r.from.toISOString()).toBe('2026-03-14T00:00:00.000Z');
    expect(r.to.toISOString()).toBe('2026-03-14T23:59:59.999Z');
  });

  it('this_month starts on the 1st', () => {
    const r = resolvePeriod('this_month', undefined, undefined, NOW);
    expect(r.from.toISOString()).toBe('2026-03-01T00:00:00.000Z');
  });

  it('last_month covers the whole previous month (2026 is not a leap year)', () => {
    const r = resolvePeriod('last_month', undefined, undefined, NOW);
    expect(r.from.toISOString()).toBe('2026-02-01T00:00:00.000Z');
    expect(r.to.toISOString()).toBe('2026-02-28T23:59:59.999Z');
  });

  it('this_week starts on Monday', () => {
    // 2026-03-15 is Sunday -> week started Monday 2026-03-09
    const r = resolvePeriod('this_week', undefined, undefined, NOW);
    expect(r.from.toISOString()).toBe('2026-03-09T00:00:00.000Z');
  });

  it('this_year starts on Jan 1', () => {
    const r = resolvePeriod('this_year', undefined, undefined, NOW);
    expect(r.from.toISOString()).toBe('2026-01-01T00:00:00.000Z');
  });

  it('custom range expands a date-only end to end of day', () => {
    const r = resolvePeriod('custom', '2026-03-01', '2026-03-10', NOW);
    expect(r.from.toISOString()).toBe('2026-03-01T00:00:00.000Z');
    expect(r.to.toISOString()).toBe('2026-03-10T23:59:59.999Z');
  });

  it('previousPeriod has the same length just before the range', () => {
    const cur = resolvePeriod('this_month', undefined, undefined, NOW);
    const prev = previousPeriod(cur);
    expect(prev.to.getTime()).toBe(cur.from.getTime() - 1);
    expect(cur.to.getTime() - cur.from.getTime()).toBe(prev.to.getTime() - prev.from.getTime());
  });
});
