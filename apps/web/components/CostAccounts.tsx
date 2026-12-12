'use client';

import { useState } from 'react';
import type { AccountVariance } from '@fpa/engine';
import { fmtBps, fmtCr, tone } from '../lib/format';
import { Badge } from './ui';

const verdict = (v: number): string => (v === 0 ? 'On budget' : v > 0 ? 'Adverse' : 'Favourable');
const SHOWN = 5;

/** The cost accounts, largest variance first. Shows the biggest few; the rest sit behind one button so the page stays short. */
export function CostAccounts({ accounts }: { accounts: AccountVariance[] }) {
  const [all, setAll] = useState(false);
  const rows = all ? accounts : accounts.slice(0, SHOWN);
  return (
    <div>
      <div className="table-wrap">
        <table>
          <caption className="visually-hidden">Variance by cost account, largest first</caption>
          <thead>
            <tr>
              <th scope="col">Account</th>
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
            {rows.map((a) => (
              <tr key={a.account_id}>
                <th scope="row">
                  {a.name ?? a.account_id} <span className="muted">({a.account_id})</span>
                </th>
                <td className="num">{fmtCr(a.budget)}</td>
                <td className="num">{fmtCr(a.actual)}</td>
                <td className={`num ${tone(a.variance, 'cost')}`}>
                  {fmtCr(a.variance, { signed: true })}
                </td>
                <td className="num">{fmtBps(a.variance_bps, { signed: true })}</td>
                <td>
                  <Badge tone={tone(a.variance, 'cost')}>{verdict(a.variance)}</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {accounts.length > SHOWN && (
        <p>
          <button
            type="button"
            className="secondary"
            aria-expanded={all}
            onClick={() => setAll(!all)}
          >
            {all ? 'Show the top five only' : `Show all ${accounts.length} accounts`}
          </button>
        </p>
      )}
    </div>
  );
}
