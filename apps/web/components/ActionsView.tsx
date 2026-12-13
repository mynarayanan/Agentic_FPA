import type { ActionsData } from '../lib/loaders';
import { STATUS_LABEL, fmtBps, fmtCr, monthLabel } from '../lib/format';
import { ApprovalPanel, GenerateButton } from './ApprovalPanel';
import { Badge, Kpi, Notice, Provenance, Section, PageHeader } from './ui';

interface Assessment {
  gross_inr: number;
  revenue_impact_inr: number;
  profit_gross_inr: number;
  overlap_haircut_inr: number;
  confidence: string;
  risk_adjusted_profit_inr: number;
  phasing_bps: number;
  in_year_profit_inr: number;
  implementation_cost_inr: number;
  net_in_year_profit_inr: number;
  incremental: boolean;
  notes: string[];
}

const tone = (s: string) =>
  (s === 'AUTHORISED' ? 'good' : s === 'REJECTED' ? 'bad' : 'info') as 'good' | 'bad' | 'info';

/** Hides internal reference codes (e.g. VAR-REV-002, ACT-001) from people-facing text. */
const plain = (t: string): string =>
  t
    .replace(/\s*\(?(?:revenue bridge|variance by account)\s+[A-Z]{3}-[A-Z]{3}-\d{3}\)?/gi, (m) =>
      /revenue bridge/i.test(m) ? ' (revenue bridge)' : ' (variance by account)',
    )
    .replace(/\b[A-Z]{3}-\d{3}\b/g, 'another action')
    .replace(/\b[A-Z]{3}-[A-Z]{3}-\d{3}\b/g, '')
    .replace(/\bfact_([a-z_]+)\b/g, (_m, w: string) => w.replace(/_/g, ' '));

/** A source shown in brackets, without doubled brackets when the text already has them. */
const source = (t: string): string =>
  plain(t)
    .trim()
    .replace(/^\(+|\)+$/g, '')
    .trim();

export function ActionsView({ data }: { data: ActionsData }) {
  const t = data.totals;
  const coverage =
    data.gap_inr > 0 ? Math.round((t.net_in_year_profit_inr * 10_000) / data.gap_inr) : null;
  return (
    <>
      <PageHeader eyebrow="Finance / Actions" title="Corrective actions">
        {monthLabel(data.period)} · assessed by the engine, approved by people
      </PageHeader>

      {!data.audit.ok && (
        <Notice kind="error" title="The approval audit log failed its integrity check">
          {data.audit.problems.map((p) => `${p.recommendation_id}: ${p.problem}`).join('; ')}
        </Notice>
      )}

      {data.recommendations.length === 0 ? (
        <>
          <Notice title="No recommendations yet">
            The AI agent has not assessed the action library for this period.
          </Notice>
          <GenerateButton period={data.period} />
        </>
      ) : (
        <>
          <div className="grid grid-4">
            <Kpi
              icon="actions"
              label="Headline potential"
              value={fmtCr(t.headline_inr)}
              sub="Sum of the proposals, as submitted. Mixes revenue and profit."
            />
            <Kpi
              icon="revenue"
              label="Of which recovered revenue"
              value={fmtCr(t.revenue_recovery_inr)}
              sub="Timing, not new demand"
            />
            <Kpi
              icon="profit"
              label="Net in-year profit"
              value={fmtCr(t.net_in_year_profit_inr)}
              sub="After overlap, confidence, phasing and cost"
              tone="good"
            />
            <Kpi
              icon="check"
              label="Share of the profit gap closed"
              value={coverage === null ? 'n/a' : fmtBps(coverage)}
              sub={`Gap ${fmtCr(data.gap_inr)}`}
            />
          </div>

          <Section eyebrow="Recommendations" title="Recommendations">
            <p className="chart-note">
              Open a recommendation to see how its amount becomes in-year profit, the evidence
              behind it, its approval history and the approval buttons. These are proposed
              opportunities, not guaranteed savings. Nothing here changes the forecast or any
              financial system.
            </p>
            <div className="rec-head rec-head-cols" aria-hidden="true">
              <span>Recommendation</span>
              <span className="num">Proposed</span>
              <span className="num">Net in-year profit</span>
              <span>Status</span>
            </div>
            <div className="rec-list">
              {data.recommendations.map(({ rec, events, chainOk }, i) => {
                const a = rec.assessment as Assessment;
                return (
                  <details key={rec.id} className="card rec">
                    <summary>
                      <span className="rec-head">
                        <span>
                          <strong>{i + 1}.</strong> {rec.title}
                          <span className="muted" style={{ display: 'block', fontWeight: 400 }}>
                            Owner: {rec.owner_role}
                          </span>
                        </span>
                        <span className="num">{fmtCr(rec.amount_inr)}</span>
                        <span className="num">{fmtCr(a.net_in_year_profit_inr)}</span>
                        <span>
                          <Badge tone={tone(rec.status)}>
                            {STATUS_LABEL[rec.status] ?? rec.status}
                          </Badge>
                          {rec.revision > 1 && (
                            <span className="muted" style={{ display: 'block', fontWeight: 400 }}>
                              revision {rec.revision}
                            </span>
                          )}
                          <span className="muted" style={{ display: 'block', fontWeight: 400 }}>
                            {rec.awaiting}
                          </span>
                        </span>
                      </span>
                    </summary>
                    <div className="grid grid-2" style={{ marginTop: 12 }}>
                      <div>
                        <h3>How the proposed amount becomes in-year profit</h3>
                        <ol className="steps">
                          <li>
                            Proposed: {fmtCr(a.gross_inr)}
                            {a.revenue_impact_inr > 0 ? ' of recovered revenue' : ''}
                          </li>
                          <li>As profit: {fmtCr(a.profit_gross_inr)}</li>
                          <li>
                            After overlap with other actions:{' '}
                            {fmtCr(a.profit_gross_inr - a.overlap_haircut_inr)}
                          </li>
                          <li>
                            At {a.confidence.toLowerCase()} confidence:{' '}
                            {fmtCr(a.risk_adjusted_profit_inr)}
                          </li>
                          <li>
                            Phased into this year ({fmtBps(a.phasing_bps)}):{' '}
                            {fmtCr(a.in_year_profit_inr)}
                          </li>
                          <li>
                            Less implementation cost {fmtCr(a.implementation_cost_inr)}:{' '}
                            <strong>{fmtCr(a.net_in_year_profit_inr)}</strong>
                          </li>
                        </ol>
                        {a.notes.length > 0 && (
                          <>
                            <h3>Things to know</h3>
                            <ul>
                              {a.notes.map((n) => (
                                <li key={n}>{plain(n)}</li>
                              ))}
                            </ul>
                          </>
                        )}
                      </div>
                      <div>
                        <h3>Evidence from the data</h3>
                        <ul>
                          {rec.evidence.map((e) => (
                            <li key={e.label}>
                              {e.label}:{' '}
                              {[
                                e.value_inr !== null ? fmtCr(e.value_inr) : null,
                                e.count !== null ? `${e.count} items` : null,
                                e.bps !== null ? `${e.bps} bps` : null,
                              ]
                                .filter(Boolean)
                                .join(', ')}{' '}
                              <span className="muted">({source(e.source)})</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                    <h3>
                      Approval history{' '}
                      {chainOk ? (
                        <Badge tone="good">chain intact</Badge>
                      ) : (
                        <Badge tone="bad">chain broken</Badge>
                      )}
                    </h3>
                    <div className="table-wrap">
                      <table>
                        <caption className="visually-hidden">
                          Approval history for recommendation {i + 1}
                        </caption>
                        <thead>
                          <tr>
                            <th scope="col">#</th>
                            <th scope="col">When</th>
                            <th scope="col">Event</th>
                            <th scope="col">Who</th>
                            <th scope="col">Result</th>
                            <th scope="col">Justification</th>
                          </tr>
                        </thead>
                        <tbody>
                          {events.map((e) => (
                            <tr key={e.n}>
                              <td>{e.n}</td>
                              <td>{e.at.replace('T', ' ').slice(0, 19)}</td>
                              <td>{e.type}</td>
                              <td>
                                {e.actor_id} <span className="muted">({e.actor_role})</span>
                              </td>
                              <td>
                                {e.from_state ? `${e.from_state} → ` : ''}
                                {e.to_state}
                              </td>
                              <td>{e.justification ?? ''}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <h3>Take action</h3>
                    <ApprovalPanel id={rec.id} status={rec.status} />
                  </details>
                );
              })}
            </div>
          </Section>
          <Section eyebrow="Refresh" title="Generate again">
            <GenerateButton period={data.period} />
          </Section>
        </>
      )}
      <Provenance refs={[{ id: 'ACT-IMP-001', version: '1.0.0' }]} />
    </>
  );
}
