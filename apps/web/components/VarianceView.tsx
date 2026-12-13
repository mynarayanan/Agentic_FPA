import type { VarianceData } from '../lib/loaders';
import { fmtBps, fmtCr, monthLabel, monthShort } from '../lib/format';
import { bridgeHierarchy } from '@fpa/engine';
import { BridgeTree } from './BridgeTree';
import { CostAccounts } from './CostAccounts';
import { PeriodEntityForm } from './Controls';
import { PnlTree } from './PnlTree';
import { Sparkline, Waterfall } from './charts';
import { Provenance, Section, PageHeader } from './ui';

export function VarianceView({ data }: { data: VarianceData }) {
  const { report, controls } = data;
  const nm = report.names;
  const b = report.revenue_bridge;
  const entityName = data.entity
    ? (nm?.entities[data.entity] ?? data.entity)
    : 'Group (all entities)';
  return (
    <>
      <PageHeader eyebrow="Finance / Variance" title="Variance investigation">
        {monthLabel(data.period)} · {entityName} · actual versus budget
      </PageHeader>
      <PeriodEntityForm
        controls={controls}
        period={data.period}
        entity={data.entity}
        action="/variance"
      />

      <Section eyebrow="Actual vs budget" title="Profit and loss">
        <PnlTree report={report} />
      </Section>

      {b ? (
        <Section eyebrow="Revenue bridge" title="Revenue bridge: budget to actual" id="bridge">
          <div className="grid grid-chart">
            <div className="card">
              <Waterfall
                title={`Revenue bridge for ${monthLabel(data.period)}: budget ${fmtCr(b.budget)} to actual ${fmtCr(b.actual)}`}
                items={[
                  { label: 'Budget', value: b.budget, kind: 'total' },
                  { label: 'Timing', value: b.timing, kind: 'delta' },
                  { label: 'Price', value: b.price, kind: 'delta' },
                  { label: 'Volume', value: b.volume, kind: 'delta' },
                  { label: 'Mix', value: b.mix, kind: 'delta' },
                  { label: 'Actual', value: b.actual, kind: 'total' },
                ]}
              />
            </div>
            <div>
              <div className="table-wrap">
                <table>
                  <caption className="visually-hidden">Revenue bridge components</caption>
                  <thead>
                    <tr>
                      <th scope="col">Driver</th>
                      <th scope="col" className="num">
                        Effect
                      </th>
                      <th scope="col">Meaning</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <th scope="row">Timing</th>
                      <td className="num">{fmtCr(b.timing, { signed: true })}</td>
                      <td>Orders delivered after the period</td>
                    </tr>
                    <tr>
                      <th scope="row">Price</th>
                      <td className="num">{fmtCr(b.price, { signed: true })}</td>
                      <td>Discounting against budget price</td>
                    </tr>
                    <tr>
                      <th scope="row">Volume</th>
                      <td className="num">{fmtCr(b.volume, { signed: true })}</td>
                      <td>Fewer or more units at the budgeted mix</td>
                    </tr>
                    <tr>
                      <th scope="row">Mix</th>
                      <td className="num">{fmtCr(b.mix, { signed: true })}</td>
                      <td>Shift between products</td>
                    </tr>
                    <tr>
                      <th scope="row">Total</th>
                      <td className="num">{fmtCr(b.total, { signed: true })}</td>
                      <td>Equals actual minus budget exactly</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
          <h3>Where it happened: entity, business unit, then product</h3>
          <BridgeTree
            tree={bridgeHierarchy(b.cells, b.sku_cells)}
            entities={nm?.entities ?? {}}
            bus={nm?.bus ?? {}}
            products={nm?.products ?? {}}
            totals={b}
            single={!!data.entity}
          />
        </Section>
      ) : (
        <p className="muted">
          Line-level sales detail is only available for the latest period, so the revenue bridge is
          not shown for {monthLabel(data.period)}.
        </p>
      )}

      <Section eyebrow="Cost accounts" title="Cost accounts versus budget">
        <CostAccounts accounts={report.accounts.filter((a) => a.type !== 'REVENUE')} />
      </Section>

      <Section
        eyebrow="Trend"
        title="Is the overrun a one-off? Discretionary spend versus budget by month"
        id="trend"
      >
        <div className="table-wrap">
          <table>
            <caption className="visually-hidden">
              Monthly variance of discretionary accounts, April to the latest closed month
            </caption>
            <thead>
              <tr>
                <th scope="col">Account</th>
                <th scope="col">Trend</th>
                {data.trend[0]?.points.map((pt) => (
                  <th scope="col" className="num" key={pt.period}>
                    {monthShort(pt.period)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.trend.map((a) => (
                <tr key={a.account_id}>
                  <th scope="row">{a.name}</th>
                  <td>
                    <Sparkline
                      values={a.points.map((x) => x.variance_bps ?? 0)}
                      label={`${a.name}: overrun as a percentage of budget, by month`}
                    />
                  </td>
                  {a.points.map((pt) => (
                    <td className={`num ${pt.variance_inr > 0 ? 'bad' : ''}`} key={pt.period}>
                      {fmtBps(pt.variance_bps, { signed: true })}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="chart-note">
          Percent over budget each month (group). A rising line means the overrun is growing, not a
          one-off.
        </p>
      </Section>
      <Provenance refs={report.calc_refs} />
    </>
  );
}
