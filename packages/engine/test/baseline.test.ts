import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { seasonalBaseline } from '../src';
import type { ForecastMonth } from '../src';

const m = (period: string, prior: number, latest: number): ForecastMonth => ({
  period,
  budget: latest,
  previous: latest,
  latest,
  prior_year: prior,
  change: 0,
});

describe('seasonalBaseline', () => {
  it('hand-worked example: running 10% ahead of last year', () => {
    const r = seasonalBaseline(
      [m('2026-01', 1000, 1100), m('2026-02', 1000, 1100), m('2026-03', 2000, 2100)],
      '2026-02',
    );
    // closed months only: 2200 / 2000 = 110%
    expect(r.ytd_ratio_bps).toBe(11000);
    expect(r.months).toHaveLength(1);
    expect(r.months[0]).toMatchObject({ baseline: 2200, low: 2200, high: 2200, submitted: 2100 });
    expect(r.remaining.gap).toBe(-100);
    expect(r.remaining.gap_bps).toBe(-455);
    expect(r.position).toBe('BELOW_RANGE');
    expect(r.full_year).toEqual({ baseline: 4400, submitted: 4300, gap: -100 });
  });
  it('the range uses the last three closed months when they run differently', () => {
    const r = seasonalBaseline(
      [
        m('2026-01', 1000, 1200),
        m('2026-02', 1000, 1000),
        m('2026-03', 1000, 1000),
        m('2026-04', 1000, 1000),
        m('2026-05', 1000, 1050),
      ],
      '2026-04',
    );
    expect(r.ytd_ratio_bps).toBe(10500);
    expect(r.recent_ratio_bps).toBe(10000);
    expect(r.months[0]).toMatchObject({
      baseline: 1050,
      low: 1000,
      high: 1050,
      within_range: true,
    });
    expect(r.position).toBe('WITHIN_RANGE');
    expect(r.outside_months).toEqual([]);
  });
  it('flags a forecast above the range', () => {
    const r = seasonalBaseline([m('2026-01', 1000, 1000), m('2026-02', 1000, 1500)], '2026-01');
    expect(r.position).toBe('ABOVE_RANGE');
    expect(r.outside_months).toEqual(['2026-02']);
  });
  it('needs a closed month and a month to come', () => {
    expect(() => seasonalBaseline([m('2026-01', 1, 1)], '2026-01')).toThrow(RangeError);
    expect(() => seasonalBaseline([m('2026-01', 1, 1)], '2025-12')).toThrow(RangeError);
  });
  it('rejects fractional rupees', () => {
    expect(() => seasonalBaseline([m('a', 1, 1.5), m('b', 1, 1)], 'a')).toThrow();
  });
  it('is internally consistent for any history', () => {
    const rows = fc.array(
      fc.record({
        p: fc.integer({ min: 0, max: 5000 }),
        l: fc.integer({ min: 0, max: 5000 }),
      }),
      { minLength: 2, maxLength: 12 },
    );
    fc.assert(
      fc.property(rows, fc.integer({ min: 1, max: 11 }), (xs, cut) => {
        const k = Math.min(cut, xs.length - 1);
        const months = xs.map((x, i) => m(`2026-${String(i + 1).padStart(2, '0')}`, x.p, x.l));
        const r = seasonalBaseline(months, months[k - 1]!.period);
        expect(r.months.reduce((s, x) => s + x.baseline, 0)).toBe(r.remaining.baseline);
        expect(r.remaining.gap).toBe(r.remaining.submitted - r.remaining.baseline);
        expect(r.full_year.gap).toBe(r.remaining.gap);
        for (const x of r.months) expect(x.low).toBeLessThanOrEqual(x.high);
        for (const x of r.months) expect(x.baseline).toBeGreaterThanOrEqual(x.low);
      }),
    );
  });
});
