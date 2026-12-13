import { DEFAULT_CONFIG } from '@fpa/audit';
import {
  overrunTrend,
  scenarioFor,
  forecastData,
  listRecommendations,
  verifyAudit,
  view,
  variancePayload,
} from '@fpa/db';
import type { Db } from '@fpa/db';
import { roundDiv } from '@fpa/engine';
import type { VarianceReport } from '@fpa/engine';
import {
  actionsSheet,
  agentInfo,
  auditSheet,
  buildFactSheet,
  forecastSheet,
  generateNarrative,
  narrateSheet,
  parseShocks,
  routeQuestion,
  scenarioSheet,
  trendSheet,
} from '@fpa/narrative';
import type { AgentId, Fact, LlmClient, NarrativeResult, Route } from '@fpa/narrative';
import { SCENARIO_DEFAULT_BPS } from './scenario-defaults';

export interface AgentRun {
  agent: AgentId;
  name: string;
  screen: string;
  topic: string;
  reason: string;
  /** What the agent did, in order, for the "how was this answered" view. */
  steps: string[];
  answer: NarrativeResult;
  facts: Fact[];
}
export interface Supervised {
  question: string;
  period: string;
  routed: Route[];
  runs: AgentRun[];
}
type Fail = { status: number; error: string };

/**
 * The supervisor: routes a question to specialist agents by fixed rules, gives each the engine's figures for
 * its own domain, and returns their guarded answers with a trace. It never calculates and never edits data.
 */
export async function supervise(
  db: Db,
  llm: LlmClient | null,
  q: { question: string; period: string | null; entity: string | null },
): Promise<Supervised | Fail> {
  const routed = routeQuestion(q.question);
  const runs: AgentRun[] = [];
  let period = q.period ?? '';
  for (const r of routed) {
    const info = agentInfo(r.agent);
    const steps = [`Routed here because the question ${r.reason}.`];
    let answer: NarrativeResult;
    let facts: Fact[];
    if (r.agent === 'variance' && r.topic !== 'trend') {
      const { status, body } = await variancePayload(db, { period: q.period, entity: q.entity });
      if (status !== 200) return { status, error: (body as { error?: string }).error ?? 'no data' };
      const report = body as VarianceReport;
      period = report.period;
      steps.push(
        `Read actual and budget ledger for ${report.period}${report.entity_id ? ` (${report.entity_id})` : ''}.`,
      );
      steps.push('Engine calculated the lines, accounts and revenue bridge.');
      answer = await generateNarrative(llm, report, { question: q.question });
      facts = buildFactSheet(report).facts;
    } else if (r.agent === 'variance') {
      const trend = await overrunTrend(db);
      steps.push('Read the monthly discretionary spend against budget.');
      const sheet = trendSheet(
        period,
        trend.map((a) => ({
          name: a.name,
          months: a.points.length,
          over: a.points.filter((p) => p.variance_inr > 0).length,
          latest_bps: a.points[a.points.length - 1]?.variance_bps ?? null,
        })),
      );
      answer = await narrateSheet(llm, 'variance', sheet, { question: q.question, trend: true });
      facts = sheet.facts;
    } else if (r.agent === 'forecast') {
      const f = await forecastData(db);
      steps.push(
        'Compared the budget, previous and latest forecast versions and the forecast bridge, then checked the months to come against a run-rate baseline.',
      );
      const sheet = forecastSheet(period, f.comparison, f.baseline);
      answer = await narrateSheet(llm, 'forecast', sheet, { question: q.question });
      facts = sheet.facts;
    } else if (r.agent === 'scenario') {
      const { shocks, found } = parseShocks(q.question);
      steps.push(
        found
          ? 'Read the percentages from the question and ran them through the approved what-if model.'
          : 'The question gave no percentages: ran the example scenario through the approved what-if model.',
      );
      const out = await scenarioFor(db, found ? shocks : SCENARIO_DEFAULT_BPS);
      const sheet = scenarioSheet(period, out.result, !found);
      answer = await narrateSheet(llm, 'scenario', sheet, { question: q.question });
      facts = sheet.facts;
    } else if (r.agent === 'actions') {
      const recs = (await listRecommendations(db, period ? { period } : {})).map((x) =>
        view(x, DEFAULT_CONFIG),
      );
      steps.push('Read the proposed actions, their engine assessment and approval status.');
      const rows = recs.map((x) => {
        const a = x.assessment as { gross_inr: number; net_in_year_profit_inr: number };
        return {
          title: x.title,
          status: x.status,
          gross_inr: a.gross_inr,
          net_in_year_profit_inr: a.net_in_year_profit_inr,
        };
      });
      let summary = null;
      if (recs.length > 0) {
        const rep = await variancePayload(db, { period: q.period, entity: null });
        const gap =
          rep.status === 200
            ? Math.max(0, -(rep.body as VarianceReport).pnl.operatingProfit.variance)
            : 0;
        const sum = (
          f: (a: {
            gross_inr: number;
            revenue_impact_inr: number;
            net_in_year_profit_inr: number;
          }) => number,
        ) => recs.reduce((s, x) => s + f(x.assessment as never), 0);
        const net = sum((a) => a.net_in_year_profit_inr);
        summary = {
          totals: {
            gross_inr: sum((a) => a.gross_inr),
            revenue_impact_inr: sum((a) => a.revenue_impact_inr),
            net_in_year_profit_inr: net,
          },
          gap_inr: gap,
          gap_coverage_bps: gap > 0 ? roundDiv(BigInt(net) * 10000n, BigInt(gap)) : null,
        };
      }
      const sheet = actionsSheet(period, summary, rows);
      answer = await narrateSheet(llm, 'actions', sheet, { question: q.question });
      facts = sheet.facts;
    } else {
      const a = await verifyAudit(db);
      steps.push('Replayed every approval log and checked each hash chain and stored status.');
      const sheet = auditSheet(period, {
        ok: a.ok,
        recommendations: a.recommendations,
        events: a.events,
        problems: a.problems.length,
      });
      answer = await narrateSheet(llm, 'audit', sheet, { question: q.question });
      facts = sheet.facts;
    }
    steps.push(
      answer.status === 'TEMPLATE'
        ? 'Worded the result with fixed rules (no AI configured for your role).'
        : answer.status === 'FALLBACK'
          ? 'The AI wording was rejected by the number check, so fixed rules were used.'
          : 'AI worded the result.',
    );
    steps.push(
      'Number check passed: every figure shown is one of the engine figures listed under Evidence.',
    );
    runs.push({
      agent: r.agent,
      name: info.name,
      screen: info.screen,
      topic: r.topic,
      reason: r.reason,
      steps,
      answer,
      facts,
    });
  }
  return { question: q.question, period, routed, runs };
}
