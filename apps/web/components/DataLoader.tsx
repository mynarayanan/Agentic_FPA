'use client';

import { useState } from 'react';
import { api } from '../lib/api';
import { Badge, Notice } from './ui';

interface Col {
  name: string;
  type: string;
  required: boolean;
  allowed?: string[];
  description?: string;
}
interface TableRow {
  table: string;
  label: string;
  purpose: string;
  required: boolean;
  rows: number;
  columns: Col[];
}
interface FileReport {
  table: string;
  mode: string;
  uploaded: number;
  before: number;
  after: number;
  issues: Array<{ line: number; column?: string; message: string }>;
  truncated: boolean;
}
interface Report {
  ok: boolean;
  committed: boolean;
  dryRun: boolean;
  files: FileReport[];
  errors: string[];
  warnings: Array<{ name: string; expected: number; actual: number }>;
}
interface Pick {
  file: File;
  mode: 'replace' | 'upsert';
}

const label = (t: string, tables: TableRow[]): string =>
  tables.find((x) => x.table === t)?.label ?? t;

export function DataLoader({ tables }: { tables: TableRow[] }) {
  const [picks, setPicks] = useState<Record<string, Pick>>({});
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const chosen = Object.keys(picks);

  async function send(dryRun: boolean) {
    setBusy(true);
    setMsg('');
    try {
      const files = await Promise.all(
        chosen.map(async (t) => ({
          table: t,
          mode: (picks[t] as Pick).mode,
          csv: await (picks[t] as Pick).file.text(),
        })),
      );
      const r = await api<Report & { error?: string }>('/api/data/import', {
        method: 'POST',
        body: JSON.stringify({ dryRun, files }),
      });
      if (!r.ok) setMsg(r.data.error ?? 'The request failed.');
      else {
        setReport(r.data);
        if (r.data.committed) setPicks({});
      }
    } catch {
      setMsg('The files could not be read or sent.');
    }
    setBusy(false);
  }

  return (
    <div>
      <div className="table-wrap">
        <table>
          <caption className="visually-hidden">Tables, templates and file selection</caption>
          <thead>
            <tr>
              <th scope="col">Table</th>
              <th scope="col" className="num">
                Rows now
              </th>
              <th scope="col">Template</th>
              <th scope="col">Your file</th>
              <th scope="col">Mode</th>
            </tr>
          </thead>
          <tbody>
            {tables.map((t) => {
              const p = picks[t.table];
              return (
                <tr key={t.table}>
                  <th scope="row">
                    {t.label} {t.required && <Badge tone="info">needed</Badge>}
                    <div className="muted">{t.purpose}</div>
                    <details>
                      <summary>Columns</summary>
                      <ul className="plain">
                        {t.columns.map((c) => (
                          <li key={c.name}>
                            <code>{c.name}</code> · {c.type}
                            {c.required ? '' : ' (may be empty)'}
                            {c.allowed ? `: ${c.allowed.join(', ')}` : ''}
                            {c.description ? ` · ${c.description}` : ''}
                          </li>
                        ))}
                      </ul>
                    </details>
                  </th>
                  <td className="num">{t.rows.toLocaleString('en-IN')}</td>
                  <td>
                    <a href={`/api/data/template/${t.table}`}>Empty</a>
                    {' · '}
                    <a href={`/api/data/template/${t.table}?current=1`}>Current data</a>
                  </td>
                  <td>
                    <input
                      type="file"
                      accept=".csv,text/csv"
                      aria-label={`CSV file for ${t.label}`}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        setReport(null);
                        setPicks((cur) => {
                          const next = { ...cur };
                          if (f) next[t.table] = { file: f, mode: cur[t.table]?.mode ?? 'upsert' };
                          else delete next[t.table];
                          return next;
                        });
                      }}
                    />
                  </td>
                  <td>
                    <select
                      aria-label={`Mode for ${t.label}`}
                      disabled={!p}
                      value={p?.mode ?? 'upsert'}
                      onChange={(e) => {
                        setReport(null);
                        setPicks((cur) => ({
                          ...cur,
                          [t.table]: {
                            ...(cur[t.table] as Pick),
                            mode: e.target.value as Pick['mode'],
                          },
                        }));
                      }}
                    >
                      <option value="upsert">Add or update</option>
                      <option value="replace">Replace table</option>
                    </select>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p>
        <button type="button" disabled={busy || chosen.length === 0} onClick={() => send(true)}>
          Check files
        </button>{' '}
        <button
          type="button"
          className="secondary"
          disabled={busy || !report || !report.ok || report.committed || !report.dryRun}
          onClick={() => send(false)}
        >
          Load
        </button>{' '}
        {busy && <span className="muted">Working…</span>}
        <span className="muted"> {chosen.length} file(s) chosen</span>
      </p>
      {msg && (
        <p className="bad" role="alert">
          {msg}
        </p>
      )}

      {report && (
        <div role="status">
          {report.committed ? (
            <Notice title="Loaded">
              The data is now in the studio. Open any screen to see it.
            </Notice>
          ) : report.ok ? (
            <Notice title="The check is clean">
              Nothing has changed yet. Press Load to apply this.
            </Notice>
          ) : (
            <Notice kind="error" title="Nothing was changed">
              {report.errors.map((e) => (
                <p key={e}>{e}</p>
              ))}
            </Notice>
          )}
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table>
              <caption className="visually-hidden">Result for each file</caption>
              <thead>
                <tr>
                  <th scope="col">Table</th>
                  <th scope="col">Mode</th>
                  <th scope="col" className="num">
                    Rows in file
                  </th>
                  <th scope="col" className="num">
                    Before
                  </th>
                  <th scope="col" className="num">
                    After
                  </th>
                  <th scope="col">Problems</th>
                </tr>
              </thead>
              <tbody>
                {report.files.map((f) => (
                  <tr key={f.table}>
                    <th scope="row">{label(f.table, tables)}</th>
                    <td>{f.mode === 'replace' ? 'Replace' : 'Add or update'}</td>
                    <td className="num">{f.uploaded}</td>
                    <td className="num">{f.issues.length ? '' : f.before}</td>
                    <td className="num">{f.issues.length ? '' : f.after}</td>
                    <td>
                      {f.issues.length === 0 ? (
                        <Badge tone="good">none</Badge>
                      ) : (
                        <ul className="plain">
                          {f.issues.map((i, k) => (
                            <li key={k}>
                              {i.line > 0 ? `Line ${i.line}: ` : ''}
                              {i.column ? `${i.column} ` : ''}
                              {i.message}
                            </li>
                          ))}
                          {f.truncated && <li>…and more. Fix these first.</li>}
                        </ul>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {report.warnings.length > 0 && (
            <Notice kind="warn" title="Worth a look: these figures do not reconcile">
              <ul className="plain">
                {report.warnings.map((w) => (
                  <li key={w.name}>
                    {w.name}: {w.actual}
                  </li>
                ))}
              </ul>
              <p>
                The load is still allowed. These checks compare sales lines, expense transactions,
                headcount, supplier spend and the forecast bridge with the ledger.
              </p>
            </Notice>
          )}
        </div>
      )}
    </div>
  );
}
