'use client';

import { ROLE_LABEL, USER_ROLES } from '@fpa/auth/roles';
import type { UserRole } from '@fpa/auth/roles';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '../lib/api';

export interface AdminUser {
  id: string;
  display_name: string;
  role: string;
  active: boolean;
  must_change_password: boolean;
  locked_until: string | null;
  last_login_at: string | null;
}

type Msg = { ok: boolean; text: string } | null;

/** A readable random temporary password, e.g. 3f9a-b21c-77d0-e4a8. The user must change it at first sign-in. */
export function suggestPassword(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return hex.match(/.{4}/g)!.join('-');
}

function problemsText(d: { error?: string; problems?: string[] }): string {
  return [d.error, ...(d.problems ?? [])].filter(Boolean).join(' ');
}

export function AdminPanel({ users, me, now }: { users: AdminUser[]; me: string; now: string }) {
  const router = useRouter();
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ id: '', display_name: '', role: 'VIEWER', password: '' });
  const [resetFor, setResetFor] = useState<string | null>(null);
  const [resetPw, setResetPw] = useState('');

  async function call(url: string, method: string, body: object, success: string) {
    setBusy(true);
    setMsg(null);
    const r = await api<{ error?: string; problems?: string[] }>(url, {
      method,
      body: JSON.stringify(body),
    });
    setBusy(false);
    if (r.ok) {
      setMsg({ ok: true, text: success });
      router.refresh();
      return true;
    }
    setMsg({ ok: false, text: problemsText(r.data) || 'The request failed.' });
    return false;
  }

  return (
    <div>
      <div className="card">
        <div className="card-head">
          <div>
            <div className="eyebrow">New account</div>
            <h2>Add a person</h2>
          </div>
        </div>
        <form
          className="inline"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await call(
                '/api/admin/users',
                'POST',
                form,
                `Account ${form.id.toLowerCase()} created. They must change the temporary password at first sign-in.`,
              )
            )
              setForm({ id: '', display_name: '', role: 'VIEWER', password: '' });
          }}
        >
          <label>
            Login name
            <input
              value={form.id}
              onChange={(e) => setForm({ ...form, id: e.target.value })}
              autoComplete="off"
              required
            />
          </label>
          <label>
            Display name
            <input
              value={form.display_name}
              onChange={(e) => setForm({ ...form, display_name: e.target.value })}
              autoComplete="off"
              required
            />
          </label>
          <label>
            Role
            <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              {USER_ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABEL[r]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Temporary password
            <input
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              autoComplete="off"
              required
            />
          </label>
          <button
            type="button"
            className="secondary"
            onClick={() => setForm({ ...form, password: suggestPassword() })}
          >
            Suggest
          </button>
          <button type="submit" disabled={busy}>
            Create account
          </button>
        </form>
      </div>
      {msg && (
        <p className={msg.ok ? 'good' : 'bad'} role={msg.ok ? 'status' : 'alert'}>
          {msg.text}
        </p>
      )}

      <div className="table-wrap" style={{ marginTop: 18 }}>
        <table>
          <caption className="visually-hidden">
            Accounts, with controls to change role, activate, unlock or reset the password
          </caption>
          <thead>
            <tr>
              <th scope="col">Person</th>
              <th scope="col">Role</th>
              <th scope="col">Status</th>
              <th scope="col">Last sign-in</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => {
              const self = u.id === me;
              const locked = u.locked_until !== null && u.locked_until > now;
              return (
                <tr key={u.id}>
                  <th scope="row">
                    {u.display_name}
                    <div className="muted">
                      {u.id}
                      {self ? ' (you)' : ''}
                    </div>
                  </th>
                  <td>
                    <label className="visually-hidden" htmlFor={`role-${u.id}`}>
                      Role for {u.id}
                    </label>
                    <select
                      id={`role-${u.id}`}
                      value={u.role}
                      disabled={busy || self}
                      onChange={(e) =>
                        void call(
                          `/api/admin/users/${u.id}`,
                          'PATCH',
                          { role: e.target.value as UserRole },
                          `Role for ${u.id} updated.`,
                        )
                      }
                    >
                      {USER_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {ROLE_LABEL[r]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    {u.active ? (
                      <span className="badge badge-good">Active</span>
                    ) : (
                      <span className="badge badge-bad">Deactivated</span>
                    )}{' '}
                    {locked && <span className="badge badge-bad">Locked</span>}{' '}
                    {u.must_change_password && <span className="badge">Temporary password</span>}
                  </td>
                  <td>
                    {u.last_login_at ? u.last_login_at.replace('T', ' ').slice(0, 16) : 'Never'}
                  </td>
                  <td>
                    <button
                      type="button"
                      className="secondary"
                      disabled={busy || self}
                      onClick={() =>
                        void call(
                          `/api/admin/users/${u.id}`,
                          'PATCH',
                          { active: !u.active },
                          `${u.id} ${u.active ? 'deactivated' : 'reactivated'}.`,
                        )
                      }
                    >
                      {u.active ? 'Deactivate' : 'Reactivate'}
                    </button>{' '}
                    {locked && (
                      <button
                        type="button"
                        className="secondary"
                        disabled={busy}
                        onClick={() =>
                          void call(
                            `/api/admin/users/${u.id}`,
                            'PATCH',
                            { unlock: true },
                            `${u.id} unlocked.`,
                          )
                        }
                      >
                        Unlock
                      </button>
                    )}{' '}
                    {resetFor === u.id ? (
                      <span className="inline-reset">
                        <label className="visually-hidden" htmlFor={`pw-${u.id}`}>
                          Temporary password for {u.id}
                        </label>
                        <input
                          id={`pw-${u.id}`}
                          value={resetPw}
                          onChange={(e) => setResetPw(e.target.value)}
                          autoComplete="off"
                          placeholder="temporary password"
                        />
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => setResetPw(suggestPassword())}
                        >
                          Suggest
                        </button>
                        <button
                          type="button"
                          disabled={busy || !resetPw}
                          onClick={async () => {
                            if (
                              await call(
                                `/api/admin/users/${u.id}/password`,
                                'POST',
                                { password: resetPw },
                                `Temporary password set for ${u.id}. They must change it at next sign-in.`,
                              )
                            ) {
                              setResetFor(null);
                              setResetPw('');
                            }
                          }}
                        >
                          Set
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="secondary"
                        disabled={busy}
                        onClick={() => setResetFor(u.id)}
                      >
                        Reset password
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
