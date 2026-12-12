'use client';

import { useEffect, useRef, useState } from 'react';
import type { VarianceReport } from '@fpa/engine';
import type { NarrativeResult } from '@fpa/narrative';
import { api } from '../lib/api';
import { fmtBps, fmtCr, parseCrore, tone } from '../lib/format';
import { Statements, statusNote } from './NarrativePanel';
import { useCan } from './SessionProvider';
import { Badge } from './ui';

type Kind = 'income' | 'cost';
const verdict = (v: number, kind: Kind): string =>
  v === 0 ? 'On budget' : (kind === 'income') === v > 0 ? 'Favourable' : 'Adverse';

const LINES = [
  { key: 'revenue', label: 'Revenue', type: 'REVENUE', kind: 'income' },
  { key: 'otherOperatingCosts', label: 'Other operating costs', type: 'COGS', kind: 'cost' },
  { key: 'opex', label: 'Operating expenses', type: 'OPEX', kind: 'cost' },
] as const;

interface WhatIf {
  after: VarianceReport;
  changed: Array<{ account_id: string; name: string | null; before: number; after: number }>;
  narrative?: NarrativeResult;
}

/**
 * The profit and loss as a tree: each line opens into its accounts. In edit mode an account's actual can be
 * typed (in crore); the engine recomputes every line and the profit on the server. This component only displays.
 */
export function PnlTree({ report }: { report: VarianceReport }) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [edit, setEdit] = useState(false);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [res, setRes] = useState<WhatIf | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const canExplain = useCan('view');
  const seq = useRef(0);

  const overrides = Object.fromEntries(
    Object.entries(typed)
      .map(([k, v]) => [k, parseCrore(v)] as const)
      .filter((e): e is [string, number] => e[1] !== null),
  );
  const bad = Object.entries(typed)
    .filter(([, v]) => parseCrore(v) === null)
    .map(([k]) => k);
  const key = JSON.stringify(overrides);

  async function run(explain: boolean) {
    const mine = ++seq.current;
    setBusy(true);
    const r = await api<WhatIf & { error?: string }>('/api/pnl-whatif', {
      method: 'POST',
      body: JSON.stringify({
        period: report.period,
        entity: report.entity_id,
        overrides,
        explain,
      }),
    });
    if (mine !== seq.current) return;
    setBusy(false);
    if (!r.ok) setErr(r.data.error ?? 'The figures could not be recalculated.');
    else {
      setErr('');
      setRes((cur) => ({
        ...r.data,
        narrative: r.data.narrative ?? (explain ? undefined : cur?.narrative),
      }));
    }
  }

  useEffect(() => {
    if (Object.keys(overrides).length === 0) {
      seq.current++;
      setRes(null);
      setErr('');
      return;
    }
    const t = setTimeout(() => void run(false), 400);
    return () => clearTimeout(t);
  }, [key]);

  const shown = res?.after ?? report;
  const edited = new Set(Object.keys(overrides));
  const allOpen = LINES.every((l) => open[l.key]);

  return (
    <div>
      <p className="toolbar">
        <button
          type="button"
          className="secondary"
          onClick={() => setOpen(Object.fromEntries(LINES.map((l) => [l.key, !allOpen])))}
        >
          {allOpen ? 'Collapse all' : 'Expand all'}
        </button>{' '}
        <button
          type="button"
          className={edit ? '' : 'secondary'}
          aria-pressed={edit}
          onClick={() => {
            setEdit(!edit);
            if (!edit) setOpen(Object.fromEntries(LINES.map((l) => [l.key, true])));
          }}
        >
          {edit ? 'Editing actuals' : 'Edit actuals to test an idea'}
        </button>{' '}
        {edited.size > 0 && (
          <button type="button" className="secondary" onClick={() => setTyped({})}>
            Reset changes
          </button>
        )}{' '}
        {busy && <span className="muted">Recalculating…</span>}
      </p>
      {edit && (
        <p className="chart-note">
          Type a different actual (in crore) for any account. The engine recalculates every line and
          the profit. Nothing is saved and no approved figure changes.
        </p>
      )}
      <div className="table-wrap">
        <table className="tree">
          <caption className="visually-hidden">
            Budget, actual and variance by line, expandable to accounts
          </caption>
          <thead>
            <tr>
              <th scope="col">Line</th>
              <th scope="col" className="num">
                Budget
              </th>
              <th scope="col" className="num">
                Actual
              </th>
              <th scope="col" className="num">
                Variance
              </th>
              <th scope="col" className="num">
                % of budget
              </th>
              <th scope="col">Verdict</th>
            </tr>
          </thead>
          <tbody>
            {LINES.map((l) => {
              const t = shown.pnl[l.key];
              const kids = shown.accounts.filter((a) => a.type === l.type);
              const isOpen = !!open[l.key];
              return [
                <tr key={l.key} className="tree-parent">
                  <th scope="row">
                    <button
                      type="button"
                      className="tree-toggle"
                      aria-expanded={isOpen}
                      aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${l.label}`}
                      onClick={() => setOpen({ ...open, [l.key]: !isOpen })}
                    >
                      <span aria-hidden="true">{isOpen ? '▾' : '▸'}</span> {l.label}
                    </button>{' '}
                    <span className="muted">({kids.length})</span>
                  </th>
                  <td className="num">{fmtCr(t.budget)}</td>
                  <td className="num">{fmtCr(t.actual)}</td>
                  <td className={`num ${tone(t.variance, l.kind)}`}>
                    {fmtCr(t.variance, { signed: true })}
                  </td>
                  <td className="num">{fmtBps(t.variance_bps, { signed: true })}</td>
                  <td>
                    <Badge tone={tone(t.variance, l.kind)}>{verdict(t.variance, l.kind)}</Badge>
                  </td>
                </tr>,
                ...(isOpen
                  ? kids.map((a) => (
                      <tr
                        key={a.account_id}
                        className={`tree-child ${edited.has(a.account_id) ? 'edited' : ''}`}
                      >
                        <th scope="row" className="indent">
                          {a.name ?? a.account_id} <span className="muted">({a.account_id})</span>
                        </th>
                        <td className="num">{fmtCr(a.budget)}</td>
                        <td className="num">
                          {edit ? (
                            <input
                              type="text"
                              inputMode="decimal"
                              className="cr-input"
                              aria-label={`Actual for ${a.name ?? a.account_id}, in crore`}
                              aria-invalid={bad.includes(a.account_id)}
                              value={typed[a.account_id] ?? (a.actual / 10_000_000).toFixed(2)}
                              onChange={(e) =>
                                setTyped({ ...typed, [a.account_id]: e.target.value })
                              }
                              onBlur={() =>
                                setTyped((cur) => {
                                  const orig = report.accounts.find(
                                    (x) => x.account_id === a.account_id,
                                  );
                                  const v = cur[a.account_id];
                                  if (v !== undefined && orig && parseCrore(v) === orig.actual) {
                                    const n = { ...cur };
                                    delete n[a.account_id];
                                    return n;
                                  }
                                  return cur;
                                })
                              }
                            />
                          ) : (
                            fmtCr(a.actual)
                          )}
                        </td>
                        <td className={`num ${tone(a.variance, l.kind)}`}>
                          {fmtCr(a.variance, { signed: true })}
                        </td>
                        <td className="num">{fmtBps(a.variance_bps, { signed: true })}</td>
                        <td>
                          <Badge tone={tone(a.variance, l.kind)}>
                            {verdict(a.variance, l.kind)}
                          </Badge>
                        </td>
                      </tr>
                    ))
                  : []),
              ];
            })}
            <tr className="tree-total">
              <th scope="row">Operating profit</th>
              <td className="num">{fmtCr(shown.pnl.operatingProfit.budget)}</td>
              <td className="num">{fmtCr(shown.pnl.operatingProfit.actual)}</td>
              <td className={`num ${tone(shown.pnl.operatingProfit.variance, 'income')}`}>
                {fmtCr(shown.pnl.operatingProfit.variance, { signed: true })}
              </td>
              <td className="num">
                {fmtBps(shown.pnl.operatingProfit.variance_bps, { signed: true })}
              </td>
              <td>
                <Badge tone={tone(shown.pnl.operatingProfit.variance, 'income')}>
                  {verdict(shown.pnl.operatingProfit.variance, 'income')}
                </Badge>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      {bad.length > 0 && (
        <p className="bad" role="alert">
          Use a plain number in crore with at most two decimals, for example 12.5 or -0.4.
        </p>
      )}
      {err && (
        <p className="bad" role="alert">
          {err}
        </p>
      )}
      {res && edited.size > 0 && (
        <div className="card whatif-result" role="status">
          <h3>Impact of your changes</h3>
          <div className="table-wrap">
            <table>
              <caption className="visually-hidden">Accounts you changed</caption>
              <thead>
                <tr>
                  <th scope="col">Account</th>
                  <th scope="col" className="num">
                    Actual before
                  </th>
                  <th scope="col" className="num">
                    Actual now
                  </th>
                  <th scope="col" className="num">
                    Change
                  </th>
                </tr>
              </thead>
              <tbody>
                {res.changed.map((c) => (
                  <tr key={c.account_id}>
                    <th scope="row">{c.name ?? c.account_id}</th>
                    <td className="num">{fmtCr(c.before)}</td>
                    <td className="num">{fmtCr(c.after)}</td>
                    <td className="num">{fmtCr(c.after - c.before, { signed: true })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            Operating profit: {fmtCr(report.pnl.operatingProfit.actual)} actual becomes{' '}
            <strong>{fmtCr(res.after.pnl.operatingProfit.actual)}</strong>, so the gap to budget
            goes from {fmtCr(report.pnl.operatingProfit.variance, { signed: true })} to{' '}
            <strong>{fmtCr(res.after.pnl.operatingProfit.variance, { signed: true })}</strong>.
          </p>
          {canExplain && (
            <p>
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => void run(true)}
              >
                Explain this in words
              </button>
            </p>
          )}
          {res.narrative && (
            <div>
              <Statements narrative={res.narrative} />
              <p className="provenance">
                {statusNote(res.narrative).label}. Describes the edited P&amp;L.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
