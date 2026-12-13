'use client';

import { useState } from 'react';
import type { Fact, NarrativeResult } from '@fpa/narrative';
import { fmtFact } from '../lib/format';
import { api } from '../lib/api';
import { Badge } from './ui';
import { Statements, statusNote } from './NarrativePanel';

export const SUGGESTIONS = [
  'Why is operating profit below budget?',
  'What drove the revenue shortfall?',
  'Is the travel and consulting overrun recurring?',
  'How did the full-year forecast change, and why?',
  'What if sales volume falls another 5% and material costs rise 3%?',
  'What should we do about it?',
  'Has the approval log been tampered with?',
];

interface Run {
  agent: string;
  name: string;
  screen: string;
  topic: string;
  reason: string;
  steps: string[];
  answer: NarrativeResult;
  facts: Fact[];
}
interface Reply {
  question: string;
  runs: Run[];
  error?: string;
}

export function Evidence({ answer, facts }: { answer: NarrativeResult; facts: Fact[] }) {
  const ids = [...new Set([answer.headline, ...answer.statements].flatMap((s) => s.fact_ids))];
  const used = ids.map((id) => facts.find((f) => f.id === id)).filter((f): f is Fact => Boolean(f));
  if (used.length === 0) return null;
  return (
    <details>
      <summary>Evidence ({used.length} figures)</summary>
      <table>
        <caption className="visually-hidden">Figures cited in this answer</caption>
        <thead>
          <tr>
            <th scope="col">Figure</th>
            <th scope="col" className="num">
              Value
            </th>
            <th scope="col">Basis</th>
          </tr>
        </thead>
        <tbody>
          {used.map((f) => (
            <tr key={f.id}>
              <th scope="row">{f.label}</th>
              <td className="num">{fmtFact(f)}</td>
              <td>{f.basis === 'CONFIRMED' ? 'Ledger fact' : 'Calculated'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

export function AssistantChat({ period, entity }: { period: string; entity?: string | null }) {
  const [q, setQ] = useState('');
  const [log, setLog] = useState<Reply[]>([]);
  const [busy, setBusy] = useState(false);

  async function ask(question: string) {
    const text = question.trim();
    if (!text) return;
    setBusy(true);
    const r = await api<Reply>('/api/assistant', {
      method: 'POST',
      body: JSON.stringify({ question: text, period, ...(entity ? { entity } : {}) }),
    });
    setBusy(false);
    setLog((l) => [
      ...l,
      r.ok
        ? r.data
        : {
            question: text,
            runs: [],
            error: (r.data as { error?: string }).error ?? 'The assistant could not answer.',
          },
    ]);
    setQ('');
  }

  return (
    <div>
      <p>
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            className="chip"
            disabled={busy}
            onClick={() => void ask(s)}
          >
            {s}
          </button>
        ))}
      </p>
      <div className="chat" aria-live="polite">
        {log.map((m, i) => (
          <div key={i}>
            <div className="msg-q">{m.question}</div>
            <div className="msg-a">
              {m.error && (
                <p className="bad" role="alert">
                  {m.error}
                </p>
              )}
              {m.runs?.map((r) => (
                <div key={r.agent} className="agent-answer">
                  <div className="agent-tag">
                    <Badge tone="info">{r.name} agent</Badge>{' '}
                    <Badge tone={statusNote(r.answer).tone}>{statusNote(r.answer).label}</Badge>
                  </div>
                  <Statements narrative={r.answer} />
                  <Evidence answer={r.answer} facts={r.facts} />
                  <details>
                    <summary>How this was answered</summary>
                    <ol className="steps">
                      <li>Supervisor read your question and chose the {r.name} agent.</li>
                      {r.steps.map((x) => (
                        <li key={x}>{x}</li>
                      ))}
                    </ol>
                    <p>
                      <a href={r.screen}>Open the full screen for this</a>
                    </p>
                  </details>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <form
        className="inline"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(q);
        }}
      >
        <label style={{ flex: 1, minWidth: 260 }}>
          Ask about {period}
          {entity ? ` (${entity})` : ''}
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            maxLength={300}
            placeholder="e.g. Why is operating profit below budget?"
          />
        </label>
        <button type="submit" disabled={busy || !q.trim()}>
          {busy ? 'Thinking…' : 'Ask'}
        </button>
      </form>
      <p className="provenance">
        A supervisor sends each question to the specialist agents below using fixed rules. Every
        agent words figures calculated by the engine, and each answer is number-checked. Ask about
        variances, the forecast, a what-if with your own percentages, actions and approvals, or the
        audit log.
      </p>
    </div>
  );
}
