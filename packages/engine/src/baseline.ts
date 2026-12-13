import { roundDiv } from './allocate';
import { assertRupees } from './money';
import type { Rupees } from './money';
import type { ForecastMonth } from './forecast';

export interface BaselineMonth {
  period: string;
  prior_year: Rupees;
  /** Statistical baseline: the same month last year scaled by this year's run-rate. */
  baseline: Rupees;
  /** Lowest and highest of the two run-rates applied to the same month. */
  low: Rupees;
  high: Rupees;
  /** What the submitted (latest) forecast says. */
  submitted: Rupees;
  gap: Rupees;
  within_range: boolean;
}
export interface BaselineResult {
  closed_through: string;
  /** Year-to-date actuals divided by the same months last year, in basis points (10,500 = 5% growth). */
  ytd_ratio_bps: number;
  /** The same ratio for the last three closed months. */
  recent_ratio_bps: number;
  recent_months: number;
  months: BaselineMonth[];
  actual_to_date: Rupees;
  remaining: {
    baseline: Rupees;
    low: Rupees;
    high: Rupees;
    submitted: Rupees;
    gap: Rupees;
    /** Gap as a share of the baseline, basis points. Null if the baseline is zero. */
    gap_bps: number | null;
  };
  full_year: { baseline: Rupees; submitted: Rupees; gap: Rupees };
  /** Where the submitted remaining-months forecast sits against the baseline range. */
  position: 'ABOVE_RANGE' | 'WITHIN_RANGE' | 'BELOW_RANGE';
  /** Months in which the submitted forecast is outside the range. */
  outside_months: string[];
}

const scale = (v: number, bps: number): number => roundDiv(BigInt(v) * BigInt(bps), 10_000n);
const ratio = (num: number, den: number): number =>
  den > 0 ? roundDiv(BigInt(num) * 10_000n, BigInt(den)) : 10_000;

/**
 * FCS-BSL-001 - Seasonal run-rate baseline for the months still to come. An independent, deliberately
 * simple cross-check of the submitted forecast: each remaining month is the same month last year times
 * how this year is running against last year (year to date), with a range from the last three months'
 * run-rate. It uses only revenue history. It knows nothing about orders, prices or exchange rates, so it
 * challenges the submitted forecast rather than replacing it.
 */
export function seasonalBaseline(months: ForecastMonth[], closedThrough: string): BaselineResult {
  const closed = months.filter((m) => m.period <= closedThrough);
  const open = months.filter((m) => m.period > closedThrough);
  if (closed.length === 0 || open.length === 0)
    throw new RangeError('need at least one closed month and one month still to come');
  for (const m of months) for (const v of [m.latest, m.prior_year]) assertRupees(v);
  const sum = (xs: ForecastMonth[], f: (m: ForecastMonth) => number): number =>
    xs.reduce((s, m) => s + f(m), 0);
  const ytd = ratio(
    sum(closed, (m) => m.latest),
    sum(closed, (m) => m.prior_year),
  );
  const last = closed.slice(-3);
  const recent = ratio(
    sum(last, (m) => m.latest),
    sum(last, (m) => m.prior_year),
  );
  const lo = Math.min(ytd, recent);
  const hi = Math.max(ytd, recent);
  const rows: BaselineMonth[] = open.map((m) => {
    const baseline = scale(m.prior_year, ytd);
    const low = scale(m.prior_year, lo);
    const high = scale(m.prior_year, hi);
    return {
      period: m.period,
      prior_year: m.prior_year,
      baseline,
      low,
      high,
      submitted: m.latest,
      gap: m.latest - baseline,
      within_range: m.latest >= low && m.latest <= high,
    };
  });
  const tot = (f: (r: BaselineMonth) => number): number => rows.reduce((s, r) => s + f(r), 0);
  const baseline = tot((r) => r.baseline);
  const low = tot((r) => r.low);
  const high = tot((r) => r.high);
  const submitted = tot((r) => r.submitted);
  const actual = sum(closed, (m) => m.latest);
  return {
    closed_through: closedThrough,
    ytd_ratio_bps: ytd,
    recent_ratio_bps: recent,
    recent_months: last.length,
    months: rows,
    actual_to_date: actual,
    remaining: {
      baseline,
      low,
      high,
      submitted,
      gap: submitted - baseline,
      gap_bps:
        baseline > 0 ? roundDiv(BigInt(submitted - baseline) * 10_000n, BigInt(baseline)) : null,
    },
    full_year: {
      baseline: actual + baseline,
      submitted: actual + submitted,
      gap: submitted - baseline,
    },
    position: submitted > high ? 'ABOVE_RANGE' : submitted < low ? 'BELOW_RANGE' : 'WITHIN_RANGE',
    outside_months: rows.filter((r) => !r.within_range).map((r) => r.period),
  };
}
