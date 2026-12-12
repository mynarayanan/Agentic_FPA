import type { CockpitData } from '../lib/loaders';
import { STATUS_LABEL, fmtBps, fmtCr, monthLabel, tone } from '../lib/format';
import { NarrativePanel } from './NarrativePanel';
import {
  Badge,
  Kpi,
  PageHeader,
  ProgressBar,
  Provenance,
  Section,
  StatusList,
  StepList,
} from './ui';

const verdict = (v: number, kind: 'income' | 'cost'): string =>
  v === 0 ? 'On budget' : (kind === 'income') === v > 0 ? 'Favourable' : 'Adverse';
const LEVEL = {
  critical: { label: 'Critical', tone: 'bad' },
  warning: { label: 'Warning', tone: 'warn' },
  info: { label: 'Info', tone: 'info' },
} as const;

export function CockpitView({ data }: { data: CockpitData }) {
  const { report, forecast, alerts } = data;
  const p = report.pnl;
  const f = forecast.comparison;
  const total = data.recommendations.length;
  const authorised = data.statusCounts.AUTHORISED ?? 0;
  const pending = (data.statusCounts.PROPOSED ?? 0) + (data.statusCounts.BUSINESS_VALIDATED ?? 0);
  const good = [
    ...(p.otherOperatingCosts.favourable && p.otherOperatingCosts.variance !== 0
      ? [{ label: 'Other operating costs', variance: p.otherOperatingCosts.variance }]
      : []),
    ...report.accounts
      .filter((a) => a.favourable && a.variance !== 0)
      .map((a) => ({ label: a.name ?? a.account_id, variance: a.variance })),
  ]
    .sort((x, y) => Math.abs(y.variance) - Math.abs(x.variance))
    .slice(0, 5);
  return (
    <>
      <PageHeader eyebrow="Finance / Cockpit" title="Finance cockpit">
        {monthLabel(data.period)}, group · actual versus budget · FY27 (April 2026 to March 2027)
      </PageHeader>

      <div className="grid grid-4">
        <Kpi
          icon="revenue"
          label="Revenue"
          value={fmtCr(p.revenue.actual)}
          sub={`Budget ${fmtCr(p.revenue.budget)} · ${fmtCr(p.revenue.variance, { signed: true })} (${fmtBps(p.revenue.variance_bps, { signed: true })})`}
          tone={tone(p.revenue.variance, 'income')}
          verdict={verdict(p.revenue.variance, 'income')}
        />
        <Kpi
          icon="cost"
          label="Operating expenses"
          value={fmtCr(p.opex.actual)}
          sub={`Budget ${fmtCr(p.opex.budget)} · ${fmtCr(p.opex.variance, { signed: true })} (${fmtBps(p.opex.variance_bps, { signed: true })})`}
          tone={tone(p.opex.variance, 'cost')}
          verdict={verdict(p.opex.variance, 'cost')}
        />
        <Kpi
          icon="profit"
          label="Operating profit"
          value={fmtCr(p.operatingProfit.actual)}
          sub={`Budget ${fmtCr(p.operatingProfit.budget)} · ${fmtCr(p.operatingProfit.variance, { signed: true })}`}
          tone={tone(p.operatingProfit.variance, 'income')}
          verdict={verdict(p.operatingProfit.variance, 'income')}
        />
        <Kpi
          icon="forecast"
          label="Full-year forecast"
          value={fmtCr(f.full_year.latest)}
          sub={`Previous ${fmtCr(f.full_year.previous)} · ${fmtCr(f.change_vs_previous, { signed: true })} (${fmtBps(f.change_vs_previous_bps, { signed: true })})`}
          tone={tone(f.change_vs_previous, 'income')}
          verdict={verdict(f.change_vs_previous, 'income')}
        />
      </div>

      <div className="grid grid-split" style={{ marginTop: 22 }}>
        <div className="card">
          <div className="card-head">
            <div>
              <div className="eyebrow">Needs attention</div>
              <h2>What to look at first</h2>
            </div>
            <span className="count">{String(alerts.length).padStart(2, '0')} ITEMS</span>
          </div>
          {alerts.length === 0 ? (
            <p className="muted">Nothing needs attention.</p>
          ) : (
            <StepList
              rows={alerts.map((a) => ({
                key: a.text,
                label: <a href={a.href}>{a.text}</a>,
                status: LEVEL[a.level].label,
                tone: LEVEL[a.level].tone,
              }))}
            />
          )}
        </div>

        <div className="card">
          <div className="card-head">
            <div>
              <div className="eyebrow">Decision readiness</div>
              <h2>Approvals and controls</h2>
            </div>
            <span className="pill">{pending > 0 ? 'In review' : 'Up to date'}</span>
          </div>
          <div className="big-number">
            {authorised}
            <small>of {total} recommendations authorised</small>
          </div>
          <ProgressBar
            percent={total === 0 ? 0 : (authorised * 100) / total}
            label="Recommendations authorised"
          />
          <StatusList
            rows={[
              {
                key: 'data',
                icon: 'database',
                label: 'Ledger and forecast data',
                status: 'Loaded',
                tone: 'good',
              },
              {
                key: 'bridge',
                icon: 'forecast',
                label: 'Forecast drivers',
                status: f.bridge.reconciles ? 'Reconciled' : 'Not reconciled',
                tone: f.bridge.reconciles ? 'good' : 'bad',
              },
              {
                key: 'audit',
                icon: 'shield',
                label: 'Approval audit log',
                status: data.audit.ok ? 'Chain intact' : 'Problems found',
                tone: data.audit.ok ? 'good' : 'bad',
              },
              {
                key: 'ai',
                icon: 'sparkles',
                label: 'AI writer',
                status: data.aiConfigured ? 'Configured · token required' : 'Not configured',
                tone: data.aiConfigured ? 'good' : 'neutral',
              },
            ]}
          />
        </div>
      </div>

      <Section eyebrow="What happened" title="Plain-language summary">
        <NarrativePanel initial={data.narrative} period={data.period} />
      </Section>

      <Section eyebrow="Positives" title="What is going well">
        {good.length === 0 ? (
          <p className="muted">No favourable movements against budget this month.</p>
        ) : (
          <ul className="steps">
            {good.map((g) => (
              <li key={g.label}>
                <strong>{g.label}</strong>: {fmtCr(Math.abs(g.variance))} better than budget
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section
        eyebrow="Pending decisions"
        title="Recommendations and their status"
        aside={<a href="/actions">Open the Actions screen</a>}
      >
        {data.recommendations.length === 0 ? (
          <p className="muted">
            No recommendations have been filed for {monthLabel(data.period)} yet.
          </p>
        ) : (
          <div className="table-wrap">
            <table>
              <caption className="visually-hidden">
                Recommendations and their approval status
              </caption>
              <thead>
                <tr>
                  <th scope="col">Recommendation</th>
                  <th scope="col">Owner</th>
                  <th scope="col" className="num">
                    Net in-year profit
                  </th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {data.recommendations.map((r, i) => (
                  <tr key={r.id}>
                    <th scope="row">
                      {i + 1}. {r.title}
                    </th>
                    <td>{r.owner_role}</td>
                    <td className="num">
                      {fmtCr(
                        (r.assessment as { net_in_year_profit_inr: number }).net_in_year_profit_inr,
                      )}
                    </td>
                    <td>
                      <Badge
                        tone={
                          r.status === 'AUTHORISED'
                            ? 'good'
                            : r.status === 'REJECTED'
                              ? 'bad'
                              : 'info'
                        }
                      >
                        {STATUS_LABEL[r.status] ?? r.status}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
      <Provenance refs={[...report.calc_refs, ...forecast.calc_refs]} />
    </>
  );
}
