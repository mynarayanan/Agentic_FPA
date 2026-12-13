import type { ForecastScreenData } from '../lib/loaders';
import { fmtBps, fmtCr, monthLabel, monthShort, tone } from '../lib/format';
import { ScenarioPanel } from './ScenarioPanel';
import { LineChart, Waterfall } from './charts';
import type { BaselineResult } from '@fpa/engine';
import { Badge, Kpi, Provenance, Section, PageHeader } from './ui';

const DRIVER_LABEL: Record<string, string> = { DEMAND: 'Demand', FX: 'FX', ORDER_DELAY: 'Delays' };
const LINE_LABEL: Record<string, string> = {
  'DEMAND|PRICE': 'Price discounting (actual)',
  'DEMAND|VOLUME': 'Sales volume (actual)',
  'DEMAND|MIX': 'Product mix (actual)',
  'DEMAND|OUTLOOK': 'Lower demand expected',
  'FX|RATE': 'Weaker exchange rates',
  'ORDER_DELAY|TIMING': 'Orders slipping between months',
  'ORDER_DELAY|SLIPPAGE': 'Orders moved past the year end',
};

export function ForecastView({ data }: { data: ForecastScreenData }) {
  const f = data.forecast.comparison;
  const closedIdx = f.months.findIndex((m) => m.period === data.forecast.closed_through);
  return (
    <>
      <PageHeader eyebrow="Finance / Forecast" title="Forecast intelligence">
        FY27 revenue by version · actuals closed through {monthLabel(data.forecast.closed_through)}
      </PageHeader>

      <div className="grid grid-4">
        <Kpi icon="profit" label="Budget" value={fmtCr(f.full_year.budget)} sub="Full year" />
        <Kpi
          icon="clock"
          label="Previous forecast"
          value={fmtCr(f.full_year.previous)}
          sub={`Growth vs last year ${fmtBps(f.growth_previous_bps, { signed: true })}`}
        />
        <Kpi
          icon="forecast"
          label="Latest forecast"
          value={fmtCr(f.full_year.latest)}
          sub={`${fmtCr(f.change_vs_previous, { signed: true })} (${fmtBps(f.change_vs_previous_bps, { signed: true })}) vs previous · growth ${fmtBps(f.growth_latest_bps, { signed: true })}`}
          tone={tone(f.change_vs_previous, 'income')}
          verdict={
            f.change_vs_previous === 0
              ? 'Unchanged'
              : f.change_vs_previous < 0
                ? 'Reduced'
                : 'Raised'
          }
        />
        <Kpi
          icon="check"
          label="Of which actual to date"
          value={fmtCr(f.actual_to_date_latest)}
          sub={`${fmtCr(f.remaining_latest)} still to come`}
        />
      </div>

      <Section eyebrow="Versions" title="Monthly revenue by version">
        <div className="card">
          <LineChart
            title="Monthly revenue: budget, previous forecast, latest forecast and prior year"
            labels={f.months.map((m) => monthShort(m.period))}
            markerAfter={closedIdx}
            series={[
              { name: 'Budget', values: f.months.map((m) => m.budget) },
              { name: 'Previous forecast', values: f.months.map((m) => m.previous) },
              { name: 'Latest forecast (actuals to date)', values: f.months.map((m) => m.latest) },
              { name: 'Prior year', values: f.months.map((m) => m.prior_year) },
            ]}
          />
        </div>
      </Section>

      {data.forecast.baseline && <BaselineSection b={data.forecast.baseline} />}

      <Section
        title="Why did the forecast change?"
        aside={
          <Badge tone={f.bridge.reconciles ? 'good' : 'bad'}>
            {f.bridge.reconciles
              ? 'Drivers add up to the change, month by month'
              : `Does not reconcile: ${f.bridge.unreconciled_periods.join(', ')}`}
          </Badge>
        }
      >
        <div className="grid grid-chart">
          <div className="card">
            <Waterfall
              title={`Forecast bridge: previous ${fmtCr(f.full_year.previous)} to latest ${fmtCr(f.full_year.latest)}`}
              items={[
                { label: 'Previous', value: f.full_year.previous, kind: 'total' },
                ...Object.entries(f.bridge.by_driver).map(([d, v]) => ({
                  label: DRIVER_LABEL[d] ?? d,
                  value: v,
                  kind: 'delta' as const,
                })),
                { label: 'Latest', value: f.full_year.latest, kind: 'total' },
              ]}
            />
          </div>
          <div className="table-wrap">
            <table>
              <caption className="visually-hidden">
                Forecast change by driver, split into actuals to date and months still to come
              </caption>
              <thead>
                <tr>
                  <th scope="col">Driver</th>
                  <th scope="col" className="num">
                    Already happened
                  </th>
                  <th scope="col" className="num">
                    Still to come
                  </th>
                  <th scope="col" className="num">
                    Total
                  </th>
                </tr>
              </thead>
              <tbody>
                {f.bridge.lines.map((l) => (
                  <tr key={`${l.driver}${l.sub_driver}`}>
                    <th scope="row">
                      {LINE_LABEL[`${l.driver}|${l.sub_driver}`] ?? `${l.driver} ${l.sub_driver}`}
                    </th>
                    <td className="num">{fmtCr(l.actual_to_date, { signed: true })}</td>
                    <td className="num">{fmtCr(l.remaining, { signed: true })}</td>
                    <td className="num">{fmtCr(l.total, { signed: true })}</td>
                  </tr>
                ))}
                <tr>
                  <th scope="row">Total change</th>
                  <td className="num" />
                  <td className="num" />
                  <td className="num">
                    <strong>{fmtCr(f.bridge.total, { signed: true })}</strong>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </Section>

      <Section eyebrow="Assumptions" title="Assumptions that moved">
        <div className="grid grid-chart">
          <div className="table-wrap">
            <table>
              <caption className="visually-hidden">
                Assumed revenue growth by business unit, by forecast version
              </caption>
              <thead>
                <tr>
                  <th scope="col">Business unit</th>
                  <th scope="col" className="num">
                    Budget growth
                  </th>
                  <th scope="col" className="num">
                    Previous
                  </th>
                  <th scope="col" className="num">
                    Latest
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.forecast.demand_assumptions.map((d) => (
                  <tr key={d.bu_id}>
                    <th scope="row">{d.bu_name}</th>
                    <td className="num">{fmtBps(d.budget_bps)}</td>
                    <td className="num">{fmtBps(d.previous_bps)}</td>
                    <td className={`num ${d.latest_bps !== d.previous_bps ? 'bad' : ''}`}>
                      {fmtBps(d.latest_bps)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="table-wrap">
            <table>
              <caption className="visually-hidden">
                Manual planner overrides in the latest forecast
              </caption>
              <thead>
                <tr>
                  <th scope="col">Month</th>
                  <th scope="col">Where</th>
                  <th scope="col" className="num">
                    Adjustment
                  </th>
                  <th scope="col">Who and why</th>
                </tr>
              </thead>
              <tbody>
                {data.forecast.planner_overrides.map((o) => (
                  <tr key={`${o.period}${o.entity_id}${o.bu_id}`}>
                    <th scope="row">{monthLabel(o.period)}</th>
                    <td>
                      {o.entity_id} / {o.bu_id}
                    </td>
                    <td className="num">{fmtCr(o.delta_inr, { signed: true })}</td>
                    <td>
                      {o.role}: {o.reason}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <p className="chart-note">
          Overrides are manual changes by planners, already inside the demand figures above. Showing
          them keeps judgement visible.
        </p>
      </Section>

      <Section eyebrow="Scenario" title="What if…?">
        <ScenarioPanel initial={data.scenario} />
      </Section>
      <Provenance refs={[...data.forecast.calc_refs, ...data.scenario.calc_refs]} />
    </>
  );
}

const POSITION: Record<BaselineResult['position'], { text: string; tone: 'good' | 'info' }> = {
  BELOW_RANGE: { text: 'Submitted forecast is below the run-rate range', tone: 'info' },
  WITHIN_RANGE: { text: 'Submitted forecast is within the run-rate range', tone: 'good' },
  ABOVE_RANGE: { text: 'Submitted forecast is above the run-rate range', tone: 'info' },
};

/** An independent, deliberately simple cross-check of the months still to come (FCS-BSL-001). */
function BaselineSection({ b }: { b: BaselineResult }) {
  const pos = POSITION[b.position];
  return (
    <Section
      eyebrow="Independent check"
      title="Months still to come: run-rate baseline"
      aside={<Badge tone={pos.tone}>{pos.text}</Badge>}
    >
      <div className="card">
        <p>
          <strong>How this is worked out.</strong> Each remaining month is the same month last year
          multiplied by how this year is running against last year so far (
          {fmtBps(b.ytd_ratio_bps - 10_000, { signed: true })} year to date,{' '}
          {fmtBps(b.recent_ratio_bps - 10_000, { signed: true })} over the last {b.recent_months}{' '}
          months). It is a statistical cross-check built only from revenue history, not a forecast
          of orders, prices or exchange rates. A gap means &ldquo;this needs an explanation&rdquo;,
          not &ldquo;the forecast is wrong&rdquo;.
        </p>
        <LineChart
          title="Remaining months: run-rate baseline and range against the submitted forecast"
          labels={b.months.map((m) => monthShort(m.period))}
          series={[
            { name: 'Run-rate baseline', values: b.months.map((m) => m.baseline) },
            { name: 'Low end of range', values: b.months.map((m) => m.low) },
            { name: 'Submitted forecast', values: b.months.map((m) => m.submitted) },
            { name: 'Prior year', values: b.months.map((m) => m.prior_year) },
          ]}
        />
      </div>
      <div className="table-wrap">
        <table>
          <caption className="visually-hidden">
            Run-rate baseline against the submitted forecast, by month
          </caption>
          <thead>
            <tr>
              <th scope="col">Month</th>
              <th scope="col" className="num">
                Last year
              </th>
              <th scope="col" className="num">
                Run-rate baseline
              </th>
              <th scope="col" className="num">
                Range
              </th>
              <th scope="col" className="num">
                Submitted forecast
              </th>
              <th scope="col" className="num">
                Gap
              </th>
              <th scope="col">Check</th>
            </tr>
          </thead>
          <tbody>
            {b.months.map((m) => (
              <tr key={m.period}>
                <th scope="row">{monthLabel(m.period)}</th>
                <td className="num">{fmtCr(m.prior_year)}</td>
                <td className="num">{fmtCr(m.baseline)}</td>
                <td className="num">
                  {fmtCr(m.low)} to {fmtCr(m.high)}
                </td>
                <td className="num">{fmtCr(m.submitted)}</td>
                <td className={`num ${tone(m.gap, 'income')}`}>{fmtCr(m.gap, { signed: true })}</td>
                <td>
                  <Badge tone={m.within_range ? 'good' : 'info'}>
                    {m.within_range ? 'Within range' : m.gap < 0 ? 'Below range' : 'Above range'}
                  </Badge>
                </td>
              </tr>
            ))}
            <tr>
              <th scope="row">Months to come</th>
              <td className="num" />
              <td className="num">
                <strong>{fmtCr(b.remaining.baseline)}</strong>
              </td>
              <td className="num">
                {fmtCr(b.remaining.low)} to {fmtCr(b.remaining.high)}
              </td>
              <td className="num">
                <strong>{fmtCr(b.remaining.submitted)}</strong>
              </td>
              <td className={`num ${tone(b.remaining.gap, 'income')}`}>
                <strong>{fmtCr(b.remaining.gap, { signed: true })}</strong>
                {b.remaining.gap_bps !== null && (
                  <span className="muted"> ({fmtBps(b.remaining.gap_bps, { signed: true })})</span>
                )}
              </td>
              <td />
            </tr>
          </tbody>
        </table>
      </div>
      <p className="chart-note">
        Full year: actuals to date {fmtCr(b.actual_to_date)} plus the baseline gives{' '}
        {fmtCr(b.full_year.baseline)}, against {fmtCr(b.full_year.submitted)} submitted.
      </p>
    </Section>
  );
}
