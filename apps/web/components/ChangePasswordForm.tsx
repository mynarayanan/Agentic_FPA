'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '../lib/api';
import { useSession } from './SessionProvider';

export function ChangePasswordForm({ forced }: { forced: boolean }) {
  const router = useRouter();
  const { refresh } = useSession();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  async function submit() {
    if (next !== again) return setProblems(['The two new passwords do not match.']);
    setBusy(true);
    setProblems([]);
    const r = await api<{ error?: string; problems?: string[] }>('/api/auth/password', {
      method: 'POST',
      body: JSON.stringify({ current_password: current, new_password: next }),
    });
    setBusy(false);
    if (r.ok) {
      setDone(true);
      await refresh();
      router.replace('/');
      router.refresh();
    } else
      setProblems(
        r.data.problems?.length
          ? r.data.problems
          : [r.data.error ?? 'The password could not be changed.'],
      );
  }

  return (
    <form
      className="card stack"
      style={{ maxWidth: 460 }}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {forced && (
        <p className="muted">You are using a temporary password. Choose your own to continue.</p>
      )}
      <label>
        Current password
        <input
          type="password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
          autoComplete="current-password"
          required
        />
      </label>
      <label>
        New password (at least 12 characters)
        <input
          type="password"
          value={next}
          onChange={(e) => setNext(e.target.value)}
          autoComplete="new-password"
          required
        />
      </label>
      <label>
        New password again
        <input
          type="password"
          value={again}
          onChange={(e) => setAgain(e.target.value)}
          autoComplete="new-password"
          required
        />
      </label>
      {problems.length > 0 && (
        <ul className="bad" role="alert">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      {done && <p className="good">Password changed.</p>}
      <button type="submit" disabled={busy || !current || !next || !again}>
        {busy ? 'Saving…' : 'Change password'}
      </button>
      <p className="chart-note">Changing your password signs you out everywhere else.</p>
    </form>
  );
}
