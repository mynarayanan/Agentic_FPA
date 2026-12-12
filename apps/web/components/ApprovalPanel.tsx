'use client';

import { ROLE_LABEL } from '@fpa/auth/roles';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '../lib/api';
import { useCan, useSession } from './SessionProvider';

type Result = { ok: boolean; text: string };
type Action = 'VALIDATE' | 'AUTHORISE' | 'REJECT' | 'MODIFY';

/**
 * Approval actions for one recommendation. Who you are comes from your sign-in; the server records it and
 * enforces every rule. This only offers the steps your role may take at the current status.
 */
export function ApprovalPanel({ id, status }: { id: string; status: string }) {
  const router = useRouter();
  const { user } = useSession();
  const canValidate = useCan('validate');
  const canAuthorise = useCan('authorise');
  const canReject = useCan('reject');
  const canModify = useCan('modify');
  const [why, setWhy] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<Result | null>(null);

  if (status === 'AUTHORISED' || status === 'REJECTED')
    return <p className="muted">No further actions: this item is {status.toLowerCase()}.</p>;
  if (!user) return <p className="muted">Sign in to take action on this recommendation.</p>;

  const offered: Array<{ type: Action; label: string; cls?: string }> = [
    ...(status === 'PROPOSED' && canValidate
      ? [{ type: 'VALIDATE' as const, label: 'Validate (level 2)' }]
      : []),
    ...(status === 'BUSINESS_VALIDATED' && canAuthorise
      ? [{ type: 'AUTHORISE' as const, label: 'Authorise (level 3)' }]
      : []),
    ...(canModify ? [{ type: 'MODIFY' as const, label: 'Modify amount', cls: 'secondary' }] : []),
    ...(canReject ? [{ type: 'REJECT' as const, label: 'Reject', cls: 'danger' }] : []),
  ];

  async function send(type: Action) {
    setBusy(true);
    setRes(null);
    const body: Record<string, unknown> = { type };
    if (why.trim()) body.justification = why.trim();
    if (type === 'MODIFY') body.amount_inr = Math.round(Number(amount) * 10_000_000);
    const r = await api<{ error?: string; code?: string }>(`/api/recommendations/${id}/events`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
    setBusy(false);
    if (r.ok) {
      setRes({ ok: true, text: `${type} recorded.` });
      setWhy('');
      router.refresh();
    } else
      setRes({
        ok: false,
        text: `${r.data.code ? `${r.data.code}: ` : ''}${r.data.error ?? 'The action failed.'}`,
      });
  }

  return (
    <div className="card">
      <p className="muted">
        Acting as <strong>{user.display_name}</strong> ({ROLE_LABEL[user.role]}). Your sign-in is
        recorded in the audit trail.
      </p>
      {offered.length === 0 ? (
        <p className="muted">Your role cannot take any action at this stage.</p>
      ) : (
        <>
          <div className="grid grid-4">
            <label>
              Justification (reject or modify)
              <input
                value={why}
                onChange={(e) => setWhy(e.target.value)}
                placeholder="at least 10 characters"
              />
            </label>
            {canModify && (
              <label>
                New amount, ₹ crore (modify)
                <input
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  inputMode="decimal"
                  placeholder="e.g. 1.2"
                />
              </label>
            )}
          </div>
          <p>
            {offered.map((o) => (
              <span key={o.type}>
                <button
                  type="button"
                  className={o.cls}
                  disabled={busy}
                  onClick={() => void send(o.type)}
                >
                  {o.label}
                </button>{' '}
              </span>
            ))}
          </p>
        </>
      )}
      {res && (
        <p className={res.ok ? 'good' : 'bad'} role={res.ok ? 'status' : 'alert'}>
          {res.text}
        </p>
      )}
    </div>
  );
}

export function GenerateButton({ period }: { period: string }) {
  const router = useRouter();
  const { user } = useSession();
  const canGenerate = useCan('generate');
  const [msg, setMsg] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);

  async function go() {
    setBusy(true);
    setMsg(null);
    const r = await api<{ created?: string[]; existing?: string[]; error?: string }>(
      '/api/recommendations/generate',
      { method: 'POST', body: JSON.stringify({ period }) },
    );
    setBusy(false);
    if (r.ok) {
      setMsg({
        ok: true,
        text: `${r.data.created?.length ?? 0} created, ${r.data.existing?.length ?? 0} already existed.`,
      });
      router.refresh();
    } else setMsg({ ok: false, text: r.data.error ?? 'The request failed.' });
  }

  return (
    <div className="card">
      <p>
        Ask the AI agent to assess the action library against the {period} variance and file
        recommendations. Whoever runs this cannot later validate or authorise them.
      </p>
      {!user ? (
        <p className="muted">Sign in to generate recommendations.</p>
      ) : !canGenerate ? (
        <p className="muted">Your role cannot ask the AI agent to generate recommendations.</p>
      ) : (
        <p>
          <button type="button" disabled={busy} onClick={() => void go()}>
            {busy ? 'Working…' : 'Generate recommendations'}
          </button>
        </p>
      )}
      {msg && (
        <p className={msg.ok ? 'good' : 'bad'} role={msg.ok ? 'status' : 'alert'}>
          {msg.text}
        </p>
      )}
    </div>
  );
}
