import { createHash } from 'node:crypto';
import type { ScenarioResult, ScenarioShocks } from '@fpa/engine';
import type { BaselineResult, ForecastComparison } from '@fpa/engine';
import { tokensIn } from './guard';
import { generateCore } from './generate';
import { systemPromptFor } from './prompt';
import type { LlmClient } from './llm';
import { cleanQuestion } from './topic';
import type { Topic } from './topic';
import type {
  Basis,
  Fact,
  FactSheet,
  Kind,
  NarrativeDraft,
  NarrativeResult,
  Statement,
} from './types';

export type NarrativeTemplate = (sheet: FactSheet, topic?: Topic) => NarrativeDraft;

// ---------------------------------------------------------------------------------------------
// The specialist agents. Each one owns a body of governed data and a set of calculations. None of them
// calculates in language: they receive a closed list of numbered facts from the engine and word them.
// ---------------------------------------------------------------------------------------------
export type AgentId = 'variance' | 'forecast' | 'actions' | 'scenario' | 'audit';
export interface AgentInfo {
  id: AgentId;
  name: string;
  job: string;
  data: string[];
  screen: string;
}
export const AGENTS: readonly AgentInfo[] = [
  {
    id: 'variance',
    name: 'Variance analysis',
    job: 'Explains budget-versus-actual results: lines, accounts, price, volume, mix and timing, and whether an overrun recurs.',
    data: ['General ledger', 'Sales lines', 'Order book', 'Budget'],
    screen: '/variance',
  },
  {
    id: 'forecast',
    name: 'Forecast intelligence',
    job: 'Compares forecast versions and attributes the change to demand, exchange rate and order timing.',
    data: ['Forecast versions', 'Forecast bridge', 'Demand assumptions'],
    screen: '/forecast',
  },
  {
    id: 'scenario',
    name: 'Scenario simulation',
    job: 'Runs what-if shocks (volume, price, material cost, operating expenses) through the approved model.',
    data: ['Latest forecast', 'Actuals to date'],
    screen: '/forecast#what-if',
  },
  {
    id: 'actions',
    name: 'Corrective action',
    job: 'Assesses proposed actions (overlap, confidence, phasing, cost) and tracks their approval status.',
    data: ['Action library', 'Variance report', 'Approval log'],
    screen: '/actions',
  },
  {
    id: 'audit',
    name: 'Audit and compliance',
    job: 'Checks that the approval log is intact: hash chains, stored statuses and who did what.',
    data: ['Approval events', 'Security log'],
    screen: '/actions',
  },
] as const;
export const agentInfo = (id: AgentId): AgentInfo => AGENTS.find((a) => a.id === id) as AgentInfo;

// ---------------------------------------------------------------------------------------------
// Supervisor routing: deterministic keyword rules. A model never decides which data answers a question.
// ---------------------------------------------------------------------------------------------
export type AgentTopic = Topic | 'scenario' | 'audit';
export interface Route {
  agent: AgentId;
  topic: AgentTopic;
  reason: string;
}
const RULES: Array<{ agent: AgentId; topic: AgentTopic; test: RegExp; reason: string }> = [
  {
    agent: 'variance',
    topic: 'trend',
    test: /recurr|trend|one[- ]?off|one[- ]?time|every month|getting worse|month by month/,
    reason: 'asks whether something recurs',
  },
  {
    agent: 'scenario',
    topic: 'scenario',
    test: /what[- ]?if|scenario|simulat|sensitiv|(volume|price|material|opex|expens)[^%.]{0,40}\d+(\.\d+)?\s*(%|percent|per cent)/,
    reason: 'asks for a what-if',
  },
  {
    agent: 'forecast',
    topic: 'forecast',
    test: /forecast|outlook|full[- ]year|next year|predict|projection|run[- ]rate/,
    reason: 'asks about the forecast',
  },
  {
    agent: 'actions',
    topic: 'actions',
    test: /action|recommend|corrective|what should|what can we do|(?<!who )approv(?!al (?:log|trail|history))|authoris|authoriz|pending|owner/,
    reason: 'asks what to do or about approvals',
  },
  {
    agent: 'audit',
    topic: 'audit',
    test: /audit|hash|chain|tamper|trail|who approved|approval (?:log|history)|integrity|control/,
    reason: 'asks about audit and controls',
  },
];
const VARIANCE_ASK = /\bwhy\b|happen|budget|variance|shortfall|below|above|overrun|miss/;

/** Up to two agents, in a fixed order, with the reason for each. Questions that match nothing go to variance analysis. */
export function routeQuestion(question: string | null | undefined): Route[] {
  const q = (question ?? '').toLowerCase();
  const hits = RULES.filter((r) => r.test.test(q)).map(({ agent, topic, reason }) => ({
    agent,
    topic,
    reason,
  }));
  const varianceTopic = (): Topic =>
    /profit|margin|ebitda/.test(q)
      ? 'profit'
      : /revenue|sales|pric|discount|volume|mix|order|delay|customer|shortfall/.test(q)
        ? 'revenue'
        : /opex|expens|cost|spend|travel|consult|contractor|saving|overrun/.test(q)
          ? 'costs'
          : 'general';
  const onlyTrend = hits.length === 1 && hits[0]?.topic === 'trend';
  const mentionsVariance = VARIANCE_ASK.test(q);
  const out: Route[] = [];
  if (hits.length === 0)
    out.push({
      agent: 'variance',
      topic: varianceTopic(),
      reason: 'default: an actual-versus-budget question',
    });
  else {
    const trend = hits.find((h) => h.topic === 'trend');
    if (trend) out.push(trend);
    else if (mentionsVariance && hits.some((h) => h.agent === 'actions'))
      out.push({
        agent: 'variance',
        topic: varianceTopic(),
        reason: 'asks about the result as well as the response',
      });
    for (const h of hits) if (h.topic !== 'trend') out.push(h);
  }
  void onlyTrend;
  return out.slice(0, 2);
}

// ---------------------------------------------------------------------------------------------
// What-if parsing: percentages typed in a question become shocks. Absent drivers are 0.
// ---------------------------------------------------------------------------------------------
const DOWN = /declin|fall|drop|down|decreas|lower|reduc|fewer|lose|dip|shrink|cut|weak/;
const UP = /rise|increas|up\b|grow|higher|more|gain|inflat|climb|jump/;
const DRIVERS: Array<{ key: keyof ScenarioShocks; term: string; dflt: 1 | -1 }> = [
  { key: 'volume_bps', term: '(?:sales\\s+)?volumes?', dflt: -1 },
  { key: 'price_bps', term: '(?:selling\\s+)?prices?|pricing', dflt: -1 },
  {
    key: 'material_cost_bps',
    term: '(?:raw\\s+)?materials?(?:\\s+costs?)?|input\\s+costs?',
    dflt: 1,
  },
  { key: 'opex_bps', term: 'opex|operating\\s+expenses?|operating\\s+costs?', dflt: 1 },
];
export const NO_SHOCKS: ScenarioShocks = {
  volume_bps: 0,
  price_bps: 0,
  material_cost_bps: 0,
  opex_bps: 0,
};
export function parseShocks(question: string | null | undefined): {
  shocks: ScenarioShocks;
  found: boolean;
} {
  const q = (question ?? '').toLowerCase();
  const shocks = { ...NO_SHOCKS };
  let found = false;
  for (const d of DRIVERS) {
    const m = new RegExp(
      `(?:^|[^a-z])(${d.term})([^%\\d]{0,40}?)([+-]?)\\s*(\\d+(?:\\.\\d+)?)\\s*(?:%|percent|per\\s*cent)`,
    ).exec(q);
    if (!m) continue;
    const pct = Number(m[4]);
    if (!Number.isFinite(pct) || pct > 50) continue;
    const gap = m[2] ?? '';
    const sign =
      m[3] === '-' ? -1 : m[3] === '+' ? 1 : DOWN.test(gap) ? -1 : UP.test(gap) ? 1 : d.dflt;
    shocks[d.key] = sign * Math.round(pct * 100);
    found = true;
  }
  return { shocks, found };
}

// ---------------------------------------------------------------------------------------------
// Fact sheets for the other agents
// ---------------------------------------------------------------------------------------------
function sheetBuilder(period: string) {
  const facts: Fact[] = [];
  const add = (
    key: string,
    label: string,
    value: number,
    unit: Fact['unit'],
    calc_ref: string,
    extra: Partial<Fact> = {},
    basis: Basis = 'CALCULATED',
  ): void => {
    facts.push({ id: `F${facts.length + 1}`, key, label, value, unit, basis, calc_ref, ...extra });
  };
  const done = (): FactSheet => ({
    period,
    entity: null,
    entity_name: null,
    facts,
    hash: createHash('sha256')
      .update(JSON.stringify({ p: period, facts }))
      .digest('hex'),
  });
  return { add, done };
}
const dirOf = (v: number): string => (v < 0 ? 'below' : v > 0 ? 'above' : 'unchanged');

const DRIVER_LABEL: Record<string, string> = {
  DEMAND: 'Demand outlook',
  FX: 'Foreign exchange',
  ORDER_DELAY: 'Delayed customer orders',
};

export function forecastSheet(
  period: string,
  c: ForecastComparison,
  base: BaselineResult | null = null,
): FactSheet {
  const b = sheetBuilder(period);
  const R = 'FCS-CMP-001';
  b.add('fy.latest', 'Latest full-year revenue forecast', c.full_year.latest, 'inr', R);
  b.add('fy.previous', 'Previous full-year revenue forecast', c.full_year.previous, 'inr', R);
  b.add('fy.budget', 'Full-year revenue budget', c.full_year.budget, 'inr', R);
  b.add(
    'change.previous',
    'Forecast change versus previous forecast',
    c.change_vs_previous,
    'inr',
    R,
    {
      direction: dirOf(c.change_vs_previous),
    },
  );
  if (c.change_vs_previous_bps !== null)
    b.add(
      'change.previous_pct',
      'Forecast change versus previous forecast, percent',
      c.change_vs_previous_bps / 100,
      'pct',
      R,
    );
  b.add('change.budget', 'Forecast change versus budget', c.change_vs_budget, 'inr', R, {
    direction: dirOf(c.change_vs_budget),
  });
  b.add('atd', 'Actual revenue to date', c.actual_to_date_latest, 'inr', R);
  b.add('remaining', 'Forecast revenue for the remaining months', c.remaining_latest, 'inr', R);
  if (c.growth_latest_bps !== null)
    b.add(
      'growth.latest',
      'Latest forecast growth over prior year',
      c.growth_latest_bps / 100,
      'pct',
      R,
    );
  if (c.growth_previous_bps !== null)
    b.add(
      'growth.previous',
      'Previous forecast growth over prior year',
      c.growth_previous_bps / 100,
      'pct',
      R,
    );
  for (const [d, v] of Object.entries(c.bridge.by_driver).sort(
    (x, y) => Math.abs(y[1]) - Math.abs(x[1]) || x[0].localeCompare(y[0]),
  ))
    b.add(`driver.${d}`, `${DRIVER_LABEL[d] ?? d} effect on the forecast`, v, 'inr', R, {
      direction: dirOf(v),
    });
  if (base) {
    const B = 'FCS-BSL-001';
    b.add(
      'base.remaining',
      'Run-rate baseline for the remaining months',
      base.remaining.baseline,
      'inr',
      B,
    );
    b.add(
      'base.low',
      'Low end of the run-rate range for the remaining months',
      base.remaining.low,
      'inr',
      B,
    );
    b.add(
      'base.high',
      'High end of the run-rate range for the remaining months',
      base.remaining.high,
      'inr',
      B,
    );
    b.add(
      'base.gap',
      'Submitted forecast for the remaining months minus the run-rate baseline',
      base.remaining.gap,
      'inr',
      B,
      { direction: dirOf(base.remaining.gap) },
    );
    b.add(
      'base.ytd',
      'Year-to-date revenue growth over the same months last year',
      (base.ytd_ratio_bps - 10_000) / 100,
      'pct',
      B,
    );
    b.add(
      'base.outside',
      'Remaining months outside the run-rate range',
      base.outside_months.length,
      'count',
      B,
    );
    b.add('base.months', 'Number of remaining months', base.months.length, 'count', B);
  }
  return b.done();
}

export interface ActionRow {
  title: string;
  status: string;
  gross_inr: number;
  net_in_year_profit_inr: number;
}
/** What the actions agent needs from an assessed portfolio (an engine PortfolioAssessment fits). */
export interface ActionsSummary {
  totals: { gross_inr: number; revenue_impact_inr: number; net_in_year_profit_inr: number };
  gap_inr: number;
  gap_coverage_bps: number | null;
}
export function actionsSheet(
  period: string,
  p: ActionsSummary | null,
  rows: ActionRow[],
): FactSheet {
  const b = sheetBuilder(period);
  const R = 'ACT-IMP-001';
  b.add('count', 'Number of corrective actions proposed', rows.length, 'count', R);
  if (p) {
    b.add('gross', 'Proposed amount as submitted', p.totals.gross_inr, 'inr', R);
    b.add('revenue', 'Of which recovered revenue (timing)', p.totals.revenue_impact_inr, 'inr', R);
    b.add(
      'net',
      'Net in-year profit after overlap, confidence, phasing and cost',
      p.totals.net_in_year_profit_inr,
      'inr',
      R,
    );
    b.add('gap', 'Operating profit gap to budget', p.gap_inr, 'inr', R);
    if (p.gap_coverage_bps !== null)
      b.add('coverage', 'Share of the profit gap closed', p.gap_coverage_bps / 100, 'pct', R);
  }
  const done = rows.filter((r) => r.status === 'AUTHORISED').length;
  const rejected = rows.filter((r) => r.status === 'REJECTED').length;
  b.add('authorised', 'Authorised', done, 'count', R);
  b.add(
    'pending',
    'Awaiting validation or authorisation',
    rows.length - done - rejected,
    'count',
    R,
  );
  [...rows]
    .sort((x, y) => y.net_in_year_profit_inr - x.net_in_year_profit_inr)
    .slice(0, 4)
    .forEach((r, i) => {
      b.add(`action.${i + 1}.gross`, `${r.title}: proposed amount`, r.gross_inr, 'inr', R);
      b.add(
        `action.${i + 1}.net`,
        `${r.title}: net in-year profit`,
        r.net_in_year_profit_inr,
        'inr',
        R,
        {
          direction: r.status,
        },
      );
    });
  return b.done();
}

export function scenarioSheet(period: string, r: ScenarioResult, assumed: boolean): FactSheet {
  const b = sheetBuilder(period);
  const R = 'SCN-WHI-001';
  b.add(
    'assumed',
    'Example scenario used because the question gave no percentages',
    assumed ? 1 : 0,
    'count',
    R,
  );
  for (const [k, label] of [
    ['volume_bps', 'Sales volume shock'],
    ['price_bps', 'Price shock'],
    ['material_cost_bps', 'Material cost shock'],
    ['opex_bps', 'Operating expense shock'],
  ] as const)
    b.add(`shock.${k}`, label, r.shocks[k] / 100, 'pct', R);
  b.add(
    'op.before',
    'Full-year operating profit (EBITDA proxy) before the shocks',
    r.full_year_before.operating_profit,
    'inr',
    R,
  );
  b.add(
    'op.after',
    'Full-year operating profit (EBITDA proxy) after the shocks',
    r.full_year_after.operating_profit,
    'inr',
    R,
  );
  b.add('op.delta', 'Change in full-year operating profit', r.delta.operating_profit, 'inr', R, {
    direction: dirOf(r.delta.operating_profit),
  });
  b.add('rev.delta', 'Change in full-year revenue', r.delta.revenue, 'inr', R, {
    direction: dirOf(r.delta.revenue),
  });
  b.add('mat.delta', 'Change in full-year direct materials cost', r.delta.materials, 'inr', R);
  return b.done();
}

export interface AuditInput {
  ok: boolean;
  recommendations: number;
  events: number;
  problems: number;
}
export function auditSheet(period: string, a: AuditInput): FactSheet {
  const b = sheetBuilder(period);
  const R = 'AUD-CHN-001';
  b.add('intact', 'Approval log verified intact (1 = yes)', a.ok ? 1 : 0, 'count', R);
  b.add('events', 'Entries in the approval log', a.events, 'count', R);
  b.add('recs', 'Recommendations with a history', a.recommendations, 'count', R);
  b.add('problems', 'Problems found', a.problems, 'count', R);
  return b.done();
}

export interface TrendAccount {
  name: string;
  months: number;
  over: number;
  latest_bps: number | null;
}
export function trendSheet(period: string, accounts: TrendAccount[]): FactSheet {
  const b = sheetBuilder(period);
  const R = 'VAR-OPX-001';
  b.add('accounts', 'Discretionary accounts compared', accounts.length, 'count', R);
  [...accounts]
    .sort((x, y) => y.over - x.over || x.name.localeCompare(y.name))
    .slice(0, 3)
    .forEach((a, i) => {
      b.add(`trend.${i + 1}.over`, `${a.name}: months above budget`, a.over, 'count', R);
      b.add(`trend.${i + 1}.months`, `${a.name}: months compared`, a.months, 'count', R);
      if (a.latest_bps !== null)
        b.add(
          `trend.${i + 1}.latest`,
          `${a.name}: latest month versus budget`,
          a.latest_bps / 100,
          'pct',
          R,
          {
            direction: dirOf(a.latest_bps),
          },
        );
    });
  return b.done();
}

// ---------------------------------------------------------------------------------------------
// Deterministic wording. Every template is run through the same guard as model output.
// ---------------------------------------------------------------------------------------------
function kit(sheet: FactSheet) {
  const byKey = new Map(sheet.facts.map((f) => [f.key, f]));
  const T = (key: string, abs = false): string => {
    const f = byKey.get(key);
    return f ? `{{${f.id}${abs ? ':abs' : ''}}}` : '';
  };
  const id = (key: string): string | undefined => byKey.get(key)?.id;
  const mk = (kind: Kind, text: string, ...cited: Array<string | undefined>): Statement => ({
    kind,
    text,
    fact_ids: [...new Set([...tokensIn(text), ...cited.filter((x): x is string => Boolean(x))])],
  });
  const has = (...k: string[]): boolean => k.every((x) => byKey.has(x));
  const val = (key: string): number => byKey.get(key)?.value ?? 0;
  const out = (headline: Statement, rest: Array<Statement | null>): NarrativeDraft => {
    const statements = rest.filter((s): s is Statement => s !== null);
    return { headline, statements: statements.length ? statements : [{ ...headline }] };
  };
  return { T, id, mk, has, val, out };
}
const side = (v: number): string => (v < 0 ? 'below' : v > 0 ? 'above' : 'in line with');

export const forecastTemplate: NarrativeTemplate = (sheet) => {
  const { T, id, mk, has, val, out } = kit(sheet);
  const d = val('change.previous');
  const head = mk(
    'CALCULATED',
    d === 0
      ? `The latest full-year revenue forecast is ${T('fy.latest')}, unchanged from the previous forecast.`
      : `The latest full-year revenue forecast is ${T('fy.latest')}, ${T('change.previous', true)} ${side(d)} the previous forecast of ${T('fy.previous')}.`,
    id('change.previous'),
  );
  const drivers = sheet.facts.filter((f) => f.key.startsWith('driver.'));
  return out(head, [
    has('fy.budget')
      ? mk(
          'CALCULATED',
          `Against the budget of ${T('fy.budget')}, the forecast is ${val('change.budget') === 0 ? 'in line' : `${T('change.budget', true)} ${side(val('change.budget'))}`}.`,
          id('change.budget'),
        )
      : null,
    ...drivers.map((f) =>
      mk(
        'CALCULATED',
        `${f.label.replace(/ effect on the forecast$/, '')} changes the forecast by ${T(f.key)}.`,
        f.id,
      ),
    ),
    has('atd', 'remaining')
      ? mk(
          'CALCULATED',
          `Actual revenue to date is ${T('atd')}, with ${T('remaining')} forecast for the remaining months.`,
        )
      : null,
    has('growth.latest', 'growth.previous')
      ? mk(
          'CALCULATED',
          `Forecast growth over the prior year is ${T('growth.latest')}, compared with ${T('growth.previous')} in the previous forecast.`,
        )
      : null,
    has('base.remaining', 'base.gap', 'base.low', 'base.high')
      ? mk(
          'CALCULATED',
          val('base.gap') === 0
            ? `A simple run-rate baseline for the remaining months is ${T('base.remaining')}, equal to the submitted forecast.`
            : `A simple run-rate baseline, which continues this year's ${T('base.ytd')} growth over last year, puts the remaining months at ${T('base.remaining')} (range ${T('base.low')} to ${T('base.high')}). The submitted forecast is ${T('base.gap', true)} ${side(val('base.gap'))} that baseline, with ${T('base.outside')} of ${T('base.months')} months outside the range.`,
          id('base.gap'),
        )
      : null,
    mk(
      'HYPOTHESIS',
      'The timing of delayed customer orders may move these figures again, and needs to be confirmed with the business.',
    ),
  ]);
};

const STATUS_WORD: Record<string, string> = {
  PROPOSED: 'proposed',
  BUSINESS_VALIDATED: 'validated by the business',
  AUTHORISED: 'authorised',
  REJECTED: 'rejected',
};
export const actionsTemplate: NarrativeTemplate = (sheet) => {
  const { T, id, mk, has, val, out } = kit(sheet);
  if (val('count') === 0)
    return out(
      mk('CALCULATED', 'No corrective actions have been filed for this period yet.', id('count')),
      [],
    );
  const head = has('gross', 'net')
    ? mk(
        'CALCULATED',
        `${T('count')} corrective actions are proposed: ${T('gross')} as submitted, ${T('net')} of net in-year profit after overlap, confidence, phasing and cost.`,
      )
    : mk('CALCULATED', `${T('count')} corrective actions are proposed.`);
  const rows: Statement[] = [];
  for (let i = 1; i <= 4; i++) {
    const net = sheet.facts.find((f) => f.key === `action.${i}.net`);
    if (!net) break;
    const title = net.label.replace(/: net in-year profit$/, '');
    const status = STATUS_WORD[net.direction ?? ''] ?? 'proposed';
    rows.push(
      mk(
        'CALCULATED',
        `${title}: proposed ${T(`action.${i}.gross`)}, net in-year ${T(`action.${i}.net`)} (${status}).`,
      ),
    );
  }
  return out(head, [
    has('revenue') && val('revenue') !== 0
      ? mk(
          'CALCULATED',
          `Of the proposed amount, ${T('revenue')} is recovered revenue timing rather than new demand.`,
        )
      : null,
    has('coverage', 'gap')
      ? mk(
          'CALCULATED',
          `Net in-year profit covers ${T('coverage')} of the ${T('gap')} operating profit gap.`,
        )
      : null,
    ...rows,
    mk(
      'CALCULATED',
      `${T('authorised')} authorised and ${T('pending')} still awaiting validation or authorisation.`,
    ),
    mk(
      'CALCULATED',
      'These are proposed opportunities, not guaranteed savings; nothing changes the forecast until an authorised person approves it.',
      id('count'),
    ),
  ]);
};

export const scenarioTemplate: NarrativeTemplate = (sheet) => {
  const { T, id, mk, val, out } = kit(sheet);
  const parts = [
    ['volume_bps', 'sales volume'],
    ['price_bps', 'price'],
    ['material_cost_bps', 'material cost'],
    ['opex_bps', 'operating expenses'],
  ]
    .filter(([k]) => val(`shock.${k}`) !== 0)
    .map(([k, label]) => `${label} ${T(`shock.${k}`)}`);
  const shocks = parts.length ? parts.join(', ') : 'no change';
  const head = mk(
    'CALCULATED',
    `With ${shocks} applied to the remaining months, full-year operating profit moves by ${T('op.delta')}.`,
    id('op.delta'),
  );
  return out(head, [
    val('assumed') === 1
      ? mk(
          'CALCULATED',
          'The question gave no percentages, so the example scenario from the product brief was used.',
          id('assumed'),
          id('op.delta'),
        )
      : null,
    mk('CALCULATED', `Full-year operating profit goes from ${T('op.before')} to ${T('op.after')}.`),
    mk(
      'CALCULATED',
      `Full-year revenue changes by ${T('rev.delta')} and direct materials cost by ${T('mat.delta')}.`,
    ),
    mk(
      'CALCULATED',
      'Actuals to date are unchanged, direct labour, overheads and operating expenses are treated as fixed unless shocked, and operating profit stands in for EBITDA.',
      id('op.delta'),
    ),
  ]);
};

export const auditTemplate: NarrativeTemplate = (sheet) => {
  const { T, id, mk, val, out } = kit(sheet);
  const ok = val('intact') === 1;
  const head = ok
    ? mk(
        'CALCULATED',
        `The approval log holds ${T('events')} entries across ${T('recs')} recommendations, and every hash chain and stored status verified intact.`,
      )
    : mk(
        'CALCULATED',
        `Verification found ${T('problems')} problems in the approval log, which needs investigation before anything is relied on.`,
      );
  return out(head, [
    mk(
      'CALCULATED',
      'Each entry is append-only and records who acted, in which role, when, and the justification given; the database refuses edits and deletions.',
      id('events'),
    ),
    mk(
      'CALCULATED',
      'The person who proposes or modifies a recommendation cannot also validate or authorise it.',
      id('events'),
    ),
  ]);
};

export const trendTemplate: NarrativeTemplate = (sheet) => {
  const { T, id, mk, has, val, out } = kit(sheet);
  if (!has('trend.1.over'))
    return out(mk('CALCULATED', 'There is no monthly history to compare yet.', id('accounts')), []);
  const name = (n: number): string =>
    (sheet.facts.find((f) => f.key === `trend.${n}.over`)?.label ?? '').replace(
      /: months above budget$/,
      '',
    );
  const line = (n: number): Statement | null => {
    if (!has(`trend.${n}.over`, `trend.${n}.months`)) return null;
    const over = val(`trend.${n}.over`);
    const total = val(`trend.${n}.months`);
    const pattern =
      over * 2 > total ? 'a recurring pattern' : over === 0 ? 'no overrun' : 'closer to a one-off';
    const latest = has(`trend.${n}.latest`)
      ? ` The latest month is ${T(`trend.${n}.latest`, true)} ${side(val(`trend.${n}.latest`))} budget.`
      : '';
    return mk(
      'CALCULATED',
      `${name(n)} was above budget in ${T(`trend.${n}.over`)} of ${T(`trend.${n}.months`)} months, which is ${pattern}.${latest}`,
    );
  };
  return out(line(1) as Statement, [line(2), line(3)]);
};

const DOMAIN: Record<AgentId, string> = {
  variance: "a Finance team's budget-versus-actual review",
  forecast: "a Finance team's review of a revenue forecast and how it changed",
  actions: "a Finance team's review of proposed corrective actions and their approval status",
  scenario: "a Finance team's what-if scenario result",
  audit: "a Finance team's review of its approval audit log",
};
const TEMPLATES: Record<Exclude<AgentId, 'variance'>, NarrativeTemplate> = {
  forecast: forecastTemplate,
  actions: actionsTemplate,
  scenario: scenarioTemplate,
  audit: auditTemplate,
};

/** Word a non-variance fact sheet: the model if one is configured and allowed, else the template. Same guard either way. */
export async function narrateSheet(
  llm: LlmClient | null,
  agent: AgentId,
  sheet: FactSheet,
  opts: { question: string | null; trend?: boolean },
): Promise<NarrativeResult> {
  const question = cleanQuestion(opts.question);
  const template = opts.trend
    ? trendTemplate
    : agent === 'variance'
      ? trendTemplate
      : TEMPLATES[agent];
  const topic: Topic =
    agent === 'forecast' || agent === 'scenario'
      ? 'forecast'
      : agent === 'actions'
        ? 'actions'
        : opts.trend
          ? 'trend'
          : 'general';
  const core = await generateCore(llm, sheet, template, {
    question,
    topic,
    system: systemPromptFor(DOMAIN[agent]),
  });
  return { ...core, question, topic };
}
