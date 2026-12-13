import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { assessActions, compareForecasts, runScenario, seasonalBaseline } from '@fpa/engine';
import type { ActionInput, MonthRevenue } from '@fpa/engine';
import { parseTable } from '@fpa/semantic';
import type { TableName } from '@fpa/semantic';
import {
  AGENTS,
  NO_SHOCKS,
  actionsSheet,
  auditSheet,
  checkNarrative,
  forecastSheet,
  narrateSheet,
  parseShocks,
  routeQuestion,
  scenarioSheet,
  trendSheet,
} from '../src';
import type { FactSheet } from '../src';

const CR = 10_000_000;
const dir = join(__dirname, '..', '..', '..', 'data', 'fixtures');
const load = <T extends TableName>(t: T) =>
  parseTable(t, readFileSync(join(dir, `${t}.csv`), 'utf8'));
const gl = load('fact_gl');
const types = new Map(load('dim_account').map((a) => [a.account_id, a.type]));
const months = (v: string): MonthRevenue[] => {
  const m = new Map<string, number>();
  for (const r of gl.filter((x) => x.version_id === v && types.get(x.account_id) === 'REVENUE'))
    m.set(r.period, (m.get(r.period) ?? 0) + r.amount_inr);
  return [...m.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([period, revenue_inr]) => ({ period, revenue_inr }));
};
const comparison = compareForecasts({
  closedThrough: '2026-11',
  budget: months('BUD_FY27'),
  previous: months('FC_FY27_OCT'),
  latest: months('FC_FY27_NOV'),
  priorYear: months('ACT_FY26'),
  bridge: load('fact_forecast_bridge').map((b) => ({
    driver: b.driver,
    sub_driver: b.sub_driver,
    period: b.period,
    amount_inr: b.amount_inr,
  })),
});
const baseline = seasonalBaseline(comparison.months, '2026-11');
const flatMonths = comparison.months.map((m) =>
  m.period > '2026-11'
    ? { ...m, latest: Math.round((m.prior_year * baseline.ytd_ratio_bps) / 10_000) }
    : m,
);
const portfolio = assessActions(load('dim_action') as ActionInput[], -7 * CR);
const base = {
  ytd: {
    revenue: 800 * CR,
    materials: 300 * CR,
    labour: 100 * CR,
    overheads: 80 * CR,
    freight: 30 * CR,
    opex: 200 * CR,
  },
  remaining: {
    revenue: 350 * CR,
    materials: 130 * CR,
    labour: 40 * CR,
    overheads: 30 * CR,
    freight: 12 * CR,
    opex: 80 * CR,
  },
};
const rows = portfolio.actions.map((a, i) => ({
  title: a.title,
  status: ['PROPOSED', 'AUTHORISED', 'BUSINESS_VALIDATED', 'REJECTED'][i % 4] as string,
  gross_inr: a.gross_inr,
  net_in_year_profit_inr: a.net_in_year_profit_inr,
}));

const sheets: Array<[string, Parameters<typeof narrateSheet>[1], FactSheet, boolean]> = [
  ['forecast', 'forecast', forecastSheet('2026-11', comparison), false],
  ['actions', 'actions', actionsSheet('2026-11', portfolio, rows), false],
  ['actions (none filed)', 'actions', actionsSheet('2026-11', null, []), false],
  [
    'scenario (given)',
    'scenario',
    scenarioSheet(
      '2026-11',
      runScenario(base, { ...NO_SHOCKS, volume_bps: -1500, material_cost_bps: 300 }),
      false,
    ),
    false,
  ],
  [
    'scenario (assumed)',
    'scenario',
    scenarioSheet('2026-11', runScenario(base, { ...NO_SHOCKS, volume_bps: -500 }), true),
    false,
  ],
  [
    'scenario (no change)',
    'scenario',
    scenarioSheet('2026-11', runScenario(base, NO_SHOCKS), false),
    false,
  ],
  [
    'audit ok',
    'audit',
    auditSheet('2026-11', { ok: true, recommendations: 4, events: 6, problems: 0 }),
    false,
  ],
  [
    'audit broken',
    'audit',
    auditSheet('2026-11', { ok: false, recommendations: 4, events: 6, problems: 2 }),
    false,
  ],
  [
    'trend',
    'variance',
    trendSheet('2026-11', [
      { name: 'Travel', months: 8, over: 7, latest_bps: 4000 },
      { name: 'Training', months: 8, over: 1, latest_bps: -500 },
      { name: 'Idle', months: 8, over: 0, latest_bps: null },
    ]),
    true,
  ],
  ['trend (empty)', 'variance', trendSheet('2026-11', []), true],
  ['forecast with baseline', 'forecast', forecastSheet('2026-11', comparison, baseline), false],
  [
    'forecast equal to baseline',
    'forecast',
    forecastSheet('2026-11', comparison, seasonalBaseline(flatMonths, '2026-11')),
    false,
  ],
];

describe('agent wording passes the same guard as model output', () => {
  for (const [name, agent, sheet, trend] of sheets) {
    it(name, async () => {
      const r = await narrateSheet(null, agent, sheet, { question: null, trend });
      expect(r.status).toBe('TEMPLATE');
      expect(r.fact_sheet_hash).toBe(sheet.hash);
      expect(r.headline.text).not.toMatch(/\{\{|NaN|undefined/);
      for (const s of r.statements) expect(s.text).not.toMatch(/\{\{|NaN|undefined/);
    });
  }
  it('the checker finds nothing to object to in any template', async () => {
    const { forecastTemplate, actionsTemplate, scenarioTemplate, auditTemplate, trendTemplate } =
      await import('../src');
    const pairs = [
      [forecastTemplate, sheets[0]],
      [actionsTemplate, sheets[1]],
      [scenarioTemplate, sheets[3]],
      [auditTemplate, sheets[6]],
      [trendTemplate, sheets[8]],
    ] as const;
    for (const [t, s] of pairs)
      expect(
        checkNarrative(t((s as (typeof sheets)[number])[2]), (s as (typeof sheets)[number])[2]),
      ).toEqual([]);
  });
  it('states the real figures', async () => {
    const f = await narrateSheet(null, 'forecast', sheets[0]![2], { question: null });
    expect(f.headline.text).toBe(
      'The latest full-year revenue forecast is ₹1150.00 Cr, ₹50.00 Cr below the previous forecast of ₹1200.00 Cr.',
    );
    expect(f.statements.map((s) => s.text).join(' ')).toContain(
      'Demand outlook changes the forecast by -₹25.00 Cr.',
    );
    const a = await narrateSheet(null, 'actions', sheets[1]![2], { question: null });
    expect(a.headline.text).toContain('4 corrective actions');
    expect(a.headline.text).toContain('₹14.30 Cr as submitted');
    expect(a.headline.text).toContain('₹3.50 Cr of net in-year profit');
    expect(a.statements.map((s) => s.text).join(' ')).toContain(
      'covers 50.00% of the ₹7.00 Cr operating profit gap',
    );
    const t = await narrateSheet(null, 'variance', sheets[8]![2], { question: null, trend: true });
    expect(t.headline.text).toContain(
      'Travel was above budget in 7 of 8 months, which is a recurring pattern',
    );
  });
});

describe('routing', () => {
  const r = (q: string) => routeQuestion(q).map((x) => `${x.agent}:${x.topic}`);
  it('sends each kind of question to the right specialist', () => {
    expect(r('Why is operating profit below budget?')).toEqual(['variance:profit']);
    expect(r('What happened to revenue?')).toEqual(['variance:revenue']);
    expect(r('Which costs are over budget?')).toEqual(['variance:costs']);
    expect(r('How did the forecast change?')).toEqual(['forecast:forecast']);
    expect(r('What if volume falls 10% and material costs rise 3%?')).toEqual([
      'scenario:scenario',
    ]);
    expect(r('What should management do next?')).toEqual(['actions:actions']);
    expect(r('Is the travel overrun a one-off?')).toEqual(['variance:trend']);
    expect(r('Has the approval log been tampered with?')).toEqual(['audit:audit']);
    expect(r('hello')).toEqual(['variance:general']);
  });
  it('keeps a why-question about the forecast with the forecast agent alone', () => {
    expect(r('How did the full-year forecast change, and why?')).toEqual(['forecast:forecast']);
  });
  it('uses two specialists for a compound question, variance first, at most two', () => {
    expect(r('Why is profit below budget and what should we do?')).toEqual([
      'variance:profit',
      'actions:actions',
    ]);
    expect(r('Why is the forecast lower and what should we do?')).toEqual([
      'variance:general',
      'forecast:forecast',
    ]);
    expect(
      routeQuestion('why is profit low, what is the forecast, what should we do, audit').length,
    ).toBe(2);
  });
  it('every agent is described', () => {
    expect(AGENTS.map((a) => a.id)).toEqual([
      'variance',
      'forecast',
      'scenario',
      'actions',
      'audit',
    ]);
    for (const a of AGENTS) expect(a.job.length).toBeGreaterThan(20);
  });
});

describe('what-if parsing', () => {
  const p = (q: string | null) => parseShocks(q);
  it('reads the example from the product brief', () => {
    expect(
      p(
        'What happens to annual EBITDA if sales volume declines another 5% and raw material costs increase 3%?',
      ),
    ).toEqual({
      found: true,
      shocks: { ...NO_SHOCKS, volume_bps: -500, material_cost_bps: 300 },
    });
  });
  it('honours explicit signs and direction words', () => {
    expect(p('what if price +2% and opex -4%').shocks).toEqual({
      ...NO_SHOCKS,
      price_bps: 200,
      opex_bps: -400,
    });
    expect(p('if volume rises 7.5 percent').shocks.volume_bps).toBe(750);
    expect(p('what if material cost falls 10%').shocks.material_cost_bps).toBe(-1000);
  });
  it('ignores absurd or missing numbers', () => {
    expect(p('what if volume falls 80%')).toEqual({ found: false, shocks: NO_SHOCKS });
    expect(p('what if things get worse')).toEqual({ found: false, shocks: NO_SHOCKS });
    expect(p(null).found).toBe(false);
  });
});
